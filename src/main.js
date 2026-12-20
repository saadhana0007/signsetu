// SignSetu app bootstrap.
// Phase 1: camera + hand landmarks. Phase 3: classify, hold to confirm, speak the word.
// Phase 4: keyword chips -> sentence (Gemini/Groq/Sarvam/phrase table) -> Tamil speech.
import './style.css';
import { render, setStatus, llmStateFromHealth, voiceStateFromVoices } from './status.js';
import { startCamera, hasMultipleCameras, cameraErrorMessage } from './camera.js';
import { createHands, detectHands, drawHands } from './hands.js';
import { createFpsMeter } from './fps.js';
import { normaliseFrame, handsFromResult } from './normalise.js';
import { loadClassifier, classify } from './classifier.js';
import { createConfirmer } from './confirm.js';
import { speak, speakSentence } from './speech.js';
import { createKeywordBuffer } from './keywords.js';
import { getSentence } from './sentence.js';
import { createTaughtStore, matchTaught, combine, recordTakes, resolveSign, TEACH } from './teach.js';
import { matchSigns, getRecognitionClass, listenBrowser, startRecording, transcribeSarvam, pickEngine, FALLBACK_ERRORS, micErrorMessage } from './reverse.js';
import { makeCard, featuresToHands } from './cards.js';
import { suggestPhrases, findPack } from './packs.js';
import { getLocation, buildSosMessage, startCountdown, SOS_COUNTDOWN_S } from './sos.js';
import { pickNext, checkAttempt, createScore } from './learn.js';
import vocab from './data/signs.json';
import signCards from './data/sign-cards.json';
import packsData from './data/context-packs.json';
import phraseTable from './data/phrases.json';

render();

// ---- Sign model (15 core signs) + taught signs (Phase 5) -------------------
const coreInfo = Object.fromEntries(vocab.signs.map((s) => [s.id, s]));
const taught = createTaughtStore();
/** English + Tamil for any label: core sign first, then taught sign. */
const infoFor = (label) => coreInfo[label] || taught.info(label) || { id: label, en: label.toLowerCase(), ta: '' };
const allSigns = () => [...vocab.signs, ...taught.signs.filter((s) => !coreInfo[s.id])];

let classifier = null;
const confirmer = createConfirmer();
function updateModelChip() {
  if (!classifier) return;
  const n = taught.signs.length;
  setStatus('model', 'ok', `${classifier.labels.length - 1} signs + no-sign${n ? ` · ${n} taught` : ''}`);
}
setStatus('model', 'todo', 'loading…');
loadClassifier(vocab.signs)
  .then((c) => {
    classifier = c;
    confirmer.config.noSign = c.noSign;
    updateModelChip();
  })
  .catch((err) => {
    console.error(err);
    setStatus('model', 'bad', `sign model failed to load: ${err.message}`);
  });

// ---- Camera + hand tracking ------------------------------------------------
const stage = document.getElementById('stage');
const video = document.getElementById('video');
const overlay = document.getElementById('overlay');
const ctx = overlay.getContext('2d');
const note = document.getElementById('stage-note');
const hud = document.getElementById('hud');
const fpsEl = document.getElementById('fps');
const handCountEl = document.getElementById('hand-count');
const btnCamera = document.getElementById('btn-camera');
const btnSwitch = document.getElementById('btn-switch');

let facing = 'user';
let hands = null; // { landmarker, delegate } once loaded
let lastVideoTime = -1;
let lastHandCount = -1;
const fps = createFpsMeter();

// Start loading the hand model straight away, while the user reads the camera note.
setStatus('hands', 'todo', 'loading model…');
const handsReady = createHands()
  .then((h) => {
    hands = h;
    setStatus('hands', h.delegate === 'GPU' ? 'ok' : 'warn', `ready (${h.delegate})`);
  })
  .catch((err) => {
    console.error(err);
    setStatus('hands', 'bad', `model failed to load: ${err.message}`);
  });

function showNote(message, isError) {
  note.hidden = false;
  note.classList.toggle('error', Boolean(isError));
  note.querySelector('p').textContent = message;
}

async function openCamera() {
  btnCamera.disabled = true;
  btnCamera.textContent = 'Starting…';
  try {
    const cam = await startCamera(video, facing);
    stage.classList.toggle('mirrored', facing === 'user'); // selfie view feels natural
    note.hidden = true;
    hud.hidden = false;
    btnSwitch.hidden = !(await hasMultipleCameras());
    setStatus('camera', 'ok', `${facing === 'user' ? 'front' : 'rear'}: ${cam.label}`);
    requestAnimationFrame(loop);
  } catch (err) {
    console.error(err);
    showNote(cameraErrorMessage(err), true);
    setStatus('camera', 'bad', cameraErrorMessage(err));
  } finally {
    btnCamera.disabled = false;
    btnCamera.textContent = 'Start camera';
  }
}

/** One frame: detect hands only when the video has a new frame, then draw. */
function loop() {
  if (!video.srcObject) return;
  if (hands && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    if (overlay.width !== video.videoWidth) {
      overlay.width = video.videoWidth;
      overlay.height = video.videoHeight;
    }
    const now = performance.now();
    const result = detectHands(hands.landmarker, video, now);
    drawHands(ctx, result);
    fps.tick(now);
    updateHud(result.landmarks.length);
    recognise(result, now);
  }
  requestAnimationFrame(loop);
}

// ---- Recognise -> hold -> confirm -> speak ---------------------------------
const holdEl = document.getElementById('hold');
const holdFill = document.getElementById('hold-fill');
const liveSign = document.getElementById('live-sign');
const RING = 75; // hold gauge arc length (pathLength 100, 270° of it)

let latestFeatures = null; // newest hand vector (null = no hand), read by teach mode
let teaching = false;

function recognise(result, now) {
  latestFeatures = result.landmarks.length
    ? normaliseFrame(handsFromResult(result), video.videoWidth / video.videoHeight)
    : null;
  if (teaching) {
    holdEl.hidden = true; // recording takes: nothing is confirmed meanwhile
    return;
  }
  if (!classifier) return;
  let prediction = null;
  if (latestFeatures) {
    const nn = classify(classifier, latestFeatures);
    const knn = taught.all.length ? matchTaught(taught.all, latestFeatures) : null;
    prediction = combine(nn, knn, { threshold: confirmer.config.threshold, noSign: classifier.noSign });
  }
  // Testing aid: what the model sees right now ("?" = rejected as an unknown hand shape).
  liveSign.textContent = !prediction
    ? 'no sign'
    : prediction.gated
      ? `no sign (${prediction.raw}?)`
      : prediction.label === classifier.noSign
        ? 'no sign'
        : `${prediction.label}${prediction.from === 'taught' ? ' (taught)' : ''} ${(prediction.confidence * 100).toFixed(0)}%`;

  const state = confirmer.update(prediction, now);
  if (state.label) {
    const info = infoFor(state.label);
    holdEl.hidden = false;
    holdEl.classList.toggle('done', state.progress >= 1);
    holdFill.style.strokeDashoffset = String(RING * (1 - state.progress));
    document.getElementById('hold-ta').textContent = info.ta || state.label;
    document.getElementById('hold-en').textContent = info.en || '';
  } else {
    holdEl.hidden = true;
  }
  if (state.confirmed) onConfirmed(state.confirmed);
}

/** A sign was held for 0.7 s: add it as a chip and say the word once (device voice only: instant). */
function onConfirmed(label) {
  if (learnTarget) return onLearnAttempt(label); // practising: check the sign, don't add a chip
  const info = infoFor(label);
  if (!keywords.add(label)) {
    showCaption({ ta: '', en: 'Too many words: tap Speak or Clear' }, '');
    return;
  }
  speak({ ta: info.ta, en: info.en }, voicePref());
  if (label === 'HELP' && sosEnabled.checked) startSos();
}

// ---- Keyword chips -> sentence -> speech ----------------------------------
const capBox = document.querySelector('.captions');
const chipsEl = document.getElementById('kw-chips');
const btnUndo = document.getElementById('btn-undo');
const btnClear = document.getElementById('btn-clear');
const btnSpeak = document.getElementById('btn-speak');
const voiceLang = document.getElementById('voice-lang');
const voicePref = () => voiceLang.value;

const keywords = createKeywordBuffer(renderChips);
let lastCount = 0;
function renderChips(words) {
  chipsEl.replaceChildren(
    ...words.map((w, i) => {
      const info = infoFor(w);
      const li = document.createElement('li');
      li.className = 'kw-chip' + (i === words.length - 1 && words.length > lastCount ? ' new' : '');
      const ta = Object.assign(document.createElement('span'), { className: 'ta', lang: 'ta', textContent: info.ta || w });
      const en = Object.assign(document.createElement('span'), { className: 'en', textContent: w });
      li.append(ta, en);
      return li;
    }),
  );
  lastCount = words.length;
  renderPack(); // signed words move matching pack phrases to the top
  document.getElementById('kw-empty').hidden = words.length > 0;
  btnUndo.disabled = btnClear.disabled = btnSpeak.disabled = words.length === 0;
}

function showCaption({ ta, en }, source) {
  document.getElementById('cap-ta').textContent = ta || '—';
  document.getElementById('cap-en').textContent = en || '—';
  document.getElementById('cap-source').textContent = source;
  capBox.classList.remove('flash');
  void capBox.offsetWidth; // restart the flash animation
  capBox.classList.add('flash');
}

const SOURCE_LABEL = {
  gemini: 'Gemini',
  groq: 'Groq (backup)',
  sarvam: 'Sarvam (backup)',
  'phrase-table': 'offline phrase table',
  words: 'signed words only (no sentence available)',
};

/** Speak button: build the sentence, show it, say it. Captions always appear, even if audio fails. */
async function speakKeywords() {
  const words = keywords.words;
  if (!words.length) return;
  btnSpeak.disabled = true;
  btnSpeak.classList.add('busy');
  btnSpeak.textContent = '… யோசிக்கிறது';
  try {
    const sentence = await getSentence(words, { signs: allSigns() });
    const where = `${words.join(' · ')} → ${SOURCE_LABEL[sentence.source] || sentence.source}${sentence.cached ? ' (cached)' : ''}`;
    showCaption(sentence, where);
    const spoken = await speakSentence(sentence, voicePref());
    const how = spoken.via === 'device' ? `device ${spoken.lang} voice` : spoken.via === 'sarvam' ? `Sarvam ${spoken.lang} voice` : 'no voice available — read the caption';
    document.getElementById('cap-source').textContent = `${where} · ${how}`;
    keywords.clear(); // ready for the next sentence
  } finally {
    btnSpeak.classList.remove('busy');
    btnSpeak.textContent = '🔊 பேசு · Speak';
    btnSpeak.disabled = keywords.words.length === 0;
  }
}

// ---- Context packs (Phase 7) -----------------------------------------------------
const packTabs = document.getElementById('pack-tabs');
const packList = document.getElementById('pack-phrases');
let currentPack = findPack(packsData.packs, localStorage.getItem('signsetu.pack'));

function renderPackTabs() {
  packTabs.replaceChildren(
    ...packsData.packs.map((p) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(p.id === currentPack.id));
      b.dataset.pack = p.id;
      b.append(
        Object.assign(document.createElement('span'), { className: 'icon', textContent: p.icon }),
        Object.assign(document.createElement('span'), { lang: 'ta', textContent: p.ta }),
      );
      b.title = p.en;
      b.addEventListener('click', () => {
        currentPack = p;
        packExpanded = false;
        localStorage.setItem('signsetu.pack', p.id);
        renderPackTabs();
        renderPack();
      });
      return b;
    }),
  );
}

const PACK_SHORT = 5; // keep the page short on a phone; "More" shows the rest
let packExpanded = false;

function renderPack() {
  const list = suggestPhrases(currentPack, phraseTable, keywords.words);
  const shown = packExpanded ? list : list.slice(0, PACK_SHORT);
  const more = document.createElement('li');
  if (list.length > PACK_SHORT) {
    const b = Object.assign(document.createElement('button'), {
      type: 'button',
      className: 'secondary more',
      textContent: packExpanded ? 'Fewer phrases ▴' : `More phrases (${list.length - PACK_SHORT}) ▾`,
    });
    b.addEventListener('click', () => {
      packExpanded = !packExpanded;
      renderPack();
    });
    more.append(b);
  }
  packList.replaceChildren(
    ...shown.map((ph) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      if (ph.match === 2) b.classList.add('match');
      b.append(
        Object.assign(document.createElement('span'), { className: 'ta', lang: 'ta', textContent: ph.ta }),
        Object.assign(document.createElement('span'), { className: 'en', textContent: ph.en }),
        Object.assign(document.createElement('span'), { className: 'kw', textContent: ph.keywords.join(' · ') }),
      );
      b.addEventListener('click', () => sayPhrase(ph));
      li.append(b);
      return li;
    }),
    ...(more.firstChild ? [more] : []),
  );
}

/** Tap a ready phrase: show and say it straight away (works offline). */
async function sayPhrase(ph) {
  showCaption(ph, `${currentPack.icon} ${currentPack.en} phrase · offline phrase table`);
  keywords.clear();
  const spoken = await speakSentence(ph, voicePref());
  const how = spoken.via === 'device' ? `device ${spoken.lang} voice` : spoken.via === 'sarvam' ? `Sarvam ${spoken.lang} voice` : 'no voice available — read the caption';
  document.getElementById('cap-source').textContent += ` · ${how}`;
}

// ---- SOS (Phase 7) — SIMULATION ONLY: nothing is ever sent ---------------------
const sosEl = document.getElementById('sos');
const sosTitle = document.getElementById('sos-title');
const sosLoc = document.getElementById('sos-loc');
const sosResult = document.getElementById('sos-result');
const btnSosCancel = document.getElementById('sos-cancel');
const btnSosNow = document.getElementById('sos-now');
const sosEnabled = document.getElementById('sos-enabled');
sosEnabled.checked = localStorage.getItem('signsetu.sos') !== 'off';
sosEnabled.addEventListener('change', () => localStorage.setItem('signsetu.sos', sosEnabled.checked ? 'on' : 'off'));
// Backup: one tap opens the same (simulated) alert, if signing HELP isn't possible or isn't recognised.
document.getElementById('btn-sos').addEventListener('click', () => startSos());

let sosCancelCountdown = null;
let sosLocation = null; // Promise of { location, reason }

function startSos() {
  if (!sosEl.hidden) return; // already open
  sosEl.hidden = false;
  sosResult.hidden = true;
  btnSosNow.hidden = false;
  btnSosCancel.textContent = '✕ Cancel · ரத்து';
  sosLoc.textContent = 'Getting your location…';
  sosLocation = getLocation()
    .then((location) => {
      sosLoc.textContent = `📍 ${location.lat.toFixed(5)}, ${location.lon.toFixed(5)} (±${Math.round(location.accuracy)} m)`;
      return { location };
    })
    .catch((err) => {
      sosLoc.textContent = `📍 ${err.message}`;
      return { location: null, reason: err.message };
    });
  sosCancelCountdown = startCountdown(
    SOS_COUNTDOWN_S,
    (s) => (sosTitle.textContent = `🆘 Help alert in ${s}…`),
    sendSos,
  );
  btnSosCancel.focus();
}

async function sendSos() {
  sosCancelCountdown?.();
  sosCancelCountdown = null;
  btnSosNow.hidden = true;
  sosTitle.textContent = '🆘 Help alert (simulated)';
  const { location, reason } = await sosLocation;
  document.getElementById('sos-text').textContent = buildSosMessage({ location, reason }).text;
  sosResult.hidden = false;
  btnSosCancel.textContent = 'Close · மூடு';
  // Say it out loud too, so people nearby notice.
  speakSentence(phraseTable.HELP, voicePref());
}

function closeSos() {
  sosCancelCountdown?.();
  sosCancelCountdown = null;
  sosEl.hidden = true;
}

btnSosCancel.addEventListener('click', closeSos);
btnSosNow.addEventListener('click', sendSos);
sosEl.addEventListener('keydown', (e) => e.key === 'Escape' && closeSos());

// ---- Learning mode (Phase 7) ----------------------------------------------------
const learnEl = document.getElementById('learn');
const learnGrid = document.getElementById('learn-grid');
const learnTargetEl = document.getElementById('learn-target');
const learnPrompt = document.getElementById('learn-prompt');
let learnTarget = null;
let learnScore = createScore();

function learnableIds() {
  return allSigns().filter((s) => !s.noSign).map((s) => s.id);
}

function renderLearnGrid() {
  learnGrid.replaceChildren(
    ...learnableIds().map((id) => {
      const card = makeCard(infoFor(id), cardArt(id));
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.addEventListener('click', () => practise(id));
      card.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), practise(id)));
      return card;
    }),
  );
}

function practise(id) {
  learnTarget = id;
  confirmer.reset();
  const info = infoFor(id);
  document.getElementById('learn-card').replaceChildren(makeCard(info, cardArt(id)));
  learnPrompt.textContent = `Make the sign for “${info.ta || info.en}” (${id}) in the camera and hold it.`;
  learnPrompt.className = 'learn-prompt';
  document.getElementById('learn-score').textContent = learnScore.text;
  learnTargetEl.hidden = false;
  learnTargetEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  if (!video.srcObject) learnPrompt.textContent += ' (Start the camera first.)';
}

function onLearnAttempt(label) {
  const result = checkAttempt(learnTarget, label);
  learnScore.record(result);
  const got = infoFor(label);
  if (result === 'correct') {
    learnPrompt.textContent = `✓ சரி! Correct: ${got.ta || got.en}`;
    speak({ ta: 'சரி', en: 'correct' }, voicePref());
  } else {
    learnPrompt.textContent = `That looked like ${got.ta || got.en} (${label}). Compare with the card and try again.`;
  }
  learnPrompt.className = `learn-prompt ${result}`;
  document.getElementById('learn-score').textContent = learnScore.text;
}

function stopPractising() {
  learnTarget = null;
  learnTargetEl.hidden = true;
  learnScore = createScore();
}

document.getElementById('btn-learn-random').addEventListener('click', () => practise(pickNext(learnableIds(), learnTarget)));
document.getElementById('btn-learn-next').addEventListener('click', () => practise(pickNext(learnableIds(), learnTarget)));
document.getElementById('btn-learn-stop').addEventListener('click', stopPractising);
learnEl.addEventListener('toggle', () => {
  if (learnEl.open) renderLearnGrid();
  else stopPractising(); // closing the panel returns to normal signing
});

renderPackTabs();
renderPack();

// ---- Teach a sign (Phase 5) ----------------------------------------------------
const teachEn = document.getElementById('teach-en');
const teachTa = document.getElementById('teach-ta');
const btnTeach = document.getElementById('btn-teach');
const teachStatus = document.getElementById('teach-status');
const taughtList = document.getElementById('taught-list');
const teachPrompt = document.getElementById('teach-prompt');

function setTeachStatus(text, kind = '') {
  teachStatus.textContent = text;
  teachStatus.className = `teach-status ${kind}`;
}

function renderTaught() {
  taughtList.replaceChildren(
    ...taught.signs.map((s) => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'name';
      const title = Object.assign(document.createElement('span'), { lang: 'ta', textContent: `${s.ta || s.en} · ${s.id}` });
      const sub = Object.assign(document.createElement('small'), {
        textContent: `${s.variant ? 'your own way of a core sign' : 'new sign'} · ${s.count} examples`,
      });
      name.append(title, sub);
      const del = Object.assign(document.createElement('button'), { type: 'button', className: 'secondary', textContent: '✕' });
      del.setAttribute('aria-label', `Delete taught sign ${s.id}`);
      del.addEventListener('click', () => {
        if (!confirm(`Delete the taught sign "${s.id}" from this device?`)) return;
        taught.remove(s.id);
        renderTaught();
        updateModelChip();
        setTeachStatus(`Deleted ${s.id}.`);
      });
      li.append(name, del);
      return li;
    }),
  );
}

/** Show the take-by-take prompt on top of the camera. */
function showTeachProgress({ take, of, phase, frames }) {
  teachPrompt.hidden = false;
  teachPrompt.classList.toggle('recording', phase === 'recording');
  document.getElementById('teach-take').textContent =
    phase === 'ready' ? `Take ${take} of ${of}: get ready` : phase === 'recording' ? `Take ${take} of ${of}: hold it!` : 'Done ✓';
  document.getElementById('teach-msg').textContent =
    phase === 'ready' ? 'Lower your hand, then make the sign' : phase === 'recording' ? 'Keep the sign steady' : '';
  const done = (take - 1) * TEACH.framesPerTake + (phase === 'ready' ? 0 : frames);
  document.getElementById('teach-bar').style.width = `${(100 * done) / (of * TEACH.framesPerTake)}%`;
}

async function teachSign() {
  let sign;
  try {
    sign = resolveSign({ en: teachEn.value, ta: teachTa.value }, vocab.signs);
  } catch (err) {
    setTeachStatus(err.message, 'bad');
    teachEn.focus();
    return;
  }
  if (!video.srcObject) {
    setTeachStatus('Start the camera first (button on the camera view).', 'bad');
    return;
  }
  teaching = true;
  btnTeach.disabled = true;
  confirmer.reset();
  setTeachStatus(`Teaching ${sign.id}… watch the camera view.`);
  stage.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const started = performance.now();
  try {
    const samples = await recordTakes(() => latestFeatures, { onProgress: showTeachProgress });
    const saved = taught.add(sign, samples);
    renderTaught();
    updateModelChip();
    const secs = ((performance.now() - started) / 1000).toFixed(0);
    setTeachStatus(
      `✓ ${sign.id} learned in ${secs} s${sign.variant ? ' (your own way of this core sign)' : ''}. Try it now!` +
        (saved ? '' : ' (Storage is full: it will be forgotten on reload.)'),
      'ok',
    );
    teachEn.value = '';
    teachTa.value = '';
  } catch (err) {
    setTeachStatus(err.message, 'bad');
  } finally {
    teaching = false;
    btnTeach.disabled = false;
    setTimeout(() => (teachPrompt.hidden = true), 800);
  }
}

btnTeach.addEventListener('click', teachSign);
teachEn.addEventListener('input', () => {
  // Typing a core sign's name: show its Tamil word, so the user sees it's a variant.
  const id = teachEn.value.trim() && (() => { try { return resolveSign({ en: teachEn.value }, vocab.signs); } catch { return null; } })();
  if (id?.variant) {
    teachTa.value = id.ta;
    setTeachStatus(`"${id.id}" is a core sign: this will add your own way of signing it.`);
  } else if (teachStatus.textContent.includes('is a core sign')) {
    setTeachStatus('');
  }
});
renderTaught();

// ---- Two-way mode (Phase 6): speech -> text + sign cards ---------------------
const listenLang = document.getElementById('listen-lang');
const btnMic = document.getElementById('btn-mic');
const listenStatus = document.getElementById('listen-status');
const heardEl = document.getElementById('heard');
const cardsEl = document.getElementById('sign-cards');
const MIC_LABEL = '🎤 Tap and speak';

const hasRecognition = Boolean(getRecognitionClass());
const hasRecorder = typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
let browserFailed = sessionStorage.getItem('signsetu.sttFallback') === '1';
let recording = null; // Sarvam mode: the active recording
let listening = false;

function setListenStatus(text, bad = false) {
  listenStatus.textContent = text;
  listenStatus.classList.toggle('bad', bad);
}

/** Art for a card: our recorded skeleton / photo for core signs, an example for taught signs. */
function cardArt(id) {
  if (signCards.cards[id]) return signCards.cards[id];
  const t = taught.all.find((s) => s.id === id);
  return t ? { hands: featuresToHands(t.samples[Math.floor(t.samples.length / 2)]) } : {};
}

/** Show what was heard and its sign cards. partial = still being spoken (updates live). */
let shownCards = '';
function showHeard(text, partial = false) {
  heardEl.classList.toggle('partial', partial);
  heardEl.textContent = text || '';
  const matches = matchSigns(text, allSigns());
  const key = matches.map((m) => m.id).join(' ');
  // While speaking, only redraw the cards when the matched signs change.
  if (partial && key === shownCards) return matches;
  shownCards = key;
  cardsEl.replaceChildren(...matches.map((m) => makeCard(infoFor(m.id), cardArt(m.id))));
  if (text && !matches.length && !partial) {
    cardsEl.append(Object.assign(document.createElement('p'), { className: 'no-cards', textContent: 'No sign card for these words yet: read the text above.' }));
  }
  return matches;
}

function micIdle() {
  listening = false;
  btnMic.classList.remove('live');
  btnMic.disabled = false;
  btnMic.textContent = MIC_LABEL;
  showLevel(0);
  micLevel.hidden = true;
}

// Mic loudness bar: shows the microphone is really picking the speaker up.
const micLevel = document.getElementById('mic-level');
const micLevelBar = micLevel.querySelector('span');
let loudSeen = false;
function showLevel(v) {
  micLevelBar.style.width = `${Math.min(100, Math.round(v * 250))}%`;
  if (v > 0.06) loudSeen = true;
}

// Android Chrome's recogniser can't share the mic with a recording, so the
// backup recording (sent to Sarvam if the browser hears nothing) runs on laptops only.
const canRecordAlongside = hasRecorder && !/Android/i.test(navigator.userAgent);

async function transcribeBackup(backup, lang, why) {
  setListenStatus(`${why}: checking the recording with Sarvam…`);
  btnMic.disabled = true;
  btnMic.textContent = '… கேட்கிறது';
  const text = await transcribeSarvam(await backup.stop(), lang);
  const m = showHeard(text);
  setListenStatus(
    text ? `Heard via Sarvam · ${m.length} sign card${m.length === 1 ? '' : 's'}` : loudSeen ? 'Nothing understood. Tap and try again, a little slower.' : micErrorMessage('quiet'),
    !text,
  );
}

/** Record with the mic for Sarvam; the next tap on the mic stops and transcribes. */
async function startSarvamListening(status) {
  listening = true;
  btnMic.classList.add('live');
  try {
    micLevel.hidden = false;
    recording = await startRecording({ maxMs: 15000, onAutoStop: () => recording && onMic(), onLevel: showLevel });
    btnMic.textContent = '⏹ Tap when done';
    setListenStatus(status);
  } catch (err) {
    recording = null;
    setListenStatus(micErrorMessage(err.name), true);
    micIdle();
  }
}

async function onMic() {
  const lang = listenLang.value;
  if (navigator.onLine === false) return setListenStatus(micErrorMessage('offline'), true);

  // Sarvam mode, second tap: stop and transcribe.
  if (recording) {
    const rec = recording;
    recording = null;
    btnMic.disabled = true;
    btnMic.textContent = '… கேட்கிறது';
    setListenStatus('Understanding speech (Sarvam)…');
    try {
      const text = await transcribeSarvam(await rec.stop(), lang);
      const m = showHeard(text);
      setListenStatus(text ? `Heard via Sarvam · ${m.length} sign card${m.length === 1 ? '' : 's'}` : 'Nothing heard. Tap and try again.', !text);
    } catch (err) {
      setListenStatus(err.message, true);
    } finally {
      micIdle();
    }
    return;
  }
  // Browser mode, second tap: stop now (the words so far are kept).
  if (listening) {
    listenBrowser.current?.stop();
    return;
  }

  const engine = pickEngine({ hasRecognition, hasRecorder, browserFailed });
  if (!engine) return setListenStatus('This browser cannot use the microphone for speech. Try Chrome.', true);
  listening = true;
  loudSeen = false;
  btnMic.classList.add('live');
  showHeard('', true);

  if (engine === 'sarvam') return startSarvamListening('Listening (Sarvam)… tap again when the speaker has finished (max 15 s).');

  // Laptop: also record, so nothing is lost if the browser's recogniser misses it.
  let backup = null;
  if (canRecordAlongside) {
    try {
      backup = await startRecording({ maxMs: 30000, onLevel: showLevel });
      micLevel.hidden = false;
    } catch {
      backup = null; // e.g. permission denied: the recogniser reports it below
    }
  }
  btnMic.textContent = '⏹ Listening… tap to stop';
  setListenStatus('Listening… speak now. Words appear below as you speak.');
  let retryWithSarvam = false;
  try {
    const text = await listenBrowser({ lang, onPartial: (t) => showHeard(t, true) });
    if (text) {
      backup?.stop(); // not needed
      const m = showHeard(text);
      setListenStatus(`Heard via browser · ${m.length} sign card${m.length === 1 ? '' : 's'}`);
    } else if (backup) {
      await transcribeBackup(backup, lang, 'The browser heard nothing');
    } else {
      showHeard('');
      setListenStatus('Nothing heard. Tap and try again.', true);
    }
  } catch (err) {
    if (backup && err.code !== 'not-allowed') {
      // The recogniser failed (no speech, network, …) but we have the audio: ask Sarvam.
      try {
        await transcribeBackup(backup, lang, err.code === 'no-speech' ? 'The browser heard nothing' : `Browser recognition failed (${err.code})`);
      } catch (e) {
        setListenStatus(e.message, true);
      }
    } else if (FALLBACK_ERRORS.has(err.code) && hasRecorder) {
      // This browser's recogniser can't work here: use Sarvam from now on.
      browserFailed = true;
      sessionStorage.setItem('signsetu.sttFallback', '1');
      setListenStatus(`Browser speech recognition unavailable (${err.code}): switched to Sarvam. Tap the mic again.`, true);
    } else if (err.code === 'no-speech' && hasRecorder) {
      retryWithSarvam = true; // no recording to fall back on: listen again, with Sarvam
    } else {
      setListenStatus(err.message, true);
    }
  } finally {
    backup?.stop();
    micIdle();
  }
  if (retryWithSarvam) {
    await startSarvamListening("The browser didn't catch that. Listening again with Sarvam: speak now, then tap ⏹ when done.");
  }
}

btnMic.addEventListener('click', onMic);
listenLang.addEventListener('change', () => localStorage.setItem('signsetu.listenLang', listenLang.value));
listenLang.value = localStorage.getItem('signsetu.listenLang') || 'ta-IN';
if (!hasRecognition && !hasRecorder) {
  btnMic.disabled = true;
  setListenStatus('This browser has no speech recognition or microphone recording. Two-way mode needs Chrome, Edge or Safari.', true);
} else if (!hasRecognition || browserFailed) {
  setListenStatus('Using Sarvam speech-to-text (online): tap to start, tap again to stop.');
}

// ---- App version + updates -----------------------------------------------------
document.getElementById('app-version').textContent = `SignSetu ${__APP_VERSION__}`;
// The offline cache serves the previous version first; when the new version has
// installed itself, reload once so nobody keeps running old code by accident.
// (Not on the very first visit, and not while the mic or a hold is in progress.)
if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    reloading = true;
    const reload = () => (listening || recording ? setTimeout(reload, 1000) : location.reload());
    reload();
  });
}

// Dev-only testing hook (stripped from production builds): in the browser console,
// signsetu.sign('ME') acts exactly as if ME had been held for 0.7 s.
if (import.meta.env.DEV) {
  window.signsetu = {
    sign: onConfirmed,
    keywords,
    heard: showHeard, // signsetu.heard('தண்ணீர்') = as if the other person said it
    taught,
    // Feed a fake hand vector to the recogniser/teacher (no camera needed).
    setFeatures: (f) => (latestFeatures = f),
    recognise: (f) => {
      const nn = classify(classifier, f);
      const knn = taught.all.length ? matchTaught(taught.all, f) : null;
      return combine(nn, knn, { threshold: confirmer.config.threshold, noSign: classifier.noSign });
    },
  };
}

btnUndo.addEventListener('click', () => keywords.undo());
btnClear.addEventListener('click', () => keywords.clear());
btnSpeak.addEventListener('click', speakKeywords);
voiceLang.addEventListener('change', () => localStorage.setItem('signsetu.voice', voiceLang.value));
voiceLang.value = localStorage.getItem('signsetu.voice') || 'ta';

let lastHudUpdate = 0;
function updateHud(count) {
  const now = performance.now();
  if (count !== lastHandCount || now - lastHudUpdate > 250) {
    fpsEl.textContent = `${fps.fps} FPS`;
    handCountEl.textContent = `${count} ${count === 1 ? 'hand' : 'hands'}`;
    lastHandCount = count;
    lastHudUpdate = now;
  }
}

btnCamera.addEventListener('click', openCamera);
btnSwitch.addEventListener('click', async () => {
  facing = facing === 'user' ? 'environment' : 'user';
  lastVideoTime = -1;
  await handsReady;
  openCamera();
});

// ---- Online / offline ------------------------------------------------------
function updateOnline() {
  setStatus('online', navigator.onLine ? 'ok' : 'bad', navigator.onLine ? 'online' : 'offline');
}
window.addEventListener('online', updateOnline);
window.addEventListener('offline', updateOnline);
updateOnline();

// ---- LLM connections (through our /api proxy; keys never reach the phone) ----
async function checkHealth() {
  setStatus('llm', 'todo', 'checking…');
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const health = await res.json();
    const { state, detail } = llmStateFromHealth(health);
    setStatus('llm', state, detail);
    console.table(health);
  } catch (err) {
    setStatus('llm', 'warn', `/api unreachable (${err.message}) — offline phrase table only`);
  }
}

// ---- Voices (Chrome loads them asynchronously) -----------------------------
function checkVoices() {
  if (!('speechSynthesis' in window)) {
    setStatus('voice', 'bad', 'This browser has no speech synthesis');
    return;
  }
  const update = () => {
    const voices = speechSynthesis.getVoices();
    if (voices.length) {
      const { state, detail } = voiceStateFromVoices(voices);
      setStatus('voice', state, detail);
    }
  };
  update();
  speechSynthesis.addEventListener('voiceschanged', update);
  // Some browsers never fire voiceschanged when they have no voices at all.
  setTimeout(() => {
    if (!speechSynthesis.getVoices().length) setStatus('voice', 'bad', 'No voices found on this device');
  }, 3000);
}

document.getElementById('btn-recheck').addEventListener('click', checkHealth);

checkVoices();
checkHealth();
