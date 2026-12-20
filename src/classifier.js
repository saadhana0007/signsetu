// Sign classifier: loads the trained TF.js model from /model and predicts a label
// + confidence from a 126-number feature vector. (Taught signs via kNN: Phase 5.)
import { tf } from './tf.js';
import { gateRatio, gateDistance } from './gate.js';

const BASE = '/model/';

async function fetchJson(name, optional = false) {
  const r = await fetch(BASE + name);
  if (!r.ok) {
    if (optional) return null;
    throw new Error(`${name} HTTP ${r.status}`);
  }
  return r.json();
}

/** Load the model once. Uses the CPU backend: for a model this small it is
 *  fast (about 0.2 ms) and leaves the GPU to MediaPipe. */
export async function loadClassifier() {
  await tf.setBackend('cpu');
  const [model, meta, gate] = await Promise.all([
    tf.loadLayersModel(BASE + 'model.json'),
    fetchJson('labels.json'),
    fetchJson('gate.json', true),
  ]);
  return { model, labels: meta.labels, noSign: meta.noSign, gate };
}

/**
 * Predict one frame. Returns { label, confidence, raw, gated, ratio }.
 * If the hand doesn't look like the training examples of the predicted sign,
 * the label becomes the no-sign class (raw keeps what the network guessed).
 * ratio = how far the hand is from that sign's examples (<= 1 accepted; lower = closer).
 */
export function classify(classifier, features) {
  const probs = tf.tidy(() => classifier.model.predict(tf.tensor2d([features])).dataSync());
  const top = topLabel(probs, classifier.labels);
  const checked = classifier.gate && top.label !== classifier.noSign;
  const ratio = checked ? gateRatio(classifier.gate, top.label, features) : 0;
  // distance to the sign's average hand: lets combine() compare with taught signs fairly
  const distance = checked ? gateDistance(classifier.gate, top.label, features) : undefined;
  if (ratio > 1) {
    return { label: classifier.noSign, confidence: top.confidence, raw: top.label, gated: true, ratio, distance };
  }
  return { ...top, raw: top.label, gated: false, ratio, distance };
}

/** Pick the most likely label from a probability list. */
export function topLabel(probs, labels) {
  let best = 0;
  for (let i = 1; i < probs.length; i++) if (probs[i] > probs[best]) best = i;
  return { label: labels[best], confidence: probs[best] };
}
