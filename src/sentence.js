// Keywords -> sentence, in the browser.
// 1. Cache (memory + localStorage): repeated demo sentences are instant and use no quota.
// 2. /api/sentence (Gemini -> Groq -> Sarvam -> phrase table on the server).
// 3. Offline or server unreachable: the phrase table bundled in the app.
// 4. Nothing matches: read out the signed words themselves (labelled "words").
import phrases from './data/phrases.json';
import vocab from './data/signs.json';
import { lookupPhrase, phraseKey } from './phrases.js';

const CACHE_KEY = 'signsetu.sentences.v1';
const CLIENT_TIMEOUT_MS = 9000; // server chain worst case is 3 x 2.5 s
const memory = new Map();

function loadCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
  } catch {
    return {};
  }
}
function saveCache(key, value) {
  try {
    const all = loadCache();
    all[key] = value;
    localStorage.setItem(CACHE_KEY, JSON.stringify(all));
  } catch {
    /* storage full or blocked: memory cache still works */
  }
}

/** Last resort: the signed words in order, e.g. "நான் தண்ணீர் வேண்டும்" / "me water want". */
export function wordsFallback(keywords, signs = vocab.signs) {
  const info = Object.fromEntries(signs.map((s) => [s.id, s]));
  const pick = (k, field) => info[k]?.[field] || k.toLowerCase();
  return {
    en: keywords.map((k) => pick(k, 'en')).join(' '),
    ta: keywords.map((k) => pick(k, 'ta')).join(' '),
    source: 'words',
  };
}

/**
 * Build a sentence. Always resolves to { en, ta, source, cached? }.
 * deps can be swapped in tests.
 */
export async function getSentence(keywords, deps = {}) {
  const {
    fetchImpl = (...a) => fetch(...a),
    // Only treat as offline when the browser explicitly says so (some report undefined).
    online = typeof navigator === 'undefined' || navigator.onLine !== false,
    table = phrases,
    useStorage = typeof localStorage !== 'undefined',
    signs = vocab.signs, // core + taught signs, for the words-only fallback
  } = deps;
  const key = phraseKey(keywords);

  const cached = memory.get(key) || (useStorage ? loadCache()[key] : undefined);
  if (cached) {
    memory.set(key, cached);
    return { ...cached, cached: true };
  }

  if (online) {
    try {
      const res = await fetchImpl('/api/sentence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keywords }),
        signal: AbortSignal.timeout(CLIENT_TIMEOUT_MS),
      });
      const out = await res.json();
      if (res.ok && out.en && out.ta) {
        const value = { en: out.en, ta: out.ta, source: out.source };
        memory.set(key, value);
        if (useStorage) saveCache(key, value);
        return value;
      }
    } catch {
      /* offline, slow or server down: fall through to the local table */
    }
  }

  const hit = lookupPhrase(table, keywords);
  if (hit) return { ...hit, source: 'phrase-table' };
  return wordsFallback(keywords, signs);
}

/** For tests. */
export function clearSentenceCache() {
  memory.clear();
}
