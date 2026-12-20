import { describe, it, expect } from 'vitest';
import { tf } from '../src/tf.js'; // the same slim build the app ships
import { topLabel, classify, gateSlackFrom } from '../src/classifier.js';
import vocab from '../src/data/signs.json';
import { chooseSpeech, findVoice } from '../src/speech.js';
import { buildModel, augment, seededRandom, evaluate } from '../src/model.js';
import { FEATURES } from '../src/normalise.js';

describe('classifier helpers', () => {
  it('picks the most likely label', () => {
    expect(topLabel([0.1, 0.7, 0.2], ['ME', 'WATER', 'WANT'])).toEqual({ label: 'WATER', confidence: 0.7 });
  });
});

describe('emergency sign gets extra room in the unknown-hand check', () => {
  // a fake 2-label "network" that always says HELP with the given confidence
  const fakeModel = (conf) => ({ predict: (x) => tf.tidy(() => tf.tensor2d([[1 - conf, conf]])) });
  const gate = { centroids: [{ label: 'HELP', c: [0, 0], r: 1 }] };
  const make = (conf) => ({ model: fakeModel(conf), labels: ['NONE', 'HELP'], noSign: 'NONE', gate, slack: gateSlackFrom(vocab.signs) });
  it('HELP is configured in signs.json', () => {
    expect(gateSlackFrom(vocab.signs).HELP).toEqual({ factor: 2.5, minConfidence: 0.9 });
  });
  it('accepts HELP a bit outside its usual range when the network is very sure', async () => {
    await tf.setBackend('cpu');
    expect(classify(make(0.97), [2, 0])).toMatchObject({ label: 'HELP', gated: false });
  });
  it('still rejects it when the network is unsure, or the hand is far away', async () => {
    await tf.setBackend('cpu');
    expect(classify(make(0.85), [2, 0])).toMatchObject({ label: 'NONE', gated: true, raw: 'HELP' });
    expect(classify(make(0.99), [3, 0])).toMatchObject({ label: 'NONE', gated: true });
  });
});

describe('model', () => {
  it('takes 126 inputs and gives one probability per sign', async () => {
    await tf.setBackend('cpu');
    const model = buildModel(tf, 16);
    const out = tf.tidy(() => model.predict(tf.zeros([1, FEATURES])).arraySync()[0]);
    expect(out).toHaveLength(16);
    expect(out.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 4);
    model.dispose();
  });

  it('augmentation keeps missing-hand zeros at zero', () => {
    const x = [0, 0.5, 0, -0.2];
    const { xs } = augment([x], [0], 3, seededRandom(1));
    expect(xs).toHaveLength(4);
    xs.forEach((row) => {
      expect(row[0]).toBe(0);
      expect(row[2]).toBe(0);
    });
  });

  it('slim tf has the tensor methods the layers code uses', async () => {
    await tf.setBackend('cpu');
    const t = tf.tensor2d([[0.1, 0.9]]);
    expect(t.argMax(1).arraySync()).toEqual([1]);
    t.dispose();
  });

  it('evaluate counts accuracy and mix-ups', () => {
    const r = evaluate([{ index: 0 }, { index: 1 }, { index: 1 }], [0, 1, 0], ['A', 'B']);
    expect(r.accuracy).toBeCloseTo(2 / 3);
    expect(r.mixups).toEqual([['A -> B', 1]]);
  });
});

describe('speech choice', () => {
  const ta = { lang: 'ta-IN', name: 'Tamil' };
  const en = { lang: 'en-IN', name: 'English India' };
  it('speaks Tamil when a Tamil voice exists (Tamil first)', () => {
    expect(chooseSpeech({ ta: 'தண்ணீர்', en: 'water' }, [en, ta])).toMatchObject({ text: 'தண்ணீர்', lang: 'ta-IN' });
  });
  it('falls back to English when there is no Tamil voice', () => {
    expect(chooseSpeech({ ta: 'தண்ணீர்', en: 'water' }, [en])).toMatchObject({ text: 'water', lang: 'en-IN' });
  });
  it('speaks English first when the user prefers English', () => {
    expect(chooseSpeech({ ta: 'தண்ணீர்', en: 'water' }, [en, ta], 'en')).toMatchObject({ text: 'water', lang: 'en-IN' });
  });
  it('treats ta_IN (Android) the same as ta-IN', () => {
    expect(findVoice([{ lang: 'ta' }, { lang: 'ta_IN' }], 'ta-IN')).toEqual({ lang: 'ta_IN' });
  });
  it('falls back to any voice of the same language', () => {
    expect(findVoice([{ lang: 'en-US' }, { lang: 'ta-LK' }], 'ta-IN')).toEqual({ lang: 'ta-LK' });
  });
});
