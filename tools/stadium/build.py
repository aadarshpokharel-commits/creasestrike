"""Builds client/public/models/stadium/stadium.glb and stadiumLayout.json: run.sh ../stadium/build.py (after textures.py stand).

The bowl is 36 bays of 10 degrees. The model holds one bay of each kind; the game repeats them round the ground.
Coordinates here are the game's: x right, y up, z towards the batter. A bay is centred on +z.
"""
import json, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "bowler"))
from common import *
from mathutils.bvhtree import BVHTree
bpy.ops.wm.read_homefile(use_empty=True, use_factory_startup=False)
BAYS, HALF, SEG = 36, np.radians(5), 6
AISLE = .62                                   # half an aisle on each side of a bay, metres
LOWER = dict(rows=22, r=75.4, h=1.0, tread=.82, rise=.30, grow=.008); UPPER = dict(rows=20, r=88.8, h=14.0, tread=.80, rise=.46, grow=.006)
def rows(t): 
    out = []; h = t["h"]
    for i in range(t["rows"]): out.append((t["r"] + i * t["tread"], h)); h += t["rise"] + i * t["grow"]
    return out, h
LO, LO_TOP = rows(LOWER); UP, UP_TOP = rows(UPPER); LO_END, UP_END = LO[-1][0] + .82, UP[-1][0] + .8
ROOF_IN, ROOF_OUT = (82., 31.0), (109., 28.2)
VOM = dict(half=1.5, lower=(9, 14), upper=(6, 10))                     # openings the crowd comes in through, by row
P = lambda r, a, h: (r * np.sin(a), h, r * np.cos(a))

class Part:
    """Quads with colour and texture coordinates, one per material."""
    def __init__(self): self.v, self.f, self.c, self.t = [], [], [], []
    def quad(self, p, colour, uv=None):
        i = len(self.v); self.v += list(p); self.f.append((i, i + 1, i + 2, i + 3)); self.c += [colour] * 4
        if uv is None:
            q = np.array(p); e = q[1] - q[0]; g = q[3] - q[0]; w, h = np.linalg.norm(e), np.linalg.norm(g); uv = [(0, 0), (w / 3, 0), (w / 3, h / 3), (0, h / 3)]
        self.t += uv
    def strip(self, r0, h0, r1, h1, a0, a1, colour, seg=SEG, uv=None):
        """Surface swept round the bowl from (r0,h0) to (r1,h1); faces whoever sees (r0,h0) below or in front of (r1,h1)."""
        for k in range(seg):
            a, b = a0 + (a1 - a0) * k / seg, a0 + (a1 - a0) * (k + 1) / seg; q = None
            if uv: u0, u1, v0, v1 = uv; x, y = u0 + (u1 - u0) * k / seg, u0 + (u1 - u0) * (k + 1) / seg; q = [(x, v0), (y, v0), (y, v1), (x, v1)]
            else: L = np.hypot(r1 - r0, h1 - h0) / 3; q = [(a * r0 / 3, 0), (b * r0 / 3, 0), (b * r0 / 3, L), (a * r0 / 3, L)]
            self.quad([P(r0, b, h0), P(r0, a, h0), P(r1, a, h1), P(r1, b, h1)], colour, [q[1], q[0], q[3], q[2]])
    def beam(self, p, q, w, d, colour, up=(0, 1, 0)):
        p, q = np.array(p, float), np.array(q, float); n = (q - p) / np.linalg.norm(q - p); s = np.cross(n, up); s = s / np.linalg.norm(s) if np.linalg.norm(s) > 1e-4 else np.array([1., 0, 0]); u = np.cross(s, n); c = [s * x * w / 2 + u * y * d / 2 for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        for i in range(4): a, b = c[i], c[(i + 1) % 4]; self.quad([p + a, p + b, q + b, q + a], colour)
        self.quad([p + c[3], p + c[2], p + c[1], p + c[0]], colour); self.quad([q + x for x in c], colour)
    def pipe(self, p, q, r, colour, n=6):
        p, q = np.array(p, float), np.array(q, float); d = (q - p) / np.linalg.norm(q - p); s = np.cross(d, (0, 1, 0) if abs(d[1]) < .9 else (1, 0, 0)); s /= np.linalg.norm(s); u = np.cross(s, d); ring = [s * np.cos(t) * r + u * np.sin(t) * r for t in np.linspace(0, 2 * np.pi, n, endpoint=False)]
        for i in range(n): a, b = ring[i], ring[(i + 1) % n]; self.quad([p + a, p + b, q + b, q + a], colour)

CON, DARK, STEEL, WHITE, NAVY, YEL = (.62, .62, .61), (.16, .17, .19), (.52, .55, .58), (.86, .88, .90), (.035, .06, .13), (.80, .60, .10)
def tier(g, seats, t, rws, vom, colour):
    """Steps, seats, aisles and an entrance."""
    n = len(rws); y0 = rws[0][1]
    for i, (r, h) in enumerate(rws):
        r1 = r + t["tread"]; up = t["rise"] + i * t["grow"]; ed = HALF - AISLE / r; v = vom and vom[0] <= i < vom[1]; spans = [(-ed, -VOM["half"] / r), (VOM["half"] / r, ed)] if v else [(-ed, ed)]
        for a0, a1 in spans:
            sg = SEG if not v else 3; g.strip(r, h, r1, h, a0, a1, CON, sg); g.strip(r1, h, r1, h + up, a0, a1, CON, sg)
            k = max(1, round((a1 - a0) * r / .52)); q = r + .30; seats.strip(q, h + .40, q + .40, h + .37, a0, a1, colour, sg, (0, k, 0, .5)); seats.strip(q + .40, h + .37, q + .50, h + .84, a0, a1, colour, sg, (0, k, .5, 1)); seats.strip(q, h + .33, q, h + .40, a0, a1, tuple(c * .5 for c in colour), sg, (0, k, .02, .06))
        for a0, a1 in ((-HALF, -ed), (ed, HALF)):              # aisle: two short steps a row, with a painted edge
            for j in (0, 1): rr, hh = r + j * t["tread"] / 2, h + j * up / 2; g.strip(rr, hh, rr + t["tread"] / 2, hh, a0, a1, (.50, .50, .50), 1); g.strip(rr + t["tread"] / 2, hh, rr + t["tread"] / 2, hh + up / 2, a0, a1, YEL if j else (.42, .42, .42), 1)
    if vom:
        i0, i1 = vom; r0, h0 = rws[i0]; r1, h1 = rws[i1 - 1][0] + t["tread"], rws[i1][1]; w = lambda r: VOM["half"] / r
        g.strip(r0, h0, r1, h0, -w(r0), w(r0), (.40, .40, .41), 1); g.strip(r1, h0, r1, h1 + .1, -w(r1), w(r1), (.05, .055, .065), 1)
        for s in (-1, 1): q = [P(r0, s * w(r0), h0), P(r1, s * w(r1), h0), P(r1, s * w(r1), h1 + 1.0), P(r0, s * w(r0), h0 + 1.0)]; g.quad(q if s < 0 else q[::-1], (.55, .55, .55)); g.beam(P(r0, s * w(r0) * 1.03, h0 + 1.02), P(r1, s * w(r1) * 1.03, h1 + 1.02), .16, .10, (.70, .71, .72))
        g.beam(P(r1 + .05, -w(r1) * 1.1, h1 + .55), P(r1 + .05, w(r1) * 1.1, h1 + .55), .16, 1.0, (.72, .73, .74)); return (i0, i1)

def bay(kind):
    g, seats, metal, roof, glass, glow, ribbon = [Part() for _ in range(7)]; A = (-HALF, HALF); blue, deep = (.030, .155, .46), (.022, .10, .33)
    # front wall and walkway
    g.strip(74.0, 0, 74.0, 1.25, *A, (.10, .20, .42)); g.strip(74.0, 1.25, 74.22, 1.25, *A, WHITE); g.strip(74.22, 1.0, 75.5, 1.0, *A, CON); g.strip(74.22, 1.25, 74.22, 1.0, *A, CON)
    tier(g, seats, LOWER, LO, VOM["lower"] if kind == "A" else None, blue)
    g.strip(LO_END, LO_TOP, LO_END, 13.2, *A, (.26, .27, .29))
    # hospitality level: balcony, glazed rooms, slab edges
    g.strip(89.0, 9.95, LO_END + .2, 9.95, *A, (.34, .35, .36)); g.f[-SEG:] = [q[::-1] for q in g.f[-SEG:]]
    g.strip(88.9, 9.95, 88.9, 10.35, *A, WHITE); g.strip(88.9, 10.35, 91.0, 10.35, *A, CON); glass.strip(89.0, 10.35, 89.0, 11.35, *A, (.55, .72, .82), 3, (0, 1, .02, .03)); metal.beam(P(89.0, -HALF, 11.38), P(89.0, HALF, 11.38), .07, .06, STEEL)
    glow_uv = (0, 1, 0, 1); boxes.strip(91.0, 10.35, 91.0, 13.0, *A, (1, 1, 1), SEG, glow_uv)
    for k in range(5): a = -HALF + 2 * HALF * (k + .5) / 5; metal.beam(P(90.95, a, 10.35), P(90.95, a, 13.0), .12, .12, WHITE)
    g.strip(87.9, 13.0, 91.2, 13.0, *A, (.46, .47, .48)); g.f[-SEG:] = [q[::-1] for q in g.f[-SEG:]]
    # upper deck: ribbon board on its edge, parapet and tier
    g.strip(87.85, 13.0, 87.85, 13.28, *A, WHITE); ribbon.strip(87.80, 13.28, 87.80, 14.42, *A, (1, 1, 1), SEG, (0, 1, 0, 1)); g.strip(87.85, 14.42, 87.85, 14.62, *A, WHITE); g.strip(87.85, 14.62, 88.05, 14.62, *A, WHITE); g.strip(88.05, 14.62, 88.05, 14.0, *A, CON); g.strip(88.05, 14.0, 88.9, 14.0, *A, CON)
    metal.beam(P(87.95, -HALF, 15.12), P(87.95, HALF, 15.12), .06, .06, STEEL)
    for k in range(6): a = -HALF + 2 * HALF * k / 6; metal.pipe(P(87.95, a, 14.62), P(87.95, a, 15.12), .025, STEEL, 4)
    tier(g, seats, UPPER, UP, VOM["upper"] if kind == "B" else None, deep)
    # back wall, a strip of daylight, then the roof
    g.strip(UP_END, UP_TOP, UP_END, UP_TOP + 1.9, *A, (.70, .72, .74)); g.strip(UP_END, UP_TOP + 1.9, UP_END + .3, UP_TOP + 1.9, *A, WHITE)
    hr = lambda r: ROOF_IN[1] + (ROOF_OUT[1] - ROOF_IN[1]) * (r - ROOF_IN[0]) / (ROOF_OUT[0] - ROOF_IN[0])
    uvr = (0, 5, 0, 9); roof.strip(ROOF_OUT[0], hr(ROOF_OUT[0]), 85.5, hr(85.5), *A, (.90, .92, .94), SEG, uvr); roof.strip(ROOF_OUT[0], hr(ROOF_OUT[0]) + .25, 85.5, hr(85.5) + .25, *A, WHITE, SEG, uvr); roof.f[-SEG:] = [q[::-1] for q in roof.f[-SEG:]]
    glass.strip(85.5, hr(85.5) + .1, ROOF_IN[0], hr(ROOF_IN[0]) + .1, *A, (.70, .85, .95), 3, (0, 1, .02, .03))                                             # clear front edge
    metal.strip(ROOF_IN[0], hr(82) - .55, ROOF_IN[0], hr(82) + .45, *A, WHITE); metal.strip(ROOF_IN[0], hr(82) - .55, ROOF_IN[0] + .5, hr(82) - .55, *A, STEEL); metal.f[-SEG:] = [q[::-1] for q in metal.f[-SEG:]]
    for r in (87, 91.5, 96, 100.5, 105): metal.pipe(P(r, -HALF, hr(r) - .22), P(r, HALF, hr(r) - .22), .09, STEEL)
    depth = lambda r: .9 + 2.5 * (r - 82) / 24; st = np.linspace(82.3, 106.2, 11)      # the cantilever truss, on the bay line
    for a in (-HALF,):
        top = [P(r, a, hr(r) - .15) for r in st]; bot = [P(r, a, hr(r) - .15 - depth(r)) for r in st]; metal.beam(top[0], top[-1], .24, .24, WHITE); metal.beam(bot[0], bot[-1], .24, .24, WHITE)
        for i in range(10): metal.pipe(bot[i], top[i], .06, WHITE, 5); metal.pipe(*((bot[i], top[i + 1]) if i % 2 else (top[i], bot[i + 1])), .06, WHITE, 5)
        metal.beam(P(106.2, a, UP_TOP - 3), P(106.2, a, hr(106.2)), .6, .6, WHITE); metal.beam(P(106.2, a, hr(106) + .1), P(100, a, hr(100) + 4.6), .3, .3, WHITE); metal.pipe(P(100, a, hr(100) + 4.6), P(86, a, hr(86) + .2), .07, STEEL); metal.pipe(P(100, a, hr(100) + 4.6), P(93, a, hr(93) + .2), .07, STEEL); metal.pipe(P(100, a, hr(100) + 4.6), P(108.5, a, hr(108.5)), .07, STEEL); metal.beam(P(100, a, hr(100)), P(100, a, hr(100) + 4.7), .26, .26, WHITE)
    # roof-edge floodlights
    for k in range(7):
        a = HALF * (-.78 + 1.56 * k / 6); c = np.array(P(82.7, a, hr(82.7) - 1.05)); ax = np.array([np.cos(a), 0, -np.sin(a)]); n = np.array([-np.sin(a) * .62, -.78, -np.cos(a) * .62]); n /= np.linalg.norm(n); u = np.cross(ax, n); q = [c + ax * x * .55 + u * y * .34 for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        metal.beam(c - n * .28, c - n * .02, 1.2, .8, DARK, up=u); glow.quad(q, (1, 1, 1), [(0, 0), (1, 0), (1, 1), (0, 1)]); 
        if np.dot(np.cross(q[1] - q[0], q[2] - q[0]), n) < 0: glow.f[-1] = glow.f[-1][::-1]
        metal.pipe(c - n * .2, P(82.7, a, hr(82.7) - .5), .05, STEEL, 4)
    return dict(Concrete=g, Seat=seats, Steel=metal, Roof=roof, Glass=glass, Glow=glow, Ribbon=ribbon)

def mats():
    out = {}
    def m(name, img=None, rough=.8, metal=0., emit=None):
        x = bpy.data.materials.new(name); x.use_nodes = True; t = x.node_tree; b = t.nodes["Principled BSDF"]; b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal; v = t.nodes.new("ShaderNodeVertexColor"); v.layer_name = "Color"; c = v.outputs[0]
        if img: i = t.nodes.new("ShaderNodeTexImage"); i.image = bpy.data.images.load(f"{WORK}/{img}"); y = t.nodes.new("ShaderNodeMix"); y.data_type = "RGBA"; y.blend_type = "MULTIPLY"; y.inputs[0].default_value = 1; t.links.new(i.outputs[0], y.inputs[6]); t.links.new(c, y.inputs[7]); c = y.outputs[2]
        t.links.new(c, b.inputs["Base Color"]); out[name] = x
        if emit: b.inputs["Emission Color"].default_value = (*emit, 1); b.inputs["Emission Strength"].default_value = 1
    m("Concrete", "concrete.webp", .92); m("Seat", "seat.webp", .48); m("Steel", None, .42, .25); m("Roof", "roof.webp", .5, .1); m("Glass", None, .08); m("Glow", None, .4, 0, (1, 1, 1)); m("Ribbon", None, .4); m("Boxes", "boxes.png", .25); m("Screen", None, .4); return out
MAT = mats()

def build(name, parts):
    v, f, c, t, mi = [], [], [], [], []; used = [k for k in parts if parts[k].f]
    for k, key in enumerate(used): p = parts[key]; o = len(v); v += p.v; f += [tuple(i + o for i in q) for q in p.f]; c += p.c; t += [p.t[i] for q in p.f for i in q]; mi += [k] * len(p.f)
    m = bpy.data.meshes.new(name); m.from_pydata([(float(x), float(-z), float(y)) for x, y, z in v], [], f); [m.materials.append(MAT[k]) for k in used]; m.polygons.foreach_set("material_index", mi)
    m.uv_layers.new(name="UVMap").data.foreach_set("uv", np.array(t, np.float32).ravel()); a = m.color_attributes.new("Color", "FLOAT_COLOR", "POINT"); a.data.foreach_set("color", np.hstack([np.array(c, np.float32), np.ones((len(c), 1), np.float32)]).ravel()); m.update()
    o = bpy.data.objects.new(name, m); bpy.context.scene.collection.objects.link(o); return o

objs = {}
for kind in "AB":
    boxes = Part(); parts = bay(kind); parts["Boxes"] = boxes; objs["Bay" + kind] = build("Bay" + kind, parts)

# ---- how much sky each point sees, with the neighbouring bays in place
rng = np.random.default_rng(2); dirs = rng.normal(size=(40, 3)); dirs /= np.linalg.norm(dirs, axis=1)[:, None]; dirs = [Vector(d) for d in dirs]
def soup(o, turns):
    m = o.data; co = np.empty(len(m.vertices) * 3); m.vertices.foreach_get("co", co); co = co.reshape(-1, 3); vs, fs = [], []
    for k in turns:
        t = np.radians(10 * k); R = np.array([[np.cos(t), -np.sin(t), 0], [np.sin(t), np.cos(t), 0], [0, 0, 1]]); b = len(vs) * len(co); vs.append(co @ R.T); fs += [tuple(i + b for i in p.vertices) for p in m.polygons if m.materials[p.material_index].name != "Glass"]
    return BVHTree.FromPolygons(np.concatenate(vs).tolist(), fs)
def sky(bvh, p, n):
    s = t = 0.
    for d in dirs:
        k = d.dot(n); d = d if k > 0 else -d; k = abs(k); t += k; hit = bvh.ray_cast(p + n * .03 + d * .01, d, 60)[3]; s += k * (1 if hit is None else min(1, hit / 45) ** 1.5 * .55)
    return s / t
def shade(o, bvh, floor=.30):
    m = o.data; c = m.color_attributes["Color"].data; seen = {}
    for p in m.polygons:
        if m.materials[p.material_index].name in ("Glow", "Ribbon", "Boxes", "Glass", "Screen"): continue
        n = p.normal
        for i in p.vertices:
            v = m.vertices[i].co; key = (round(v.x, 1), round(v.y, 1), round(v.z, 1), round(n.x), round(n.y), round(n.z)); q = seen.get(key)
            if q is None: q = seen[key] = floor + (1 - floor) * sky(bvh, v.lerp(p.center, .06), n)
            x = c[i].color; c[i].color = (x[0] * q, x[1] * q, x[2] * q, 1)
for o in list(objs.values()): shade(o, soup(o, (-1, 0, 1)))
bvh = soup(objs["BayA"], (-1, 0, 1)); see = lambda rs: [round(.30 + .70 * sky(bvh, Vector((0, -(r + .4), h + 1.0)), Vector((0, .6, .8))), 3) for r, h in rs]

# ---- floodlight mast, sightscreen, big screen, dugout
def solo(name, parts, floor=.35): o = build(name, parts); shade(o, soup(o, (0,)), floor); return o
s, gl = Part(), Part(); H = 56
w = lambda y: 2.3 - 1.5 * y / H; lv = np.linspace(0, H, 15)
for a, b in zip(lv, lv[1:]):
    for i in range(4):
        c0, c1 = [np.array([(-1, -1), (1, -1), (1, 1), (-1, 1)][j % 4]) for j in (i, i + 1)]; q = lambda c, y: (c[0] * w(y), y, c[1] * w(y)); s.pipe(q(c0, a), q(c0, b), .15, WHITE); s.pipe(q(c0, a), q(c1, b), .06, STEEL, 4); s.pipe(q(c1, a), q(c0, b), .06, STEEL, 4); s.pipe(q(c0, b), q(c1, b), .07, STEEL, 4)
T = np.radians(24); n = np.array([0, -np.sin(T), -np.cos(T)]); u = np.array([0, np.cos(T), -np.sin(T)]); C = np.array([0, H + 4.2, -.8])
for j in range(7): y = (j - 3) * 1.36; s.beam(C + u * (y - .62) - n * .3 + [-7.4, 0, 0], C + u * (y - .62) - n * .3 + [7.4, 0, 0], .16, .16, STEEL)
for x in (-7, -3.5, 0, 3.5, 7): s.beam(C + u * -4.9 - n * .5 + [x, 0, 0], C + u * 4.6 - n * .5 + [x, 0, 0], .2, .2, WHITE)
for x in (-1, 1): s.beam((x * .8, H, 0), C + u * 3 - n * .6 + [x * 2.4, 0, 0], .28, .28, WHITE)
for j in range(7):
    for i in range(10):
        c = C + u * (j - 3) * 1.36 + [(i - 4.5) * 1.48, 0, 0]; r = [np.array([np.cos(t), 0, 0]) * .56 + u * np.sin(t) * .56 for t in np.linspace(0, 2 * np.pi, 10, endpoint=False)]
        for k in range(10): a, b = r[k], r[(k + 1) % 10]; s.quad([c + b, c + a, c + a * .55 - n * .5, c + b * .55 - n * .5], (.30, .31, .33)); 
        for k in range(0, 10, 2): gl.quad([c, c + r[(k + 2) % 10] * .92, c + r[k + 1] * .92, c + r[k] * .92], (1, 1, 1), [(0, 0)] * 4)
solo("Floodlight", dict(Steel=s, Glow=gl))
s, g = Part(), Part()
for i in range(9): x = (i - 4) * 1.52; g.beam((x, .55, 0), (x, 6.9, 0), 1.53, .10, (.050, .056, .066))
for y in (.5, 6.98): s.beam((-6.95, y, 0), (6.95, y, 0), .16, .14, WHITE)
for x in (-6.95, 6.95): s.beam((x, 0, 0), (x, 7.05, 0), .16, .16, WHITE)
for x in (-5.5, -1.9, 1.9, 5.5): s.beam((x, 0, 1.9), (x, 6.2, .15), .1, .1, STEEL); s.beam((x, .2, 0), (x, .2, 2.0), .12, .12, STEEL)
solo("Sightscreen", dict(Steel=s, Concrete=g))
s, sc_ = Part(), Part(); W2, H2 = 7.3, 4.1
s.beam((0, 0, .45), (0, 0, 1.2), W2 * 2 + .6, H2 * 2 + .6, DARK); s.beam((0, 0, .02), (0, 0, .45), W2 * 2 + .5, H2 * 2 + .5, (.03, .032, .036)); sc_.quad([(W2, -H2, 0), (-W2, -H2, 0), (-W2, H2, 0), (W2, H2, 0)], (1, 1, 1), [(0, 0), (1, 0), (1, 1), (0, 1)])
for x in np.linspace(-W2, W2, 7): s.beam((x, -H2 - 1.1, 1.3), (x, H2 + .7, 1.3), .16, .3, STEEL)
for y in np.linspace(-H2, H2, 4): s.beam((-W2 - .2, y, 1.6), (W2 + .2, y, 1.6), .14, .14, STEEL)
solo("Screen", dict(Steel=s, Screen=sc_))
s, g, st = Part(), Part(), Part(); L = 5.2; arc = [(1.35 - 1.5 * np.sin(t) * 1.15, .1 + 2.35 * np.sin(np.pi / 2 - t * .25) * min(1, .25 + t * 1.6)) for t in np.linspace(0, 1.45, 8)]
arc = [(1.35, .1), (1.36, .9), (1.28, 1.6), (1.0, 2.1), (.5, 2.36), (-.1, 2.45), (-.75, 2.42)]
for (a, b), (c, d) in zip(arc, arc[1:]): g.quad([(-L, b, a), (L, b, a), (L, d, c), (-L, d, c)], (.55, .72, .85), [(0, .02)] * 4)
for x in np.linspace(-L, L, 6): [s.beam((x, b, a), (x, d, c), .07, .07, WHITE, up=(1, 0, 0)) for (a, b), (c, d) in zip(arc, arc[1:])]
s.beam((-L, 2.45, -.75), (L, 2.45, -.75), .1, .16, NAVY); s.beam((-L, .05, .3), (L, .05, .3), 2.2, .1, (.3, .32, .35))
for i in range(12): x = (i - 5.5) * .82; st.beam((x, .50, .10), (x, .50, .62), .56, .09, (.03, .16, .46)); st.beam((x, .55, .64), (x, 1.15, .78), .56, .08, (.03, .16, .46)); s.beam((x, .1, .4), (x, .48, .4), .08, .08, DARK)
for q in (st,): q.t = [(.2, .8)] * len(q.t)
solo("Dugout", dict(Steel=s, Glass=g, Seat=st))

bpy.ops.wm.save_as_mainfile(filepath=WORK + "/stadium.blend"); out = REPO + "/client/public/models/stadium"; os.makedirs(out, exist_ok=True); bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=out + "/stadium.glb", export_format="GLB", use_selection=True, export_yup=True, export_image_format="WEBP", export_image_quality=86, export_vertex_color="ACTIVE", export_animations=False)
r3 = lambda rs: [[round(a, 3), round(b, 3)] for a, b in rs]
json.dump(dict(bays=BAYS, aisle=AISLE, seatPitch=.52, vomitory=VOM, lower=dict(rows=r3(LO), light=see(LO)), upper=dict(rows=r3(UP), light=see(UP)), roof=dict(inner=ROOF_IN, outer=ROOF_OUT), deck=dict(inner=87.85, outer=105.6, height=13.0)), open(REPO + "/client/src/game/scenes/stadiumLayout.json", "w"), separators=(",", ":"))
print("GLB", os.path.getsize(out + "/stadium.glb"), {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects}, "top", UP_TOP, UP_END)

# ---- preview: a quarter of the bowl from the middle
col = bpy.context.scene.collection
for k in range(-4, 5):
    o = objs["BayA" if k % 2 == 0 else "BayB"]; c = o if k in (0,) else bpy.data.objects.new("i", o.data); 
    if c is not o and k != 1: col.objects.link(c)
    c = c if k != 1 else o; c.rotation_euler = (0, 0, np.radians(10 * k))
for n_, l in (("Floodlight", (30, -118, 0)), ("Sightscreen", (0, -71.5, 0)), ("Screen", (-14, -86.6, 19.3)), ("Dugout", (14, -71.6, 0))): bpy.data.objects[n_].location = l
sc = bpy.context.scene; cam = studio((1300, 730)); [bpy.data.objects.remove(o) for o in list(bpy.data.objects) if o.type == "LIGHT"]; l = bpy.data.lights.new("sun", "SUN"); l.energy = 3.4; o = bpy.data.objects.new("sun", l); o.rotation_euler = (np.radians(38), 0, np.radians(-40)); col.objects.link(o); sc.world.node_tree.nodes["Background"].inputs[0].default_value = (.35, .55, .9, 1); sc.world.node_tree.nodes["Background"].inputs[1].default_value = 1.; cam.data.clip_end = 500
shot(cam, WORK + "/st_a.png", (0, 9, 1.7), (0, -60, 12), lens=26); shot(cam, WORK + "/st_b.png", (10, -50, 6), (-6, -90, 16), lens=30); shot(cam, WORK + "/st_c.png", (0, -30, 1.7), (3, -80, 3.5), lens=50); shot(cam, WORK + "/st_d.png", (5, 5, 1.7), (28, -118, 50), lens=70); montage([WORK + f"/st_{x}.png" for x in "abcd"], WORK + "/st.png", 2)
