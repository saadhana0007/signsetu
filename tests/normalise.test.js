import { describe, it, expect } from 'vitest';
import { normaliseHand, normaliseFrame, handsFromResult, FEATURES, PER_HAND } from '../src/normalise.js';

// A made-up but hand-shaped set of 21 points (not a real sign).
function fakeHand(seed = 1) {
  return Array.from({ length: 21 }, (_, i) => ({
    x: 0.4 + 0.01 * i * Math.cos(i * seed),
    y: 0.6 - 0.012 * i,
    z: -0.002 * i * seed,
  }));
}

const move = (pts, dx, dy, dz = 0) => pts.map((p) => ({ x: p.x + dx, y: p.y + dy, z: p.z + dz }));
// Scale around the wrist, like moving closer to or further from the camera.
const scale = (pts, k) => pts.map((p) => ({ x: pts[0].x + (p.x - pts[0].x) * k, y: pts[0].y + (p.y - pts[0].y) * k, z: pts[0].z + (p.z - pts[0].z) * k }));

function expectClose(a, b) {
  expect(a.length).toBe(b.length);
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));
}

describe('normaliseHand', () => {
  it('puts the wrist at the origin', () => {
    const out = normaliseHand(fakeHand());
    expect(out.slice(0, 3)).toEqual([0, 0, 0]);
  });

  it('is shift invariant (hand anywhere in the frame)', () => {
    const hand = fakeHand();
    expectClose(normaliseHand(hand), normaliseHand(move(hand, 0.25, -0.3, 0.05)));
  });

  it('is scale invariant (near or far from the camera, big or small hands)', () => {
    const hand = fakeHand();
    expectClose(normaliseHand(hand), normaliseHand(scale(hand, 0.4)));
    expectClose(normaliseHand(hand), normaliseHand(scale(hand, 2.5)));
  });

  it('has a largest distance of exactly 1 from the wrist', () => {
    const out = normaliseHand(fakeHand());
    let max = 0;
    for (let i = 0; i < out.length; i += 3) max = Math.max(max, Math.hypot(out[i], out[i + 1]));
    expect(max).toBeCloseTo(1, 6);
  });

  it('uses the aspect ratio so x and y are in the same units', () => {
    const hand = fakeHand();
    // The same hand in a 4:3 frame: MediaPipe's x (and z, which uses x's scale)
    // are fractions of the width, so they shrink by 4/3; y does not.
    const k = 4 / 3;
    const wide = hand.map((p) => ({
      x: hand[0].x + (p.x - hand[0].x) / k,
      y: p.y,
      z: hand[0].z + (p.z - hand[0].z) / k,
    }));
    expectClose(normaliseHand(hand, 1), normaliseHand(wide, 4 / 3));
  });

  it('never returns NaN for a collapsed hand', () => {
    const flat = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
    expect(normaliseHand(flat).every((v) => v === 0)).toBe(true);
  });
});

describe('normaliseFrame', () => {
  it('always returns 126 numbers', () => {
    expect(normaliseFrame([])).toHaveLength(FEATURES);
    expect(normaliseFrame([{ label: 'Left', points: fakeHand() }])).toHaveLength(FEATURES);
  });

  it('zero-fills a missing hand and uses the left/right slots', () => {
    const right = normaliseFrame([{ label: 'Right', points: fakeHand() }]);
    expect(right.slice(0, PER_HAND).every((v) => v === 0)).toBe(true);
    expect(right.slice(PER_HAND).some((v) => v !== 0)).toBe(true);

    const left = normaliseFrame([{ label: 'Left', points: fakeHand() }]);
    expect(left.slice(PER_HAND).every((v) => v === 0)).toBe(true);
  });

  it('keeps the same order whichever hand MediaPipe lists first', () => {
    const L = { label: 'Left', points: fakeHand(1) };
    const R = { label: 'Right', points: fakeHand(2) };
    expect(normaliseFrame([L, R])).toEqual(normaliseFrame([R, L]));
  });

  it('still uses both slots when both hands get the same label', () => {
    const out = normaliseFrame([
      { label: 'Right', points: fakeHand(1) },
      { label: 'Right', points: fakeHand(2) },
    ]);
    expect(out.slice(0, PER_HAND).some((v) => v !== 0)).toBe(true);
    expect(out.slice(PER_HAND).some((v) => v !== 0)).toBe(true);
  });

  it('reads MediaPipe results', () => {
    const hands = handsFromResult({
      landmarks: [fakeHand()],
      handedness: [[{ categoryName: 'Left', score: 0.9 }]],
    });
    expect(hands[0].label).toBe('Left');
  });
});
