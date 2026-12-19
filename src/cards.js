// Sign cards for two-way mode: a hand-skeleton drawing of each sign, made from
// our own recorded landmarks (src/data/sign-cards.json), or from a taught sign's
// examples. A photo in public/sign-cards/ is used instead when one exists.

// MediaPipe's 21-point hand: wrist, then 4 points per finger.
export const CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4], // thumb
  [0, 5], [5, 6], [6, 7], [7, 8], // index
  [5, 9], [9, 10], [10, 11], [11, 12], // middle
  [9, 13], [13, 14], [14, 15], [15, 16], // ring
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17], // little finger + palm
];

/**
 * A taught sign only has normalised features (each hand relative to its own wrist).
 * Lay its hands out side by side as the camera saw them: MediaPipe's "Left" hand
 * (slot 0) appears on the RIGHT of the camera image (measured on our dataset).
 */
export function featuresToHands(features) {
  const hands = [];
  [1, 0].forEach((slot, i) => {
    const part = features.slice(slot * 63, slot * 63 + 63);
    if (part.every((v) => v === 0)) return;
    hands.push({ points: Array.from({ length: 21 }, (_, j) => [part[j * 3] + i * 2.4, part[j * 3 + 1]]) });
  });
  return hands;
}

/** Fit all points into a w x h box with padding. Returns a function [x, y] -> [px, py]. */
export function fitBox(hands, w, h, pad = 0.12) {
  const pts = hands.flatMap((hd) => hd.points);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min((w * (1 - 2 * pad)) / (maxX - minX || 1), (h * (1 - 2 * pad)) / (maxY - minY || 1));
  const ox = (w - (maxX - minX) * scale) / 2;
  const oy = (h - (maxY - minY) * scale) / 2;
  return ([x, y]) => [ox + (x - minX) * scale, oy + (y - minY) * scale];
}

const HAND_COLOURS = ['#ffd23f', '#5ec8ff'];

/** Draw the hand skeleton(s) on a canvas. */
export function drawSkeleton(canvas, hands) {
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  ctx.clearRect(0, 0, w, h);
  if (!hands?.length) return;
  const map = fitBox(hands, w, h);
  const lw = Math.max(2, w / 45);
  hands.forEach((hand, i) => {
    const pts = hand.points.map(map);
    ctx.strokeStyle = HAND_COLOURS[i % 2];
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const [a, b] of CONNECTIONS) {
      ctx.moveTo(...pts[a]);
      ctx.lineTo(...pts[b]);
    }
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    for (const [x, y] of pts) {
      ctx.beginPath();
      ctx.arc(x, y, lw * 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

/**
 * Build one card element.
 * sign: { id, en, ta }; art: { photo?, hands? } (hands as drawn by drawSkeleton).
 */
export function makeCard(sign, art = {}) {
  const card = document.createElement('figure');
  card.className = 'sign-card';
  if (art.photo) {
    const img = Object.assign(document.createElement('img'), { src: art.photo, alt: `ISL sign for ${sign.en}`, loading: 'lazy' });
    card.append(img);
  } else if (art.hands?.length) {
    const canvas = Object.assign(document.createElement('canvas'), { width: 220, height: 180 });
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', `Hand shape for the sign ${sign.en}`);
    drawSkeleton(canvas, art.hands);
    card.append(canvas);
  } else {
    card.append(Object.assign(document.createElement('div'), { className: 'no-art', textContent: '✋' }));
  }
  const cap = document.createElement('figcaption');
  cap.append(
    Object.assign(document.createElement('span'), { className: 'ta', lang: 'ta', textContent: sign.ta || sign.en }),
    Object.assign(document.createElement('span'), { className: 'en', textContent: sign.id }),
  );
  card.append(cap);
  return card;
}
