// Dataset recorder (dev tool, not part of the app build).
// Pick a sign, press Record, hold the sign: N landmark samples are saved.
// Data lives in this browser's localStorage until you download dataset.json.
import '../src/style.css';
import './record.css';
import { startCamera, cameraErrorMessage } from '../src/camera.js';
import { createHands, detectHands, drawHands } from '../src/hands.js';
import { createFpsMeter } from '../src/fps.js';
import { makeSample, countSamples, mergeSamples, parseDataset, datasetFile } from '../src/dataset.js';
import vocab from '../src/data/signs.json';

const STORE_KEY = 'signsetu.dataset.v1';
const PERSON_KEY = 'signsetu.person';
const SAMPLE_GAP_MS = 100; // spread samples out so they aren't 40 copies of one frame
const TARGET = 40; // gate: >= 40 samples per sign

const $ = (id) => document.getElementById(id);
const video = $('video');
const ctx = $('overlay').getContext('2d');

// ---- Stored dataset ----------------------------------------------------------
let samples = load();
let lastBatchIds = [];

function load() {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) || '[]');
  } catch {
    return [];
  }
}

function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(samples));
  } catch (err) {
    alert('Browser storage is full. Download dataset.json now, then Clear all to keep recording.');
    throw err;
  }
  renderCounts();
}

// ---- Form ------------------------------------------------------------------
const signSelect = $('sign');
for (const s of vocab.signs) {
  const opt = document.createElement('option');
  opt.value = s.id;
  opt.textContent = `${s.id}${s.ta ? ' Â· ' + s.ta : ''}`;
  signSelect.append(opt);
}
$('person').value = localStorage.getItem(PERSON_KEY) || '';
$('person').addEventListener('input', (e) => localStorage.setItem(PERSON_KEY, e.target.value.trim()));

function updateHint() {
  const sign = vocab.signs.find((s) => s.id === signSelect.value);
  $('sign-hint').textContent = sign?.noSign
    ? 'NONE = "no sign": move your hands around randomly, rest them, half-make other signs.'
    : `${sign.en}${sign.islrtc ? ' Â· ISLRTC: ' + sign.islrtc : ' Â· add the ISLRTC reference in signs.json'}`;
}
signSelect.addEventListener('change', updateHint);
$('batch').addEventListener('input', () => ($('btn-record').textContent = `Record ${batchSize()} samples`));
const batchSize = () => Math.min(200, Math.max(5, Number($('batch').value) || TARGET));
updateHint();

// ---- Counts table ----------------------------------------------------------
function renderCounts() {
  const counts = countSamples(samples);
  const people = [...new Set(samples.map((s) => s.person))].sort();
  const head = `<tr><th>Sign</th>${people.map((p) => `<th>${esc(p)}</th>`).join('')}<th>Total</th></tr>`;
  const rows = vocab.signs
    .map((s) => {
      const c = counts[s.id] || { total: 0 };
      const cells = people.map((p) => `<td class="${(c[p] || 0) >= TARGET ? 'done' : ''}">${c[p] || 0}</td>`).join('');
      return `<tr><td>${s.id}</td>${cells}<td class="${c.total >= TARGET ? 'done' : ''}">${c.total}</td></tr>`;
    })
    .join('');
  $('counts').innerHTML = head + rows;
  const doneSigns = vocab.signs.filter((s) => (counts[s.id]?.total || 0) >= TARGET).length;
  $('total').textContent = `${samples.length} samples Â· ${doneSigns}/${vocab.signs.length} signs have ${TARGET}+`;
}

function esc(text) {
  return String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

// ---- Camera + tracking -----------------------------------------------------
let hands = null;
let lastVideoTime = -1;
let latest = null; // latest result, for recording
const fps = createFpsMeter();

createHands()
  .then((h) => {
    hands = h;
    $('stage-note').querySelector('p').textContent = 'Camera video stays on this device.';
    $('btn-camera').disabled = false;
  })
  .catch((err) => {
    $('stage-note').querySelector('p').textContent = `Hand model failed to load: ${err.message}`;
  });

$('btn-camera').addEventListener('click', async () => {
  try {
    await startCamera(video, 'user');
    $('stage').classList.add('mirrored');
    $('stage-note').hidden = true;
    $('hud').hidden = false;
    $('btn-record').disabled = false;
    requestAnimationFrame(loop);
  } catch (err) {
    $('stage-note').classList.add('error');
    $('stage-note').querySelector('p').textContent = cameraErrorMessage(err);
  }
});

function loop() {
  if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const canvas = ctx.canvas;
    if (canvas.width !== video.videoWidth) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
    }
    const now = performance.now();
    latest = detectHands(hands.landmarker, video, now);
    drawHands(ctx, latest);
    fps.tick(now);
    $('fps').textContent = `${fps.fps} FPS`;
    $('hand-count').textContent = `${latest.landmarks.length} hands`;
  }
  requestAnimationFrame(loop);
}

// ---- Recording -------------------------------------------------------------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function record() {
  const person = $('person').value.trim();
  if (!person) {
    $('record-status').textContent = 'Type your name first, so we can check both team members recorded each sign.';
    $('person').focus();
    return;
  }
  const sign = signSelect.value;
  const n = batchSize();
  $('btn-record').disabled = true;

  for (const c of ['3', '2', '1']) {
    $('countdown').hidden = false;
    $('countdown').textContent = c;
    await sleep(700);
  }
  $('countdown').hidden = true;

  const batch = [];
  let lastT = 0;
  const started = performance.now();
  while (batch.length < n) {
    await sleep(16);
    if (performance.now() - started > n * SAMPLE_GAP_MS + 20000) break; // give up if no hands for 20 s
    if (!latest || latest.landmarks.length === 0) {
      $('record-status').textContent = `No hand visible â€” ${batch.length}/${n}`;
      continue;
    }
    if (performance.now() - lastT < SAMPLE_GAP_MS) continue;
    lastT = performance.now();
    const aspect = video.videoWidth / video.videoHeight;
    batch.push(makeSample(latest, { sign, person, aspect }));
    $('progress-bar').style.width = `${(batch.length / n) * 100}%`;
    $('record-status').textContent = `Recording ${sign}: ${batch.length}/${n}`;
  }

  samples = samples.concat(batch);
  lastBatchIds = batch.map((s) => s.id);
  save();
  $('record-status').textContent =
    batch.length === n ? `Saved ${n} samples of ${sign}.` : `Stopped: saved ${batch.length}/${n} (no hand seen for a while).`;
  $('progress-bar').style.width = '0%';
  $('btn-record').disabled = false;
}

$('btn-record').addEventListener('click', record);

// ---- File + edit buttons ---------------------------------------------------
$('btn-export').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(datasetFile(samples))], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'dataset.json' });
  a.click();
  URL.revokeObjectURL(a.href);
});

$('import').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const incoming = parseDataset(JSON.parse(await file.text()));
    const before = samples.length;
    samples = mergeSamples(samples, incoming);
    save();
    $('record-status').textContent = `Imported ${samples.length - before} new samples from ${file.name}.`;
  } catch (err) {
    $('record-status').textContent = `Import failed: ${err.message}`;
  }
  e.target.value = '';
});

$('btn-undo').addEventListener('click', () => {
  if (!lastBatchIds.length) return;
  const ids = new Set(lastBatchIds);
  samples = samples.filter((s) => !ids.has(s.id));
  $('record-status').textContent = `Removed the last recording (${lastBatchIds.length} samples).`;
  lastBatchIds = [];
  save();
});

$('btn-clear').addEventListener('click', () => {
  if (!samples.length) return;
  if (!confirm(`Delete all ${samples.length} samples from this browser? Download dataset.json first if you want to keep them.`)) return;
  samples = [];
  lastBatchIds = [];
  save();
});

// ---- Train in the browser --------------------------------------------------
$('btn-train').addEventListener('click', async () => {
  const status = $('train-status');
  const labels = vocab.signs.map((s) => s.id);
  const missing = labels.filter((l) => !samples.some((s) => s.sign === l));
  if (missing.length) {
    status.textContent = `Record these signs first: ${missing.join(', ')}`;
    return;
  }
  $('btn-train').disabled = true;
  try {
    // Loaded only when needed, so the recorder itself stays light.
    const { tf } = await import('../src/tf.js');
    await import('@tensorflow/tfjs-core/dist/register_all_gradients.js'); // needed to train
    await tf.setBackend('cpu');
    const { toTrainingData, trainModel, saveModelFiles, gateItems } = await import('../src/model.js');
    const { buildGate, GATE_MARGIN } = await import('../src/gate.js');
    const data = toTrainingData(samples, labels);
    const epochs = 60;
    const { model } = await trainModel(tf, data.xs, data.ys, labels.length, {
      epochs,
      onEpoch: (e, logs) => {
        status.textContent = `Trainingâ€¦ epoch ${e + 1}/${epochs} (training accuracy ${(logs.acc * 100).toFixed(0)}%)`;
      },
    });
    const noSign = vocab.signs.find((s) => s.noSign)?.id;
    const people = new Set(data.samples.map((s) => s.person)).size;
    const gate = buildGate(gateItems(data, noSign), { margin: GATE_MARGIN }); // same margin as scripts/train.mjs
    await saveModelFiles(tf, model, labels, { noSign, threshold: 0.8, trainedOn: data.xs.length, people }, async (name, content) => {
      const blob = new Blob([content], { type: name.endsWith('.bin') ? 'application/octet-stream' : 'application/json' });
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
      a.click();
      await sleep(400); // browsers block several downloads fired at the same instant
      URL.revokeObjectURL(a.href);
    }, gate);
    status.textContent = 'Done: put model.json, weights.bin, labels.json and gate.json into signsetu/public/model/, then reload the app.';
  } catch (err) {
    console.error(err);
    status.textContent = `Training failed: ${err.message}`;
  } finally {
    $('btn-train').disabled = false;
  }
});

renderCounts();
