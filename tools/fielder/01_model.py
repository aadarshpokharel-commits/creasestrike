"""Step 1: human base, original face, garments, skeleton and weights."""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "bowler"))
from common import *

HS = mpfb("humanservice", "HumanService")
TS = mpfb("targetservice", "TargetService")

bpy.ops.wm.read_homefile(use_empty=True, use_factory_startup=False)
body = HS.create_human(scale=0.1, macro_detail_dict={
    "gender": 1.0, "age": .54, "muscle": .74, "weight": .43, "proportions": .72, "height": .60,
    "cupsize": .5, "firmness": .5, "race": {"asian": .30, "caucasian": .58, "african": .12}})
body.name = "Body"

# An original face: these are design choices, not a likeness of any player.
face = {
    "head/head-oval": .15, "head/head-square": .30, "head/head-fat-decr": .25,
    "chin/chin-width-incr": .40, "chin/chin-height-incr": .1, "chin/chin-prominent-incr": .10, "chin/chin-bones-incr": .2,
    "cheek/l-cheek-bones-incr": .15, "cheek/r-cheek-bones-incr": .15,
    "cheek/l-cheek-volume-decr": .35, "cheek/r-cheek-volume-decr": .35,
    "neck/neck-scale-horiz-incr": .2,
}
for t, v in face.items():
    p = TS.target_full_path(t.split("/")[1])
    if not p:
        print("MISSING TARGET", t); continue
    TS.load_target(body, p, weight=v, name=t.split("/")[1])

rig = HS.add_builtin_rig(body, "game_engine")
rig.name = rig.data.name = "FielderRig"

def add(kind, folder, item, typ, **kw):
    o = HS.add_mhclo_asset(os.path.join(ASSETS, kind, folder, item + ".mhclo"), body, asset_type=typ, subdiv_levels=0, **kw)
    o.name = item
    print("ASSET", item, len(o.data.vertices), len(o.data.polygons))
    return o

suit = args()[0] if args() else "male_casualsuit04"
add("clothes", suit, suit, "Clothes")
add("clothes", "shoes05", "shoes05", "Clothes")
add("eyes", "high-poly", "high-poly", "Eyes")
add("eyebrows", "eyebrow012", "eyebrow012", "Eyebrows")
add("eyelashes", "eyelashes02", "eyelashes02", "Eyelashes")
add("hair", "short02", "short02", "Hair")
HS.set_character_skin(os.path.join(ASSETS, "skins/young_caucasian_male/young_caucasian_male.mhmat"), body, skin_type="MAKESKIN")

bpy.context.view_layer.update()
zs = [(body.matrix_world @ Vector(c)).z for c in body.bound_box]
print("HEIGHT(with helpers)", max(zs) - min(zs), "OBJECTS", [(o.name, o.type) for o in bpy.data.objects])
print("HEADBONE", rig.matrix_world @ rig.data.bones["head"].tail_local, "HAND", rig.data.bones["hand_r"].head_local, "ARM", rig.data.bones["upperarm_r"].head_local)
bpy.ops.wm.save_as_mainfile(filepath=WORK + "/01.blend")

cam = studio((560, 800))
P = []
for n, loc, tgt, orth in (("f", (0, -6, 1), (0, 0, .95), 2.05), ("s", (6, 0, 1), (0, 0, .95), 2.05), ("b", (0, 6, 1), (0, 0, .95), 2.05), ("h", (.25, -2, 1.75), (0, -.05, 1.68), .5), ("q", (1.6, -1.6, 1.75), (0, -.05, 1.68), .5)):
    p = f"{WORK}/p_{n}.png"; shot(cam, p, loc, tgt, ortho=orth); P.append(p)
montage(P, WORK + "/01.png", 5)
