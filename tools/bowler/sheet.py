"""Contact sheet of a clip: sheet.py <clip> <out> <view: side|front|back|quarter> <frame,frame,...> [travel 0|1] [size]"""
import os, sys, json
sys.path.insert(0, os.path.dirname(__file__))
from common import *
clip, out, view, fr = args()[:4]; zoom = float(args()[4]) if len(args()) > 4 else 2.25
bpy.ops.wm.open_mainfile(filepath=WORK + "/03.blend"); rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
act = bpy.data.actions[clip]; rig.animation_data.action = act; rig.animation_data.action_slot = act.slots[0]
bpy.context.scene.render.fps = 60
import bmesh
bpy.ops.mesh.primitive_plane_add(size=8); g = bpy.context.object; m = bpy.data.materials.new("g"); m.diffuse_color = (.25, .4, .2, 1); m.use_nodes = True; m.node_tree.nodes["Principled BSDF"].inputs[0].default_value = (.2, .3, .17, 1); g.data.materials.append(m)
cam = studio((440, 440)); V = {"side": (-6, 0, 1.1), "front": (0, -6, 1.1), "back": (0, 6, 1.3), "quarter": (-4, -4.5, 1.6), "left": (6, 0, 1.1), "hand": (-1.2, -1.2, 1.2)}[view]; P = []
for i, f in enumerate(int(x) for x in fr.split(",")):
    bpy.context.scene.frame_set(f); p = f"{WORK}/{out}_{i}.png"; t = (0, 0, 1.08)
    if view == "hand":
        t = tuple(rig.matrix_world @ rig.pose.bones["hand_r"].tail); 
    shot(cam, p, tuple(a + (b if view == "hand" else 0) for a, b in zip(V, t)), t, ortho=zoom); P.append(p)
montage(P, f"{WORK}/{out}.png", min(6, len(P)))
