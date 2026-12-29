"""Step 4: export the GLB and the animation metadata the game reads."""
import os, sys, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "bowler"))
from common import *
bpy.ops.wm.open_mainfile(filepath=WORK + "/03.blend")
out = REPO + "/client/public/models/umpire"; os.makedirs(out, exist_ok=True)
rig = bpy.data.objects["UmpireRig"]; rig.animation_data.action = None; rig.name = "Umpire"
for o in bpy.data.objects:
    o.select_set(o.type in ("MESH", "ARMATURE"))
    if o.type == "MESH":
        o.data.name = o.name
        for a in [a.name for a in o.data.attributes if a.name.startswith("custom_") and a.name != "custom_normal"]: o.data.attributes.remove(o.data.attributes[a])
        for k in list(o.keys()): del o[k]
for k in list(rig.keys()): del rig[k]
for t in rig.animation_data.nla_tracks: t.mute = False
bpy.ops.export_scene.gltf(filepath=out + "/umpire.glb", export_format="GLB", use_selection=True, export_yup=True, export_apply=False, export_animations=True,
    export_animation_mode="NLA_TRACKS", export_force_sampling=False, export_optimize_animation_size=True, export_anim_slide_to_zero=True, export_skins=True, export_def_bones=False, export_influence_nb=4,
    export_image_format="WEBP", export_image_quality=90, export_tangents=False, export_attributes=False, export_extras=False, export_cameras=False, export_lights=False, export_morph=False)
json.dump(json.load(open(WORK + "/meta.json")), open(REPO + "/client/src/game/umpire/umpireMotion.json", "w"), separators=(",", ":")) if os.path.isdir(REPO + "/client/src/game/umpire") else None
print("GLB bytes", os.path.getsize(out + "/umpire.glb"))
