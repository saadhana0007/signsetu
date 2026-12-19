// Turns MediaPipe hand landmarks into a fixed 126-number feature vector:
//   2 hands x 21 points x (x, y, z), left-hand slot first, then right-hand slot.
// Each hand is made relative to its wrist and divided by its size, so the
// position in the frame, the distance from the camera and the hand size don't matter.
// A missing hand is filled with zeros. Use this SAME function when recording and predicting.

export const POINTS = 21;
export const PER_HAND = POINTS * 3; // 63
export const FEATURES = PER_HAND * 2; // 126

/**
 * Normalise one hand.
 * points: 21 {x, y, z} in MediaPipe's 0..1 image coordinates.
 * aspect: video width / height, so x and y are in the same units (pixels, not %).
 */
export function normaliseHand(points, aspect = 1) {
  const wrist = points[0];
  const rel = points.map((p) => [(p.x - wrist.x) * aspect, p.y - wrist.y, (p.z - wrist.z) * aspect]);

  // Hand size = the furthest point from the wrist (in the image plane).
  let size = 0;
  for (const [x, y] of rel) size = Math.max(size, Math.hypot(x, y));
  if (!(size > 1e-6)) return new Array(PER_HAND).fill(0); // degenerate: avoid NaN

  const out = new Array(PER_HAND);
  rel.forEach(([x, y, z], i) => {
    out[i * 3] = x / size;
    out[i * 3 + 1] = y / size;
    out[i * 3 + 2] = z / size;
  });
  return out;
}

/**
 * Normalise a whole frame.
 * hands: [{ label: "Left" | "Right", points: [21 x {x, y, z}] }, ...] (0, 1 or 2 hands)
 * Returns an array of 126 numbers.
 */
export function normaliseFrame(hands, aspect = 1) {
  const slots = [null, null]; // [Left, Right]
  const unplaced = [];
  for (const hand of hands.slice(0, 2)) {
    const slot = hand.label === 'Left' ? 0 : hand.label === 'Right' ? 1 : -1;
    if (slot >= 0 && !slots[slot]) slots[slot] = hand;
    else unplaced.push(hand); // unknown label, or both hands got the same label
  }
  for (const hand of unplaced) {
    const free = slots.indexOf(null);
    if (free >= 0) slots[free] = hand;
  }
  return slots.flatMap((hand) => (hand ? normaliseHand(hand.points, aspect) : new Array(PER_HAND).fill(0)));
}

/** Convert a MediaPipe HandLandmarkerResult into the { label, points } list used above. */
export function handsFromResult(result) {
  return result.landmarks.map((points, i) => ({
    label: result.handedness?.[i]?.[0]?.categoryName ?? null,
    points,
  }));
}
