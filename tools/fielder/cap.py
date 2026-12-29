"""Team cap: six-panel crown, stitched peak, button and an original crest, fitted to the head."""
import bmesh
from common import *
from paint import *
from mathutils.bvhtree import BVHTree

def verts(o): a = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get("co", a); return a.reshape(-1, 3)
def setv(o, a): o.data.vertices.foreach_set("co", a.ravel()); o.data.update()
def tree(o): bm = bmesh.new(); bm.from_mesh(o.data); t = BVHTree.FromBMesh(bm); bm.free(); return t

def build_cap(rig, body, hair, eyes, TEX, draft):
    ey = verts(eyes); EZ = (ey[:, 2].min() + ey[:, 2].max()) / 2; BAND = EZ + .050; bt = tree(body)
    band_z = lambda y: BAND - .16 * np.clip(y + .06, -.10, .14)                       # sits lower at the back of the head
    hc = verts(hair)
    for i, p in enumerate(hc):                                                         # flatten the hair and keep what shows below the cap
        q, n, _, _ = bt.find_nearest(Vector(p)); hc[i] = np.array(q) + (p - np.array(q)) * .42 + np.array(n) * .0012
    setv(hair, hc)
    bm = bmesh.new(); bm.from_mesh(hair.data); bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z > band_z(v.co.y) + .022], context="VERTS"); bm.to_mesh(hair.data); bm.free()
    sk = np.concatenate([verts(hair), verts(body)]); ring = sk[np.abs(sk[:, 2] - band_z(sk[:, 1]) - .008) < .012]
    HA, y0, y1 = np.abs(ring[:, 0]).max() + .004, ring[:, 1].min() - .004, ring[:, 1].max() + .004; HB, HY = (y1 - y0) / 2, (y0 + y1) / 2; TOP = verts(body)[:, 2].max() + .016
    print("CAP band %.3f half width %.3f half depth %.3f top %.3f" % (BAND, HA, HB, TOP))
    V, F, U = [], [], []
    def grid(P, W):
        b = len(V); n, m = len(P), len(P[0])
        for r, w in zip(P, W): V.extend(tuple(map(float, p)) for p in r); U.extend(tuple(map(float, q)) for q in w)
        F.extend((b + i * m + k, b + (i + 1) * m + k, b + (i + 1) * m + k + 1, b + i * m + k + 1) for i in range(n - 1) for k in range(m - 1))
    N, K = 48, 11; th = np.linspace(0, 2 * np.pi, N + 1); P, W = [], []
    for i, t in enumerate(th):                                                         # t = 0 is the front
        r, w = [], []; dx, dy = np.sin(t), -np.cos(t); by = HY + dy * HB; bz = band_z(by)
        for k in range(-1, K):
            h = max(k, 0) / (K - 1); f = h * np.pi / 2; c, s = np.cos(f) ** .78, np.sin(f)
            p = np.array([dx * HA * c, HY + .004 * s + dy * HB * c, bz + (TOP - bz) * s])
            q, n, _, d = bt.find_nearest(Vector(p)); e = (Vector(p) - q).dot(n)
            if e < .007: p = p + np.array(n) * (.007 - e)
            if k == -1: p = p - np.array([dx, dy, 0]) * .005 + np.array([0, 0, .006])   # turned-in sweat band
            r.append(p); w.append((i / N, .02 + .46 * h))
        P.append(r); W.append(w)
    grid(P, W)
    front = lambda t: np.array([np.sin(t) * HA, HY - np.cos(t) * HB, band_z(HY - np.cos(t) * HB)])
    M, J = 21, 7
    for side in (0, 1):                                                                  # top and underside of the peak
        P, W = [], []
        for i in range(M):
            u = -1 + 2 * i / (M - 1); t = u * 1.02; b = front(t); r, w = [], []; L = .076 * (1 - abs(u) ** 2.6) ** .8 + .001
            for k in range(J):
                s = k / (J - 1); fwd = np.array([np.sin(t) * .22, -1, 0]); e = L / .077; p = b + fwd * L * s + np.array([0, 0, .003 * e - e * (.010 * s + .020 * u * u * s + .010 * s * s) - side * .0028 * e * (1 - .5 * s ** 6)]); r.append(p); w.append((.02 + .46 * (i / (M - 1)) + .5 * side, .54 + .42 * s))
            P.append(r); W.append(w)
        grid(P if not side else P[::-1], W if not side else W[::-1])
    for k in range(4):                                                                   # button
        a = [np.array([np.cos(q) * .0075 * np.cos(k * np.pi / 6), HY + .004 + np.sin(q) * .0075 * np.cos(k * np.pi / 6), TOP - .001 + .0045 * np.sin(k * np.pi / 6)]) for q in np.linspace(0, 2 * np.pi, 11)]
        if k: grid([prev, a], [[(.5, .47)] * 11] * 2)
        prev = a
    m = bpy.data.meshes.new("Cap"); m.from_pydata(V, [], F); ul = m.uv_layers.new(name="UVMap")
    for l in m.loops: ul.data[l.index].uv = U[l.vertex_index]
    bm = bmesh.new(); bm.from_mesh(m); bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); bm.to_mesh(m); bm.free()
    for p in m.polygons: p.use_smooth = True
    o = bpy.data.objects.new("Cap", m); bpy.context.scene.collection.objects.link(o); o.parent = rig
    o.vertex_groups.new(name="head").add(range(len(V)), 1, "REPLACE"); o.modifiers.new("Armature", "ARMATURE").object = rig

    S = 512 if draft else 1024; g = (np.arange(S) + .5) / S; uu, vv = np.meshgrid(g, g); crown = vv < .5; h = (vv - .02) / .46
    BLUE, NAVY, WHITE, ORANGE = [np.array(c, np.float32) / 255 for c in ((18, 84, 206), (10, 48, 140), (240, 243, 247), (250, 118, 24))]
    q3 = np.stack([np.cos(uu * 6.2832), np.sin(uu * 6.2832), vv * 3], -1).astype(np.float32); c = np.ones((S, S, 3), np.float32) * BLUE * (.93 + .12 * noise(q3, (60, 60, 60), 5))[..., None]
    pan = np.abs(((uu * 6 + .5) % 1) - .5) / 6; seam = crown * band(pan, 0, .0012, .0012); st = crown * band(pan, .0075, .0010, .0010); eye = crown * smooth(.012, .008, np.hypot(((uu * 6) % 1 - .5) / 6, (h - .62) * .30))
    row = (vv > .5) * band((vv * 11) % 1, .5, .03, .03) * .8; edge = (vv > .5) * smooth(.944, .950, vv); bandl = crown * smooth(.105, .095, h)
    c = mix(c, NAVY, (eye * .8 + bandl * .35 + (vv > .5) * (uu > .5) * .5).clip(0, 1)); c = mix(c, ORANGE, edge); c = c * (1 - .28 * (seam + st * .5 + row * .35).clip(0, 1))[..., None]
    gx = np.linspace(-1, 1, 256); X, Y = np.meshgrid(gx, gx); du = (uu + .5) % 1 - .5
    shield = (np.abs(X) < .82 * np.sqrt(np.clip((Y + 1.0) / 1.1, 0, 1))) & (Y < .92); inner = (np.abs(X) < .70 * np.sqrt(np.clip((Y + .84) / 1.1, 0, 1))) & (Y < .80); ballm = np.hypot(X, Y - .12) < .42; sm = (np.abs(X + .55 - .55 * np.cos((Y - .12) * 1.5)) < .05) & ballm
    circ = np.pi * (HA + HB)
    for mk, k in ((shield, WHITE), (inner, NAVY), (ballm, ORANGE), (sm, WHITE)): c = mix(c, k, stamp(mk.astype(np.float32), du * circ / .046 + .5, (h - .42) / .36 + .5) * crown)
    H = (-seam * .0011 + st * .0002 - row * .0003 + (noise(q3, (300, 300, 300), 7) - .5) * .00012).astype(np.float32); pos = np.dstack([uu * circ, vv * .3, uu * 0]).astype(np.float32)
    save_px("cap", np.clip(c, 0, 1).astype(np.float32), TEX + "/cap_basecolor.png"); save_px("capn", normal_map(H, pos, np.ones((S, S), bool)), TEX + "/cap_normal.png", "Non-Color")
    return o
