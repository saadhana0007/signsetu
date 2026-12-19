// Sentence chain: Gemini -> Groq -> Sarvam -> offline phrase table.
// Each LLM gets the keyword list only and must answer {"en", "ta"} within the
// timeout; a bad answer, an error or a timeout moves on to the next one.
import { getConfig, PROVIDERS } from './providers.js';
import { lookupPhrase, phraseKey } from '../../src/phrases.js';

export const ORDER = ['gemini', 'groq', 'sarvam'];

// Prompt contract from CLAUDE.md, plus context so "WANT" reads as a request.
export const SYSTEM_PROMPT = `You convert Indian Sign Language keyword sequences into one short,
natural sentence. ISL order is often SUBJECT-OBJECT-VERB and drops small words.
The signer is a deaf person talking to a hearing person in daily life
(hospital, bus stand, shop), so most sentences are needs, requests or questions.
For WANT with a basic need (water, food, medicine, doctor, toilet, help), say "need".
Keep the meaning; add nothing new. Reply ONLY as JSON:
{"en": "<English sentence>", "ta": "<Tamil sentence in Tamil script>"}
Examples:
["ME","WATER","WANT"] -> {"en":"I need water.","ta":"எனக்கு தண்ணீர் வேண்டும்."}
["TOILET","WHERE"] -> {"en":"Where is the toilet?","ta":"கழிப்பறை எங்கே?"}`;

const TAMIL = /[\u0B80-\u0BFF]/;

/** Pull {en, ta} out of a model reply. Returns null if it isn't usable. */
export function parseSentence(text) {
  if (typeof text !== 'string') return null;
  const match = text.match(/\{[\s\S]*\}/); // tolerate ```json fences or extra words
  if (!match) return null;
  let obj;
  try {
    obj = JSON.parse(match[0]);
  } catch {
    return null;
  }
  const en = typeof obj.en === 'string' ? obj.en.trim() : '';
  const ta = typeof obj.ta === 'string' ? obj.ta.trim() : '';
  if (!en || !ta || !TAMIL.test(ta) || en.length > 200 || ta.length > 300) return null;
  return { en, ta };
}

/**
 * Build a sentence. Returns { en, ta, source, tried } or { source: 'none', tried }.
 * tried lists each provider's outcome (ok / error message / ms) for debugging.
 * providers and phraseTable can be swapped in tests.
 */
export async function buildSentence(keywords, { env = process.env, providers = PROVIDERS, phraseTable = {} } = {}) {
  const cfg = getConfig(env);
  const user = JSON.stringify(keywords.map((k) => String(k).trim().toUpperCase()));
  const tried = [];
  for (const name of ORDER) {
    const started = Date.now();
    try {
      const text = await providers[name]({ system: SYSTEM_PROMPT, user, maxTokens: 100, json: true, temperature: 0 }, cfg[name], cfg.timeoutMs);
      const sentence = parseSentence(text);
      if (!sentence) throw new Error('reply was not valid {"en","ta"} JSON');
      tried.push({ provider: name, ok: true, ms: Date.now() - started });
      return { ...sentence, source: name, tried };
    } catch (err) {
      tried.push({ provider: name, ok: false, ms: Date.now() - started, error: String(err.message || err).slice(0, 160) });
    }
  }
  const hit = lookupPhrase(phraseTable, keywords);
  if (hit) return { ...hit, source: 'phrase-table', tried };
  return { source: 'none', tried, key: phraseKey(keywords) };
}
