// Kirana Options Desk — pure strategy math (no network, no secrets).
// SPY 0DTE defined-risk iron condor, sized small for MPPM(gamma=10):
// the score punishes daily variance hard, so the book targets a modest
// daily credit with a hard, pre-computed max loss instead of size.

export function normCdf(x) {
  return 0.5 * (1 + erf(x / Math.SQRT2));
}

function erf(x) {
  // Abramowitz–Stegun 7.1.26, |error| < 1.5e-7.
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return sign * y;
}

/** Black–Scholes European price, zero rates/dividends (0DTE approximation). */
export function bsPrice(spot, strike, years, vol, type) {
  if (!(spot > 0) || !(strike > 0) || !(years > 0) || !(vol > 0)) return 0;
  const d1 = (Math.log(spot / strike) + 0.5 * vol * vol * years) / (vol * Math.sqrt(years));
  const d2 = d1 - vol * Math.sqrt(years);
  if (type === 'C') return spot * normCdf(d1) - strike * normCdf(d2);
  return strike * normCdf(-d2) - spot * normCdf(-d1);
}

/** OCC symbol, e.g. SPY261228P00730000 for the SPY 730 put expiring 2026-12-28. */
export function occSymbol(underlying, expiryISO, type, strike) {
  const [y, m, d] = expiryISO.split('-');
  const yy = y.slice(2);
  const strikePart = String(Math.round(strike * 1000)).padStart(8, '0');
  return `${underlying}${yy}${m}${d}${type}${strikePart}`;
}

/**
 * Pick condor strikes around spot. Short strikes sit `distFrac` away,
 * rounded outward to the $5 grid; wings are `wing` dollars further out.
 */
export function condorStrikes(spot, distFrac = 0.011, wing = 10) {
  const shortPut = Math.floor((spot * (1 - distFrac)) / 5) * 5;
  const shortCall = Math.ceil((spot * (1 + distFrac)) / 5) * 5;
  return {
    shortPut,
    longPut: shortPut - wing,
    shortCall,
    longCall: shortCall + wing,
    wing,
  };
}

/**
 * Model the condor at entry. Put vol gets a skew bump over the VIX proxy,
 * call vol a small discount. Returns per-condor dollars (x100 multiplier).
 */
export function modelCondor({ spot, vixPct, hoursLeft, distFrac = 0.011, wing = 10 }) {
  const years = Math.max(hoursLeft, 0.25) / (252 * 6.5);
  const baseVol = Math.max(vixPct, 8) / 100;
  const strikes = condorStrikes(spot, distFrac, wing);
  const legs = [
    { type: 'P', strike: strikes.shortPut, side: 'sell', vol: baseVol + 0.04 },
    { type: 'P', strike: strikes.longPut, side: 'buy', vol: baseVol + 0.05 },
    { type: 'C', strike: strikes.shortCall, side: 'sell', vol: baseVol - 0.01 },
    { type: 'C', strike: strikes.longCall, side: 'buy', vol: baseVol - 0.015 },
  ].map((leg) => ({ ...leg, model: bsPrice(spot, leg.strike, years, Math.max(leg.vol, 0.05), leg.type) }));
  const credit = legs.reduce((sum, leg) => sum + (leg.side === 'sell' ? leg.model : -leg.model), 0);
  return {
    strikes,
    legs,
    creditPerCondor: credit * 100,
    maxLossPerCondor: (wing - credit) * 100,
    years,
  };
}

/**
 * Limit price that protects the model edge: sells only fill at >= 75% of
 * model, buys only at <= 135% of model + $0.05. Rounded to cents, floored
 * at $0.05 so far wings still rest as valid orders.
 */
export function limitFor(leg) {
  const raw = leg.side === 'sell' ? leg.model * 0.75 : leg.model * 1.35 + 0.05;
  return Math.max(0.05, Math.round(raw * 100) / 100).toFixed(2);
}

/**
 * Expiry breakevens for a condor held to settlement: the short strikes
 * shifted by the credit actually collected per share. Spot finishing
 * between them keeps some or all of the credit; outside them the wing
 * caps the loss. Used by the monitor to judge a breach in dollars,
 * not by eyeballing distance to a strike.
 */
export function condorBreakevens(strikes, creditPerCondor) {
  const creditPerShare = creditPerCondor / 100;
  return {
    lower: strikes.shortPut - creditPerShare,
    upper: strikes.shortCall + creditPerShare,
  };
}

/** Condor count from a max-loss budget: never risk more than the budget. */
export function sizeCondors(maxLossPerCondor, budgetUsd, cap = 4) {
  if (!(maxLossPerCondor > 0) || !(budgetUsd > 0)) return 0;
  return Math.min(cap, Math.floor(budgetUsd / maxLossPerCondor));
}
