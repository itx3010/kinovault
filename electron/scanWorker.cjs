const { parentPort, workerData } = require('node:worker_threads');
const fs = require('node:fs');

const INPUT_SIZE = 320;
const SCORE_THRESHOLD = 0.45;
const NUDENET_CLASS_COUNT = 18;
const NUDENET_EXPLICIT_CLASSES = [2, 3, 4, 6, 14];

let sessionPromise = null;
let ort = null;
let sharp = null;

function loadSession() {
  if (sessionPromise) return sessionPromise;
  sessionPromise = (async () => {
    if (!fs.existsSync(workerData.modelPath)) throw new Error('Model missing.');
    ort = require('onnxruntime-node');
    sharp = require('sharp');
    const session = await ort.InferenceSession.create(workerData.modelPath, {
      intraOpNumThreads: 2,
      interOpNumThreads: 1,
      graphOptimizationLevel: 'all'
    });
    return session;
  })();
  sessionPromise.catch(() => {
    sessionPromise = null;
  });
  return sessionPromise;
}

async function toTensor(png) {
  const { data } = await sharp(Buffer.from(png))
    .resize(INPUT_SIZE, INPUT_SIZE, { fit: 'fill' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const plane = INPUT_SIZE * INPUT_SIZE;
  const floats = new Float32Array(plane * 3);
  for (let i = 0; i < plane; i += 1) {
    floats[i] = data[i * 3] / 255;
    floats[plane + i] = data[i * 3 + 1] / 255;
    floats[plane * 2 + i] = data[i * 3 + 2] / 255;
  }
  return new ort.Tensor('float32', floats, [1, 3, INPUT_SIZE, INPUT_SIZE]);
}

function maxClassScore(output) {
  const [, channels, anchors] = output.dims;
  const values = output.data;
  const transposed = channels > anchors;
  const classCount = (transposed ? anchors : channels) - 4;
  const classIndices =
    classCount === NUDENET_CLASS_COUNT
      ? NUDENET_EXPLICIT_CLASSES
      : Array.from({ length: Math.max(0, classCount) }, (_, idx) => idx);
  let best = 0;
  if (transposed) {
    const rows = channels;
    const cols = anchors;
    for (let r = 0; r < rows; r += 1) {
      for (const cls of classIndices) best = Math.max(best, values[r * cols + 4 + cls]);
    }
    return best;
  }
  for (const cls of classIndices) {
    const offset = (4 + cls) * anchors;
    for (let a = 0; a < anchors; a += 1) best = Math.max(best, values[offset + a]);
  }
  return best;
}

async function scan(png) {
  const session = await loadSession();
  const tensor = await toTensor(png);
  const outputs = await session.run({ [session.inputNames[0]]: tensor });
  const score = maxClassScore(outputs[session.outputNames[0]]);
  return { flagged: score >= SCORE_THRESHOLD, score: Number(score.toFixed(3)) };
}

parentPort.on('message', async (message) => {
  try {
    if (message.type === 'load') {
      await loadSession();
      parentPort.postMessage({ id: message.id, result: { message: 'Content filter ready.' } });
      return;
    }
    if (message.type === 'scan') {
      parentPort.postMessage({ id: message.id, result: await scan(message.png) });
      return;
    }
    parentPort.postMessage({ id: message.id, error: `Unknown task ${message.type}` });
  } catch (err) {
    parentPort.postMessage({ id: message.id, error: err && err.message ? err.message : String(err) });
  }
});
