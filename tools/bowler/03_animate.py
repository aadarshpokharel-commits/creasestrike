"""Step 3: author the eight clips, bake them to actions and measure them."""
import os, sys, json
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from solver import *
from mathutils import Matrix, Quaternion

FPS = 60
bpy.ops.wm.open_mainfile(filepath=WORK + "/02.blend")
rig = bpy.data.objects["BowlerRig"]; order = [b.name for b in rig.data.bones]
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

# --- run-up loop: 36 frames, 3.36 m per cycle (5.6 m/s), left foot lands at 0, right at 18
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

# --- one continuous bowling action, later cut into four clips
BFC, FFC, REL, RELEND, END = 28, 40, 47, 52, 156
def bowl_channels():
    c = {}
    # frame, a (shoulder flexion: 0 down, 90 forward, -90 back, -180 overhead via the back), b abduction, elbow flex, twist, pronation, wrist
    c |= arm("r", [(9, 40, 12, 112, 42, 20, 4), (17, 50, 24, 122, 8, 25, 0), (23, 40, 38, 104, -36, 30, -4), (28, 16, 40, 74, -52, 40, -8), (32, -14, 32, 34, -34, 50, -14), (36, -48, 24, 13, -8, 65, -24),
                   (40, -82, 18, 7, 0, 78, -32), (44, -124, 17, 6, 0, 86, -34), (47, -190, 13, 5, 0, 90, 4), (49, -243, 7, 6, 0, 90, 34), (52, -292, -4, 9, 6, 80, 30),
                   (58, -322, -16, 20, 14, 60, 18), (66, -350, -22, 34, 24, 45, 10), (80, -334, -8, 52, 25, 35, 6), (96, -374, 8, 50, 14, 28, 6), (116, -346, 10, 38, 12, 26, 6), (138, -353, 12, 34, 12, 25, 6), (END, -360 + IDLE_R[0], *IDLE_R[1:])])
    c |= arm("l", [(7, 6, 16, 78, 10, 20, 0), (14, 84, 20, 62, 0, 40, 0), (21, 138, 20, 36, 0, 60, 0), (28, 152, 14, 16, 0, 70, 0), (34, 132, 12, 12, 0, 70, 0), (40, 84, 14, 34, 10, 60, 0), (44, 42, 14, 78, 22, 40, 0),
                   (47, 12, 15, 104, 28, 30, 0), (52, -26, 22, 98, 20, 30, 0), (58, -58, 34, 58, 5, 30, 0), (66, -56, 36, 42, 0, 30, 0), (80, -8, 24, 48, 8, 30, 0), (96, 24, 16, 46, 15, 30, 0), (116, -4, 14, 34, 10, 30, 4), (END, *IDLE_L)])
    c |= trunk("pel", [(9, -14, 4, 2), (18, -48, 0, 0), (28, -66, -4, -3), (34, -62, -5, -3), (40, -42, -1, 2), (44, -16, 6, 6), (47, 6, 11, 9), (52, 22, 17, 9), (58, 30, 22, 6), (68, 20, 20, 1), (87, -5, 11, 0), (110, 4, 5, 0), (134, 0, 2, 0), (END, 0, 0, 0)])
    c |= trunk("ch", [(9, -8, 4, 0), (18, -54, -4, -2), (28, -80, -11, -6), (34, -82, -11, -4), (40, -70, -3, 6), (44, -34, 10, 20), (47, 6, 23, 27), (52, 38, 40, 25), (58, 54, 52, 16), (66, 50, 48, 7), (87, 14, 22, 0), (110, -3, 9, 0), (134, 0, 3, 0), (END, 0, 1, 0)])
    c |= trunk("hd", [(9, 0, 3, 0), (18, -12, 2, 2), (28, -20, 2, 3), (40, -14, 4, 6), (47, 0, 14, 14), (52, 6, 20, 13), (58, 8, 18, 8), (68, 4, 12, 3), (87, 0, 6, 0), (110, 0, 3, 0), (END, 0, 2, 0)])
    c["pd"] = [(10, .92), (28, 2.46), (40, 3.42), (47, 3.80), (52, 3.99), (58, 4.20), (68, 4.55), (87, 5.28), (110, 5.98), (134, 6.38), (END, 6.42)]
    c["px"] = [(11, .0), (28, -.01), (40, .0), (47, .03), (68, .12), (87, .24), (110, .36), (134, .42), (END, .42)]
    c["pz"] = [(5, .925), (11, .975), (19, 1.065), (24, 1.03), (28, .955), (33, .905), (40, .885), (47, .980), (52, 1.0), (58, .950), (68, .89), (75, .885), (87, .925), (98, .935), (110, .965), (134, 1.0), (END, IDLE["pz"])]
    P = pchip([(0, 0)] + c["pd"])
    fx = IDLE["fx"]
    c |= foot("l", [(3, .42, .075, 0, 0, 4), (7, .42, .075, 0, 14, 4), (11, .42, .075, 0, 48, 4), (17, P(17) - .34, .06, .24, 80, -8), (23, P(23) + .10, .05, .40, 48, -12), (29, P(29) + .46, .04, .38, 2, -10), (35, P(35) + .66, .03, .22, -14, -8),
                    (40, 4.13, .02, 0, -16, -8), (43, 4.13, .02, 0, 0, -8), (52, 4.13, .02, 0, 0, -8), (60, 4.13, .02, 0, 16, -8), (68, 4.13, .02, 0, 48, -8), (76, P(76) - .12, .14, .14, 52, 0), (82, P(82) + .30, .24, .10, 4, 5),
                    (87, 5.70, .30, 0, -13, 8), (92, 5.70, .30, 0, 0, 8), (106, 5.70, .30, 0, 6, 8), (117, 5.70, .30, 0, 34, 8), (124, 6.12, .43, .07, 22, 10), (131, 6.44, .42 + fx, 0, -4, IDLE["fyaw"]), (134, 6.44, .42 + fx, 0, 0, IDLE["fyaw"]), (END, 6.44, .42 + fx, 0, 0, IDLE["fyaw"])])
    c |= foot("r", [(6, P(6) + .24, -.075, .38, 48, -8), (12, P(12) + .42, -.07, .42, 20, -25), (20, P(20) + .34, -.06, .36, 6, -52), (25, P(25) + .22, -.055, .13, 10, -66), (28, 2.64, -.05, 0, 10, -70), (31, 2.64, -.05, 0, 0, -70), (34, 2.64, -.05, 0, 12, -70),
                    (39, 2.64, -.05, 0, 48, -62), (43, 2.86, -.07, .035, 66, -46), (47, 3.16, -.10, .10, 80, -28), (53, 3.70, -.14, .26, 84, -8), (61, 4.50, -.08, .28, 44, 2), (66, 4.92, .02, .10, 2, 2), (69, 4.98, .04, 0, -9, 0), (73, 4.98, .04, 0, 0, 0), (84, 4.98, .04, 0, 8, 0), (93, 4.98, .04, 0, 44, 0),
                    (101, P(101) + .02, .12, .10, 38, -4), (106, 6.24, .22, .05, 2, -8), (110, 6.38, .42 - fx, 0, -9, -IDLE["fyaw"]), (114, 6.38, .42 - fx, 0, 0, -IDLE["fyaw"]), (END, 6.38, .42 - fx, 0, 0, -IDLE["fyaw"])])
    c["gripr"] = [(REL - 1, 1), (REL + 2, .1), (60, .25), (END, .35)]; c["gripl"] = [(14, .15), (34, .12), (47, .9), (60, .3), (END, .35)]
    run = run_channels(); r = Track(run, RT)                       # lead in with the run cycle so pose and velocity match
    for n in c:
        c[n] = [(t, r.f[n](t) if n in r.f else 0) for t in range(-6, 1)] + [k for k in c[n] if k[0] > 0]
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

# --- return: turn to the left through 180 degrees, then a loopable walk
TURN, WT, WD = 56, 60, 1.45; RN = TURN + 2 * WT
def return_channels():
    vw = WD / WT; x0, d0 = .10, -.28; run = {}
    leg = [(0, .40, 0, -17), (6, .40, 0, 0), (22, .40, 0, 3), (30, .40, 0, 18), (37, .40, 0, 46), (44, -.10 + 44 * vw, .075, 46), (51, .30 + 51 * vw, .05, 2), (56, .45 + 56 * vw, .035, -15)]
    def lv(s, sh):
        o = {}
        for i, n in ((2, "lift"), (3, "pit")): o[n] = [k for k in cyc([(r[0], r[i]) for r in leg], WT, TURN + sh)]
        o["d"] = [(f, d0 - y) for f, y in cyc([(r[0], r[1]) for r in leg], WT, sh, WD)]; o["d"] = [(f + TURN, y) for f, y in o["d"]]; return o
    L, Rr = lv("l", 0), lv("r", 30 - WT)
    c = idle_like()
    after = lambda k, t: [q for q in k if q[0] >= t]
    c["fl.d"] = [(0, .02), (6, .02), (13, -.04), (20, -.10), (40, -.10), (48, -.38)] + after(L["d"], TURN); c["fl.x"] = [(0, .115), (6, .115), (20, .20), (40, .20), (56, x0 - .085)]
    c["fl.lift"] = [(0, 0), (6, 0), (13, .06), (20, 0), (36, 0), (48, .07)] + after(L["lift"], TURN); c["fl.pit"] = [(0, 0), (6, 6), (13, 12), (20, 0), (30, 0), (39, 32), (47, 26)] + after(L["pit"], TURN); c["fl.yaw"] = [(0, 11), (6, 11), (20, 98), (38, 104), (54, 184)]
    rd = after(Rr["d"], TURN + 3); plant = rd[0][1]
    c["fr.d"] = [(0, -.04), (20, -.04), (28, .06), (37, plant)] + rd; c["fr.x"] = [(0, -.115), (20, -.115), (37, x0 + .085)]
    c["fr.lift"] = [(0, 0), (19, 0), (28, .075), (37, 0), (TURN, 0)] + after(Rr["lift"], TURN + 3); c["fr.pit"] = [(0, 0), (12, 4), (20, 26), (28, 14), (37, 0), (50, 3)] + after(Rr["pit"], TURN); c["fr.yaw"] = [(0, -11), (18, -11), (37, 168), (62, 170), (75, 176)]
    c["head"] = [(0, 0), (4, 0), (20, 62), (36, 138), (52, 180), (RN + 60, 180)]
    c["pd"] = [(0, 0), (6, 0), (20, .01), (38, -.05), *[(TURN + 5 * k, d0 - 5 * k * vw) for k in range(0, 40)]]; c["px"] = [(0, 0), (6, .01), (20, .09), (38, .12), (TURN, x0), (RN + 60, x0)]
    st = lambda k: [q for q in cyc(k, WT, TURN) if q[0] >= TURN - 4]
    c["pz"] = [(0, IDLE["pz"]), (14, IDLE["pz"] - .012), (30, IDLE["pz"] - .014), (44, .99)] + [q for q in cyc([(0, .972), (4, .966), (18, 1.004)], 30, TURN) if q[0] >= TURN]
    c["pel.yaw"] = [(0, 0), (12, 6), (40, 0)] + st([(0, -5), (30, 5)]); c["ch.yaw"] = [(0, 0), (10, 16), (34, 12)] + st([(0, 6), (30, -6)]); c["hd.yaw"] = [(0, 0), (8, 30), (30, 24), (52, 0)]
    c["ch.lean"] = [(0, 1), (30, 4), (TURN, 4)]; c["pel.lean"] = [(0, 0), (TURN, 2)]; c["hd.lean"] = [(0, 2), (30, 8), (TURN, 6)]; c["pel.side"] = [(0, 0), (30, 0)] + st([(8, 2.4), (38, -2.4)]); c["ch.side"] = [(0, 0), (30, 0)] + st([(8, -1), (38, 1)])
    for s, q, sh in (("l", IDLE_L, 0), ("r", IDLE_R, 30)):
        for i, n, a, b in ((0, "a", -20, 19), (2, "flex", 16, 36), (1, "b", 11, 9)): c[f"a{s}.{n}"] = [(0, q[i]), (18, q[i] + (6 if n == "flex" else 0))] + [k for k in cyc([(2, a), (32, b)], WT, TURN + sh) if k[0] >= TURN - 16]
    return c

CN = 156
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

bowl = Track(bowl_channels(), END)
CLIPS = {  # name: (track, first frame, last frame, loop, key step)
    "idle": (Track(idle_channels(), IT), 0, IT, True, 4), "run_up": (Track(run_channels(), RT), 0, RT, True, 1),
    "gather": (bowl, 0, BFC, False, 1), "delivery_stride": (bowl, BFC, FFC, False, 1), "ball_release": (bowl, FFC, RELEND, False, 1), "follow_through": (bowl, RELEND, END, False, 1),
    "return": (Track(return_channels(), RN), 0, RN, True, 2), "celebrate": (Track(celebrate_channels(), CN), 0, CN, False, 1)}

def settle(tr, f0, f1, loop):
    """Pre-compute how far the pelvis must sink to keep planted feet reachable, widened and smoothed over time."""
    def need(t):
        d = 0.
        while S.reach(tr(t), d) > 0 and d < .16: d += .002
        return d
    pre = 0 if loop else 12; n = f1 - f0; raw = np.array([need(f0 + (i % n if loop else i)) for i in range(-pre if not loop else 0, n + 1 + pre if not loop else n)])
    get = (lambda i: raw[i % n]) if loop else (lambda i: raw[min(max(i + pre, 0), len(raw) - 1)])
    wide = lambda i: max(get(i + j) for j in range(-3, 4)); w = np.exp(-.5 * (np.arange(-4, 5) / 2.) ** 2); w /= w.sum()
    ks = [(f0 + i, float(sum(w[j + 4] * wide(i + j) for j in range(-4, 5)))) for i in range(-2, n + 3)]
    tr.f["drop"] = pchip(ks); print("SETTLE max %.3f at %d" % (max(k[1] for k in ks), max(ks, key=lambda k: k[1])[0]))
seen = {}
settle(CLIPS["run_up"][0], 0, RT, True); settle(bowl, 0, END, False)
rd_, bd_ = CLIPS["run_up"][0].f["drop"], bowl.f["drop"]
bowl.f["drop"] = lambda t: rd_(t % RT) + (bd_(t) - rd_(t % RT)) * min(1, max(0, t / 8)) if t < 8 else bd_(t)
for k in ("idle", "return", "celebrate"): settle(CLIPS[k][0], CLIPS[k][1], CLIPS[k][2], CLIPS[k][3] and k == "idle")

# ---------------------------------------------------------------- ball socket: between the thumb and the two seam fingers
for sgn in (0,):
    R, P = S.solve(CLIPS["idle"][0](0)); tip = lambda n: P[n] + R[n] @ (S.T[n] - S.H[n])
    ti, tm, tt = tip("index_03_r"), tip("middle_03_r"), tip("thumb_03_r"); mid = (ti + tm) / 2; hp = P["hand_r"]
    print("GRIP gap thumb-fingers %.3f" % np.linalg.norm(mid - tt))
    # centre: 36 mm + fingertip pad from both contacts, on the side away from the palm crease
    u = unit(tt - mid); h = np.linalg.norm(tt - mid) / 2; rad = .036 + .008; m = (mid + tt) / 2; side = unit((m - hp) - u * ((m - hp) @ u)); ctr = m + side * (-math.sqrt(max(0, rad ** 2 - h ** 2)))
    socket_local = R["hand_r"].T @ (ctr - hp) + S.H["hand_r"]; seam = R["hand_r"].T @ unit(np.cross(unit(mid - ctr), unit(ti - tm)))

# ---------------------------------------------------------------- bake
rig.animation_data_create(); rig.rotation_mode = "XYZ"
for pb in rig.pose.bones: pb.rotation_mode = "QUATERNION"
bpy.context.scene.render.fps = FPS
report, conf = {}, {}
def contact(tr, t): return {s: tr.f[f"f{s}.lift"](t) < 1e-4 for s in "lr"}
for name, (tr, f0, f1, loop, step) in CLIPS.items():
    act = bpy.data.actions.new(name); act.use_fake_user = True; slot = act.slots.new("OBJECT", rig.name)
    frames = list(range(f0, f1 + 1, step)); data = {n: [] for n in order}; loc = []; root = []; base = None
    m = dict(slip=0., over=0., pen=0., jump=0., jumpBone="", minKnee=999., maxKnee=0.); prevR = None; prevB = {}; prevQ = {}
    for t in range(f0, f1 + 1):
        p = tr(t); R, P = S.solve(p); hd = p("head", 0); g = (p("px", 0) if name == "return" else 0., p("pd", 0))
        if base is None: base = (g[0], g[1], hd)
        W = Rz(-hd); shift = np.array([g[0], -g[1], 0])                                       # travel and heading go to the root-motion curve
        for s in "lr":
            m["over"] = max(m["over"], S.info["reach_" + s]); m["minKnee"] = min(m["minKnee"], S.info["knee_" + s]); m["maxKnee"] = max(m["maxKnee"], S.info["knee_" + s])
            on = contact(tr, t)[s]; b = P["ball_" + s]; heel = P["foot_" + s] + R["foot_" + s] @ (np.array([S.H["foot_" + s][0], S.H["foot_" + s][1] + .045, 0]) - S.H["foot_" + s])
            m["pen"] = min(m["pen"], heel[2], b[2] - S.H["ball_" + s][2])
            c_ = b if p(f"f{s}.pit", 0) >= 0 else heel; k = p(f"f{s}.pit", 0) >= 0
            if on and prevB.get(s) and prevB[s][1] == k: m["slip"] = max(m["slip"], np.linalg.norm((c_ - prevB[s][0])[:2]))
            prevB[s] = (c_, k) if on else None
        if prevR:
            for n in order:
                q = self_p = bones[n][0]
                A = (prevR[q].T @ prevR[n]) if q else prevR[n]; B = (R[q].T @ R[n]) if q else R[n]; j = np.linalg.norm(rotvec(B @ A.T))
                if j > m["jump"] and not n.startswith(("thumb", "index", "middle", "ring", "pinky")): m["jump"], m["jumpBone"] = j, f"{n}@{t}"
        prevR = {n: R[n].copy() for n in order}
        if t in frames or t == f1:
            root.append([round(g[0] - base[0], 4), round(g[1] - base[1], 4), round(hd - base[2], 3)])
            for n in order:
                q = bones[n][0]; rn = W @ R[n] if n != "Root" else np.eye(3); rq = (W @ R[q] if q != "Root" else np.eye(3)) if q else np.eye(3)
                B = LR[n].T @ rq.T @ rn @ LR[n]; qt = Matrix(B.tolist()).to_quaternion()
                if n in prevQ and prevQ[n].dot(qt) < 0: qt = -qt
                prevQ[n] = qt; data[n].append(tuple(qt))
            loc.append(LR["pelvis"].T @ (W @ (P["pelvis"] - shift) - S.H["pelvis"]))
    if frames[-1] != f1: frames.append(f1)
    ts = [t - f0 for t in frames]
    def curve(path, i, vals, grp):
        fc = act.fcurves.new(path, index=i, action_group=grp); fc.keyframe_points.add(len(ts)); fc.keyframe_points.foreach_set("co", np.array([ts, vals]).T.ravel().astype(np.float32))
        for k in fc.keyframe_points: k.interpolation = "LINEAR"
        fc.update()
    for n in order:
        if n == "Root": continue
        a = np.array(data[n])
        for i in range(4): curve(f'pose.bones["{n}"].rotation_quaternion', i, a[:, i], n)
    a = np.array(loc)
    for i in range(3): curve('pose.bones["pelvis"].location', i, a[:, i], "pelvis")
    tk = rig.animation_data.nla_tracks.new(); tk.name = name; st = tk.strips.new(name, 0, act); st.name = name; st.action_slot = slot; tk.mute = True
    first = {n: np.array(data[n][0]) for n in order}; last = {n: np.array(data[n][-1]) for n in order}
    if loop: m["loopGap"] = max(2 * math.degrees(math.acos(min(1, abs(first[n] @ last[n])))) for n in order) if name != "return" else None
    report[name] = {k: (round(float(x), 4) if isinstance(x, (float, np.floating)) else x) for k, x in m.items()}
    conf[name] = dict(duration=round((f1 - f0) / FPS, 5), loop=loop, rootMotion=dict(fps=FPS / step, samples=root)); conf[name]["_ends"] = (first, last)
order_ = ["run_up", "gather", "delivery_stride", "ball_release", "follow_through"]
ends = {k: conf[k].pop("_ends") for k in conf}
def gap(a, b): return max(2 * math.degrees(math.acos(min(1, abs(ends[a][1][n] @ ends[b][0][n])))) for n in order)
report["joins"] = {f"{a}>{b}": round(float(gap(a, b)), 3) for a, b in zip(order_, order_[1:])} | {"follow_through>return": round(float(gap("follow_through", "return")), 3), "follow_through>celebrate": round(float(gap("follow_through", "celebrate")), 3)}
# release: exact frame, hand position and speed
def ballpos(t):
    R, P = S.solve(bowl(t)); return P["hand_r"] + R["hand_r"] @ (socket_local - S.H["hand_r"])
b0, bp, bn = ballpos(REL), ballpos(REL - .5), ballpos(REL + .5); vel = (bn - bp) * FPS; dirn = vel / np.linalg.norm(vel)
R, P = S.solve(bowl(REL)); armv = P["hand_r"] - P["upperarm_r"]
report["release"] = dict(frame=REL, clipTime=round((REL - FFC) / FPS, 5), ball=[round(float(x), 3) for x in b0], speedKmh=round(float(np.linalg.norm(vel)) * 3.6, 1), direction=[round(float(x), 3) for x in dirn], armFromVertical=round(math.degrees(math.acos(armv[2] / np.linalg.norm(armv))), 1), elbow=round(float(bowl.f["ar.flex"](REL)), 1), frontKnee=round(S.info["knee_l"], 1))
conf["return"]["loopStart"] = round((TURN + 0) / FPS, 5)
relroot = bowl.f["pd"](REL)
meta = dict(fps=FPS, clips=conf, release=dict(clip="ball_release", time=round((REL - FFC) / FPS, 5), offset=[round(float(b0[0]), 4), round(float(b0[2]), 4), round(float(-b0[1] - relroot), 4)], handSpeedKmh=report["release"]["speedKmh"]),
            events=dict(back_foot_contact=dict(clip="delivery_stride", time=0), front_foot_contact=dict(clip="ball_release", time=0), ball_release=dict(clip="ball_release", time=round((REL - FFC) / FPS, 5))))
json.dump(meta, open(WORK + "/meta.json", "w")); json.dump(report, open(WORK + "/report.json", "w"), indent=1)
for k, x in report.items(): print("QC", k, x)

# ---------------------------------------------------------------- ball follows the hand through a named socket
ball = bpy.data.objects["BowlerBall"]; sock = bpy.data.objects.new("BallSocket", None); bpy.context.scene.collection.objects.link(sock); sock.empty_display_size = .03
sock.parent = rig; sock.parent_type = "BONE"; sock.parent_bone = "hand_r"
for pb in rig.pose.bones: pb.matrix_basis.identity()
bpy.context.view_layer.update()
z = Vector(seam); q = Vector((0, 0, 1)).rotation_difference(z)
sock.matrix_world = Matrix.Translation(Vector(socket_local)) @ q.to_matrix().to_4x4(); ball.parent = sock; ball.matrix_parent_inverse.identity(); ball.location = (0, 0, 0)
bpy.context.scene["travel"] = json.dumps({k: conf[k]["rootMotion"] for k in conf})
bpy.ops.wm.save_as_mainfile(filepath=WORK + "/03.blend")
