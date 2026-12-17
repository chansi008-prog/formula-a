import * as THREE from 'three';
import { TEAMS, emblemURL } from './teams.js?v=1.0.2';
import { CIRCUITS, SEG, buildTrackData, buildTrackMeshes, buildScenery, makeGroundFn, gridSlot } from './track.js?v=1.0.2';
import { buildCar, drawScreen, CAR, loadCarModel, loadPlayerModel } from './car.js?v=1.0.2';
import { makeEnvironment, makeComposer, makeParticles } from './fx.js?v=1.0.2';
import { createAudio } from './audio.js?v=1.0.2';
import { PH, grip, newCar, locate, stepPlayer, stepAI, collide, slipstream, racingLine, speedProfile, aiBrain, assistSteer } from './sim.js?v=1.0.2';

export const VERSION = '1.0.2';
const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const Q = new URLSearchParams(location.search);
const TEST = Q.has('test'), FAST = Q.has('fast');
const store = {
  get(k, d) { try { const v = localStorage.getItem('fa-' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('fa-' + k, JSON.stringify(v)); } catch {} },
};
const fmt = (t) => { if (t == null || !isFinite(t)) return '-'; const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s < 10 ? '0' : ''}${s.toFixed(3)}`; };
const fmtS = (t) => (t == null ? '-' : t.toFixed(3));

/* ---------------- 설정 ---------------- */
const S = {
  nick: store.get('nick', ''), team: store.get('team', 0), laps: store.get('laps', 3), diff: store.get('diff', 1), assist: store.get('assist', 1),
  sens: store.get('sens', 28), dead: store.get('dead', 2), invert: store.get('invert', false), level: store.get('level', true),
  manual: store.get('manual', false), vib: store.get('vib', true), quality: store.get('quality', matchMedia('(pointer: coarse)').matches ? 1 : 2),
  vol: store.get('vol', 0.8), view: store.get('view', 0), circuit: 'monaco',
};
const save = (k) => store.set(k, S[k]);

/* ---------------- 렌더러 ---------------- */
const ROT = () => innerHeight > innerWidth && matchMedia('(pointer: coarse)').matches;
const VW = () => (ROT() ? innerHeight : innerWidth), VH = () => (ROT() ? innerWidth : innerHeight);
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: S.quality >= 2, powerPreference: 'high-performance' });
const PR = [Math.min(devicePixelRatio, 1), Math.min(devicePixelRatio, 1.5), Math.min(devicePixelRatio, 2)][S.quality];
renderer.setPixelRatio(PR);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 2200);
const hemi = new THREE.HemisphereLight('#dbe8ff', '#6b6152', 1.25); scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff3df', 2.1); sun.position.set(-300, 500, 200); scene.add(sun); scene.add(sun.target);
const SUN_DIR = sun.position.clone().normalize();
scene.environment = makeEnvironment(renderer, SUN_DIR);
if (S.quality >= 1) {
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  sun.castShadow = true;
  const sz = S.quality >= 2 ? 2048 : 1024; sun.shadow.mapSize.set(sz, sz);
  const sc = sun.shadow.camera; sc.left = -28; sc.right = 28; sc.top = 28; sc.bottom = -28; sc.near = 1; sc.far = 260;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
}
let composer = null;
const parts = makeParticles(scene, S.quality);
let fogCol = new THREE.Color('#cfe2f2');
scene.fog = new THREE.Fog(fogCol, 250, 1500);
// 하늘
{
  const g = new THREE.SphereGeometry(1900, 24, 12), col = [], top = new THREE.Color('#4f93d8'), hor = new THREE.Color('#dcecf7');
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const t = clamp(p.getY(i) / 900, 0, 1); const c = hor.clone().lerp(top, Math.pow(t, 0.6)); col.push(c.r, c.g, c.b); }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const sky = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  sky.renderOrder = -10; scene.add(sky); scene.userData.sky = sky;
}
function resize() {
  const r = document.documentElement;
  r.classList.toggle('rot', ROT());
  r.style.setProperty('--rw', innerHeight + 'px'); r.style.setProperty('--rh', innerWidth + 'px');
  renderer.setSize(VW(), VH(), false);
  if (composer) composer.setSize(VW(), VH());
  camera.aspect = VW() / VH(); camera.updateProjectionMatrix();
  const fx = $('fx'); fx.width = Math.round(VW() * 0.5); fx.height = Math.round(VH() * 0.5);
}
addEventListener('resize', resize); resize();

const audio = createAudio(); audio.setVolume(S.vol);

/* ---------------- 서킷 불러오기 ---------------- */
let TR = null, LINE = null, PROF = null, groundFn = null, trackGroup = null, waterTex = null;
let miniPath = null;
async function loadCircuit(id) {
  const cfg = CIRCUITS[id];
  const geo = await (await fetch(cfg.file)).json();
  TR = buildTrackData(geo, cfg);
  groundFn = makeGroundFn(TR);
  if (trackGroup) scene.remove(trackGroup);
  trackGroup = new THREE.Group();
  trackGroup.add(buildTrackMeshes(TR, S.quality));
  const sc = buildScenery(TR, groundFn, S.quality);
  trackGroup.add(sc);
  waterTex = sc.userData.water?.userData.flow || null;
  if (S.quality >= 1) trackGroup.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
  scene.add(trackGroup);
  LINE = racingLine(TR);
  PROF = speedProfile(TR, LINE, 1);
  // 미니맵 경로
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const p of TR.P) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
  const sc2 = 160 / Math.max(x1 - x0, z1 - z0);
  miniPath = { x0, z0, sc: sc2, ox: (180 - (x1 - x0) * sc2) / 2, oz: (180 - (z1 - z0) * sc2) / 2 };
}
const mini = $('mini'), mctx = mini.getContext('2d');
const mp = (x, z) => [miniPath.ox + (x - miniPath.x0) * miniPath.sc, miniPath.oz + (z - miniPath.z0) * miniPath.sc];
function drawMini() {
  mctx.clearRect(0, 0, 180, 180);
  mctx.lineJoin = 'round';
  mctx.beginPath();
  for (let i = 0; i <= TR.N; i += 4) { const p = TR.P[i % TR.N]; const [x, y] = mp(p.x, p.z); i ? mctx.lineTo(x, y) : mctx.moveTo(x, y); }
  mctx.strokeStyle = 'rgba(0,0,0,.55)'; mctx.lineWidth = 8; mctx.stroke();
  mctx.strokeStyle = 'rgba(255,255,255,.85)'; mctx.lineWidth = 3.5; mctx.stroke();
  const [sx, sy] = mp(TR.P[0].x, TR.P[0].z); mctx.fillStyle = '#fff'; mctx.fillRect(sx - 3, sy - 3, 6, 6);
  for (const c of cars) {
    if (c === me) continue; const [x, y] = mp(c.x, c.z);
    mctx.beginPath(); mctx.arc(x, y, 4.5, 0, 7); mctx.fillStyle = c.team.base; mctx.fill(); mctx.lineWidth = 1.5; mctx.strokeStyle = '#000'; mctx.stroke();
  }
  const [x, y] = mp(me.x, me.z);
  mctx.beginPath(); mctx.arc(x, y, 6.5, 0, 7); mctx.fillStyle = '#fde047'; mctx.fill(); mctx.lineWidth = 2; mctx.strokeStyle = '#000'; mctx.stroke();
}

/* ---------------- 차 ---------------- */
let cars = [], me = null, myRig = null;
const carGroup = new THREE.Group(); scene.add(carGroup);
function clearCars() { while (carGroup.children.length) carGroup.remove(carGroup.children[0]); cars = []; }
function makeMe() {
  const team = TEAMS[S.team];
  me = newCar({ player: true, name: S.nick || '나', team, num: 1 + S.team * 2 });
  myRig = buildCar(team, me.num, { cockpit: true });
  me.mesh = myRig; carGroup.add(myRig.group);
}
function placeOnGrid(c, k) {
  const { idx, lat } = gridSlot(TR, k);
  const P = TR.P[idx], R = TR.R[idx];
  Object.assign(c, { x: P.x + R.x * lat, z: P.z + R.z * lat, y: P.y, h: TR.hd[idx], v: 0, idx, lat, s: idx, prog: idx - TR.N, lap: 0, laps: [], sectors: [], curSec: [], best: null, done: false, finishT: null, lapStart: 0, secStart: 0, secIdx: 0, gear: 1, ers: 1, slide: 0, latG: 0, lonG: 0, grid: k });
}
const AI_SKILL = [[0.80, 0.86], [0.90, 0.95], [0.965, 1.0]];
function setupField(withAI) {
  clearCars(); makeMe(); cars.push(me);
  if (withAI) {
    const others = TEAMS.map((t, i) => i).filter((i) => i !== S.team).sort(() => Math.random() - 0.5).slice(0, 7);
    const [m0, p0] = AI_SKILL[S.diff];
    const ai = others.map((ti, k) => {
      const team = TEAMS[ti], d = (Math.random() * 2 - 1) * 0.012;
      const mu = m0 + d, pw = p0;
      const c = newCar({ name: team.drivers[(Math.random() * 2) | 0], team, num: 2 + ti * 2 + (k % 2), mu });
      c.ai = aiBrain(mu, speedProfile(TR, LINE, mu, PH.POW * pw));
      const rig = buildCar(team, c.num); c.mesh = rig; carGroup.add(rig.group);
      return c;
    }).sort((a, b) => b.mu - a.mu);
    // 출발 순서: 빠른 차가 앞, 나는 5번 그리드
    const order = [...ai.slice(0, 4), me, ...ai.slice(4)];
    order.forEach((c, k) => placeOnGrid(c, k));
    cars = order;
  } else placeOnGrid(me, 0);
  for (const c of cars) poseCar(c, 0);
}

function poseCar(c, dt) {
  const g = c.mesh.group;
  g.position.set(c.x, c.y, c.z);
  g.rotation.order = 'YXZ';
  const i = c.idx, N = TR.N;
  const slope = (TR.P[(i + 2) % N].y - TR.P[(i - 2 + N) % N].y) / (4 * SEG);
  // 차의 방향과 트랙 방향 차이로 기울기 보정
  const rel = Math.cos(wrapA(c.h - TR.hd[i]));
  g.rotation.y = c.h + (c.yawVis || 0);
  g.rotation.x = -Math.atan(slope * rel) - clamp(c.lonG || 0, -50, 20) * 0.0006;
  g.rotation.z = clamp(c.latG || 0, -60, 60) * 0.0004;
  // 바퀴
  c.spin = (c.spin + (c.v * dt) / CAR.WR) % (Math.PI * 2);
  const steerA = c.player ? c.steer * 0.35 : clamp(-(c.latG || 0) / Math.max(25, c.v * c.v) * 3, -0.35, 0.35);
  for (const w of c.mesh.wheels) { w.spin.rotation.x = w.sign * c.spin * (CAR.WR / w.r); if (w.front) w.pivot.rotation.y = -steerA; }
  // 콕핏 핸들: 실제 F1처럼 끝에서 끝까지 약 ±100도
  if (c.mesh.steer) c.mesh.steer.rotation.z = c.steer * 1.65;
  if (c.mesh.drs) c.mesh.drs.rotation.x = lerp(c.mesh.drs.rotation.x, c.drsOpen ? -0.75 * c.mesh.drsAxis : 0, Math.min(1, dt * 10));
}

/* ---------------- 입력: 기울기 ---------------- */
let gotMotion = false, rawAngle = 0, neutral = null, tilt = 0;
addEventListener('devicemotion', (e) => {
  const g = e.accelerationIncludingGravity;
  if (!g || g.x == null || g.y == null) return;
  if (Math.hypot(g.x, g.y) < 2.5) return;
  gotMotion = true;
  rawAngle = Math.atan2(g.x, g.y);
  if (neutral == null) neutral = rawAngle;
  const t = wrapA(neutral - rawAngle) * (S.invert ? -1 : 1);
  tilt += (t - tilt) * 0.5;
});
function tiltSteer() {
  const d = (tilt * 180) / Math.PI, a = Math.abs(d);
  if (a < S.dead) return 0;
  const s = clamp((a - S.dead) / (S.sens - S.dead), 0, 1);
  return Math.sign(d) * Math.pow(s, 1.2);
}
const keys = {};
addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Escape') pauseGame();
  if (e.code === 'KeyC' && state === 'race') cycleView();
  if (S.manual && state === 'race') { if (e.code === 'KeyE') shiftGear(1); if (e.code === 'KeyQ') shiftGear(-1); }
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
let kbSteer = 0, simSteer = null;

/* ---------------- 입력: 페달(아날로그) ---------------- */
const pedal = { gas: 0, brake: 0 };
function toGame(e) { return ROT() ? { x: e.clientY, y: innerWidth - e.clientX } : { x: e.clientX, y: e.clientY }; }
function bindPedal(el, key) {
  const touches = new Map();
  const fill = el.querySelector('.fill');
  const upd = () => {
    let v = 0; for (const t of touches.values()) v = Math.max(v, t.v);
    pedal[key] = v; fill.style.height = `${v * 100}%`;
  };
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch {}
    const p = toGame(e); touches.set(e.pointerId, { y0: p.y, v: 1 }); upd(); audio.unlock(); tapTick();
  });
  el.addEventListener('pointermove', (e) => {
    const t = touches.get(e.pointerId); if (!t) return;
    const p = toGame(e), h = el.getBoundingClientRect(), H = ROT() ? h.width : h.height;
    if (p.y > t.y0) t.y0 = p.y; // 아래로 내리면 기준도 내려감
    t.v = clamp(1 - (t.y0 - p.y) / (H * 0.55), 0.15, 1); upd();
  });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(ev, (e) => { touches.delete(e.pointerId); upd(); });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
bindPedal($('gas'), 'gas'); bindPedal($('brake'), 'brake');
let drsWant = false, ersHold = false;
$('drsBtn').addEventListener('pointerdown', (e) => { e.preventDefault(); drsWant = !drsWant; tapTick(); });
const ersB = $('ersBtn');
ersB.addEventListener('pointerdown', (e) => { e.preventDefault(); try { ersB.setPointerCapture(e.pointerId); } catch {} ersHold = true; tapTick(); });
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) ersB.addEventListener(ev, () => { ersHold = false; });
$('gUp').addEventListener('pointerdown', (e) => { e.preventDefault(); shiftGear(1); });
$('gDown').addEventListener('pointerdown', (e) => { e.preventDefault(); shiftGear(-1); });
function shiftGear(d) { if (!me) return; const g = clamp(me.gear + d, 1, 8); if (g !== me.gear) { me.gear = g; audio.shift(); } }

/* ---------------- 진동 ---------------- */
const canVib = typeof navigator.vibrate === 'function';
let iosSw = null, lastBuzz = 0;
function tapTick() { // 아이폰: 화면을 누르는 순간에만 짧은 '톡' (iOS 18+)
  if (!S.vib || canVib) return;
  try { if (!iosSw) { const l = document.createElement('label'); l.style.cssText = 'position:fixed;left:-200px;top:0;opacity:0;pointer-events:none'; const i = document.createElement('input'); i.type = 'checkbox'; i.setAttribute('switch', ''); l.appendChild(i); document.body.appendChild(l); iosSw = l; } iosSw.click(); } catch {}
}
function buzz(ms) {
  if (!S.vib || !canVib) return;
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
  const now = performance.now(); if (now - lastBuzz < ms + 40) return; lastBuzz = now;
  try { navigator.vibrate(Math.max(20, ms)); } catch {}
}

/* ---------------- 화면 전환 ---------------- */
let state = 'loading', mode = 'race';
function show(id) { for (const s of document.querySelectorAll('.screen')) s.classList.toggle('show', s.id === id); }
let msgT = null;
function msg(t, ms = 1200, small = false) { const m = $('msg'); m.textContent = t; m.classList.toggle('small', small); m.classList.add('on'); clearTimeout(msgT); msgT = setTimeout(() => m.classList.remove('on'), ms); }
function driveUI(on) {
  $('hud').classList.toggle('hide', !on); $('pedals').classList.toggle('hide', !on);
  for (const id of ['gUp', 'gDown']) $(id).classList.toggle('hide', !S.manual);
  $('hPos').classList.toggle('hide', mode !== 'race');
}

// 홈
$('ver').textContent = 'v' + VERSION;
for (const b of document.querySelectorAll('[data-go]')) b.onclick = () => { audio.unlock(); mode = b.dataset.go; openSetup(); };
for (const b of document.querySelectorAll('[data-back]')) b.onclick = () => { show(b.dataset.back); state = 'menu'; };
$('setBtn').onclick = () => { show('settings'); syncSettings(); };
$('credBtn').onclick = () => { show('credits'); fetch('data/LICENSE-f1-circuits.md').then((r) => r.text()).then((t) => ($('licText').textContent = t)).catch(() => {}); };

// 준비 화면
function seg(id, key, onSet) {
  const el = $(id);
  const paint = () => { for (const b of el.querySelectorAll('button[data-v]')) b.classList.toggle('on', +b.dataset.v === +S[key]); };
  for (const b of el.querySelectorAll('button[data-v]')) b.onclick = () => { S[key] = +b.dataset.v; save(key); paint(); onSet?.(); };
  paint();
  return paint;
}
const ASSIST_TXT = ['보조 없음: 브레이크와 핸들을 직접.', '코너 앞에서 너무 빠르면 자동으로 브레이크를 밟아 줘요. 처음엔 이걸 추천해요.', '브레이크에 핸들까지 도와줘요. 기울이면 그 쪽으로 더해져요.'];
seg('lapSeg', 'laps'); seg('diffSeg', 'diff'); seg('assistSeg', 'assist', () => ($('assistHint').textContent = ASSIST_TXT[S.assist]));
$('assistHint').textContent = ASSIST_TXT[S.assist];
$('nick').value = S.nick;
$('nick').oninput = () => { S.nick = $('nick').value.trim(); save('nick'); };
function renderTeams() {
  const el = $('teams'); el.innerHTML = '';
  TEAMS.forEach((t, i) => {
    const b = document.createElement('button'); b.className = 'team' + (i === S.team ? ' on' : '');
    b.innerHTML = `<img src="${emblemURL(t, 64)}" alt=""><span><b>${t.ko}</b><br><small>${t.name}</small><span class="sw"><i style="background:${t.base}"></i><i style="background:${t.sec}"></i><i style="background:${t.acc}"></i></span></span>`;
    b.onclick = () => { S.team = i; save('team'); renderTeams(); showcase(); };
    el.appendChild(b);
  });
}
function openSetup() {
  $('setupTitle').textContent = mode === 'race' ? '레이스 준비' : '타임 트라이얼';
  $('raceOpts').classList.toggle('hide', mode !== 'race');
  const best = store.get('tt-' + S.circuit, null);
  $('ttBest').innerHTML = mode === 'tt' ? (best ? `내 최고 랩: <b>${fmt(best.t)}</b> (${best.team || ''})` : '아직 기록이 없어요.') : '';
  renderTeams(); show('setup'); state = 'menu'; showcase();
}
$('goBtn').onclick = async () => {
  if (!S.nick) { $('nick').focus(); $('nick').placeholder = '닉네임을 먼저 입력해 주세요'; return; }
  audio.unlock();
  await askSensors();
  startSession();
};

// 설정 화면
function syncSettings() {
  $('sens').value = S.sens; $('sensV').textContent = S.sens + '°';
  $('dead').value = S.dead; $('deadV').textContent = S.dead + '°';
  $('vol').value = S.vol; $('volV').textContent = Math.round(S.vol * 100) + '%';
  $('optInvert').checked = S.invert; $('optLevel').checked = S.level; $('optManual').checked = S.manual; $('optVib').checked = S.vib;
}
$('sens').oninput = () => { S.sens = +$('sens').value; save('sens'); syncSettings(); };
$('dead').oninput = () => { S.dead = +$('dead').value; save('dead'); syncSettings(); };
$('vol').oninput = () => { S.vol = +$('vol').value; save('vol'); audio.unlock(); audio.setVolume(S.vol); syncSettings(); };
for (const [id, k] of [['optInvert', 'invert'], ['optLevel', 'level'], ['optManual', 'manual'], ['optVib', 'vib']]) $(id).onchange = () => { S[k] = $(id).checked; save(k); if (k === 'vib' && S.vib) buzz(40); };
seg('qSeg', 'quality', () => { msg('품질을 바꾸려면 다시 불러와요', 900, true); setTimeout(() => location.reload(), 600); });
seg('viewSeg', 'view');

/* ---------------- 센서 권한 ---------------- */
const timeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);
async function askSensors() {
  let perm = null;
  try { if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') perm = DeviceMotionEvent.requestPermission(); } catch {}
  try { const el = document.documentElement; if (el.requestFullscreen && !document.fullscreenElement && matchMedia('(pointer: coarse)').matches) el.requestFullscreen({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape')).catch(() => {}); } catch {}
  try { navigator.wakeLock?.request('screen').catch(() => {}); } catch {}
  if (perm) { try { const r = await timeout(perm, 8000); if (r === 'denied') msg('기울기 센서가 꺼져 있어요', 2500, true); } catch {} }
}
let calibTimer = null;
function calibrate(done) {
  state = 'calib'; show('calib');
  let n = 3; $('count').textContent = n;
  clearInterval(calibTimer);
  calibTimer = setInterval(() => {
    n--;
    if (n > 0) { $('count').textContent = n; return; }
    clearInterval(calibTimer);
    if (gotMotion) { neutral = rawAngle; tilt = 0; }
    show(null); done();
  }, FAST ? 30 : 750);
}

/* ---------------- 세션 ---------------- */
let raceT = 0, lightsT = 0, lightsOut = 0, finishShown = false, view = S.view, resultT = 0;
let ttBest = null, ttTrace = [], wrongT = 0, stuckT = 0;
function startSession() {
  setupField(mode === 'race');
  view = S.view; applyView();
  ttBest = store.get('tt-' + S.circuit, null); ttTrace = [];
  raceT = 0; finishShown = false; drsWant = false;
  calibrate(() => startLights());
}
function startLights() {
  state = 'lights'; driveUI(true);
  const L = $('lights'); L.classList.remove('hide');
  const lamps = [...L.querySelectorAll('.lamp')]; lamps.forEach((l) => l.classList.remove('on'));
  lightsT = 0; lightsOut = (FAST ? 0.3 : 5.2) + (FAST ? 0 : 0.3 + Math.random() * 2.2);
  updateHUD(0);
}
function tickLights(dt) {
  lightsT += dt;
  const lamps = $('lights').querySelectorAll('.lamp');
  const n = Math.min(5, Math.floor(lightsT / (FAST ? 0.05 : 1)));
  lamps.forEach((l, i) => { const on = i < n && lightsT < lightsOut; if (on && !l.classList.contains('on')) { audio.click(440, 0.12, 0.12, 'sine'); buzz(30); } l.classList.toggle('on', on); });
  if (lightsT >= lightsOut) {
    $('lights').classList.add('hide'); state = 'race'; raceT = 0;
    for (const c of cars) { c.lapStart = 0; c.secStart = 0; }
    msg('출발!', 900); audio.click(880, 0.25, 0.14, 'sine'); buzz(60);
  }
}

function pauseGame() { if (state !== 'race' && state !== 'lights') return; state = 'paused:' + state; show('pause'); audio.silence(); }
$('pauseBtn').onclick = pauseGame;
$('resumeBtn').onclick = () => { show(null); state = state.split(':')[1] || 'race'; };
$('recalBtn').onclick = () => { if (gotMotion) { neutral = rawAngle; tilt = 0; msg('가운데 맞춤', 800, true); } show(null); state = state.split(':')[1] || 'race'; };
$('restartBtn').onclick = () => { show(null); startSession(); };
$('quitBtn').onclick = () => (mode === 'tt' && me?.laps.length ? (show(null), showResult()) : goHome());
document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame(); });
function goHome() { state = 'menu'; driveUI(false); $('lights').classList.add('hide'); audio.silence(); show('home'); showcase(); }

$('camBtn').onclick = () => cycleView();
function cycleView() { view = (view + 1) % 3; applyView(); msg(['운전석', 'T캠', '뒤에서'][view], 700, true); }
function applyView() {
  if (!myRig) return;
  myRig.helmet.visible = view !== 0;
  document.querySelector('.spd')?.classList.toggle('hide', view === 0); // 콕핏에서는 핸들 화면이 속도를 보여 줌
  if (myRig.steerRoot) myRig.steerRoot.visible = view === 0;
}
$('backBtn').onclick = () => backToTrack();
function backToTrack() {
  const i = me.idx, P = TR.P[i];
  Object.assign(me, { x: P.x + TR.R[i].x * LINE.lat[i], z: P.z + TR.R[i].z * LINE.lat[i], h: TR.hd[i], v: 0, slide: 0 });
  locate(TR, me); wrongT = 0; stuckT = 0;
  const f = $('flash'); f.classList.add('on'); requestAnimationFrame(() => requestAnimationFrame(() => f.classList.remove('on')));
  msg('트랙 복귀', 800, true);
}

/* ---------------- 랩·섹터 ---------------- */
function lapProgress(c, t) {
  const N = TR.N;
  if (c.done) return;
  // 섹터 (트랙 길이 3등분)
  const lapNo = Math.floor(c.prog / N);
  const within = c.prog - lapNo * N;
  const sec = Math.floor((within / N) * 3);
  if (lapNo >= 0 && (lapNo > c.lap || (lapNo === c.lap && sec > c.secIdx))) {
    // 섹터 경계 넘음
    const st = t - c.secStart; c.secStart = t;
    if (c.prog >= 0) c.curSec.push(st);
    c.secIdx = sec;
  }
  if (lapNo > c.lap) {
    const lt = t - c.lapStart; c.lapStart = t;
    if (c.lap >= 0 && c.prog >= N) {
      c.laps.push(lt); c.sectors.push(c.curSec.slice(0, 3));
      if (c.best == null || lt < c.best) c.best = lt;
      if (c === me) onMyLap(lt);
    }
    c.curSec = []; c.lap = lapNo; c.secIdx = 0;
    if (mode === 'race' && c.laps.length >= S.laps) { c.done = true; c.finishT = t; if (c === me) onMyFinish(); }
  }
}
function onMyLap(lt) {
  const best = me.laps.length > 1 ? Math.min(...me.laps.slice(0, -1)) : null;
  if (mode === 'tt') {
    const rec = ttBest?.t;
    if (rec == null || lt < rec) {
      ttBest = { t: lt, sec: me.sectors[me.sectors.length - 1], trace: ttTrace.slice(), team: TEAMS[S.team].ko, at: Date.now() };
      store.set('tt-' + S.circuit, ttBest);
      msg(`새 최고 기록! ${fmt(lt)}`, 2200);
    } else msg(fmt(lt), 1500);
  } else {
    const left = S.laps - me.laps.length;
    msg(left === 1 ? '마지막 랩!' : left > 0 ? `${fmt(lt)}${best != null && lt < best ? ' 최고!' : ''}` : '', 1500, left !== 1);
  }
  ttTrace = []; buzz(40);
}
function positions() {
  return cars.slice().sort((a, b) => {
    if (a.done && b.done) return a.finishT - b.finishT;
    if (a.done) return -1; if (b.done) return 1;
    return b.prog + b.s * 0 - (a.prog);
  });
}
function onMyFinish() {
  finishShown = true; resultT = 3.5;
  const p = positions().indexOf(me) + 1;
  msg(p === 1 ? '우승!' : `P${p} 완주`, 3000);
  buzz(120);
}
function showResult() {
  state = 'result'; driveUI(false); audio.silence();
  const t = $('resTable'), st = $('secTable');
  if (mode === 'race') {
    // 끝나지 않은 차는 남은 거리로 완주 시간 추정
    for (const c of cars) if (!c.done) { const remain = (S.laps * TR.N - c.prog) * SEG; c.finishT = raceT + remain / Math.max(20, avgSpeed(c)); c.done = true; c.est = true; }
    const ord = cars.slice().sort((a, b) => a.finishT - b.finishT);
    const win = ord[0].finishT;
    const allBest = Math.min(...cars.map((c) => c.best ?? 1e9));
    $('resTitle').textContent = `결과 · ${CIRCUITS[S.circuit].short} ${S.laps}랩`;
    $('resSub').textContent = `내 순위 P${ord.indexOf(me) + 1} / ${cars.length}`;
    t.innerHTML = '<tr><th>순위</th><th>드라이버</th><th>기록</th><th>베스트 랩</th></tr>' + ord.map((c, i) => `<tr class="${c === me ? 'me' : ''}"><td>P${i + 1}</td><td><span class="dot" style="background:${c.team.base}"></span>${c.name} <small>${c.team.ko}</small></td><td>${i === 0 ? fmt(c.finishT) : '+' + (c.finishT - win).toFixed(3) + (c.est ? '*' : '')}</td><td class="${c.best === allBest ? 'purple' : ''}">${fmt(c.best)}</td></tr>`).join('');
  } else {
    $('resTitle').textContent = `타임 트라이얼 · ${CIRCUITS[S.circuit].short}`;
    $('resSub').textContent = `최고 기록 ${fmt(ttBest?.t)}`;
    t.innerHTML = '';
  }
  // 내 섹터
  const bs = [0, 1, 2].map((k) => Math.min(...me.sectors.map((s) => s[k] ?? 1e9)));
  st.innerHTML = '<tr><th>랩</th><th>시간</th><th>S1</th><th>S2</th><th>S3</th></tr>' + me.laps.map((l, i) => `<tr><td>${i + 1}</td><td class="${l === me.best ? 'purple' : ''}">${fmt(l)}</td>${[0, 1, 2].map((k) => `<td class="${me.sectors[i]?.[k] === bs[k] ? 'purple' : ''}">${fmtS(me.sectors[i]?.[k])}</td>`).join('')}</tr>`).join('') || '<tr><td colspan="5">완주한 랩이 없어요</td></tr>';
  show('result');
  if (mode === 'race') $('resSub').textContent += cars.some((c) => c.est) ? ' · *표시는 남은 거리로 계산한 시간' : '';
}
function avgSpeed(c) { return c.prog > 0 && raceT > 0 ? (c.prog * SEG) / raceT : 40; }
$('againBtn').onclick = () => { show(null); startSession(); };
$('menuBtn').onclick = () => goHome();

/* ---------------- 한 프레임 ---------------- */
let shiftCount = 0;
const env = { manual: false, onShift: (up) => { audio.shift(); if (up) shiftCount++; } };
function step(dt) {
  const N = TR.N;
  if (state === 'lights') { tickLights(dt); return; }
  if (state !== 'race' && state !== 'finish') return;
  raceT += dt;
  // 입력
  const kL = keys.ArrowLeft || keys.KeyA, kR = keys.ArrowRight || keys.KeyD;
  kbSteer = lerp(kbSteer, (kR ? 1 : 0) - (kL ? 1 : 0), Math.min(1, dt * (kL || kR ? 5 : 9)));
  let steer = simSteer != null ? simSteer : gotMotion ? tiltSteer() : kbSteer;
  let thr = Math.max(pedal.gas, keys.ArrowUp || keys.KeyW ? 1 : 0), brk = Math.max(pedal.brake, keys.ArrowDown || keys.KeyS ? 1 : 0);
  if (me.done) { thr = 0.3; brk = 0; steer = assistSteer(TR, LINE, me); }
  // 주행 보조
  if (S.assist >= 1 && !me.done) {
    let tv = 999; const look = Math.round((me.v * 0.25) / SEG);
    for (let k = 0; k <= look + 4; k++) tv = Math.min(tv, PROF[(me.idx + k) % N] * 0.97);
    if (me.v > tv + 0.5) { brk = Math.max(brk, clamp((me.v - tv) / 4, 0.3, 1)); thr = Math.min(thr, 0.0); }
  }
  if (S.assist >= 2 && !me.done) steer = clamp(assistSteer(TR, LINE, me) + steer * 0.6, -1, 1);
  me.steer = lerp(me.steer, steer, Math.min(1, dt * 14));
  me.thr = thr; me.brk = brk;
  env.manual = S.manual;
  env.slip = slipstream(TR, me, cars);
  const ers = ersHold || keys.ShiftLeft || keys.ShiftRight;
  if (keys.Space) { keys.Space = false; drsWant = !drsWant; }
  if (brk > 0.05) drsWant = false;
  stepPlayer(TR, me, { steer: me.steer, thr, brk, ers, drs: drsWant }, dt, env);
  // AI
  for (const c of cars) if (c.ai) {
    c.slipK = slipstream(TR, c, cars);
    c.drsOk = true;
    stepAI(TR, LINE, c, dt, cars, raceT);
  }
  collide(TR, cars, (a, b, hit) => {
    if (hit > 2) sparksAt((a.x + b.x) / 2, (a.y + b.y) / 2 + 0.3, (a.z + b.z) / 2, (a.v + b.v) / 2, a.h, Math.min(30, hit * 3));
    if ((a === me || b === me) && hit > 1.5) { audio.thud(Math.min(0.45, hit * 0.05)); buzz(Math.min(100, 30 + hit * 6)); shake = Math.min(1, shake + hit * 0.05); }
  });
  locate(TR, me);
  for (const c of cars) lapProgress(c, raceT);
  carFx(dt);
  if (me.wallHit > 3) { audio.thud(Math.min(0.5, me.wallHit * 0.02)); buzz(Math.min(120, me.wallHit * 4)); shake = Math.min(1, shake + me.wallHit * 0.04); }
  // 역주행·멈춤
  const rel = Math.abs(wrapA(me.h - TR.hd[me.idx]));
  wrongT = rel > 2.0 && me.v > 2 ? wrongT + dt : Math.max(0, wrongT - dt);
  stuckT = me.v < 1.5 && state === 'race' && !me.done && raceT > 2 ? stuckT + dt : 0;
  $('backBtn').classList.toggle('hide', !(wrongT > 1 || stuckT > 2.5 || Math.abs(me.lat) > TR.HALF + 1.5));
  if (wrongT > 1.2) msg('역주행', 300, true);
  // 타임 트라이얼 기록선 (20점마다 시간)
  if (mode === 'tt' && me.prog >= 0) { const k = Math.floor((me.prog % N) / 20); if (ttTrace[k] == null) ttTrace[k] = raceT - me.lapStart; }
  if (finishShown) { resultT -= dt; if (resultT <= 0) showResult(); }
}

/* ---------------- 카메라·연출 ---------------- */
let shake = 0, exposure = 1.05, inTunnel = 0;
const tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
let chaseH = 0;
const fx = $('fx'), fctx = fx.getContext('2d');
function updateCamera(dt, t) {
  const g = me.mesh.group;
  g.updateMatrixWorld();
  const v = me.v;
  const n1 = Math.sin(t * 37.1) * 0.6 + Math.sin(t * 59.3) * 0.4, n2 = Math.sin(t * 43.7) * 0.5 + Math.sin(t * 71.9) * 0.5;
  shake = Math.max(0, shake - dt * 2.5);
  const amp = 0.0012 + v * v * 0.0000016 + me.curb * 0.010 + me.off * 0.014 + shake * 0.03;
  const roll = (S.level && gotMotion ? -tilt : 0);
  const gLat = clamp(me.latG / PH.G, -6, 6), gLon = clamp(me.lonG / PH.G, -6, 4);
  let fov;
  if (view === 2) {
    chaseH = chaseH + wrapA(me.h - chaseH) * Math.min(1, dt * 4);
    const back = 6.8 + v * 0.012, up = 2.0;
    camPos.set(me.x - Math.sin(chaseH) * back, me.y + up, me.z - Math.cos(chaseH) * back);
    camLook.set(me.x + Math.sin(chaseH) * 6, me.y + 0.9, me.z + Math.cos(chaseH) * 6);
    camera.position.copy(camPos); camera.up.set(0, 1, 0); camera.lookAt(camLook);
    camera.rotateZ(roll * 0.6);
    fov = 62 + v * 0.12;
  } else {
    const eye = view === 0 ? tmpV.set(-gLat * 0.012, (myRig.eye || CAR.EYE).y + n2 * amp, (myRig.eye || CAR.EYE).z + gLon * 0.006) : tmpV.set(0, 1.12, -0.62);
    eye.x += n1 * amp;
    camera.position.copy(eye).applyMatrix4(g.matrixWorld);
    g.getWorldQuaternion(tmpQ);
    camera.quaternion.copy(tmpQ);
    camera.rotateY(Math.PI); // 차 +z 를 보도록
    camera.rotateX(view === 0 ? -0.11 + gLon * 0.006 + n2 * amp * 2 : -0.05);
    camera.rotateZ(roll + (view === 0 ? gLat * 0.010 : 0) + n1 * amp * 1.5);
    fov = (view === 0 ? 64 : 60) + clamp(v - 20, 0, 80) * 0.19;
  }
  camera.fov = lerp(camera.fov, fov, Math.min(1, dt * 3)); camera.updateProjectionMatrix();
  scene.userData.sky.position.copy(camera.position);
  // 터널: 어둡게, 나오면 눈부심
  const tun = TR.tunnel[me.idx] ? 1 : 0;
  const prevT = inTunnel;
  inTunnel = lerp(inTunnel, tun, Math.min(1, dt * 3));
  if (prevT > 0.6 && inTunnel < prevT && !tun) exposure = Math.max(exposure, 1.9);
  exposure = lerp(exposure, 1.05, Math.min(1, dt * 1.2));
  renderer.toneMappingExposure = exposure * (1 - inTunnel * 0.15);
  hemi.intensity = 1.25 * (1 - inTunnel * 0.65); sun.intensity = 2.1 * (1 - inTunnel * 0.9);
  // 속도선
  fctx.clearRect(0, 0, fx.width, fx.height);
  const sp = clamp((v - 50) / 40, 0, 1);
  if (sp > 0 && view !== 2) {
    const W = fx.width, H = fx.height, cx = W / 2, cy = H * 0.45;
    fctx.lineWidth = 1.2;
    for (let k = 0; k < 26; k++) {
      const a = Math.random() * Math.PI * 2, r0 = (0.42 + Math.random() * 0.4) * Math.max(W, H) * 0.6, len = (20 + Math.random() * 50) * sp;
      if (Math.abs(Math.sin(a)) > 0.75 && Math.sin(a) > 0) continue; // 아래쪽(차체)은 빼기
      fctx.strokeStyle = `rgba(255,255,255,${0.08 + sp * 0.18 * Math.random()})`;
      fctx.beginPath(); fctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); fctx.lineTo(cx + Math.cos(a) * (r0 + len), cy + Math.sin(a) * (r0 + len)); fctx.stroke();
    }
    const gr = fctx.createRadialGradient(cx, cy, Math.min(W, H) * 0.35, cx, cy, Math.max(W, H) * 0.7);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, `rgba(0,0,0,${0.25 * sp})`);
    fctx.fillStyle = gr; fctx.fillRect(0, 0, W, H);
  }
}

/* ---------------- HUD ---------------- */
let hudT = 0;
function updateHUD(dt) {
  hudT -= dt; if (hudT > 0 && dt) return; hudT = 0.08;
  const N = TR.N, pos = positions().indexOf(me) + 1;
  $('hPos').innerHTML = `P${pos}<small>/${cars.length}</small>`;
  const lapNow = clamp(me.lap + 1, 1, mode === 'race' ? S.laps : 999);
  $('hLap').textContent = mode === 'race' ? `랩 ${lapNow}/${S.laps}` : `랩 ${lapNow}`;
  const cur = state === 'race' ? raceT - me.lapStart : 0;
  $('hTime').textContent = fmt(cur);
  const last = me.laps[me.laps.length - 1];
  $('hSub').textContent = `${last != null ? '지난 ' + fmt(last) : ''}${me.best != null ? '  ·  최고 ' + fmt(me.best) : ''}`;
  let dtxt = '', dcol = '';
  if (mode === 'tt' && ttBest?.trace && me.prog >= 0) {
    const k = Math.floor((me.prog % N) / 20); const ref = ttBest.trace[k];
    if (ref != null) { const d = cur - ref; dtxt = (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(2); dcol = d >= 0 ? '#f87171' : '#4ade80'; }
  }
  const de = $('hDelta'); de.textContent = dtxt; de.style.color = dcol;
  const kmh = Math.round(me.v * 3.6);
  $('hSpd').textContent = kmh; $('hGear').textContent = me.v < 0.5 && me.thr < 0.05 ? 'N' : me.gear;
  $('ersBar').style.width = `${me.ers * 100}%`;
  $('ersBtn').classList.toggle('on', !!me.boost);
  const drsB = $('drsBtn'); drsB.classList.toggle('on', me.drsOpen); drsB.classList.toggle('avail', !me.drsOpen && !!TR.drs[me.idx]);
  if (myRig.leds && view === 0) {
    const r = clamp((me.rpm - 7000) / (PH.RPM_HI - 7000), 0, 1), on = Math.round(r * 15), flash = r > 0.98 && (tAll * 8) % 1 < 0.5;
    myRig.leds.forEach((m, k) => m.color.set(k < on && !(r > 0.98 && !flash) ? m.userData.on : '#222'));
  }
  if (myRig.screen && view === 0) {
    drawScreen(myRig.screen, { gear: me.v < 0.5 && me.thr < 0.05 ? 'N' : me.gear, kmh, pos: mode === 'race' ? 'P' + pos : 'TT', lap: mode === 'race' ? `L${lapNow}/${S.laps}` : `L${lapNow}`, time: dtxt || fmt(cur), deltaCol: dcol, ers: me.ers, drs: me.drsOpen });
  }
  drawMini();
}

/* ---------------- 메뉴 배경: 내 차 둘러보기 ---------------- */
let showT = 0;
function showcase() {
  if (!TR) return;
  clearCars(); makeMe(); placeOnGrid(me, 0); poseCar(me, 0);
  myRig.helmet.visible = true; if (myRig.steerRoot) myRig.steerRoot.visible = false;
}
function menuCamera(dt) {
  showT += dt;
  const a = showT * 0.18 + 2.2, r = 6.2;
  camera.position.set(me.x + Math.sin(a) * r, me.y + 1.7 + Math.sin(showT * 0.3) * 0.3, me.z + Math.cos(a) * r);
  camera.up.set(0, 1, 0); camera.lookAt(me.x, me.y + 0.5, me.z);
  camera.fov = 45; camera.updateProjectionMatrix();
  scene.userData.sky.position.copy(camera.position);
  renderer.toneMappingExposure = 1.05; hemi.intensity = 1.25; sun.intensity = 2.1;
  fctx.clearRect(0, 0, fx.width, fx.height);
}

/* ---------------- 소리 ---------------- */
function updateSound() {
  if (!audio.ready || !me) return;
  const run = state === 'race' || state === 'lights' || state === 'finish';
  if (!run) { audio.silence(); return; }
  const rpm = state === 'lights' ? 5200 + pedal.gas * 5500 + (keys.ArrowUp ? 5500 : 0) : me.rpm;
  audio.engine(rpm, state === 'lights' ? Math.max(pedal.gas, keys.ArrowUp ? 1 : 0) : me.thr, true, me.boost);
  audio.wind(me.v);
  audio.squeal(me.slide, me.v);
  audio.rumble(me.curb > 0, me.v);
  // 가장 가까운 다른 차
  let best = null, bd = 1e9;
  for (const c of cars) if (c !== me) { const d = Math.hypot(c.x - me.x, c.z - me.z); if (d < bd) { bd = d; best = c; } }
  if (best) {
    const dx = best.x - me.x, dz = best.z - me.z;
    const side = (dx * Math.cos(me.h) - dz * Math.sin(me.h)) / Math.max(1, bd); // 오른쪽 +
    const rel = ((me.v * Math.sin(me.h) - best.v * Math.sin(best.h)) * dx + (me.v * Math.cos(me.h) - best.v * Math.cos(best.h)) * dz) / Math.max(1, bd);
    audio.other(best.rpm || 8000, bd, clamp(-side, -1, 1), rel);
  }
  if (me.curb && me.v > 10) buzz(25);
}

/* ---------------- 메인 루프 ---------------- */
let last = performance.now(), acc = 0, tAll = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (!TR) return;
  tAll += dt;
  if (waterTex) waterTex.offset.x = (waterTex.offset.x + dt * 0.004) % 1;
  const playing = state === 'race' || state === 'lights' || state === 'finish';
  if (playing) {
    acc += dt; const h = 1 / 120;
    while (acc >= h) { step(h); acc -= h; }
    for (const c of cars) poseCar(c, dt);
    updateCamera(dt, tAll);
    updateHUD(dt);
  } else if (state !== 'result' && !state.startsWith('paused') && me) {
    menuCamera(dt);
  }
  updateSound();
  // 그림자는 내 차 둘레만
  if (sun.castShadow && me) { sun.target.position.set(me.x, me.y, me.z); sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 120); }
  parts.update(dt);
  if (composer) {
    const blur = playing && view !== 2 ? clamp((me.v - 45) / 45, 0, 1) * 0.9 : playing ? clamp((me.v - 60) / 40, 0, 1) * 0.4 : 0;
    composer.speed.uniforms.amount.value = blur;
    composer.comp.render();
  } else renderer.render(scene, camera);
}

/* ---------------- 불꽃 · 타이어 연기 ---------------- */
function sparksAt(x, y, z, v, h, n) {
  for (let i = 0; i < n; i++) {
    const sp = v * (0.5 + Math.random() * 0.4);
    parts.spark(x, y, z, Math.sin(h) * sp + (Math.random() - 0.5) * 6, 1 + Math.random() * 3, Math.cos(h) * sp + (Math.random() - 0.5) * 6);
  }
}
function carFx(dt) {
  for (const c of cars) {
    const d = Math.hypot(c.x - me.x, c.z - me.z);
    if (d > 120) continue;
    const sh = Math.sin(c.h), ch = Math.cos(c.h);
    // 바닥 판이 노면에 긁혀 튀는 불꽃 (빠른 직선, 연석, 언덕 아래)
    const bump = (c.curb || 0) * 2 + Math.abs(c.lonG || 0) * 0.01;
    const rate = c.v > 62 ? (c.v - 62) * 0.35 * (0.4 + bump) : 0;
    let n = rate * dt; while (n > 0) { if (Math.random() < n) {
      const side = (Math.random() - 0.5) * 1.2;
      const x = c.x - sh * 1.9 + ch * side, z = c.z - ch * 1.9 - sh * side;
      const back = -c.v * (0.25 + Math.random() * 0.25);
      parts.spark(x, c.y + 0.05, z, sh * (c.v + back) + (Math.random() - 0.5) * 3, 0.5 + Math.random() * 2.2, ch * (c.v + back) + (Math.random() - 0.5) * 3);
    } n -= 1; }
    // 미끄러지거나 바퀴가 잠기면 타이어 연기
    const smoke = c === me ? Math.max(c.slide || 0, c.brk > 0.9 && c.v > 25 ? 0.35 : 0, (c.off || 0) * 0.3) : (c.slide || 0);
    if (smoke > 0.15 && Math.random() < smoke * dt * 40) {
      for (const sd of [-0.78, 0.78]) {
        const ry = c.brk > 0.9 ? 1.62 : -1.78;
        parts.smoke(c.x + sh * ry + ch * sd, c.y + 0.25, c.z + ch * ry - sh * sd, sh * c.v * 0.3, ch * c.v * 0.3);
      }
    }
  }
}

/* ---------------- 시작 ---------------- */
async function boot() {
  try {
    $('loadMsg').textContent = '차를 만드는 중…';
    await Promise.all([loadCarModel('models/f1car.glb?v=' + VERSION, S.quality), loadPlayerModel('models/player_car.glb?v=' + VERSION)]);
    $('loadMsg').textContent = '서킷을 만드는 중…';
    await loadCircuit(S.circuit);
    composer = makeComposer(renderer, scene, camera, S.quality); resize();
  } catch (e) { $('loadMsg').textContent = '서킷을 불러오지 못했어요. 새로고침해 주세요.'; console.error(e); return; }
  showcase();
  state = 'menu'; show('home');
  requestAnimationFrame(frame);
  checkVersion();
}
async function checkVersion() {
  try {
    const r = await fetch('version.json', { cache: 'no-store' }); const j = await r.json();
    if (j.v && j.v !== VERSION && !sessionStorage.getItem('fa-reload-' + j.v)) { sessionStorage.setItem('fa-reload-' + j.v, 1); location.reload(); }
  } catch {}
}
boot();

// 시험용
window.__fa = {
  get S() { return S; }, get me() { return me; }, get cars() { return cars; }, get TR() { return TR; }, get LINE() { return LINE; }, get G() { return groundFn; }, get PROF() { return PROF; }, get state() { return state; },
  // 화면 없이 빠르게 달려 보기: fn(me) → {steer, thr, brk}
  sim(sec, fn) {
    const h = 1 / 120; let t = 0;
    while (t < sec) {
      if (fn) { const o = fn(me); keys.ArrowUp = false; pedal.gas = o.thr ?? 0; pedal.brake = o.brk ?? 0; simSteer = o.steer ?? null; }
      step(h); t += h;
      if (state === 'result') break;
    }
    simSteer = null; pedal.gas = 0; pedal.brake = 0;
    for (const c of cars) poseCar(c, 0);
    return { t: raceT, laps: me.laps, prog: me.prog, pos: positions().indexOf(me) + 1, ai: cars.filter((c) => c.ai).map((c) => ({ n: c.name, laps: c.laps.map((x) => +x.toFixed(2)), prog: c.prog })) };
  },
  start(m = 'race') { mode = m; if (!S.nick) S.nick = '시험'; startSession(); },
  assistSteer: () => assistSteer(TR, LINE, me),
  show, view: (v) => { view = v; applyView(); },
};
