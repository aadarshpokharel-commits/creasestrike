"""Builds client/public/models/bat/bat.glb: willow blade, bound handle, batting gloves and sleeves.

Run through tools/bowler/run.sh ../bat/build.py after tools/bat/textures.py, with BOWLER_WORK holding the textures.
Nodes: Bat (origin at the sweet spot), Gloves (same origin, right-handed), SleeveFore and SleeveUpper (origin at the wrist end, along +Z).
"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "bowler")); sys.path.insert(0, os.path.dirname(__file__))
from common import *
from shape import *
import paint

bpy.ops.wm.read_homefile(use_empty=True, use_factory_startup=False)
rng = np.random.default_rng(5)

def mesh(name, verts, faces, uvs=None, mat=None, colour=None):
    m = bpy.data.meshes.new(name); m.from_pydata([tuple(map(float, v)) for v in verts], [], faces); m.update()
    if uvs is not None:
        l = m.uv_layers.new(name="UVMap"); l.data.foreach_set("uv", np.asarray(uvs, np.float32).ravel())
    if colour is not None:
        c = m.color_attributes.new("Color", "FLOAT_COLOR", "POINT"); c.data.foreach_set("color", np.tile(np.array([*colour, 1], np.float32), len(verts)))
    m.shade_smooth(); o = bpy.data.objects.new(name, m); bpy.context.scene.collection.objects.link(o)
    if mat: m.materials.append(mat)
    return o

def material(name, base, normal, rough=None, r=.6, vcol=False, strength=1.):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; b = t.nodes["Principled BSDF"]; b.inputs["Roughness"].default_value = r
    def img(f, cs):
        n = t.nodes.new("ShaderNodeTexImage"); n.image = bpy.data.images.load(f"{WORK}/{f}.png"); n.image.colorspace_settings.name = cs; return n
    c = img(base, "sRGB").outputs[0]
    if vcol:
        a = t.nodes.new("ShaderNodeVertexColor"); a.layer_name = "Color"; x = t.nodes.new("ShaderNodeMix"); x.data_type = "RGBA"; x.blend_type = "MULTIPLY"; x.inputs[0].default_value = 1; t.links.new(c, x.inputs[6]); t.links.new(a.outputs[0], x.inputs[7]); c = x.outputs[2]
    t.links.new(c, b.inputs["Base Color"])
    n = t.nodes.new("ShaderNodeNormalMap"); n.inputs[0].default_value = strength; t.links.new(img(normal, "Non-Color").outputs[0], n.inputs[1]); t.links.new(n.outputs[0], b.inputs["Normal"])
    if rough:
        s = t.nodes.new("ShaderNodeSeparateColor"); t.links.new(img(rough, "Non-Color").outputs[0], s.inputs[0]); t.links.new(s.outputs[1], b.inputs["Roughness"])
    return m

WILLOW = material("Willow", "blade", "blade_n", "blade_r"); GRIP = material("Grip", "grip", "grip_n", r=.82)
LEATHER = material("Glove", "leather", "leather_n", r=.62, vcol=True, strength=.7); CLOTH = material("Sleeve", "cloth", "cloth_n", r=.86, vcol=True, strength=.8)

# ---- blade: a lofted skin with a rounded toe
us = np.concatenate([np.linspace(0, .42, 45)[:-1], np.linspace(.42, .5, 9)[:-1], np.linspace(.5, .92, 29)[:-1], np.linspace(.92, 1, 9)])
zs = np.concatenate([TOE + .024 * (1 - np.cos(np.linspace(0, np.pi / 2, 12)))[:-1], np.linspace(TOE + .024, SHOULDER - .012, 62)[:-1], np.linspace(SHOULDER - .012, NECK, 20)])
V, F, T = [], [], []; n = len(us)
for z in zs:
    x, y = section(us, np.full(n, z)); k = 1 - .16 * (1 - smooth(TOE, TOE + .012, z)); V += [(a, (b + .008) * k - .008, z) for a, b in zip(x, y)]
uv = lambda i, j: (us[i], (zs[j] - TOE) / (NECK - TOE))
for j in range(len(zs) - 1):
    for i in range(n - 1):
        F.append((j * n + i + 1, j * n + i, (j + 1) * n + i, (j + 1) * n + i + 1)); T += [uv(i + 1, j), uv(i, j), uv(i, j + 1), uv(i + 1, j + 1)]
c = len(V); V.append((0, -.006, TOE - .0015))
for i in range(n - 1): F.append((i, i + 1, c)); T += [uv(i, 0), uv(i + 1, 0), (us[i], .002)]
blade = mesh("Blade", V, F, T, WILLOW)

# ---- handle: string binding at the shoulder, then the rubber grip with its rolled ends
def lathe(name, prof, mat, seg=40, uvz=.25, squash=1.12):
    V, F, T = [], [], []; n = seg + 1; L = np.concatenate([[0], np.cumsum([np.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(prof, prof[1:])])])
    for r, z in prof: V += [(r * np.cos(a), r * squash * np.sin(a), z) for a in np.linspace(0, 2 * np.pi, n)]
    for j in range(len(prof) - 1):
        for i in range(seg):
            F.append((j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i)); T += [(q / seg, L[w] / uvz) for q, w in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))]
    return mesh(name, V, F, T, mat)
g = [(.0150, .370), (.0188, .3705), (.0196, .373), (.0190, .377)] + [(.0186 - .0008 * np.sin((z - .38) / .25 * np.pi), z) for z in np.linspace(.381, .632, 26)] + [(.0190, .636), (.0200, .641), (.0204, .646), (.0196, .651), (.0172, TOP - .001), (.010, TOP), (.0005, TOP + .0004)]
grip = lathe("GripSleeve", g, GRIP)

# ---- gloves. Angles go round the handle; 90 degrees is the bowler's side, 270 the batter's.
R0 = .0195
def arc(a, r, z): t = np.radians(a); return np.array([r * np.cos(t), r * 1.08 * np.sin(t), z])
def tube(path, wid, thk, seg=18, power=2.6, name="p", colour=(1, 1, 1), up=None, blunt=5.):
    """Padded roll along a path. wid across, thk in depth, in metres; ends are rounded off."""
    P = np.array(path); n = len(P); d = np.gradient(P, axis=0); d /= np.linalg.norm(d, axis=1)[:, None]; V, F = [], []
    s = np.linspace(-1, 1, n); prof = np.clip(1 - np.abs(s) ** blunt, 0, 1) ** .5
    for i in range(n):
        o = up[i] if up is not None else np.array([P[i][0], P[i][1], 0]); o = o - d[i] * (o @ d[i]); o /= np.linalg.norm(o); w = np.cross(d[i], o)
        for a in np.linspace(0, 2 * np.pi, seg, endpoint=False):
            ca, sa = np.cos(a), np.sin(a); f = (abs(ca) ** power + abs(sa) ** power) ** (-1 / power); k = max(prof[i], .02)
            wi, th = (wid[i], thk[i]) if np.ndim(wid) else (wid, thk); V.append(P[i] + w * ca * f * wi / 2 * k + o * sa * f * th / 2 * k)
    for i in range(n - 1):
        for j in range(seg): F.append((i * seg + j, i * seg + (j + 1) % seg, (i + 1) * seg + (j + 1) % seg, (i + 1) * seg + j))
    F += [tuple(range(seg))[::-1], tuple((n - 1) * seg + j for j in range(seg))]
    return mesh(name, V, F, None, None, colour)

WHITE, BLUE, NAVY, ORANGE, PALM = (.86, .87, .88), (.03, .30, .62), (.018, .032, .085), (.85, .20, .02), (.62, .60, .56)
def bend(a0, a1, r, z, n=11, dz=0): return [arc(a, r, z + dz * t) for a, t in zip(np.linspace(a0, a1, n), np.linspace(0, 1, n))]
def hand(zc, knuckle, sgn):
    """knuckle: where the fingers start; sgn: direction they wrap. Thumb side towards the blade."""
    parts = []; add = lambda *a, **k: parts.append(tube(*a, **k))
    K = lambda a: knuckle + sgn * a
    for i, (dz, L) in enumerate(((-.0355, 196), (-.0120, 214), (.0115, 206), (.0340, 180))):            # index to little finger
        z = zc + dz; add(bend(K(-10), K(L), R0 + .0105, z, 26), .0215, .0190, colour=NAVY)               # the finger itself
        cuts = np.array([0, .30, .56, .78, 1.0]) * L - 4
        for k in range(4): add(bend(K(cuts[k] + 2.2), K(cuts[k + 1] - 2.2), R0 + .0190, z, 13), .0236, .0165 - .0012 * k, colour=(WHITE, BLUE, WHITE, WHITE)[k])
    # palm and back of the hand, from the knuckles to the wrist on the batter's side
    k0 = arc(K(0), R0 + .013, zc); out = arc(K(0), 1, 0); tan = np.cross([0, 0, 1], out) * -sgn
    along = tan * .97 + np.array([0, 0, .16]); along /= np.linalg.norm(along); wrist = k0 + along * .094 + out * .004
    line = lambda a, b, off, dz, n=16: [k0 + along * t + out * (off - .10 * max(0, t - .05)) + np.array([0, 0, dz * (1 - .32 * smooth(.03, .095, t))]) for t in np.linspace(a, b, n)]
    outs = lambda n: np.tile(out, (n, 1))
    add(line(-.012, .100, .000, 0), np.linspace(.094, .062, 16), np.full(16, .030), colour=PALM, up=outs(16), seg=28, blunt=7.)
    for i, dz in enumerate((-.0355, -.0120, .0115, .0340)):
        add(line(.000, .026, .0135, dz), .0234, .0170, colour=WHITE, up=outs(16)); add(line(.029, .051, .0135, dz), .0230, .0160, colour=BLUE if i in (1, 2) else WHITE, up=outs(16))
    add(line(.052, .082, .0120, 0), .078, .0165, colour=NAVY, up=outs(16), seg=26, blunt=8.)
    add([k0 + along * .067 + out * .0215 + np.array([0, 0, d]) for d in np.linspace(-.026, .026, 12)], .013, .006, colour=ORANGE, up=outs(12))
    # thumb: up from the heel and across the batter's side of the handle
    a = K(-52); T = [arc(a, R0 + .024, zc - .012), arc(K(-72), R0 + .021, zc - .036), arc(K(-104), R0 + .016, zc - .052), arc(K(-138), R0 + .0135, zc - .057)]
    q = np.linspace(0, 1, 24); spl = np.array([np.interp(q, np.linspace(0, 1, 4), [t[i] for t in T]) for i in range(3)]).T
    for _ in range(5): spl[1:-1] = (spl[:-2] + spl[1:-1] * 2 + spl[2:]) / 4
    add(spl, .0245, .0225, colour=NAVY); up = np.array([[p[0], p[1], 0] for p in spl])
    for c0, c1, c in ((3, 13, WHITE), (14, 24, WHITE)): add(spl[c0:c1] + up[c0:c1] / np.linalg.norm(up[c0:c1], axis=1)[:, None] * .0075, .0250, .0175, colour=c, up=up[c0:c1])
    # cuff: towelling band, then the strap
    for c0, c1, w, t_, c in ((.080, .124, .078, .060, WHITE), (.090, .108, .082, .064, BLUE)): add([k0 + along * t + out * -.004 for t in np.linspace(c0, c1, 14)], w, t_, colour=c, up=outs(14), seg=30, blunt=9., power=2.2)
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts: o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.join(); return bpy.context.object, k0 + along * .108, along
bottom, wb, ab = hand(.470, 172, -1); top, wt, at = hand(.578, 8, 1)
bottom.select_set(True); top.select_set(True); bpy.context.view_layer.objects.active = bottom; bpy.ops.object.join(); gloves = bpy.context.object; gloves.name = "Gloves"
def boxuv(o, scale):
    m = o.data; l = m.uv_layers.new(name="UVMap") if not m.uv_layers else m.uv_layers.active
    for p in m.polygons:
        k = int(np.argmax(np.abs(p.normal))); i, j = [(1, 2), (0, 2), (0, 1)][k]
        for q in p.loop_indices: c = m.vertices[m.loops[q].vertex_index].co; l.data[q].uv = (c[i] / scale, c[j] / scale)
boxuv(gloves, .065); gloves.data.materials.clear(); gloves.data.materials.append(LEATHER)

# ---- sleeves: cloth tubes with folds gathered at the ends
def sleeve(name, L, r0, r1, seed, stripe):
    nu, nv = 40, 60; V, F, T, C = [], [], [], []
    for j in range(nv):
        t = j / (nv - 1); r = r0 + (r1 - r0) * t ** .8; r *= np.sqrt(max(.03, 1 - max(0, (t - .93) / .07) ** 2)) * np.sqrt(max(.05, 1 - max(0, (.04 - t) / .04) ** 2 * .5))
        for i in range(nu + 1):
            a = 2 * np.pi * i / nu; p = np.array([[np.cos(a) * 1.4, np.sin(a) * 1.4, t * 7 + .7 * np.sin(a + seed)]]); f = (float(paint.fbm(p, (1, 1, 1), seed, 3)[0]) - .5) * 2; ring = np.sin(t * 52 + 2.2 * np.sin(a * 2 + seed)) * (.35 + .65 * np.exp(-t * 6) + .5 * np.exp(-(1 - t) * 8))
            q = r + .0065 * f + .0018 * ring; V.append((q * np.cos(a), -L * t, q * .92 * np.sin(a))); C.append((*((.05, .32, .66) if stripe and abs(a - np.pi / 2) < .16 else NAVY if j < 3 else (.80, .83, .88)), 1))
    for j in range(nv - 1):
        for i in range(nu):
            f = (j * (nu + 1) + i, j * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i); F.append(f); T += [((q % (nu + 1)) / nu * 3, (q // (nu + 1)) / nv * 5) for q in f]
    o = mesh(name, V, F, T, CLOTH, (1, 1, 1)); o.data.color_attributes["Color"].data.foreach_set("color", np.array(C, np.float32).ravel()); return o
fore = sleeve("SleeveFore", .27, .034, .049, 3, True); upper = sleeve("SleeveUpper", .30, .049, .058, 8, True)

# ---- contact shading, baked into the vertex colours
bpy.context.view_layer.update()
from mathutils.bvhtree import BVHTree
def occlude(o, others, reach=.05, rays=48, amount=.8):
    bvh = [BVHTree.FromObject(x, bpy.context.evaluated_depsgraph_get()) for x in others]; m = o.data; c = m.color_attributes["Color"]; d = rng.normal(size=(rays, 3)); d /= np.linalg.norm(d, axis=1)[:, None]; n = [v.normal.copy() for v in m.vertices]
    for i, v in enumerate(m.vertices):
        h = t = 0.
        for q in d:
            q = Vector(q); k = q.dot(n[i])
            if k < 0: q, k = -q, -k
            t += k; best = min([b.ray_cast(v.co + n[i] * .0006 + q * .0006, q, reach)[3] or reach for b in bvh]); h += k * (1 - best / reach)
        f = 1 - amount * (h / t) ** .8; x = c.data[i].color; c.data[i].color = (x[0] * f, x[1] * f, x[2] * f, 1)
occlude(gloves, [gloves, grip])

bpy.ops.object.select_all(action="DESELECT"); blade.select_set(True); grip.select_set(True); bpy.context.view_layer.objects.active = blade; bpy.ops.object.join(); blade.name = "Bat"
for o in bpy.data.objects:
    o.data.name = o.name; import bmesh
    b = bmesh.new(); b.from_mesh(o.data); bmesh.ops.recalc_face_normals(b, faces=b.faces); b.to_mesh(o.data); b.free()
bpy.ops.wm.save_as_mainfile(filepath=WORK + "/bat.blend")
out = REPO + "/client/public/models/bat"; os.makedirs(out, exist_ok=True); bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=out + "/bat.glb", export_format="GLB", use_selection=True, export_yup=True, export_image_format="WEBP", export_image_quality=92, export_vertex_color="ACTIVE", export_animations=False, export_extras=False)
print("GLB", os.path.getsize(out + "/bat.glb"), {o.name: len(o.data.polygons) for o in bpy.data.objects}); y = lambda v: [round(float(v[0]), 4), round(float(v[2]), 4), round(float(-v[1]), 4)]
print("WRISTS bottom", y(wb), y(ab), "top", y(wt), y(at))

for i, (o, p) in enumerate(((fore, wb), (upper, None))): o.hide_render = i == 1
fore.location = Vector(wb); fore.rotation_euler = Vector((0, -1, 0)).rotation_difference(Vector(ab + np.array([-.3, 0, .5])).normalized()).to_euler()
cam = studio((520, 900)); P = []
for k, (l, t, z) in enumerate((((0, -3, .22), (0, 0, .22), 1.0), ((0, 3, .22), (0, 0, .22), 1.0), ((3, 0, .22), (0, 0, .22), 1.0), ((-1.2, -1.6, 1.0), (0, 0, .22), 1.0), ((.3, -2, .55), (0, 0, .53), .34), ((-1.5, -1.5, .3), (0, 0, .53), .34), ((0, 2, .6), (0, 0, .53), .34), ((.8, -1.8, -.5), (0, 0, -.12), .32))): p = f"{WORK}/b{k}.png"; shot(cam, p, l, t, ortho=z); P.append(p)
montage(P, WORK + "/bat.png", 4)
