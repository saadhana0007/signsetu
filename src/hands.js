// MediaPipe HandLandmarker (tasks-vision): 21 (x, y, z) points per hand, up to 2 hands.
// Model and WASM are served from our own /public folder, not a CDN.
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

const WASM_PATH = '/mediapipe';
const MODEL_PATH = '/models/hand_landmarker.task';

/** Load once. Tries the GPU first and falls back to the CPU. Returns { landmarker, delegate }. */
export async function createHands() {
  const fileset = await FilesetResolver.forVisionTasks(WASM_PATH);
  for (const delegate of ['GPU', 'CPU']) {
    try {
      const landmarker = await HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_PATH, delegate },
        runningMode: 'VIDEO',
        numHands: 2,
      });
      return { landmarker, delegate };
    } catch (err) {
      if (delegate === 'CPU') throw err;
      console.warn('GPU delegate failed, using CPU:', err);
    }
  }
}

/** Run detection on the current video frame. Timestamps must always increase. */
export function detectHands(landmarker, video, timestampMs) {
  return landmarker.detectForVideo(video, timestampMs);
}

/** Draw the hand skeleton (bones + joints) onto a canvas the same size as the video. */
export function drawHands(ctx, result) {
  const { width, height } = ctx.canvas;
  ctx.clearRect(0, 0, width, height);
  const colours = ['#ffd23f', '#3fc1ff'];
  result.landmarks.forEach((points, hand) => {
    ctx.strokeStyle = colours[hand % 2];
    ctx.fillStyle = colours[hand % 2];
    ctx.lineWidth = Math.max(2, width / 200);
    for (const { start, end } of HandLandmarker.HAND_CONNECTIONS) {
      ctx.beginPath();
      ctx.moveTo(points[start].x * width, points[start].y * height);
      ctx.lineTo(points[end].x * width, points[end].y * height);
      ctx.stroke();
    }
    const r = Math.max(3, width / 160);
    for (const p of points) {
      ctx.beginPath();
      ctx.arc(p.x * width, p.y * height, r, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}
