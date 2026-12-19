// Training dataset: raw hand landmarks only (never images or video).
// We store raw points, not features, so normalise.js can still change later.
//
// Sample: { id, sign, person, aspect, hands: [{ label, points: [x,y,z, ...63] }], t }

export const DATASET_VERSION = 1;

/** Compact a MediaPipe result into a sample (numbers rounded to keep the file small). */
export function makeSample(result, { sign, person, aspect }) {
  const round = (v) => Math.round(v * 1e5) / 1e5;
  return {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    sign,
    person,
    aspect: round(aspect),
    t: Date.now(),
    hands: result.landmarks.map((pts, i) => ({
      label: result.handedness?.[i]?.[0]?.categoryName ?? null,
      points: pts.flatMap((p) => [round(p.x), round(p.y), round(p.z)]),
    })),
  };
}

/** Turn a stored sample back into the { label, points: [{x,y,z}] } list normalise.js takes. */
export function sampleHands(sample) {
  return sample.hands.map((h) => {
    const points = [];
    for (let i = 0; i < h.points.length; i += 3) points.push({ x: h.points[i], y: h.points[i + 1], z: h.points[i + 2] });
    return { label: h.label, points };
  });
}

/** Counts per sign per person: { WATER: { Priya: 40, total: 40 }, ... } */
export function countSamples(samples) {
  const counts = {};
  for (const s of samples) {
    counts[s.sign] ??= { total: 0 };
    counts[s.sign][s.person] = (counts[s.sign][s.person] || 0) + 1;
    counts[s.sign].total++;
  }
  return counts;
}

/** Merge two sample lists, skipping duplicates (same id). Used to combine team members' files. */
export function mergeSamples(a, b) {
  const seen = new Set(a.map((s) => s.id));
  return [...a, ...b.filter((s) => !seen.has(s.id))];
}

/** Check a parsed dataset file. Returns its samples or throws a clear error. */
export function parseDataset(json) {
  if (!json || !Array.isArray(json.samples)) throw new Error('Not a SignSetu dataset (no "samples" list).');
  for (const s of json.samples) {
    if (!s.id || !s.sign || !Array.isArray(s.hands)) throw new Error('A sample is missing id, sign or hands.');
    for (const h of s.hands) {
      if (!Array.isArray(h.points) || h.points.length !== 63) throw new Error(`Sample ${s.id}: each hand needs 63 numbers.`);
    }
  }
  return json.samples;
}

export function datasetFile(samples) {
  return { version: DATASET_VERSION, created: new Date().toISOString(), samples };
}
