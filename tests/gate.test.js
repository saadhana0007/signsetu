import { describe, it, expect } from 'vitest';
import { buildGate, gateRatio, passesGate } from '../src/gate.js';

const near = (base, d) => base.map((v, i) => v + (i % 2 ? d : -d));
const A = [1, 0, 0, 0];
const B = [0, 0, 1, 0];
const items = [];
for (let k = 0; k < 20; k++) {
  items.push({ label: 'A', group: 'p1', features: near(A, 0.01 * (k % 5)) });
  items.push({ label: 'B', group: 'p1', features: near(B, 0.01 * (k % 5)) });
}

describe('unknown-hand gate', () => {
  const gate = buildGate(items);

  it('accepts a hand that looks like the predicted sign', () => {
    expect(passesGate(gate, 'A', near(A, 0.02))).toBe(true);
  });

  it('rejects a hand far from every example of the predicted sign', () => {
    expect(passesGate(gate, 'A', [0, 1, 0, 1])).toBe(false);
  });

  it('rejects when the hand looks like a different sign than predicted', () => {
    expect(passesGate(gate, 'A', B)).toBe(false);
  });

  it('keeps one average per person, so two signing styles both pass', () => {
    const styled = [
      ...items,
      ...Array.from({ length: 20 }, () => ({ label: 'A', group: 'p2', features: [0, 0, 0, 1] })),
    ];
    const g = buildGate(styled);
    expect(g.centroids.filter((c) => c.label === 'A')).toHaveLength(2);
    expect(passesGate(g, 'A', A)).toBe(true);
    expect(passesGate(g, 'A', [0, 0, 0, 1])).toBe(true);
  });

  it('treats an unknown label as not passing', () => {
    expect(gateRatio(gate, 'NOPE', A)).toBe(Infinity);
  });

  it('lets everything through when there is no gate file', () => {
    expect(passesGate(null, 'A', [9, 9, 9, 9])).toBe(true);
  });
});
