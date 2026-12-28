"""Shared helpers for the CreaseStrike bowler pipeline (run inside Blender 4.5)."""
import importlib, math, os, sys
import bpy
import numpy as np
from mathutils import Vector

WORK = os.environ["BOWLER_WORK"]            # scratch folder for .blend / textures / previews
ASSETS = os.environ["BOWLER_ASSETS"]        # extracted makehuman_system_assets_cc0
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
os.makedirs(WORK, exist_ok=True)


def mpfb(module, name):
    return getattr(importlib.import_module("bl_ext.user_default.mpfb.services." + module), name)


def args():
    return sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def load_px(path, size=None):
    im = bpy.data.images.load(path, check_existing=False)
    if size:
        im.scale(size, size)
    w, h = im.size
    a = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(a)
    bpy.data.images.remove(im)
    return a.reshape(h, w, 4)               # row 0 = bottom, sRGB values as stored


def save_px(name, a, path, colorspace="sRGB"):
    h, w = a.shape[:2]
    if a.shape[2] == 3:
        a = np.dstack([a, np.ones((h, w), np.float32)])
    im = bpy.data.images.new(name, w, h, alpha=True)
    im.colorspace_settings.name = colorspace
    im.pixels.foreach_set(np.clip(a, 0, 1).astype(np.float32).ravel())
    im.filepath_raw = path
    im.file_format = "PNG"
    im.save()
    return im


def look(cam, target):
    cam.rotation_euler = (Vector(target) - cam.location).to_track_quat("-Z", "Y").to_euler()


def studio(res=(700, 900)):
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE_NEXT"
    sc.eevee.taa_render_samples = 24
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    sc.view_settings.view_transform = "AgX"
    w = bpy.data.worlds.new("studio"); sc.world = w; w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (.32, .36, .42, 1)
    w.node_tree.nodes["Background"].inputs[1].default_value = .7
    for n, loc, e, s in (("key", (2.5, -4, 3.6), 260, 1.6), ("fill", (-3.5, -3, 2), 90, 3), ("rim", (-1.5, 4, 3.2), 260, 2), ("back", (2.5, 4, 2), 120, 2)):
        l = bpy.data.lights.new(n, "AREA"); l.energy = e; l.size = s
        o = bpy.data.objects.new(n, l); o.location = loc; sc.collection.objects.link(o); look(o, (0, 0, 1))
    cd = bpy.data.cameras.new("cam"); cam = bpy.data.objects.new("cam", cd); sc.collection.objects.link(cam); sc.camera = cam
    return cam


def shot(cam, path, loc, target, lens=50, ortho=None):
    cam.data.type = "ORTHO" if ortho else "PERSP"
    if ortho:
        cam.data.ortho_scale = ortho
    cam.data.lens = lens
    cam.location = loc
    look(cam, target)
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def montage(paths, out, cols):
    ims = [load_px(p) for p in paths]
    h, w = ims[0].shape[:2]
    rows = -(-len(ims) // cols)
    o = np.zeros((rows * h, cols * w, 4), np.float32); o[..., 3] = 1
    for i, a in enumerate(ims):
        r = rows - 1 - i // cols; c = i % cols
        o[r * h:(r + 1) * h, c * w:(c + 1) * w] = a
    save_px("montage", o, out)
