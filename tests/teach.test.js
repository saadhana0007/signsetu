import { describe, it, expect } from 'vitest';
import { signId, resolveSign, createTaughtStore, matchTaught, combine, recordTakes, handsIn, TEACH } from '../src/teach.js';
import vocab from '../src/data/signs.json';

// A fake localStorage, so "survives a reload" can be tested by making a new store.
function fakeStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}
// A hand shape: 126 numbers around a base value, with small wobble.
let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const shape = (base) => Array.from({ length: 126 }, (_, i) => base + Math.sin(i * base * 7) * 0.3);
const wobble = (f, amt = 0.005) => f.map((v) => v + (rnd() - 0.5) * 2 * amt);
const examples = (f, n = 40) => Array.from({ length: n }, () => wobble(f));

const COFFEE = shape(0.11);
const OTHER = shape(0.37);

describe('teach a sign: names', () => {
  it('makes a clean id from any name', () => {
    expect(signId(' thank you! ')).toBe('THANK_YOU');
    expect(signId('காபி')).toBe(''); // needs an English name
  });
  it('a core sign name becomes a personal variant with its Tamil word', () => {
    expect(resolveSign({ en: 'water' }, vocab.signs)).toMatchObject({ id: 'WATER', ta: 'தண்ணீர்', variant: true });
    expect(resolveSign({ en: 'coffee', ta: 'காபி' }, vocab.signs)).toMatchObject({ id: 'COFFEE', ta: 'காபி', variant: false });
  });
  it('rejects an empty or reserved name', () => {
    expect(() => resolveSign({ en: '' }, vocab.signs)).toThrow(/name/);
    expect(() => resolveSign({ en: 'none' }, vocab.signs)).toThrow(/reserved/);
  });
});

describe('teach a sign: storage', () => {
  it('survives a reload', () => {
    const storage = fakeStorage();
    createTaughtStore(storage).add({ id: 'COFFEE', en: 'coffee', ta: 'காபி' }, examples(COFFEE));
    const reloaded = createTaughtStore(storage);
    expect(reloaded.signs).toMatchObject([{ id: 'COFFEE', ta: 'காபி', count: 40 }]);
    expect(reloaded.info('COFFEE').ta).toBe('காபி');
  });
  it('re-teaching replaces, delete removes', () => {
    const store = createTaughtStore(fakeStorage());
    store.add({ id: 'COFFEE', en: 'coffee' }, examples(COFFEE, 10));
    store.add({ id: 'COFFEE', en: 'coffee' }, examples(COFFEE, 20));
    expect(store.signs).toHaveLength(1);
    expect(store.signs[0].count).toBe(20);
    store.remove('COFFEE');
    expect(store.signs).toHaveLength(0);
  });
  it('ignores broken saved data instead of crashing', () => {
    const storage = fakeStorage();
    storage.setItem('signsetu.taught.v1', '{not json');
    expect(createTaughtStore(storage).signs).toEqual([]);
  });
});

describe('teach a sign: matching', () => {
  const store = createTaughtStore(fakeStorage());
  store.add({ id: 'COFFEE', en: 'coffee' }, examples(COFFEE));

  it('matches the taught sign at once (no retraining)', () => {
    const m = matchTaught(store.all, wobble(COFFEE, 0.02));
    expect(m).toMatchObject({ label: 'COFFEE', confidence: 1 });
    expect(m.ratio).toBeLessThan(1);
  });
  it('says "none" for a different hand shape, even with only one taught sign', () => {
    expect(matchTaught(store.all, OTHER)).toBeNull();
    expect(matchTaught([], COFFEE)).toBeNull();
  });
  it('picks the right one of two taught signs', () => {
    const two = createTaughtStore(fakeStorage());
    two.add({ id: 'COFFEE', en: 'coffee' }, examples(COFFEE));
    two.add({ id: 'TEA', en: 'tea' }, examples(OTHER));
    expect(matchTaught(two.all, wobble(OTHER)).label).toBe('TEA');
  });
});

describe('combining the model and taught signs', () => {
  const nn = (label, extra = {}) => ({ label, confidence: 0.99, gated: false, ratio: 0.5, ...extra });
  const knn = (label, ratio) => ({ label, confidence: 1, ratio });
  it('uses the model when nothing is taught', () => {
    expect(combine(nn('WATER'), null)).toMatchObject({ label: 'WATER', from: 'model' });
  });
  it('uses the taught sign when the model rejects the hand', () => {
    expect(combine(nn('NONE'), knn('COFFEE', 0.2))).toMatchObject({ label: 'COFFEE', from: 'taught' });
    expect(combine(nn('BUS', { gated: true, label: 'NONE' }), knn('COFFEE', 0.2)).label).toBe('COFFEE');
  });
  it('when both accept, the closer match wins', () => {
    expect(combine(nn('WATER', { ratio: 0.9 }), knn('COFFEE', 0.2)).label).toBe('COFFEE');
    expect(combine(nn('WATER', { ratio: 0.1 }), knn('COFFEE', 0.6)).label).toBe('WATER');
  });
  it('a taught match needs its neighbours to agree', () => {
    expect(combine(nn('NONE'), { label: 'COFFEE', confidence: 0.67, ratio: 0.2 }).label).toBe('NONE');
  });
  it('when both accept, real distances decide (same scale), not ratios', () => {
    // the model's ratio looks better, but the hand is actually closer to the taught examples
    const model = nn('BUS', { ratio: 0.3, distance: 0.9 });
    expect(combine(model, { label: 'GO', confidence: 1, ratio: 0.7, distance: 0.7 }).label).toBe('GO');
    expect(combine(model, { label: 'GO', confidence: 1, ratio: 0.5, distance: 1.2 }).label).toBe('BUS');
  });
});

describe('taught signs tolerate re-signing a little differently', () => {
  // one-hand base shape, then the same shape with every number moved
  const oneHand = Array.from({ length: 126 }, (_, i) => (i < 63 ? Math.sin(i) * 0.5 : 0));
  const shift = (f, d) => f.map((v) => (v === 0 ? 0 : v + d));
  const store = createTaughtStore(fakeStorage());
  store.add({ id: 'GO', en: 'go' }, Array.from({ length: 40 }, () => oneHand));
  it('matches a re-signed hand at distance ~0.9 (was rejected with the old 0.4 limit)', () => {
    const resigned = shift(oneHand, 0.9 / Math.sqrt(63)); // distance 0.9 from every example
    expect(matchTaught(store.all, resigned)?.label).toBe('GO');
    expect(matchTaught(store.all, resigned, { maxDistance: 0.4 })).toBeNull();
  });
  it('two-hand signs get √2 more room (both hands wobble)', () => {
    const twoHands = oneHand.map((v, i) => (i < 63 ? v : Math.cos(i) * 0.5));
    const two = createTaughtStore(fakeStorage());
    two.add({ id: 'HELP', en: 'help' }, Array.from({ length: 40 }, () => twoHands));
    const resigned = shift(twoHands, 1.2 / Math.sqrt(126)); // distance 1.2
    expect(handsIn(twoHands)).toBe(2);
    expect(matchTaught(two.all, resigned)?.label).toBe('HELP'); // limit 1.41
    expect(matchTaught(store.all, shift(oneHand, 1.2 / Math.sqrt(63)))).toBeNull(); // one hand: limit 1.0
  });
});

describe('recording takes', () => {
  const noSleep = async () => {};
  it(`records ${TEACH.takes} takes of ${TEACH.framesPerTake} frames and reports progress`, async () => {
    const phases = [];
    const samples = await recordTakes(() => COFFEE, { sleep: noSleep, onProgress: (p) => phases.push(p.phase) });
    expect(samples).toHaveLength(TEACH.takes * TEACH.framesPerTake);
    expect(phases.filter((p) => p === 'ready')).toHaveLength(TEACH.takes);
    expect(phases.at(-1)).toBe('done');
  });
  it('skips frames without a hand and gives up with a clear message if none appear', async () => {
    let n = 0;
    const flaky = () => (n++ % 2 ? COFFEE : null);
    expect(await recordTakes(flaky, { sleep: noSleep })).toHaveLength(TEACH.takes * TEACH.framesPerTake);
    await expect(recordTakes(() => null, { sleep: noSleep })).rejects.toThrow(/No hand seen/);
  });
  it('fits in the 20-second target', () => {
    const ms = TEACH.takes * (TEACH.readyMs + TEACH.framesPerTake * TEACH.intervalMs);
    expect(ms).toBeLessThanOrEqual(20000);
  });
});
