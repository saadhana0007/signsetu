// POST /api/sentence  body: {"keywords": ["ME","WATER","WANT"]}
// -> {"en","ta","source": "gemini"|"groq"|"sarvam"|"phrase-table", "tried": [...]}
// Chain: Gemini -> Groq -> Sarvam (2.5 s timeout each) -> offline phrase table.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validKeywords } from '../src/phrases.js';
import { buildSentence } from './_lib/chain.js';

let table;
function phraseTable() {
  // Read once per server instance. vercel.json ships src/data with the function.
  table ??= JSON.parse(readFileSync(join(process.cwd(), 'src/data/phrases.json'), 'utf8'));
  return table;
}

export async function handleSentence(body, options = {}) {
  const keywords = body?.keywords;
  if (!validKeywords(keywords)) {
    return { status: 400, body: { error: 'Send {"keywords": ["ME","WATER","WANT"]} (1-12 short strings).' } };
  }
  const result = await buildSentence(keywords, { phraseTable: phraseTable(), ...options });
  if (result.source === 'none') {
    return { status: 502, body: { error: 'No LLM answered and there is no phrase-table entry for these keywords.', ...result, keywords } };
  }
  return { status: 200, body: { ...result, keywords } };
}

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Body must be JSON.' }, { status: 400 });
  }
  const { status, body: out } = await handleSentence(body);
  return Response.json(out, { status, headers: { 'Cache-Control': 'no-store' } });
}
