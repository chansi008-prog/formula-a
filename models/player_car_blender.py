# 받은 레이싱카 모형(Tripo, 한 덩어리 50만 면)을 게임용으로 다듬는 스크립트.
# 원본은 읽기만 함. 사용: Blender -b -P player_car_blender.py -- 원본.glb 결과.glb
# 1) 면 2만 개로 줄이기  2) 빨강 몸통·흰 코·흰 옆줄·검정 바퀴·진회색 서스펜션
# 3) 기존 차(f1car.glb)와 같은 좌표: +Y 앞, +Z 위, 앞바퀴축 y=1.62, 뒷바퀴축 y=-1.78, 땅 z=0
import bpy, bmesh, sys, numpy as np
from mathutils import Vector, Matrix
args = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT = args[0], args[1]
TARGET_TRIS = 20000
FA, RA = 1.62, -1.78

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
src = [o for o in bpy.data.objects if o.type == 'MESH'][0]
src.data.transform(src.matrix_world); src.matrix_world = Matrix.Identity(4)
bpy.context.view_layer.objects.active = src; src.select_set(True)

# ---------- 바퀴 위치 재기 (원본 좌표: 코는 -x, 뒷날개는 +x, 폭은 y) ----------
me = src.data; n = len(me.vertices); co = np.zeros(n * 3); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
x, y, z = co.T
def wheel(front):
    side = (x < 0) if front else (x > 0)
    m = (np.abs(y) > 0.034) & side & (z > 0.012)
    xc = (x[m].min() + x[m].max()) / 2
    m = (np.abs(y) > 0.034) & side & (np.abs(x - xc) < 0.02)
    zc = (z[m].min() + z[m].max()) / 2; r = (z[m].max() - z[m].min()) / 2
    d = np.hypot(x - xc, z - zc); tread = (d > 0.9 * r) & (d < 1.02 * r) & (np.abs(y) > 0.02) & side
    yin = np.percentile(np.abs(y[tread]), 1)
    return xc, zc, r, yin
F = wheel(True); R = wheel(False)
print('FRONT', [round(float(v), 4) for v in F], 'REAR', [round(float(v), 4) for v in R])
wb = R[0] - F[0]; S = (FA - RA) / wb
print('SCALE', S, 'length m', (x.max() - x.min()) * S, 'width m', (y.max() - y.min()) * S)

# ---------- 2) 칠하기 (원본 50만 면 그대로에서 칠해야 경계가 매끈) ----------
mats = {}
def mat(name, rgb, rough, metal=0.0, coat=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if coat: b.inputs['Coat Weight'].default_value = coat
    mats[name] = m; return m
srgb = lambda h: tuple(((int(h[i:i + 2], 16) / 255) ** 2.2) for i in (1, 3, 5))
order = ['u_red', 'u_white', 'u_black', 'u_grey']
me.materials.clear()
me.materials.append(mat('u_red', srgb('#d4111b'), 0.18, 0.2, 1.0))
me.materials.append(mat('u_white', srgb('#f2f2f2'), 0.2, 0.0, 1.0))
me.materials.append(mat('u_black', srgb('#141414'), 0.85))
me.materials.append(mat('u_grey', srgb('#3b3e44'), 0.5, 0.5))
nf = len(me.polygons)
fc = np.zeros(nf * 3); me.polygons.foreach_get('center', fc); fc = fc.reshape(-1, 3)
fn = np.zeros(nf * 3); me.polygons.foreach_get('normal', fn); fn = fn.reshape(-1, 3)
cx, cy, cz = fc.T; ay = np.abs(cy)
def wmask(W):
    xc, zc, r, yin = W
    return (ay > yin - 0.0008) & (np.hypot(cx - xc, cz - zc) < r * 1.05)
wheelF = wmask(F); wheelR = wmask(R)
susp = ((np.abs(cx - F[0]) < 0.016) & (ay > 0.0105) & (ay < F[3] - 0.0008) & (cz > 0.005) & (cz < 0.023)) | \
       ((cx > R[0] - 0.016) & (cx < R[0] + 0.014) & (ay > 0.0125) & (ay < R[3] - 0.0008) & (cz > 0.004) & (cz < 0.021))
nose = (cx < F[0] + 0.004) & (ay < 0.0105) & (cz > 0.0062)
stripe = (cx > -0.012) & (cx < 0.034) & (ay > 0.014) & (np.abs(fn[:, 1]) > 0.45) & (cz > 0.0105) & (cz < 0.0148)
idx = np.zeros(nf, dtype=np.int32)
idx[nose | stripe] = 1; idx[susp] = 3; idx[wheelF | wheelR] = 2
me.polygons.foreach_set('material_index', idx)
print('FACES by color', dict(zip(order, np.bincount(idx, minlength=4).tolist())))
# 바퀴 4개에 번호 (떼어 낼 때 씀): 4=앞왼 5=앞오 6=뒤왼 7=뒤오 (원본 y<0 이 왼쪽으로 감)
part = idx.copy()
for k, (m, sgn) in enumerate([(wheelF, -1), (wheelF, 1), (wheelR, -1), (wheelR, 1)]):
    part[m & (np.sign(cy) == sgn)] = 4 + k
me.update()
src_part = part

# ---------- 3) 좌표 맞추기: 코 -x → +Y, 크기 = 휠베이스 3.4m, 앞바퀴축 y=1.62, 땅 z=0 ----------
WIDTH = 0.78  # 이 모형은 폭이 2.67m로 넓어서 기존 차(약 2m)에 맞게 옆으로만 좁힘
T = Matrix.Translation((0, FA, 0)) @ Matrix.Diagonal((WIDTH, 1, 1, 1)) @ Matrix.Scale(S, 4) @ Matrix.Rotation(-np.pi / 2, 4, 'Z') @ Matrix.Translation((-F[0], 0, -z.min()))
me.transform(T)

# ---------- 부위별로 떼어 내고 따로 면 줄이기 (경계가 톱니가 되지 않게) ----------
BUDGET = {0: 10200, 1: 1400, 3: 2000, 4: 1600, 5: 1600, 6: 1600, 7: 1600}
WNAME = {4: 'wFL', 5: 'wFR', 6: 'wRL', 7: 'wRR'}
pieces = {}
for k in [1, 3, 4, 5, 6, 7]:
    bpy.ops.object.select_all(action='DESELECT'); src.select_set(True); bpy.context.view_layer.objects.active = src
    # 남은 면들의 부위 번호 = 떼어 낼 때마다 줄어든 목록을 따라감
    cur = (src_part == k)
    if not cur.any(): continue
    md_ = src.data
    md_.vertices.foreach_set('select', np.zeros(len(md_.vertices), dtype=bool))
    md_.edges.foreach_set('select', np.zeros(len(md_.edges), dtype=bool))
    md_.polygons.foreach_set('select', cur)
    # 선택한 면의 꼭짓점·모서리도 선택 (면 모드로 들어가면 면 기준으로 정리됨)
    pv = np.zeros(len(md_.loops), dtype=np.int32); md_.loops.foreach_get('vertex_index', pv)
    ls = np.zeros(len(md_.polygons), dtype=np.int32); md_.polygons.foreach_get('loop_start', ls)
    lt = np.zeros(len(md_.polygons), dtype=np.int32); md_.polygons.foreach_get('loop_total', lt)
    vsel = np.zeros(len(md_.vertices), dtype=bool); vsel[pv[np.repeat(cur, lt)]] = True
    md_.vertices.foreach_set('select', vsel)
    bpy.context.tool_settings.mesh_select_mode = (False, False, True)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_mode(type='FACE'); bpy.ops.mesh.separate(type='SELECTED'); bpy.ops.object.mode_set(mode='OBJECT')
    pieces[k] = [o for o in bpy.context.selected_objects if o != src][0]
    src_part = src_part[~cur]
pieces[0] = src
for k, o in pieces.items():
    t0 = len(o.data.polygons)
    if t0 > BUDGET[k]:
        md = o.modifiers.new('dec', 'DECIMATE'); md.decimate_type = 'COLLAPSE'; md.ratio = BUDGET[k] / t0; md.use_collapse_triangulate = True
        bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier='dec')
    for p in o.data.polygons: p.use_smooth = True
    print('PART', k, t0, '->', len(o.data.polygons))
# 바퀴: 원점을 바퀴 중심으로, 빈 물체 wFL.. 아래에 둠 (게임이 이걸 돌리고 꺾음)
for k, nm in WNAME.items():
    w = pieces.get(k)
    if not w: continue
    vs = np.zeros(len(w.data.vertices) * 3); w.data.vertices.foreach_get('co', vs); vs = vs.reshape(-1, 3)
    ctr = Vector(((vs[:, 0].min() + vs[:, 0].max()) / 2, (vs[:, 1].min() + vs[:, 1].max()) / 2, (vs[:, 2].min() + vs[:, 2].max()) / 2))
    w.data.transform(Matrix.Translation(-ctr))
    e = bpy.data.objects.new(nm, None); e.location = ctr; bpy.context.scene.collection.objects.link(e)
    w.parent = e; w.location = (0, 0, 0); w.name = nm + '_mesh'
    print('WHEEL', nm, [round(v, 3) for v in ctr], 'r', round((vs[:, 2].max() - vs[:, 2].min()) / 2, 3))
# 흰색·회색 조각은 몸통에 다시 붙임 (물체 수 줄이기)
bpy.ops.object.select_all(action='DESELECT')
for k in (0, 1, 3):
    if k in pieces: pieces[k].select_set(True)
bpy.context.view_layer.objects.active = src; bpy.ops.object.join(); src.name = 'body'
tot = sum(len(o.data.polygons) for o in bpy.data.objects if o.type == 'MESH')
print('FINAL TRIS', tot)
# 콕핏 위치 찾기용: 가운데 줄 높이 단면
bv = np.zeros(len(src.data.vertices) * 3); src.data.vertices.foreach_get('co', bv); bv = bv.reshape(-1, 3)
for yy in np.arange(-1.2, 1.6, 0.1):
    m = (np.abs(bv[:, 0]) < 0.06) & (np.abs(bv[:, 1] - yy) < 0.05)
    m2 = (np.abs(bv[:, 0]) > 0.2) & (np.abs(bv[:, 0]) < 0.45) & (np.abs(bv[:, 1] - yy) < 0.05)
    if m.any(): print('PROFILE y=%.1f  center z %s  side(0.2-0.45) zmax %s' % (yy, np.round(np.sort(bv[m, 2])[[0, -1]], 2), np.round(bv[m2, 2].max(), 2) if m2.any() else '-'))
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_apply=True, export_yup=True, export_normals=True,
                          export_texcoords=False, export_draco_mesh_compression_enable=False)
print('SAVED', OUT)
