"""Step 2: polo neckline, hat, sunglasses, belt, radio and earpiece as geometry; all PBR textures."""
import glob, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "bowler"))
from common import *
from paint import *
import bmesh
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

DRAFT = "draft" in args()
TEX = WORK + "/tex"; os.makedirs(TEX, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=WORK + "/01.blend")
D = bpy.data.objects; rig = D["UmpireRig"]; body = D["Body"]; SC = bpy.context.scene.collection
def active(o): bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o
def verts(o): a = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get("co", a); return a.reshape(-1, 3)
def norms(o): a = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get("normal", a); return a.reshape(-1, 3)
def setv(o, a): o.data.vertices.foreach_set("co", a.ravel()); o.data.update()
def bvh(o): bm = bmesh.new(); bm.from_mesh(o.data); t = BVHTree.FromBMesh(bm); bm.free(); return t
def gw(o, name):
    g = o.vertex_groups.get(name); r = np.zeros(len(o.data.vertices), np.float32)
    for v in o.data.vertices if g else ():
        for q in v.groups:
            if q.group == g.index: r[v.index] = q.weight
    return r

active(body); bpy.ops.object.shape_key_remove(all=True, apply_mix=True)
for m in list(body.modifiers):
    if m.type == "MASK": bpy.ops.object.modifier_apply(modifier=m.name)
print("body faces", len(body.data.polygons))
bt = bvh(body)

# ---- garment: close the shirt into a polo neckline, drape clear of the skin -------------------------------
kit = D["male_casualsuit01"]; kit.name = "Uniform"
co, no = verts(kit), norms(kit); uvs = np.zeros((len(co), 2))
for l in kit.data.loops: uvs[l.vertex_index] = kit.data.uv_layers.active.data[l.index].uv
trous = (uvs[:, 0] > .355) & (uvs[:, 0] < .715)
co = co + no * np.where(trous, .004, .003)[:, None]
fr = smooth(-.02, -.07, co[:, 1]) * smooth(.115, .055, np.abs(co[:, 0])) * smooth(1.385, 1.43, co[:, 2])
co[:, 0] *= 1 - .52 * fr; co[:, 1] -= .006 * fr
for i in np.nonzero((co[:, 2] > 1.36) & (np.abs(co[:, 0]) < .10))[0]:                                             # keep cloth outside the neck
    q, n, _, d = bt.find_nearest(Vector(co[i]))
    if q is not None and q.z > 1.40:
        dist = (Vector(co[i]) - q).dot(n)
        if dist < .0045: co[i] += np.array(n) * (.0045 - dist)
low = trous & (co[:, 2] < .16); co[low, 2] -= .016 * smooth(.16, .09, co[low, 2])     # trouser break over the shoe
setv(kit, co)

# ---- drop skin that clothing always covers, so it can never poke through a moving shirt -------------------
kb = bvh(kit); bvx, bnx = verts(body), norms(body); hid = np.zeros(len(bvx), bool)
for i in np.nonzero(bvx[:, 2] < 1.52)[0]:
    o_, d_ = Vector(bvx[i]), Vector(bnx[i]); hid[i] = kb.ray_cast(o_ - d_ * .004, d_, .07)[0] is not None
be = np.array([e.vertices[:] for e in body.data.edges])
for _ in range(2): bare = be[hid[be[:, 0]] != hid[be[:, 1]]].ravel(); hid[bare] = False
bm = bmesh.new(); bm.from_mesh(body.data); bm.verts.ensure_lookup_table(); bmesh.ops.delete(bm, geom=[bm.verts[int(i)] for i in np.nonzero(hid)[0]], context="VERTS"); bm.to_mesh(body.data); bm.free(); print("hidden skin removed", hid.sum())

# ---- relax cloth weights so raised arms bend smoothly ------------------------------------------------------
def relax(o, where, rounds):
    names = [g.name for g in o.vertex_groups if g.name in rig.data.bones]; col_ = {o.vertex_groups[n].index: i for i, n in enumerate(names)}
    W = np.zeros((len(o.data.vertices), len(names)), np.float32)
    for v in o.data.vertices:
        for q in v.groups:
            if q.group in col_: W[v.index, col_[q.group]] = q.weight
    e = np.array([x.vertices[:] for x in o.data.edges]); p = verts(o); m = where(p); deg = np.bincount(e.ravel(), minlength=len(p))[:, None]
    for _ in range(rounds):
        B = np.zeros_like(W); np.add.at(B, e[:, 0], W[e[:, 1]]); np.add.at(B, e[:, 1], W[e[:, 0]]); W += (B / np.maximum(deg, 1) - W) * (.6 * m[:, None])
    keep = np.sort(W, axis=1)[:, -4][:, None]; W = np.where((W >= keep) & (W > .01), W, 0); W /= W.sum(1, keepdims=True)
    for i, n in enumerate(names):
        g = o.vertex_groups[n]; g.remove(range(len(W)))
        for vi in np.nonzero(W[:, i])[0]: g.add([int(vi)], float(W[vi, i]), "REPLACE")
relax(kit, lambda p: smooth(.09, .15, np.abs(p[:, 0])) * smooth(1.16, 1.24, p[:, 2]) * smooth(.34, .27, np.abs(p[:, 0])), 12)
relax(kit, lambda p: smooth(.09, .05, np.abs(p[:, 0])) * smooth(.78, .83, p[:, 2]) * smooth(.98, .93, p[:, 2]), 6)

# ---- hair: keep what shows below the hat -------------------------------------------------------------------
hair = D["short02"]; hc = verts(hair)
for i, p in enumerate(hc):
    q, n, _, _ = bt.find_nearest(Vector(p)); hc[i] = np.array(q) + (p - np.array(q)) * .42 + np.array(n) * .0012
setv(hair, hc)
BRIM = 1.742                                                                         # height of the hat band on the brow
bm = bmesh.new(); bm.from_mesh(hair.data); bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z > BRIM + .030], context="VERTS"); bm.to_mesh(hair.data); bm.free()
skull = np.concatenate([verts(hair), verts(body)]); skull = skull[(skull[:, 2] > BRIM - .008) & (skull[:, 2] < BRIM + .034)]
HA, y0, y1 = np.abs(skull[:, 0]).max() + .004, skull[:, 1].min() - .004, skull[:, 1].max() + .004; HB, HY = (y1 - y0) / 2, (y0 + y1) / 2
print("HEAD half width %.3f half depth %.3f centre %.3f" % (HA, HB, HY))

# ---- procedural geometry helper ------------------------------------------------------------------------------
class Geo:
    def __init__(s): s.V, s.F, s.U = [], [], []
    def add(s, V, F, U):
        b = len(s.V); s.V += [tuple(map(float, v)) for v in V]; s.U += [tuple(map(float, u)) for u in U]; s.F += [tuple(i + b for i in f) for f in F]
    def grid(s, P, U, close_u=False):
        """P[i][k] rows of points; U matching uv."""
        P, U = np.asarray(P, float), np.asarray(U, float); n, m = P.shape[:2]; F = []
        for i in range(n - 1):
            for k in range(m - 1): F.append((i * m + k, (i + 1) * m + k, (i + 1) * m + k + 1, i * m + k + 1))
        s.add(P.reshape(-1, 3), F, U.reshape(-1, 2))
    def sweep(s, path, w, h, side, cell, cap=True):
        """Rounded-rectangle section swept along a path; side(i) is the width direction."""
        path = np.asarray(path, float); T = np.gradient(path, axis=0); n = 12; rows, uv = [], []
        L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]; L = L / L[-1]
        for i, p in enumerate(path):
            t = T[i] / np.linalg.norm(T[i]); a = np.asarray(side(i), float); a = a - t * (a @ t); a /= np.linalg.norm(a); b = np.cross(t, a); r = []
            ww, hh = (w(L[i]) if callable(w) else w), (h(L[i]) if callable(h) else h)
            for k in range(n + 1):
                q = 2 * np.pi * k / n; c_, s_ = np.cos(q), np.sin(q); f = (abs(c_) ** 4 + abs(s_) ** 4) ** -.25; r.append(p + a * ww / 2 * c_ * f + b * hh / 2 * s_ * f)
            rows.append(r); uv.append([cuv(cell, L[i], k / n) for k in range(n + 1)])
        s.grid(rows, uv)
        if cap:
            for r in (rows[0], rows[-1]): s.add(r[:-1], [tuple(range(n))], [cuv(cell, .5, .5)] * n)
    def box(s, c, ax, size, bevel, cell, seg=2):
        """Bevelled box; ax rows are the local x (width), y (depth), z (height) directions."""
        bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
        for v in bm.verts: v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=seg, affect="EDGES", profile=.5); bm.verts.ensure_lookup_table()
        L = np.array([v.co for v in bm.verts]); F = [tuple(v.index for v in f.verts) for f in bm.faces]; bm.free()
        s.add(np.asarray(c) + L @ np.asarray(ax), F, [cuv(cell, p[0] / size[0] + .5, p[2] / size[2] + .5) for p in L])
    def make(s, name, weights, auto=None):
        m = bpy.data.meshes.new(name); m.from_pydata(s.V, [], s.F); ul = m.uv_layers.new(name="UVMap")
        for l in m.loops: ul.data[l.index].uv = s.U[l.vertex_index]
        o = D.new(name, m); SC.objects.link(o); o.parent = rig
        bm = bmesh.new(); bm.from_mesh(m); bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); bm.to_mesh(m); bm.free()
        for p in m.polygons: p.use_smooth = True
        if auto: m.set_sharp_from_angle(angle=math.radians(auto))
        if isinstance(weights, str): o.vertex_groups.new(name=weights).add(range(len(s.V)), 1, "REPLACE")
        else: weights(o)
        o.modifiers.new("Armature", "ARMATURE").object = rig; return o
CELLS = dict(leather=0, metal=1, plastic=2, lens=3, radio=4, rubber=5, buds=6, cloth=7)
def cuv(cell, u, v): i = CELLS[cell]; return ((i % 4 + .04 + .92 * np.clip(u, 0, 1)) / 4, (i // 4 + .04 + .92 * np.clip(v, 0, 1)) / 2)
def like_kit(o):
    kd = KDTree(len(kit.data.vertices)); names = {g.index: g.name for g in kit.vertex_groups}
    for v in kit.data.vertices: kd.insert(v.co, v.index)
    kd.balance()
    for v in o.data.vertices:
        acc = {}
        for _, i, d in kd.find_n(v.co, 4):
            for q in kit.data.vertices[i].groups:
                if names[q.group] in rig.data.bones: acc[names[q.group]] = acc.get(names[q.group], 0) + q.weight / (d + 1e-3)
        t = sum(acc.values())
        for n, w in acc.items(): (o.vertex_groups.get(n) or o.vertex_groups.new(name=n)).add([v.index], w / t, "REPLACE")

# ---- hat: wide-brim felt, creased crown, separate band ---------------------------------------------------------
N = 72; hat = Geo(); th = np.linspace(0, 2 * np.pi, N + 1); CH, BW = .098, .072
def hp(t, r, z, h=0., s=0.):
    """t: angle from the front; r: distance outside the head band; h: 0..1 up the crown; s: 0..1 out along the brim."""
    pinch = 1 - .075 * np.exp(-((abs((t + np.pi) % (2 * np.pi) - np.pi) - .62) / .30) ** 2) * smooth(.45, 1., h)
    k = (1 - .13 * h ** 1.6) * pinch; dip = -.012 * s ** 1.4 - .008 * s ** 1.6 * np.cos(2 * t) - .004 * s * np.cos(t)
    crown = .010 * h * (np.cos(2 * t) * .5 + .3 * np.cos(t))
    return np.array([np.sin(t) * (HA * k + r), HY - np.cos(t) * (HB * k + r), BRIM + z + dip + crown])
prof = [(-.003, .030, .20, 0), (-.002, .000, .0, 0)]                                    # inner sweat band: (r, z, h, s)
prof += [(BW * s - .001, -.0016, 0, s) for s in (.02, .15, .35, .55, .75, .92, .985)] + [(BW + .0006, 0, 0, 1)] + [(BW * s - .001, .0018, 0, s) for s in (.985, .92, .75, .55, .35, .15, .06)]
prof += [(.0034, .003, .02, 0), (.0040, .005, .04, 0), (.0040, .024, .20, 0), (.0032, .0255, .22, 0), (.0008, .026, .23, 0)]
prof += [(.0008, CH * h, h, 0) for h in (.34, .48, .62, .76, .88)] + [(0, CH * .955, .95, 0), (-.004, CH * .992, .99, 0), (-.010, CH, 1, 0)]
rows, uv = [], []
for i, t in enumerate(th):
    r_ = [hp(t, *p) for p in prof]
    top = r_[-1]; c = np.array([0, HY, BRIM + CH])
    for q, dz in ((.78, -.004), (.55, -.012), (.30, -.017), (.02, -.018)):                # teardrop crease in the top
        p = c + (top - c) * np.array([q * (.55 + .45 * q), q, 1]); p[2] = top[2] * q + (BRIM + CH) * (1 - q) + dz; r_.append(p)
    L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(np.array(r_), axis=0), axis=1))]; rows.append(r_); uv.append(L)
vlen = np.mean([u[-1] for u in uv]); UVH = [[(i / N, .01 + .98 * l / u[-1]) for l in u] for i, u in enumerate(uv)]
hat.grid(rows, UVH); hatv = np.array(rows); hato = hat.make("Hat", "head", 50)
HATV = {k: np.mean([UVH[i][j][1] for i in range(N)]) for k, j in (("band0", 18), ("band1", 20), ("top", len(prof) - 2), ("edge", 9))}

# ---- sunglasses: frame, two lenses, bridge and temples ------------------------------------------------------------
bv = verts(body); ey = verts(D["high-poly"]); EZ = (ey[:, 2].min() + ey[:, 2].max()) / 2; EX = np.abs(ey[:, 0]).mean()
br = bv[(np.abs(bv[:, 0]) < .008) & (np.abs(bv[:, 2] - (EZ + .008)) < .008)][:, 1].min(); GY = min(br - .0035, ey[:, 1].min() - .012)
print("GLASSES bridge %.3f plane %.3f eye x %.3f z %.3f" % (br, GY, EX, EZ))
yg = lambda x: GY + 5.0 * x * x
def sidex(y, z):
    h = bt.ray_cast(Vector((.3, y, z)), Vector((-1, 0, 0))); return h[0].x if h[0] else .07
g = Geo(); M_ = 36; cx, hw, hh = .0335, .0275, .0172
def outline(sg, grow, depth):
    r = []
    for k in range(M_ + 1):
        q = 2 * np.pi * k / M_; c_, s_ = np.cos(q), np.sin(q); f = (abs(c_) ** 3.6 + abs(s_) ** 3.6) ** (-1 / 3.6)
        x = cx + (hw + grow) * c_ * f; z = EZ + .001 + (hh + grow) * s_ * f + .06 * (x - cx) - .0035 * max(0, -s_) * max(0, -c_); r.append(np.array([sg * x, yg(x) - depth, z]))
    return r
for sg in (1, -1):
    o0, o1, i1, i0 = outline(sg, .0034, -.0022), outline(sg, .0030, .0020), outline(sg, 0, .0020), outline(sg, 0, -.0022)
    g.grid([o0, o1, i1, i0, o0], [[cuv("plastic", k / M_, j / 4) for k in range(M_ + 1)] for j in range(5)])
    ring = np.array(outline(sg, .0006, 0)); c = ring[:-1].mean(0) - [0, .0022, 0]; R_ = [c + (ring - c) * q - np.array([0, .0012 * (1 - q * q), 0]) for q in (1, .75, .5, .25, .02)]
    g.grid(R_, [[cuv("lens", .5 + (p[0] * sg - cx) / .062, .5 + (p[2] - EZ) / .044) for p in r] for r in R_])
    hx, hz = cx + hw + .001, EZ + .009; ear = EZ - .001
    pts = [(hx, yg(hx) - .001, hz), (hx + .003, yg(hx) + .006, hz)] + [(max(sidex(y, hz) + .0035, hx * .97), y, hz - .06 * (y + .13)) for y in np.linspace(yg(hx) + .020, -.050, 6)]
    e_ = pts[-1]; pts += [(e_[0] - .0005, -.038, e_[2] - .003), (e_[0] - .002, -.028, e_[2] - .012), (e_[0] - .003, -.022, e_[2] - .024)]
    P_ = np.array([(sg * a, b, c_) for a, b, c_ in pts]); g.sweep(P_, .0028, lambda q: .0085 - .0035 * q, lambda i: (1, 0, 0), "plastic")
bz = EZ + .007; g.sweep([(x, yg(abs(x)) - .0008 - .001 * (1 - (x / .009) ** 2), bz + .002 * (1 - (x / .009) ** 2)) for x in np.linspace(-.009, .009, 7)], .0045, .0042, lambda i: (0, 0, 1), "plastic")
g.make("Sunglasses", "head", 40)

# ---- belt, buckle and loops ------------------------------------------------------------------------------------------
kt = bvh(kit); WZ = 1.026; NB = 96; ba = np.linspace(0, 2 * np.pi, NB + 1); bc = np.array([0, np.median(co[(np.abs(co[:, 2] - WZ) < .02) & (np.abs(co[:, 0]) < .2)][:, 1])])
def waist(t, z):
    d = Vector((math.sin(t), -math.cos(t), 0)); h = kt.ray_cast(Vector((bc[0], bc[1], z)) + d * .30, -d); return .30 - h[3]
rad = np.array([max(waist(t, WZ + dz) for dz in (-.017, 0, .017)) for t in ba[:-1]]); k_ = np.exp(-.5 * (np.arange(-6, 7) / 2.4) ** 2); k_ /= k_.sum()
rad = np.maximum(sum(w * np.roll(rad, i - 6) for i, w in enumerate(k_)), rad - .001); rad = sum(w * np.roll(rad, i - 6) for i, w in enumerate(k_)) + .0022
def bp(t, z, off=0.): r = np.interp(t % (2 * np.pi), ba, np.r_[rad, rad[0]]) + off; return np.array([bc[0] + math.sin(t) * r, bc[1] - math.cos(t) * r, WZ + z + .010 * (1 - math.cos(t)) / 2])
belt = Geo(); sec = [(-.0175, -.004), (-.0175, .0022), (-.0165, .0034), (0, .0038), (.0165, .0034), (.0175, .0022), (.0175, -.004)]
belt.grid([[bp(t, z, o) for z, o in sec] for t in ba], [[cuv("leather", (i / NB * 6) % 1 if i % 16 else (0 if i == 0 else 1), k / 6) for k in range(7)] for i in range(NB + 1)])
fx = np.array([[1, 0, 0], [0, 1, 0], [0, 0, 1.]]); yf = bp(0, 0, .0062)[1]
for z in (-.0205, .0205): belt.box((0, yf, WZ + z), fx, (.050, .0045, .0050), .0014, "metal")
for x in (-.0225, .0225): belt.box((x, yf + .0005, WZ), fx, (.0052, .0045, .046), .0014, "metal")
belt.box((.004, yf - .0012, WZ), fx, (.036, .0030, .0040), .0012, "metal")                      # prong
def tang(t): a = bp(t + .02, 0) - bp(t - .02, 0); a[2] = 0; a /= np.linalg.norm(a); up = np.array([0, 0, 1.]); return np.array([a, np.cross(up, a), up])
for t in (.62, 1.75, 2.75, 3.54, 4.53, 5.66): belt.box(bp(t, 0, .0048), tang(t), (.011, .0032, .046), .0012, "cloth")
belt.box(bp(.27, 0, .0052), tang(.27), (.013, .0040, .040), .0014, "leather")                     # keeper
belt.make("Belt", like_kit, 40)

# ---- radio on the left hip, slightly behind the seam ---------------------------------------------------------------------
rt_ = 1.95; A = tang(rt_); A[1] *= -1; out = -A[1]; out = out if out @ (bp(rt_, 0) - np.array([bc[0], bc[1], WZ])) > 0 else -out; A = np.array([np.cross(out, [0, 0, 1.]) * 1., -out, [0, 0, 1.]])
rc = bp(rt_, -.028, .0240); radio = Geo()
radio.box(rc, A, (.056, .030, .098), .0055, "radio", 3)
radio.box(rc + out * -.018 + np.array([0, 0, .024]), A, (.028, .010, .060), .003, "plastic")       # belt clip
top = rc + np.array([0, 0, .049])
radio.sweep([top + A[0] * -.016 + np.array([0, 0, z]) for z in (-.002, .010, .012, .055, .082, .084)], lambda q: .0105 - .0035 * q, lambda q: .0105 - .0035 * q, lambda i: A[0], "rubber")
for dx, h in ((.004, .012), (.019, .009)): radio.sweep([top + A[0] * dx + np.array([0, 0, z]) for z in (-.002, h * .5, h)], .011, .011, lambda i: A[0], "rubber")
radio.box(rc + A[0] * -.0285 + np.array([0, 0, .016]), A, (.005, .013, .030), .0018, "rubber")          # push-to-talk key
radio.make("Radio", "pelvis", 40)

# ---- earpiece in the right ear with its lead to the collar ----------------------------------------------------------------
ew = gw(body, "ears"); eb = bv[(ew > .5) & (bv[:, 0] < 0)]; ec = eb.mean(0) if len(eb) else np.array([-.078, -.04, EZ - .015]); print("EAR", ec, eb.min(0) if len(eb) else "", eb.max(0) if len(eb) else "")
bud = Geo(); hit = bt.ray_cast(Vector((-.3, ec[1] - .010, ec[2] - .003)), Vector((1, 0, 0))); eo = np.array(hit[0]) if hit[0] else ec
bud.sweep([eo + np.array([x, 0, 0]) for x in (.004, -.001, -.005, -.0075)], lambda q: .015 - .004 * q, lambda q: .015 - .004 * q, lambda i: (0, 0, 1), "buds")
def neck(y, z): h = bt.ray_cast(Vector((-.3, y, z)), Vector((1, 0, 0))); return h[0].x if h[0] else -.06
lead = [eo + np.array([-.0055, .002, -.004]), eo + np.array([-.005, .006, -.018])]
for z, y in ((ec[2] - .045, -.022), (ec[2] - .070, -.014), (ec[2] - .098, -.008), (ec[2] - .128, -.004), (ec[2] - .160, 0.)): lead.append(np.array([neck(y, z) - .0030, y, z]))
ls = np.array(lead); t_ = np.linspace(0, len(ls) - 1, 25); LP = np.stack([np.interp(t_, range(len(ls)), ls[:, k]) for k in range(3)], 1)
for _ in range(3): LP[1:-1] = (LP[:-2] + 2 * LP[1:-1] + LP[2:]) / 4
bud.sweep(LP, .0022, .0022, lambda i: (0, 1, 0), "buds")
def lead_w(o):
    gs = {n: o.vertex_groups.new(name=n) for n in ("head", "neck_01", "spine_03")}
    for v in o.data.vertices:
        z = v.co.z; h = float(smooth(ec[2] - .11, ec[2] - .03, z)); s = float(smooth(ec[2] - .11, ec[2] - .17, z)) * .8
        for n, w in (("head", h), ("spine_03", s), ("neck_01", max(0, 1 - h - s))):
            if w > .01: gs[n].add([v.index], w, "REPLACE")
bud.make("Earpiece", lead_w, 60)

# ==== textures ====================================================================================================================
S = 1024 if DRAFT else 2048
RED, BLACK, WHITE, GREY = [np.array(c, np.float32) / 255 for c in ((206, 16, 26), (27, 27, 30), (243, 244, 246), (120, 124, 130))]
gx_ = np.linspace(-1, 1, 256); X, Y = np.meshgrid(gx_, gx_)
# original emblem: a ball with a sweeping seam above three stumps
ballm = (np.hypot(X, Y - .28) < .60).astype(np.float32); seam = band(np.hypot(X + .95, Y - .28), .95, .035, .02) + band(np.hypot(X + .95, Y - .28), 1.10, .02, .02) * .9
emblem = np.clip(ballm - seam * ballm, 0, 1); emblem = np.maximum(emblem, sum(band(X, c, .055, .015) for c in (-.30, 0, .30)) * (Y < -.42) * (Y > -.98))
(wd1, a1), (wd2, a2) = text_mask("CREASE", bold=.03), text_mask("STRIKE", bold=.03); ump, ua = text_mask("UMPIRE", bold=.03); cs, ca_ = text_mask("CS", bold=.05)

co, no, tv, tuv = mesh_arrays(kit); R, M = raster(tuv, np.concatenate([co[tv], no[tv]], 2), S); P, Nn = R[..., :3], R[..., 3:]; x, y, z = P[..., 0], P[..., 1], P[..., 2]; ax = np.abs(x)
U = (np.arange(S) + .5) / S; uu, vv = np.meshgrid(U, U)
isT = (uu > .355) & (uu < .715) & M; isC = (uu > .72) & (uu < .80) & (vv > .29) & (vv < .48) & M; isL = (uu > .715) & ~isC & M; isS = (uu < .355) & M
col = np.where(isT[..., None], BLACK, RED).astype(np.float32); shirt = isS | isL | isC
ed = edge_dist(M, 16) * (2048 / S)
front = isS & (Nn[..., 1] < -.1)
don = load_px(glob.glob(ASSETS + "/clothes/male_casualsuit01/*diffuse*.png")[0], S)[..., :3].mean(-1); wt = blur(M.astype(np.float32), 10)
plain = 1 - np.clip(front * smooth(.030, .022, ax), 0, 1)                                    # drop the donor's button front
rel = np.where(M, (blur(don * M, 2) - blur(don * M, 16) / np.maximum(blur(M.astype(np.float32), 16), .05) * np.where(M, 1, 0)), 0) * plain * shirt * smooth(3, 9, ed)
rel = np.clip(rel, -.09, .07)
H = rel * .020 + (fbm(P, (26, 26, 9), 4) - .5) * .0022 * shirt
# trousers: pressed crease, side seam, slant pockets, fly
lx = np.interp(z, [.077, .52, .97], [.185, .148, .105]); crease = isT * band(ax - lx, 0, .0006, .0030) * smooth(.93, .86, z) * (np.abs(Nn[..., 1]) > .35)
H = H + crease * .0022
sidey = np.interp(z, [.08, .52, 1.0], [-.005, -.015, .0]); sseam = isT * band(y - sidey, 0, .0005, .0012) * (np.abs(Nn[..., 0]) > .5) * (ax > lx); H = H - sseam * .0010
pk = isT * (Nn[..., 1] < .2) * band((ax - .118) + (z - .93) * .37, 0, .0006, .0013) * smooth(.845, .852, z) * smooth(.992, .985, z); H = H - pk * .0016
fly = isT * (Nn[..., 1] < -.2) * (band(x - .018 - .02 * smooth(.92, .87, z) * -1, 0, .0004, .001) * smooth(.875, .885, z) * smooth(.99, .985, z) + band(x, 0, .0005, .0012) * smooth(.86, .87, z)); H = H - fly * .0008
bpk = isT * (Nn[..., 1] > .3) * band(z, .925, .0006, .0012) * band(ax, .085, .058, .001); H = H - bpk * .0014
H = H + isT * (fbm(P, (14, 14, 5), 9) - .5) * .0030
# polo placket with two buttons
pl = front * smooth(1.335, 1.337, z) * (z < 1.47); H = H + band(ax, 0, .0145, .0010) * pl * .0011; stitch = pl * band(ax, .0122, .0004, .0004) + front * band(z, 1.3395, .0004, .0004) * (ax < .0145)
btn = np.zeros((S, S), np.float32)
for bz in (1.358, 1.396):
    d = np.hypot(x - .001, z - bz); b = front * smooth(.0060, .0053, d); btn += b; H = H + b * .0013 - front * smooth(.0015, .0008, d) * .0012 - front * band(d, .0068, .0004, .0006) * .0004
seams = shirt * band(ed, 5, .8, 1.6) * smooth(.03, .05, ax) * (1 - isS * smooth(1.40, 1.42, z) * smooth(.17, .15, ax)) * .7; H = H - seams * .0006
cuff = isL * 0.
arm0, arm1 = np.array([.198, 1.445]), np.array([.505, 1.122]); ad = (arm1 - arm0) / np.linalg.norm(arm1 - arm0); al = (ax - arm0[0]) * ad[0] + (z - arm0[1]) * ad[1]; hem = al[isL].max() if isL.any() else .44
cuff = isL * smooth(hem - .058, hem - .056, al); H = H + cuff * (.0006 + .00045 * np.sin(np.arctan2(y - np.median(y[isL & (al > hem - .05)]), (ax - arm0[0]) * -ad[1] + (z - arm0[1]) * ad[0]) * 90))
hs = isL * band(al, hem - .057, .0005, .001); H = H - hs * .0010
yoke = 0. * isS * (Nn[..., 1] > -.05) * band(z, 1.435, .0005, .0012) * (ax < .19); H = H - yoke * .0008
weave = np.sin(uu * S * np.pi / 2) * np.sin(vv * S * np.pi / 2) * .00003; H = np.where(M, H + weave, 0).astype(np.float32)
# marks
def put(mask, x0, z0, w, h, where, sgn=1, c=WHITE):
    global col; col = mix(col, c, stamp(mask, (x * sgn - x0) / w + .5, (z - z0) / h + .5) * where)
put(emblem, .062, 1.330, .040, .048, front); put(wd1, .114, 1.341, .054, .054 / a1, front); put(wd2, .114, 1.322, .054, .054 / a2, front)
sh_ = ((np.abs(X) < .85 * np.sqrt(np.clip((Y + 1) / 1.1, 0, 1))) & (Y < .95)).astype(np.float32); sh_in = ((np.abs(X) < .70 * np.sqrt(np.clip((Y + .82) / 1.1, 0, 1))) & (Y < .80)).astype(np.float32)
put(np.clip(sh_ - sh_in, 0, 1), -.085, 1.340, .034, .040, front); put(cs, -.085, 1.344, .020, .020 / ca_, front); put(ump, -.085, 1.309, .046, .046 / ua, front)
col = mix(col, np.array([.93, .25, .27], np.float32) * .85, btn)
low = H - blur(H, 14); shade = 1 + np.clip(low / .006, -.22, .10) * np.where(isT, .8, 1) + rel * 1.7
fab = .95 + .10 * (.6 * noise(P, (520, 520, 180), 20) + .4 * noise(P, (90, 90, 40), 21))
col = col * (shade * fab)[..., None]; col = mix(col, col * .70, np.clip(stitch * .7 + seams * .5 + hs * .6 + yoke * .5 + (pk + fly + bpk + sseam) * .6, 0, 1)); col = col * (1 + crease * .25)[..., None]
occ = np.clip(1 + np.clip(low / .003, -.35, 0), 0, 1); rough = np.where(isT, .82, .74) + (fab - 1) * .5
save_px("a", pad(np.clip(col, 0, 1).astype(np.float32), M), TEX + "/uniform_basecolor.png"); save_px("b", pad(normal_map(H, P, M), M), TEX + "/uniform_normal.png", "Non-Color")
save_px("c", pad(np.dstack([occ, np.clip(rough, .4, .95), occ * 0]).astype(np.float32), M), TEX + "/uniform_orm.png", "Non-Color"); print("uniform painted")

# ---- skin: a tanned outdoor complexion, clean shaven --------------------------------------------------------------------------------
def skin(n): return load_px(glob.glob(ASSETS + "/skins/" + n + "/*diffuse*.png")[0], S)[..., :3]
A_, B_ = skin("middleage_caucasian_male"), skin("young_african_male"); c = A_ * .72 + B_ * .28; lum = c.mean(-1, keepdims=True); c = (lum + (c - lum) * 1.08) * np.array([.98, .93, .87], np.float32)
co, no, tv, tuv = mesh_arrays(body); la = gw(body, "lips"); R, M = raster(tuv, np.concatenate([co[tv], no[tv], la[tv][..., None]], 2), S); P, L = R[..., :3], R[..., 6]
bx, by, bz_ = np.abs(P[..., 0]), P[..., 1], P[..., 2]; zc = EZ - 1.70
st = smooth(1.655 + zc, 1.640 + zc, bz_) * smooth(-.055, -.075, by) * smooth(1.58 + zc, 1.60 + zc, bz_); st = np.maximum(st, smooth(.034, .024, bx) * band(bz_, 1.667 + zc, .006, .004) * (by < -.12)) * (1 - smooth(.1, .5, L)) * M
pores = noise(P, (1300, 1300, 1300), 14); mott = fbm(P, (60, 60, 60), 15); dots = smooth(.55, .8, noise(P, (1700, 1700, 1100), 17))
c = mix(c, c * np.array([.62, .64, .68], np.float32), st * (.22 + .38 * dots)); c = c * (.965 + .05 * mott + .02 * pores)[..., None]
gr = A_.mean(-1); hi = gr - blur(gr, 5); H = ((hi * .0024 + pores * .00009) * M).astype(np.float32); rg = np.clip(.50 + .10 * mott + st * .06 - .10 * smooth(.2, .7, L), .3, .9)
save_px("a", pad(np.clip(c, 0, 1).astype(np.float32), M), TEX + "/skin_basecolor.png"); save_px("b", pad(normal_map(H, P, M), M), TEX + "/skin_normal.png", "Non-Color")
save_px("c", pad(np.dstack([np.ones_like(rg), rg, rg * 0]).astype(np.float32), M), TEX + "/skin_orm.png", "Non-Color")

# ---- shoes: white mesh trainers with charcoal details; no donor branding ---------------------------------------------------------------
shoe = D["shoes05"]; shoe.name = "Shoes"; S2 = 512 if DRAFT else 1024; co, no, tv, tuv = mesh_arrays(shoe); R, M = raster(tuv, np.concatenate([co[tv], no[tv]], 2), S2); P, Nn = R[..., :3], R[..., 3:]; x, y, z = np.abs(P[..., 0]), P[..., 1], P[..., 2]
print("SHOE", co.min(0), co.max(0)); y = y - (co[:, 1].min() + .25); xm = (np.abs(co[:, 0]).min() + np.abs(co[:, 0]).max()) / 2; U = (np.arange(S2) + .5) / S2; uu, vv = np.meshgrid(U, U)
sock = (uu > .76) & (vv < .16); sole = (Nn[..., 2] < -.6) & (z < .03); W = np.array([.86, .87, .885], np.float32); CH_ = np.array([.16, .17, .19], np.float32); LG = np.array([.60, .62, .65], np.float32); c = np.ones((S2, S2, 3), np.float32) * W
donor = load_px(ASSETS + "/clothes/shoes05/shoes05_diffuse.png", S2)[..., :3].mean(-1); topz = (Nn[..., 2] > .55) & ~sole & ~sock; det = np.clip(donor - blur(donor, 9), -.22, .12) * topz * smooth(.040, .028, np.abs(x - xm))
s = (y + .23) / .30; curve = .034 + .034 * np.clip(s, 0, 1.1) ** 1.6; wall = np.abs(Nn[..., 2]) < .75
fl = band(z, curve, .0060 * np.clip(1.25 - s, .2, 1), .001) * wall * smooth(-.17, -.15, y) * smooth(.045, .035, y); c = mix(c, CH_, fl); c = mix(c, LG, band(z, curve + .0115, .0018, .0008) * wall * smooth(-.15, -.13, y) * smooth(.035, .025, y))
heel = smooth(.035, .042, y) * (z > .03); c = mix(c, CH_, heel * .9); c = mix(c, LG, smooth(-.19, -.20, y) * (z > .026) * ~sole * .8); c = mix(c, np.array([.93, .935, .94], np.float32), (z < .026) & ~sole); c = mix(c, CH_, band(z, .0085, .0028, .0008) * ~sole)
tread = np.sin(y * 330 + np.sin(x * 210) * 1.6) > -.25; c = np.where(sole[..., None], np.where(tread[..., None], CH_, CH_ * .55), c); c = np.where(sock[..., None], np.array([.10, .10, .11]), c)
mesh_ = np.sin(uu * S2 * 1.1) * np.sin(vv * S2 * 1.1) * wall * (z > .03) * (1 - fl) * (1 - heel); H = det * .003 - band(z, .026, .0007, .0009) * ~sole * .0012 + fl * .0006 + mesh_ * .00010 + (sole & tread) * .002
c = c * (1 + det * 1.4 - .07 * fbm(P, (55, 55, 90), 31) * smooth(.06, .02, z) + mesh_ * .025)[..., None]
save_px("a", pad(np.clip(c, 0, 1).astype(np.float32), M), TEX + "/shoes_basecolor.png"); save_px("b", pad(normal_map(H.astype(np.float32), P, M), M), TEX + "/shoes_normal.png", "Non-Color")

# ---- hat felt ------------------------------------------------------------------------------------------------------------------------------
HW, HH = 2048 // (2 if DRAFT else 1), 512 // (2 if DRAFT else 1); uu, vv = np.meshgrid((np.arange(HW) + .5) / HW, (np.arange(HH) + .5) / HH); circ = 2 * np.pi * (HA + HB) / 2
ps = np.stack([np.cos(uu * 6.2832) * .1, np.sin(uu * 6.2832) * .1, vv * vlen], -1).astype(np.float32); c = np.ones((HH, HW, 3), np.float32) * np.array([.075, .075, .082]); c *= (.84 + .30 * noise(ps, (900, 900, 900), 3) + .10 * fbm(ps, (60, 60, 60), 5))[..., None]
inb = smooth(HATV["band0"] - .004, HATV["band0"], vv) * smooth(HATV["band1"] + .004, HATV["band1"], vv); rib = np.sin(uu * 6.2832 * 260); c = mix(c, np.array([.030, .030, .034], np.float32) * (1 + .2 * rib[..., None]), inb)
def hput(mask, du, v0, w, h):
    global c; q = (uu + .5) % 1 - .5; c = mix(c, WHITE, stamp(mask, (q - du) * circ / w + .5, (vv - v0) * vlen / h + .5))
vm = HATV["band1"] * .52 + HATV["top"] * .48; hput(emblem, -.029, vm, .040, .037); hput(cs, .027, vm, .044, .028)
Hh = (noise(ps, (900, 900, 900), 3) - .5) * .00025 + inb * rib * .00012 - band(vv, HATV["edge"] - .035, .0012, .0015) * .0006; pos = np.dstack([uu * circ, vv * vlen, uu * 0]).astype(np.float32)
save_px("a", c.astype(np.float32), TEX + "/hat_basecolor.png"); save_px("b", normal_map(Hh.astype(np.float32), pos, np.ones((HH, HW), bool)), TEX + "/hat_normal.png", "Non-Color")

# ---- gear atlas: 4 x 2 cells ------------------------------------------------------------------------------------------------------------------
C = 128 if DRAFT else 256; u, v = np.meshgrid((np.arange(C) + .5) / C, (np.arange(C) + .5) / C); u = np.clip((u - .04) / .92, 0, 1); v = np.clip((v - .04) / .92, 0, 1); q3 = np.dstack([u, v, u * 0]).astype(np.float32)
flat = lambda r, g_=None, b=None: np.ones((C, C, 3), np.float32) * np.array([r, r if g_ is None else g_, r if b is None else b]); n1 = noise(q3, (70, 70, 1), 41)
def cell(c, rough, metal=0., occ=1.): return c.astype(np.float32), np.dstack([np.ones((C, C)) * occ, np.ones((C, C)) * rough, np.ones((C, C)) * metal]).astype(np.float32)
le = flat(.055) * (.8 + .4 * n1)[..., None]; le = mix(le, flat(.17), (band(v, .17, .012, .006) + band(v, .83, .012, .006)) * ((u * 40) % 1 < .6) * .5)
rf = flat(.055, .057, .062) * (.92 + .16 * n1)[..., None]; grill = (v > .58) * (v < .90) * (np.abs(u - .5) < .36); rf = mix(rf, flat(.012), grill * (np.sin(v * 210) > 0))
scr = (v > .42) * (v < .53) * (np.abs(u - .5) < .32); rf = mix(rf, flat(.20, .27, .24), scr); keys = (v > .06) * (v < .38) * (np.abs(u - .5) < .34); ku, kv = ((u - .16) / .68 * 4) % 1, ((v - .06) / .32 * 4) % 1
rf = mix(rf, flat(.15), keys * (ku > .16) * (ku < .84) * (kv > .2) * (kv < .8)); led = np.hypot(u - .82, (v - .94) * 1.7) < .035; rf = mix(rf, flat(.85, .10, .06), led)
cells = [cell(le, .48), cell(flat(.62, .63, .65) * (.94 + .1 * noise(q3, (3, 240, 1), 42))[..., None], .30, 1.), cell(flat(.024), .55), cell(flat(.020, .024, .030) * (.7 + .9 * v)[..., None], .06), cell(rf, np.where(scr, .15, .55)), cell(flat(.035), .7), cell(flat(.030), .45), cell(flat(.095, .095, .105) * (.9 + .2 * n1)[..., None], .85)]
for i, nme in ((0, "basecolor"), (1, "orm")): save_px("g", np.vstack([np.hstack([cells[r * 4 + k][i] for k in range(4)]) for r in range(2)]), TEX + f"/gear_{nme}.png", "sRGB" if i == 0 else "Non-Color")

# ---- hair, brows, lashes, eyes ---------------------------------------------------------------------------------------------------------------------
hs = load_px(ASSETS + "/hair/short02/short02_diffuse.png", 1024 if not DRAFT else 512); hl = hs[..., :3].mean(-1); rel = hl - blur(hl, 8); hs[..., 3] = np.clip(hs[..., 3] * 1.1, 0, 1); hs[..., :3] = np.clip(.050 + rel[..., None] * .75 + hl[..., None] * .13, .01, 1) * np.array([1., .88, .80]); save_px("h", hs, TEX + "/hair_basecolor.png")
def dark(src, dst, gain, again): a = load_px(src, 256); l = np.clip(a[..., :3].mean(-1) * gain, 0, 1); a[..., :3] = .014 + l[..., None] * np.array([1., .88, .80]); a[..., 3] = np.clip(a[..., 3] * again, 0, 1); save_px("h", a, dst)
dark(glob.glob(ASSETS + "/eyebrows/eyebrow012/*.png")[0], TEX + "/brow_basecolor.png", .32, 1.05); dark(glob.glob(ASSETS + "/eyelashes/eyelashes02/*.png")[0], TEX + "/lash_basecolor.png", .1, .72); save_px("eye", load_px(ASSETS + "/eyes/materials/brown_eye.png", 256), TEX + "/eye_basecolor.png")

# ---- materials -------------------------------------------------------------------------------------------------------------------------------------------
def mat(name, base, nrm=None, orm=None, rough=.6, alpha=None, ns=1., spec=.5, double=False):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes["Principled BSDF"]
    def tex(f, cs_): t = nt.nodes.new("ShaderNodeTexImage"); t.image = bpy.data.images.load(f"{TEX}/{f}.png"); t.image.colorspace_settings.name = cs_; t.image.name = f; return t
    t = tex(base, "sRGB"); nt.links.new(t.outputs[0], b.inputs["Base Color"]); b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = 0; b.inputs["Specular IOR Level"].default_value = spec
    if nrm: n = nt.nodes.new("ShaderNodeNormalMap"); n.inputs[0].default_value = ns; nt.links.new(tex(nrm, "Non-Color").outputs[0], n.inputs[1]); nt.links.new(n.outputs[0], b.inputs["Normal"])
    if orm:
        s = nt.nodes.new("ShaderNodeSeparateColor"); nt.links.new(tex(orm, "Non-Color").outputs[0], s.inputs[0]); nt.links.new(s.outputs[1], b.inputs["Roughness"]); nt.links.new(s.outputs[2], b.inputs["Metallic"])
        grp = bpy.data.node_groups.get("glTF Material Output")
        if not grp: grp = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree"); grp.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
        gn = nt.nodes.new("ShaderNodeGroup"); gn.node_tree = grp; nt.links.new(s.outputs[0], gn.inputs[0])
    if alpha: r = nt.nodes.new("ShaderNodeMath"); r.operation = "GREATER_THAN"; r.inputs[1].default_value = alpha; nt.links.new(t.outputs[1], r.inputs[0]); nt.links.new(r.outputs[0], b.inputs["Alpha"])
    m.use_backface_culling = not double; return m
gear = mat("Gear", "gear_basecolor", orm="gear_orm", double=True)
for o, m in ((body, mat("Skin", "skin_basecolor", "skin_normal", "skin_orm", ns=.8)), (kit, mat("Uniform", "uniform_basecolor", "uniform_normal", "uniform_orm", double=True, spec=.3)), (shoe, mat("Shoes", "shoes_basecolor", "shoes_normal", rough=.55)),
             (D["high-poly"], mat("Eyes", "eye_basecolor", rough=.12, alpha=.5)), (hair, mat("Hair", "hair_basecolor", rough=.78, alpha=.42, double=True, spec=.10)), (D["eyebrow012"], mat("Brows", "brow_basecolor", rough=.7, alpha=.35, double=True, spec=.2)),
             (D["eyelashes02"], mat("Lashes", "lash_basecolor", rough=.7, alpha=.35, double=True, spec=.2)), (hato, mat("Hat", "hat_basecolor", "hat_normal", rough=.92, double=True, spec=.2)), (D["Sunglasses"], gear), (D["Belt"], gear), (D["Radio"], gear), (D["Earpiece"], gear)):
    o.data.materials.clear(); o.data.materials.append(m)
    for p in o.data.polygons: p.material_index = 0
for a, b in (("high-poly", "Eyes"), ("short02", "Hair"), ("eyebrow012", "Brows"), ("eyelashes02", "Lashes")): D[a].name = b
LIFT = -float(verts(shoe)[:, 2].min())                                                                   # soles sit exactly on z = 0
for o in D:
    if o.type == "MESH": setv(o, verts(o) + np.array([0, 0, LIFT]))
active(rig); bpy.ops.object.mode_set(mode="EDIT")
for b in rig.data.edit_bones: b.use_connect = False
for b in rig.data.edit_bones:
    if b.name != "Root": b.head.z += LIFT; b.tail.z += LIFT
rt = rig.data.edit_bones["Root"]; rt.head = (0, 0, 0); rt.tail = (0, .1, 0); bpy.ops.object.mode_set(mode="OBJECT")
tris = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in D if o.type == "MESH"}; print("TRIS", tris, sum(tris.values()), "LIFT %.4f" % LIFT)
bpy.ops.wm.save_as_mainfile(filepath=WORK + "/02.blend")
