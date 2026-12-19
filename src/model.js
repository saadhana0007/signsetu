// Sign classifier network + training helpers. Shared by the Node training
// script (npm run train) and the Train button in scripts/record.html.
// Network: 126 inputs -> 128 -> 64 -> one output per sign (softmax).
import { FEATURES } from './normalise.js';
import { normaliseFrame } from './normalise.js';
import { sampleHands } from './dataset.js';

/** Build the small dense network. */
export function buildModel(tf, numClasses, seed = 42) {
  const init = (s) => tf.initializers.glorotUniform({ seed: seed + s });
  const model = tf.sequential();
  model.add(tf.layers.dense({ inputShape: [FEATURES], units: 128, activation: 'relu', kernelInitializer: init(1) }));
  model.add(tf.layers.dropout({ rate: 0.25, seed: seed + 2 }));
  model.add(tf.layers.dense({ units: 64, activation: 'relu', kernelInitializer: init(3) }));
  model.add(tf.layers.dropout({ rate: 0.25, seed: seed + 4 }));
  model.add(tf.layers.dense({ units: numClasses, activation: 'softmax', kernelInitializer: init(5) }));
  model.compile({ optimizer: tf.train.adam(0.003), loss: 'categoricalCrossentropy', metrics: ['accuracy'] });
  return model;
}

/** Turn stored samples into features + label indexes. Unknown signs are skipped. */
export function toTrainingData(samples, labels) {
  const index = new Map(labels.map((l, i) => [l, i]));
  const xs = [];
  const ys = [];
  const kept = [];
  for (const s of samples) {
    if (!index.has(s.sign)) continue;
    xs.push(normaliseFrame(sampleHands(s), s.aspect));
    ys.push(index.get(s.sign));
    kept.push(s);
  }
  return { xs, ys, samples: kept };
}

/** Small seeded random generator, so splits are the same every run. */
export function seededRandom(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Add a little noise to each training example so the model doesn't memorise exact frames. */
export function augment(xs, ys, copies, rand, noise = 0.03) {
  const outX = [...xs];
  const outY = [...ys];
  for (let c = 0; c < copies; c++) {
    xs.forEach((x, i) => {
      // keep zero-filled (missing) hands exactly zero
      outX.push(x.map((v) => (v === 0 ? 0 : v + (rand() * 2 - 1) * noise)));
      outY.push(ys[i]);
    });
  }
  return { xs: outX, ys: outY };
}

/** Train a model. Returns { model, history }. */
export async function trainModel(tf, xs, ys, numClasses, { epochs = 60, seed = 42, onEpoch } = {}) {
  const rand = seededRandom(seed);
  const aug = augment(xs, ys, 2, rand);
  // shuffle once with our seeded generator (tf's own shuffle is not seeded)
  const order = aug.xs.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const model = buildModel(tf, numClasses, seed);
  const X = tf.tensor2d(order.map((i) => aug.xs[i]));
  const Y = tf.oneHot(tf.tensor1d(order.map((i) => aug.ys[i]), 'int32'), numClasses);
  const history = await model.fit(X, Y, {
    epochs,
    batchSize: 64,
    shuffle: true,
    verbose: 0,
    callbacks: onEpoch ? { onEpochEnd: (epoch, logs) => onEpoch(epoch, logs) } : undefined,
  });
  X.dispose();
  Y.dispose();
  return { model, history };
}

/** Predict label indexes and confidences for many feature rows. */
export function predictBatch(tf, model, xs) {
  return tf.tidy(() => {
    const probs = model.predict(tf.tensor2d(xs));
    const best = tf.argMax(probs, 1).arraySync();
    const conf = tf.max(probs, 1).arraySync();
    return best.map((b, i) => ({ index: b, confidence: conf[i] }));
  });
}

/**
 * Save a trained model as the three files the app loads from public/model/:
 * model.json, weights.bin and labels.json. writeFile(name, data) does the writing
 * (Node: fs.writeFileSync; browser: a download).
 */
export async function saveModelFiles(tf, model, labels, extra, writeFile, gate = null) {
  if (gate) await writeFile('gate.json', JSON.stringify(gate));
  let saved;
  await model.save(
    tf.io.withSaveHandler(async (artifacts) => {
      saved = artifacts;
      return { modelArtifactsInfo: { dateSaved: new Date(), modelTopologyType: 'JSON' } };
    }),
  );
  const parts = Array.isArray(saved.weightData) ? saved.weightData : [saved.weightData];
  const weights = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let offset = 0;
  for (const p of parts) {
    weights.set(new Uint8Array(p), offset);
    offset += p.byteLength;
  }
  await writeFile('weights.bin', weights);
  await writeFile(
    'model.json',
    JSON.stringify({
      modelTopology: saved.modelTopology,
      format: 'layers-model',
      generatedBy: 'SignSetu',
      weightsManifest: [{ paths: ['weights.bin'], weights: saved.weightSpecs }],
    }),
  );
  await writeFile('labels.json', JSON.stringify({ labels, ...extra, date: new Date().toISOString() }, null, 2));
}

/** Gate items for buildGate(): one average per sign per person. NONE is left out (it is never "accepted"). */
export function gateItems(data, noSign) {
  return data.samples
    .map((s, i) => ({ label: s.sign, group: s.person, features: data.xs[i] }))
    .filter((it) => it.label !== noSign);
}

/** Accuracy and the most common mix-ups, for the training report. */
export function evaluate(preds, ys, labels) {
  let correct = 0;
  const perClass = labels.map(() => ({ right: 0, total: 0 }));
  const mixups = {};
  preds.forEach((p, i) => {
    const truth = ys[i];
    perClass[truth].total++;
    if (p.index === truth) {
      correct++;
      perClass[truth].right++;
    } else {
      const key = `${labels[truth]} -> ${labels[p.index]}`;
      mixups[key] = (mixups[key] || 0) + 1;
    }
  });
  return {
    accuracy: ys.length ? correct / ys.length : 0,
    perClass: Object.fromEntries(labels.map((l, i) => [l, perClass[i]])),
    mixups: Object.entries(mixups).sort((a, b) => b[1] - a[1]),
  };
}
