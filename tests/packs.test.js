import { describe, it, expect } from 'vitest';
import { suggestPhrases, matchScore, findPack } from '../src/packs.js';
import packsData from '../src/data/context-packs.json';
import phrases from '../src/data/phrases.json';
import vocab from '../src/data/signs.json';

const { packs } = packsData;
const signIds = new Set(vocab.signs.filter((s) => !s.noSign).map((s) => s.id));
const TAMIL = /[\u0B80-\u0BFF]/;

describe('context packs: data', () => {
  it('has the hospital, transport and shop packs', () => {
    expect(packs.map((p) => p.id)).toEqual(['hospital', 'transport', 'shop']);
  });
  it('every pack phrase is in the offline phrase table (so it works with no network)', () => {
    for (const p of packs) for (const key of p.phrases) expect(phrases[key], `${p.id}: ${key}`).toBeTruthy();
  });
  it('every phrase can actually be signed with the 15 core signs', () => {
    for (const key of Object.keys(phrases)) for (const w of key.split(' ')) expect(signIds.has(w), `${key}: ${w}`).toBe(true);
  });
  it('every phrase has English and Tamil (in Tamil script)', () => {
    for (const [key, v] of Object.entries(phrases)) {
      expect(v.en, key).toBeTruthy();
      expect(TAMIL.test(v.ta), key).toBe(true);
    }
  });
  it('still covers the acceptance sentence', () => {
    expect(phrases['ME WATER WANT']).toEqual({ en: 'I need water.', ta: 'எனக்கு தண்ணீர் வேண்டும்.' });
  });
});

describe('context packs: suggestions', () => {
  it('switching packs changes the suggested phrases (Phase 7 gate)', () => {
    const hospital = suggestPhrases(findPack(packs, 'hospital'), phrases).map((p) => p.key);
    const shop = suggestPhrases(findPack(packs, 'shop'), phrases).map((p) => p.key);
    expect(hospital).not.toEqual(shop);
    expect(hospital[0]).toBe('ME DOCTOR WANT');
    expect(shop[0]).toBe('HOW_MUCH');
  });
  it('phrases matching the signed words move to the top', () => {
    const list = suggestPhrases(findPack(packs, 'hospital'), phrases, ['ME', 'MEDICINE']);
    expect(list[0].key).toBe('ME MEDICINE WANT');
    const where = suggestPhrases(findPack(packs, 'hospital'), phrases, ['WHERE']);
    expect(where.slice(0, 3).every((p) => p.keywords.includes('WHERE'))).toBe(true);
  });
  it('match score: starts with > contains in order > no', () => {
    expect(matchScore(['ME', 'WATER', 'WANT'], ['ME', 'WATER'])).toBe(2);
    expect(matchScore(['ME', 'WATER', 'WANT'], ['ME', 'WANT'])).toBe(1);
    expect(matchScore(['ME', 'WATER', 'WANT'], ['WANT', 'ME'])).toBe(0);
  });
  it('an unknown pack id falls back to the first pack', () => {
    expect(findPack(packs, 'moon').id).toBe('hospital');
  });
});
