import { describe, it, expect, beforeEach } from 'vitest';
import { getSentence, wordsFallback, clearSentenceCache } from '../src/sentence.js';

const table = { 'ME WATER WANT': { en: 'I need water.', ta: 'எனக்கு தண்ணீர் வேண்டும்.' } };
const serverSays = (body, ok = true) => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(JSON.parse(init.body));
    return { ok, json: async () => body };
  };
  return { fetchImpl, calls };
};
const base = { table, useStorage: false };

beforeEach(() => clearSentenceCache());

describe('client sentence builder', () => {
  it('uses the server answer and keeps its source', async () => {
    const { fetchImpl } = serverSays({ en: 'Where is the toilet?', ta: 'கழிப்பறை எங்கே?', source: 'gemini' });
    expect(await getSentence(['TOILET', 'WHERE'], { ...base, fetchImpl })).toMatchObject({ source: 'gemini', en: 'Where is the toilet?' });
  });

  it('caches answers so a repeat makes no network call', async () => {
    const { fetchImpl, calls } = serverSays({ en: 'I need water.', ta: 'எனக்கு தண்ணீர் வேண்டும்.', source: 'gemini' });
    await getSentence(['ME', 'WATER', 'WANT'], { ...base, fetchImpl });
    const again = await getSentence(['ME', 'WATER', 'WANT'], { ...base, fetchImpl });
    expect(calls).toHaveLength(1);
    expect(again.cached).toBe(true);
  });

  it('works offline from the phrase table (no network call at all)', async () => {
    const { fetchImpl, calls } = serverSays({});
    const r = await getSentence(['ME', 'WATER', 'WANT'], { ...base, fetchImpl, online: false });
    expect(r).toMatchObject({ source: 'phrase-table', en: 'I need water.' });
    expect(calls).toHaveLength(0);
  });

  it('falls back to the phrase table when the server is unreachable', async () => {
    const fetchImpl = async () => {
      throw new TypeError('Failed to fetch');
    };
    expect((await getSentence(['ME', 'WATER', 'WANT'], { ...base, fetchImpl })).source).toBe('phrase-table');
  });

  it('reads out the words when nothing else is available', async () => {
    const r = await getSentence(['BUS', 'WHERE'], { ...base, online: false });
    expect(r.source).toBe('words');
    expect(r.en).toBe('bus where');
    expect(r.ta).toBe('பேருந்து எங்கே');
  });

  it('does not cache a server error', async () => {
    const { fetchImpl, calls } = serverSays({ error: 'x' }, false);
    await getSentence(['BUS', 'WHERE'], { ...base, fetchImpl });
    await getSentence(['BUS', 'WHERE'], { ...base, fetchImpl });
    expect(calls).toHaveLength(2);
  });

  it('wordsFallback uses Tamil words from signs.json', () => {
    expect(wordsFallback(['ME', 'WATER']).ta).toBe('நான் தண்ணீர்');
  });
});
