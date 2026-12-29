"""Step 3: author the ten umpire clips, bake them to actions and measure them."""
import os, sys, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "bowler"))
from common import *
from solver import *
from mathutils import Matrix

FPS = 60
bpy.ops.wm.open_mainfile(filepath=WORK + "/02.blend")
rig = bpy.data.objects["UmpireRig"]; order = [b.name for b in rig.data.bones]
bones = {b.name: (b.parent.name if b.parent else None, tuple(b.head_local), tuple(b.tail_local)) for b in rig.data.bones}
S = Solver(bones); S.fixed_medial = True; LR = {n: np.array(rig.data.bones[n].matrix_local.to_3x3()) for n in order}; PZ = S.H["pelvis"][2] - .012

class Track:
    def __init__(self, ch): self.f = {c: pchip(sorted(v)) for c, v in ch.items()}
    def __call__(self, t): return lambda c, d: self.f[c](t) if c in self.f else d
ARM = ("a", "b", "flex", "tw", "pr", "wr")
def arm(s, rows): return {f"a{s}.{n}": [(r[0], r[i + 1]) for r in rows] for i, n in enumerate(ARM)}
def cyc(keys, T, shift=0, drift=0.): return sorted((f + shift + k * T, v + (k + shift / T) * drift) for k in range(-3, 6) for f, v in keys)

# Arm: a = raise forwards, b = raise sideways (90 level, 180 overhead), flex = elbow, tw = 90 folds the forearm inwards,
# pr = palm turn, wr = wrist
R0, L0 = (4, 11, 16, 14, 22, 4), (3, 11, 14, 14, 22, 4)
def stand(extra=None):
    c = arm("r", [(0, *R0)]) | arm("l", [(0, *L0)])
    for s, sg in (("l", 1), ("r", -1)): c |= {f"f{s}.x": [(0, sg * .125)], f"f{s}.yaw": [(0, sg * 12)], f"f{s}.pit": [(0, 0)], f"f{s}.lift": [(0, 0)], f"f{s}.d": [(0, .07)], f"grip{s}": [(0, .3)]}
    c |= {"pz": [(0, PZ)], "pd": [(0, 0)], "px": [(0, 0)], "ch.lean": [(0, 0)], "hd.lean": [(0, 1)]}
    for n in ("pel", "ch", "hd"): c[n + ".yaw"], c[n + ".side"] = [(0, 0)], [(0, 0)]
    c["pel.lean"] = [(0, 0)]; c.update(extra or {}); return c

IT = 300
def idle():
    w = lambda base, amp, ph=0, k=1: [(t, base + amp * (math.sin(2 * math.pi * (k * t / IT + ph)) - math.sin(2 * math.pi * ph))) for t in range(-IT, 2 * IT + 1, 10)]
    return stand({"ch.lean": w(0, .8, 0, 2), "ar.clav": w(0, 1.4, 0, 2), "al.clav": w(0, 1.4, 0, 2), "px": w(0, .012), "pel.side": w(0, .8), "ch.side": w(0, -.6), "pz": w(PZ, .002, 0, 2), "ar.a": w(R0[0], 1.4, .05), "al.a": w(L0[0], 1.4, .1),
                  "hd.yaw": [(-30, 0), (0, 0), (70, 0), (105, 10), (150, 9), (190, -8), (235, -7), (275, 0), (IT, 0), (IT + 30, 0)], "hd.lean": w(1, 1., .1), "gripr": w(.3, .06, 0, 2), "gripl": w(.3, .06, .2, 2)})

def breathe(c, n, amt=1.):
    """Small settling and breathing under a held signal, so it never freezes."""
    c["ch.lean"] = [(0, 0), (12, 1.2 * amt), (30, -1.6 * amt), (60, -.6 * amt), (100, -1.8 * amt), (150, -.8 * amt)]; c["pz"] = [(0, PZ), (12, PZ - .006 * amt), (30, PZ + .001), (150, PZ)]
    return c

def four():        # sweep the right arm to and fro across the chest, finishing across it
    out, inn = (78, 58, 14, 88, 4, 0), (76, -6, 88, 90, 4, 4)
    c = stand(arm("r", [(0, *R0), (8, 12, 18, 24, 40, 14, 2), (26, *out), (30, *out), (48, *inn), (68, *out), (88, *inn), (108, *out), (130, *inn), (150, 75, -7, 90, 90, 4, 4)]))
    c["ch.yaw"] = [(0, 0), (28, -9), (48, 7), (68, -8), (88, 7), (108, -7), (130, 6), (150, 5)]; c["pel.yaw"] = [(0, 0), (28, -3), (48, 2), (68, -3), (88, 2), (108, -2), (130, 2)]
    c["gripr"] = [(0, .3), (22, .06)]; return breathe(c, 150)
def both(up, hold, n, **kw):
    c = stand(arm("r", [(0, *R0), (7, 1, 9, 20, 10, 20, 4), *up("r"), *hold("r")]) | arm("l", [(0, *L0), (8, 1, 9, 18, 10, 20, 4), *up("l"), *hold("l")])); c.update(kw); return breathe(c, n)
def six():         # both arms straight up, index fingers raised
    c = both(lambda s: [(22, -4, 78, 26, 0, -45, 0)], lambda s: [(42, -7, 163, 14, 10, -88, 0), (52, -7, 167, 10, 10, -90, 0), (76, -7, 165, 12, 10, -90, 0), (110, -7, 166, 11, 10, -90, 0)], 110)
    for s in "rl": c["grip" + s] = [(0, .3), (14, .4), (34, 1.55)]; c["point" + s] = [(12, 0), (34, 1)]
    c["hd.lean"] = [(0, 1), (40, -3), (110, -2)]; return c
def out():         # right index finger raised above the head
    c = stand(arm("r", [(0, *R0), (7, -2, 10, 24, 14, 24, 4), (22, -18, 76, 58, 4, -40, 0), (40, -14, 158, 24, 0, -76, 0), (48, -14, 166, 12, 0, -80, 0), (70, -14, 163, 15, 0, -80, 0), (110, -14, 164, 14, 0, -80, 0)]))
    c["gripr"] = [(0, .3), (10, .5), (28, 1.6)]; c["pointr"] = [(10, 0), (28, 1)]; c["ch.side"] = [(0, 0), (44, 2.5), (110, 2)]; c["hd.lean"] = [(0, 1), (12, 5), (40, 0), (110, 1)]; return breathe(c, 110)
def no_ball():     # one arm straight out at shoulder height
    c = stand(arm("r", [(0, *R0), (6, 2, 9, 20, 10, 10, 2), (26, 0, 91, 6, 0, -72, 0), (32, 0, 89, 3, 0, -78, 0), (60, 0, 87, 4, 0, -78, 0), (110, 0, 88, 4, 0, -78, 0)]))
    c["gripr"] = [(0, .3), (24, .02)]; c["ch.side"] = [(0, 0), (28, -1.5), (110, -1)]; c["hd.yaw"] = [(0, 0), (20, 0), (40, 0)]; return breathe(c, 110)
def wide():        # both arms straight out
    c = both(lambda s: [(28, 0, 91, 7, 0, -72, 0)], lambda s: [(35, 0, 88, 3, 0, -78, 0), (62, 0, 86, 5, 0, -78, 0), (110, 0, 87, 4, 0, -78, 0)], 110)
    for s in "rl": c["grip" + s] = [(0, .3), (26, .02)]
    return c
def dead():        # wrists crossed and re-crossed above the head
    fw = {"r": -14, "l": -4}; X = lambda s: (fw[s], 175, 43, -90, -90, 0); O = lambda s: (fw[s], 166, 30, -90, -90, 0)
    c = both(lambda s: [(20, -4, 80, 24, 0, -50, 0), (34, *O(s))], lambda s: [(48, *X(s)), (62, *O(s)), (77, *X(s)), (120, fw[s], 175, 42, -90, -90, 0)], 120)
    for s in "rl": c["grip" + s] = [(0, .3), (30, .04)]; c[f"a{s}.clav"] = [(0, 0), (20, 3), (46, 8), (120, 8)]
    return c
def over():        # hands brought together above the head
    c = both(lambda s: [(22, -6, 80, 24, 0, -30, 0)], lambda s: [(44, -14, 160, 44, -90, -60, 6), (54, -14, 160, 47, -90, -60, 10), (80, -14, 160, 46, -90, -60, 10), (110, -14, 160, 47, -90, -60, 10)], 110)
    for s in "rl": c["grip" + s] = [(0, .3), (30, .12)]
    return c
WT, WD = 64, 1.42
def walk():
    v = WD / WT; T = WT / 60; c = {}
    leg = [(0, .40, 0, -17), (6, .40, 0, 0), (22, .40, 0, 3), (29, .40, 0, 20), (37, .40, 0, 43), (43, -.29 + 43 * T * v, .022, 52), (49, -.03 + 49 * T * v, .045, 36), (54, .20 + 54 * T * v, .040, 8), (59, .38 + 59 * T * v, .018, -13)]
    for s, sg, sh in (("l", 1, 0), ("r", -1, WT / 2)):
        c[f"f{s}.d"] = cyc([(r[0] * T, r[1]) for r in leg], WT, sh, WD); c[f"f{s}.x"], c[f"f{s}.yaw"] = [(0, sg * .085)], [(0, sg * 6)]
        for i, n in ((2, "lift"), (3, "pit")): c[f"f{s}.{n}"] = cyc([(r[0] * T, r[i]) for r in leg], WT, sh)
        q = L0 if s == "l" else R0
        for i, n, a, b in ((0, "a", -19, 19), (1, "b", 10, 9), (2, "flex", 13, 32)): c[f"a{s}.{n}"] = cyc([(2, a), (2 + WT / 2, b)], WT, sh)
        for i, n in ((3, "tw"), (4, "pr"), (5, "wr")): c[f"a{s}.{n}"] = [(0, q[i])]
        c["grip" + s] = [(0, .34)]
    c["pd"] = [(-3 * WT, -3 * WD), (3 * WT, 3 * WD)]; c["px"] = cyc([(12, .012), (12 + WT / 2, -.012)], WT); c["pz"] = cyc([(0, PZ - .026), (4, PZ - .031), (19, PZ + .004)], WT / 2)
    c["pel.yaw"] = cyc([(0, -5), (WT / 2, 5)], WT); c["ch.yaw"] = cyc([(0, 6), (WT / 2, -6)], WT); c["hd.yaw"] = [(0, 0)]; c["pel.side"] = cyc([(9, 2.2), (9 + WT / 2, -2.2)], WT); c["ch.side"] = cyc([(9, -1), (9 + WT / 2, 1)], WT)
    c["pel.lean"], c["ch.lean"], c["hd.lean"] = [(0, 1)], [(0, 3)], [(0, 3)]; return c
def back():        # arms settle to the sides; the player cross-fades into this from any signal
    c = stand(arm("r", [(0, 8, 24, 26, 14, 22, 2), (18, 5, 15, 21, 14, 22, 3), (34, 2, 9, 12, 14, 22, 4), (54, *R0)]) | arm("l", [(0, 6, 22, 24, 14, 22, 2), (20, 4, 14, 19, 14, 22, 3), (36, 2, 9, 11, 14, 22, 4), (54, *L0)]))
    c["ch.lean"] = [(0, -.6), (20, 1.6), (54, 0)]; c["pz"] = [(0, PZ), (20, PZ - .006), (54, PZ)]; return c

CLIPS = {"idle": (idle(), IT, True, 5), "four_signal": (four(), 150, False, 2), "six_signal": (six(), 110, False, 2), "out_signal": (out(), 110, False, 2), "no_ball_signal": (no_ball(), 110, False, 2), "wide_signal": (wide(), 110, False, 2),
         "dead_ball": (dead(), 120, False, 2), "over_signal": (over(), 110, False, 2), "walk": (walk(), WT, True, 1), "return_to_idle": (back(), 54, False, 2)}
HOLD = {"four_signal": 130, "six_signal": 48, "out_signal": 46, "no_ball_signal": 32, "wide_signal": 35, "dead_ball": 77, "over_signal": 50}   # frame at which the gesture reads clearly

rig.animation_data_create(); bpy.context.scene.render.fps = FPS
for pb in rig.pose.bones: pb.rotation_mode = "QUATERNION"
report, conf, ends = {}, {}, {}
for name, (ch, n, loop, step) in CLIPS.items():
    tr = Track(ch); act = bpy.data.actions.new(name); act.use_fake_user = True; slot = act.slots.new("OBJECT", rig.name)
    if name == "walk":                                                              # smooth, loopable settling of the pelvis
        raw = []
        for t in range(n):
            d = 0.
            while S.reach(tr(t), d) > 0 and d < .12: d += .002
            raw.append(d)
        w_ = np.exp(-.5 * (np.arange(-4, 5) / 2.) ** 2); w_ /= w_.sum(); wide_ = [max(raw[(i + j) % n] for j in range(-3, 4)) for i in range(n)]; tr.f["drop"] = pchip([(i, float(sum(w_[j + 4] * wide_[(i + j) % n] for j in range(-4, 5)))) for i in range(-2, n + 3)])
    frames = sorted(set(range(0, n + 1, step)) | {n}); data = {b: [] for b in order}; loc = []; prevR = prevQ = None; prevQ = {}; prevB = {}; m = dict(over=-9., slip=0., pen=0., jump=0., jumpBone="", handGap=9.)
    for t in range(n + 1):
        p = tr(t); R, P = S.solve(p); pd = p("pd", 0)
        for s in "lr":
            m["over"] = max(m["over"], S.info["reach_" + s]); on = p(f"f{s}.lift", 0) < 1e-4; b = P["ball_" + s]; k = p(f"f{s}.pit", 0) >= 0; heel = P["foot_" + s] + R["foot_" + s] @ (np.array([S.H["foot_" + s][0], S.H["foot_" + s][1] + .045, 0]) - S.H["foot_" + s]); q = b if k else heel
            m["pen"] = min(m["pen"], heel[2], b[2] - S.H["ball_" + s][2])
            if on and prevB.get(s) and prevB[s][1] == k: m["slip"] = max(m["slip"], float(np.linalg.norm((q - prevB[s][0])[:2])))
            prevB[s] = (q, k) if on else None
        m["handGap"] = min(m["handGap"], float(np.linalg.norm(P["middle_01_l"] - P["middle_01_r"])))
        for b in order:
            q = bones[b][0]; B = (R[q].T @ R[b]) if q else R[b]
            if prevR:
                j = np.linalg.norm(rotvec(B @ prevR[b].T))
                if j > m["jump"] and not b.startswith(("thumb", "index", "middle", "ring", "pinky")): m["jump"], m["jumpBone"] = float(j), f"{b}@{t}"
        prevR = {b: (R[bones[b][0]].T @ R[b]) if bones[b][0] else R[b] for b in order}
        if t in frames:
            for b in order:
                q = bones[b][0]; B = LR[b].T @ (R[q].T if q else np.eye(3)) @ R[b] @ LR[b]; qt = Matrix(B.tolist()).to_quaternion()
                if b in prevQ and prevQ[b].dot(qt) < 0: qt = -qt
                prevQ[b] = qt; data[b].append(tuple(qt))
            loc.append(LR["pelvis"].T @ (P["pelvis"] - np.array([0, -pd, 0]) - S.H["pelvis"]))
    def curve(path, i, vals, grp):
        fc = act.fcurves.new(path, index=i, action_group=grp); fc.keyframe_points.add(len(frames)); fc.keyframe_points.foreach_set("co", np.array([frames, vals]).T.ravel().astype(np.float32))
        for k in fc.keyframe_points: k.interpolation = "LINEAR"
        fc.update()
    for b in order:
        if b == "Root": continue
        a = np.array(data[b]); assert np.isfinite(a).all(), (name, b)
        for i in range(4): curve(f'pose.bones["{b}"].rotation_quaternion', i, a[:, i], b)
    a = np.array(loc)
    for i in range(3): curve('pose.bones["pelvis"].location', i, a[:, i], "pelvis")
    tk = rig.animation_data.nla_tracks.new(); tk.name = name; st = tk.strips.new(name, 0, act); st.name = name; st.action_slot = slot; tk.mute = True
    ends[name] = ({b: np.array(data[b][0]) for b in order}, {b: np.array(data[b][-1]) for b in order}); gap = lambda x, y: float(max(2 * math.degrees(math.acos(min(1, abs(x[b] @ y[b])))) for b in order))
    if loop: m["loopGap"] = gap(*ends[name])
    else: m["fromIdle"] = gap(ends["idle"][0], ends[name][0])
    if name == "return_to_idle": m["toIdle"] = gap(ends["idle"][0], ends[name][1])
    report[name] = {k: round(v, 4) if isinstance(v, float) else v for k, v in m.items()}
    conf[name] = dict(duration=round(n / FPS, 5), loop=loop) | ({"readableAt": round(HOLD[name] / FPS, 4)} if name in HOLD else {}) | ({"speed": round(WD / WT * FPS, 4)} if name == "walk" else {})
json.dump(dict(clips=conf), open(WORK + "/meta.json", "w"))
for k, x in report.items(): print("QC", k, x)
for pb in rig.pose.bones: pb.matrix_basis.identity()
bpy.ops.wm.save_as_mainfile(filepath=WORK + "/03.blend")
