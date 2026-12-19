import { describe, it, expect } from 'vitest';
import { withTimeout, getConfig } from '../api/_lib/providers.js';
import { getHealth } from '../api/health.js';
import { handleSentence } from '../api/sentence.js';
import { llmStateFromHealth } from '../src/status.js';

describe('withTimeout', () => {
  it('rejects slow promises', async () => {
    await expect(withTimeout(new Promise(() => {}), 20, 'slow')).rejects.toThrow('slow timed out');
  });
  it('passes fast results through', async () => {
    await expect(withTimeout(Promise.resolve(7), 50)).resolves.toBe(7);
  });
});

describe('config', () => {
  it('reads model IDs from env, not code', () => {
    const cfg = getConfig({ GEMINI_MODEL: 'x-model', LLM_TIMEOUT_MS: '1234' });
    expect(cfg.gemini.model).toBe('x-model');
    expect(cfg.timeoutMs).toBe(1234);
  });
});

describe('/api/health with no keys', () => {
  it('reports every provider as not ok, naming the missing key, never faking success', async () => {
    const health = await getHealth({});
    for (const name of ['gemini', 'groq', 'sarvam']) {
      expect(health[name].ok).toBe(false);
      expect(health[name].error).toMatch(/missing .*API_KEY/);
    }
    expect(Date.parse(health.time)).not.toBeNaN();
  });

  it('never includes key values in the output', async () => {
    const secret = 'sk-test-SECRET-123';
    const health = await getHealth({ GEMINI_API_KEY: secret, GROQ_API_KEY: secret, SARVAM_API_KEY: secret });
    expect(JSON.stringify(health)).not.toContain(secret);
  });
});

// Fake providers: no network, no quota.
const reply = (en, ta) => async () => JSON.stringify({ en, ta });
const fail = (msg) => async () => {
  throw new Error(msg);
};
const allFail = { gemini: fail('down'), groq: fail('down'), sarvam: fail('down') };

describe('/api/sentence chain', () => {
  it('uses Gemini first and says so', async () => {
    const providers = { ...allFail, gemini: reply('I need water.', 'எனக்கு தண்ணீர் வேண்டும்.') };
    const { status, body } = await handleSentence({ keywords: ['ME', 'WATER', 'WANT'] }, { providers });
    expect(status).toBe(200);
    expect(body).toMatchObject({ en: 'I need water.', source: 'gemini' });
  });

  it('falls back to Groq when Gemini fails (fallback drill)', async () => {
    const providers = { ...allFail, groq: reply('Where is the toilet?', 'கழிப்பறை எங்கே?') };
    const { body } = await handleSentence({ keywords: ['TOILET', 'WHERE'] }, { providers });
    expect(body.source).toBe('groq');
    expect(body.tried[0]).toMatchObject({ provider: 'gemini', ok: false });
  });

  it('falls back to Sarvam, then to the phrase table when every LLM is down', async () => {
    const sarvam = await handleSentence({ keywords: ['TOILET', 'WHERE'] }, { providers: { ...allFail, sarvam: reply('Where is the toilet?', 'கழிப்பறை எங்கே?') } });
    expect(sarvam.body.source).toBe('sarvam');
    const offline = await handleSentence({ keywords: ['ME', 'WATER', 'WANT'] }, { providers: allFail });
    expect(offline.body).toMatchObject({ source: 'phrase-table', en: 'I need water.' });
  });

  it('skips a provider whose reply is not valid JSON or has no Tamil', async () => {
    const providers = {
      gemini: async () => 'Sure! I need water.',
      groq: reply('I need water.', 'I need water'), // "ta" not in Tamil script
      sarvam: async () => '```json\n{"en":"I need water.","ta":"எனக்கு தண்ணீர் வேண்டும்."}\n```',
    };
    const { body } = await handleSentence({ keywords: ['ME', 'WATER', 'WANT'] }, { providers });
    expect(body.source).toBe('sarvam');
    expect(body.tried.map((t) => t.ok)).toEqual([false, false, true]);
  });

  it('moves on when a provider is too slow (timeout)', async () => {
    const providers = { ...allFail, gemini: (_p, _c, ms) => withTimeout(new Promise(() => {}), ms, 'gemini'), groq: reply('Hi.', 'வணக்கம்.') };
    const { body } = await handleSentence({ keywords: ['ME'] }, { providers, env: { LLM_TIMEOUT_MS: '30' } });
    expect(body.source).toBe('groq');
    expect(body.tried[0].error).toMatch(/timed out/);
  });

  it('rejects bad input', async () => {
    expect((await handleSentence({})).status).toBe(400);
  });

  it('says honestly when there is no answer at all', async () => {
    const { status, body } = await handleSentence({ keywords: ['HELLO'] }, { providers: allFail });
    expect(status).toBe(502);
    expect(body.source).toBe('none');
  });

  it('sends the LLM only the keyword list, with the prompt contract', async () => {
    let seen;
    const providers = { ...allFail, gemini: async (p) => ((seen = p), JSON.stringify({ en: 'I need water.', ta: 'எனக்கு தண்ணீர் வேண்டும்.' })) };
    await handleSentence({ keywords: ['me', 'water', 'want'] }, { providers });
    expect(seen.user).toBe('["ME","WATER","WANT"]');
    expect(seen.system).toMatch(/Reply ONLY as JSON/);
    expect(seen.temperature).toBeLessThanOrEqual(0.3);
  });
});

describe('status bar LLM chip', () => {
  it('green for Gemini, amber for fallbacks', () => {
    expect(llmStateFromHealth({ gemini: { ok: true, ms: 1 } }).state).toBe('ok');
    expect(llmStateFromHealth({ gemini: { ok: false }, groq: { ok: true, ms: 1 } }).state).toBe('warn');
    expect(llmStateFromHealth({}).detail).toMatch(/phrase table/);
  });
});
