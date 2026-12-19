import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { phraseKey, lookupPhrase, validKeywords } from '../src/phrases.js';

const table = JSON.parse(readFileSync('src/data/phrases.json', 'utf8'));

describe('phrase table', () => {
  it('builds an upper-case, space-joined key', () => {
    expect(phraseKey([' me', 'Water ', 'WANT'])).toBe('ME WATER WANT');
  });

  it('finds the demo sentence: ME · WATER · WANT', () => {
    expect(lookupPhrase(table, ['ME', 'WATER', 'WANT'])).toEqual({
      en: 'I need water.',
      ta: 'எனக்கு தண்ணீர் வேண்டும்.',
    });
  });

  it('returns null for unknown sequences', () => {
    expect(lookupPhrase(table, ['WATER', 'ME'])).toBeNull();
  });

  it('every entry has English and Tamil text', () => {
    for (const [key, entry] of Object.entries(table)) {
      expect(key).toBe(key.toUpperCase());
      expect(entry.en).toBeTruthy();
      expect(entry.ta).toMatch(/[\u0B80-\u0BFF]/); // Tamil script
    }
  });

  it('validates keyword lists', () => {
    expect(validKeywords(['ME'])).toBe(true);
    expect(validKeywords([])).toBe(false);
    expect(validKeywords('ME')).toBe(false);
    expect(validKeywords([''])).toBe(false);
    expect(validKeywords([1])).toBe(false);
  });
});
