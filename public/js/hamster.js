// Procedural hamster: no model files to download, identical in every session.
import * as THREE from '../vendor/three.module.js';

const ORANGE = new THREE.Color('#e8913f');
const CREAM = new THREE.Color('#fff0d6');
const PINK = new THREE.Color('#f39aa6');

// Deterministic random so his fur never changes between sessions.
let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

const mix = (t) => ORANGE.clone().lerp(CREAM, THREE.MathUtils.clamp(t, 0, 1));
const smooth = THREE.MathUtils.smoothstep;

const bodyColor = (n) => mix(smooth(n.z - Math.max(0, n.y) * 0.4, 0.3, 0.65));
const headColor = (n) => {
  const muzzle = smooth(n.z, 0.3, 0.65) * smooth(-n.y, -0.12, 0.15);
  const blaze = smooth(0.2 - Math.abs(n.x), 0, 0.12) * smooth(n.z, 0.35, 0.7);
  return mix(Math.max(muzzle, blaze));
};

export function createHamster() {
  const furMeshes = [];
  const furMat = new THREE.MeshLambertMaterial();
  const strand = new THREE.ConeGeometry(0.008, 0.062, 3, 1, true);
  strand.translate(0, 0.028, 0);

  // One fuzzy ellipsoid: coloured core + instanced fur strands (1 draw call).
  function fuzzy(r, scale, colorFn, strands, skip) {
    const g = new THREE.Group();
    const geo = new THREE.SphereGeometry(r, 40, 30);
    const pos = geo.attributes.position;
    const colors = [];
    const n = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      n.fromBufferAttribute(pos, i).normalize();
      const c = colorFn(n);
      colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.scale(...scale);
    const core = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    core.castShadow = true;
    g.add(core);
    if (strands) {
      const fur = new THREE.InstancedMesh(strand, furMat, strands);
      const d = new THREE.Object3D();
      const up = new THREE.Vector3(0, 1, 0);
      let k = 0;
      while (k < strands) {
        const y = rand() * 2 - 1, a = rand() * Math.PI * 2, s = Math.sqrt(1 - y * y);
        n.set(s * Math.cos(a), y, s * Math.sin(a));
        if (skip && skip(n)) continue;
        d.position.set(n.x * r * scale[0], n.y * r * scale[1], n.z * r * scale[2]).multiplyScalar(0.985);
        const dir = new THREE.Vector3(n.x / scale[0], n.y / scale[1], n.z / scale[2]).normalize();
        dir.y -= 1.4; // fur lies downwards
        dir.normalize();
        d.quaternion.setFromUnitVectors(up, dir);
        d.scale.setScalar(0.6 + rand() * 0.6);
        d.updateMatrix();
        fur.setMatrixAt(k, d.matrix);
        fur.setColorAt(k, colorFn(n).multiplyScalar(0.95 + rand() * 0.15));
        k++;
      }
      fur.userData.full = strands;
      furMeshes.push(fur);
      g.add(fur);
    }
    return g;
  }

  const ball = (r, color, sx = 1, sy = 1, sz = 1, Mat = THREE.MeshLambertMaterial, extra = {}) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 16), new Mat({ color, ...extra }));
    m.scale.set(sx, sy, sz);
    m.castShadow = true;
    return m;
  };
  const at = (obj, x, y, z, parent) => { obj.position.set(x, y, z); parent.add(obj); return obj; };

  const root = new THREE.Group();   // position and heading in the world
  const rig = new THREE.Group();    // hops, squash, lying down
  root.add(rig);

  at(fuzzy(0.5, [1.02, 0.94, 0.9], bodyColor, 5200), 0, 0.52, 0, rig);

  const head = new THREE.Group();
  at(head, 0, 1.02, 0.08, rig);
  const eyeZone = (n) => n.z > 0.6 && Math.abs(Math.abs(n.x) - 0.4) < 0.25 && Math.abs(n.y - 0.13) < 0.25;
  at(fuzzy(0.45, [1.08, 0.94, 0.95], headColor, 4600, eyeZone), 0, 0, 0, head);
  for (const s of [-1, 1]) at(fuzzy(0.17, [1.1, 0.85, 0.85], () => CREAM.clone(), 450), s * 0.2, -0.14, 0.27, head);

  const ears = [-1, 1].map((s) => {
    const ear = new THREE.Group();
    at(ear, s * 0.3, 0.35, -0.02, head);
    at(fuzzy(0.15, [1, 1.05, 0.5], () => ORANGE.clone(), 220, (n) => n.z > 0.4), 0, 0.03, 0, ear);
    at(ball(0.095, PINK, 1, 1.05, 0.35), 0, 0.02, 0.065, ear);
    ear.rotation.z = -s * 0.35;
    return ear;
  });

  const eyes = [], happyEyes = [], closedEyes = [], brows = [];
  const dark = new THREE.MeshBasicMaterial({ color: '#2a1710' });
  for (const s of [-1, 1]) {
    const eye = new THREE.Group();
    at(eye, s * 0.185, 0.055, 0.385, head);
    at(ball(0.1, '#0c0605', 1, 1.12, 0.7, THREE.MeshPhongMaterial, { shininess: 120, specular: '#999999' }), 0, 0, 0, eye);
    at(new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), new THREE.MeshBasicMaterial({ color: '#fff' })), -0.03, 0.045, 0.068, eye);
    at(new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), new THREE.MeshBasicMaterial({ color: '#fff' })), 0.035, -0.03, 0.07, eye);
    eyes.push(eye);
    const arc = new THREE.TorusGeometry(0.075, 0.017, 6, 16, Math.PI);
    happyEyes.push(at(new THREE.Mesh(arc, dark), s * 0.185, 0.035, 0.46, head));
    const closed = at(new THREE.Mesh(arc, dark), s * 0.185, 0.07, 0.46, head);
    closed.rotation.z = Math.PI;
    closedEyes.push(closed);
    const brow = at(ball(0.018, '#7a3f18', 4.5, 1, 1), s * 0.19, 0.2, 0.425, head);
    brow.userData.side = s;
    brows.push(brow);
  }

  at(ball(0.047, PINK, 1.25, 0.85, 0.8), 0, -0.065, 0.45, head);
  const mouth = at(ball(0.055, '#5b1f22', 1, 0.2, 0.4), 0, -0.19, 0.415, head);
  const tongue = at(ball(0.033, '#ff8c9a', 1, 0.5, 0.4), 0, -0.215, 0.425, head);
  for (const s of [-1, 1]) {
    at(ball(0.075, '#ff9d8a', 1, 0.6, 0.25, THREE.MeshBasicMaterial, { transparent: true, opacity: 0.4 }), s * 0.34, -0.09, 0.355, head);
    for (let i = -1; i <= 1; i++) {
      const w = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(s * 0.24, -0.12 + i * 0.02, 0.42), new THREE.Vector3(s * 0.62, -0.1 + i * 0.075, 0.33)]),
        new THREE.LineBasicMaterial({ color: '#fff8ea', transparent: true, opacity: 0.8 }),
      );
      head.add(w);
    }
  }

  // Arms pivot at the shoulder; hanging straight down is rotation 0.
  const arms = [-1, 1].map((s) => {
    const arm = new THREE.Group();
    at(arm, s * 0.37, 0.68, 0.26, rig);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.17, 4, 10), new THREE.MeshLambertMaterial({ color: ORANGE }));
    at(upper, 0, -0.11, 0, arm);
    const paw = at(ball(0.082, '#f7b2a8', 1, 0.9, 0.85), 0, -0.25, 0.02, arm);
    for (let i = -1; i <= 1; i++) at(ball(0.028, '#f7b2a8', 1, 1.4, 1), i * 0.048, -0.31, 0.045, arm);
    arm.userData.paw = paw;
    return arm;
  });

  const feet = [-1, 1].map((s) => {
    const foot = new THREE.Group();
    at(foot, s * 0.23, 0.08, 0.3, rig);
    at(ball(0.12, '#f7b2a8', 1, 0.65, 1.45), 0, 0, 0.03, foot);
    for (let i = -1; i <= 1; i++) at(ball(0.038, '#f7b2a8'), i * 0.06, -0.01, 0.2, foot);
    return foot;
  });

  at(fuzzy(0.11, [1, 1, 1], () => CREAM.clone(), 160), 0, 0.3, -0.45, rig);

  return { root, rig, head, ears, eyes, happyEyes, closedEyes, brows, mouth, tongue, arms, feet, furMeshes };
}

export class HamsterController {
  constructor(parts) {
    Object.assign(this, parts);
    this.t = 0;
    this.action = 'idle';
    this.actionTime = 0;
    this.actionLength = Infinity;
    this.mood = 'happy';
    this.mouthOpen = 0;
    this.target = null;       // walking destination
    this.hop = null;          // jump between heights
    this.lookPoint = null;    // world point the eyes follow
    this.cameraPos = new THREE.Vector3();
    this.blinkAt = 2;
    this.onArrive = null;
  }

  play(action, seconds = Infinity) {
    this.action = action;
    this.actionTime = 0;
    this.actionLength = seconds;
    if (action !== 'walk' && action !== 'run') this.target = null;
  }

  moveTo(point, run = false, onArrive = null) {
    this.play(run ? 'run' : 'walk');
    this.target = point.clone();
    this.onArrive = onArrive;
  }

  hopTo(point) {
    this.hop = { from: this.root.position.clone(), to: point.clone(), t: 0 };
    this.play('idle');
  }

  update(dt) {
    this.t += dt;
    this.actionTime += dt;
    const t = this.t, a = this.action, at = this.actionTime;
    if (at > this.actionLength) this.play('idle');

    // pose targets
    let armX = [0, 0].map(() => -0.45), armZ = [0.1, -0.1], footZ = [0.3, 0.3], footY = [0.08, 0.08];
    let rigY = 0, rigTilt = 0, rigRoll = 0, squash = 1 + Math.sin(t * 2.4) * 0.012, spin = 0, headTilt = 0, headPitch = 0;

    if ((a === 'walk' || a === 'run') && this.target) {
      const speed = a === 'run' ? 2.2 : 0.9, rate = a === 'run' ? 17 : 10;
      const d = this.target.clone().sub(this.root.position);
      d.y = 0;
      const dist = d.length();
      if (dist < 0.05) {
        const done = this.onArrive;
        this.onArrive = null;
        this.play('idle');
        done?.();
      } else {
        this.turn(Math.atan2(d.x, d.z), dt, 9);
        this.root.position.addScaledVector(d.normalize(), Math.min(dist, speed * dt));
        const s = Math.sin(t * rate);
        footZ = [0.3 + s * 0.17, 0.3 - s * 0.17];
        footY = [0.08 + Math.max(0, s) * 0.09, 0.08 + Math.max(0, -s) * 0.09];
        armX = [-0.45 - s * 0.6, -0.45 + s * 0.6];
        rigRoll = s * 0.07;
        rigY = Math.abs(Math.cos(t * rate)) * 0.045;
      }
    } else {
      // face the viewer
      const c = this.cameraPos;
      this.turn(Math.atan2(c.x - this.root.position.x, c.z - this.root.position.z), dt, 3);
    }

    if (a === 'jump') { const p = Math.abs(Math.sin(at * 6)); rigY = p * 0.55; squash = 0.9 + p * 0.15; armZ = [-2.2, 2.2]; }
    if (a === 'dance') { const s = Math.sin(at * 7); rigY = Math.abs(s) * 0.14; rigRoll = s * 0.2; armZ = [-1.3 - s, 1.3 - s]; headTilt = -s * 0.2; spin = Math.sin(at * 1.7) * 0.7; }
    if (a === 'wave') { armZ[1] = 2.35 + Math.sin(at * 13) * 0.4; armX[1] = -0.2; headTilt = 0.12; }
    if (a === 'highfive') { armX[1] = -2.0; armZ[1] = 0.55; }
    if (a === 'handshake') { armX[1] = -1.45 + Math.sin(at * 7) * 0.12; }
    if (a === 'reach') { armX = [-1.7, -1.7]; rigTilt = 0.1; }
    if (a === 'point') { const i = this.pointSide ?? 1; armX[i] = -1.1; armZ[i] = i ? 1.3 : -1.3; }
    if (a === 'sit') { rigY = -0.07; footZ = [0.48, 0.48]; squash *= 0.96; }
    if (a === 'sleep') { rigY = -0.09; squash = 0.9 + Math.sin(t * 1.5) * 0.025; headTilt = 0.3; headPitch = 0.28; footZ = [0.45, 0.45]; armX = [-0.9, -0.9]; }
    if (a === 'stretch') { const p = Math.sin(Math.min(1, at / 2.4) * Math.PI); armZ = [-2.7 * p, 2.7 * p]; squash = 1 + p * 0.14; headPitch = -0.35 * p; }
    if (a === 'giggle') { rigRoll = Math.sin(at * 24) * 0.08; armX = [-1.2, -1.2]; armZ = [0.5, -0.5]; }

    if (this.hop) {
      this.hop.t += dt / 0.65;
      const p = Math.min(1, this.hop.t);
      this.root.position.lerpVectors(this.hop.from, this.hop.to, p);
      this.root.position.y += Math.sin(p * Math.PI) * 0.8;
      if (p === 1) this.hop = null;
    }

    const k = 1 - Math.exp(-dt * 14);
    const to = (v, target) => v + (target - v) * k;
    this.arms.forEach((arm, i) => { arm.rotation.x = to(arm.rotation.x, armX[i]); arm.rotation.z = to(arm.rotation.z, armZ[i]); });
    this.feet.forEach((f, i) => { f.position.z = to(f.position.z, footZ[i]); f.position.y = to(f.position.y, footY[i]); });
    this.rig.position.y = to(this.rig.position.y, rigY);
    this.rig.rotation.set(to(this.rig.rotation.x, rigTilt), to(this.rig.rotation.y, spin), to(this.rig.rotation.z, rigRoll));
    this.rig.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));

    // head follows the hand, otherwise looks at the viewer
    let yaw = 0, pitch = headPitch;
    if (a !== 'sleep') {
      const p = this.root.worldToLocal((this.lookPoint || this.cameraPos).clone());
      yaw = THREE.MathUtils.clamp(Math.atan2(p.x, Math.max(0.2, p.z)), -0.65, 0.65);
      pitch += THREE.MathUtils.clamp(-Math.atan2(p.y - 1, Math.hypot(p.x, p.z)), -0.4, 0.35);
    }
    const m = this.mood;
    if (m === 'curious') headTilt += 0.2;
    if (m === 'sad') pitch += 0.2;
    this.head.rotation.set(to(this.head.rotation.x, pitch), to(this.head.rotation.y, yaw), to(this.head.rotation.z, headTilt));
    this.ears.forEach((ear, i) => {
      const s = i ? 1 : -1;
      const droop = m === 'sad' || a === 'sleep' ? 0.85 : 0.35;
      ear.rotation.z = to(ear.rotation.z, -s * droop + (Math.sin(t * 0.9 + i) > 0.985 ? 0.2 * s : 0));
    });

    // face
    if (t > this.blinkAt + 0.14) this.blinkAt = t + 1.5 + Math.random() * 3.5;
    const blink = t > this.blinkAt ? 0.1 : 1;
    const asleep = a === 'sleep';
    const happy = !asleep && (a === 'giggle' || a === 'dance' || m === 'laughing');
    const size = m === 'surprised' ? 1.22 : 1;
    this.eyes.forEach((e) => { e.visible = !asleep && !happy; e.scale.set(size, size * blink * (m === 'sleepy' ? 0.55 : 1), size); });
    this.happyEyes.forEach((e) => (e.visible = happy));
    this.closedEyes.forEach((e) => (e.visible = asleep));
    this.brows.forEach((b) => {
      b.visible = m === 'angry' || m === 'sad';
      b.rotation.z = b.userData.side * (m === 'angry' ? 0.45 : -0.4);
    });
    const open = Math.max(this.mouthOpen, m === 'surprised' ? 0.55 : 0, happy ? 0.45 : 0);
    this.mouth.scale.y = to(this.mouth.scale.y, 0.18 + open * 0.95);
    this.tongue.visible = open > 0.3;
  }

  turn(angle, dt, rate) {
    let d = angle - this.root.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.root.rotation.y += d * Math.min(1, dt * rate);
  }
}
