import { describe, it, expect } from 'vitest';
import { tokenize, matchSigns, pickEngine, listenBrowser, transcribeSarvam, micErrorMessage } from '../src/reverse.js';
import { featuresToHands, fitBox } from '../src/cards.js';
import vocab from '../src/data/signs.json';
import cards from '../src/data/sign-cards.json';

const ids = (text) => matchSigns(text, vocab.signs).map((m) => m.id);

describe('two-way mode: heard words -> signs', () => {
  it('Phase 6 gate: Tamil "தண்ணீர்" shows the WATER card', () => {
    expect(ids('தண்ணீர்')).toEqual(['WATER']);
  });
  it('keeps Tamil vowel signs attached when splitting words', () => {
    expect(tokenize('எனக்கு தண்ணீர் வேண்டும்.')).toEqual(['எனக்கு', 'தண்ணீர்', 'வேண்டும்']);
  });
  it('finds signs in a Tamil sentence in spoken order', () => {
    expect(ids('எனக்கு தண்ணீர் வேண்டும்')).toEqual(['ME', 'WATER', 'WANT']);
    expect(ids('மருத்துவர் எங்கே இருக்கிறார்?')).toEqual(['DOCTOR', 'WHERE']);
  });
  it('matches Tamil words with endings (stems)', () => {
    expect(ids('மருத்துவரை பார்க்க வேண்டும்')).toEqual(['DOCTOR', 'WANT']);
    expect(ids('தலை வலிக்கிறது')).toEqual(['PAIN']);
    expect(ids('மருந்தை சாப்பிடுங்கள்')).toEqual(['MEDICINE', 'FOOD']);
  });
  it('does not confuse similar Tamil words (என்ன "what" is not என் "my")', () => {
    expect(ids('என்ன')).toEqual([]);
  });
  it('handles English, phrases and plurals', () => {
    expect(ids('Where is the bus stand?')).toEqual(['WHERE', 'BUS']);
    expect(ids('How much is this medicine?')).toEqual(['HOW_MUCH', 'MEDICINE']);
    expect(ids('Thank you, doctors!')).toEqual(['THANK_YOU', 'DOCTOR']);
  });
  it('shows a sign said twice in a row once', () => {
    expect(ids('water water please')).toEqual(['WATER']);
  });
  it('taught signs (no "heard" list) match by their English and Tamil words', () => {
    const signs = [...vocab.signs, { id: 'COFFEE', en: 'coffee', ta: 'காபி' }];
    expect(matchSigns('ஒரு காபி வேண்டுமா?', signs).map((m) => m.id)).toEqual(['COFFEE', 'WANT']);
    expect(matchSigns('Do you want coffee', signs).map((m) => m.id)).toEqual(['WANT', 'COFFEE']);
  });
});

describe('two-way mode: engines', () => {
  it('uses the browser recogniser, falls back to Sarvam, or reports nothing works', () => {
    expect(pickEngine({ hasRecognition: true, hasRecorder: true })).toBe('browser');
    expect(pickEngine({ hasRecognition: true, hasRecorder: true, browserFailed: true })).toBe('sarvam');
    expect(pickEngine({ hasRecognition: false, hasRecorder: true })).toBe('sarvam');
    expect(pickEngine({ hasRecognition: false, hasRecorder: false })).toBe(null);
  });

  // A fake browser recogniser that "hears" a sentence.
  function fakeRecognition(script) {
    return class {
      start() {
        queueMicrotask(() => script(this));
      }
      stop() {
        this.onend?.();
      }
    };
  }
  const result = (text, isFinal) => Object.assign([{ transcript: text }], { isFinal });

  it('browser recogniser: shows partial words, resolves with the final text', async () => {
    const partials = [];
    const Recognition = fakeRecognition((rec) => {
      expect(rec.lang).toBe('ta-IN');
      rec.onresult({ resultIndex: 0, results: [result('தண்', false)] });
      rec.onresult({ resultIndex: 0, results: [result('தண்ணீர்', true)] });
      rec.onend();
    });
    const text = await listenBrowser({ lang: 'ta-IN', Recognition, onPartial: (t) => partials.push(t) });
    expect(text).toBe('தண்ணீர்');
    expect(partials).toEqual(['தண்', 'தண்ணீர்']);
  });

  it('browser recogniser: a network error is reported with its code (so the app can switch to Sarvam)', async () => {
    const Recognition = fakeRecognition((rec) => {
      rec.onerror({ error: 'network' });
      rec.onend();
    });
    await expect(listenBrowser({ lang: 'ta-IN', Recognition })).rejects.toMatchObject({ code: 'network' });
  });

  it('browser recogniser: keeps listening across a pause, shows the words live, stops after the silence', async () => {
    const pending = [];
    const timers = { setTimeout: (fn, ms) => (pending.push({ fn, ms }), pending.length), clearTimeout: (id) => id && (pending[id - 1].fn = null) };
    const partials = [];
    let rec;
    const Recognition = fakeRecognition((r) => {
      rec = r;
      r.onresult({ resultIndex: 0, results: [result('மருத்துவர்', true)] });
      // speaker pauses, then goes on: the old result is resent with a new one
      r.onresult({ resultIndex: 1, results: [result('மருத்துவர்', true), result('எங்', false)] });
      r.onresult({ resultIndex: 1, results: [result('மருத்துவர்', true), result('எங்கே', true)] });
    });
    const done = listenBrowser({ lang: 'ta-IN', Recognition, timers, onPartial: (t) => partials.push(t) });
    await Promise.resolve();
    expect(rec.continuous).toBe(true);
    expect(partials).toEqual(['மருத்துவர்', 'மருத்துவர் எங்', 'மருத்துவர் எங்கே']);
    // the silence timer (2.5 s after the LAST word) is the one still armed
    const armed = pending.filter((p) => p.fn && p.ms === 2500);
    expect(armed).toHaveLength(1);
    armed[0].fn();
    await expect(done).resolves.toBe('மருத்துவர் எங்கே');
  });

  it('browser recogniser: tapping stop mid-word keeps the words heard so far', async () => {
    let rec;
    const Recognition = fakeRecognition((r) => {
      rec = r;
      r.onresult({ resultIndex: 0, results: [result('தண்ணீர் வே', false)] });
      r.onerror({ error: 'aborted' });
      r.onend();
    });
    await expect(listenBrowser({ lang: 'ta-IN', Recognition })).resolves.toBe('தண்ணீர் வே');
    expect(rec).toBeTruthy();
  });

  it('browser recogniser: nothing said gives a no-speech error (the app then asks Sarvam)', async () => {
    const Recognition = fakeRecognition((r) => {
      r.onerror({ error: 'no-speech' });
      r.onend();
    });
    await expect(listenBrowser({ lang: 'en-IN', Recognition })).rejects.toMatchObject({ code: 'no-speech' });
  });

  it('Sarvam: posts the audio with the language and returns the text', async () => {
    let seen;
    const fetchImpl = async (url, init) => {
      seen = { url, type: init.headers['Content-Type'] };
      return { ok: true, json: async () => ({ text: 'தண்ணீர்' }) };
    };
    const text = await transcribeSarvam(new Blob(['x'], { type: 'audio/webm' }), 'ta-IN', fetchImpl);
    expect(text).toBe('தண்ணீர்');
    expect(seen).toEqual({ url: '/api/stt?lang=ta-IN', type: 'audio/webm' });
  });

  it('friendly message when the microphone is denied', () => {
    expect(micErrorMessage('not-allowed')).toMatch(/denied/);
  });
});

describe('sign cards', () => {
  it('there is a card for every core sign, with 21 points per hand and no names', () => {
    for (const s of vocab.signs.filter((x) => !x.noSign)) {
      const card = cards.cards[s.id];
      expect(card, s.id).toBeTruthy();
      for (const h of card.hands) expect(h.points).toHaveLength(21);
    }
    expect(JSON.stringify(cards)).not.toMatch(/person|Saadhana|Poojitha/);
  });
  it('a taught sign can be drawn from its features, two hands side by side', () => {
    const f = new Array(126).fill(0);
    f[63 + 3] = 0.5; // right-slot hand, one point
    f[3] = 0.5; // left-slot hand
    const hands = featuresToHands(f);
    expect(hands).toHaveLength(2);
    expect(hands[1].points[1][0]).toBeGreaterThan(hands[0].points[1][0]);
  });
  it('drawing fits inside the card', () => {
    const map = fitBox(cards.cards.WATER.hands, 220, 180);
    for (const [x, y] of cards.cards.WATER.hands[0].points.map(map)) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(220);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(180);
    }
  });
});
