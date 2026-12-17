import * as THREE from 'three';
import { drawEmblem } from './teams.js?v=1.0.2';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// 2026 규정 느낌의 오픈휠 차 (코드로 만든 모형). 차 좌표: +z 앞, +y 위, +x = 차의 왼쪽.
// 크기: 길이 약 5.3m, 폭 1.9m, 휠베이스 3.4m.
export const CAR = { FA: 1.72, RA: -1.68, TRK: 0.80, WR: 0.36, EYE: new THREE.Vector3(0, 0.86, -0.16) };

/* ---------- 블렌더 모형 (models/f1car.glb) ---------- */
let MODEL = null;
export let QUALITY = 1;
export async function loadCarModel(url, quality) {
  QUALITY = quality;
  try {
    const g = await new GLTFLoader().loadAsync(url);
    MODEL = g.scene;
    Object.assign(CAR, { FA: 1.62, RA: -1.78, TRK: 0.80, WR: 0.35 });
    CAR.EYE.set(0, 0.775, 0.16);
    return true;
  } catch (e) { console.warn('차 모형을 못 불러옴, 코드 모형 사용', e); return false; }
}
// 내 차 전용 모형 (models/player_car.glb: 받은 레이싱카를 블렌더로 다듬은 것, 빨강·흰색 고정 배색)
let PLAYER = null;
export async function loadPlayerModel(url) {
  try { PLAYER = (await new GLTFLoader().loadAsync(url)).scene; return true; }
  catch (e) { console.warn('내 차 모형을 못 불러옴, 기본 모형 사용', e); return false; }
}
const PLAYER_EYE = new THREE.Vector3(0, 1.06, -0.12); // 이 모형의 운전석 눈 위치 (+z 앞)
function buildPlayerCar(opts) {
  const S = sharedMats(), M = modelShared();
  const car = new THREE.Group();
  const root = PLAYER.clone(true); root.rotation.y = Math.PI; car.add(root);
  const red = paintMat('#d4111b', QUALITY), white = paintMat('#f2f2f2', QUALITY);
  const grey = new THREE.MeshStandardMaterial({ color: '#3b3e44', roughness: 0.5, metalness: 0.5 });
  const byName = { u_red: red, u_white: white, u_black: M.tire, u_grey: grey };
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = false;
    o.material = byName[o.material.name] || red;
  });
  const wheels = [];
  for (const nm of ['wFL', 'wFR', 'wRL', 'wRR']) {
    const node = root.getObjectByName(nm); if (!node) continue;
    const pivot = new THREE.Group(); pivot.position.copy(node.position);
    root.add(pivot); node.position.set(0, 0, 0); pivot.add(node);
    const r = new THREE.Box3().setFromObject(node).getSize(new THREE.Vector3()).y / 2;
    wheels.push({ pivot, spin: node, front: nm[1] === 'F', r, sign: -1 });
  }
  const sh = mesh(new THREE.PlaneGeometry(2.4, 6.0), S.shadow, 0, 0.02, 0.25); sh.rotation.x = -Math.PI / 2; sh.renderOrder = -1; car.add(sh);
  const out = { group: car, wheels, helmet: new THREE.Object3D(), drs: null, drsAxis: -1, base: red, sec: white, acc: white, blob: sh, eye: PLAYER_EYE };
  if (opts.cockpit) Object.assign(out, buildCockpit(car, null, S, true, PLAYER_EYE));
  return out;
}
// 무늬별로 어느 부분을 어떤 색으로 (b=주색, s=보조색, a=강조색, c=카본)
const LIVERY = {
  classic: { nose: 's', podL: 'b', podR: 'b', fwm: 's', fwf: 'b', fwe: 'b', rwm: 's', rwe: 'c', fin: 's', drs: 'c' },
  twotone: { nose: 's', podL: 'b', podR: 'b', fwm: 's', fwf: 's', fwe: 'b', rwm: 's', rwe: 's', fin: 's', drs: 'b' },
  fade: { nose: 's', podL: 'b', podR: 'b', fwm: 's', fwf: 'b', fwe: 's', rwm: 'b', rwe: 's', fin: 's', drs: 'a' },
  split: { nose: 'b', podL: 'b', podR: 's', fwm: 's', fwf: 'b', fwe: 's', rwm: 's', rwe: 'c', fin: 's', drs: 'c' },
  lines: { nose: 'b', podL: 'b', podR: 'b', fwm: 's', fwf: 's', fwe: 'b', rwm: 's', rwe: 'c', fin: 's', drs: 'a' },
  half: { nose: 's', podL: 'b', podR: 's', fwm: 'a', fwf: 'b', fwe: 's', rwm: 'a', rwe: 'b', fin: 'a', drs: 'c' },
};
function paintMat(color, q) {
  return q >= 1 ? new THREE.MeshPhysicalMaterial({ color, roughness: 0.32, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06 })
    : new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.25 });
}
const MSH = {};
function modelShared() {
  if (MSH.carbon) return MSH;
  const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d');
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { g.fillStyle = (x + y) % 2 ? '#1b1d22' : '#121317'; g.fillRect(x * 8, y * 8, 8, 8); }
  const ct = new THREE.CanvasTexture(cv); ct.wrapS = ct.wrapT = THREE.RepeatWrapping;
  MSH.carbon = new THREE.MeshStandardMaterial({ color: '#2a2c31', roughness: 0.38, metalness: 0.35 });
  MSH.tire = new THREE.MeshStandardMaterial({ color: '#191919', roughness: 0.92 });
  MSH.band = new THREE.MeshStandardMaterial({ color: '#f2c200', roughness: 0.6 });
  MSH.rim = new THREE.MeshStandardMaterial({ color: '#3d4148', roughness: 0.3, metalness: 0.85 });
  MSH.dark = new THREE.MeshStandardMaterial({ color: '#08090b', roughness: 0.8 });
  MSH.glass = new THREE.MeshStandardMaterial({ color: '#1b2533', roughness: 0.05, metalness: 0.9 });
  MSH.tail = new THREE.MeshBasicMaterial({ color: '#ff2a1a' });
  return MSH;
}
function buildModelCar(team, num, opts) {
  if (opts.cockpit && PLAYER) return buildPlayerCar(opts);
  const S = sharedMats(), M = modelShared();
  const car = new THREE.Group();
  const root = MODEL.clone(true); root.rotation.y = Math.PI; car.add(root);
  const col = { b: paintMat(team.base, QUALITY), s: paintMat(team.sec, QUALITY), a: paintMat(team.acc, QUALITY), c: M.carbon };
  const L = LIVERY[team.pattern] || LIVERY.classic;
  const helmetM = paintMat(team.acc === '#ffffff' ? team.sec : team.acc, 1);
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = false;
    const n = o.material.name;
    o.material = n === 'paint' ? col.b : L[n] ? col[L[n]] : n === 'acc' ? col.a : n === 'helmet' ? helmetM : M[n] || M.carbon;
  });
  const wheels = [];
  for (const nm of ['wFL', 'wFR', 'wRL', 'wRR']) {
    const node = root.getObjectByName(nm); if (!node) continue;
    const pivot = new THREE.Group(); pivot.position.copy(node.position);
    root.add(pivot); node.position.set(0, 0, 0); pivot.add(node);
    wheels.push({ pivot, spin: node, front: nm[1] === 'F', r: nm[1] === 'F' ? 0.345 : 0.36, sign: -1 });
  }
  const drs = root.getObjectByName('drs');
  const helmet = root.getObjectByName('helmet');
  // 엠블럼 (사이드포드 옆) + 번호 (코 위)
  const emM = new THREE.MeshBasicMaterial({ map: emblemTex(team), transparent: true, alphaTest: 0.5 });
  for (const sx of [1, -1]) {
    const em = mesh(new THREE.PlaneGeometry(0.26, 0.26), emM, sx * 0.748, 0.40, 0.42); em.rotation.y = (sx * Math.PI) / 2; car.add(em);
  }
  const nt = mesh(new THREE.PlaneGeometry(0.2, 0.1), new THREE.MeshBasicMaterial({ map: numberTex(num, '#fff', 'rgba(0,0,0,0)'), transparent: true, alphaTest: 0.4 }), 0, 0.44, 2.0);
  nt.rotation.x = -Math.PI / 2 + 0.12; nt.rotation.z = Math.PI; car.add(nt);
  const sh = mesh(new THREE.PlaneGeometry(2.4, 6.0), S.shadow, 0, 0.02, 0.25); sh.rotation.x = -Math.PI / 2; sh.renderOrder = -1; car.add(sh);
  const out = { group: car, wheels, helmet, drs, drsAxis: -1, base: col.b, sec: col.s, acc: col.a, blob: sh };
  if (opts.cockpit) Object.assign(out, buildCockpit(car, team, S, true));
  return out;
}

// 단면을 이어 만든 매끈한 몸통. sec: [z, 반폭, 아래y, 위y, 둥글기, 가운데x]
function loft(secs, seg = 20, capEnds = true) {
  const pos = [], idx = [];
  const ring = (s) => {
    const [z, w, y0, y1, n = 3, cx = 0] = s;
    const yc = (y0 + y1) / 2, h = (y1 - y0) / 2, out = [];
    for (let k = 0; k < seg; k++) {
      const t = (k / seg) * Math.PI * 2, c = Math.cos(t), sn = Math.sin(t);
      out.push([cx + w * Math.sign(c) * Math.pow(Math.abs(c), 2 / n), yc + h * Math.sign(sn) * Math.pow(Math.abs(sn), 2 / n), z]);
    }
    return out;
  };
  secs.forEach((s) => ring(s).forEach((p) => pos.push(...p)));
  for (let r = 0; r < secs.length - 1; r++) for (let k = 0; k < seg; k++) {
    const a = r * seg + k, b = r * seg + ((k + 1) % seg), c = a + seg, d = b + seg;
    idx.push(a, b, c, b, d, c);
  }
  if (capEnds) {
    for (const [r, flip] of [[0, true], [secs.length - 1, false]]) {
      const ci = pos.length / 3; const s = secs[r];
      pos.push(s[5] || 0, (s[2] + s[3]) / 2, s[0]);
      for (let k = 0; k < seg; k++) { const a = r * seg + k, b = r * seg + ((k + 1) % seg); flip ? idx.push(ci, b, a) : idx.push(ci, a, b); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.computeVertexNormals();
  return g;
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
function mesh(g, m, x = 0, y = 0, z = 0) { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); return o; }

// 한 그룹의 바로 아래 메시들을 재질별로 하나로 합침 (모양은 그대로, 그리는 횟수만 줄어듦)
function mergeStatic(grp) {
  const byMat = new Map(), drop = [];
  for (const o of grp.children) {
    if (!o.isMesh || o.userData.keep) continue;
    o.updateMatrix();
    let g = o.geometry.clone(); g.applyMatrix4(o.matrix);
    if (!g.index) { const n = g.attributes.position.count; g.setIndex([...Array(n).keys()]); }
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!byMat.has(o.material)) byMat.set(o.material, []);
    byMat.get(o.material).push(g); drop.push(o);
  }
  for (const o of drop) grp.remove(o);
  for (const [m, gs] of byMat) { const merged = mergeGeometries(gs); if (merged) grp.add(new THREE.Mesh(merged, m)); }
}

function tube(points, r, m, closed = false) {
  const c = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed);
  return new THREE.Mesh(new THREE.TubeGeometry(c, 40, r, 8, closed), m);
}

function numberTex(num, fg, bg) {
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 64;
  const g = cv.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, 128, 64);
  g.fillStyle = fg; g.font = 'bold 50px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(num), 64, 36);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function emblemTex(team) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  drawEmblem(cv.getContext('2d'), team, 128);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

const shared = {};
function sharedMats() {
  if (shared.carbon) return shared;
  shared.carbon = new THREE.MeshStandardMaterial({ color: '#1a1b1e', roughness: 0.55, metalness: 0.2 });
  shared.tire = new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.9 });
  shared.rim = new THREE.MeshStandardMaterial({ color: '#2a2b2f', roughness: 0.35, metalness: 0.7 });
  shared.dark = new THREE.MeshBasicMaterial({ color: '#050505' });
  shared.visor = new THREE.MeshStandardMaterial({ color: '#10131a', roughness: 0.1, metalness: 0.6 });
  shared.band = new THREE.MeshBasicMaterial({ color: '#f2c200' }); // 미디엄 타이어 노란 띠
  shared.light = new THREE.MeshBasicMaterial({ color: '#ff2020' });
  shared.face = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.5, map: (() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d');
    g.fillStyle = '#141414'; g.fillRect(0, 0, 128, 128);
    g.beginPath(); g.arc(64, 64, 62, 0, 7); g.fillStyle = '#f2c200'; g.fill();
    g.beginPath(); g.arc(64, 64, 52, 0, 7); g.fillStyle = '#2a2b2f'; g.fill();
    g.strokeStyle = '#0a0a0a'; g.lineWidth = 7; for (let k = 0; k < 5; k++) { const a = (k * Math.PI * 2) / 5; g.beginPath(); g.moveTo(64, 64); g.lineTo(64 + Math.cos(a) * 50, 64 + Math.sin(a) * 50); g.stroke(); }
    g.beginPath(); g.arc(64, 64, 9, 0, 7); g.fillStyle = '#c9ced6'; g.fill();
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t; })() });
  shared.mirror = new THREE.MeshStandardMaterial({ color: '#9fb0c4', roughness: 0.05, metalness: 0.9 });
  shared.shadow = new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.45, depthWrite: false,
    map: (() => { const cv = document.createElement('canvas'); cv.width = 64; cv.height = 128; const g = cv.getContext('2d'); const gr = g.createRadialGradient(32, 64, 4, 32, 64, 60); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 128); return new THREE.CanvasTexture(cv); })() });
  return shared;
}

function wheel(r, w, S, front) {
  const g = new THREE.Group();
  const tire = mesh(new THREE.CylinderGeometry(r, r, w, 24, 1), S.tire); tire.rotation.z = Math.PI / 2; g.add(tire);
  // 휠 면: 노란 띠 + 림 + 무늬를 그림 한 장으로 (그리는 횟수 줄이기)
  const faces = [];
  for (const sx of [-1, 1]) {
    const f = new THREE.CircleGeometry(r * 0.64, 20); f.rotateY(sx * Math.PI / 2); f.translate(sx * (w / 2 + 0.003), 0, 0); faces.push(f);
  }
  g.add(new THREE.Mesh(mergeGeometries(faces), S.face));
  return g;
}

/**
 * team: TEAMS 항목, num: 차 번호, opts.cockpit: 운전석 안쪽(핸들·화면) 포함
 */
export function buildCar(team, num, opts = {}) {
  if (MODEL) return buildModelCar(team, num, opts);
  const S = sharedMats();
  const car = new THREE.Group();
  const base = new THREE.MeshStandardMaterial({ color: team.base, roughness: 0.32, metalness: 0.25 });
  const sec = new THREE.MeshStandardMaterial({ color: team.sec, roughness: 0.35, metalness: 0.2 });
  const acc = new THREE.MeshStandardMaterial({ color: team.acc, roughness: 0.35, metalness: 0.2 });
  const P = team.pattern;
  const nose = P === 'twotone' || P === 'fade' ? sec : base;
  const coverM = P === 'twotone' ? sec : base;
  const wingM = P === 'lines' || P === 'classic' ? sec : P === 'half' ? acc : S.carbon;
  const emM = new THREE.MeshBasicMaterial({ map: emblemTex(team), transparent: true, alphaTest: 0.5 });
  const leftM = base, rightM = P === 'half' ? sec : P === 'split' ? sec : base;

  // 가운데 몸통 (코 → 모노코크 → 에어박스 → 엔진 덮개)
  const bodyG = loft([
    [2.62, 0.05, 0.17, 0.23, 2.4], [2.35, 0.11, 0.15, 0.30, 2.6], [1.85, 0.17, 0.14, 0.40, 2.8], [1.25, 0.25, 0.10, 0.52, 3],
    [0.70, 0.32, 0.08, 0.60, 3.4], [0.20, 0.37, 0.08, 0.60, 3.6], [-0.35, 0.39, 0.08, 0.66, 3.6], [-0.70, 0.36, 0.08, 0.98, 3],
    [-1.05, 0.30, 0.10, 0.96, 2.8], [-1.50, 0.22, 0.12, 0.78, 2.6], [-2.00, 0.13, 0.14, 0.56, 2.4], [-2.38, 0.07, 0.18, 0.40, 2.2],
  ], 22);
  const body = new THREE.Mesh(bodyG, base); car.add(body);
  // 코 끝 색 (나머지 무늬)
  const noseG = loft([[2.64, 0.052, 0.168, 0.232, 2.4], [2.36, 0.112, 0.148, 0.302, 2.6], [1.86, 0.172, 0.138, 0.402, 2.8], [1.55, 0.21, 0.12, 0.46, 2.9]], 22);
  car.add(new THREE.Mesh(noseG, nose));
  // 엔진 덮개 지느러미
  const fin = mesh(box(0.02, 0.26, 1.05), coverM, 0, 0.88, -1.45); fin.rotation.x = 0.16; car.add(fin);
  // 옆 덮개(사이드포드) 좌·우
  for (const sx of [1, -1]) {
    const m = sx > 0 ? leftM : rightM;
    const sp = loft([[0.55, 0.12, 0.16, 0.44, 3, sx * 0.48], [0.25, 0.26, 0.12, 0.56, 3.2, sx * 0.55], [-0.35, 0.27, 0.11, 0.54, 3.2, sx * 0.55], [-0.95, 0.2, 0.12, 0.44, 3, sx * 0.47], [-1.55, 0.1, 0.13, 0.30, 2.6, sx * 0.33]], 18);
    car.add(new THREE.Mesh(sp, m));
    // 사이드포드 입구(검정)
    const inlet = mesh(box(0.18, 0.22, 0.02), S.dark, sx * 0.62, 0.42, 0.56); car.add(inlet);
    // 사이드포드 아래 보조색 띠
    const lower = loft([[0.40, 0.2, 0.12, 0.25, 3, sx * 0.55], [-0.6, 0.27, 0.11, 0.26, 3, sx * 0.56], [-1.3, 0.16, 0.12, 0.22, 3, sx * 0.42]], 14);
    car.add(new THREE.Mesh(lower, P === 'classic' || P === 'twotone' ? sec : acc));
    // 가는 줄
    const stripe = mesh(box(0.012, 0.03, 1.4), acc, sx * 0.81, 0.4, -0.3); car.add(stripe);
    // 거울
    const mir = mesh(box(0.11, 0.05, 0.03), base, sx * 0.53, 0.68, 0.62); car.add(mir);
    const glass = mesh(new THREE.PlaneGeometry(0.095, 0.04), S.mirror, sx * 0.53, 0.68, 0.604); glass.rotation.y = Math.PI; car.add(glass);
    const stalk = mesh(box(0.012, 0.09, 0.012), S.carbon, sx * 0.49, 0.62, 0.62); car.add(stalk);
    // 엠블럼 (엔진 덮개 옆)
    const em = mesh(new THREE.PlaneGeometry(0.28, 0.28), emM, sx * 0.375, 0.68, -1.0);
    em.rotation.y = (sx * Math.PI) / 2 + (sx > 0 ? 0 : 0); car.add(em);
  }
  // 바닥판
  car.add(mesh(box(1.4, 0.04, 2.9), S.carbon, 0, 0.07, -0.35));
  // 운전석 구멍 + 헬멧
  const hole = mesh(new THREE.CircleGeometry(1, 24), S.dark, 0, 0.605, 0.05); hole.scale.set(0.3, 0.55, 1); hole.rotation.x = -Math.PI / 2; car.add(hole);
  const helmet = new THREE.Group();
  helmet.add(mesh(new THREE.SphereGeometry(0.135, 18, 14), new THREE.MeshStandardMaterial({ color: team.acc === '#ffffff' ? team.sec : team.acc, roughness: 0.3 })));
  const vis = mesh(box(0.2, 0.06, 0.1), S.visor, 0, 0.01, 0.09); helmet.add(vis);
  helmet.position.set(0, 0.78, -0.08); car.add(helmet);
  // 헤일로 (운전자 보호 고리 + 가운데 기둥)
  const haloM = P === 'half' ? S.carbon : base;
  const halo = tube([[0.30, 0.84, -0.42], [0.30, 0.89, 0.05], [0.18, 0.92, 0.36], [0, 0.93, 0.45], [-0.18, 0.92, 0.36], [-0.30, 0.89, 0.05], [-0.30, 0.84, -0.42]], 0.02, haloM);
  car.add(halo);
  car.add(tube([[0, 0.93, 0.45], [0, 0.82, 0.62], [0, 0.62, 0.78]], 0.018, haloM));
  // 번호 (코 위)
  const nt = mesh(new THREE.PlaneGeometry(0.22, 0.11), new THREE.MeshBasicMaterial({ map: numberTex(num, team.sec === '#ffffff' || team.sec === '#f4f4f4' ? '#111' : '#fff', team.sec), transparent: false }), 0, 0.405, 1.82);
  nt.rotation.x = -Math.PI / 2 + 0.2; car.add(nt);
  // 앞날개
  const fw = new THREE.Group();
  fw.add(mesh(box(1.7, 0.03, 0.34), wingM, 0, 0.09, 2.55));
  fw.add(mesh(box(1.66, 0.025, 0.16), wingM, 0, 0.14, 2.42));
  const flap = mesh(box(1.5, 0.02, 0.12), wingM === S.carbon ? acc : S.carbon, 0, 0.19, 2.33); flap.rotation.x = 0.35; fw.add(flap);
  for (const sx of [1, -1]) fw.add(mesh(box(0.025, 0.24, 0.5), wingM, sx * 0.86, 0.17, 2.5));
  car.add(fw);
  // 뒷날개
  const rw = new THREE.Group();
  rw.add(mesh(box(1.0, 0.03, 0.26), wingM, 0, 0.74, -2.48));
  const drs = new THREE.Group(); drs.position.set(0, 0.86, -2.40);
  const top = mesh(box(1.0, 0.025, 0.2), wingM === S.carbon ? coverM : wingM, 0, 0, -0.08); drs.add(top); rw.add(drs);
  for (const sx of [1, -1]) rw.add(mesh(box(0.025, 0.62, 0.5), wingM, sx * 0.51, 0.62, -2.45));
  rw.add(mesh(box(0.05, 0.4, 0.08), S.carbon, 0, 0.5, -2.36));
  rw.add(mesh(box(0.08, 0.05, 0.03), S.light, 0, 0.3, -2.43));
  car.add(rw);
  // 서스펜션 팔
  for (const [az, ww] of [[CAR.FA, 0.30], [CAR.RA, 0.38]]) for (const sx of [1, -1]) {
    const x1 = sx * 0.2, x2 = sx * (CAR.TRK - ww / 2);
    for (const [y1, y2, dz] of [[0.32, 0.42, 0.12], [0.2, 0.26, -0.1], [0.3, 0.36, -0.15]]) {
      const a = new THREE.Vector3(x1, y1, az + dz), b = new THREE.Vector3(x2, y2, az);
      const len = a.distanceTo(b); const m = mesh(new THREE.CylinderGeometry(0.014, 0.014, len, 6), S.carbon);
      m.position.copy(a).add(b).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()); car.add(m);
    }
  }
  // 바퀴
  const wheels = [];
  for (const [az, ww, front] of [[CAR.FA, 0.30, true], [CAR.RA, 0.38, false]]) for (const sx of [1, -1]) {
    const pivot = new THREE.Group(); pivot.position.set(sx * CAR.TRK, CAR.WR, az);
    const w = wheel(CAR.WR, ww, S, front); pivot.add(w);
    car.add(pivot); wheels.push({ pivot, spin: w, front, r: CAR.WR, sign: 1 });
  }
  // 그림자
  const sh = mesh(new THREE.PlaneGeometry(2.3, 5.6), S.shadow, 0, 0.02, 0.1); sh.rotation.x = -Math.PI / 2; sh.renderOrder = -1; car.add(sh);

  sh.userData.keep = true;
  mergeStatic(car); mergeStatic(fw); mergeStatic(rw);
  const out = { group: car, wheels, helmet, drs, drsAxis: 1, base, sec, acc, blob: sh };
  if (opts.cockpit) Object.assign(out, buildCockpit(car, team, S));
  return out;
}

// 운전석 안: 핸들 + 핸들 위 화면, 앞쪽 계기 덮개
function buildCockpit(car, team, S, model = false, eye = null) {
  const wheelG = new THREE.Group();
  if (eye) wheelG.position.set(eye.x, eye.y - 0.16, eye.z + 0.28); // 눈 기준 같은 자리
  else if (model) wheelG.position.set(0, 0.615, 0.44); else wheelG.position.set(0, 0.60, 0.36);
  wheelG.rotation.x = 0.42; // 핸들 면이 운전자 눈(뒤·위)을 보도록
  const body = new THREE.Group(); wheelG.add(body);
  // 핸들 몸체: 넓은 판 + 양쪽 손잡이
  const plate = mesh(box(0.27, 0.14, 0.035), S.carbon); body.add(plate);
  for (const sx of [1, -1]) {
    const grip = mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.17, 10), new THREE.MeshStandardMaterial({ color: '#222', roughness: 0.95 }), sx * 0.15, -0.005, 0);
    body.add(grip);
    // 색 버튼들
    const cols = ['#e53935', '#43a047', '#1e88e5', '#fdd835'];
    for (let k = 0; k < 2; k++) body.add(mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.01, 10), new THREE.MeshBasicMaterial({ color: cols[(sx > 0 ? 0 : 2) + k] }), sx * 0.095, 0.035 - k * 0.04, -0.021).rotateX(Math.PI / 2));
    // 다이얼
    body.add(mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.015, 12), S.rim, sx * 0.05, -0.05, -0.022).rotateX(Math.PI / 2));
  }
  // 윗줄 변속 표시 불빛 (rpm 램프)
  const leds = [];
  for (let k = 0; k < 15; k++) {
    const c = k < 5 ? '#22c55e' : k < 10 ? '#ef4444' : '#a855f7';
    const m = new THREE.MeshBasicMaterial({ color: '#222' }); m.userData.on = new THREE.Color(c);
    const l = mesh(box(0.010, 0.008, 0.004), m, 0.077 - k * 0.011, 0.058, -0.02); body.add(l); leds.push(m);
  }
  // 화면 (CanvasTexture)
  const cv = document.createElement('canvas'); cv.width = 320; cv.height = 160;
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const scr = mesh(new THREE.PlaneGeometry(0.13, 0.065), new THREE.MeshBasicMaterial({ map: tex }), 0, 0.0, -0.019);
  scr.rotation.y = Math.PI; body.add(scr);
  car.add(wheelG);
  // 핸들은 눈에 가장 가까운 물건: 차체 윗면에 가려지지 않게 맨 위에 그림 (낮게 두어도 화면이 보이도록)
  if (model) {
    body.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.depthTest = false; o.renderOrder = 25; } });
    plate.renderOrder = 20; scr.renderOrder = 30;
  }
  // 운전석 안쪽 가장자리 (보기 좋게, 몸통 위에 겹침)
  if (!model) {
    const rimM = new THREE.MeshStandardMaterial({ color: '#141518', roughness: 0.8 });
    for (const sx of [1, -1]) { const p = mesh(box(0.06, 0.06, 0.9), rimM, sx * 0.29, 0.61, 0.15); car.add(p); }
    const front = mesh(box(0.56, 0.08, 0.1), rimM, 0, 0.62, 0.62); car.add(front);
  }
  return { steer: body, steerRoot: wheelG, screen: { cv, ctx: cv.getContext('2d'), tex }, leds };
}

export function drawScreen(s, d) {
  const g = s.ctx, W = 320, H = 160;
  g.fillStyle = '#05070a'; g.fillRect(0, 0, W, H);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#fff'; g.font = 'bold 86px sans-serif'; g.fillText(d.gear, W / 2, H * 0.47);
  g.font = 'bold 34px sans-serif'; g.textAlign = 'left'; g.fillStyle = '#7dd3fc'; g.fillText(d.kmh, 10, 34);
  g.font = '16px sans-serif'; g.fillStyle = '#9ca3af'; g.fillText('km/h', 12, 62);
  g.textAlign = 'right'; g.font = 'bold 32px sans-serif'; g.fillStyle = '#fde047'; g.fillText(d.pos, W - 10, 34);
  g.font = '16px sans-serif'; g.fillStyle = '#9ca3af'; g.fillText(d.lap, W - 12, 62);
  g.textAlign = 'center'; g.font = 'bold 24px sans-serif'; g.fillStyle = d.deltaCol || '#e5e7eb'; g.fillText(d.time, W / 2, H - 22);
  // ERS 막대
  g.fillStyle = '#1f2937'; g.fillRect(10, H - 40, 70, 12); g.fillStyle = '#facc15'; g.fillRect(10, H - 40, 70 * d.ers, 12);
  g.fillStyle = d.drs ? '#22c55e' : '#374151'; g.fillRect(W - 80, H - 42, 70, 16); g.fillStyle = '#fff'; g.font = 'bold 13px sans-serif'; g.fillText('DRS', W - 45, H - 33);
  s.tex.needsUpdate = true;
}
