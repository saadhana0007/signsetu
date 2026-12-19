import { describe, it, expect } from 'vitest';
import { createKeywordBuffer, MAX_KEYWORDS } from '../src/keywords.js';

describe('keyword buffer', () => {
  it('adds, undoes and clears, reporting every change', () => {
    const seen = [];
    const kb = createKeywordBuffer((w) => seen.push(w.join(' ')));
    kb.add('ME');
    kb.add('WATER');
    kb.add('WANT');
    expect(kb.words).toEqual(['ME', 'WATER', 'WANT']);
    expect(kb.undo()).toBe('WANT');
    kb.clear();
    expect(kb.words).toEqual([]);
    expect(seen).toEqual(['ME', 'ME WATER', 'ME WATER WANT', 'ME WATER', '']);
  });

  it('stops at the API limit', () => {
    const kb = createKeywordBuffer();
    for (let i = 0; i < MAX_KEYWORDS; i++) kb.add('YES');
    expect(kb.add('NO')).toBe(false);
    expect(kb.words).toHaveLength(MAX_KEYWORDS);
  });

  it('undo on an empty buffer is harmless', () => {
    expect(createKeywordBuffer().undo()).toBeUndefined();
  });
});
