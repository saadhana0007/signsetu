import { describe, it, expect, vi } from 'vitest';
import { getLocation, buildSosMessage, startCountdown, SOS_COUNTDOWN_S } from '../src/sos.js';
import { pickNext, checkAttempt, createScore } from '../src/learn.js';

describe('SOS (simulation)', () => {
  it('the alert is clearly labelled as a simulation and includes the coordinates', () => {
    const { text, mapUrl } = buildSosMessage({ location: { lat: 13.08268, lon: 80.270718, accuracy: 24.6 }, time: new Date('2026-12-20T10:00:00Z') });
    expect(text.startsWith('[SIMULATION]')).toBe(true);
    expect(text).toContain('13.08268, 80.27072');
    expect(text).toContain('±25 m');
    expect(mapUrl).toContain('mlat=13.08268');
  });
  it('still builds an alert when location is unavailable, saying why', () => {
    const { text, mapUrl } = buildSosMessage({ location: null, reason: 'Location permission denied.' });
    expect(text).toContain('not available (Location permission denied.)');
    expect(mapUrl).toBeNull();
  });
  it('gets the location from the device', async () => {
    const geo = { getCurrentPosition: (ok) => ok({ coords: { latitude: 13, longitude: 80, accuracy: 10 } }) };
    expect(await getLocation(geo)).toEqual({ lat: 13, lon: 80, accuracy: 10 });
  });
  it('explains location errors', async () => {
    const denied = { getCurrentPosition: (_ok, fail) => fail({ code: 1 }) };
    await expect(getLocation(denied)).rejects.toThrow(/denied/);
    await expect(getLocation(null)).rejects.toThrow(/no location/);
  });
  it(`counts down ${SOS_COUNTDOWN_S} s and can be cancelled`, () => {
    vi.useFakeTimers();
    const ticks = [];
    let done = 0;
    startCountdown(SOS_COUNTDOWN_S, (s) => ticks.push(s), () => done++);
    vi.advanceTimersByTime(SOS_COUNTDOWN_S * 1000);
    expect(ticks).toEqual([5, 4, 3, 2, 1, 0]);
    expect(done).toBe(1);
    const cancel = startCountdown(5, () => {}, () => done++);
    vi.advanceTimersByTime(2000);
    cancel();
    vi.advanceTimersByTime(10000);
    expect(done).toBe(1); // the cancelled one never fired
    vi.useRealTimers();
  });
  it('calls the real timers as plain functions (browsers throw "Illegal invocation" otherwise)', () => {
    const orig = globalThis.setInterval;
    const strict = function (fn, ms) {
      if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
      return orig(fn, ms);
    };
    globalThis.setInterval = strict;
    try {
      const cancel = startCountdown(5, () => {}, () => {});
      cancel();
    } finally {
      globalThis.setInterval = orig;
    }
  });
  it('sos.js makes no network calls (no fetch, no SMS API)', async () => {
    const src = (await import('node:fs')).readFileSync('src/sos.js', 'utf8');
    expect(src).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|sms:/);
  });
});

describe('learning mode', () => {
  it('picks a different sign each time', () => {
    const ids = ['WATER', 'FOOD', 'HELP'];
    for (let i = 0; i < 20; i++) expect(pickNext(ids, 'WATER')).not.toBe('WATER');
    expect(pickNext(['WATER'], 'WATER')).toBe('WATER');
    expect(pickNext([], null)).toBeNull();
  });
  it('checks the attempt and keeps score', () => {
    const score = createScore();
    score.record(checkAttempt('WATER', 'WATER'));
    score.record(checkAttempt('WATER', 'FOOD'));
    expect(score.text).toBe('1 / 2 correct');
    expect(checkAttempt(null, 'WATER')).toBeNull();
  });
});
