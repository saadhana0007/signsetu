import { describe, it, expect } from 'vitest';
import { buildGate, gateRatio, gateDistance, passesGate } from '../src/gate.js';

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

  it('a steadily recorded sign may grow towards (never past halfway to) its nearest other sign', () => {
    // A and B are 1.41 apart; recorded so steadily that the spread alone gives a tiny radius
    const strict = buildGate(items, { neighbourFraction: 0 });
    const roomy = buildGate(items, { neighbourFraction: 0.5 });
    const tilted = near(A, 0.25); // a re-signed A, a bit different from the recording
    expect(passesGate(strict, 'A', tilted)).toBe(false); // the HELP problem
    expect(passesGate(roomy, 'A', tilted)).toBe(true);
    expect(passesGate(roomy, 'A', B)).toBe(false); // still never accepts the other sign
    expect(roomy.centroids.every((c) => c.r <= Math.SQRT2 / 2 + 1e-4)).toBe(true);
  });

  it('gives the real distance to a sign, for comparing with taught signs', () => {
    expect(gateDistance(gate, 'A', A)).toBeLessThan(0.05);
    expect(gateDistance(gate, 'NOPE', A)).toBe(Infinity);
  });
});
