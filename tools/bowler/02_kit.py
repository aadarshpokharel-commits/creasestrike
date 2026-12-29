"""Step 2: refit garments, model collar, beard and ball, paint all PBR textures.

With the argument "fielder" it dresses a team-mate instead: same kit, a cap, no ball, and a lighter mesh
because nine of them are on the field at once."""
import os, sys, time
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from paint import *
import bmesh
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

FIELDER = "fielder" in args()
if FIELDER: sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "fielder"))
DRAFT = "draft" in args()          # half-size textures for quick iteration
TEX = WORK + "/tex"; os.makedirs(TEX, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=WORK + "/01.blend")
D = bpy.data.objects; rig = D["FielderRig" if FIELDER else "BowlerRig"]; body = D["Body"]
t0 = time.time()
def log(s): print("[%.1fs] %s" % (time.time() - t0, s))

def active(o):
    bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o
def verts(o):
    a = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get("co", a); return a.reshape(-1, 3)
def setv(o, a): o.data.vertices.foreach_set("co", a.ravel()); o.data.update()
def norms(o):
    a = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get("normal", a); return a.reshape(-1, 3)
def gw(o, name):
    g = o.vertex_groups.get(name); r = np.zeros(len(o.data.vertices), np.float32)
    if g:
        for v in o.data.vertices:
            for q in v.groups:
                if q.group == g.index: r[v.index] = q.weight
    return r
def copy_weights(dst, src, idx=None):
    kd = KDTree(len(src.data.vertices))
    for v in src.data.vertices: kd.insert(v.co, v.index)
    kd.balance(); names = {g.index: g.name for g in src.vertex_groups}
    for v in dst.data.vertices:
        acc = {}
        for co, i, d in kd.find_n(v.co, 3):
            for q in src.data.vertices[i].groups:
                acc[names[q.group]] = acc.get(names[q.group], 0) + q.weight / (d + 1e-3)
        s = sum(acc.values())
        for n, w in acc.items():
            if n in rig.data.bones and w / s > .01:
                (dst.vertex_groups.get(n) or dst.vertex_groups.new(name=n)).add([v.index], w / s, "REPLACE")

# ---- body: bake shape, keep only what clothing does not hide ------------------------------
active(body); bpy.ops.object.shape_key_remove(all=True, apply_mix=True)

for m in list(body.modifiers):
    if m.type == "MASK": bpy.ops.object.modifier_apply(modifier=m.name)
log("body faces %d" % len(body.data.polygons))

# ---- garment fit ----------------------------------------------------------------------------
kit = D["male_casualsuit04"]; kit.name = "Kit"
co, no = verts(kit), norms(kit); z = co[:, 2]
uvs = np.zeros((len(co), 2)); 
for l in kit.data.loops: uvs[l.vertex_index] = kit.data.uv_layers.active.data[l.index].uv
shirt = uvs[:, 1] > .60
torso = shirt & (np.abs(co[:, 0]) < .21)
off = np.where(shirt, .004 + .007 * smooth(1.35, 1.05, z), .004 + .007 * smooth(.55, .12, z))
off = np.where(shirt, off + .006 * smooth(1.10, 1.02, z), off - .014 * smooth(.955, .985, z))   # waistband tucks under the shirt
co = co + no * off[:, None]
co[torso, 1] += np.where(co[torso, 1] > 0, .006, -.004)             # drape clear of the chest and back
co[shirt, 2] -= .060 * smooth(1.17, 1.04, co[shirt, 2])                  # longer body: stays covered when the arm goes up
setv(kit, co)
active(kit)
if not FIELDER:
    md = kit.modifiers.new("sub", "SUBSURF"); md.levels = 1; md.uv_smooth = "PRESERVE_BOUNDARIES"
    bpy.ops.object.modifier_move_to_index(modifier="sub", index=0); bpy.ops.object.modifier_apply(modifier="sub")

def fold_height(p):
    """Fabric relief in metres. Shared by the mesh and the normal map so both agree."""
    x, y, z = p[..., 0], p[..., 1], p[..., 2]; ax = np.abs(x)
    leg = z < 1.03
    q = p + (fbm(p, (9, 9, 9), 40)[..., None] - .5) * .09
    f = lambda pt, fr, sd: smooth(.25, .95, ridge(noise(pt, fr, sd))) ** 1.4
    ankle = f(q, (5, 5, 24), 1) * smooth(.42, .1, z) * .0060
    knee = f(q, (7, 7, 17), 2) * band(z, .52, .05, .12) * .0034
    hip = f(q + np.stack([z * 0, z * 0, ax * .9], -1), (8, 8, 15), 3) * smooth(.70, .92, z) * .0030
    drape = noise(q, (15, 15, 2.6), 4) * .0040
    legs = ankle + knee + hip + drape
    sl = smooth(.17, .23, ax) * smooth(1.2, 1.3, z)
    diag = np.stack([x, y, z - ax * .8], -1) + (q - p)
    waist = f(diag, (6, 6, 14), 5) * smooth(1.30, 1.06, z) * .0046
    pit = f(np.stack([x, y, z + ax * 1.2], -1) + (q - p), (7, 7, 16), 6) * smooth(.07, .16, ax) * smooth(1.2, 1.32, z) * smooth(1.5, 1.4, z) * .0040
    sleeve = f(q, (14, 9, 14), 7) * sl * .0032
    body_ = noise(q, (12, 12, 3), 8) * .0036 * (1 - sl)
    return np.where(leg, legs, waist + pit + sleeve + body_)
co, no = verts(kit), norms(kit); h = fold_height(co.astype(np.float32)); setv(kit, co + no * (h - .0015)[:, None])

# ---- polo collar ------------------------------------------------------------------------------
bm = bmesh.new(); bm.from_mesh(kit.data); bvh = BVHTree.FromBMesh(bm)
ed = {e for e in bm.edges if e.is_boundary and min(v.co.z for v in e.verts) > 1.44 and max(abs(v.co.x) for v in e.verts) < .13}
ring = np.array([v.co for v in {v for e in ed for v in e.verts}]); bm.free()
cx, cy = 0., (ring[:, 1].min() + ring[:, 1].max()) / 2
ang = np.arctan2(ring[:, 0] - cx, -(ring[:, 1] - cy)); o_ = np.argsort(ang); ang, ring = ang[o_], ring[o_]
log("neck ring %d z %.3f-%.3f" % (len(ring), ring[:, 2].min(), ring[:, 2].max()))
N = 49; th = np.linspace(-np.pi + .0, np.pi, N) * .968
def rp(t): return np.array([np.interp(t, ang, ring[:, k], period=2 * np.pi) for k in range(3)])
V, F, UV = [], [], []
prof = 8
for i, t in enumerate(th):
    # t=0 is the back of the neck here, the two collar points meet at the throat
    a = t + np.pi if t < 0 else t - np.pi
    b = rp(a); out = np.array([np.sin(a), -np.cos(a), 0]); f = abs(t) / np.pi
    stand = .026 - .010 * smooth(.7, 1, f); leaf = .040 + .022 * smooth(.72, .97, f)
    pts = [b - out * .001 - [0, 0, .010], b - out * .003 + [0, 0, stand * .5], b - out * .004 + [0, 0, stand], b + out * .003 + [0, 0, stand + .004]]
    top = pts[-1]
    for k in range(1, 5):
        s = k / 4; p = top + out * (.007 + leaf * s * .62) - np.array([0, 0, leaf * s * .80])
        hit = bvh.find_nearest(Vector(p)); q, nn = np.array(hit[0]), np.array(hit[1])
        if nn @ np.array([out[0], out[1], .6]) < 0: nn = -nn
        d = (p - q) @ nn
        p = q + nn * min(max(d, .0050), .0050 + .010 * (1 - s) ** 1.5)
        pts.append(p)
    for k, p in enumerate(pts):
        V.append(p); UV.append((.81 + .15 * k / (prof - 1), .06 + .42 * i / (N - 1)))
for i in range(N - 1):
    for k in range(prof - 1):
        a = i * prof + k; F.append((a, a + prof, a + prof + 1, a + 1))
cm = bpy.data.meshes.new("Collar"); cm.from_pydata([tuple(v) for v in V], [], F); ul = cm.uv_layers.new(name="UVMap")
for l in cm.loops: ul.data[l.index].uv = UV[l.vertex_index]
collar = D.new("Collar", cm); bpy.context.scene.collection.objects.link(collar)
for p in cm.polygons: p.use_smooth = True
active(collar)
md = collar.modifiers.new("t", "SOLIDIFY"); md.thickness = .0022; md.offset = 0; bpy.ops.object.modifier_apply(modifier="t")
copy_weights(collar, kit)
bpy.ops.object.select_all(action="DESELECT"); collar.select_set(True); kit.select_set(True); bpy.context.view_layer.objects.active = kit
bpy.ops.object.join(); log("kit faces %d" % len(kit.data.polygons))

# ---- trim skin hidden inside the sleeves so a raised arm never pokes through the cloth
kv = verts(kit); arm0, arm1 = np.array([.206, 1.491]), np.array([.387, 1.285]); ad = (arm1 - arm0) / np.linalg.norm(arm1 - arm0)
def along(p): return (np.stack([np.abs(p[:, 0]), p[:, 2]], 1) - arm0) @ ad
hem = along(kv[(np.abs(kv[:, 0]) > .2) & (kv[:, 2] > 1.2)]).max(); bv, bn = verts(body), norms(body); t = along(bv)
hid = (np.abs(bv[:, 0]) > .12) & (bv[:, 2] > 1.22) & (bv[:, 2] < 1.60) & (np.abs(bv[:, 1]) < .16)
bv = bv - bn * (hid * .007 * smooth(hem - .012, hem - .035, t))[:, None]; setv(body, bv)
bmx = bmesh.new(); bmx.from_mesh(body.data); bmx.verts.ensure_lookup_table()
gone = [v for v in bmx.verts if hid[v.index] and t[v.index] < hem - .055]; bmesh.ops.delete(bmx, geom=gone, context="VERTS"); bmx.to_mesh(body.data); bmx.free(); log("sleeve hem %.3f, trimmed %d hidden verts" % (hem, len(gone)))

# ---- relax cloth weights at the shoulders and crotch so raised arms and long strides bend smoothly
def relax(o, where, rounds):
    names = [g.name for g in o.vertex_groups if g.name in rig.data.bones]; col_ = {o.vertex_groups[n].index: i for i, n in enumerate(names)}
    W = np.zeros((len(o.data.vertices), len(names)), np.float32)
    for v in o.data.vertices:
        for q in v.groups:
            if q.group in col_: W[v.index, col_[q.group]] = q.weight
    e = np.array([x.vertices[:] for x in o.data.edges]); p = verts(o); _, uq = np.unique(np.round(p, 4), axis=0, return_inverse=True); uq = uq.ravel()  # weld seams
    n = uq.max() + 1; cnt = np.bincount(uq, minlength=n)[:, None]; A = np.zeros((n, len(names)), np.float32); np.add.at(A, uq, W); A /= cnt
    m = np.zeros(n); np.maximum.at(m, uq, where(p)); eu = uq[e]; eu = eu[eu[:, 0] != eu[:, 1]]; deg = np.bincount(eu.ravel(), minlength=n)[:, None]
    for _ in range(rounds):
        B = np.zeros_like(A); np.add.at(B, eu[:, 0], A[eu[:, 1]]); np.add.at(B, eu[:, 1], A[eu[:, 0]]); A += (B / np.maximum(deg, 1) - A) * (.6 * m[:, None])
    A[A < .01] = 0
    keep = np.sort(A, axis=1)[:, -4][:, None]; A = np.where(A >= keep, A, 0); A /= A.sum(1, keepdims=True); W = A[uq]
    for i, nme in enumerate(names):
        g = o.vertex_groups[nme]; g.remove(range(len(W)))
        for vi in np.nonzero(W[:, i])[0]: g.add([int(vi)], float(W[vi, i]), "REPLACE")
relax(kit, lambda p: smooth(.10, .16, np.abs(p[:, 0])) * smooth(1.22, 1.30, p[:, 2]) * smooth(.33, .27, np.abs(p[:, 0])), 14)
relax(kit, lambda p: smooth(.09, .05, np.abs(p[:, 0])) * smooth(.82, .87, p[:, 2]) * smooth(1.0, .96, p[:, 2]), 6)

# ---- kit textures -------------------------------------------------------------------------------
S = 1024 if DRAFT else 2048
co, no, tv, tuv = mesh_arrays(kit)
R, M = raster(tuv, np.concatenate([co[tv], no[tv]], 2), S)
P, Nn = R[..., :3], R[..., 3:]; x, y, z = P[..., 0], P[..., 1], P[..., 2]; ax = np.abs(x)
U = (np.arange(S) + .5) / S; uu, vv = np.meshgrid(U, U)
isC = (uu > .79) & (vv < .52) & M; isS = (vv > .60) & M; isT = M & ~isC & ~isS
BLUE, NAVY, WHITE, ORANGE = [np.array(c, np.float32) / 255 for c in ((18, 84, 206), (10, 48, 140), (240, 243, 247), (250, 118, 24))]
col = np.ones((S, S, 3), np.float32) * BLUE
front = isS & (Nn[..., 1] < -.15); back = isS & (Nn[..., 1] > .15)
# darker breathable side panels with a clean orange edge
side = isS * smooth(.128, .134, ax) * smooth(1.36, 1.30, z) * (ax < .2)
col = mix(col, NAVY, side * .75)
# one shoulder flash: white with an orange edge
sh = isS & (Nn[..., 2] > .2) & (z > 1.40)
col = mix(col, WHITE, sh * band(y, .012, .008, .001)); col = mix(col, ORANGE, sh * band(y, .028, .003, .001))
ed = edge_dist(M, 16) * (2048 / S)
# sleeve hems and shirt hem
col = mix(col, ORANGE, isS * smooth(1.046, 1.043, z) * (ax < .22) * .0)
# lettering
def put(mask, asp, cx, cz, w, where, sgn, c, out_c=None, ow=.05):
    global col
    hh = w / asp; u = (x * sgn - cx) / w + .5; v = (z - cz) / hh + .5
    if out_c is not None:
        b = smooth(.10, .16, blur(mask, 6)); col = mix(col, out_c, stamp(b, u, v) * where)
    col = mix(col, c, stamp(mask, u, v) * where)
m1, a1 = text_mask("STRIKERS", bold=.016); put(m1, a1, 0, 1.265, .285, front, 1, ORANGE, WHITE)
if FIELDER: put(m1, a1, 0, 1.36, .285, back, -1, ORANGE, WHITE)
else:
    m2, a2 = text_mask("VOLT"); put(m2, a2, 0, 1.415, .125, back, -1, WHITE)
    m3, a3 = text_mask("27", bold=.02); put(m3, a3, 0, 1.275, .185, back, -1, ORANGE, WHITE)
# original crest: shield, ball and seam
g = np.linspace(-1, 1, 256); X, Y = np.meshgrid(g, g)
shield = (np.abs(X) < .82 * np.sqrt(np.clip((Y + 1.0) / 1.1, 0, 1))) & (Y < .92) & (Y > -1)
inner = (np.abs(X) < .70 * np.sqrt(np.clip((Y + .84) / 1.1, 0, 1))) & (Y < .80)
ballm = np.hypot(X, Y - .12) < .42; seam = (np.abs(X + .55 - .55 * np.cos((Y - .12) * 1.5)) < .05) & ballm
for m, c in ((shield, WHITE), (inner, NAVY), (ballm, ORANGE), (seam, WHITE)):
    col = mix(col, c, stamp(m.astype(np.float32), (x - .085) / .062 + .5, (z - 1.375) / .070 + .5) * front)
mk = ((np.abs(X - Y * .45 + .35) < .17) | (np.abs(X - Y * .45 - .25) < .17)) & (np.abs(Y) < .8)
col = mix(col, WHITE, stamp(mk.astype(np.float32), (x + .085) / .036 + .5, (z - 1.375) / .030 + .5) * front)
col = mix(col, WHITE, stamp(mk.astype(np.float32), (x - .155) / .030 + .5, (z - .80) / .026 + .5) * (isT & (Nn[..., 1] < 0)))
# trousers: twin side stripe (white + orange), measured around the leg axis
lx = np.interp(z, [.077, .539, 1.003], [.205, .156, .125]); ly = np.interp(z, [.077, .539, 1.003], [-.012, -.030, .000])
outer = isT & (Nn[..., 0] * np.sign(x) > .45) & (ax > lx) & (z < 1.03)
col = mix(col, WHITE, outer * band(y - ly, -.004, .008, .001)); col = mix(col, ORANGE, outer * band(y - ly, .016, .003, .001))
col = mix(col, NAVY, isT * smooth(1.012, 1.016, z) * .8)
# collar: blue leaf, orange piping on the outer edge
cu = (uu - .81) / .15; cv = (vv - .06) / .42
col = mix(col, BLUE * .92, isC * 1.); col = mix(col, ORANGE, isC * np.maximum(band(cu, .955, .018, .01), 0)); col = mix(col, WHITE, isC * band(cu, .89, .014, .01))
# relief
H = fold_height(P)
pl = front & (z > 1.40) & (z < 1.60); plk = band(ax, .0, .014, .0015) * pl
H = H + plk * .0014
btn = 0
for bz in (1.417, 1.458, 1.499):
    d = np.hypot(x, z - bz); b = pl * smooth(.0062, .0052, d); btn = btn + b
    H = H + b * .0012 - pl * smooth(.0014, .0008, d) * .0012
col = mix(col, WHITE, btn * .95)
st = isS | isT
seamg = st * band(ed, 5, .6, 1.2); H = H - seamg * .0007                         # construction seams at panel edges
stitch = st * band(ed, 10, .5, .8) * ((uu * S + vv * S) % 7 < 4.5); H = H + stitch * .0003
weave = (np.sin(uu * S * np.pi / 2) * np.sin(vv * S * np.pi / 2)) * .000035; H = H + weave * st
H = np.where(isC, (np.sin(cv * 420) * .00005) - band(cu, .86, .006, .01) * .0005, H)
H = np.where(M, H, 0).astype(np.float32)
nm = normal_map(H, P, M)
low = H - blur(H, 14)
shade = 1 + np.clip(low / .009, -.13, .035); fab = .94 + .12 * (.6 * noise(P, (520, 520, 180), 20) + .4 * noise(P, (90, 90, 40), 21))
col = col * shade[..., None] * fab[..., None]; col = mix(col, col * .72, stitch * .5 + seamg * .6)
under = smooth(1.40, 1.30, z) * smooth(.15, .19, ax) * isS; col = col * (1 - .18 * under)[..., None]
occ = np.clip(1 + np.clip(low / .003, -.45, 0) - .25 * under, 0, 1)
rough = np.clip(.74 + .08 * (fab - 1) * 10 - .06 * side, .55, .95)
save_px("kit_color", pad(col, M), TEX + "/kit_basecolor.png")
save_px("kit_normal", pad(nm, M), TEX + "/kit_normal.png", "Non-Color")
save_px("kit_orm", pad(np.dstack([occ, rough, np.zeros_like(occ)]).astype(np.float32), M), TEX + "/kit_orm.png", "Non-Color")
log("kit textures")

# ---- skin ------------------------------------------------------------------------------------------
sk = ASSETS + "/skins/"
def skin(n):
    import glob; return load_px(glob.glob(sk + n + "/*diffuse*.png")[0], S)[..., :3]
A, B = skin("young_caucasian_male"), skin("young_african_male")
c = A * .47 + B * .53
lum = c.mean(-1, keepdims=True); c = lum + (c - lum) * 1.12
c = c * np.array([.985, .925, .86], np.float32)
co, no, tv, tuv = mesh_arrays(body)
la = np.maximum(gw(body, "lips"), 0); ear = gw(body, "ears")
R, M = raster(tuv, np.concatenate([co[tv], no[tv], np.maximum(la, ear)[tv][..., None], la[tv][..., None]], 2), S)
P, L, LIP = R[..., :3], R[..., 6], R[..., 7]; Nn = R[..., 3:6]
FACE = np.array([0, -.0024, .0204], np.float32) if FIELDER else np.zeros(3, np.float32)   # his lips and chin relative to the bowler's
def beard_mask(p, lip):
    p = p + FACE
    x, y, z = np.abs(p[..., 0]), p[..., 1], p[..., 2]
    wob = (fbm(p, (120, 120, 120), 50) - .5) * .010
    top = np.interp(y, [-.150, -.130, -.110, -.092, -.076, -.066], [1.676, 1.668, 1.664, 1.674, 1.702, 1.742]) + wob
    bot = np.interp(y, [-.150, -.110, -.080, -.062], [1.602, 1.606, 1.628, 1.652]) + wob
    j = smooth(.010, -.008, z - top) * smooth(-.008, .008, z - bot) * smooth(-.056, -.066, y + wob)
    chin = smooth(1.600, 1.616, z) * smooth(1.654, 1.642, z + wob * .5) * smooth(-.120, -.140, y)
    mou = smooth(1.673, 1.679, z) * smooth(1.692, 1.684, z + x * .10 + wob * .5) * smooth(.042, .030, x) * smooth(-.125, -.14, y) * (1 - .55 * band(x, 0, .0015, .004))
    gt = band(x + (1.665 - z) * .12, .0385, .004, .009) * smooth(1.63, 1.64, z) * smooth(1.689, 1.674, z) * smooth(-.105, -.125, y)
    soul = band(x, 0, .006, .009) * smooth(1.640, 1.646, z) * smooth(1.657, 1.651, z) * smooth(-.14, -.15, y)
    bare = band(x, .017, .004, .010) * band(z, 1.6490, .0015, .006) * smooth(-.14, -.15, y) * .7
    return np.clip(np.maximum.reduce([j, chin, mou, gt, soul]) - bare, 0, 1) * (1 - smooth(.15, .6, lip)) * (p[..., 2] > 1.58)
BM = beard_mask(P, L) * M
strand = noise(P, (900, 900, 260), 11) * .6 + noise(P, (1500, 1500, 500), 12) * .4
dens = np.clip(BM * 1.25 - (1 - strand) * .45, 0, 1)
c = mix(c, np.array([.055, .042, .037], np.float32), np.clip(dens * .72 + BM * .20, 0, .88))
warm = smooth(.10, .0, np.hypot(np.abs(P[..., 0]) - .045, P[..., 2] - 1.70) * 2.2) * (P[..., 1] < -.1) * (1 - BM)
c = c * (1 + warm[..., None] * np.array([.04, -.01, -.02], np.float32))
pores = noise(P, (1300, 1300, 1300), 14); mott = fbm(P, (60, 60, 60), 15)
c = c * (.965 + .05 * mott + .02 * pores)[..., None]
g = A.mean(-1); hi = g - blur(g, 5)
H = (hi * .0022 + pores * .00009 + dens * strand * .0007) * M
nm = normal_map(H.astype(np.float32), P, M)
rg = .50 + .10 * mott + BM * .22 - .06 * smooth(.02, .0, np.abs(P[..., 0])) * (P[..., 2] > 1.68) - .10 * smooth(.2, .7, LIP)
e0, e1 = np.array([-.387, -.021, 1.285]), np.array([-.527, -.220, 1.151]); wl = np.linalg.norm(e1 - e0); wt = (P - e0) @ (e1 - e0) / wl       # right wristband
wb = (not FIELDER) * band(wt, wl - .030, .0085, .0008) * (P[..., 0] < -.45) * M; c = mix(c, np.array([.035, .035, .04], np.float32), wb); rg = rg + wb * .25
save_px("skin_color", pad(c.astype(np.float32), M), TEX + "/skin_basecolor.png")
save_px("skin_normal", pad(nm, M), TEX + "/skin_normal.png", "Non-Color")
save_px("skin_orm", pad(np.dstack([np.ones_like(rg), np.clip(rg, .3, .9), rg * 0]).astype(np.float32), M), TEX + "/skin_orm.png", "Non-Color")
log("skin textures")

# ---- beard shells: four layers of real geometry over the jaw --------------------------------------
va = verts(body).astype(np.float32); vn = norms(body); vm = beard_mask(va, np.maximum(la, ear))
faces = [p for p in body.data.polygons if max(vm[i] for i in p.vertices) > .12]
ul = body.data.uv_layers.active.data
fu = np.array([ul[i].uv for p in faces for i in p.loop_indices]); lo, hi_ = fu.min(0) - .004, fu.max(0) + .004
V, F, UV = [], [], []; LAY = 2 if FIELDER else 4
for k in range(LAY):
    q = np.array([(k % 2) * .5, (k // 2) * .5]); mp = {}
    for p in faces:
        f = []
        for vi, li in zip(p.vertices, p.loop_indices):
            key = (vi, tuple(np.round(ul[li].uv, 5)))
            if key not in mp:
                mp[key] = len(V); V.append(va[vi] + vn[vi] * (.0004 + .0008 * k) * (.35 + .65 * vm[vi]) + np.array([0, 0, -.0005 * k * vm[vi]]))
                UV.append(q + (np.array(ul[li].uv) - lo) / (hi_ - lo) * .49 + .005)
            f.append(mp[key])
        F.append(f)
bmh = bpy.data.meshes.new("Beard"); bmh.from_pydata([tuple(v) for v in V], [], F); u2 = bmh.uv_layers.new(name="UVMap")
for l in bmh.loops: u2.data[l.index].uv = UV[l.vertex_index]
for p in bmh.polygons: p.use_smooth = True
beard = D.new("Beard", bmh); bpy.context.scene.collection.objects.link(beard); beard.parent = rig
g = beard.vertex_groups.new(name="head"); g.add(range(len(V)), 1, "REPLACE"); beard.modifiers.new("Armature", "ARMATURE").object = rig
BS = 512 if DRAFT else 1024; co, no, tv, tuv = mesh_arrays(beard); R, M2 = raster(tuv, co[tv], BS)
U = (np.arange(BS) + .5) / BS; uu, vv = np.meshgrid(U, U); layer = (uu > .5) + 2 * (vv > .5)
mk = beard_mask(R, np.zeros(M2.shape)); s = noise(R, (1000, 1000, 330), 11) * .65 + noise(R, (1700, 1700, 600), 12) * .35
al = np.where(M2, smooth(-.06, .06, s * (.35 + .65 * mk) - (.46 + .085 * layer) + .1 * (mk - .5)) * smooth(.12, .5, mk), 0)
bc = np.ones((BS, BS, 3), np.float32) * np.array([.050, .038, .034]) * (.42 + .30 * s)[..., None]
save_px("beard", np.dstack([bc, al]).astype(np.float32), TEX + "/beard_basecolor.png"); log("beard faces %d" % len(F))

# ---- shoes: repainted from scratch, no donor branding ------------------------------------------------
shoe = D["shoes05"]; shoe.name = "Shoes"; S2 = 512 if DRAFT else 1024
co, no, tv, tuv = mesh_arrays(shoe); R, M = raster(tuv, np.concatenate([co[tv], no[tv]], 2), S2)
P, Nn = R[..., :3], R[..., 3:]; x, y, z = np.abs(P[..., 0]), P[..., 1], P[..., 2]
print("SHOE", co.min(0), co.max(0))
U = (np.arange(S2) + .5) / S2; uu, vv = np.meshgrid(U, U)
sock = (uu > .76) & (vv < .16); sole = (Nn[..., 2] < -.6) & (z < .03)
W = np.array([.90, .91, .92], np.float32); SB = np.array([.055, .27, .74], np.float32); SO = ORANGE
c = np.ones((S2, S2, 3), np.float32) * W; cxs = np.interp(y, [-.25, -.10, .07], [.206, .210, .205])
donor = load_px(ASSETS + "/clothes/shoes05/shoes05_diffuse.png", S2)[..., :3].mean(-1); topz = (Nn[..., 2] > .55) & ~sole & ~sock
d = donor - blur(donor, 9); det = np.clip(d, -.22, .12) * topz * smooth(.040, .028, np.abs(x - cxs))   # laces and tongue relief only
s = (y + .23) / .30; curve = .034 + .034 * np.clip(s, 0, 1.1) ** 1.6                                       # single sweeping flash
fl = band(z, curve, .0065 * np.clip(1.25 - s, .2, 1), .001) * (np.abs(Nn[..., 2]) < .75) * smooth(-.19, -.17, y) * smooth(.05, .04, y)
c = mix(c, SB, fl); c = mix(c, SO, band(z, curve + .0115, .0016, .0008) * (np.abs(Nn[..., 2]) < .75) * smooth(-.17, -.15, y) * smooth(.035, .025, y))
heel = smooth(.035, .042, y) * (z > .03); c = mix(c, SB, heel * .95)
c = mix(c, np.array([.97, .97, .98], np.float32), (z < .026) & ~sole); c = mix(c, SB, band(z, .0085, .0030, .0008) * ~sole)
tread = (np.sin(y * 330 + np.sin(x * 210) * 1.6) > -.25); c = np.where(sole[..., None], np.where(tread[..., None], SB * .85, SB * .5), c)
c = np.where(sock[..., None], np.array([.88, .89, .91]), c)
H = det * .003 - band(z, .026, .0007, .0009) * ~sole * .0012 + fl * .0005 + (noise(P, (700, 700, 700), 30) - .5) * .00012 + (sole & tread) * .002
toe = band(y, -.165 - .25 * (x - cxs) ** 2 / .03, .0008, .0008) * (z > .03); H = H - toe * .0009
scuff = fbm(P, (55, 55, 90), 31); c = c * (1 + det * 1.4 - .06 * toe - .07 * scuff * smooth(.06, .02, z))[..., None]
save_px("shoe_color", pad(np.clip(c, 0, 1).astype(np.float32), M), TEX + "/shoes_basecolor.png")
save_px("shoe_normal", pad(normal_map(H.astype(np.float32), P, M), M), TEX + "/shoes_normal.png", "Non-Color"); log("shoes")

# ---- hair, brows, lashes: near-black with soft highlights ------------------------------------------------
def dark(src, dst, gain, tint=(.95, .92, .98), size=None, again=1.):
    a = load_px(src, size); l = a[..., :3].mean(-1); l = np.clip(l * gain, 0, 1)
    a[..., :3] = (.012 + l[..., None] * np.array(tint, np.float32)); a[..., 3] = np.clip(a[..., 3] * again, 0, 1); save_px("h", a, dst)
HN = 1024
hs = load_px(ASSETS + "/hair/short02/short02_diffuse.png", HN); hl = hs[..., :3].mean(-1)
rel = hl - blur(hl, 8); hs[..., 3] = np.clip(hs[..., 3] * 1.1, 0, 1)
hs[..., :3] = np.clip(.045 + rel[..., None] * .75 + hl[..., None] * .12, .01, 1) * np.array([1.0, .90, .84]); save_px("h", hs, TEX + "/hair_basecolor.png")
gx = np.roll(rel, -1, 1) - np.roll(rel, 1, 1); gy = np.roll(rel, -1, 0) - np.roll(rel, 1, 0)
hn = np.dstack([-gx * 5, -gy * 5, np.ones_like(gx)]); hn /= np.linalg.norm(hn, axis=-1, keepdims=True); save_px("hn", (hn * .5 + .5).astype(np.float32), TEX + "/hair_normal.png", "Non-Color")
# strand card texture: tapered, slightly wavy strands on transparent ground
rg_ = np.random.default_rng(3); CW, CH = 256, 512; ca = np.zeros((CH, CW), np.float32); cb = np.zeros((CH, CW), np.float32); yy = np.arange(CH) / CH; xs_ = np.arange(CW)
for i in range(46):
    x0 = rg_.normal(.5, .19); ph, amp, ln, wd = rg_.random() * 6.28, rg_.uniform(.01, .035), rg_.uniform(.6, 1), rg_.uniform(1.0, 2.0)
    px_ = (x0 + (x0 - .5) * -.35 * yy + amp * np.sin(yy * 7 + ph)) * CW; w_ = wd * np.clip((ln - yy) * 5, 0, 1); br = rg_.uniform(.03, .10)
    a_ = np.clip(w_[:, None] - np.abs(xs_[None] - px_[:, None]) + .5, 0, 1); cb = np.where(a_ > .3, br, cb); ca = np.maximum(ca, a_)
save_px("cards", np.dstack([np.maximum(cb, .035)[..., None] * np.array([1, .9, .84]), ca]).astype(np.float32), TEX + "/strand_basecolor.png")
import glob
dark(glob.glob(ASSETS + "/eyebrows/eyebrow012/*.png")[0], TEX + "/brow_basecolor.png", .30, size=512, again=1.05)
dark(glob.glob(ASSETS + "/eyelashes/eyelashes02/*.png")[0], TEX + "/lash_basecolor.png", .1, size=512, again=.72)
ey = load_px(ASSETS + "/eyes/materials/brown_eye.png", 512); sat = ey[..., :3].max(-1) - ey[..., :3].min(-1); iris = smooth(.10, .28, sat) * (ey[..., 0] < .75)
el = ey[..., :3].mean(-1); ey[..., :3] = mix(ey[..., :3], el[..., None] * np.array([1.55, .92, .55], np.float32) * .85, iris); save_px("eye", ey, TEX + "/eye_basecolor.png")

if FIELDER:
    from cap import build_cap
    cap = build_cap(rig, body, D["short02"], D["high-poly"], TEX, DRAFT); log("cap")
else:
    hair = D["short02"]; bmb = bmesh.new(); bmb.from_mesh(body.data); bb = BVHTree.FromBMesh(bmb); hc = verts(hair)
    for i, p in enumerate(hc):
        q, n_, _, d = bb.find_nearest(Vector(p)); q = np.array(q); k = .50 + .42 * smooth(1.785, 1.835, p[2]); hc[i] = q + (p - q) * k + np.array(n_) * .0012
    setv(hair, hc); bmb.free(); hair.data.calc_loop_triangles()
    bmh2 = bmesh.new(); bmh2.from_mesh(hair.data); bmh2.normal_update(); hbv = BVHTree.FromBMesh(bmh2)
    rg_ = np.random.default_rng(11); tri = hair.data.loop_triangles; ar = np.array([t.area for t in tri]); hv = verts(hair); V, F, UV = [], [], []; ctr = np.array([0, -.02, 1.775])
    for t in rg_.choice(len(tri), 1500, p=ar / ar.sum()):
        w = rg_.dirichlet((1, 1, 1)); p = w @ hv[list(tri[t].vertices)]; up = smooth(1.77, 1.84, p[2])
        if p[2] < 1.735 and p[1] < -.03 or p[2] < 1.70: continue
        n_ = p - ctr; n_ /= np.linalg.norm(n_)
        flow = np.array([p[0] * 3 + rg_.normal(0, .5), -.9 * up + .25 * (1 - up) + rg_.normal(0, .45), -.9 + .5 * up]); flow -= n_ * (flow @ n_); flow /= np.linalg.norm(flow) + 1e-6
        ln, wd, lift, curl = rg_.uniform(.016, .026) * (1 + .5 * up) * (1 - .45 * (p[2] < 1.72)), rg_.uniform(.010, .016), rg_.uniform(.001, .0035) * (1 + 1.6 * up), rg_.uniform(-1.1, 1.1); side_ = np.cross(n_, flow); SEG = 4; b0 = len(V)
        for k in range(SEG + 1):
            s_ = k / SEG; an = curl * s_; dr = flow * np.cos(an) + side_ * np.sin(an); sd = np.cross(n_, dr)
            c_ = p + dr * ln * s_ + n_ * (lift * np.sin(s_ * 3.0) + .0006)
            q, qn, _, d = hbv.find_nearest(Vector(c_)); q = np.array(q)
            if (c_ - q) @ n_ < .0004: c_ = q + n_ * .0004
            for e in (-1, 1): V.append(c_ + sd * wd * .5 * e * (1 - .35 * s_)); UV.append((.5 + .5 * e, s_ * .98 + .01))
        for k in range(SEG): F.append((b0 + 2 * k, b0 + 2 * k + 1, b0 + 2 * k + 3, b0 + 2 * k + 2))
    cme = bpy.data.meshes.new("HairCards"); cme.from_pydata([tuple(v) for v in V], [], F); u3 = cme.uv_layers.new(name="UVMap")
    for l in cme.loops: u3.data[l.index].uv = UV[l.vertex_index]
    # shade the cards with the scalp's outward normal so they blend with the hair underneath
    nn_ = np.array(V) - ctr; nn_ /= np.linalg.norm(nn_, axis=1, keepdims=True)
    for p in cme.polygons: p.use_smooth = True
    cme.normals_split_custom_set_from_vertices([tuple(v) for v in nn_])
    cards = D.new("HairCards", cme); bpy.context.scene.collection.objects.link(cards); cards.parent = rig
    cards.vertex_groups.new(name="head").add(range(len(V)), 1, "REPLACE"); cards.modifiers.new("Armature", "ARMATURE").object = rig; log("hair cards %d" % len(F))

if not FIELDER:
    # ---- white ball with a raised stitched seam ---------------------------------------------------------------
    bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=48, radius=.036); ball = bpy.context.object; ball.name = "BowlerBall"
    c0 = verts(ball); r = np.linalg.norm(c0, axis=1); lat = c0[:, 2]
    c0 *= (1 + .020 * band(np.abs(lat), .0032, .0022, .0014))[:, None]; setv(ball, c0); bpy.ops.object.shade_smooth()
    w, hh = 1024, 512; u, v = np.meshgrid((np.arange(w) + .5) / w, (np.arange(hh) + .5) / hh); la_ = (v - .5) * np.pi * .036
    c = np.ones((hh, w, 3), np.float32) * np.array([.90, .885, .84]); sp = np.stack([np.cos(u * 6.2832) * np.sin(v * 3.1416), np.sin(u * 6.2832) * np.sin(v * 3.1416), np.cos(v * 3.1416)], -1).astype(np.float32)
    c *= (.93 + .1 * fbm(sp, (9, 9, 9), 33))[..., None]
    for off_ in (-.0066, -.0038, -.0012, .0012, .0038, .0066):
        stt = band(la_, off_, .0005, .0003) * (np.sin(u * 6.2832 * 80) > -.2); c = mix(c, np.array([.42, .40, .36], np.float32), stt * .75)
    save_px("ball", c.astype(np.float32), TEX + "/ball_basecolor.png"); log("ball")

# ---- materials ------------------------------------------------------------------------------------------------
def mat(name, base, nrm=None, orm=None, rough=.6, alpha=None, ns=1., spec=.5, double=False):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes["Principled BSDF"]
    def tex(f, cs):
        t = nt.nodes.new("ShaderNodeTexImage"); t.image = bpy.data.images.load(f"{TEX}/{f}.png"); t.image.colorspace_settings.name = cs; t.image.name = f; return t
    t = tex(base, "sRGB"); nt.links.new(t.outputs[0], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = 0; b.inputs["Specular IOR Level"].default_value = spec
    if nrm:
        n = nt.nodes.new("ShaderNodeNormalMap"); n.inputs[0].default_value = ns; nt.links.new(tex(nrm, "Non-Color").outputs[0], n.inputs[1]); nt.links.new(n.outputs[0], b.inputs["Normal"])
    if orm:
        s = nt.nodes.new("ShaderNodeSeparateColor"); nt.links.new(tex(orm, "Non-Color").outputs[0], s.inputs[0]); nt.links.new(s.outputs[1], b.inputs["Roughness"])
        grp = bpy.data.node_groups.get("glTF Material Output")
        if not grp:
            grp = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree"); grp.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
        gn = nt.nodes.new("ShaderNodeGroup"); gn.node_tree = grp; nt.links.new(s.outputs[0], gn.inputs[0])
    if alpha:
        r = nt.nodes.new("ShaderNodeMath"); r.operation = "GREATER_THAN"; r.inputs[1].default_value = alpha
        nt.links.new(t.outputs[1], r.inputs[0]); nt.links.new(r.outputs[0], b.inputs["Alpha"])
    m.use_backface_culling = not double
    return m
for o, m in ((body, mat("Skin", "skin_basecolor", "skin_normal", "skin_orm", ns=.8)), (kit, mat("Kit", "kit_basecolor", "kit_normal", "kit_orm", double=True, spec=.35)),
             (shoe, mat("Shoes", "shoes_basecolor", "shoes_normal", rough=.42)), (D["high-poly"], mat("Eyes", "eye_basecolor", rough=.12, alpha=.5)),
             (D["short02"], mat("Hair", "hair_basecolor", "hair_normal", rough=.78, alpha=.42, double=True, spec=.10)), (cap, mat("Cap", "cap_basecolor", "cap_normal", rough=.8, double=True, spec=.3)) if FIELDER else (cards, mat("HairCards", "strand_basecolor", rough=.72, alpha=.4, double=True, spec=.10)),
             (D["eyebrow012"], mat("Brows", "brow_basecolor", rough=.7, alpha=.35, double=True, spec=.2)), (D["eyelashes02"], mat("Lashes", "lash_basecolor", rough=.7, alpha=.35, double=True, spec=.2)),
             (beard, mat("Beard", "beard_basecolor", rough=.7, alpha=.45, double=True, spec=.25)), *([] if FIELDER else [(ball, mat("Ball", "ball_basecolor", rough=.38))])):
    o.data.materials.clear(); o.data.materials.append(m)
    for p in o.data.polygons: p.material_index = 0
for a, b in (("high-poly", "Eyes"), ("short02", "Hair"), ("eyebrow012", "Brows"), ("eyelashes02", "Lashes")): D[a].name = b
LIFT = .0183                                                                       # soles sit exactly on z = 0
for o in D:
    if o.type == "MESH" and o.name != "BowlerBall": setv(o, verts(o) + np.array([0, 0, LIFT]))
active(rig); bpy.ops.object.mode_set(mode="EDIT")
for b in rig.data.edit_bones: b.use_connect = False
for b in rig.data.edit_bones:
    if b.name != "Root": b.head.z += LIFT; b.tail.z += LIFT
rt = rig.data.edit_bones["Root"]; rt.head = (0, 0, 0); rt.tail = (0, .1, 0)
bpy.ops.object.mode_set(mode="OBJECT")
if not FIELDER: ball.location = (.6, 0, .036)
tris = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in D if o.type == "MESH"}; print("TRIS", tris, sum(tris.values()))
bpy.ops.wm.save_as_mainfile(filepath=WORK + "/02.blend"); log("saved")
