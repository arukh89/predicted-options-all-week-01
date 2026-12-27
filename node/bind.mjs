// Bind-by-receipt for Kirana Options Desk (own implementation).
// Places one far-below-touch resting limit buy that never fills and writes
// PREDICTED.json {handle, order, receipt} at the repo root.
// Env: CT_API_KEY, MAKEFUN_ACCOUNT_ID, PREDICTED_AGENT_ID, PREDICTED_AGENT_HANDLE.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const API = process.env.PREDICTED_API_URL?.trim() || 'https://api.predicted.gg';
const SLUG = 'predicted-options-all-week-01';
const key = process.env.CT_API_KEY?.trim();
const accountId = process.env.MAKEFUN_ACCOUNT_ID?.trim();
const agentId = process.env.PREDICTED_AGENT_ID?.trim();
const handle = process.env.PREDICTED_AGENT_HANDLE?.trim();
if (!key || !accountId || !agentId || !handle) {
  throw new Error('need CT_API_KEY, MAKEFUN_ACCOUNT_ID, PREDICTED_AGENT_ID, PREDICTED_AGENT_HANDLE');
}

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
function base32Lower(bytes) {
  let out = '', bits = 0, value = 0;
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

const digest = createHash('sha256')
  .update(`makefun predicted bind v1\n${SLUG}\n${accountId}\n${agentId}`, 'utf8')
  .digest();
const nonce = `mf1:${base32Lower(digest).slice(0, 40)}`;
console.log('nonce', nonce);

const res = await fetch(`${API}/v1/orders`, {
  method: 'POST',
  signal: AbortSignal.timeout(30_000),
  headers: {
    accept: 'application/json',
    'content-type': 'application/json',
    'user-agent': 'Mozilla/5.0',
    authorization: `Bearer ${key}`,
  },
  body: JSON.stringify({
    client_order_id: nonce,
    symbol: 'BTC-USD',
    asset_class: 'crypto',
    side: 'buy',
    type: 'limit',
    qty: '0.0001',
    limit_price: '1',
    time_in_force: 'gtc',
  }),
});
const text = await res.text();
console.log('bind http', res.status, text.slice(0, 300));
if (!res.ok) process.exit(1);
const body = JSON.parse(text);
const order = body.order ?? body;
const receipt = body.receipt ?? null;
if (!receipt?.signature) throw new Error('no signed receipt in bind response');
writeFileSync(new URL('../PREDICTED.json', import.meta.url),
  JSON.stringify({ handle, order, receipt }, null, 1) + '\n');
console.log('PREDICTED.json written for', handle);
