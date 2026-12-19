// npm run train — trains the sign model from data/dataset.json and saves it to public/model/.
// Also measures accuracy on samples the model did NOT train on, so the numbers are honest:
//   1. random 80/20 split (optimistic: test frames come from the same recordings)
//   2. cross-person: train on one team member, test on the other (hardest, most realistic)
//   3. random-hand probe: made-up hand shapes should give "no sign"
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import * as tf from '@tensorflow/tfjs';
import { parseDataset } from '../src/dataset.js';
import { toTrainingData, trainModel, predictBatch, evaluate, seededRandom, saveModelFiles, gateItems } from '../src/model.js';
import { buildGate, passesGate } from '../src/gate.js';

const DATASET = process.argv[2] || 'data/dataset.json';
const OUT_DIR = 'public/model';
const EPOCHS = 60;
const THRESHOLD = 0.8; // same as src/confirm.js
const GATE_MARGIN = 1.5; // chosen by experiment: keeps known signs, rejects random/untrained hands

await tf.setBackend('cpu');
const samples = parseDataset(JSON.parse(readFileSync(DATASET, 'utf8')));
const { signs } = JSON.parse(readFileSync('src/data/signs.json', 'utf8'));
const labels = signs.map((s) => s.id);
const noSign = signs.find((s) => s.noSign)?.id;
const data = toTrainingData(samples, labels);
const people = [...new Set(data.samples.map((s) => s.person))];
console.log(`dataset: ${data.xs.length} samples, ${labels.length} classes, people: ${people.join(', ')}`);

const pct = (v) => `${(v * 100).toFixed(1)}%`;
const subset = (idx) => ({ xs: idx.map((i) => data.xs[i]), ys: idx.map((i) => data.ys[i]), samples: idx.map((i) => data.samples[i]) });

/** What the app would do: a sign is only accepted if confident, not NONE, and it passes the gate. */
function accepted(p, features, gate) {
  return labels[p.index] !== noSign && p.confidence >= THRESHOLD && passesGate(gate, labels[p.index], features);
}

async function trainAndTest(trainIdx, testIdx, name) {
  const tr = subset(trainIdx);
  const te = subset(testIdx);
  const { model } = await trainModel(tf, tr.xs, tr.ys, labels.length, { epochs: EPOCHS });
  const gate = buildGate(gateItems(tr, noSign), { margin: GATE_MARGIN });
  const preds = predictBatch(tf, model, te.xs);
  const result = evaluate(preds, te.ys, labels);
  // with the app's rules: how many real signs are accepted correctly / wrongly
  let right = 0;
  let wrong = 0;
  let real = 0;
  preds.forEach((p, k) => {
    if (labels[te.ys[k]] === noSign) return;
    real++;
    if (accepted(p, te.xs[k], gate)) p.index === te.ys[k] ? right++ : wrong++;
  });
  console.log(`\n${name}: ${pct(result.accuracy)} of ${testIdx.length} unseen samples classified correctly`);
  console.log(`  with threshold + gate: ${right}/${real} real signs accepted correctly, ${wrong} accepted wrongly`);
  if (result.mixups.length) console.log('  mix-ups:', result.mixups.slice(0, 6).map(([k, v]) => `${k} (${v})`).join(', '));
  return { model, gate, result };
}

// ---- 1. Random 80/20 split, stratified per sign ----------------------------
const rand = seededRandom(7);
const trainIdx = [];
const testIdx = [];
labels.forEach((_, c) => {
  const idx = data.ys.map((y, i) => (y === c ? i : -1)).filter((i) => i >= 0);
  idx.sort(() => rand() - 0.5);
  const cut = Math.round(idx.length * 0.8);
  trainIdx.push(...idx.slice(0, cut));
  testIdx.push(...idx.slice(cut));
});
const split = await trainAndTest(trainIdx, testIdx, 'Random 80/20 split');

// ---- 2. Random-hand probe ----------------------------------------------------
let seed = 1;
const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const randomHands = Array.from({ length: 500 }, () => {
  const f = new Array(126).fill(0);
  for (const h of r() < 0.5 ? [1] : [0, 1]) {
    for (let j = 1; j < 21; j++) {
      const a = r() * Math.PI * 2;
      const d = 0.2 + r() * 0.8;
      f[h * 63 + j * 3] = Math.cos(a) * d;
      f[h * 63 + j * 3 + 1] = Math.sin(a) * d;
      f[h * 63 + j * 3 + 2] = (r() - 0.5) * 0.3;
    }
  }
  return f;
});
const rp = predictBatch(tf, split.model, randomHands);
console.log(
  `\nRandom-hand probe: ${rp.filter((p, k) => accepted(p, randomHands[k], null)).length}/500 accepted without gate, ` +
    `${rp.filter((p, k) => accepted(p, randomHands[k], split.gate)).length}/500 with gate`,
);
split.model.dispose();

// ---- 3. Cross-person ------------------------------------------------------
if (people.length >= 2) {
  for (const p of people) {
    const tr = data.samples.map((s, i) => (s.person !== p ? i : -1)).filter((i) => i >= 0);
    const te = data.samples.map((s, i) => (s.person === p ? i : -1)).filter((i) => i >= 0);
    const { model } = await trainAndTest(tr, te, `Cross-person (train on ${people.filter((q) => q !== p).join(', ')}, test on ${p})`);
    model.dispose();
  }
}

// ---- 4. Final model on all data, saved for the app -------------------------
const { model } = await trainModel(tf, data.xs, data.ys, labels.length, { epochs: EPOCHS });
const gate = buildGate(gateItems(data, noSign), { margin: GATE_MARGIN });
mkdirSync(OUT_DIR, { recursive: true });
await saveModelFiles(
  tf,
  model,
  labels,
  { noSign, threshold: THRESHOLD, trainedOn: data.xs.length, people: people.length },
  (name, content) => writeFileSync(`${OUT_DIR}/${name}`, content),
  gate,
);
console.log(`\nSaved ${OUT_DIR}/model.json, weights.bin, labels.json, gate.json (trained on all ${data.xs.length} samples)`);
