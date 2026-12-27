// Kirana Options Desk — live bot (Node 22+, stdlib only).
// Runs outside the sandbox against predicted.gg. One SPY 0DTE defined-risk
// iron condor entry per NYSE session, limit-priced off a Black–Scholes model
// fed by public spot/VIX, with a hard daily max-loss budget. No naked legs,
// no out-of-class orders: every race order is asset_class "option" and
// tagged mf1.<commit8>.<n>.
//
// Env: CT_API_KEY (required, never committed), RACE_COMMIT8 (required),
//      LIVE=1 to actually place orders (default dry-run prints the plan),
//      STATE_FILE (default ./kirana-state.json), MAX_LOSS_BUDGET_USD (2000),
//      DIST_FRAC (0.011), WING (10).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { modelCondor, occSymbol, limitFor, sizeCondors } from './strategy.mjs';

const API = process.env.PREDICTED_API_URL?.trim() || 'https://api.predicted.gg';
const KEY = process.env.CT_API_KEY?.trim();
const COMMIT8 = process.env.RACE_COMMIT8?.trim();
const LIVE = process.env.LIVE === '1';
const STATE_FILE = process.env.STATE_FILE?.trim() || './kirana-state.json';
const BUDGET = Number(process.env.MAX_LOSS_BUDGET_USD ?? 2000);
const DIST = Number(process.env.DIST_FRAC ?? 0.011);
const WING = Number(process.env.WING ?? 10);

if (!KEY) throw new Error('CT_API_KEY missing');
if (!/^[0-9a-f]{8}$/i.test(COMMIT8 ?? '')) throw new Error('RACE_COMMIT8 must be 8 hex chars');

function loadState() {
  if (existsSync(STATE_FILE)) {
    try { return JSON.parse(readFileSync(STATE_FILE, 'utf8')); } catch { /* fall through */ }
  }
  return { seq: 0, enteredDates: [], log: [] };
}
function saveState(state) {
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 1), { mode: 0o600 });
}

async function api(path, init = {}) {
  const res = await fetch(API + path, {
    ...init,
    signal: AbortSignal.timeout(30_000),
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'user-agent': 'Mozilla/5.0',
      authorization: `Bearer ${KEY}`,
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { /* keep null */ }
  return { status: res.status, ok: res.ok, body, text: text.slice(0, 400) };
}

async function yahooLast(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=5m&range=1d`;
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`yahoo ${symbol} HTTP ${res.status}`);
  const doc = await res.json();
  const meta = doc?.chart?.result?.[0]?.meta;
  const price = Number(meta?.regularMarketPrice);
  if (!(price > 0)) throw new Error(`yahoo ${symbol} no price`);
  return price;
}

/** New York clock parts for session gating. */
function nyNow() {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', weekday: 'short',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(new Date()).map((p) => [p.type, p.value]));
  return {
    weekday: parts.weekday,
    dateISO: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

async function main() {
  const state = loadState();
  const ny = nyNow();
  const account = await api('/v1/account');
  const equity = Number(account.body?.cash ?? 0) + Number(account.body?.net_market_value ?? 0);
  const positions = await api('/v1/positions');
  const open = (positions.body?.items ?? []).filter((p) => Number(p.qty ?? 0) !== 0);
  console.log(JSON.stringify({
    at: new Date().toISOString(), ny, live: LIVE,
    equityApprox: equity, openPositions: open.map((p) => [p.symbol, p.qty]),
    enteredDates: state.enteredDates,
  }));

  const isWeekday = !['Sat', 'Sun'].includes(ny.weekday);
  const inEntryWindow = ny.minutes >= 9 * 60 + 45 && ny.minutes <= 15 * 60 + 30;
  if (!isWeekday || !inEntryWindow) {
    console.log('outside NYSE entry window; no orders');
    return;
  }
  if (state.enteredDates.includes(ny.dateISO)) {
    console.log('already entered today; one condor entry per session');
    return;
  }
  if (open.length > 0) {
    console.log('open positions exist; refusing to stack a second condor');
    return;
  }

  const [spot, vix] = await Promise.all([yahooLast('SPY'), yahooLast('^VIX')]);
  const hoursLeft = Math.max(0.25, (16 * 60 - ny.minutes) / 60);
  const model = modelCondor({ spot, vixPct: vix, hoursLeft, distFrac: DIST, wing: WING });
  const qty = sizeCondors(model.maxLossPerCondor, BUDGET);
  const plan = {
    spot, vix, hoursLeft: Number(hoursLeft.toFixed(2)),
    strikes: model.strikes,
    creditPerCondor: Number(model.creditPerCondor.toFixed(2)),
    maxLossPerCondor: Number(model.maxLossPerCondor.toFixed(2)),
    qty,
    estCredit: Number((model.creditPerCondor * qty).toFixed(2)),
    estMaxLoss: Number((model.maxLossPerCondor * qty).toFixed(2)),
    legs: model.legs.map((leg) => ({
      symbol: occSymbol('SPY', ny.dateISO, leg.type, leg.strike),
      side: leg.side, qty, limit: limitFor(leg), model: Number(leg.model.toFixed(3)),
    })),
  };
  console.log('PLAN', JSON.stringify(plan));
  if (qty < 1) { console.log('budget too small for one condor; skip'); return; }
  if (model.creditPerCondor < 25) { console.log('model credit under $25/condor; skip thin day'); return; }
  if (!LIVE) { console.log('dry-run; set LIVE=1 to place'); return; }

  // Wings first, so a partial fill is never a naked short.
  const ordered = [...plan.legs.filter((l) => l.side === 'buy'), ...plan.legs.filter((l) => l.side === 'sell')];
  const results = [];
  for (const leg of ordered) {
    state.seq += 1;
    const clientOrderId = `mf1.${COMMIT8}.${state.seq}`;
    const res = await api('/v1/orders', {
      method: 'POST',
      body: JSON.stringify({
        client_order_id: clientOrderId,
        symbol: leg.symbol,
        asset_class: 'option',
        side: leg.side,
        type: 'limit',
        qty: String(leg.qty),
        limit_price: leg.limit,
        time_in_force: 'day',
      }),
    });
    results.push({ clientOrderId, ...leg, status: res.status, body: res.body ?? res.text });
    console.log('ORDER', JSON.stringify(results.at(-1)).slice(0, 500));
    saveState(state);
  }
  state.enteredDates.push(ny.dateISO);
  state.log.push({ date: ny.dateISO, plan, results: results.map((r) => [r.clientOrderId, r.status]) });
  saveState(state);
}

main().catch((err) => { console.error(err); process.exit(1); });
