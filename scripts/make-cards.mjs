// npm run cards — builds src/data/sign-cards.json from data/dataset.json.
// For each core sign it picks the most typical recorded frame (the one closest
// to all the others: the "medoid") and keeps only its 2D hand points. These are
// drawn as hand-skeleton cards in two-way mode, so the cards come from our OWN
// recordings (no ISLRTC/YouTube images). No names or images are stored.
// If public/sign-cards/<SIGN_ID>.(jpg|png|webp|gif) exists, the card shows that photo instead.
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { parseDataset, sampleHands } from '../src/dataset.js';
import { normaliseFrame } from '../src/normalise.js';

const samples = parseDataset(JSON.parse(readFileSync(process.argv[2] || 'data/dataset.json', 'utf8')));
const { signs } = JSON.parse(readFileSync('src/data/signs.json', 'utf8'));
const photoDir = 'public/sign-cards';
const photos = existsSync(photoDir) ? readdirSync(photoDir).filter((f) => /\.(jpe?g|png|webp|gif)$/i.test(f)) : [];

const dist = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s);
};
const r3 = (v) => Math.round(v * 1000) / 1000;

// Which side of the camera image does MediaPipe's "Left" hand appear on? (for drawing taught signs)
const wristX = { Left: [], Right: [] };
for (const s of samples) for (const h of s.hands) if (wristX[h.label]) wristX[h.label].push(h.points[0]);
const mean = (a) => a.reduce((t, v) => t + v, 0) / (a.length || 1);
console.log(`mean wrist x in the camera image: Left-labelled ${mean(wristX.Left).toFixed(2)}, Right-labelled ${mean(wristX.Right).toFixed(2)}`);

const cards = {};
for (const sign of signs.filter((s) => !s.noSign)) {
  const own = samples.filter((s) => s.sign === sign.id);
  if (!own.length) {
    console.log(`${sign.id}: no recordings, no card`);
    continue;
  }
  // Use the team member with the most recordings of this sign (ties: first recorded).
  const byPerson = {};
  for (const s of own) (byPerson[s.person] ??= []).push(s);
  const group = Object.values(byPerson).sort((a, b) => b.length - a.length)[0];
  const feats = group.map((s) => normaliseFrame(sampleHands(s), s.aspect));
  let best = 0;
  let bestSum = Infinity;
  feats.forEach((f, i) => {
    const sum = feats.reduce((t, g) => t + dist(f, g), 0);
    if (sum < bestSum) [best, bestSum] = [i, sum];
  });
  const pick = group[best];
  const photo = photos.find((f) => f.replace(/\.[^.]+$/, '').toUpperCase() === sign.id);
  cards[sign.id] = {
    // x is multiplied by the aspect ratio so the drawing isn't stretched
    hands: pick.hands.map((h) => ({
      points: Array.from({ length: 21 }, (_, j) => [r3(h.points[j * 3] * pick.aspect), r3(h.points[j * 3 + 1])]),
    })),
    ...(photo ? { photo: `/sign-cards/${photo}` } : {}),
  };
  console.log(`${sign.id}: card from ${group.length} frames, ${pick.hands.length} hand(s)${photo ? `, photo ${photo}` : ''}`);
}
writeFileSync('src/data/sign-cards.json', JSON.stringify({ version: 1, cards }) + '\n');
console.log(`\nSaved src/data/sign-cards.json (${Object.keys(cards).length} cards)`);
