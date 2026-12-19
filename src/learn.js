// Learning mode: teaches the signs to hearing people (classmates, shopkeepers).
// Pick a sign (or a random one), see its card, make it in the camera: the app
// says whether it recognised the right sign.

/** A random sign id, never the same as the last one (when there is a choice). */
export function pickNext(ids, lastId = null, rng = Math.random) {
  const pool = ids.length > 1 ? ids.filter((id) => id !== lastId) : ids;
  return pool[Math.floor(rng() * pool.length)] ?? null;
}

/** Compare the confirmed sign with the one being practised. */
export function checkAttempt(target, confirmed) {
  if (!target || !confirmed) return null;
  return confirmed === target ? 'correct' : 'wrong';
}

/** Running score for a practice session. */
export function createScore() {
  let correct = 0;
  let tries = 0;
  return {
    record(result) {
      if (!result) return;
      tries++;
      if (result === 'correct') correct++;
    },
    get text() {
      return tries ? `${correct} / ${tries} correct` : '';
    },
    get correct() {
      return correct;
    },
    get tries() {
      return tries;
    },
  };
}
