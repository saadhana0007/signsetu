// Two-way mode: the hearing person speaks Tamil or English, the deaf user sees
// the words as text and as sign cards.
//   1. Browser speech recognition (Web Speech; Chrome on Android/desktop)
//   2. Sarvam speech-to-text through /api/stt (other browsers, or when 1 fails)

// ---- Words -> signs -------------------------------------------------------

/** Split into lowercase words. Keeps Tamil vowel signs (\p{M}) attached to their letters. */
export function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}']+/u)
    .filter(Boolean);
}

/** "heard" patterns -> matchers. "word*" matches the word with any ending; "how much" is a phrase. */
function compile(signs) {
  const rules = [];
  for (const s of signs) {
    const patterns = s.heard?.length ? s.heard : [s.en, s.ta && `${s.ta}*`].filter(Boolean);
    for (const p of patterns) {
      const words = tokenize(p.replace(/\*$/, ''));
      if (!words.length) continue;
      rules.push({ id: s.id, words, prefix: p.endsWith('*') });
    }
  }
  return rules.sort((a, b) => b.words.length - a.words.length); // longest phrase first
}

/**
 * Find the signs in a sentence, in the order they were said.
 * Returns [{ id, word }]. A sign said twice in a row is shown once.
 */
export function matchSigns(text, signs) {
  const tokens = tokenize(text);
  const rules = compile(signs.filter((s) => !s.noSign));
  const found = [];
  for (let i = 0; i < tokens.length; ) {
    const rule = rules.find((r) =>
      r.words.every((w, j) => {
        const t = tokens[i + j];
        if (t === undefined) return false;
        const last = j === r.words.length - 1;
        return last && r.prefix ? t.startsWith(w) : t === w;
      }),
    );
    if (rule) {
      if (found.at(-1)?.id !== rule.id) found.push({ id: rule.id, word: tokens.slice(i, i + rule.words.length).join(' ') });
      i += rule.words.length;
    } else {
      i++;
    }
  }
  return found;
}

// ---- Speech recognition (browser) --------------------------------------------

export function getRecognitionClass(win = globalThis) {
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

// Errors that mean "this browser's recognition can't work here": switch to Sarvam.
export const FALLBACK_ERRORS = new Set(['network', 'service-not-allowed', 'language-not-supported', 'audio-capture-unsupported']);

export function micErrorMessage(code) {
  switch (code) {
    case 'not-allowed':
    case 'NotAllowedError':
      return 'Microphone permission was denied. Allow the microphone for this site in the browser settings, then try again.';
    case 'no-speech':
      return 'No speech heard. Tap the mic and speak a little louder.';
    case 'audio-capture':
    case 'NotFoundError':
      return 'No microphone found on this device.';
    case 'offline':
      return 'Two-way mode needs internet (speech recognition runs online).';
    default:
      return `Speech recognition stopped (${code}). Tap the mic to try again.`;
  }
}

/**
 * Listen once with the browser's recogniser. Resolves with the final text.
 * onPartial(text) shows words while they are being said.
 * Rejects with an Error whose .code is the recogniser's error name.
 */
export function listenBrowser({ lang, onPartial = () => {}, Recognition = getRecognitionClass(), maxMs = 15000 }) {
  return new Promise((resolve, reject) => {
    const rec = new Recognition();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    let finalText = '';
    let failed = null;
    const timer = setTimeout(() => rec.stop(), maxMs);
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else interim += r[0].transcript;
      }
      onPartial((finalText + ' ' + interim).trim());
    };
    rec.onerror = (e) => (failed = e.error || 'unknown');
    rec.onend = () => {
      clearTimeout(timer);
      if (failed && !(failed === 'no-speech' && finalText)) {
        reject(Object.assign(new Error(micErrorMessage(failed)), { code: failed }));
      } else resolve(finalText.trim());
    };
    rec.start();
    listenBrowser.current = rec;
  });
}

// ---- Sarvam fallback: record audio, send to /api/stt -------------------------------

/** Start recording from the microphone. Returns { stop(): Promise<Blob>, mimeType }. */
export async function startRecording({ maxMs = 15000, onAutoStop = () => {} } = {}) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  const chunks = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise((resolve) => {
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop()); // release the mic (the browser's mic icon goes away)
      resolve(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }));
    };
  });
  recorder.start();
  const timer = setTimeout(() => {
    if (recorder.state === 'recording') {
      recorder.stop();
      onAutoStop();
    }
  }, maxMs);
  return {
    mimeType: recorder.mimeType,
    stop() {
      clearTimeout(timer);
      if (recorder.state === 'recording') recorder.stop();
      return done;
    },
    done,
  };
}

/** Send recorded audio to /api/stt. Resolves with the text. */
export async function transcribeSarvam(blob, lang, fetchImpl = (...a) => fetch(...a)) {
  const res = await fetchImpl(`/api/stt?lang=${encodeURIComponent(lang)}`, {
    method: 'POST',
    headers: { 'Content-Type': blob.type || 'audio/webm' },
    body: blob,
    signal: AbortSignal.timeout(15000),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || `Speech-to-text failed (HTTP ${res.status})`);
  return out.text || '';
}

/** Which engine to use: 'browser' | 'sarvam' | null (nothing works here). */
export function pickEngine({ hasRecognition, hasRecorder, browserFailed = false }) {
  if (hasRecognition && !browserFailed) return 'browser';
  if (hasRecorder) return 'sarvam';
  return null;
}
