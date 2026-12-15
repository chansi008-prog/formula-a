# 포뮬러 A 차 (블렌더 좌표: X 옆, Y 앞(+), Z 위). 핸들 레이싱 포뮬러 차를 바탕으로 2026 느낌으로 고침
# 재질 이름(paint/nose/sec/acc/podL/podR/fwm/fwf/fwe/rwm/rwe/fin/...)을 게임이 팀 색으로 바꿔 칠함
# 바퀴는 빈 물체 wFL/wFR/wRL/wRR(바퀴 중심) 아래에 따로 → 게임에서 돌리고 꺾음
# 사용: Blender -b -P f1car_blender.py -- out.glb preview.png front side rear
import bpy, bmesh, math, sys
from mathutils import Vector, Matrix, Euler

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else '/tmp/formula.glb'
PNG = argv[1] if len(argv) > 1 else None

bpy.ops.wm.read_factory_settings(use_empty=True)
col = bpy.context.scene.collection

def lin(h):
    h = h.lstrip('#'); return tuple(((int(h[i:i + 2], 16) / 255) ** 2.2) for i in (0, 2, 4))

MATS = {}
def mat(name, color, rough=0.5, metal=0.0, emit=0.0):
    m = bpy.data.materials.new(name)
    try: m.use_nodes = True
    except Exception: pass
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*lin(color), 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*lin(color), 1); b.inputs['Emission Strength'].default_value = emit
    MATS[name] = m
mat('paint', '#d40b0b', 0.25, 0.3)
for nm, c in (('nose', '#ffffff'), ('sec', '#ffffff'), ('acc', '#111111'), ('podL', '#d40b0b'), ('podR', '#d40b0b'), ('fwm', '#ffffff'), ('fwf', '#d40b0b'), ('fwe', '#d40b0b'), ('rwm', '#ffffff'), ('rwe', '#16191f'), ('fin', '#ffffff'), ('drs', '#16191f')):
    mat(nm, c, 0.25, 0.3)
mat('carbon', '#16191f', 0.45, 0.2)
mat('tire', '#151515', 0.85)
mat('band', '#ffd21a', 0.6)
mat('rim', '#202328', 0.3, 0.8)
mat('cal', '#d8261b', 0.4)
mat('glass', '#1e2c3d', 0.08, 0.6)
mat('helmet', '#ffcc00', 0.3)
mat('tail', '#ff2a1a', 0.5, 0, 4)
mat('dark', '#07080a', 0.9)

def make(name, verts, faces, m, smooth=True, ss=0):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces); me.update()
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces: f.smooth = smooth
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); col.objects.link(o)
    me.materials.append(MATS[m])
    if ss:
        md = o.modifiers.new('ss', 'SUBSURF'); md.levels = ss; md.render_levels = ss
    return o

def sstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)

# ---------- 기본 도형 ----------
def ring(cx, y, hw, zb, zt, n=20, e=2.6, eb=None):
    zc, hh, pts = (zb + zt) / 2, (zt - zb) / 2, []
    for i in range(n):
        t = 2 * math.pi * i / n; c, s = math.cos(t), math.sin(t)
        ex = e if s >= 0 else (eb or e)
        pts.append((cx + hw * math.copysign(abs(c) ** (2 / ex), c), y, zc + hh * math.copysign(abs(s) ** (2 / ex), s)))
    return pts

def loft(name, rings, m, ss=1, smooth=True):
    n = len(rings[0]); V = [p for r in rings for p in r]; F = []
    for k in range(len(rings) - 1):
        for i in range(n):
            a, b = k * n + i, k * n + (i + 1) % n
            F.append((a, b, b + n, a + n))
    F.append(tuple(range(n))[::-1]); F.append(tuple(range((len(rings) - 1) * n, len(rings) * n)))
    return make(name, V, F, m, smooth, ss)

def box(name, c, size, m, rot=(0, 0, 0), ss=0):
    M = Matrix.Translation(Vector(c)) @ Euler(rot).to_matrix().to_4x4()
    V = []
    for x in (-1, 1):
        for y in (-1, 1):
            for z in (-1, 1): V.append(M @ Vector((x * size[0] / 2, y * size[1] / 2, z * size[2] / 2)))
    F = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    return make(name, V, F, m, False, ss)

def sphere(name, c, sc, m, rot=(0, 0, 0), u=16, v=10):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=1)
    M = Matrix.Translation(Vector(c)) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*sc, 1))
    bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    o = bpy.data.objects.new(name, me); col.objects.link(o); me.materials.append(MATS[m]); return o

def prism(name, outline, axis, center, thick, m, ss=0):
    # outline: 2D 점들. axis='x'면 (y,z) 평면 모양을 x 방향 두께로
    n = len(outline); V = []
    for d in (-thick / 2, thick / 2):
        for a, b in outline:
            if axis == 'x': V.append((center + d, a, b))
            elif axis == 'z': V.append((a, b, center + d))
            else: V.append((a, center + d, b))
    F = [tuple(range(n)), tuple(range(n, 2 * n))[::-1]]
    for i in range(n): F.append((i, (i + 1) % n, n + (i + 1) % n, n + i))
    return make(name, V, F, m, False, ss)

def revolve(name, prof, c, side, m, seg=28, smooth=True):
    # prof: (r, a) 닫힌 단면, X축 둘레로 돌린다. a는 바깥쪽(+)
    V, F, n = [], [], len(prof)
    for j in range(seg):
        t = 2 * math.pi * j / seg
        for r, a in prof: V.append((c[0] + a * side, c[1] + r * math.cos(t), c[2] + r * math.sin(t)))
    for j in range(seg):
        for i in range(n):
            a, b = j * n + i, j * n + (i + 1) % n
            F.append((a, b, b + ((j + 1) % seg - j) * n, a + ((j + 1) % seg - j) * n))
    return make(name, V, F, m, smooth)

def tube(name, pts, r, m, n=10, flat=1.0):
    pts = [Vector(p) for p in pts]; V, F = [], []
    up = Vector((0, 0, 1))
    for k, p in enumerate(pts):
        t = (pts[min(k + 1, len(pts) - 1)] - pts[max(k - 1, 0)]).normalized()
        if abs(t.dot(up)) > 0.95: up = Vector((1, 0, 0))
        a = t.cross(up).normalized(); b = a.cross(t).normalized()
        for i in range(n):
            th = 2 * math.pi * i / n
            V.append(p + a * (math.cos(th) * r) + b * (math.sin(th) * r * flat))
    L = len(pts)
    for k in range(L - 1):
        for i in range(n):
            a_, b_ = k * n + i, k * n + (i + 1) % n; F.append((a_, b_, b_ + n, a_ + n))
    F.append(tuple(range(n))[::-1]); F.append(tuple(range((L - 1) * n, L * n)))
    return make(name, V, F, m, True)

def catmull(P, per=8):
    P = [Vector(p) for p in P]; out = []
    for i in range(len(P) - 1):
        p0, p1, p2, p3 = P[max(i - 1, 0)], P[i], P[i + 1], P[min(i + 2, len(P) - 1)]
        for k in range(per):
            t = k / per; t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(P[-1]); return out

def foil(t=0.12, cam=-0.05, n=7):
    up, lo = [], []
    for i in range(n + 1):
        x = (1 - math.cos(math.pi * i / n)) / 2
        yt = 5 * t * (0.2969 * math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4)
        yc = cam * 4 * x * (1 - x)
        up.append((x, yc + yt)); lo.append((x, yc - yt))
    return up[::-1] + lo[1:-1]

def wing(name, x0, x1, ns, fn, m, t=0.12, cam=-0.05):
    pr = foil(t, cam); n = len(pr); V = []
    for k in range(ns + 1):
        x = x0 + (x1 - x0) * k / ns
        yle, z, c, p = fn(x); p = math.radians(p)
        d = (-math.cos(p), math.sin(p)); nr = (math.sin(p), math.cos(p))
        for u, v in pr: V.append((x, yle + (u * d[0] + v * nr[0]) * c, z + (u * d[1] + v * nr[1]) * c))
    F = []
    for k in range(ns):
        for i in range(n):
            a, b = k * n + i, k * n + (i + 1) % n; F.append((a, b, b + n, a + n))
    F.append(tuple(range(n))[::-1]); F.append(tuple(range(ns * n, (ns + 1) * n)))
    return make(name, V, F, m, True)

# ---------- 2026 규격: 휠베이스 3.4m, 폭 1.9m, 18인치 바퀴 (앞 0.30m, 뒤 0.375m 폭) ----------
FY, RY = 1.62, -1.78          # 앞·뒤 차축
FX, RX = 0.80, 0.765          # 바퀴 중심 옆 위치 (바깥 끝 0.95)
FR, RR = 0.345, 0.36          # 바퀴 반지름

# ---------- 몸통: 코 ~ 모노코크 ~ 엔진 덮개 (낮고 길게) ----------
TUB = [(2.74, .05, .13, .20, 2.2), (2.55, .08, .13, .26, 2.4), (2.25, .12, .14, .34, 2.6), (1.92, .16, .15, .43, 2.8),
       (1.60, .20, .15, .50, 3.0), (1.20, .25, .12, .57, 3.2), (0.80, .30, .10, .62, 3.4), (0.40, .34, .10, .63, 3.6),
       (0.00, .36, .10, .62, 3.6), (-0.40, .36, .10, .64, 3.4), (-0.90, .30, .12, .62, 3.0), (-1.40, .22, .14, .54, 2.8),
       (-1.80, .14, .18, .46, 2.6), (-2.10, .09, .22, .40, 2.4)]
loft('tubF', [ring(0, y, hw, zb, zt, 24, e, 6) for y, hw, zb, zt, e in TUB[:6]], 'nose', ss=1)
loft('tub', [ring(0, y, hw, zb, zt, 24, e, 6) for y, hw, zb, zt, e in TUB[5:]], 'paint', ss=1)
# 운전석 구멍
sphere('cockpit', (0, 0.2, 0.625), (0.24, 0.42, 0.04), 'dark')
box('cockpit_rim', (0, 0.6, 0.645), (0.32, 0.05, 0.035), 'carbon', (0.3, 0, 0))
# 롤 후프 공기 흡입구 + 엔진 덮개 등줄기
AIR = [(-0.02, .10, .55, .92, 2.4), (-0.25, .13, .55, .97, 2.6), (-0.6, .14, .52, .90, 2.6), (-1.1, .10, .48, .74, 2.4), (-1.6, .06, .42, .58, 2.2), (-2.0, .03, .38, .47, 2.2)]
loft('airbox', [ring(0, y, hw, zb, zt, 16, e) for y, hw, zb, zt, e in AIR], 'paint', ss=1)
sphere('intake', (0, -0.01, 0.85), (0.075, 0.03, 0.065), 'dark')
box('tcam', (0, -0.2, 0.985), (0.08, 0.05, 0.04), 'carbon')
prism('fin', [(-0.62, 0.92), (-0.75, 0.95), (-1.98, 0.62), (-1.9, 0.5), (-1.3, 0.62)], 'x', 0, 0.01, 'fin')

# ---------- 사이드포드: 위가 평평하고 뒤로 내려가는 쐐기, 아래는 깊게 파임 ----------
SP = [(0.80, .45, .15, .36, .58), (0.74, .48, .21, .28, .61), (0.55, .50, .23, .25, .61), (0.15, .49, .23, .23, .57),
      (-0.35, .44, .19, .20, .48), (-0.85, .36, .14, .18, .37), (-1.25, .28, .08, .17, .28)]
def dense(rows, k):
    out = []
    for i in range(len(rows) - 1):
        for j in range(k):
            t = j / k; t = t * t * (3 - 2 * t)
            out.append(tuple(a + (b - a) * t for a, b in zip(rows[i], rows[i + 1])))
    out.append(rows[-1]); return out
for s in (-1, 1):
    loft('pod', [ring(s * cx, y, hw, zb, zt, 28, 14, 2.2) for y, cx, hw, zb, zt in dense(SP, 4)], 'podL' if s < 0 else 'podR', ss=0)
    tube('stripe', catmull([(s * (cx + hw * 0.99), y, zb + (zt - zb) * 0.32) for y, cx, hw, zb, zt in SP[:-1]], 4), 0.01, 'acc', 6, 0.5)
    loft('inlet', [ring(s * 0.49, y, hw, 0.37, 0.56, 16, 8, 3) for y, hw in ((0.815, .12), (0.805, .11))], 'dark', ss=0)
    # 거울 (사이드포드 앞 위)
    tube('mstalk', [(s * 0.52, 0.80, 0.55), (s * 0.55, 0.76, 0.62), (s * 0.58, 0.73, 0.65)], 0.012, 'carbon', 6)
    loft('mirror', [ring(s * 0.58, y, hw, 0.63, 0.70, 12, 4) for y, hw in ((0.79, .04), (0.75, .085), (0.68, .08))], 'carbon', ss=1)
    box('mglass', (s * 0.58, 0.674, 0.665), (0.15, 0.006, 0.055), 'glass')
    # 바닥 앞 울타리
    prism('barge', [(1.12, 0.08), (1.1, 0.2), (0.85, 0.24), (0.62, 0.18), (0.62, 0.08)], 'x', s * 0.70, 0.01, 'carbon')

# ---------- 바닥판 + 디퓨저 ----------
R_ = [(0.20, 1.20), (0.55, 1.12), (0.72, 0.95), (0.76, 0.6), (0.78, -0.9), (0.66, -1.25), (0.56, -2.05)]
outline = R_ + [(-x, y) for x, y in reversed(R_)]
prism('floor', outline, 'z', 0.07, 0.025, 'carbon')
for s in (-1, 1): prism('edge', [(0.5, 0.08), (0.5, 0.13), (-0.9, 0.13), (-1.1, 0.09)], 'x', s * 0.775, 0.012, 'carbon')
box('diff', (0, -2.22, 0.19), (1.0, 0.4, 0.02), 'carbon', (-0.45, 0, 0))
for x in (-0.48, -0.24, 0, 0.24, 0.48):
    prism('dfin', [(-2.0, 0.08), (-2.42, 0.08), (-2.42, 0.29), (-2.0, 0.11)], 'x', x, 0.012, 'carbon')
loft('crash', [ring(0, y, hw, zb, zt, 12, 3) for y, hw, zb, zt in ((-2.0, .10, .26, .42), (-2.3, .07, .28, .40), (-2.45, .05, .30, .38))], 'carbon', ss=1)
box('rainlight', (0, -2.455, 0.34), (0.09, 0.02, 0.045), 'tail')

# ---------- 앞날개 (폭 1.8m, 바깥으로 갈수록 날개 조각이 솟음) ----------
def up(x, a): return a * sstep(0.35, 0.88, abs(x))
wing('fw_main', -0.9, 0.9, 14, lambda x: (2.86, 0.075 + up(x, 0.015), 0.32, 3), 'fwm', 0.1, -0.05)
for s in (-1, 1):
    a, b = (0.18, 0.9) if s > 0 else (-0.9, -0.18)
    wing('fw_f1', a, b, 8, lambda x: (2.66, 0.125 + up(x, 0.015), 0.19, 14), 'carbon', 0.1, -0.06)
    wing('fw_f2', a, b, 8, lambda x: (2.52, 0.165 + up(x, 0.025), 0.15, 24), 'fwf', 0.1, -0.06)
    prism('fw_end', [(2.88, 0.035), (2.86, 0.11), (2.70, 0.19), (2.46, 0.22), (2.40, 0.17), (2.42, 0.035)], 'x', s * 0.91, 0.014, 'fwe')
    box('fw_pylon', (s * 0.08, 2.66, 0.14), (0.018, 0.2, 0.07), 'carbon')

# ---------- 뒷날개 (뒤 차축 바로 뒤) ----------
spoon = lambda x: -0.03 * (1 - (x / 0.6) ** 2)
wing('rw_main', -0.6, 0.6, 10, lambda x: (-2.12, 0.86 + spoon(x), 0.34, 8), 'rwm', 0.11, -0.06)
DRSF = wing('drsflap', -0.6, 0.6, 10, lambda x: (-2.40, 0.97 + spoon(x), 0.24, 34), 'drs', 0.1, -0.06)
wing('beam', -0.36, 0.36, 8, lambda x: (-2.3, 0.45, 0.14, 14), 'carbon', 0.1, -0.05)
for s in (-1, 1):
    prism('rw_end', [(-2.08, 0.62), (-2.06, 0.98), (-2.14, 1.08), (-2.52, 1.10), (-2.62, 1.02), (-2.56, 0.70), (-2.30, 0.58)], 'x', s * 0.62, 0.02, 'rwe')
    prism('rw_pylon', [(-1.95, 0.40), (-2.15, 0.40), (-2.36, 0.86), (-2.2, 0.88)], 'x', s * 0.06, 0.022, 'carbon')

# ---------- 헤일로 + 운전자 ----------
# 헤일로: 앞 가운데 기둥 하나 + 눈높이에서 거의 수평인 넓적한 고리(앞이 좁은 물방울 모양) + 운전석 옆으로 곧게 내려가는 뒷다리
# 가운데 기둥: 둥근 관이 아니라 앞뒤로 길고 옆으로 얇은 날 (폭 약 3cm)
prism('halo_p', [(0.90, 0.58), (0.80, 0.58), (0.66, 0.86), (0.64, 0.915), (0.73, 0.915), (0.76, 0.86)], 'x', 0, 0.032, 'paint')
for s in (-1, 1):
    tube('halo', catmull([(0, 0.68, 0.895), (s * 0.14, 0.60, 0.895), (s * 0.245, 0.42, 0.892), (s * 0.29, 0.22, 0.887), (s * 0.305, 0.07, 0.878),
                          (s * 0.308, -0.02, 0.85), (s * 0.31, -0.055, 0.76), (s * 0.315, -0.065, 0.62)], 5), 0.048, 'paint', 12, 0.5)
    sphere('halo_foot', (s * 0.315, -0.07, 0.62), (0.06, 0.12, 0.05), 'paint')
HELM = [sphere('helmet', (0, 0.17, 0.78), (0.12, 0.14, 0.125), 'helmet'), sphere('visor', (0, 0.235, 0.80), (0.105, 0.085, 0.032), 'glass', (0.15, 0, 0))]
sphere('headrest', (0, -0.02, 0.66), (0.26, 0.12, 0.06), 'paint')

# ---------- 바퀴 + 서스펜션 ----------
WHEELS = []
def wheel(x, y, R, w, s):
    ri = R * 0.66
    before = set(col.objects)
    revolve('tire', [(ri, -w / 2), (R - .035, -w / 2), (R - .006, -w / 2 + .03), (R, -w / 2 + .07), (R, w / 2 - .07), (R - .006, w / 2 - .03), (R - .035, w / 2), (ri, w / 2)], (x, y, R), s, 'tire')
    revolve('band', [(ri + .045, w / 2 - .005), (ri + .065, w / 2 - .005), (ri + .065, w / 2 + .003), (ri + .045, w / 2 + .003)], (x, y, R), s, 'band')
    revolve('rim', [(ri + .004, w / 2 - .01), (ri + .004, -w / 2 + .01), (0.03, -w / 2 + .05), (0.03, w / 2 - .05)], (x, y, R), s, 'rim', 24)
    revolve('cover', [(ri * 0.97, w / 2 - .02), (ri * 0.55, w / 2 - .045), (0.05, w / 2 - .05), (0.05, w / 2 - .06), (ri * 0.97, w / 2 - .03)], (x, y, R), s, 'dark', 24)
    revolve('hubring', [(ri * 0.80, w / 2 - .028), (ri * 0.92, w / 2 - .024), (ri * 0.92, w / 2 - .018), (ri * 0.80, w / 2 - .022)], (x, y, R), s, 'acc', 24)
    revolve('nut', [(0.0, w / 2 - .06), (0.045, w / 2 - .06), (0.045, w / 2 - .02), (0.0, w / 2 - .02)], (x, y, R), s, 'rim', 12, False)
    WHEELS.append(((x, y, R), [o for o in col.objects if o not in before]))
    box('duct', (x - s * (w / 2 + 0.05), y, R), (0.08, 0.22, 0.2), 'carbon')

for (wy, R, w, wx) in ((FY, FR, 0.30, FX), (RY, RR, 0.375, RX)):
    for s in (-1, 1):
        wheel(s * wx, wy, R, w, s)
        hx = s * (wx - w / 2 - 0.08)
        bx = 0.2 if wy > 0 else 0.28
        for z0, z1 in ((0.26, R - 0.08), (0.48, R + 0.1)):
            tube('arm', [(s * bx, wy + 0.28, z0), (hx, wy, z1)], 0.015, 'carbon', 6, 0.5)
            tube('arm', [(s * bx, wy - 0.28, z0), (hx, wy, z1)], 0.015, 'carbon', 6, 0.5)
        tube('push', [(s * bx * 0.9, wy + 0.05, 0.54), (hx, wy, R - 0.1)], 0.013, 'carbon', 6)
        tube('track', [(s * bx, wy - 0.12, 0.4), (hx, wy - 0.12, R)], 0.011, 'carbon', 6)

# ---------- 합치기 + 저장 ----------
def join(objs, name):
    objs = [o for o in objs if o.type == 'MESH']
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        for md in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=md.name)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join(); o = bpy.context.view_layer.objects.active; o.name = name; return o
names = {0: 'wRL', 1: 'wRR', 2: 'wFL', 3: 'wFR'}
wheel_objs = set()
for k, (c, objs) in enumerate(WHEELS):
    wo = join(objs, 'wheelmesh')
    # 메시 원점을 바퀴 중심으로
    wo.data.transform(Matrix.Translation(-Vector(c))); wo.location = Vector(c)
    e = bpy.data.objects.new(names[(0 if c[1] < 0 else 2) + (0 if c[0] < 0 else 1)], None); e.location = Vector(c); col.objects.link(e)
    wo.parent = e; wo.location = (0, 0, 0); wheel_objs.add(wo)
dc = DRSF
dpiv = Vector((0, -2.30, 0.97))
dc.data.transform(Matrix.Translation(-dpiv)); dc.location = dpiv
de = bpy.data.objects.new('drs', None); de.location = dpiv; col.objects.link(de); dc.parent = de; dc.location = (0, 0, 0)
hm = join(HELM, 'helmetmesh')
he = bpy.data.objects.new('helmet', None); col.objects.link(he); hm.parent = he
rest = [o for o in col.objects if o.type == 'MESH' and o not in wheel_objs and o is not dc and o is not hm]
body = join(rest, 'body')
bpy.context.view_layer.update()
tris = sum(len(o.data.loop_triangles) if o.data.loop_triangles else 0 for o in col.objects if o.type == 'MESH')
for o in col.objects:
    if o.type == 'MESH': o.data.calc_loop_triangles()
print('TRIS', sum(len(o.data.loop_triangles) for o in col.objects if o.type == 'MESH'), 'MATS', len(body.data.materials))
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_apply=True, export_yup=True, export_texcoords=False, export_normals=True, export_materials='EXPORT', export_animations=False)

if PNG:
    sc = bpy.context.scene
    for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
        try: sc.render.engine = eng; break
        except Exception: pass
    sc.render.resolution_x, sc.render.resolution_y = 1600, 900
    w = bpy.data.worlds.new('w'); sc.world = w
    try: w.use_nodes = True
    except Exception: pass
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.55, 0.6, 0.66, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.8
    mat('ground', '#9aa1a8', 0.8)
    box('ground', (0, 0, -0.01), (40, 40, 0.02), 'ground')
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 4; sun.rotation_euler = (0.7, 0.3, 0.9); col.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); cam.data.lens = 50; col.objects.link(cam); sc.camera = cam
    views = argv[2:] or ['front']
    for v in views:
        pos = {'front': (5.2, 5.8, 2.6), 'side': (11, 0, 1.0), 'rear': (-4.6, -6.2, 2.8), 'top': (0.01, 0, 11)}[v]
        cam.location = pos
        d = Vector((0, 0, 0.45)) - Vector(pos); cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = PNG.replace('.png', f'_{v}.png')
        bpy.ops.render.render(write_still=True)
print('DONE')
