// A slim TensorFlow.js: only the core, the layers API and the CPU backend.
// Skipping the WebGL backend, converter and data packages saves ~55 kB (gzip),
// and a model this small runs fast on the CPU, leaving the GPU to MediaPipe.
import * as core from '@tensorflow/tfjs-core';
// Adds tensor methods like t.argMax(); the full bundle registers these too.
// (Bundler-only file: Node scripts use the full '@tensorflow/tfjs' instead.)
import '@tensorflow/tfjs-core/dist/public/chained_ops/register_all_chained_ops.js';
import * as layers from '@tensorflow/tfjs-layers';
import '@tensorflow/tfjs-backend-cpu';
// Training (gradients) is only needed in the recorder: it imports
// '@tensorflow/tfjs-core/dist/register_all_gradients.js' itself.

export const tf = { ...core, ...layers };
