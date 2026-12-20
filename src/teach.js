// Teach a sign in ~15 seconds: record 5 short takes and the sign works at once.
// No retraining: taught signs are matched by k-nearest-neighbours against the
// recorded examples, and they are saved in this browser (localStorage).
//
// Why our own small kNN instead of @tensorflow-models/knn-classifier: that
// package always picks one of the taught signs, it cannot say "none of these".
// With one taught sign, every hand would match it at 100%. Here a hand only
// matches if it is genuinely close to the recorded examples.
//
// Teaching a name that is already a core sign (e.g. "water") adds a personal
// variant of that sign: useful for a new signer whose style the model hasn't seen.

const STORAGE_KEY = 'signsetu.taught.v1';
export const TEACH = {
  takes: 5, // CLAUDE.md: record the sign 5 times
  framesPerTake: 8, // 8 frames, 0.1 s apart = 0.8 s per take
  intervalMs: 100,
  readyMs: 1200, // pause before each take, so the signer can reset
  maxTakeMs: 3000, // give up on a take if no hand is seen
  k: 3, // neighbours that must agree
  // Max average distance to the 3 nearest examples. Measured on our dataset
  // (teach from one person's frames, re-sign with the hand tilted):
  //   0.4 -> tilted 15°: 0% matched (too strict: re-signed signs were not recognised)
  //   1.0 -> tilted 15°: 88% matched; other signs' frames 1% (and combine() lets
  //          the core sign win when the hand is closer to it); random / no-sign hands 0.
  maxDistance: 1.0,
  maxSigns: 20,
};

const dist = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s);
};

/** "thank you!" -> "THANK_YOU". Empty string if nothing usable is left. */
export function signId(name) {
  return String(name || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
}

/**
 * Turn the teach form into a sign. A name matching a core sign (id or English word)
 * becomes a variant of it and keeps the core sign's Tamil word.
 */
export function resolveSign({ en, ta }, coreSigns) {
  const id = signId(en);
  if (!id) throw new Error('Type a name for the sign (English).');
  const core = coreSigns.find((s) => !s.noSign && (s.id === id || signId(s.en) === id));
  if (core) return { id: core.id, en: core.en, ta: core.ta, variant: true };
  if (coreSigns.some((s) => s.noSign && s.id === id)) throw new Error(`"${en}" is reserved.`);
  return { id, en: String(en).trim(), ta: String(ta || '').trim(), variant: false };
}

// ---- Storage -----------------------------------------------------------------

/** A taught-signs store. storage = localStorage (or a fake in tests). */
export function createTaughtStore(storage = globalThis.localStorage) {
  let signs = [];
  try {
    const raw = JSON.parse(storage?.getItem(STORAGE_KEY) || '{"signs":[]}');
    signs = Array.isArray(raw.signs) ? raw.signs.filter((s) => s.id && Array.isArray(s.samples) && s.samples.length) : [];
  } catch {
    signs = [];
  }
  const save = () => {
    try {
      storage?.setItem(STORAGE_KEY, JSON.stringify({ version: 1, signs }));
      return true;
    } catch {
      return false; // storage full or blocked: still works until reload
    }
  };
  return {
    get signs() {
      return signs.map(({ samples, ...rest }) => ({ ...rest, count: samples.length }));
    },
    get all() {
      return signs;
    },
    info(id) {
      const s = signs.find((x) => x.id === id);
      return s ? { id: s.id, en: s.en, ta: s.ta } : null;
    },
    /** Add (or replace) a taught sign. Returns whether it was saved for after a reload. */
    add({ id, en, ta, variant = false }, samples) {
      if (!samples.length) throw new Error('No samples recorded.');
      const others = signs.filter((s) => s.id !== id);
      if (others.length >= TEACH.maxSigns) throw new Error(`You can teach up to ${TEACH.maxSigns} signs. Delete one first.`);
      const round = (v) => Math.round(v * 1e4) / 1e4;
      signs = [...others, { id, en, ta, variant, created: Date.now(), samples: samples.map((f) => f.map(round)) }];
      return save();
    },
    remove(id) {
      signs = signs.filter((s) => s.id !== id);
      save();
    },
  };
}

// ---- Matching ----------------------------------------------------------------

/**
 * Does this hand match a taught sign?
 * Returns { label, confidence, distance, ratio } or null.
 * confidence = share of the k nearest examples that agree; ratio = distance / maxDistance (<= 1 accepted).
 */
export function matchTaught(taught, features, { k = TEACH.k, maxDistance = TEACH.maxDistance } = {}) {
  // Two hands = twice as many numbers that can wobble, so distances are ~√2 larger:
  // scale the limit (measured: a two-hand sign re-signed 15° tilted sits at ~1.1).
  const limit = maxDistance * Math.sqrt(handsIn(features));
  const near = [];
  for (const s of taught) for (const ex of s.samples) near.push({ id: s.id, d: dist(features, ex) });
  if (!near.length) return null;
  near.sort((a, b) => a.d - b.d);
  const top = near.slice(0, k);
  const votes = {};
  for (const n of top) votes[n.id] = (votes[n.id] || 0) + 1;
  const [label, count] = Object.entries(votes).sort((a, b) => b[1] - a[1])[0];
  const mine = top.filter((n) => n.id === label);
  const distance = mine.reduce((t, n) => t + n.d, 0) / mine.length;
  if (distance > limit) return null;
  return { label, confidence: count / top.length, distance, ratio: distance / limit };
}

/** How many hands are in a 126-number vector (a missing hand is all zeros). At least 1. */
export function handsIn(features) {
  let n = 0;
  for (let h = 0; h < 2; h++) if (features.slice(h * 63, h * 63 + 63).some((v) => v !== 0)) n++;
  return Math.max(1, n);
}

/**
 * Combine the neural net (core signs) and the kNN (taught signs).
 * Both must be accepted on their own; if both are, take the one the hand is
 * actually closer to: the taught examples (knn.distance) or the core sign's
 * average hand (nn.distance). Both are distances in the same feature space.
 */
export function combine(nn, knn, { threshold = 0.8, noSign = 'NONE' } = {}) {
  const nnOk = nn && nn.label !== noSign && !nn.gated && nn.confidence >= threshold;
  const knnOk = knn && knn.confidence >= threshold;
  if (nnOk && knnOk) {
    const taughtCloser = Number.isFinite(nn.distance) ? knn.distance <= nn.distance : (knn.ratio ?? 1) < (nn.ratio ?? 1);
    return taughtCloser ? { ...knn, from: 'taught' } : { ...nn, from: 'model' };
  }
  if (knnOk) return { ...knn, from: 'taught' };
  if (nn) return { ...nn, from: 'model' };
  return null;
}

// ---- Recording ------------------------------------------------------------------

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Record the takes. getFeatures() returns the current 126-number hand vector,
 * or null when no hand is visible. onProgress({ take, of, phase, frames }) drives the UI.
 */
export async function recordTakes(getFeatures, { onProgress = () => {}, sleep = wait, signal, ...opts } = {}) {
  const cfg = { ...TEACH, ...opts };
  const samples = [];
  for (let take = 1; take <= cfg.takes; take++) {
    onProgress({ take, of: cfg.takes, phase: 'ready', frames: 0 });
    await sleep(cfg.readyMs);
    let frames = 0;
    let waited = 0;
    while (frames < cfg.framesPerTake) {
      if (signal?.aborted) throw new Error('Teaching cancelled.');
      if (waited > cfg.maxTakeMs) throw new Error('No hand seen. Keep your hand inside the camera view and try again.');
      const f = getFeatures();
      if (f) {
        samples.push([...f]);
        frames++;
        onProgress({ take, of: cfg.takes, phase: 'recording', frames });
      }
      await sleep(cfg.intervalMs);
      waited += cfg.intervalMs;
    }
  }
  onProgress({ take: cfg.takes, of: cfg.takes, phase: 'done', frames: cfg.framesPerTake });
  return samples;
}
