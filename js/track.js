import * as THREE from 'three';

// 서킷 설정. 거리 값(d)은 GeoJSON 선을 따라 잰 미터(데이터 첫 점 = 0).
export const CIRCUITS = {
  monaco: {
    id: 'monaco', file: 'data/mc-1929.geojson', name: '몬테카를로 시가지 서킷', short: '모나코', country: '모나코',
    start: 2450, half: 5.3, gap: 2.1, sea: [[-230, 78], [-17, 19], [161, -33], [300, -111], [395, -250], [419, -439], [472, -528], [850, -528], [850, 961], [-261, 961], [-237, 383], [-241, 183]],
    elev: [[0, 43], [120, 39], [300, 28], [480, 11], [600, 8], [1000, 5], [1250, 3], [1450, 3], [1650, 2], [2000, 3], [2100, 4], [2450, 5], [2650, 6], [2750, 9], [2950, 25], [3150, 39], [3250, 43]],
    tunnel: [575, 1000], drs: [[2160, 2600]], pit: [2160, 2600], stands: [[2250, 2440, -1], [1520, 1700, -1], [2700, 2780, 1]],
    hills: 0.32, sky: ['#7fb4e6', '#dcecf7'], ground: '#8f8a7e',
  },
};

export const SEG = 2; // 트랙 점 간격(m)

const lerp = (a, b, t) => a + (b - a) * t;

function project(coords) {
  let c = coords.slice();
  const a = c[0], b = c[c.length - 1];
  if (Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9) c.pop();
  const la0 = c.reduce((s, p) => s + p[1], 0) / c.length, lo0 = c.reduce((s, p) => s + p[0], 0) / c.length;
  const kx = 111320 * Math.cos((la0 * Math.PI) / 180), kz = 110540;
  return c.map((p) => new THREE.Vector2((p[0] - lo0) * kx, -(p[1] - la0) * kz));
}

function cyclicInterp(table, L, d) { // table [[d,h]...] 고리형 보간
  d = ((d % L) + L) % L;
  const n = table.length;
  for (let i = 0; i < n; i++) {
    const [d0, h0] = table[i], [d1r, h1] = table[(i + 1) % n];
    const d1 = i + 1 < n ? d1r : d1r + L;
    let dd = d; if (dd < d0) dd += L;
    if (dd >= d0 && dd <= d1) { const t = (dd - d0) / (d1 - d0); return lerp(h0, h1, t * t * (3 - 2 * t)); }
  }
  return table[0][1];
}

export function pointInPoly(x, z, poly) {
  let ins = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ins = !ins;
  }
  return ins;
}

// 트랙 중심선 데이터: P(위치, y=높이), T(진행 방향), R(오른쪽), K(곡률), N, L
export function buildTrackData(geo, cfg) {
  const raw = project(geo.features[0].geometry.coordinates);
  let rawL = 0; const rawD = [0];
  for (let i = 0; i < raw.length; i++) { rawL += raw[i].distanceTo(raw[(i + 1) % raw.length]); rawD.push(rawL); }
  const curve = new THREE.CatmullRomCurve3(raw.map((p) => new THREE.Vector3(p.x, 0, p.y)), true, 'centripetal');
  const L0 = curve.getLength();
  const N = Math.round(L0 / SEG);
  const pts0 = curve.getSpacedPoints(N).slice(0, N);
  // 데이터 거리 → 곡선 비율: 원본 꼭짓점 i 의 비율을 곡선 위 가장 가까운 점으로 맞추는 대신 길이 비율로 근사
  const fracOfRaw = (d) => d / rawL;
  const startI = Math.round(fracOfRaw(cfg.start) * N) % N;
  const idxOfRaw = (d) => ((Math.round(fracOfRaw(d) * N) - startI) % N + N) % N;
  const P = [], T = [], R = [], K = new Float32Array(N), H = new Float32Array(N);
  for (let i = 0; i < N; i++) P.push(pts0[(i + startI) % N].clone());
  // 데이터 꼭짓점의 날카로운 꺾임을 부드럽게 (±8m 이동 평균 3번)
  for (let pass = 0; pass < 3; pass++) {
    const qx = P.map((p) => p.x), qz = P.map((p) => p.z);
    for (let i = 0; i < N; i++) { let sx = 0, sz = 0; for (let k = -4; k <= 4; k++) { const j = (i + k + N) % N; sx += qx[j]; sz += qz[j]; } P[i].x = sx / 9; P[i].z = sz / 9; }
  }
  // 높이 (데이터 거리 기준 표 → 부드럽게)
  for (let i = 0; i < N; i++) { const d = (((i + startI) % N) / N) * rawL; H[i] = cyclicInterp(cfg.elev, rawL, d); }
  for (let pass = 0; pass < 3; pass++) { const h2 = H.slice(); for (let i = 0; i < N; i++) { let s = 0; for (let k = -15; k <= 15; k++) s += h2[(i + k + N) % N]; H[i] = s / 31; } }
  for (let i = 0; i < N; i++) P[i].y = H[i];
  for (let i = 0; i < N; i++) {
    const a = P[(i - 1 + N) % N], b = P[(i + 1) % N];
    const t = new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize();
    T.push(t); R.push(new THREE.Vector3(-t.z, 0, t.x));
  }
  const hd = T.map((t) => Math.atan2(t.x, t.z));
  for (let i = 0; i < N; i++) {
    const k = 4; let d = hd[(i + k) % N] - hd[(i - k + N) % N];
    d = Math.atan2(Math.sin(d), Math.cos(d));
    K[i] = -d / (2 * k * SEG); // + = 오른쪽으로 굽음
  }
  const inRange = (i, [a, b]) => { const ia = idxOfRaw(a), ib = idxOfRaw(b); return ia <= ib ? i >= ia && i <= ib : i >= ia || i <= ib; };
  const tunnel = new Uint8Array(N), drs = new Uint8Array(N), pit = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (cfg.tunnel && inRange(i, cfg.tunnel)) tunnel[i] = 1;
    for (const z of cfg.drs || []) if (inRange(i, z)) drs[i] = 1;
    if (cfg.pit && inRange(i, cfg.pit)) pit[i] = 1;
  }
  const WALL = cfg.half + 1.0 + cfg.gap;
  return { cfg, N, L: N * SEG, P, T, R, K, H, hd, tunnel, drs, pit, idxOfRaw, inRange, HALF: cfg.half, CURB: 1.0, WALL };
}

/* ---------------- 텍스처 ---------------- */
function canvasTex(w, h, draw, rep = [1, 1]) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function speckle(g, w, h, base, amp, n) {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) { const v = (Math.random() * 2 - 1) * amp; g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2); }
}
const roadTex = () => canvasTex(256, 512, (g, w, h) => {
  speckle(g, w, h, '#3c3d40', 0.16, 9000);
  // 바퀴 자국(레이싱 라인 고무)
  g.fillStyle = 'rgba(0,0,0,.10)'; g.fillRect(w * 0.3, 0, w * 0.12, h); g.fillRect(w * 0.58, 0, w * 0.12, h);
  g.fillStyle = '#e9e9e9'; g.fillRect(4, 0, 6, h); g.fillRect(w - 10, 0, 6, h); // 가장자리 흰 선
});
const curbTex = () => canvasTex(64, 128, (g, w, h) => { g.fillStyle = '#d42020'; g.fillRect(0, 0, w, h / 2); g.fillStyle = '#f2f2f2'; g.fillRect(0, h / 2, w, h / 2); g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(0, 0, 6, h); });
const paveTex = () => canvasTex(128, 128, (g, w, h) => { speckle(g, w, h, '#77767a', 0.12, 2500); });
const BOARDS = ['FORMULA A', '제철한입', '깨방', '런닥', '오늘의 밥', '윷판', 'PICK RACING', '조선 수비대'];
const BOARD_COL = [['#0e2c6b', '#fff'], ['#f4f4f4', '#d0141c'], ['#c8102e', '#fff'], ['#111', '#ffd400'], ['#f4f4f4', '#0e2c6b'], ['#0f7a3d', '#fff']];
const wallTex = () => canvasTex(1024, 64, (g, w, h) => {
  for (let k = 0; k < 8; k++) {
    const [bg, fg] = BOARD_COL[k % BOARD_COL.length];
    g.fillStyle = bg; g.fillRect(k * 128, 0, 128, h);
    g.fillStyle = fg; g.font = 'bold 22px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(BOARDS[k], k * 128 + 64, h / 2 + 2);
    g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(k * 128, 0, 2, h);
  }
});
const fenceTex = () => { const t = canvasTex(64, 64, (g, w, h) => { g.clearRect(0, 0, w, h); g.strokeStyle = 'rgba(70,72,76,.95)'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 0); g.lineTo(w, h); g.moveTo(w, 0); g.lineTo(0, h); g.stroke(); }); return t; };
const windowTex = () => canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(0,0,0,.08)'; g.fillRect(0, h * .78, w, h * .22);
  g.fillStyle = '#3b4e66'; g.fillRect(w * .2, h * .18, w * .6, h * .52);
  g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(w * .2, h * .18, w * .6, h * .1);
  g.fillStyle = 'rgba(80,60,40,.35)'; g.fillRect(w * .14, h * .70, w * .72, h * .06); // 발코니
});
const crowdTex = () => canvasTex(256, 128, (g, w, h) => {
  g.fillStyle = '#3a3d44'; g.fillRect(0, 0, w, h);
  const cols = ['#e53935', '#fdd835', '#1e88e5', '#ffffff', '#43a047', '#fb8c00', '#8e24aa', '#f06292'];
  for (let r = 0; r < 8; r++) for (let x = 0; x < 32; x++) { g.fillStyle = cols[(Math.random() * cols.length) | 0]; g.fillRect(x * 8 + 2, r * 16 + 4, 5, 6); g.fillStyle = '#e0b48c'; g.fillRect(x * 8 + 3, r * 16, 3, 4); }
});

/* ---------------- 메시 도우미 ---------------- */
class GeoBuf {
  constructor() { this.pos = []; this.uv = []; this.col = []; this.idx = []; this.n = 0; }
  quad(a, b, c, d, uva, uvb, uvc, uvd, col) { // a-b-c-d 반시계 (바깥에서 볼 때)
    const base = this.n;
    for (const [p, u] of [[a, uva], [b, uvb], [c, uvc], [d, uvd]]) { this.pos.push(p.x, p.y, p.z); this.uv.push(u[0], u[1]); if (col) this.col.push(col[0], col[1], col[2]); this.n++; }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.col.length) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx); g.computeVertexNormals();
    return g;
  }
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// 트랙 i 에서 옆으로 lat 만큼, 높이 dy
function at(tr, i, lat, dy = 0) { i = ((i % tr.N) + tr.N) % tr.N; const p = tr.P[i], r = tr.R[i]; return V(p.x + r.x * lat, p.y + dy, p.z + r.z * lat); }

// 땅 높이 (트랙에서 먼 곳은 언덕, 바다는 아래)
export function makeGroundFn(tr) {
  const cfg = tr.cfg, step = 4, pts = [];
  for (let i = 0; i < tr.N; i += step) pts.push(i);
  return (x, z) => {
    const near = tr.WALL + 18;
    // 가장 가까운 길 + 근처 모든 길 중 가장 낮은 높이 기준 (높이가 다른 길이 나란히 지나는 헤어핀에서 땅이 아래 길을 덮지 않도록)
    let best = 1e12, bi = 0, low = 1e9;
    for (const i of pts) {
      const dx = tr.P[i].x - x, dz = tr.P[i].z - z, d2 = dx * dx + dz * dz;
      if (d2 < best) { best = d2; bi = i; }
      if (d2 < 160 * 160) { const d = Math.sqrt(d2); low = Math.min(low, tr.P[i].y - 1.5 + Math.max(0, d - near) * cfg.hills); }
    }
    const d = Math.sqrt(best);
    const sea = cfg.sea && pointInPoly(x, z, cfg.sea);
    const base = Math.min(tr.P[bi].y - 1.5, low);
    if (sea) return { h: d < near ? base : Math.max(-6, base - (d - near) * 0.8), d, sea: d > tr.WALL + 10, bi };
    return { h: Math.min(low, tr.P[bi].y - 1.5 + Math.max(0, d - near) * cfg.hills), d, sea: false, bi };
  };
}

export function buildTrackMeshes(tr, quality) {
  const grp = new THREE.Group();
  const { N, HALF, CURB, WALL, cfg } = tr;
  // 도로
  {
    const b = new GeoBuf();
    for (let i = 0; i < N; i++) {
      const j = i + 1, v0 = (i * 2) / 12, v1 = (j * 2) / 12;
      b.quad(at(tr, i, -HALF), at(tr, j, -HALF), at(tr, j, HALF), at(tr, i, HALF), [0, v0], [0, v1], [1, v1], [1, v0]);
    }
    const m = new THREE.Mesh(b.geo(), new THREE.MeshLambertMaterial({ map: roadTex(), side: THREE.DoubleSide }));
    grp.add(m);
  }
  // 연석: 굽은 곳만 (빨강/흰색), 곧은 곳은 회색 포장
  {
    const bc = new GeoBuf(), bp = new GeoBuf();
    for (let i = 0; i < N; i++) {
      const j = i + 1;
      let kmax = 0; for (let k = -6; k <= 6; k++) kmax = Math.max(kmax, Math.abs(tr.K[(i + k + N) % N]));
      const curb = kmax > 1 / 140;
      for (const s of [-1, 1]) {
        const a0 = HALF * s, a1 = (HALF + CURB) * s;
        const [l0, l1] = s < 0 ? [a1, a0] : [a0, a1];
        const h0 = s < 0 ? 0.06 : 0.0, h1 = s < 0 ? 0.0 : 0.06;
        if (curb) bc.quad(at(tr, i, l0, h0), at(tr, j, l0, h0), at(tr, j, l1, h1), at(tr, i, l1, h1), [0, i / 2], [0, j / 2], [1, j / 2], [1, i / 2]);
        else bp.quad(at(tr, i, l0), at(tr, j, l0), at(tr, j, l1), at(tr, i, l1), [0, i / 4], [0, j / 4], [1, j / 4], [1, i / 4]);
        // 벽까지의 갓길
        const c0 = (HALF + CURB) * s, c1 = WALL * s;
        const [m0, m1] = s < 0 ? [c1, c0] : [c0, c1];
        bp.quad(at(tr, i, m0, 0.02), at(tr, j, m0, 0.02), at(tr, j, m1, 0.02), at(tr, i, m1, 0.02), [0, i / 4], [0, j / 4], [1, j / 4], [1, i / 4]);
      }
    }
    grp.add(new THREE.Mesh(bc.geo(), new THREE.MeshLambertMaterial({ map: curbTex(), side: THREE.DoubleSide })));
    grp.add(new THREE.Mesh(bp.geo(), new THREE.MeshLambertMaterial({ map: paveTex(), side: THREE.DoubleSide })));
  }
  // 방호벽 (광고판) + 철망
  {
    const bw = new GeoBuf(), bt = new GeoBuf(), bf = new GeoBuf();
    const HW = 1.05, TH = 0.35;
    for (let i = 0; i < N; i++) {
      const j = i + 1;
      for (const s of [-1, 1]) {
        if (s > 0 && tr.pit[i] && tr.pit[j % N]) { /* 피트 쪽은 낮은 피트 담장 */ }
        const w0 = WALL * s, w1 = (WALL + TH) * s;
        const u0 = (i * 2) / 16, u1 = (j * 2) / 16;
        // 트랙 쪽 면
        if (s > 0) bw.quad(at(tr, i, w0, 0), at(tr, j, w0, 0), at(tr, j, w0, HW), at(tr, i, w0, HW), [-u0, 0], [-u1, 0], [-u1, 1], [-u0, 1]);
        else bw.quad(at(tr, j, w0, 0), at(tr, i, w0, 0), at(tr, i, w0, HW), at(tr, j, w0, HW), [u1, 0], [u0, 0], [u0, 1], [u1, 1]);
        // 윗면
        bt.quad(at(tr, i, w0, HW), at(tr, j, w0, HW), at(tr, j, w1, HW), at(tr, i, w1, HW), [0, 0], [0, 1], [1, 1], [1, 0]);
        // 철망 (터널 안 제외)
        if (!tr.tunnel[i] && quality > 0) {
          const f0 = i * 2 / 1.2, f1 = j * 2 / 1.2;
          bf.quad(at(tr, i, w0 + 0.15 * s, HW), at(tr, j, w0 + 0.15 * s, HW), at(tr, j, w0 + 0.35 * s, HW + 3.2), at(tr, i, w0 + 0.35 * s, HW + 3.2), [f0, 0], [f1, 0], [f1, 2.6], [f0, 2.6]);
        }
      }
    }
    const wt = wallTex();
    grp.add(new THREE.Mesh(bw.geo(), new THREE.MeshLambertMaterial({ map: wt, side: THREE.DoubleSide })));
    grp.add(new THREE.Mesh(bt.geo(), new THREE.MeshLambertMaterial({ color: '#b9bcc2', side: THREE.DoubleSide })));
    if (bf.n) {
      const ft = fenceTex();
      grp.add(new THREE.Mesh(bf.geo(), new THREE.MeshBasicMaterial({ map: ft, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, depthWrite: false, opacity: 0.85 })));
    }
  }
  // 출발선 + 그리드
  {
    const ck = canvasTex(64, 16, (g) => { for (let x = 0; x < 16; x++) for (let y = 0; y < 4; y++) { g.fillStyle = (x + y) % 2 ? '#111' : '#f5f5f5'; g.fillRect(x * 4, y * 4, 4, 4); } });
    const b = new GeoBuf();
    b.quad(at(tr, 0, -HALF, 0.015), at(tr, 0, HALF, 0.015), at(tr, 1, HALF, 0.015), at(tr, 1, -HALF, 0.015), [0, 0], [1, 0], [1, 1], [0, 1]);
    grp.add(new THREE.Mesh(b.geo(), new THREE.MeshBasicMaterial({ map: ck, side: THREE.DoubleSide })));
    const gb = new GeoBuf();
    for (let k = 0; k < 10; k++) {
      const { idx, lat } = gridSlot(tr, k);
      const l0 = lat - 1.1, l1 = lat + 1.1;
      gb.quad(at(tr, idx + 3, l0, 0.016), at(tr, idx + 3, l1, 0.016), at(tr, idx + 3, l1, 0.016).add(tr.T[idx].clone().multiplyScalar(0.25)), at(tr, idx + 3, l0, 0.016).add(tr.T[idx].clone().multiplyScalar(0.25)), [0, 0], [1, 0], [1, 1], [0, 1]);
    }
    grp.add(new THREE.Mesh(gb.geo(), new THREE.MeshBasicMaterial({ color: '#f0f0f0', side: THREE.DoubleSide })));
  }
  // 터널
  if (cfg.tunnel) {
    const b = new GeoBuf(), bl = new GeoBuf(), TH = 6.2;
    for (let i = 0; i < N; i++) {
      if (!tr.tunnel[i]) continue;
      const j = i + 1;
      b.quad(at(tr, i, WALL + 0.4, TH), at(tr, j, WALL + 0.4, TH), at(tr, j, -WALL - 0.4, TH), at(tr, i, -WALL - 0.4, TH), [0, 0], [0, 1], [1, 1], [1, 0]);
      b.quad(at(tr, i, WALL + 0.4, TH + 1.6), at(tr, i, -WALL - 0.4, TH + 1.6), at(tr, j, -WALL - 0.4, TH + 1.6), at(tr, j, WALL + 0.4, TH + 1.6), [0, 0], [0, 1], [1, 1], [1, 0]);
      for (const s of [-1, 1]) {
        const w = (WALL + 0.05) * s;
        if (s > 0) b.quad(at(tr, i, w, 1.0), at(tr, j, w, 1.0), at(tr, j, w, TH), at(tr, i, w, TH), [0, 0], [1, 0], [1, 1], [0, 1]);
        else b.quad(at(tr, j, w, 1.0), at(tr, i, w, 1.0), at(tr, i, w, TH), at(tr, j, w, TH), [0, 0], [1, 0], [1, 1], [0, 1]);
        if (i % 6 < 3) { const l = (WALL - 0.6) * s, l2 = (WALL - 1.3) * s; bl.quad(at(tr, i, l, TH - 0.05), at(tr, i, l2, TH - 0.05), at(tr, j, l2, TH - 0.05), at(tr, j, l, TH - 0.05), [0, 0], [0, 1], [1, 1], [1, 0]); }
      }
    }
    const tm = new THREE.MeshLambertMaterial({ color: '#8a8478', side: THREE.DoubleSide });
    grp.add(new THREE.Mesh(b.geo(), tm));
    grp.add(new THREE.Mesh(bl.geo(), new THREE.MeshBasicMaterial({ color: '#ffd9a0', side: THREE.DoubleSide })));
  }
  return grp;
}

export function gridSlot(tr, k) { // k = 0 폴 포지션
  const back = 6 + k * 8; // 8m 간격
  const idx = ((-Math.round(back / SEG)) % tr.N + tr.N) % tr.N;
  const lat = (k % 2 === 0 ? -1 : 1) * Math.min(2.3, tr.HALF - 1.6);
  return { idx, lat };
}

/* ---------------- 주변 풍경: 땅, 바다, 건물, 관중석, 피트 ---------------- */
export function buildScenery(tr, ground, quality) {
  const grp = new THREE.Group();
  const { cfg, N, WALL } = tr;
  // 경계 상자
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const p of tr.P) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
  const M = 420; x0 -= M; x1 += M; z0 -= M; z1 += M;
  // 땅 격자
  const cell = quality > 1 ? 10 : 14;
  const nx = Math.ceil((x1 - x0) / cell), nz = Math.ceil((z1 - z0) / cell);
  const gpos = new Float32Array((nx + 1) * (nz + 1) * 3), gcol = new Float32Array((nx + 1) * (nz + 1) * 3);
  const cLand = new THREE.Color(cfg.ground), cGreen = new THREE.Color('#6f8a55'), cSand = new THREE.Color('#b9ab8e'), cSeaBed = new THREE.Color('#2d5a6b');
  const seaCell = [];
  for (let iz = 0; iz <= nz; iz++) for (let ix = 0; ix <= nx; ix++) {
    const x = x0 + ix * cell, z = z0 + iz * cell, g = ground(x, z), k = (iz * (nx + 1) + ix) * 3;
    gpos[k] = x; gpos[k + 1] = g.h; gpos[k + 2] = z;
    const c = g.sea ? cSeaBed : g.d < WALL + 3 ? cLand : cLand.clone().lerp(cGreen, Math.min(1, (g.d - WALL) / 120) * 0.55);
    gcol[k] = c.r; gcol[k + 1] = c.g; gcol[k + 2] = c.b;
  }
  const gidx = [];
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) { const a = iz * (nx + 1) + ix, b = a + 1, c = a + nx + 1, d = c + 1; gidx.push(a, c, b, b, c, d); }
  const gg = new THREE.BufferGeometry();
  gg.setAttribute('position', new THREE.BufferAttribute(gpos, 3)); gg.setAttribute('color', new THREE.BufferAttribute(gcol, 3));
  gg.setIndex(gidx); gg.computeVertexNormals();
  grp.add(new THREE.Mesh(gg, new THREE.MeshLambertMaterial({ vertexColors: true })));
  // 바다
  if (cfg.sea) {
    const wt = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#1f6d8c'; g.fillRect(0, 0, w, h); for (let i = 0; i < 500; i++) { g.strokeStyle = `rgba(255,255,255,${0.05 + Math.random() * 0.12})`; g.lineWidth = 1.5; const x = Math.random() * w, y = Math.random() * h, l = 6 + Math.random() * 16; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + l / 2, y - 2, x + l, y); g.stroke(); } }, [40, 40]);
    const water = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0 + 2000, z1 - z0 + 2000), new THREE.MeshLambertMaterial({ map: wt, transparent: true, opacity: 0.92 }));
    water.rotation.x = -Math.PI / 2; water.position.set((x0 + x1) / 2, 0.6, (z0 + z1) / 2);
    water.userData.flow = wt;
    grp.add(water); grp.userData.water = water;
  }
  // 건물: 트랙 양옆
  const occupied = (x, z, r) => { // 트랙(벽 포함)과 겹치는지
    for (let i = 0; i < N; i += 3) { const dx = tr.P[i].x - x, dz = tr.P[i].z - z; if (dx * dx + dz * dz < (WALL + r) * (WALL + r)) return true; }
    return false;
  };
  const bb = new GeoBuf();
  const tints = ['#efe3c8', '#f4ead8', '#e9c9a6', '#f2d7c4', '#ffffff', '#dcd3c0', '#e7b996', '#f1e6b8', '#cfd6dc'];
  const boxes = [];
  const addBox = (cx, cz, yaw, w, d, h, by, tint) => {
    const c = new THREE.Color(tint), cr = c.clone().multiplyScalar(0.72);
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    const pt = (lx, ly, lz) => V(cx + lx * cs + lz * sn, by + ly, cz - lx * sn + lz * cs);
    const corners = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]];
    for (let k = 0; k < 4; k++) {
      const [ax, az] = corners[k], [bx, bz] = corners[(k + 1) % 4];
      const len = Math.hypot(bx - ax, bz - az);
      const u = Math.max(1, Math.round(len / 3.2)), v = Math.max(1, Math.round(h / 3.4));
      bb.quad(pt(bx, 0, bz), pt(ax, 0, az), pt(ax, h, az), pt(bx, h, bz), [0, 0], [u, 0], [u, v], [0, v], [c.r, c.g, c.b]);
    }
    bb.quad(pt(-w / 2, h, -d / 2), pt(w / 2, h, -d / 2), pt(w / 2, h, d / 2), pt(-w / 2, h, d / 2), [0, 0.9], [0.1, 0.9], [0.1, 0.95], [0, 0.95], [cr.r, cr.g, cr.b]);
  };
  const density = quality === 0 ? 2 : 1;
  for (let i = 0; i < N; i += 7 * density) {
    for (const s of [-1, 1]) {
      if (tr.tunnel[i]) continue;
      if (s > 0 && tr.pit[i]) continue;
      for (let row = 0; row < (quality > 1 ? 3 : 2); row++) {
        const off = WALL + 7 + row * 22 + Math.random() * 6;
        const p = at(tr, i, off * s);
        const g = ground(p.x, p.z);
        if (g.sea || (cfg.sea && pointInPoly(p.x, p.z, cfg.sea))) continue;
        const w = 9 + Math.random() * 10, d = 9 + Math.random() * 8;
        if (occupied(p.x, p.z, Math.max(w, d) * 0.6 + 2)) continue;
        if (boxes.some((b) => Math.hypot(b[0] - p.x, b[1] - p.z) < (b[2] + Math.max(w, d)) * 0.5)) continue;
        const h = 12 + Math.random() * 26 + row * 8;
        boxes.push([p.x, p.z, Math.max(w, d)]);
        addBox(p.x, p.z, tr.hd[i], w, d, h, g.h - 0.5, tints[(Math.random() * tints.length) | 0]);
      }
    }
  }
  const bm = new THREE.Mesh(bb.geo(), new THREE.MeshLambertMaterial({ map: windowTex(), vertexColors: true }));
  grp.add(bm);
  // 관중석
  const sb = new GeoBuf(), sf = new GeoBuf();
  for (const [a, b, s] of cfg.stands || []) {
    const ia = tr.idxOfRaw(a), ib = tr.idxOfRaw(b);
    for (let i = ia; i !== ib; i = (i + 1) % N) {
      if ((i - ia + N) % N % 3) continue;
      const j = (i + 3) % N;
      for (let r = 0; r < 7; r++) {
        const l0 = (WALL + 3 + r * 1.3) * s, l1 = (WALL + 3 + (r + 1) * 1.3) * s, y0 = 0.8 + r * 0.9;
        const [A, B] = s > 0 ? [l0, l1] : [l1, l0];
        sb.quad(at(tr, j, l0, y0), at(tr, i, l0, y0), at(tr, i, l0, y0 + 0.9), at(tr, j, l0, y0 + 0.9), [0, r / 8], [1, r / 8], [1, (r + 1) / 8], [0, (r + 1) / 8]);
        sf.quad(at(tr, i, A, y0 + 0.9), at(tr, j, A, y0 + 0.9), at(tr, j, B, y0 + 0.9), at(tr, i, B, y0 + 0.9), [0, 0], [1, 0], [1, 1], [0, 1]);
      }
      // 지붕
      const rl0 = (WALL + 2) * s, rl1 = (WALL + 13) * s;
      sf.quad(at(tr, i, rl0, 9.4), at(tr, j, rl0, 9.4), at(tr, j, rl1, 9.8), at(tr, i, rl1, 9.8), [0, 0], [1, 0], [1, 1], [0, 1]);
    }
  }
  if (sb.n) {
    grp.add(new THREE.Mesh(sb.geo(), new THREE.MeshLambertMaterial({ map: crowdTex(), side: THREE.DoubleSide })));
    grp.add(new THREE.Mesh(sf.geo(), new THREE.MeshLambertMaterial({ color: '#d8dbe0', side: THREE.DoubleSide })));
  }
  // 피트 레인 + 차고
  if (cfg.pit) {
    const pb = new GeoBuf(), gb = new GeoBuf();
    const ia = tr.idxOfRaw(cfg.pit[0]), ib = tr.idxOfRaw(cfg.pit[1]);
    for (let i = ia; i !== ib; i = (i + 1) % N) {
      const j = (i + 1) % N;
      pb.quad(at(tr, i, WALL + 0.4, 0.02), at(tr, j, WALL + 0.4, 0.02), at(tr, j, WALL + 9, 0.02), at(tr, i, WALL + 9, 0.02), [0, i / 6], [0, j / 6], [1, j / 6], [1, i / 6]);
      if ((i - ia + N) % N % 5 === 0) {
        const k = (i + 4) % N, c = new THREE.Color(['#d40b0b', '#ff7a00', '#17204a', '#c3c8ce', '#00594a', '#0c56c9', '#0b2f8a', '#f3f5f9', '#f1f1f1', '#9aa0a6', '#0c0c0c'][(((i - ia + N) % N) / 5 | 0) % 11]);
        gb.quad(at(tr, k, WALL + 9, 0), at(tr, i, WALL + 9, 0), at(tr, i, WALL + 9, 5), at(tr, k, WALL + 9, 5), [0, 0], [1, 0], [1, 1], [0, 1], [c.r, c.g, c.b]);
        gb.quad(at(tr, i, WALL + 9, 5), at(tr, k, WALL + 9, 5), at(tr, k, WALL + 16, 5.5), at(tr, i, WALL + 16, 5.5), [0, 0], [1, 0], [1, 1], [0, 1], [0.85, 0.86, 0.88]);
      }
    }
    grp.add(new THREE.Mesh(pb.geo(), new THREE.MeshLambertMaterial({ map: roadTex(), side: THREE.DoubleSide })));
    grp.add(new THREE.Mesh(gb.geo(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  }
  // 요트
  if (cfg.sea) {
    const yb = new GeoBuf(); let made = 0, tries = 0;
    while (made < (quality > 0 ? 40 : 18) && tries++ < 3000) {
      const x = x0 + Math.random() * (x1 - x0), z = z0 + Math.random() * (z1 - z0);
      if (!pointInPoly(x, z, cfg.sea)) continue;
      const g = ground(x, z); if (!g.sea || g.d < WALL + 14 || g.d > 260) continue;
      const yaw = Math.random() * Math.PI, L = 14 + Math.random() * 26, W = L * 0.26;
      const cs = Math.cos(yaw), sn = Math.sin(yaw);
      const pt = (lx, ly, lz) => V(x + lx * cs + lz * sn, ly, z - lx * sn + lz * cs);
      const box = (w, d, h, y0, zc, col) => {
        const cc = new THREE.Color(col);
        const cr = [[-w / 2, zc - d / 2], [w / 2, zc - d / 2], [w / 2, zc + d / 2], [-w / 2, zc + d / 2]];
        for (let k = 0; k < 4; k++) { const [ax, az] = cr[k], [bx, bz] = cr[(k + 1) % 4]; yb.quad(pt(bx, y0, bz), pt(ax, y0, az), pt(ax, y0 + h, az), pt(bx, y0 + h, bz), [0, 0], [1, 0], [1, 1], [0, 1], [cc.r, cc.g, cc.b]); }
        yb.quad(pt(-w / 2, y0 + h, zc - d / 2), pt(w / 2, y0 + h, zc - d / 2), pt(w / 2, y0 + h, zc + d / 2), pt(-w / 2, y0 + h, zc + d / 2), [0, 0], [1, 0], [1, 1], [0, 1], [cc.r, cc.g, cc.b]);
      };
      box(W, L, 2.2, 0.2, 0, '#f7f7f7'); box(W * 0.7, L * 0.5, 1.8, 2.4, -L * 0.08, '#e9eef3'); box(W * 0.72, L * 0.48, 0.5, 3.0, -L * 0.08, '#2a3d55');
      if (L > 28) box(W * 0.5, L * 0.28, 1.6, 4.2, -L * 0.1, '#f2f2f2');
      made++;
    }
    grp.add(new THREE.Mesh(yb.geo(), new THREE.MeshLambertMaterial({ vertexColors: true })));
  }
  return grp;
}
