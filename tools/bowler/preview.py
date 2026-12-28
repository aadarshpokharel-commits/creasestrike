"""Render a .blend from the standard inspection angles: preview.py <in> <out> <full|head|detail>"""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
from common import *
src, out, what = args()[:3]
bpy.ops.wm.open_mainfile(filepath=f"{WORK}/{src}.blend")
V = {"full": [((0, -6, 1), (0, 0, .95), 2.0), ((6, 0, 1), (0, 0, .95), 2.0), ((0, 6, 1), (0, 0, .95), 2.0), ((-6, 0, 1), (0, 0, .95), 2.0)],
     "head": [((0, -2, 1.71), (0, -.05, 1.70), .36), ((1.4, -1.5, 1.72), (0, -.05, 1.70), .36), ((2, -.05, 1.71), (0, -.05, 1.70), .36), ((.4, 2, 1.8), (0, -.03, 1.68), .40)],
     "detail": [((.3, -3, 1.4), (0, 0, 1.34), .62), ((-.4, 3, 1.4), (0, 0, 1.30), .62), ((3, -1.2, .7), (.15, 0, .55), 1.2), ((1.6, -1.4, .35), (.2, -.08, .07), .36)]}[what]
cam = studio((620, 860) if what == "full" else (700, 760)); P = []
for i, (l, t, o) in enumerate(V):
    p = f"{WORK}/{out}_{i}.png"; shot(cam, p, l, t, ortho=o); P.append(p)
montage(P, f"{WORK}/{out}.png", 4)
