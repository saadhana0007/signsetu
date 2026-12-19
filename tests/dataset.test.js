import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { makeSample, sampleHands, countSamples, mergeSamples, parseDataset, datasetFile } from '../src/dataset.js';
import { normaliseFrame, handsFromResult } from '../src/normalise.js';

const pts = Array.from({ length: 21 }, (_, i) => ({ x: 0.3 + i * 0.01, y: 0.7 - i * 0.015, z: -i * 0.001 }));
const result = { landmarks: [pts], handedness: [[{ categoryName: 'Right' }]] };

describe('dataset samples', () => {
  it('stores 63 numbers per hand plus sign, person and aspect', () => {
    const s = makeSample(result, { sign: 'WATER', person: 'A', aspect: 4 / 3 });
    expect(s.hands[0].points).toHaveLength(63);
    expect(s.hands[0].label).toBe('Right');
    expect(s.sign).toBe('WATER');
  });

  it('round-trips to the same features as live prediction', () => {
    const s = makeSample(result, { sign: 'WATER', person: 'A', aspect: 4 / 3 });
    const fromFile = normaliseFrame(sampleHands(s), s.aspect);
    const live = normaliseFrame(handsFromResult(result), 4 / 3);
    fromFile.forEach((v, i) => expect(v).toBeCloseTo(live[i], 3));
  });

  it('counts per sign and per person', () => {
    const a = makeSample(result, { sign: 'ME', person: 'A', aspect: 1 });
    const b = makeSample(result, { sign: 'ME', person: 'B', aspect: 1 });
    expect(countSamples([a, b, a])).toEqual({ ME: { total: 3, A: 2, B: 1 } });
  });

  it('merges files without duplicates', () => {
    const a = makeSample(result, { sign: 'ME', person: 'A', aspect: 1 });
    const b = makeSample(result, { sign: 'ME', person: 'B', aspect: 1 });
    expect(mergeSamples([a], [a, b])).toHaveLength(2);
  });

  it('rejects files that are not datasets', () => {
    expect(() => parseDataset({})).toThrow(/samples/);
    expect(() => parseDataset({ samples: [{ id: 'x', sign: 'ME', hands: [{ points: [1, 2] }] }] })).toThrow(/63/);
    const good = datasetFile([makeSample(result, { sign: 'ME', person: 'A', aspect: 1 })]);
    expect(parseDataset(JSON.parse(JSON.stringify(good)))).toHaveLength(1);
  });
});

describe('signs.json', () => {
  const { signs } = JSON.parse(readFileSync('src/data/signs.json', 'utf8'));
  it('has unique upper-case ids and one no-sign class', () => {
    const ids = signs.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    ids.forEach((id) => expect(id).toBe(id.toUpperCase()));
    expect(signs.filter((s) => s.noSign)).toHaveLength(1);
  });
  it('has the 15 core signs plus the no-sign class, each with English and Tamil', () => {
    const core = signs.filter((s) => !s.noSign);
    expect(core).toHaveLength(15);
    core.forEach((s) => {
      expect(s.en).toBeTruthy();
      expect(s.ta).toMatch(/[\u0B80-\u0BFF]/);
      expect(s.id).not.toMatch(/\s/); // ids are joined with spaces in phrase keys
    });
  });
  it('covers every keyword used in the phrase table', () => {
    const phrases = JSON.parse(readFileSync('src/data/phrases.json', 'utf8'));
    const ids = new Set(signs.map((s) => s.id));
    for (const key of Object.keys(phrases)) key.split(' ').forEach((w) => expect(ids.has(w)).toBe(true));
  });
});
