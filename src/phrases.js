// Offline phrase table lookup. Shared by the browser and the /api functions.
// It needs no network, so it is the last fallback that always works.

/** Turn a keyword list into the table key, e.g. ["me","Water"] -> "ME WATER". */
export function phraseKey(keywords) {
  return keywords
    .map((k) => String(k).trim().toUpperCase())
    .filter(Boolean)
    .join(' ');
}

/** Find the sentence for a keyword list. Returns {en, ta} or null. */
export function lookupPhrase(table, keywords) {
  const entry = table[phraseKey(keywords)];
  return entry && entry.en && entry.ta ? { en: entry.en, ta: entry.ta } : null;
}

/** Check a request body is a non-empty list of short keyword strings. */
export function validKeywords(keywords) {
  return (
    Array.isArray(keywords) &&
    keywords.length > 0 &&
    keywords.length <= 12 &&
    keywords.every((k) => typeof k === 'string' && k.trim().length > 0 && k.length <= 32)
  );
}
