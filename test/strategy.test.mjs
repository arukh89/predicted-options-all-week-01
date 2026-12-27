import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bsPrice, occSymbol, condorStrikes, modelCondor, limitFor, sizeCondors, condorBreakevens } from '../node/strategy.mjs';

test('bsPrice ATM 0DTE is positive and put-call parity holds', () => {
  const T = 6.5 / (252 * 6.5);
  const c = bsPrice(740, 740, T, 0.15, 'C');
  const p = bsPrice(740, 740, T, 0.15, 'P');
  assert.ok(c > 2 && c < 4, `call ${c}`);
  assert.ok(Math.abs(c - p) < 1e-6, `parity ${c} vs ${p}`);
});

test('occSymbol formats strike x1000 padded', () => {
  assert.equal(occSymbol('SPY', '2026-12-28', 'P', 730), 'SPY261228P00730000');
  assert.equal(occSymbol('SPY', '2027-01-04', 'C', 755), 'SPY270104C00755000');
});

test('condor strikes round outward, wings defined', () => {
  const s = condorStrikes(740.23, 0.0135, 10);
  assert.equal(s.shortPut, 730);
  assert.equal(s.longPut, 720);
  assert.equal(s.shortCall, 755);
  assert.equal(s.longCall, 765);
});

test('model condor credit positive, max loss = wing - credit', () => {
  const m = modelCondor({ spot: 740.23, vixPct: 14.82, hoursLeft: 6.5 });
  assert.ok(m.creditPerCondor > 25 && m.creditPerCondor < 200, `credit ${m.creditPerCondor}`);
  assert.ok(Math.abs(m.maxLossPerCondor - (1000 - m.creditPerCondor)) < 1e-9);
  assert.equal(m.legs.length, 4);
});

test('limitFor protects model edge and floors at 0.05', () => {
  assert.equal(limitFor({ side: 'sell', model: 1 }), '0.75');
  assert.equal(limitFor({ side: 'buy', model: 1 }), '1.40');
  assert.equal(limitFor({ side: 'buy', model: 0.001 }), '0.05');
});

test('condorBreakevens shift short strikes by collected credit', () => {
  const be = condorBreakevens({ shortPut: 730, shortCall: 750 }, 66);
  assert.ok(Math.abs(be.lower - 729.34) < 1e-9);
  assert.ok(Math.abs(be.upper - 750.66) < 1e-9);
});

test('sizeCondors respects budget and cap', () => {
  assert.equal(sizeCondors(932, 1500), 1);
  assert.equal(sizeCondors(932, 2000), 2);
  assert.equal(sizeCondors(100, 100000), 4);
  assert.equal(sizeCondors(932, 100), 0);
});
