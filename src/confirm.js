// Hold-to-confirm: a sign only counts after it is held steadily for 0.7 s
// above the confidence threshold. Stops flicker and double-speaking.
//
// Per frame, call update(prediction, nowMs) with:
//   prediction = { label, confidence } or null (no hands)
// It returns:
//   { label, progress (0..1), confirmed: label | null }
// `confirmed` is set on exactly one frame per hold. The same sign can only be
// confirmed again after the hand is lowered or changes to another sign.

export const DEFAULTS = {
  holdMs: 700,
  threshold: 0.8, // chosen from the held-out test in npm run train
  smoothFrames: 5, // majority vote over the last few frames
  noSign: 'NONE',
};

export function createConfirmer(options = {}) {
  const cfg = { ...DEFAULTS, ...options };
  let recent = []; // last few accepted labels (or null)
  let candidate = null;
  let since = 0;
  let lastConfirmed = null; // blocks repeats until released

  function smoothedLabel() {
    const counts = {};
    for (const l of recent) if (l) counts[l] = (counts[l] || 0) + 1;
    let best = null;
    let bestCount = 0;
    for (const [l, c] of Object.entries(counts)) if (c > bestCount) [best, bestCount] = [l, c];
    // need a clear majority of the recent frames
    return bestCount > recent.length / 2 ? best : null;
  }

  function update(prediction, now) {
    const accepted =
      prediction && prediction.confidence >= cfg.threshold && prediction.label !== cfg.noSign ? prediction.label : null;
    recent.push(accepted);
    if (recent.length > cfg.smoothFrames) recent.shift();
    const label = smoothedLabel();

    if (!label) {
      candidate = null;
      lastConfirmed = null; // hand lowered / no sign: the next sign can count again
      return { label: null, progress: 0, confirmed: null };
    }
    if (label !== candidate) {
      candidate = label;
      since = now;
      if (label !== lastConfirmed) lastConfirmed = null;
    }
    if (label === lastConfirmed) return { label, progress: 1, confirmed: null }; // already said; wait for release

    const progress = Math.min(1, (now - since) / cfg.holdMs);
    if (progress >= 1) {
      lastConfirmed = label;
      return { label, progress: 1, confirmed: label };
    }
    return { label, progress, confirmed: null };
  }

  function reset() {
    recent = [];
    candidate = null;
    lastConfirmed = null;
  }

  return { update, reset, config: cfg };
}
