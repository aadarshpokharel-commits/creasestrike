"""Step 3: author the sixteen fielding clips, bake them, measure them and record where the palms are.

Hands are placed by target, not by joint angle: reach() solves the arm so the palm is at a stated point.
The same points are exported to the match simulation, which tests the ball against them.
"""
import os, sys, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "bowler"))
from common import *
from solver import *
from mathutils import Matrix

FPS = 60
bpy.ops.wm.open_mainfile(filepath=WORK + "/02.blend")
rig = bpy.data.objects["FielderRig"]; order = [b.name for b in rig.data.bones]
bones = {b.name: (b.parent.name if b.parent else None, tuple(b.head_local), tuple(b.tail_local)) for b in rig.data.bones}
S = Solver(bones); LR = {n: np.array(rig.data.bones[n].matrix_local.to_3x3()) for n in order}
PZ = S.H["pelvis"][2]

# ---------------------------------------------------------------- parameter tracks
class Track:
    """Channels of (frame, value) keys. Foot d/x and pelvis pd are world metres along the path."""
    def __init__(self, ch, n): self.k = {c: sorted(v) for c, v in ch.items()}; self.f = {c: pchip(v) for c, v in self.k.items()}; self.n = n
    def __call__(self, t): return lambda c, d: self.f[c](t) if c in self.f else d

def poses(rows, names):
    """rows: (frame, v1, v2, ...) table -> one key list per name; None skips a key."""
    return {n: [(r[0], r[i + 1]) for r in rows if r[i + 1] is not None] for i, n in enumerate(names)}

ARM = ("a", "b", "flex", "tw", "pr", "wr")
def arm(s, rows): return poses(rows, [f"a{s}.{x}" for x in ARM])
def trunk(n, rows): return poses(rows, [f"{n}.{x}" for x in ("yaw", "lean", "side")])
def foot(s, rows): return poses(rows, [f"f{s}.{x}" for x in ("d", "x", "lift", "pit", "yaw")])
def cyc(keys, T, shift=0, drift=0.):
    """Repeat one cycle of keys so the spline is truly periodic; drift is the distance gained per cycle."""
    return sorted((f + shift + k * T, v + (k + shift / T) * drift) for k in range(-3, 6) for f, v in keys)

IDLE_R, IDLE_L = (9, 13, 34, 12, 25, 6), (6, 14, 24, 10, 30, 6)
IDLE = dict(pz=PZ - .014, fx=.115, fyaw=11)

RT, RD = 36, 3.36; v = RD / RT
def run_channels():
    leg = [(0, .42, 0, -8, 4), (3, .42, 0, 0, 4), (7, .42, 0, 14, 4), (11, .42, 0, 50, 4),
           (16, -.40 + 16 * v, .27, 92, 2), (21, -.08 + 21 * v, .42, 88, 0), (27, .36 + 27 * v, .32, 32, 2), (32, .58 + 32 * v, .12, -4, 3)]
    c = {}
    for s, sh, x in (("l", 0, .075), ("r", 18, -.075)):
        c[f"f{s}.d"] = cyc([(r[0], r[1]) for r in leg], RT, sh, RD)
        for i, n in ((2, "lift"), (3, "pit")): c[f"f{s}.{n}"] = cyc([(r[0], r[i]) for r in leg], RT, sh)
        c[f"f{s}.yaw"] = cyc([(r[0], r[4] * (1 if s == "l" else -1)) for r in leg], RT, sh); c[f"f{s}.x"] = [(0, x)]
        a = {"a": [(2, -52), (20, 34)], "b": [(2, 15), (20, 9)], "flex": [(2, 84), (20, 102)], "tw": [(2, 5), (20, 30)]}
        for n, k in a.items(): c[f"a{s}.{n}"] = cyc(k, RT, sh)
        c[f"a{s}.pr"], c[f"a{s}.wr"] = [(0, 20)], [(0, 4)]
    c["pd"] = [(-3 * RT, -3 * RD), (3 * RT, 3 * RD)]
    c["pz"] = cyc([(0, .955), (5, .925), (11, .962), (14.5, .978)], 18)
    c["pel.yaw"] = cyc([(0, -7), (18, 7)], RT); c["ch.yaw"] = cyc([(2, 11), (20, -11)], RT); c["hd.yaw"] = [(0, 0)]
    c["pel.lean"] = cyc([(0, 6), (6, 8), (12, 5)], 18); c["ch.lean"] = cyc([(0, 10), (6, 13), (12, 9)], 18); c["hd.lean"] = [(0, 4)]
    c["pel.side"] = cyc([(5, 3), (23, -3)], RT); c["ch.side"] = cyc([(5, -1.5), (23, 1.5)], RT); c["hd.side"] = [(0, 0)]
    c["px"] = [(0, 0)]; c["gripr"] = [(0, 1)]; c["gripl"] = [(0, .55)]
    return c

def idle_like(extra=None, right_off=0.):
    c = {}
    for s, q in (("r", IDLE_R), ("l", IDLE_L)):
        for n, x in zip(ARM, q): c[f"a{s}.{n}"] = [(0, x)]
        sg = 1 if s == "l" else -1; c[f"f{s}.x"], c[f"f{s}.yaw"], c[f"f{s}.pit"], c[f"f{s}.lift"] = [(0, sg * IDLE["fx"])], [(0, sg * IDLE["fyaw"])], [(0, 0)], [(0, 0)]
    c["fl.d"], c["fr.d"] = [(0, .02)], [(0, -.04)]; c["pz"], c["pd"], c["px"] = [(0, IDLE["pz"])], [(0, 0)], [(0, 0)]
    for n in ("pel", "ch", "hd"): c[n + ".yaw"], c[n + ".side"] = [(0, 0)], [(0, 0)]
    c["pel.lean"], c["ch.lean"], c["hd.lean"] = [(0, 0)], [(0, 1)], [(0, 2)]; c["gripl"] = c["gripr"] = [(0, .35)]
    c.update(extra or {}); return c

IT = 240
def idle_channels():
    w = lambda base, amp, ph=0, k=1: [(t, base + amp * math.sin(2 * math.pi * (k * t / IT + ph)) - amp * math.sin(2 * math.pi * ph)) for t in range(-IT, 2 * IT + 1, 10)]
    return idle_like({"ch.lean": w(1, .9, 0, 2), "ar.clav": w(0, 1.6, 0, 2), "al.clav": w(0, 1.6, 0, 2), "px": w(0, .013), "pel.side": w(0, .9), "ch.side": w(0, -.7), "pz": w(IDLE["pz"], .0025, 0, 2),
        "hd.yaw": [(-20, 0), (0, 0), (50, 0), (80, 9), (120, 8), (155, -7), (190, -6), (225, 0), (IT, 0), (IT + 20, 0)], "hd.lean": w(2, 1.2, .1, 1), "ch.yaw": w(0, 1.4, .08), "al.a": w(IDLE_L[0], 1.5, 0, 2), "ar.flex": w(IDLE_R[2], 3, .05), "ar.a": w(IDLE_R[0], 1.5, .05), "gripr": [(0, 1)]})

CN = 156  # the wicket celebration, shared with the bowler
def celebrate_channels():
    c = idle_like()
    c |= arm("r", [(0, *IDLE_R), (8, -10, 14, 60, 10, 25, 0), (15, -46, 16, 92, 10, 25, 0), (22, 40, 18, 118, 10, 30, 0), (28, 140, 18, 62, 0, 40, 0), (34, 172, 14, 14, 0, 40, 0), (41, 168, 15, 26, 0, 40, 0), (52, 118, 24, 96, 0, 40, 4), (62, 48, 30, 108, -8, 45, 8), (70, 84, 26, 72, -6, 45, 4), (78, 40, 30, 108, -8, 45, 8), (92, 36, 28, 104, -4, 45, 8), (118, 24, 18, 66, 12, 30, 6), (140, 11, 13, 38, 12, 25, 6), (CN, *IDLE_R)])
    c |= arm("l", [(0, *IDLE_L), (8, -8, 16, 46, 8, 30, 0), (15, -44, 20, 66, 5, 30, 0), (24, 24, 34, 96, 0, 40, 0), (34, 40, 50, 98, -10, 50, 0), (44, 30, 48, 80, 0, 50, 0), (56, 22, 36, 100, 14, 45, 6), (70, 30, 38, 108, 10, 45, 6), (92, 26, 34, 104, 12, 45, 6), (118, 14, 22, 58, 12, 34, 6), (140, 7, 15, 28, 10, 30, 6), (CN, *IDLE_L)])
    c["pz"] = [(0, IDLE["pz"]), (6, IDLE["pz"]), (15, .845), (22, 1.0), (24, 1.05), (34, 1.205), (44, 1.045), (46, .985), (53, .865), (64, .955), (78, .945), (96, .965), (125, 1.005), (CN, IDLE["pz"])]
    for s, sg, d in (("l", 1, .02), ("r", -1, -.04)):
        x = sg * IDLE["fx"]; x2 = sg * .20; tk = -.14 if s == "l" else -.36
        c |= foot(s, [(0, d, x, 0, 0, sg * 11), (14, d, x, 0, 0, sg * 11), (19, d, x, 0, 22, sg * 11), (24, d, x, 0, 56, sg * 11), (34, d + tk, sg * .14, .22 if s == "l" else .30, 62, sg * 8), (41, d + .04, x2, .07, 24, sg * 13), (45, d + .06, x2, 0, 12, sg * 15), (49, d + .06, x2, 0, 0, sg * 15),
                      (104 if s == "l" else 122, d + .06, x2, 0, 0, sg * 15), (111 if s == "l" else 129, d + .03, (x + x2) / 2, .035, 14, sg * 13), (118 if s == "l" else 137, d, x, 0, 0, sg * 11), (CN, d, x, 0, 0, sg * 11)])
    c |= trunk("pel", [(0, 0, 0, 0), (15, -4, 14, 0), (24, 4, 0, 0), (34, 8, -5, 0), (46, 4, 4, 0), (54, 0, 14, 0), (66, 0, 3, 0), (96, 0, 1, 0), (CN, 0, 0, 0)])
    c |= trunk("ch", [(0, 0, 1, 0), (15, -14, 30, 0), (24, 6, -2, -3), (34, 16, -13, -5), (46, 6, 6, 0), (54, -4, 26, 0), (62, 0, 12, 0), (70, 0, -6, 0), (78, 0, 8, 0), (94, 0, 2, 0), (120, 0, 2, 0), (CN, 0, 1, 0)])
    c |= trunk("hd", [(0, 0, 2, 0), (15, 0, 14, 0), (24, 0, -10, 0), (34, 4, -20, 0), (46, 0, 0, 0), (54, 0, 6, 0), (70, 0, -9, 0), (92, 6, -2, 0), (120, 0, 2, 0), (CN, 0, 2, 0)])
    c["gripr"] = [(0, .35), (12, 1.6), (112, 1.6), (136, .35)]; c["gripl"] = [(0, .35), (12, 1.5), (112, 1.5), (136, .35)]; return c


# ---------------------------------------------------------------- hands placed by target
CUP = {}                                    # centre of a ball lying in each cupped palm, in the hand's rest frame
for s in "lr":
    k = (S.H["index_01_" + s] + S.H["middle_01_" + s] + S.H["ring_01_" + s]) / 3
    CUP[s] = S.H["hand_" + s] + (k - S.H["hand_" + s]) * .95 + S.rest[s]["palm"] * .048
def cup(R, P, s): return P["hand_" + s] + R["hand_" + s] @ (CUP[s] - S.H["hand_" + s])
AP = [("a", 0), ("b", 1), ("flex", 2), ("pr", 3), ("wr", 4)]
def reach(c, s, rows, start=None):
    """rows: (frame, (left, forward, up), palm normal, twist). Writes arm keys that put the palm there."""
    q = np.array(start or (45, 5, 60, 30, 5, 25), float); easy = np.array([0, 12, 0, 0, 0, 30.]); ew = np.array([0, .006, 0, 0, .002, .005]); out = {f"a{s}.{n}": [] for n in ARM}; tr = Track(c, 1)
    lo, hi = np.array([-60, -16, 3, -80, -55, -30]), np.array([200, 80, 145, 170, 55, 100])
    for f, tgt, nrm, tw in rows:
        T = np.array([tgt[0], -tgt[1], tgt[2]]); N = unit(np.array([nrm[0], -nrm[1], nrm[2]])); base = tr(f)
        def err(v):
            m = {f"a{s}.a": v[0], f"a{s}.b": v[1], f"a{s}.flex": v[2], f"a{s}.pr": v[3], f"a{s}.wr": v[4], f"a{s}.tw": v[5] + tw}
            R, P = S.solve(lambda k, d: m[k] if k in m else base(k, d)); n = R["hand_" + s] @ S.rest[s]["palm"]
            return np.concatenate([(cup(R, P, s) - T) * 10, (n - N) * .35, (v - q) * .0010, (v - easy) * ew])
        v = q.copy(); lam = .02
        e = err(v)
        for _ in range(40):
            J = np.stack([(err(v + np.eye(6)[i] * .5) - e) / .5 for i in range(6)], 1)
            step = np.linalg.solve(J.T @ J + lam * np.diag(np.diag(J.T @ J) + 1e-6), -J.T @ e); w = np.clip(v + np.clip(step, -25, 25), lo, hi); e2 = err(w)
            if e2 @ e2 < e @ e:
                done = (e @ e) - (e2 @ e2) < 1e-7; v, e, lam = w, e2, lam * .4
                if done: break
            else: lam *= 4
            if lam > 1e4: break
        miss = np.linalg.norm(e[:3]) / 10
        if miss > .03: print("REACH %s f%d off by %.3f %s" % (s, f, miss, np.round(v)))
        q = v
        for n, x in zip(ARM, (v[0], v[1], v[2], v[5] + tw, v[3], v[4])): out[f"a{s}.{n}"].append((f, float(x)))
    c.update(out)
def both(c, rows, gap=.052, **k):
    """Two hands together: rows (frame, centre, normal, gap or None, twist)."""
    for s, sg in (("l", 1), ("r", -1)):
        reach(c, s, [(f, (p[0] + sg * (g if g is not None else gap), p[1], p[2]), (n[0] - sg * .25, n[1], n[2]), tw) for f, p, n, g, tw in rows], **k)
def feet(rows): 
    """Planted, symmetrical-stance feet: (frame, left (d, x, lift, pit, yaw), right (...))."""
    c = {}
    for i, s in enumerate("lr"): c |= foot(s, [(r[0], *r[1 + i]) for r in rows])
    return c
def mirror(c):
    m = {}
    for k, v in c.items():
        h, _, t = k.partition("."); neg = h == "px" or h == "head" or t in ("yaw", "side", "x", "knee") or h == "rx"
        if h in ("al", "ar", "fl", "fr"): h = h[0] + ("r" if h[1] == "l" else "l")
        elif h in ("gripl", "gripr"): h = "grip" + ("r" if h[4] == "l" else "l")
        m[h + ("." + t if t else "")] = [(f, -x) if neg else (f, x) for f, x in v]
    return m

C = 24                                      # every reaching clip meets the ball on this frame, so they can be blended by height
SL, SR = (.04, .25, 0, 0, 16), (-.04, -.25, 0, 0, -16)
READY = dict(pz=.80, pel=(0, 24, 0), ch=(0, 40, 0), hd=(0, 4, 0), hand=(0, .50, .52), n=(0, .75, .35), gap=.10)
def base(rows):
    """rows: (frame, pz, pd, pel lean, ch lean, hd lean, ch yaw)."""
    c = {"px": [(0, 0)], "head": [(0, 0)]}
    c["pz"] = [(r[0], r[1]) for r in rows]; c["pd"] = [(r[0], r[2]) for r in rows]
    for i, n in ((3, "pel"), (4, "ch"), (5, "hd")): c[n + ".lean"] = [(r[0], r[i]) for r in rows]; c[n + ".side"] = [(0, 0)]; c[n + ".yaw"] = [(0, 0)]
    c["ch.yaw"] = [(r[0], r[6]) for r in rows]; c["pel.yaw"] = [(r[0], r[6] * .4) for r in rows]
    return c
R0 = (0, .80, -.10, 24, 40, 4, 0)
def ready_channels():
    T = 120; w = lambda b, a, k=1, ph=0: [(t, b + a * math.sin(2 * math.pi * (k * t / T + ph))) for t in range(-20, T + 21, 5)]
    c = base([R0]); c["pz"] = w(.80, .012, 2); c["px"] = w(0, .022); c["ch.lean"] = w(40, 1.2, 2, .1)
    c |= feet([(0, SL, SR)]); both(c, [(0, READY["hand"], READY["n"], .10, 0)]); c["gripl"] = c["gripr"] = [(0, .15)]; return c

def catch_channels(kind):
    E = 66
    pre = (0, READY["hand"], READY["n"], .10, 0)
    if kind == "low":
        c = base([R0, (12, .66, -.12, 30, 52, 4, 0), (C, .56, -.14, 34, 60, 16, 0), (34, .54, -.14, 32, 56, 26, 0), (50, .82, -.06, 14, 24, 12, 0), (E, .95, 0, 2, 5, 6, 0)])
        both(c, [pre, (12, (0, .52, .36), (0, .55, .8), .08, 0), (C, (0, .56, .30), (0, .45, .9), .045, 0), (32, (0, .44, .32), (0, .3, .95), .045, 0), (48, (0, .32, .90), (0, .2, .95), .045, 0), (E, (0, .32, 1.12), (0, .1, .95), .045, 0)])
    elif kind == "chest":
        c = base([R0, (12, .90, -.04, 8, 14, 4, 0), (C, .945, 0, 3, 5, 6, 0), (33, .92, -.03, 4, 8, 14, 0), (E, .955, 0, 1, 3, 8, 0)])
        both(c, [pre, (12, (0, .46, 1.02), (0, .85, .5), .08, 0), (C, (0, .48, 1.28), (0, .95, .15), .045, 0), (32, (0, .33, 1.22), (0, .8, .5), .045, 0), (E, (0, .31, 1.14), (0, .3, .95), .045, 0)])
    else:
        c = base([R0, (12, .92, -.03, 4, 6, -14, 0), (C, 1.0, .0, 0, -7, -30, 0), (32, .97, 0, 0, -3, -14, 0), (48, .955, 0, 1, 3, 6, 0), (E, .955, 0, 1, 3, 8, 0)])
        both(c, [pre, (12, (0, .34, 1.45), (0, .85, .5), .08, 0), (C, (0, .20, 2.10), (0, .75, .65), .045, 0), (32, (0, .25, 1.88), (0, .8, .6), .045, 0), (46, (0, .30, 1.32), (0, .5, .85), .045, 0), (E, (0, .31, 1.14), (0, .3, .95), .045, 0)])
    if kind == "high": c |= feet([(0, SL, SR), (14, SL, SR), (C, (.04, .25, 0, 14, 16), (-.04, -.25, 0, 14, -16)), (36, SL, SR), (E, SL, SR)])
    else: c |= feet([(0, SL, SR), (E, SL, SR)])
    c["gripl"] = c["gripr"] = [(0, .15), (C - 2, .02), (C + 4, .85), (E, .9)]; return c, E

# --- gather a ball along the ground, then either stand up with it or throw
GL, GR = [(0, SL), (3, SL), (9, (.16, .20, .06, 0, 12)), (15, (.30, .15, 0, 0, 10))], [(0, SR), (6, (-.04, -.25, 0, 8, -18)), (15, (-.06, -.24, 0, 34, -20)), (C, (-.06, -.22, 0, 52, -20))]
GB = [R0, (10, .66, -.04, 38, 60, 6, 0), (C, .53, .04, 48, 80, 34, -6)]
GH = [(0, READY["hand"], READY["n"], .10, 0), (12, (0, .52, .22), (0, .85, .3), .08, 0), (C, (.03, .55, .060), (0, .90, .42), .045, 0)]
def collect_channels():
    E = 66; c = base(GB + [(32, .54, .03, 44, 72, 30, -4), (48, .82, .06, 16, 28, 12, 0), (E, .95, .08, 2, 5, 5, 0)])
    c |= foot("l", [(f, *v) for f, v in GL] + [(E, .30, .15, 0, 0, 10)]); c |= foot("r", [(f, *v) for f, v in GR] + [(36, -.06, -.22, 0, 52, -20), (45, .02, -.20, .05, 30, -14), (54, .14, -.18, 0, 0, -12), (E, .14, -.18, 0, 0, -12)])
    both(c, GH + [(31, (.02, .48, .16), (0, .6, .8), .045, 0), (48, (0, .40, .74), (0, .3, .95), .045, 0), (E, (0, .33, 1.10), (0, .15, .95), .045, 0)])
    c["gripl"] = c["gripr"] = [(0, .15), (C - 2, .02), (C + 4, .85), (E, .9)]; return c, E

def throw_keys(c, o, x0=0.):
    """Side-on wind-up, stride and overarm throw. Release is at o + 34. Trunk turns with the heading channel, so the arms are in the body's frame."""
    def add(k, rows): c.setdefault(k, []); c[k] = [q for q in c[k] if q[0] < o] + [(o + f, x) for f, x in rows]
    add("head", [(0, c["head"][0][1] if o == 0 else 0), (10, -34), (20, -74), (26, -70), (30, -34), (34, 6), (40, 30), (52, 26), (72, 0)])
    add("pz", [(8, .93), (18, .95), (27, .885), (34, .90), (44, .90), (72, .955)]); add("pd", [(6, x0 + .02), (16, x0 + .12), (27, x0 + .46), (34, x0 + .66), (44, x0 + .80), (72, x0 + .86)]); add("px", [(0, 0), (72, 0)])
    add("pel.yaw", [(10, 0), (22, 4), (29, 14), (36, 0), (72, 0)]); add("pel.lean", [(10, 3), (22, -2), (34, 10), (42, 18), (72, 1)]); add("pel.side", [(12, 0), (24, 3), (30, 2), (38, 0), (72, 0)])
    add("ch.yaw", [(10, -4), (24, -10), (30, -8), (36, 8), (72, 0)]); add("ch.lean", [(10, 3), (24, -3), (30, 0), (34, 16), (44, 42), (54, 30), (72, 4)]); add("ch.side", [(12, 0), (24, 10), (31, 12), (36, 10), (46, 2), (72, 0)])
    add("hd.yaw", [(10, 28), (22, 66), (28, 56), (34, 0), (44, -18), (72, 0)]); add("hd.lean", [(12, 2), (30, 2), (36, 10), (46, 14), (72, 3)]); add("hd.side", [(0, 0), (72, 0)])
    R_ = [(9, 34, 22, 100, 0, 30, 0), (16, 20, 52, 82, 10, 40, 0), (22, 72, 84, 88, 0, 55, -10), (27, 128, 97, 98, 0, 70, -26), (31, 92, 114, 88, 0, 70, -30), (34, 26, 126, 38, 0, 70, 6), (37, 24, 96, 14, 0, 70, 34), (42, 16, 40, 14, 0, 60, 30), (48, 14, -16, 24, 0, 50, 16), (58, 12, 2, 34, 6, 35, 8), (72, 9, 13, 34, 12, 25, 6)]
    L_ = [(9, 42, 14, 90, 0, 40, 0), (16, 66, 46, 58, 0, 50, 0), (23, 88, 82, 16, 0, 60, 0), (28, 84, 78, 14, 0, 60, 0), (32, 46, 48, 70, 0, 50, 0), (37, -6, 30, 104, 0, 40, 0), (46, -26, 32, 76, 0, 30, 0), (60, -4, 18, 40, 6, 30, 4), (72, 6, 14, 24, 10, 30, 6)]
    for s, rows in (("r", R_), ("l", L_)):
        for i, n in enumerate(ARM): add(f"a{s}.{n}", [(r[0], r[i + 1]) for r in rows])
    add("gripr", [(6, .9), (30, .95), (34, .5), (38, .1), (56, .3), (72, .35)]); add("gripl", [(8, .7), (20, .15), (34, .8), (72, .35)])
def stride(c, o): c["rd"] = [(0, 0), (o + 6, 0), (o + 16, .10), (o + 27, .42), (o + 34, .62), (o + 44, .76), (o + 72, .86)]   # ground covered, handed to the game
def throw_channels():
    c = base([(0, .955, 0, 0, 2, 3, 0)]); c |= feet([(0, SL, SR)]); both(c, [(0, (0, .32, 1.12), (0, .15, .95), .045, 0)]); c["gripl"] = c["gripr"] = [(0, .9)]
    throw_keys(c, 0); stride(c, 0)
    c |= foot("r", [(0, *SR), (3, *SR), (9, .10, -.12, .07, 10, -44), (15, .22, -.10, 0, 0, -78), (26, .22, -.10, 0, 6, -78), (33, .22, -.10, 0, 50, -52), (38, .34, -.12, .07, 66, -24), (47, .72, -.16, .10, 20, -8), (54, .92, -.20, 0, 0, -10), (72, .92, -.20, 0, 0, -10)])
    c |= foot("l", [(0, *SL), (12, .04, .25, 0, 18, 10), (18, .36, .17, .12, 30, -30), (25, 1.02, .06, .03, -12, -22), (27, 1.06, .06, 0, -8, -16), (30, 1.06, .06, 0, 0, -10), (58, 1.06, .06, 0, 6, -10), (64, .98, .12, .03, 6, 4), (70, .92, .18, 0, 0, 10), (72, .92, .18, 0, 0, 10)]); return c, 72
O = 34                                       # the throw starts this many frames into pickup_and_throw
def pickup_channels():
    c = base(GB + [(30, .55, .03, 42, 70, 26, -6)]); both(c, GH + [(30, (.0, .46, .24), (0, .6, .8), .045, 0)]); c["gripl"] = c["gripr"] = [(0, .15), (C - 2, .02), (C + 4, .9)]; S_ = {}
    throw_keys(c, O, .16); stride(c, O)
    c["pz"] = [q for q in c["pz"] if q[0] <= 30] + [(O + 6, .80), (O + 16, .94), (O + 27, .885), (O + 34, .90), (O + 44, .90), (O + 72, .955)]
    for k, v in (("ch.lean", [(O + 8, 26), (O + 17, 4)]), ("pel.lean", [(O + 8, 14), (O + 17, 0)]), ("hd.lean", [(O + 6, 10), (O + 16, 2)])): c[k] = sorted([q for q in c[k] if q[0] <= 30 or q[0] > O + 18] + v)
    c |= foot("l", [(f, *v) for f, v in GL] + [(O + 6, .30, .15, 0, 4, 6), (O + 12, .32, .15, 0, 26, -4), (O + 19, .72, .12, .12, 26, -30), (O + 25, 1.24, .05, .03, -12, -22), (O + 27, 1.28, .05, 0, -8, -16), (O + 30, 1.28, .05, 0, 0, -10), (O + 58, 1.28, .05, 0, 6, -10), (O + 64, 1.20, .12, .03, 6, 4), (O + 70, 1.14, .18, 0, 0, 10), (O + 72, 1.14, .18, 0, 0, 10)])
    c |= foot("r", [(f, *v) for f, v in GR] + [(32, -.06, -.22, 0, 54, -24), (O + 5, .16, -.17, .08, 30, -50), (O + 13, .42, -.11, 0, 0, -78), (O + 26, .42, -.11, 0, 6, -78), (O + 33, .42, -.11, 0, 50, -52), (O + 38, .56, -.12, .07, 66, -24), (O + 47, .94, -.16, .10, 20, -8), (O + 54, 1.14, -.20, 0, 0, -10), (O + 72, 1.14, -.20, 0, 0, -10)]); return c, O + 72

# --- full-stretch dive to the left; the right-hand dive is its mirror image
def dive_channels():
    E = 100; X = pchip([(0, 0), (5, .02), (10, .22), (16, .72), (C, 1.42), (32, 1.86), (42, 2.02), (100, 2.05)])
    x = lambda f, dx: X(f) + dx
    c = {"rx": [(f, X(f)) for f in range(0, 101, 2)], "px": [(f, x(f, 0)) for f in range(0, 50, 2)] + [(60, 2.02), (74, 2.05), (E, 2.05)], "pd": [(0, -.10), (12, 0), (C, .05), (60, .05), (E, 0)]}
    c["head"] = [(0, 0), (8, 26), (15, 62), (C, 78), (50, 78), (66, 52), (84, 12), (E, 0)]
    c["pz"] = [(0, .80), (6, .70), (12, .74), (17, .64), (C, .36), (30, .20), (50, .20), (62, .42), (76, .74), (E, .955)]
    c |= trunk("pel", [(0, 0, 24, 0), (7, 0, 36, 0), (13, 0, 58, 0), (18, 0, 78, 0), (C, 0, 88, 0), (50, 0, 88, 0), (62, 0, 42, 0), (76, 0, 24, 0), (E, 0, 0, 0)])
    c |= trunk("ch", [(0, 0, 40, 0), (7, 0, 44, 0), (13, 0, 60, 0), (18, 0, 76, 0), (C, 0, 80, 0), (30, 0, 84, 0), (50, 0, 78, 0), (62, 0, 54, 0), (76, 0, 40, 0), (E, 0, 3, 0)])
    c |= trunk("hd", [(0, 0, 4, 0), (12, 0, 22, 0), (C, 0, 40, 0), (50, 0, 46, 0), (64, 0, 24, 0), (E, 0, 4, 0)])
    c["fl.d"] = [(0, .04), (14, .04), (C, -.02), (54, -.02), (62, .10), (E, .10)]; c["fl.x"] = [(0, .25), (4, .25), (8, .50), (13, .50), (18, x(18, -.72)), (C, x(C, -1.04)), (30, x(30, -1.06)), (40, x(40, -1.06)), (52, 1.00), (62, 2.06), (E, 2.06)]
    c["fl.lift"] = [(0, 0), (4, 0), (6, .05), (8, 0), (13, 0), (18, .22), (C, .30), (30, .03), (52, .02), (57, .10), (62, 0), (E, 0)]; c["fl.pit"] = [(0, 0), (8, 0), (13, 40), (C, 128), (50, 132), (58, 50), (63, 0), (E, 0)]; c["fl.yaw"] = [(0, 16), (8, 60), (C, 82), (54, 82), (64, 66), (80, 50), (E, 16)]; c["fl.knee"] = [(0, 10), (12, 60), (C, 80), (54, 78), (66, 58), (84, 34), (E, 10)]
    c["fr.d"] = [(0, -.04), (10, -.04), (C, .10), (56, .10), (74, -.12), (E, -.06)]; c["fr.x"] = [(0, -.25), (8, -.25), (15, .02), (C, x(C, -.98)), (30, x(30, -1.03)), (40, x(40, -1.03)), (56, 1.02), (68, 1.40), (76, 1.62), (E, 1.62)]
    c["fr.lift"] = [(0, 0), (6, 0), (15, .34), (C, .38), (31, .04), (40, .03), (56, .03), (68, .06), (76, 0), (E, 0)]; c["fr.pit"] = [(0, 0), (6, 30), (15, 90), (C, 134), (56, 130), (68, 40), (76, 0), (E, 0)]; c["fr.yaw"] = [(0, -16), (12, 50), (C, 76), (58, 76), (76, 20), (E, -8)]; c["fr.knee"] = [(0, -10), (12, 50), (C, 78), (58, 76), (76, 30), (E, -8)]
    c["drop"] = [(0, 0)]
    # palms lead: straight out along the dive, scooping under the ball; they turn with the body
    both_dive(c, x); c["gripl"] = c["gripr"] = [(0, .15), (C - 2, .02), (C + 4, .85), (E, .9)]; return c, E
def both_dive(c, x):
    for s, sg in (("l", 1), ("r", -1)):
        g = .05
        reach(c, s, [(0, (sg * .10, .50, .52), (0, .75, .35), 0), (8, (x(8, .30), .42 - sg * .06, .66), (.6, .6, .2), 0), (15, (x(15, .62), .24 - sg * .06, .48), (.8, .3, .2), 0), (C, (x(C, 1.10), .20 - sg * g, .16), (.72, .1, .65), 0),
                     (30, (x(30, 1.04), .20 - sg * g, .10), (.6, .1, .75), 0), (48, (x(48, .86), .18 - sg * g, .10), (.5, .1, .8), 0), (62, (2.50, .24 - sg * g, .40), (.4, .3, .85), 0), (76, (2.26, .34 - sg * g, .74), (.2, .4, .9), 0), (E_, (2.05 + sg * .045, .32, 1.12), (0, .15, .95), 0)])
E_ = 100

# --- moving without turning away from the ball
def back_channels():
    T = 30; sp = .10 / 3 * 1.5; c = {}
    for s, sh, sg in (("l", 0, 1), ("r", 15, -1)):
        leg = [(0, -.36, 0, 34), (4, -.36 + 4 * sp, 0, 6), (8, -.36 + 8 * sp, 0, 0), (13, -.36 + 13 * sp, 0, -6), (18, .24, .12, -4), (24, -.16, .16, 30)]
        for i, n in ((1, "d"), (2, "lift"), (3, "pit")): c[f"f{s}.{n}"] = cyc([(r[0], r[i]) for r in leg], T, sh)
        c[f"f{s}.x"], c[f"f{s}.yaw"] = [(0, sg * .13)], [(0, sg * 8)]
        for n, k in {"a": [(2, 30), (17, -18)], "b": [(2, 18), (17, 24)], "flex": [(2, 88), (17, 74)]}.items(): c[f"a{s}.{n}"] = cyc(k, T, sh)
        c[f"a{s}.tw"], c[f"a{s}.pr"], c[f"a{s}.wr"], c["grip" + s] = [(0, 8)], [(0, 25)], [(0, 4)], [(0, .3)]
    c |= base([(0, .9, 0, 10, 16, 2, 0)]); c["pz"] = cyc([(0, .90), (4, .875), (12, .915)], 15); c["pel.yaw"] = cyc([(0, 6), (15, -6)], T); c["ch.yaw"] = cyc([(0, -6), (15, 6)], T); return c, T
def side_channels():
    T = 22; sp = .0467; c = base([(0, .84, -.02, 14, 24, 3, 0)])
    lead = [(0, .44, 0, 0), (3, .44 - 3 * sp, 0, 0), (9, .44 - 9 * sp, 0, 8), (14, .14, .07, 14), (19, .46, .05, 2)]; trail = [(11, -.12, 0, 4), (14, -.12 - 3 * sp, 0, 0), (20, -.12 - 9 * sp, 0, 22), (25, -.44, .07, 24), (30, -.14, .05, 8)]
    for s, leg, sg in (("l", lead, 1), ("r", trail, -1)):
        for i, n in ((1, "x"), (2, "lift"), (3, "pit")): c[f"f{s}.{n}"] = cyc([(r[0], r[i]) for r in leg], T)
        c[f"f{s}.d"], c[f"f{s}.yaw"] = [(0, 0)], [(0, sg * 12 + 8)]
    c["pz"] = cyc([(0, .85), (4, .825), (10, .865), (15, .84), (20, .875)], T); c["px"] = [(0, 0)]; c["ch.side"] = cyc([(4, 4), (15, 1)], T); c["pel.yaw"] = [(0, 6)]
    both(c, [(0, (0, .46, .80), (0, .85, .3), .19, 0)]); 
    for s in "lr": c[f"a{s}.a"] = cyc([(3, c[f"a{s}.a"][0][1] - 4), (14, c[f"a{s}.a"][0][1] + 4)], T)
    c["gripl"] = c["gripr"] = [(0, .2)]; return c, T
WT, WD = 60, 1.45
def walk_channels():
    vw = WD / WT; c = idle_like(); leg = [(0, .40, 0, -17), (6, .40, 0, 0), (22, .40, 0, 3), (30, .40, 0, 18), (37, .40, 0, 46), (44, -.10 + 44 * vw, .075, 46), (51, .30 + 51 * vw, .05, 2), (56, .45 + 56 * vw, .035, -15)]
    for s, sh, sg in (("l", 0, 1), ("r", 30, -1)):
        c[f"f{s}.d"] = cyc([(r[0], r[1]) for r in leg], WT, sh, WD); c[f"f{s}.x"], c[f"f{s}.yaw"] = [(0, sg * .085)], [(0, sg * 5)]
        for i, n in ((2, "lift"), (3, "pit")): c[f"f{s}.{n}"] = cyc([(r[0], r[i]) for r in leg], WT, sh)
        for n, a, b in (("a", -20, 19), ("flex", 16, 36), ("b", 11, 9)): c[f"a{s}.{n}"] = cyc([(2, a), (32, b)], WT, sh)
    c["pd"] = [(-WT, -WD), (2 * WT, 2 * WD)]; c["pz"] = cyc([(0, .972), (4, .966), (18, 1.004)], 30); c["pel.yaw"] = cyc([(0, -5), (30, 5)], WT); c["ch.yaw"] = cyc([(0, 6), (30, -6)], WT)
    c["ch.lean"], c["pel.lean"], c["hd.lean"] = [(0, 4)], [(0, 2)], [(0, 6)]; c["pel.side"] = cyc([(8, 2.4), (38, -2.4)], WT); c["ch.side"] = cyc([(8, -1), (38, 1)], WT); return c

CLIPS = {}
def clip(name, chan, n, loop=False, step=1, fixed=True, root=None): CLIPS[name] = (chan, n, loop, step, fixed, root)
def make(fixed, fn): S.fixed_medial = fixed; return fn()
ic = make(False, idle_channels); ic["gripr"] = [(0, .35)]
rc = run_channels(); rc["gripr"] = [(0, .5)]
clip("idle", ic, IT, True, 4, False); clip("ready_position", make(True, ready_channels), 120, True, 4)
clip("run_forward", rc, RT, True, 1, False, "pd"); bc, bn = back_channels(); clip("run_backward", bc, bn, True, 1, False)
sc, sn = make(True, side_channels); clip("run_left", sc, sn, True); clip("run_right", mirror(sc), sn, True)
for n, k in (("collect_ground_ball", collect_channels), ("catch_low", lambda: catch_channels("low")), ("catch_chest", lambda: catch_channels("chest")), ("catch_high", lambda: catch_channels("high"))):
    c, e = make(True, k); clip(n, c, e)
dc, dn = make(True, dive_channels); clip("dive_left", dc, dn, root="rx"); clip("dive_right", mirror(dc), dn, root="rx")
pc, pn = make(True, pickup_channels); clip("pickup_and_throw", pc, pn, root="rd"); tc, tn = make(True, throw_channels); clip("throw_overarm", tc, tn, root="rd")
cc = make(False, celebrate_channels); clip("celebrate", cc, CN, False, 1, False); clip("return_to_position", walk_channels(), WT, True, 2, False, "pd")

rig.animation_data_create(); rig.rotation_mode = "XYZ"
for pb in rig.pose.bones: pb.rotation_mode = "QUATERNION"
bpy.context.scene.render.fps = FPS
conf, hands = {}, {}
FINGER = ("thumb", "index", "middle", "ring", "pinky")
for name, (ch, n, loop, step, fixed, root) in CLIPS.items():
    S.fixed_medial = fixed; tr = Track(ch, n); act = bpy.data.actions.new(name); act.use_fake_user = True; slot = act.slots.new("OBJECT", rig.name)
    dive = name.startswith("dive")
    if not dive:                                                      # let the hips sink smoothly wherever a planted foot would be out of reach
        def need(t):
            d = 0.
            while S.reach(tr(t), d) > 0 and d < .16: d += .004
            return d
        raw = [need(t) for t in range(0, n + 1)]; get = (lambda i: raw[i % n]) if loop else (lambda i: raw[min(max(i, 0), n)]); w = np.exp(-.5 * (np.arange(-4, 5) / 2.) ** 2); w /= w.sum()
        tr.f["drop"] = pchip([(i, float(sum(w[j + 4] * max(get(i + j + q) for q in range(-3, 4)) for j in range(-4, 5)))) for i in range(-2, n + 3)])
    data = {b: [] for b in order}; loc, trav, L, Rr = [], [], [], []; frames = sorted(set(range(0, n + 1, step)) | {n}); prevQ, prevR, prevB = {}, None, {}
    m = dict(slip=0., jump=0., jumpAt="", pen=9., drop=max(tr.f["drop"](t) for t in range(n + 1)))
    lin = (lambda t: 0.) if root is None else tr.f[root] if not loop else (lambda t: tr.f[root](0) + (tr.f[root](n) - tr.f[root](0)) * t / n)
    for t in range(n + 1):
        p = tr(t); R, P = S.solve(p); g = lin(t); shift = np.array([g, 0, 0]) if root == "rx" else np.array([0, -g, 0]); trav.append(g)
        for s, o in (("l", L), ("r", Rr)): h = cup(R, P, s) - shift; o.append([round(float(h[0]), 3), round(float(h[2]), 3), round(float(-h[1]), 3)])
        for s in "lr":
            low = min(P[b][2] for b in ("calf_" + s, "foot_" + s, "hand_" + s, "lowerarm_" + s, "ball_" + s)); m["pen"] = min(m["pen"], low)
            on = p(f"f{s}.lift", 0) < 1e-4; b_ = P["ball_" + s]
            if name in ("run_left", "run_right", "run_backward"): b_ = b_ + (np.array([t * .0467 * (1 if name == "run_left" else -1), 0, 0]) if name != "run_backward" else np.array([0, t * .05, 0]))
            if on and s in prevB and p(f"f{s}.pit", 0) >= 0: 
                q = np.linalg.norm((b_ - prevB[s])[:2])
                if q > m["slip"]: m["slip"], m["slipAt"] = q, f"{s}@{t}"
            prevB.pop(s, None)
            if on and p(f"f{s}.pit", 0) >= 0: prevB[s] = b_
        if prevR:
            for b in order:
                q = bones[b][0]
                if not q or b.startswith(FINGER): continue
                j = np.linalg.norm(rotvec((R[q].T @ R[b]) @ (prevR[q].T @ prevR[b]).T))
                if j > m["jump"]: m["jump"], m["jumpAt"] = j, f"{b}@{t}"
        prevR = {b: R[b].copy() for b in order}
        if t in frames:
            for b in order:
                q = bones[b][0]; B = LR[b].T @ (R[q] if q else np.eye(3)).T @ (R[b] if b != "Root" else np.eye(3)) @ LR[b]; qt = Matrix(B.tolist()).to_quaternion()
                if b in prevQ and prevQ[b].dot(qt) < 0: qt = -qt
                prevQ[b] = qt; data[b].append(tuple(qt))
            loc.append(LR["pelvis"].T @ (P["pelvis"] - shift - S.H["pelvis"]))
    def curve(path, i, vals, grp):
        fc = act.fcurves.new(path, index=i, action_group=grp); fc.keyframe_points.add(len(frames)); fc.keyframe_points.foreach_set("co", np.array([frames, vals]).T.ravel().astype(np.float32))
        for k in fc.keyframe_points: k.interpolation = "LINEAR"
        fc.update()
    for b in order:
        if b == "Root": continue
        for i in range(4): curve(f'pose.bones["{b}"].rotation_quaternion', i, np.array(data[b])[:, i], b)
    for i in range(3): curve('pose.bones["pelvis"].location', i, np.array(loc)[:, i], "pelvis")
    tk = rig.animation_data.nla_tracks.new(); tk.name = name; st = tk.strips.new(name, 0, act); st.name = name; st.action_slot = slot; tk.mute = True
    if loop: m["loopGap"] = max(2 * math.degrees(math.acos(min(1, abs(np.array(data[b][0]) @ np.array(data[b][-1]))))) for b in order)
    conf[name] = dict(duration=round(n / FPS, 5), loop=loop)
    if loop and root: conf[name]["speed"] = round((tr.f[root](n) - tr.f[root](0)) / n * FPS, 3)
    if name in ("run_left", "run_right"): conf[name]["speed"] = round(.0467 * FPS, 3)
    if name == "run_backward": conf[name]["speed"] = 3.
    if name.startswith(("catch", "collect", "dive", "pickup", "throw")):
        hands[name] = dict(l=L, r=Rr, contact=C / FPS if not name.startswith("throw") else None, release=(O + 34) / FPS if name.startswith("pickup") else 34 / FPS if name.startswith("throw") else None)
        if root: hands[name]["travel"] = [round(float(x), 3) for x in trav]
    print("QC", name, n, {k: (round(float(x), 4) if not isinstance(x, str) else x) for k, x in m.items()}, "contact", (L[C], Rr[C]) if name in hands and hands[name]["contact"] else "", "release", (Rr[O + 34] if name.startswith("pickup") else Rr[34] if name.startswith("throw") else ""))
json.dump(dict(fps=FPS, clips=conf), open(WORK + "/meta.json", "w")); json.dump(dict(fps=FPS, clips=hands), open(WORK + "/hands.json", "w"))
# where the simulation says the palms are, as bones the game can read back and check
for pb in rig.pose.bones: pb.matrix_basis.identity()
bpy.context.view_layer.update()
for s, nm in (("l", "PalmLeft"), ("r", "PalmRight")):
    e = bpy.data.objects.new(nm, None); bpy.context.scene.collection.objects.link(e); e.empty_display_size = .03; e.parent = rig; e.parent_type = "BONE"; e.parent_bone = "hand_" + s; e.matrix_world = Matrix.Translation(Vector(CUP[s]))
bpy.ops.wm.save_as_mainfile(filepath=WORK + "/03.blend")
