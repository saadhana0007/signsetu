// POST /api/sentence  body: {"keywords": ["ME","WATER","WANT"]}
//
// PHASE 0 STUB: answers from the offline phrase table only. The real
// Gemini -> Groq -> Sarvam chain is wired in Phase 4. Every response says
// which path answered in "source", so nothing pretends an LLM replied.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lookupPhrase, validKeywords } from '../src/phrases.js';

let table;
function phraseTable() {
  // Read once per server instance. vercel.json ships src/data with the function.
  table ??= JSON.parse(readFileSync(join(process.cwd(), 'src/data/phrases.json'), 'utf8'));
  return table;
}

export async function handleSentence(body) {
  const keywords = body?.keywords;
  if (!validKeywords(keywords)) {
    return { status: 400, body: { error: 'Send {"keywords": ["ME","WATER","WANT"]} (1-12 short strings).' } };
  }
  const hit = lookupPhrase(phraseTable(), keywords);
  if (!hit) {
    return {
      status: 404,
      body: { error: 'No phrase-table entry for these keywords (LLM chain arrives in Phase 4).', source: 'none', keywords },
    };
  }
  return { status: 200, body: { ...hit, source: 'phrase-table', keywords } };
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
