// Copies MediaPipe's WASM runtime from node_modules into public/mediapipe/,
// so the app never depends on a CDN (hall Wi-Fi may be flaky).
// Runs automatically before `npm run dev` and `npm run build`.
import { copyFileSync, mkdirSync, existsSync, statSync } from 'node:fs';

const from = 'node_modules/@mediapipe/tasks-vision/wasm';
const to = 'public/mediapipe';
const files = ['vision_wasm_internal.js', 'vision_wasm_internal.wasm'];

mkdirSync(to, { recursive: true });
for (const file of files) {
  const src = `${from}/${file}`;
  const dest = `${to}/${file}`;
  if (existsSync(dest) && statSync(dest).size === statSync(src).size) continue;
  copyFileSync(src, dest);
  console.log(`copied ${file}`);
}
