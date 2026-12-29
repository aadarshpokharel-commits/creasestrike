"""Renders spectators from real 3D people: run.sh ../stadium/crowd.py <first> <last>. Then crowd_atlas.py packs them.

Each person is drawn from the front in eight poses, plus a mask of the shirt so the game can recolour it.
"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "bowler"))
from common import *
from solver import Rx, Ry, Rz
from mathutils import Matrix
HS = mpfb("humanservice", "HumanService")
A, B = map(int, args()[:2])
M = [f"male_casualsuit0{i}" for i in range(1, 7)]; F = ["female_casualsuit01", "female_casualsuit02", "female_sportsuit01"]
# gender, age, build, race (african, asian, caucasian), clothes, hair, skin
PEOPLE = [
    (1, .5, .5, (.1, .5, .4), M[0], "short02", "young_asian_male"), (0, .5, .45, (.1, .5, .4), F[0], "long01", "young_asian_female"), (1, .72, .62, (.1, .5, .4), M[1], "short03", "middleage_asian_male"), (1, .5, .5, (.9, .1, 0), M[2], "short04", "young_african_male"),
    (0, .55, .5, (0, .1, .9), F[1], "ponytail01", "young_caucasian_female"), (1, .5, .45, (0, .1, .9), M[3], "short01", "young_caucasian_male"), (1, .8, .66, (0, .1, .9), M[4], "short02", "middleage_caucasian_male"), (0, .5, .5, (.9, .1, 0), F[2], "braid01", "young_african_female"),
    (1, .5, .42, (.2, .5, .3), M[5], "short04", "young_asian_male"), (0, .72, .6, (.1, .6, .3), F[0], "bob01", "middleage_asian_female"), (1, .72, .55, (.9, .1, 0), M[0], None, "middleage_african_male"), (0, .5, .45, (0, .1, .9), F[2], "long01", "young_caucasian_female"),
    (1, .5, .55, (.2, .6, .2), M[1], "short01", "young_asian_male"), (1, .9, .5, (0, .1, .9), M[3], None, "old_caucasian_male"), (0, .5, .5, (.2, .6, .2), F[1], "braid01", "young_asian_female"), (1, .5, .5, (.8, .1, .1), M[4], "short02", "young_african_male"),
    (1, .34, .45, (.1, .5, .4), M[2], "short03", "young_asian_male"), (0, .34, .45, (.1, .4, .5), F[0], "ponytail01", "young_asian_female"), (1, .7, .7, (.1, .6, .3), M[5], "short02", "middleage_asian_male"), (0, .7, .55, (0, .1, .9), F[1], "bob02", "middleage_caucasian_female"),
    (1, .5, .5, (.1, .5, .4), M[3], "short04", "middleage_asian_male"), (0, .5, .5, (.5, .3, .2), F[2], "bob01", "young_african_female"), (1, .5, .5, (0, .2, .8), M[1], "short03", "young_caucasian_male"), (1, .86, .55, (.1, .6, .3), M[0], "short01", "old_asian_male")]

def pose(rig, R, lift):
    """R: rotation of each bone from rest, armature space. Bones not named follow their parent."""
    W, H = {}, {}
    for b in rig.data.bones:
        p = b.parent.name if b.parent else None; r = R.get(b.name)
        W[b.name] = np.array(r) if r is not None else W[p] if p else np.eye(3)
        H[b.name] = H[p] + W[p] @ (np.array(b.head_local) - np.array(b.parent.head_local)) if p else np.array(b.head_local) + [0, 0, lift]
        m = Matrix((W[b.name] @ np.array(b.matrix_local.to_3x3())).tolist()).to_4x4(); m.translation = Vector(H[b.name]); rig.pose.bones[b.name].matrix = m; bpy.context.view_layer.update()

def limb(rig, a, b, d):
    """Rotation that points the bone a (towards b) along d."""
    u = np.array(rig.data.bones[b].head_local) - np.array(rig.data.bones[a].head_local); return np.array(Vector(u).normalized().rotation_difference(Vector(d).normalized()).to_matrix())

def arms(rig, R, T, l, r):
    """l and r: directions of upper arm and forearm, for a body turned by T. x is outwards."""
    for s, sg, (u, f) in (("l", 1, l), ("r", -1, r)):
        R["upperarm_" + s] = T @ limb(rig, "upperarm_" + s, "lowerarm_" + s, (u[0] * sg, u[1], u[2])); q = limb(rig, "lowerarm_" + s, "hand_" + s, (f[0] * sg, f[1], f[2])); R["lowerarm_" + s] = T @ q; R["hand_" + s] = T @ q
    return R

def poses(rig, i):
    k = (i * 37 % 10) / 10; out = []
    def body(lean, yaw, head, sit, spread=.16):
        T = Rz(yaw) @ Rx(lean); R = {"spine_01": T, "spine_02": T, "spine_03": T, "head": Rz(yaw + head[0]) @ Rx(head[1])}
        if sit:
            for s, sg in (("l", 1), ("r", -1)): R["thigh_" + s] = limb(rig, "thigh_" + s, "calf_" + s, (sg * spread, -1, .02)); R["calf_" + s] = limb(rig, "calf_" + s, "foot_" + s, (sg * .03, -.05 - .25 * k, -1)); R["foot_" + s] = np.eye(3)
        return R, T
    drop = np.array(rig.data.bones["thigh_l"].head_local)[2] - np.array(rig.data.bones["calf_l"].head_local)[2]; sit = -(drop - .06)
    def add(*b, l, r, lift): R, T = body(*b); out.append((arms(rig, R, T, l, r), lift))
    add(8, 0, (0, 4), True, l=((.12, -.45, -1), (-.35, -1, -.30)), r=((.12, -.45, -1), (-.35, -1, -.30)), lift=sit)
    add(16, 10 - 20 * k, (12 - 24 * k, 0), True, l=((.18, -.8, -1), (-.55, -.7, .45)), r=((.15, -.5, -1), (-.3, -1, -.25)), lift=sit)
    add(4, 0, (0, 0), True, l=((.22, -.55, -1), (-.55, -1, .62)), r=((.22, -.55, -1), (-.55, -1, .62)), lift=sit)
    add(4, 0, (0, 0), True, l=((.35, -.5, -1), (.05, -1, .66)), r=((.35, -.5, -1), (.05, -1, .66)), lift=sit)
    add(-6, 0, (0, -10), False, l=((.55, -.25, 1), (.10, -.12, 1)), r=((.55, -.25, 1), (.10, -.12, 1)), lift=0)
    add(-4, 8, (-6, -8), False, l=((.8, -.2, .75), (.45, -.2, 1)), r=((.62, -.2, 1), (-.10, -.1, 1)), lift=.05)
    add(2, 0, (0, -4), False, l=((.28, -.6, -.75), (-.55, -.9, .8)), r=((.28, -.6, -.75), (-.55, -.9, .8)), lift=0)
    add(0, -10, (6, -6), False, l=((.25, .1, -1), (.1, -.5, -.9)), r=((.4, -.35, 1), (-.02, -.25, 1)), lift=0)
    return out

for i in range(A, min(B, len(PEOPLE))):
    g, age, wt, race, suit, hair, skin = PEOPLE[i]
    bpy.ops.wm.read_homefile(use_empty=True, use_factory_startup=False)
    body = HS.create_human(scale=.1, macro_detail_dict={"gender": float(g), "age": age, "muscle": .5, "weight": wt, "proportions": .5, "height": .46 + .02 * (i % 5), "cupsize": .5, "firmness": .5, "race": {"african": race[0], "asian": race[1], "caucasian": race[2]}})
    rig = HS.add_builtin_rig(body, "game_engine")
    def add(kind, item, typ): p = os.path.join(ASSETS, kind, item, item + ".mhclo"); return HS.add_mhclo_asset(p, body, asset_type=typ, subdiv_levels=0) if os.path.exists(p) else print("MISSING", p)
    cloth = add("clothes", suit, "Clothes"); add("clothes", f"shoes0{1 + i % 6}", "Clothes"); add("eyes", "high-poly", "Eyes"); add("eyebrows", "eyebrow001", "Eyebrows")
    if hair: add("hair", hair, "Hair")
    HS.set_character_skin(os.path.join(ASSETS, f"skins/{skin}/{skin}.mhmat"), body, skin_type="MAKESKIN"); bpy.context.view_layer.update()
    waist = rig.data.bones["pelvis"].head_local[2] + .05; at = cloth.data.attributes.new("shirt", "FLOAT", "POINT"); mw = cloth.matrix_world; at.data.foreach_set("value", [min(1, max(0, ((mw @ v.co).z - waist) / .03 + .5)) for v in cloth.data.vertices])
    sc = bpy.context.scene; cam = studio((256, 340)); sc.render.film_transparent = True; sc.view_settings.view_transform = "Standard"; sc.eevee.taa_render_samples = 12
    for o in bpy.data.objects:
        if o.type == "LIGHT": o.data.energy *= {"key": 1.3, "fill": 1.8, "rim": .35, "back": .25}[o.name]
    frames = poses(rig, i)
    for f, (R, lift) in enumerate(frames): pose(rig, R, lift); shot(cam, f"{WORK}/crowd/{i:02d}_{f}.png", (0, -6, .35), (0, 0, 1.075), ortho=2.17)
    # second pass: the shirt alone, as a mask
    mk = bpy.data.materials.new("mask"); mk.use_nodes = True; t = mk.node_tree; t.nodes.clear(); a = t.nodes.new("ShaderNodeAttribute"); a.attribute_name = "shirt"; e = t.nodes.new("ShaderNodeEmission"); o = t.nodes.new("ShaderNodeOutputMaterial"); t.links.new(a.outputs["Fac"], e.inputs[0]); t.links.new(e.outputs[0], o.inputs[0])
    for x in bpy.data.objects:
        if x.type == "MESH": x.data.materials.clear(); x.data.materials.append(mk)
    sc.view_settings.view_transform = "Raw"
    for f, (R, lift) in enumerate(frames): pose(rig, R, lift); shot(cam, f"{WORK}/crowd/{i:02d}_{f}m.png", (0, -6, .35), (0, 0, 1.075), ortho=2.17)
    print("PERSON", i)
