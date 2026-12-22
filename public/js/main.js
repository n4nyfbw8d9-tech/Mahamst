import * as THREE from '../vendor/three.module.js';
import { createHamster, HamsterController } from './hamster.js';
import { Memory } from './memory.js';
import { Ears, Mouth } from './voice.js';
import { createParser, streamChat } from './brain.js';
import { Vision, classify, createWaveDetector } from './vision.js';

const $ = (id) => document.getElementById(id);
const video = $('video');
const canvas = $('scene');
const memory = new Memory();
const ears = new Ears();
const mouth = new Mouth();
const vision = new Vision();

const prefs = { lang: 'en-US', size: 1, captions: true, headphones: false, initiative: true, passcode: '', name: 'Zouz' };
try { Object.assign(prefs, JSON.parse(localStorage.getItem('prefs') || '{}')); } catch { /* defaults */ }
const savePrefs = () => { try { localStorage.setItem('prefs', JSON.stringify(prefs)); } catch { /* private mode */ } };

/* ---------- 3D scene ---------- */
const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
let pixelRatio = Math.min(devicePixelRatio, 2);
renderer.setPixelRatio(pixelRatio);
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
camera.position.set(0, 2.5, 5.2);
camera.lookAt(0, 0.9, 0);
const baseQuat = camera.quaternion.clone();

const sky = new THREE.HemisphereLight(0xffffff, 0x8a6a50, 1.9);
const sun = new THREE.DirectionalLight(0xffffff, 1.5);
sun.position.set(2, 5, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(512, 512);
scene.add(sky, sun, sun.target);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: 0.22 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

// soft contact shadow that stays under him
const blob = document.createElement('canvas');
blob.width = blob.height = 64;
const g = blob.getContext('2d');
const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
grad.addColorStop(0, 'rgba(0,0,0,.45)');
grad.addColorStop(1, 'rgba(0,0,0,0)');
g.fillStyle = grad;
g.fillRect(0, 0, 64, 64);
const contact = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(blob), transparent: true, depthWrite: false }));
contact.rotation.x = -Math.PI / 2;
scene.add(contact);

const pet = new HamsterController(createHamster());
scene.add(pet.root);
pet.root.scale.setScalar(prefs.size);

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = innerWidth < innerHeight ? 55 : 40;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

const raycaster = new THREE.Raycaster();
const ndc = (x, y) => new THREE.Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2);
function floorPoint(x, y) {
  raycaster.setFromCamera(ndc(x, y), camera);
  const p = raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
  if (!p) return null;
  const flat = new THREE.Vector2(p.x - camera.position.x, p.z - camera.position.z);
  flat.setLength(THREE.MathUtils.clamp(flat.length(), 2.2, 11));
  return new THREE.Vector3(camera.position.x + flat.x, 0, camera.position.z + flat.y);
}
function pointAtDepth(x, y, distance) {
  raycaster.setFromCamera(ndc(x, y), camera);
  return raycaster.ray.at(distance, new THREE.Vector3());
}
function screenOf(v) {
  const p = v.clone().project(camera);
  return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight, front: p.z < 1 };
}
// centre and radius of the hamster on screen
function petOnScreen() {
  const s = pet.root.scale.x;
  const mid = screenOf(pet.root.position.clone().add(new THREE.Vector3(0, 0.8 * s, 0)));
  const top = screenOf(pet.root.position.clone().add(new THREE.Vector3(0, 1.55 * s, 0)));
  return { ...mid, r: Math.max(50, Math.hypot(mid.x - top.x, mid.y - top.y)) };
}
const visible = () => { const p = petOnScreen(); return p.front && p.x > 0 && p.x < innerWidth && p.y > 0 && p.y < innerHeight; };

/* ---------- camera ---------- */
let stream = null, facing = 'environment';
async function startCamera() {
  stream?.getTracks().forEach((t) => t.stop());
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    video.srcObject = stream;
    await video.play();
    video.classList.toggle('mirror', facing === 'user');
  } catch (e) {
    stream = null;
    toast(!window.isSecureContext ? 'The camera needs an https:// address.' : e.name === 'NotAllowedError' ? 'Camera blocked. Allow it in your browser settings.' : 'No camera available.');
  }
}

// video pixel -> screen pixel (video uses object-fit: cover)
function videoToScreen(x, y) {
  const s = Math.max(innerWidth / video.videoWidth, innerHeight / video.videoHeight);
  const sx = x * s + (innerWidth - video.videoWidth * s) / 2;
  return { x: facing === 'user' ? innerWidth - sx : sx, y: y * s + (innerHeight - video.videoHeight * s) / 2 };
}

/* ---------- phone movement ---------- */
let q0 = null, lastQuat = new THREE.Quaternion(), lastShakeReaction = 0;
function onOrientation(e) {
  if (e.alpha == null) return;
  const d = THREE.MathUtils.degToRad;
  const q = new THREE.Quaternion()
    .setFromEuler(new THREE.Euler(d(e.beta), d(e.alpha), -d(e.gamma), 'YXZ'))
    .multiply(new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2))
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -d(screen.orientation?.angle || 0)));
  q0 ||= q.clone().invert();
  camera.quaternion.copy(baseQuat).multiply(q0.clone().multiply(q));
  if (lastQuat.angleTo(q) > 0.14 && performance.now() - lastShakeReaction > 25000) {
    lastShakeReaction = performance.now();
    pet.mood = 'surprised';
    event('The user suddenly swung the camera around.', 0.5);
  }
  lastQuat.copy(q);
}
async function startMotion() {
  try {
    if (typeof DeviceOrientationEvent?.requestPermission === 'function' && (await DeviceOrientationEvent.requestPermission()) !== 'granted') return;
    addEventListener('deviceorientation', onOrientation);
  } catch { /* no motion sensors: he stays fixed to the screen */ }
}

/* ---------- conversation ---------- */
let server = { brain: false, tts: false, locked: false };
let controller = null, lastActivity = performance.now(), seen = [], handState = null;

const DO = {
  jump: () => pet.play('jump', 2), dance: () => pet.play('dance', 6), wave: () => pet.play('wave', 2.5),
  sit: () => pet.play('sit'), sleep: () => pet.play('sleep'), stretch: () => pet.play('stretch', 2.4),
  come: () => come(), away: () => stepAside(), run: () => runAround(), highfive: () => offerHighFive(),
  handshake: () => offerHandshake(), rps: () => playRPS(), point: (arg) => pointAt(arg), climb: (arg) => climb(arg),
};

async function reply(userText, isEvent = false) {
  if (!server.brain) {
    if (!isEvent) toast('His brain is not connected. Add ANTHROPIC_API_KEY on the server.');
    return;
  }
  controller?.abort();
  mouth.stop();
  const mine = (controller = new AbortController());
  const content = isEvent ? `[event] ${userText}` : userText;
  memory.addTurn('user', content);
  const messages = memory.data.history.slice(-20);
  let caption = '';
  const parser = createParser({
    onSentence: (s) => { caption += `${s} `; showCaption(caption); mouth.say(s); },
    onTag: (key, value) => {
      if (key === 'mood') pet.mood = value;
      if (key === 'remember') memory.remember(value);
      if (key === 'name') { memory.data.name = value.slice(0, 40); memory.save(); }
      if (key === 'do') { const [verb, ...arg] = value.split(' '); DO[verb]?.(arg.join(' ')); }
    },
  });
  try {
    const context = {
      petName: prefs.name, userName: memory.data.name, facts: memory.data.facts.map((f) => f.text),
      language: prefs.lang, mood: pet.mood, activity: pet.action, sees: seen.map((o) => o.label),
      hand: handState?.gesture || null, sessions: memory.data.sessions, time: new Date().toString().slice(0, 24),
    };
    memory.addTurn('assistant', await streamChat({ messages, context }, prefs.passcode, mine.signal, parser));
  } catch (e) {
    if (e.name === 'AbortError') memory.addTurn('assistant', parser.text);
    else toast(e.message);
  } finally {
    if (controller === mine) controller = null;
  }
}

// Something happened that he may want to comment on.
function event(description, chance = 1) {
  if (!prefs.initiative || document.hidden || mouth.speaking || controller || game || !server.brain) return;
  if (performance.now() - lastActivity < 6000 || Math.random() > chance) return;
  lastActivity = performance.now();
  reply(description, true);
}

// Instant body commands, before the AI has answered. English, French, Darija.
const COMMANDS = [
  [/\b(come (here|closer)|viens|approche)\b|أجي|اجي|قرب/i, come],
  [/\b(get out|move|go away|step aside|pousse.toi|bouge|va.t.en)\b|بعد|سير/i, stepAside],
  [/\b(sit( down)?|assis|assieds)\b|جلس|كلس|گلس/i, DO.sit],
  [/\b(sleep|dodo|dors)\b|نعس/i, DO.sleep],
  [/\b(dance|danse)\b|شطح/i, DO.dance],
  [/\b(jump|saute)\b|نقز/i, DO.jump],
  [/\b(wake up|stand( up)?|debout|réveille)\b|نوض|فيق/i, () => pet.play('idle')],
  [/\b(high five|tape.là)\b/i, offerHighFive],
  [/\b(rock paper scissors|pierre (feuille|papier) ciseaux)\b/i, playRPS],
];

function heard(text) {
  lastActivity = performance.now();
  showCaption(`“${text}”`, true);
  // only short phrases are commands, so ordinary sentences don't move him
  const command = text.split(/\s+/).length <= 6 ? COMMANDS.find(([re]) => re.test(text)) : null;
  command?.[1]();
  if (pet.action === 'sleep' && !command) pet.play('idle');
  if (command?.[1] !== playRPS) reply(text);
}

ears.onFinal = heard;
ears.onPartial = (t) => {
  showCaption(`“${t}”`, true);
  // headphones mode: speaking over him interrupts him
  if (prefs.headphones && mouth.speaking && t.trim().length > 3) { controller?.abort(); mouth.stop(); }
};
ears.onState = (s) => {
  $('mic').dataset.state = ears.enabled ? (ears.paused ? 'paused' : s) : 'off';
  $('micLabel').textContent = !ears.enabled ? 'Mic off' : ears.paused ? 'Talking…' : 'Listening';
  if (s === 'blocked') toast('Speech recognition is blocked. Allow the mic, and on iPhone turn on Dictation.');
  if (s === 'nolang') toast('This browser cannot recognise that language.');
};
mouth.onStart = () => { if (!prefs.headphones) ears.pause(); };
mouth.onEnd = () => { lastActivity = performance.now(); setTimeout(() => !mouth.speaking && ears.resume(), 350); };

/* ---------- movement ---------- */
function come() { const p = floorPoint(innerWidth / 2, innerHeight * 0.85); if (p) pet.moveTo(p, false); }
function stepAside() {
  const side = petOnScreen().x > innerWidth / 2 ? 0.1 : 0.9;
  const p = floorPoint(innerWidth * side, innerHeight * 0.68);
  if (p) pet.moveTo(p, true);
}
function runAround(laps = 3) {
  const p = floorPoint(innerWidth * (laps % 2 ? 0.15 : 0.85), innerHeight * 0.7);
  if (p && laps >= 0) pet.moveTo(p, true, () => (laps ? runAround(laps - 1) : come()));
}
function offerHighFive() { pet.play('highfive', 7); }
function offerHandshake() { pet.play('handshake', 7); }
const findObject = (label) => seen.find((o) => o.label.includes(label.toLowerCase().trim())) || null;
function pointAt(label = '') {
  const o = findObject(label);
  if (!o) return;
  pet.pointSide = o.x > petOnScreen().x ? 1 : 0;
  pet.lookPoint = pointAtDepth(o.x, o.y, 4);
  pet.lookUntil = performance.now() + 3000;
  pet.play('point', 3);
}
let perch = null;
function climb(label = '') {
  const o = findObject(label);
  if (!o) return;
  const distance = camera.position.distanceTo(pet.root.position);
  pet.hopTo(pointAtDepth(o.x, o.top, distance));
  perch = { label: o.label, until: performance.now() + 15000 };
}

/* ---------- rock paper scissors ---------- */
let game = false;
const RPS_TEXT = {
  en: { unseen: "I couldn't see your hand!", draw: 'Same thing. Copycat!', iWin: 'I win! Ha!', youWin: 'You got me.' },
  fr: { unseen: "Je n'ai pas vu ta main !", draw: 'Égalité. Tu me copies !', iWin: "J'ai gagné ! Ha !", youWin: 'Tu m’as eu.' },
  ar: { unseen: 'ما شفتش يديك!', draw: 'تعادلنا. راك كتقلدني!', iWin: 'أنا ربحت!', youWin: 'غلبتيني هاد المرة.' },
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function playRPS() {
  if (game) return;
  if (!vision.hand || !stream) return toast('Rock-paper-scissors needs the camera and hand tracking.');
  game = true;
  controller?.abort();
  mouth.stop();
  const names = ['rock', 'paper', 'scissors'];
  const his = names[Math.floor(Math.random() * 3)]; // chosen before looking at your hand
  for (const n of ['3', '2', '1', 'Show!']) { $('big').textContent = n; pet.play('jump', 0.4); await wait(800); }
  await wait(500);
  const yours = { fist: 'rock', open: 'paper', victory: 'scissors' }[handState?.gesture];
  const t = RPS_TEXT[prefs.lang.slice(0, 2)] || RPS_TEXT.en;
  let line;
  if (!yours) { line = t.unseen; pet.mood = 'curious'; }
  else {
    const win = (names.indexOf(his) - names.indexOf(yours) + 3) % 3;
    line = [t.draw, t.iWin, t.youWin][win];
    pet.mood = win === 2 ? 'sad' : 'laughing';
    if (win === 1) pet.play('dance', 3);
    memory.addTurn('user', `[event] We played rock-paper-scissors. I showed ${yours}, you showed ${his}.`);
  }
  $('big').textContent = yours ? `🐹 ${his} · ✋ ${yours}` : '';
  memory.addTurn('assistant', line);
  showCaption(line);
  mouth.say(line);
  await wait(2500);
  $('big').textContent = '';
  game = false;
}

/* ---------- hands ---------- */
const wave = createWaveDetector();
let following = false, copying = false, lastReaction = 0, lastHandAt = 0;
function react(now, fn, gap = 4000) { if (now - lastReaction > gap) { lastReaction = now; lastActivity = now; fn(); } }

function updateHand(landmarks, now) {
  if (!landmarks) {
    if (now - lastHandAt > 600) { handState = null; $('dot').hidden = true; }
    return;
  }
  lastHandAt = now;
  const pts = landmarks.map((p) => videoToScreen(p.x * video.videoWidth, p.y * video.videoHeight));
  const gesture = classify(landmarks);
  const palm = { x: (pts[0].x + pts[9].x) / 2, y: (pts[0].y + pts[9].y) / 2 };
  handState = { gesture, palm, tip: pts[8] };
  $('dot').hidden = false;
  $('dot').style.transform = `translate(${pts[8].x}px, ${pts[8].y}px)`;
  if (game) return;

  const me = petOnScreen();
  const near = Math.min(Math.hypot(pts[8].x - me.x, pts[8].y - me.y), Math.hypot(palm.x - me.x, palm.y - me.y));
  pet.lookPoint = pointAtDepth(palm.x, palm.y, camera.position.distanceTo(pet.root.position) * 0.7);
  pet.lookUntil = now + 500;
  if (pet.action === 'sleep') { if (near < me.r) pet.play('stretch', 2.4); return; }

  if (pet.action === 'highfive' && gesture === 'open' && near < me.r * 1.5) {
    react(now, () => { pet.play('giggle', 1.5); navigator.vibrate?.(60); $('big').textContent = '✋✨'; setTimeout(() => ($('big').textContent = ''), 1200); event('You and the user just did a virtual high-five.'); }, 1500);
  } else if (pet.action === 'handshake' && near < me.r * 1.5) {
    react(now, () => { pet.play('handshake', 2.5); event('The user is shaking your paw through the camera.'); });
  } else if (wave(palm.x, gesture, now)) {
    react(now, () => { pet.play('wave', 2.5); pet.mood = 'happy'; event('The user waved at you.'); });
  } else if (near < me.r * 0.65 && pet.action === 'idle') {
    react(now, () => { pet.play('giggle', 1.8); event('The user virtually poked you with a finger (seen through the camera, not real touch).', 0.6); });
  } else if (near < me.r * 1.6 && gesture === 'open' && pet.action === 'idle') {
    pet.play('reach', 1.2);
  }

  if (copying && pet.action === 'idle') {
    const move = { fist: 'sit', open: 'wave', victory: 'dance', point: 'reach', thumbsup: 'jump' }[gesture];
    if (move) react(now, () => pet.play(move, 2), 2200);
  }
  if (following && !pet.hop && Math.abs(palm.x - me.x) > me.r * 0.8) {
    const p = floorPoint(palm.x, innerHeight * 0.75);
    if (p) pet.moveTo(p, true);
  }
}

/* ---------- objects ---------- */
const announced = new Set();
function updateObjects(detections) {
  seen = detections
    .filter((d) => d.categories[0].categoryName !== 'teddy bear') // that's usually him
    .map((d) => {
      const b = d.boundingBox;
      const c = videoToScreen(b.originX + b.width / 2, b.originY + b.height / 2);
      return { label: d.categories[0].categoryName, x: c.x, y: c.y, top: videoToScreen(b.originX, b.originY + b.height * 0.1).y };
    });
  const fresh = seen.find((o) => o.label !== 'person' && !announced.has(o.label));
  if (fresh && performance.now() - lastActivity > 15000 && server.brain && !mouth.speaking) {
    announced.add(fresh.label);
    pointAt(fresh.label);
    event(`You just noticed a ${fresh.label} in the camera view.`);
  }
}

/* ---------- main loop ---------- */
let previous = performance.now(), lastHandScan = 0, lastObjectScan = 0, frames = 0, fpsSince = previous, lastVideoTime = -1, nextIdea = 30000;

function frame(now) {
  const dt = Math.min(0.05, (now - previous) / 1000);
  previous = now;

  if (vision.hand && stream && video.readyState >= 2 && now - lastHandScan > 80 && video.currentTime !== lastVideoTime) {
    lastHandScan = now;
    lastVideoTime = video.currentTime;
    updateHand(vision.hand.detectForVideo(video, now).landmarks[0], now);
  }
  if (vision.objects && stream && video.readyState >= 2 && now - lastObjectScan > 3000) {
    lastObjectScan = now;
    updateObjects(vision.objects.detectForVideo(video, now).detections);
  }

  if (pet.lookUntil && now > pet.lookUntil) { pet.lookPoint = null; pet.lookUntil = 0; }
  if (perch && !pet.hop && (now > perch.until || !visible())) {
    perch = null;
    const p = floorPoint(innerWidth / 2, innerHeight * 0.75);
    if (p) pet.hopTo(p);
  }

  pet.mouthOpen = mouth.level(now / 1000);
  pet.cameraPos.copy(camera.position);
  pet.update(dt);

  contact.position.set(pet.root.position.x, pet.root.position.y + 0.005, pet.root.position.z);
  contact.scale.setScalar(pet.root.scale.x * (1 - Math.min(0.5, pet.rig.position.y)));
  $('find').hidden = visible();

  // his own initiative
  const quiet = now - lastActivity;
  if (quiet > nextIdea && !document.hidden) {
    if (quiet > 180000) pet.play('sleep');
    else {
      if (Math.random() < 0.5) DO[['stretch', 'wave', 'sit', 'jump'][Math.floor(Math.random() * 4)]]();
      event('It has been quiet for a while. Start something: a remark, a question, a joke or a game.', 0.8);
    }
    nextIdea = quiet + 35000 + Math.random() * 30000;
  }
  if (quiet < 5000) nextIdea = 30000;

  renderer.render(scene, camera);

  // adaptive quality: trade fur and resolution for frame rate
  frames++;
  if (now - fpsSince > 3000) {
    const fps = (frames * 1000) / (now - fpsSince);
    if (fps < 28 && pixelRatio > 1) {
      pixelRatio = Math.max(1, pixelRatio - 0.35);
      renderer.setPixelRatio(pixelRatio);
      resize();
    } else if (fps < 28) pet.furMeshes.forEach((m) => (m.count = Math.max(m.userData.full * 0.4, m.count * 0.8) | 0));
    frames = 0;
    fpsSince = now;
    // match room brightness
    if (stream && video.readyState >= 2) sampleLight();
  }
}
const probe = document.createElement('canvas');
probe.width = probe.height = 8;
const pg = probe.getContext('2d', { willReadFrequently: true });
function sampleLight() {
  pg.drawImage(video, 0, 0, 8, 8);
  const d = pg.getImageData(0, 0, 8, 8).data;
  let r = 0, gr = 0, b = 0;
  for (let i = 0; i < d.length; i += 4) { r += d[i]; gr += d[i + 1]; b += d[i + 2]; }
  const lum = (r + gr + b) / (64 * 3 * 255);
  sky.intensity = 1 + lum * 1.8;
  sun.intensity = 0.6 + lum * 1.8;
  const max = Math.max(r, gr, b, 1);
  sun.color.setRGB(0.6 + 0.4 * (r / max), 0.6 + 0.4 * (gr / max), 0.6 + 0.4 * (b / max));
}

/* ---------- interface ---------- */
let toastTimer, captionTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').hidden = true), 5000);
}
function showCaption(text, mine = false) {
  if (!prefs.captions) return;
  const el = $('caption');
  el.textContent = text.length > 140 ? `…${text.slice(-140)}` : text;
  el.classList.toggle('mine', mine);
  el.hidden = false;
  clearTimeout(captionTimer);
  captionTimer = setTimeout(() => (el.hidden = true), 6000);
}

canvas.addEventListener('pointerdown', (e) => {
  lastActivity = performance.now();
  const me = petOnScreen();
  if (mouth.speaking) { controller?.abort(); mouth.stop(); return; } // tap = interrupt
  if (Math.hypot(e.clientX - me.x, e.clientY - me.y) < me.r) { pet.play('giggle', 1.5); return; }
  const p = floorPoint(e.clientX, e.clientY);
  if (p) { perch = null; pet.moveTo(p); }
});

$('mic').onclick = () => {
  if (!ears.supported) return toast('No speech recognition in this browser. Use the keyboard button, or open in Safari or Chrome.');
  mouth.unlock();
  ears.paused = false;
  ears.set(!ears.enabled);
  ears.onState('idle');
};
$('type').onclick = () => { $('typing').hidden = !$('typing').hidden; if (!$('typing').hidden) $('text').focus(); };
$('typing').onsubmit = (e) => {
  e.preventDefault();
  const text = $('text').value.trim();
  $('text').value = '';
  $('typing').hidden = true;
  if (text) { mouth.unlock(); heard(text); }
};
$('flip').onclick = async () => { facing = facing === 'user' ? 'environment' : 'user'; await startCamera(); };
$('find').onclick = () => { q0 = null; camera.quaternion.copy(baseQuat); perch = null; pet.hop = null; pet.root.position.set(0, 0, 0); pet.play('wave', 2); };
$('actionsButton').onclick = () => ($('actions').hidden = !$('actions').hidden);
$('actions').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  lastActivity = performance.now();
  const a = b.dataset.a;
  if (a === 'follow') { following = !following; b.classList.toggle('on', following); if (following && !vision.hand) toast('Hand tracking is not loaded.'); }
  else if (a === 'copy') { copying = !copying; b.classList.toggle('on', copying); if (copying && !vision.hand) toast('Hand tracking is not loaded.'); }
  else if (a === 'guess') { mouth.unlock(); reply('The user tapped "guessing game". Think of something and let them guess it.', true); }
  else if (a === 'joke') { mouth.unlock(); reply('The user asked for a joke or a very short story.', true); }
  else if (a === 'climb') { const o = seen.find((s) => s.label !== 'person'); o ? climb(o.label) : toast('No object detected yet.'); }
  else { if (a === 'rps') mouth.unlock(); DO[a]?.(); }
  if (a !== 'follow' && a !== 'copy') $('actions').hidden = true;
};

function renderMemory() {
  $('userName').value = memory.data.name;
  $('facts').replaceChildren(...memory.data.facts.map((f) => {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.textContent = f.text;
    const del = document.createElement('button');
    del.textContent = '✕';
    del.setAttribute('aria-label', 'Delete memory');
    del.onclick = () => { memory.forget(f.id); renderMemory(); };
    li.append(span, del);
    return li;
  }));
  $('noFacts').hidden = memory.data.facts.length > 0;
  $('turns').textContent = `${memory.data.history.length} recent messages kept${memory.persistent ? '' : ' (not saved: private browsing)'}`;
}
$('settingsButton').onclick = () => { renderMemory(); $('panel').showModal(); };
$('userName').onchange = (e) => { memory.data.name = e.target.value.trim(); memory.save(); };
$('clearHistory').onclick = () => { memory.clearHistory(); renderMemory(); };
$('wipe').onclick = () => { if (confirm('Delete everything he remembers about you?')) { memory.wipe(); renderMemory(); } };

for (const key of ['lang', 'size', 'name', 'passcode']) {
  $(key).value = prefs[key];
  $(key).onchange = (e) => {
    prefs[key] = key === 'size' ? Number(e.target.value) : e.target.value;
    savePrefs();
    if (key === 'lang') { mouth.lang = prefs.lang; ears.setLang(prefs.lang); }
    if (key === 'size') pet.root.scale.setScalar(prefs.size);
    if (key === 'passcode') mouth.passcode = prefs.passcode;
  };
}
for (const key of ['captions', 'headphones', 'initiative']) {
  $(key).checked = prefs[key];
  $(key).onchange = (e) => { prefs[key] = e.target.checked; savePrefs(); };
}

$('start').onclick = async () => {
  $('start').disabled = true;
  mouth.unlock();                 // both need the tap itself
  const motion = startMotion();
  if (ears.supported) ears.set(true); // iOS wants this inside the tap too
  await startCamera();
  await motion;
  $('welcome').hidden = true;
  $('ui').hidden = false;
  ears.onState('idle');
  pet.play('wave', 3);
  lastActivity = 0;
  memory.data.sessions++;
  const away = memory.data.lastSeen ? Math.round((Date.now() - memory.data.lastSeen) / 3600000) : null;
  memory.data.lastSeen = Date.now();
  memory.save();
  if (server.brain) reply(away === null ? 'You are meeting the user for the very first time. Say hi.' : `The user just came back after about ${away} hours. Greet them.`, true);
  else toast('Pet mode: add an API key on the server so he can talk.');
  if (stream) {
    vision.load().then(() => {
      if (!vision.hand) toast('Hand tracking is unavailable on this device.');
    }).catch(() => toast('Hand tracking could not load. Check your connection.'));
  }
};

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { ears.stop(); mouth.stop(); memory.save(); }
  else { previous = fpsSince = performance.now(); frames = 0; ears.start(); video.play().catch(() => {}); }
});

(async () => {
  await memory.load();
  try { server = await (await fetch('/api/health')).json(); } catch { /* static hosting: pet mode */ }
  ears.lang = mouth.lang = prefs.lang;
  mouth.passcode = prefs.passcode;
  mouth.useServer = server.tts;
  if (server.locked && !prefs.passcode) $('passRow').classList.add('needed');
  renderer.setAnimationLoop(frame);
  $('start').disabled = false;
  window.__pet = pet; // debugging
})();
