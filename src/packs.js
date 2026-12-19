// Context packs: ready phrases for the hospital, the bus stand / e-Sevai counter
// and the shop. Tapping a phrase speaks it at once (no signing needed); while
// signing, phrases that match the signed words move to the top.
import { phraseKey } from './phrases.js';

/**
 * The phrases of a pack, as [{ key, keywords, en, ta, match }].
 * keywords: the signs signed so far. Phrases containing them in order come
 * first (best: starting with them), so the pack works as an autocomplete.
 */
export function suggestPhrases(pack, table, keywords = []) {
  const typed = phraseKey(keywords).split(' ').filter(Boolean);
  const list = pack.phrases
    .filter((key) => table[key])
    .map((key, order) => {
      const words = key.split(' ');
      return { key, keywords: words, en: table[key].en, ta: table[key].ta, match: matchScore(words, typed), order };
    });
  if (!typed.length) return list;
  return list.sort((a, b) => b.match - a.match || a.order - b.order);
}

/** 2 = phrase starts with the signed words, 1 = contains them in order, 0 = no. */
export function matchScore(words, typed) {
  if (!typed.length) return 0;
  if (typed.every((t, i) => words[i] === t)) return 2;
  let i = 0;
  for (const w of words) if (w === typed[i]) i++;
  return i === typed.length ? 1 : 0;
}

export function findPack(packs, id) {
  return packs.find((p) => p.id === id) || packs[0];
}
