import { describe, it, expect } from 'vitest';
import { createConfirmer } from '../src/confirm.js';

const FRAME = 33; // ~30 FPS

/** Feed the same prediction for `ms` milliseconds; return every result. */
function hold(c, prediction, ms, start = 0) {
  const out = [];
  for (let t = start; t <= start + ms; t += FRAME) out.push(c.update(prediction, t));
  return out;
}
const confirmedIn = (results) => results.map((r) => r.confirmed).filter(Boolean);
const water = { label: 'WATER', confidence: 0.95 };

describe('hold-to-confirm', () => {
  it('confirms a sign held for 0.7 s, exactly once', () => {
    const c = createConfirmer();
    const results = hold(c, water, 2000);
    expect(confirmedIn(results)).toEqual(['WATER']);
  });

  it('does not confirm before 0.7 s', () => {
    const c = createConfirmer();
    expect(confirmedIn(hold(c, water, 600))).toEqual([]);
  });

  it('shows progress growing from 0 to 1 while held', () => {
    const c = createConfirmer();
    const results = hold(c, water, 700 + FRAME);
    expect(results[0].progress).toBe(0);
    expect(results.at(-1).progress).toBe(1);
    for (let i = 1; i < results.length; i++) expect(results[i].progress).toBeGreaterThanOrEqual(results[i - 1].progress);
  });

  it('ignores low-confidence predictions', () => {
    const c = createConfirmer();
    expect(confirmedIn(hold(c, { label: 'WATER', confidence: 0.5 }, 2000))).toEqual([]);
  });

  it('never confirms the NONE (no sign) class', () => {
    const c = createConfirmer();
    expect(confirmedIn(hold(c, { label: 'NONE', confidence: 0.99 }, 2000))).toEqual([]);
  });

  it('is not fooled by a one-frame flicker', () => {
    const c = createConfirmer();
    const results = [];
    for (let t = 0; t <= 1500; t += FRAME) {
      // every 6th frame the model briefly says something else
      const p = Math.round(t / FRAME) % 6 === 0 ? { label: 'FOOD', confidence: 0.9 } : water;
      results.push(c.update(p, t));
    }
    expect(confirmedIn(results)).toEqual(['WATER']);
  });

  it('can confirm the same sign again after the hand is lowered', () => {
    const c = createConfirmer();
    const first = hold(c, water, 1000, 0);
    const lowered = hold(c, null, 400, 1100);
    const second = hold(c, water, 1000, 1600);
    expect(confirmedIn([...first, ...lowered, ...second])).toEqual(['WATER', 'WATER']);
  });

  it('confirms a different sign straight after, without lowering the hand', () => {
    const c = createConfirmer();
    const a = hold(c, { label: 'ME', confidence: 0.9 }, 1000, 0);
    const b = hold(c, water, 1000, 1033);
    expect(confirmedIn([...a, ...b])).toEqual(['ME', 'WATER']);
  });

  it('starts over when the sign changes before 0.7 s', () => {
    const c = createConfirmer();
    const a = hold(c, { label: 'ME', confidence: 0.9 }, 400, 0);
    const b = hold(c, water, 500, 433);
    expect(confirmedIn([...a, ...b])).toEqual([]);
  });
});
