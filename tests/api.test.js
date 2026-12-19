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

describe('/api/sentence (Phase 0 stub)', () => {
  it('answers the demo sentence from the phrase table', async () => {
    const { status, body } = await handleSentence({ keywords: ['ME', 'WATER', 'WANT'] });
    expect(status).toBe(200);
    expect(body.source).toBe('phrase-table');
    expect(body.en).toBe('I need water.');
  });
  it('rejects bad input', async () => {
    expect((await handleSentence({})).status).toBe(400);
  });
  it('says honestly when there is no answer', async () => {
    const { status, body } = await handleSentence({ keywords: ['HELLO'] });
    expect(status).toBe(404);
    expect(body.source).toBe('none');
  });
});

describe('status bar LLM chip', () => {
  it('green for Gemini, amber for fallbacks', () => {
    expect(llmStateFromHealth({ gemini: { ok: true, ms: 1 } }).state).toBe('ok');
    expect(llmStateFromHealth({ gemini: { ok: false }, groq: { ok: true, ms: 1 } }).state).toBe('warn');
    expect(llmStateFromHealth({}).detail).toMatch(/phrase table/);
  });
});
