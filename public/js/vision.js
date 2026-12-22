// MediaPipe hand tracking and object detection, loaded only after the camera starts.
const VERSION = '0.10.21';
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}`;
const MODELS = 'https://storage.googleapis.com/mediapipe-models';

export class Vision {
  hand = null;
  objects = null;

  async load() {
    const { FilesetResolver, HandLandmarker, ObjectDetector } = await import(`${CDN}/vision_bundle.mjs`);
    const files = await FilesetResolver.forVisionTasks(`${CDN}/wasm`);
    const make = async (Task, path, options) => {
      for (const delegate of ['GPU', 'CPU']) {
        try {
          return await Task.createFromOptions(files, { baseOptions: { modelAssetPath: `${MODELS}/${path}`, delegate }, runningMode: 'VIDEO', ...options });
        } catch (e) { if (delegate === 'CPU') console.warn(e); }
      }
      return null;
    };
    this.hand = await make(HandLandmarker, 'hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task', { numHands: 1 });
    this.objects = await make(ObjectDetector, 'object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite', { scoreThreshold: 0.45, maxResults: 5 });
  }
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// landmarks -> 'open' | 'point' | 'victory' | 'fist' | 'thumbsup' | 'other'
export function classify(p) {
  const up = [8, 12, 16, 20].map((tip) => dist(p[tip], p[0]) > dist(p[tip - 2], p[0]) * 1.15);
  const [index, middle, ring, pinky] = up;
  if (index && middle && ring && pinky) return 'open';
  if (index && !middle && !ring && !pinky) return 'point';
  if (index && middle && !ring && !pinky) return 'victory';
  if (!up.some(Boolean)) return p[4].y < p[5].y - 0.08 ? 'thumbsup' : 'fist';
  return 'other';
}

// An open hand whose x direction flips a few times is a wave.
export function createWaveDetector() {
  let samples = [];
  return (x, gesture, now) => {
    if (gesture !== 'open') { samples = []; return false; }
    samples.push({ x, now });
    samples = samples.filter((s) => now - s.now < 1500);
    let flips = 0, dir = 0, last = samples[0].x;
    for (const s of samples) {
      const d = s.x - last;
      if (Math.abs(d) < 25) continue;
      if (dir && Math.sign(d) !== dir) flips++;
      dir = Math.sign(d);
      last = s.x;
    }
    if (flips >= 2) { samples = []; return true; }
    return false;
  };
}
