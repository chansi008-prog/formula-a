import { SEG } from './track.js?v=1.0.1';

// ---- 차 성능 (아케이드와 시뮬레이션 중간) ----
export const PH = {
  G: 9.81, MU: 1.9, DF: 0.0036,    // 그립 = MU*(G + DF*v²) : 저속 1.9g, 290km/h ≈ 6g
  POW: 700, ERS: 260,              // 출력/질량 (W/kg): 기본, ERS 추가
  CD: 0.00105, DRS: 0.78,          // 공기저항 a = CD*v², DRS 열면 ×0.78
  ROLL: 0.25, BRAKE_MAX: 58,
  GEARS: [0, 22.5, 33.5, 43, 52, 61, 70, 79.5, 100], // 각 단 최고 속도(m/s)
  RPM_LO: 4500, RPM_HI: 11800,
};
export const grip = (v, mu = 1) => PH.MU * mu * (PH.G + PH.DF * v * v);
export const gearOf = (v) => { let g = 1; while (g < 8 && v > PH.GEARS[g] * 0.97) g++; return g; };
export function rpmOf(v, g) { const hi = PH.GEARS[g], lo = g > 1 ? PH.GEARS[g - 1] * 0.97 : 0; const t = Math.max(0, Math.min(1.02, (v - lo * 0.75) / (hi - lo * 0.75))); return PH.RPM_LO + (PH.RPM_HI - PH.RPM_LO) * t; }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// ---- 레이싱 라인: 가장자리 안에서 곡률이 작아지도록 다듬은 옆 위치 ----
export function racingLine(tr, margin = 1.3) {
  const { N, P, R } = tr, lim = tr.HALF - margin;
  const lat = new Float32Array(N);
  const px = new Float32Array(N), pz = new Float32Array(N);
  const upd = () => { for (let i = 0; i < N; i++) { px[i] = P[i].x + R[i].x * lat[i]; pz[i] = P[i].z + R[i].z * lat[i]; } };
  for (const [k, it] of [[24, 120], [12, 160], [6, 200], [3, 200]]) {
    for (let n = 0; n < it; n++) {
      upd();
      for (let i = 0; i < N; i++) {
        const a = (i - k + N) % N, b = (i + k) % N;
        const mx = (px[a] + px[b]) / 2, mz = (pz[a] + pz[b]) / 2;
        const d = (mx - P[i].x) * R[i].x + (mz - P[i].z) * R[i].z;
        lat[i] = clamp(lat[i] + (d - lat[i]) * 0.5, -lim, lim);
      }
    }
  }
  upd();
  // 라인 곡률
  const curv = new Float32Array(N), head = new Float32Array(N);
  for (let i = 0; i < N; i++) { const b = (i + 1) % N; head[i] = Math.atan2(px[b] - px[i], pz[b] - pz[i]); }
  for (let i = 0; i < N; i++) {
    const k = 3; const d = wrapA(head[(i + k) % N] - head[(i - k + N) % N]);
    const len = Math.hypot(px[(i + k) % N] - px[(i - k + N) % N], pz[(i + k) % N] - pz[(i - k + N) % N]) || 1;
    curv[i] = -d / len;
  }
  { const c2 = curv.slice(); for (let i = 0; i < N; i++) { let s = 0; for (let k = -6; k <= 6; k++) s += c2[(i + k + N) % N]; curv[i] = s / 13; } }
  return { lat, curv, head, px, pz };
}

// ---- 속도표: 코너 최고 속도 → 뒤로(브레이크), 앞으로(가속) ----
export function speedProfile(tr, line, mu = 1, power = PH.POW) {
  const N = tr.N, v = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const k = Math.abs(line.curv[i]);
    const den = k - PH.MU * mu * PH.DF;
    v[i] = den <= 0 ? 95 : Math.min(95, Math.sqrt((PH.MU * mu * PH.G) / den));
  }
  for (let rep = 0; rep < 2; rep++) {
    for (let n = 0; n < N; n++) { // 뒤로: 감속 한계
      const i = (N - 1 - n + N * 2) % N, j = (i + 1) % N;
      const vb = Math.sqrt(v[j] * v[j] + 2 * Math.min(PH.BRAKE_MAX, grip(v[j], mu) * 0.95) * SEG);
      if (vb < v[i]) v[i] = vb;
    }
    for (let i = 0; i < N; i++) { // 앞으로: 가속 한계
      const j = (i + 1) % N, vi = Math.max(v[i], 3);
      const a = Math.max(0, Math.min(grip(vi, mu) * 0.62, power / vi) - PH.CD * vi * vi);
      const vf = Math.sqrt(vi * vi + 2 * a * SEG);
      if (vf < v[j]) v[j] = vf;
    }
  }
  return v;
}

export function newCar(o) {
  return Object.assign({
    x: 0, z: 0, y: 0, h: 0, v: 0, idx: 0, lat: 0, s: 0, prog: 0, steer: 0, thr: 0, brk: 0, gear: 1, rpm: 4500,
    latG: 0, lonG: 0, slide: 0, curb: 0, off: 0, wallHit: 0, drsOpen: false, ers: 1, boost: false,
    lap: 0, lapStart: 0, laps: [], sectors: [], curSec: [], best: null, done: false, finishT: null, started: false, spin: 0, yawVis: 0,
  }, o);
}

// 트랙에서 가장 가까운 점 찾기 (지난 위치 근처만)
export function locate(tr, c) {
  const { N, P, R } = tr;
  let best = Infinity, bi = c.idx;
  for (let d = -30; d <= 30; d++) { const i = (c.idx + d + N) % N; const dx = P[i].x - c.x, dz = P[i].z - c.z, dd = dx * dx + dz * dz; if (dd < best) { best = dd; bi = i; } }
  if (best > 40 * 40) for (let i = 0; i < N; i++) { const dx = P[i].x - c.x, dz = P[i].z - c.z, dd = dx * dx + dz * dz; if (dd < best) { best = dd; bi = i; } }
  const prev = c.idx; c.idx = bi;
  // 다음 점까지 비율
  const j = (bi + 1) % N, tx = P[j].x - P[bi].x, tz = P[j].z - P[bi].z;
  const f = clamp(((c.x - P[bi].x) * tx + (c.z - P[bi].z) * tz) / (SEG * SEG), -0.5, 1);
  c.lat = (c.x - P[bi].x) * R[bi].x + (c.z - P[bi].z) * R[bi].z;
  c.y = P[bi].y + (P[j].y - P[bi].y) * Math.max(0, f);
  let di = bi - prev; if (di > N / 2) di -= N; if (di < -N / 2) di += N;
  c.prog += di;
  c.s = bi + f;
  return di;
}

// 노면: 0 도로, 1 연석, 2 갓길
export function surface(tr, c) { const a = Math.abs(c.lat); return a < tr.HALF ? 0 : a < tr.HALF + tr.CURB ? 1 : 2; }

/**
 * 플레이어 차 물리 (평면 위 자전거 모형을 단순화)
 * inp: {steer -1..1, thr 0..1, brk 0..1, ers bool, drs bool}
 */
export function stepPlayer(tr, c, inp, dt, env) {
  const surf = surface(tr, c);
  const mu = surf === 0 ? 1 : surf === 1 ? 0.93 : 0.7;
  const gr = grip(c.v, mu);
  c.curb = surf === 1 ? 1 : 0; c.off = surf === 2 ? 1 : 0;
  // 변속
  const prevG = c.gear;
  if (env.manual) { c.gear = clamp(c.gear, 1, 8); } else c.gear = gearOf(c.v);
  c.rpm = rpmOf(c.v, c.gear);
  if (c.gear !== prevG) env.onShift?.(c.gear > prevG);
  // 세로 힘
  const boost = inp.ers && c.ers > 0 && inp.thr > 0.2;
  c.boost = boost;
  if (boost) c.ers = Math.max(0, c.ers - dt / 8); // ERS: 가득 차 있으면 8초
  let power = PH.POW + (boost ? PH.ERS : 0);
  let gearK = 1;
  if (env.manual) { const r = c.rpm; gearK = r < 6500 ? 0.45 + (r - PH.RPM_LO) / 4000 : r >= PH.RPM_HI * 0.995 ? 0 : 1; }
  const vv = Math.max(c.v, 4);
  // 앞뒤로 쓸 수 있는 그립 (옆으로 쓴 만큼 줄어듦)
  const latUse = Math.min(1, Math.abs(c.latG) / gr);
  const lonMax = gr * Math.sqrt(Math.max(0.08, 1 - latUse * latUse));
  let a = inp.thr * Math.min(lonMax * 0.62, (power / vv) * gearK);
  c.drsOpen = !!(inp.drs && tr.drs[c.idx] && inp.brk < 0.05);
  let drag = PH.CD * c.v * c.v * (c.drsOpen ? PH.DRS : 1) * (env.slip || 1);
  if (surf === 2) drag += 0.35 * c.v + 2;
  a -= drag + PH.ROLL;
  const brakeA = inp.brk * Math.min(PH.BRAKE_MAX, lonMax);
  a -= brakeA;
  if (inp.brk > 0.1 && !boost) c.ers = Math.min(1, c.ers + dt * 0.05 * inp.brk * (c.v / 50)); // 브레이크로 충전
  if (inp.thr < 0.05 && inp.brk < 0.05) c.ers = Math.min(1, c.ers + dt * 0.012);
  // 조향 → 원하는 곡률 (빠를수록 핸들 각이 작게)
  const kMax = Math.min(1 / 6.5, (1.18 * gr) / Math.max(1, c.v * c.v));
  const want = inp.steer * kMax * (c.v < 12 ? 1 : 1);
  const kGrip = gr / Math.max(1, c.v * c.v);
  let k = want;
  let slide = 0;
  if (Math.abs(want) > kGrip) { slide = (Math.abs(want) - kGrip) / kGrip; k = Math.sign(want) * kGrip * (1 + Math.min(0.06, slide * 0.05)); }
  c.slide += (Math.min(1.5, slide + (brakeA > lonMax * 0.97 && c.v > 15 ? 0.4 : 0)) - c.slide) * Math.min(1, dt * 10);
  a -= Math.min(1.5, slide) * 6; // 미끄러지면 속도 깎임
  c.v = Math.max(0, c.v + a * dt);
  if (c.v < 0.05 && inp.thr < 0.05) c.v = 0;
  const yawRate = -k * c.v;
  c.h += yawRate * dt;
  c.latG = k * c.v * c.v;
  c.lonG = a;
  c.yawVis += ((slide > 0 ? -Math.sign(want) * Math.min(0.12, slide * 0.08) : 0) - c.yawVis) * Math.min(1, dt * 5);
  c.x += Math.sin(c.h) * c.v * dt; c.z += Math.cos(c.h) * c.v * dt;
  const di = locate(tr, c);
  // 방호벽
  const lim = tr.WALL - 0.95;
  c.wallHit = 0;
  if (Math.abs(c.lat) > lim) {
    const s = Math.sign(c.lat), over = Math.abs(c.lat) - lim;
    const R = tr.R[c.idx];
    c.x -= R.x * over * s; c.z -= R.z * over * s; c.lat = lim * s;
    // 벽 쪽으로 향하는 성분 제거 + 긁힘 감속
    const th = tr.hd[c.idx];
    const rel = wrapA(c.h - th);
    const into = Math.sin(rel) * -s; // 벽을 향하는 정도
    if (into > 0) { c.h = th - rel * 0.35; c.wallHit = into * c.v; c.v *= 1 - Math.min(0.6, into * 0.9); }
    c.v *= 1 - dt * 0.8;
  }
  return di;
}

/* ---------------- AI ---------------- */
export function aiBrain(skill, prof) { return { skill, prof, laneOff: 0, laneT: 0, think: Math.random() * 0.3, mistake: 0 }; }

// AI는 트랙 위 거리(s)와 옆 위치(lat)로 움직인다
export function stepAI(tr, line, c, dt, cars, raceT) {
  const B = c.ai, N = tr.N;
  const i = Math.floor(c.s) % N;
  // 앞을 내다보고 목표 속도
  let tv = 999;
  for (let k = 0; k < 4; k++) tv = Math.min(tv, B.prof[(i + k) % N]);
  if (B.mistake > 0) { B.mistake -= dt; tv *= 0.9; }
  // 앞 차 피하기
  let block = null, bd = 1e9;
  for (const o of cars) {
    if (o === c || o.done && o.finishT != null && false) continue;
    let ds = o.s - c.s; if (ds < -N / 2) ds += N; if (ds > N / 2) ds -= N;
    const dm = ds * SEG;
    if (dm > 0 && dm < 26 && Math.abs(o.lat - c.lat) < 2.4 && dm < bd) { bd = dm; block = o; }
  }
  const lineLat = line.lat[i];
  B.think -= dt;
  if (block && B.think <= 0) {
    B.think = 0.4 + Math.random() * 0.4;
    if (block.v < c.v + 2) {
      // 비어 있는 쪽으로 차선 바꾸기
      const lim = tr.HALF - 1.2;
      const opts = [block.lat - 2.6, block.lat + 2.6].filter((l) => Math.abs(l) <= lim);
      let pick = null;
      for (const l of opts.sort((a, b) => Math.abs(a - c.lat) - Math.abs(b - c.lat))) {
        if (!cars.some((o) => o !== c && o !== block && Math.abs(o.lat - l) < 2.0 && Math.abs(((o.s - c.s + N * 1.5) % N) - N / 2) * SEG < 9)) { pick = l; break; }
      }
      if (pick != null) { B.laneOff = pick - lineLat; B.laneT = 2.5; }
    }
  }
  if (block && bd < 14 && Math.abs(block.lat - c.lat) < 2.0) tv = Math.min(tv, block.v - (bd < 7 ? 3 : 0.5));
  B.laneT -= dt;
  if (B.laneT <= 0) B.laneOff *= Math.pow(0.4, dt);
  const targetLat = clamp(lineLat + B.laneOff, -(tr.HALF - 1.0), tr.HALF - 1.0);
  // 옆 이동은 속도에 맞춰 제한
  const maxLatV = 1.5 + c.v * 0.06;
  c.lat += clamp(targetLat - c.lat, -maxLatV * dt, maxLatV * dt);
  // 가속/감속
  const vv = Math.max(c.v, 4);
  const slip = c.slipK || 1;
  const drsOn = tr.drs[i] && c.drsOk;
  const amax = Math.max(0, Math.min(grip(c.v) * 0.62, PH.POW / vv) - PH.CD * c.v * c.v * slip * (drsOn ? PH.DRS : 1) - PH.ROLL);
  if (c.v < tv) c.v = Math.min(tv, c.v + amax * dt);
  else c.v = Math.max(tv, c.v - Math.min(PH.BRAKE_MAX, grip(c.v)) * 0.95 * dt);
  c.thr = c.v < tv - 0.5 ? 1 : 0; c.brk = c.v > tv + 0.5 ? 1 : 0;
  c.drsOpen = !!drsOn && c.thr > 0;
  c.gear = gearOf(c.v); c.rpm = rpmOf(c.v, c.gear);
  const prevI = i;
  c.s = (c.s + (c.v * dt) / SEG) % N;
  const ni = Math.floor(c.s) % N, f = c.s - Math.floor(c.s), nj = (ni + 1) % N;
  const P = tr.P, R = tr.R;
  const bx = P[ni].x + (P[nj].x - P[ni].x) * f, bz = P[ni].z + (P[nj].z - P[ni].z) * f;
  const ox = c.x, oz = c.z;
  c.x = bx + R[ni].x * c.lat; c.z = bz + R[ni].z * c.lat; c.y = P[ni].y + (P[nj].y - P[ni].y) * f;
  const dx = c.x - ox, dz = c.z - oz;
  if (dx * dx + dz * dz > 1e-6) c.h = Math.atan2(dx, dz);
  c.latG = line.curv[ni] * c.v * c.v;
  let di = ni - prevI; if (di < -N / 2) di += N;
  c.prog += di; c.idx = ni;
  return di;
}

// 차끼리 부딪힘: 차 한 대를 앞·가운데·뒤 원 3개(반지름 0.98m)로 보고 실제 위치에서 겹침을 밀어냄
const CR = 0.98, COFF = [2.05, 0.3, -1.5];
function circles(c) { const sx = Math.sin(c.h), cz = Math.cos(c.h); return COFF.map((o) => [c.x + sx * o, c.z + cz * o]); }
function shift(tr, c, dx, dz) { // 월드 좌표로 밀기
  if (c.player) { c.x += dx; c.z += dz; return; }
  const N = tr.N, i = Math.floor(c.s) % N, T = tr.T[i], R = tr.R[i];
  c.s = (((c.s + (dx * T.x + dz * T.z) / SEG) % N) + N) % N;
  const dl = dx * R.x + dz * R.z;
  c.lat = clamp(c.lat + dl, -(tr.WALL - 1), tr.WALL - 1);
  if (c.ai) { c.ai.laneOff += dl; c.ai.laneT = Math.max(c.ai.laneT, 0.8); }
  placeAI(tr, c);
}
function placeAI(tr, c) {
  const N = tr.N, ni = Math.floor(c.s) % N, f = c.s - Math.floor(c.s), nj = (ni + 1) % N, P = tr.P, R = tr.R;
  c.x = P[ni].x + (P[nj].x - P[ni].x) * f + R[ni].x * c.lat; c.z = P[ni].z + (P[nj].z - P[ni].z) * f + R[ni].z * c.lat;
}
export function collide(tr, cars, onHit) {
  for (let pass = 0; pass < 3; pass++) {
    let any = false;
    for (let a = 0; a < cars.length; a++) for (let b = a + 1; b < cars.length; b++) {
      const A = cars[a], B = cars[b];
      if ((A.x - B.x) ** 2 + (A.z - B.z) ** 2 > 7 * 7) continue;
      const ca = circles(A), cb = circles(B);
      let pen = 0, nx = 0, nz = 0;
      for (const p of ca) for (const q of cb) {
        const dx = q[0] - p[0], dz = q[1] - p[1], d = Math.hypot(dx, dz), o = 2 * CR - d;
        if (o > pen) { pen = o; if (d > 1e-4) { nx = dx / d; nz = dz / d; } else { nx = Math.sin(A.h + Math.PI / 2); nz = Math.cos(A.h + Math.PI / 2); } }
      }
      if (pen <= 0) continue;
      any = true;
      const m = pen / 2 + 0.005;
      shift(tr, A, -nx * m, -nz * m); shift(tr, B, nx * m, nz * m);
      if (pass > 0) continue;
      // 속도: 맞닿는 방향 성분만 주고받기 (질량 같음, 조금 튕김)
      const vax = Math.sin(A.h) * A.v, vaz = Math.cos(A.h) * A.v, vbx = Math.sin(B.h) * B.v, vbz = Math.cos(B.h) * B.v;
      const close = (vax - vbx) * nx + (vaz - vbz) * nz;
      if (close > 0) {
        const j = close * 0.6;
        const na = [vax - nx * j, vaz - nz * j], nb = [vbx + nx * j, vbz + nz * j];
        A.v = Math.max(0, na[0] * Math.sin(A.h) + na[1] * Math.cos(A.h));
        B.v = Math.max(0, nb[0] * Math.sin(B.h) + nb[1] * Math.cos(B.h));
        onHit?.(A, B, close);
      }
    }
    if (!any) break;
  }
  for (const c of cars) if (c.player) { /* 플레이어는 다음 단계에서 locate 로 다시 맞춤 */ }
}

// 슬립스트림: 바로 앞 5~45m, 옆 2.5m 이내 차가 있으면 공기저항 감소
export function slipstream(tr, c, cars) {
  const N = tr.N; let best = 1;
  for (const o of cars) {
    if (o === c) continue;
    let ds = (o.s - c.s) * SEG; if (ds < 0) ds += N * SEG;
    if (ds > 5 && ds < 45 && Math.abs(o.lat - c.lat) < 2.5) best = Math.min(best, 1 - 0.32 * (1 - ds / 45));
  }
  return best;
}

// 조향 보조: 레이싱 라인을 따라가는 조향 값
export function assistSteer(tr, line, c) {
  const N = tr.N, look = Math.max(6, Math.round((c.v * 0.55) / SEG) + 4);
  const j = (c.idx + look) % N;
  const tx = line.px[j], tz = line.pz[j];
  const want = Math.atan2(tx - c.x, tz - c.z);
  const err = wrapA(want - c.h);
  const dist = Math.hypot(tx - c.x, tz - c.z) || 1;
  const k = (2 * Math.sin(-err)) / dist; // 순수 추종
  const gr = grip(c.v);
  const kMax = Math.min(1 / 6.5, (1.18 * gr) / Math.max(1, c.v * c.v));
  return clamp(k / kMax, -1, 1);
}
