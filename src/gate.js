// "Does this hand look like anything we trained on?"
// The neural net always picks *some* sign, even for a hand shape it has never
// seen. The gate stores the average hand shape of each sign for each person
// (plus how far real examples spread around it). A prediction is only accepted
// if the live hand is close enough to one of the predicted sign's averages;
// otherwise we answer "no sign".

const dist = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s);
};

function quantile(sorted, q) {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1)));
  return sorted[i];
}

/**
 * Build the gate.
 * items: [{ label, group, features }]  (group = person, so each signing style gets its own average)
 * margin: how much wider than the spread of real examples we still accept.
 */
// 2.0 chosen by experiment (scripts/train.mjs numbers): at 1.5, tilting the hands
// by 15° rejected half of real WANT frames although the network still said WANT;
// at 2.0 those are accepted, no wrong sign is accepted, and random hands still
// can't pass the 0.7 s hold.
export const GATE_MARGIN = 2.0;

/**
 * neighbourFraction: a sign recorded very steadily gets a tiny radius from its own
 * spread alone, so a slightly different hand angle is rejected (this broke HELP).
 * The radius may therefore also grow to this fraction of the distance to the
 * nearest average of a DIFFERENT sign: never more than halfway, so signs don't overlap.
 */
// 0.5 chosen by experiment: hands tilted 15° accepted 53% -> 69% (HELP 0% -> 46%),
// with no extra wrong signs, random hands or recorded no-sign hands accepted.
export const GATE_NEIGHBOUR_FRACTION = 0.5;

export function buildGate(items, { quantileQ = 0.98, margin = GATE_MARGIN, minRadius = 0.15, neighbourFraction = GATE_NEIGHBOUR_FRACTION } = {}) {
  const groups = new Map();
  for (const it of items) {
    const key = `${it.label}\u0000${it.group}`;
    if (!groups.has(key)) groups.set(key, { label: it.label, rows: [] });
    groups.get(key).rows.push(it.features);
  }
  const centroids = [];
  for (const { label, rows } of groups.values()) {
    const c = rows[0].map((_, i) => rows.reduce((t, r) => t + r[i], 0) / rows.length);
    const spread = rows.map((r) => dist(r, c)).sort((a, b) => a - b);
    centroids.push({ label, c, r: Math.max(minRadius, quantile(spread, quantileQ) * margin) });
  }
  // Let steadily-recorded signs grow towards (never past) their nearest different sign.
  if (neighbourFraction > 0) {
    for (const k of centroids) {
      let nearest = Infinity;
      for (const o of centroids) if (o.label !== k.label) nearest = Math.min(nearest, dist(k.c, o.c));
      if (Number.isFinite(nearest)) k.r = Math.max(k.r, nearest * Math.min(neighbourFraction, 0.5));
    }
  }
  for (const k of centroids) {
    k.c = k.c.map((v) => Math.round(v * 1e4) / 1e4);
    k.r = Math.round(k.r * 1e4) / 1e4;
  }
  return { version: 1, quantile: quantileQ, margin, neighbourFraction, centroids };
}

/** Distance from this hand to the nearest average hand of the sign (Infinity if unknown). */
export function gateDistance(gate, label, features) {
  let best = Infinity;
  for (const k of gate.centroids) if (k.label === label) best = Math.min(best, dist(features, k.c));
  return best;
}

/** How close is this hand to the predicted sign? ratio <= 1 means "looks like it". */
export function gateRatio(gate, label, features) {
  let best = Infinity;
  for (const k of gate.centroids) {
    if (k.label !== label) continue;
    best = Math.min(best, dist(features, k.c) / k.r);
  }
  return best;
}

export function passesGate(gate, label, features) {
  return !gate || gateRatio(gate, label, features) <= 1;
}
