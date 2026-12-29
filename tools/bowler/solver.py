"""Pose solver: turns readable body parameters into bone rotations.

Travel frame: forward = -Y, character's left = +X, up = +Z. Angles in degrees.
Every bone gets an armature-space rotation R (delta from rest); heads follow the hierarchy.
"""
import math
import numpy as np

def Rx(a): c, s = math.cos(math.radians(a)), math.sin(math.radians(a)); return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
def Ry(a): c, s = math.cos(math.radians(a)), math.sin(math.radians(a)); return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
def Rz(a): c, s = math.cos(math.radians(a)), math.sin(math.radians(a)); return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])
def axis(v, a):
    v = v / np.linalg.norm(v); a = math.radians(a); K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + math.sin(a) * K + (1 - math.cos(a)) * K @ K
def unit(v): return v / np.linalg.norm(v)
def frame(d, r):
    d = unit(d); r = unit(r - d * (r @ d)); return np.stack([d, r, np.cross(d, r)], 1)
def aim(d0, r0, d1, r1): return frame(d1, r1) @ frame(d0, r0).T
def rotvec(R):
    a = math.acos(max(-1, min(1, (np.trace(R) - 1) / 2)))
    if a < 1e-7: return np.zeros(3)
    return np.array([R[2, 1] - R[1, 2], R[0, 2] - R[2, 0], R[1, 0] - R[0, 1]]) / (2 * math.sin(a)) * math.degrees(a)
def part(A, B, t):
    """Rotation a fraction t of the way from A to B."""
    v = rotvec(B @ A.T); n = np.linalg.norm(v); return A if n < 1e-6 else axis(v, n * t) @ A


def pchip(keys):
    """Monotone cubic through (frame, value) keys: no overshoot, planted feet stay planted."""
    x = np.array([k[0] for k in keys], float); y = np.array([k[1] for k in keys], float)
    if len(x) == 1: return lambda t: y[0]
    h = np.diff(x); d = np.diff(y) / h; m = np.zeros(len(x)); m[0], m[-1] = d[0], d[-1]
    for i in range(1, len(x) - 1):
        if d[i - 1] * d[i] > 0:
            a, b = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]; m[i] = (a + b) / (a / d[i - 1] + b / d[i])
    def f(t):
        t = min(max(t, x[0]), x[-1]); i = min(np.searchsorted(x, t, "right") - 1, len(h) - 1); s = (t - x[i]) / h[i]
        return (1 + 2 * s) * (1 - s) ** 2 * y[i] + s * (1 - s) ** 2 * h[i] * m[i] + s * s * (3 - 2 * s) * y[i + 1] + s * s * (s - 1) * h[i] * m[i + 1]
    return f


FWD, LEFT, UP = np.array([0, -1., 0]), np.array([1., 0, 0]), np.array([0, 0, 1.])
FINGERS = ("index", "middle", "ring", "pinky")


class Solver:
    def __init__(self, bones):
        """bones: {name: (parent, head, tail)} in armature space, parents first."""
        self.b = bones; self.H = {k: np.array(v[1]) for k, v in bones.items()}; self.T = {k: np.array(v[2]) for k, v in bones.items()}
        self.rest = {}; H = self.H
        for s in "lr":
            out = LEFT if s == "l" else -LEFT
            U, F = unit(H["lowerarm_" + s] - H["upperarm_" + s]), unit(H["hand_" + s] - H["lowerarm_" + s])
            hinge = unit(np.cross(U, F)); K = (H["index_01_" + s] + H["middle_01_" + s] + H["ring_01_" + s]) / 3; hd = unit(K - H["hand_" + s])
            palm = unit(np.cross(H["index_01_" + s] - H["hand_" + s], H["pinky_01_" + s] - H["hand_" + s])); palm = palm if palm[2] < 0 else -palm
            flexdir = np.cross(hinge, F); med = self.medial(F, flexdir, out)
            p = palm - F * (palm @ F); pr0 = math.degrees(math.atan2(-(p @ flexdir), p @ med))
            self.rest[s] = dict(U=U, F=F, hinge=hinge, hd=hd, palm=palm, pr0=pr0)
        self.over = 0.; self.info = {}
        self.fixed_medial = False   # True: upper-arm twist and palm follow the arm's own axes, needed when the arms go out sideways

    @staticmethod
    def medial(F, flexdir, out):
        m = np.cross(F, flexdir); return m if m @ out < 0 else -m

    def reach(self, p, drop):
        """Largest leg over-extension of a planted foot with the pelvis lowered by drop; raises trailing heels first."""
        H = self.H; W = Rz(p("head", 0)); Rp = W @ Ry(p("pel.side", 0)) @ Rx(p("pel.lean", 0)) @ Rz(p("pel.yaw", 0)); worst = -9.; self.heel = {}
        Pp = np.array([p("px", 0), -p("pd", 0), p("pz", H["pelvis"][2]) - drop])
        for s in "lr":
            hip = Pp + Rp @ (H["thigh_" + s] - H["pelvis"]); L = np.linalg.norm(H["calf_" + s] - H["thigh_" + s]) + np.linalg.norm(H["foot_" + s] - H["calf_" + s])
            pit = p(f"f{s}.pit", 0); lift = p(f"f{s}.lift", 0); k = pit
            def ex(q): return np.linalg.norm(self.ankle(p, s, q) - hip) - L * .992
            if pit >= 0:
                while ex(k) > 0 and k < min(72, pit + 34): k += .5
            self.heel[s] = k; worst = max(worst, ex(k) - lift * 6)
        return worst

    def ankle(self, p, s, pit):
        H = self.H; K = "f" + s + "."; b, a = H["ball_" + s], H["foot_" + s]; Y = Rz(p(K + "yaw", 0)); Fr = Y @ Rx(pit); lift = p(K + "lift", 0)
        G = np.array([p(K + "x", b[0]), -p(K + "d", 0), b[2] + lift])
        if pit >= 0: return G + Fr @ (a - b)
        heel = np.array([a[0], a[1] + .045, 0]); return np.array([G[0], G[1], lift]) + Y @ (heel - [b[0], b[1], 0]) + Fr @ (a - heel)

    def solve(self, p):
        """p: parameter lookup p(name, default) -> value for this instant."""
        R, P, H = {}, {}, self.H; drop = p("drop", None)
        if drop is None:
            drop = 0.
            while self.reach(p, drop) > 0 and drop < .14: drop += .002
        else: self.reach(p, drop)
        self.info["drop"] = drop
        def pos(n):
            q = self.b[n][0]; return P[q] + R[q] @ (H[n] - H[q])
        def put(n, r): P[n] = pos(n); R[n] = r
        W = Rz(p("head", 0)); f, l = W @ FWD, W @ LEFT                                     # path heading
        R["Root"] = np.eye(3); P["Root"] = H["Root"].copy()
        def trunk(n): return W @ Ry(p(n + ".side", 0)) @ Rx(p(n + ".lean", 0)) @ Rz(p(n + ".yaw", 0))
        P["pelvis"] = np.array([p("px", 0), -p("pd", 0), p("pz", H["pelvis"][2]) - drop]); R["pelvis"] = trunk("pel")
        C = trunk("ch")
        for i, n in enumerate(("spine_01", "spine_02", "spine_03")): put(n, part(R["pelvis"], C, (i + 1) / 3))
        hd = trunk("hd"); put("neck_01", part(C, hd, .45)); put("head", hd)
        for s in "lr":
            r = self.rest[s]; sg = 1 if s == "l" else -1; out = l * sg; A = "a" + s + "."
            a, be, fl, tw = p(A + "a", 0), p(A + "b", 8), p(A + "flex", 20), p(A + "tw", 0)
            ca, sa, cb, sb = [g(math.radians(q)) for q in (a, be) for g in (math.cos, math.sin)]
            U = cb * (-ca * UP + sa * f) + sb * out; Tn = sa * UP + ca * f
            inn = -(cb * out - sb * (-ca * UP + sa * f)) if self.fixed_medial else -unit(out - U * (out @ U)); Tn = unit(math.cos(math.radians(tw)) * Tn + math.sin(math.radians(tw)) * inn); Tn = unit(Tn - U * (Tn @ U))
            F = math.cos(math.radians(fl)) * U + math.sin(math.radians(fl)) * Tn; hinge = np.cross(U, Tn)
            elev = max(0, U @ (C @ UP)) ; up = 30 * elev + 6 * max(0, U @ (C @ (LEFT * sg))) + p(A + "clav", 0)
            put("clavicle_" + s, axis(C @ FWD, up * (1 if s == "r" else -1)) @ axis(C @ UP, sg * -14 * max(-1, min(1, U @ (C @ FWD)))) @ C)
            put("upperarm_" + s, aim(r["U"], r["hinge"], U, hinge))
            pr = p(A + "pr", 30); flexdir = np.cross(hinge, F); med = hinge * sg if self.fixed_medial else self.medial(F, flexdir, out)
            L = aim(r["F"], r["hinge"], F, hinge); turn = pr - r["pr0"]
            sgn = 1 if np.cross(F, med) @ (-flexdir) > 0 else -1
            put("lowerarm_" + s, axis(F, sgn * turn * .55) @ L)
            palm = math.cos(math.radians(pr)) * med - math.sin(math.radians(pr)) * flexdir
            w = math.radians(p(A + "wr", 5)); hdv = math.cos(w) * F + math.sin(w) * palm; palm2 = math.cos(w) * palm - math.sin(w) * F
            put("hand_" + s, aim(r["hd"], r["palm"], hdv, palm2)); self.fingers(R, P, put, s, p("grip" + s, .3), p("point" + s, 0))
            # leg
            K = "f" + s + "."; yaw, pit, lift = p(K + "yaw", 0), p(K + "pit", 0), p(K + "lift", 0)
            ball0, ank0 = H["ball_" + s], H["foot_" + s]; Y = Rz(yaw); Fr = Y @ Rx(pit)
            pit = self.heel[s]; Fr = Y @ Rx(pit); ank = self.ankle(p, s, pit)
            hip = pos("thigh_" + s); v = ank - hip; D = np.linalg.norm(v); l1 = np.linalg.norm(H["calf_" + s] - H["thigh_" + s]); l2 = np.linalg.norm(ank0 - H["calf_" + s])
            lim = (l1 + l2) * .9985; self.info["reach_" + s] = D - lim; 
            if D > lim: v = v * lim / D; D = lim
            d = v / D; ky = p(K + "knee", None); pf = R["pelvis"] @ FWD; pyaw = math.degrees(math.atan2(pf[0], -pf[1])); dy = (yaw - pyaw + 180) % 360 - 180
            lat = Rz(pyaw + dy * .6 if ky is None else ky) @ LEFT; lat = unit(lat - d * (lat @ d)); b = np.cross(d, lat)
            ca = (l1 * l1 + D * D - l2 * l2) / (2 * l1 * D); th = d * ca + b * math.sqrt(max(0, 1 - ca * ca)); knee = hip + th * l1; sh = unit(hip + v - knee)
            self.info["knee_" + s] = math.degrees(math.acos(max(-1, min(1, th @ sh))))
            put("thigh_" + s, aim(H["calf_" + s] - H["thigh_" + s], LEFT, th, lat)); put("calf_" + s, aim(ank0 - H["calf_" + s], LEFT, sh, lat)); put("foot_" + s, Fr)
            air = min(1, max(0, lift / .08)); bend = min(max(pit, 0), 52) * (1 - .75 * air); put("ball_" + s, Fr @ Rx(-bend)); 
        self.R, self.P = R, P; return R, P

    def fingers(self, R, P, put, s, g, point=0):
        """g: 0 open, .3 relaxed, 1 seam grip on the ball, 1.6 fist. point: straightens the index finger."""
        H = self.H; hr = R["hand_" + s]; palm = self.rest[s]["palm"]; tab = {0: (0, 0, 0), .3: (14, 20, 12), 1: (24, 40, 26), 1.6: (72, 88, 55)}; ks = sorted(tab)
        ang = [np.interp(g, ks, [tab[k][i] for k in ks]) for i in range(3)]; fist = max(0, (g - 1) / .6); gr = max(0, 1 - abs(g - 1) / .6)
        for i, fn in enumerate(FINGERS):
            acc = 0; d0 = unit(H[f"{fn}_02_{s}"] - H[f"{fn}_01_{s}"]); ax = np.cross(d0, palm)
            for j in range(3):
                acc += ang[j] * (1 + (.55 if i >= 2 else 0) * gr) * (1 - point if i == 0 else 1); n = f"{fn}_0{j + 1}_{s}"; put(n, hr @ axis(ax, acc))
        d0 = unit(H["thumb_03_" + s] - H["thumb_01_" + s]); knk = H["middle_01_" + s] - H["thumb_01_" + s]; ax = np.cross(d0, unit(palm * (.9 + .3 * fist) + unit(knk) * (.55 + .5 * fist))); acc = 0
        for j, k in enumerate((16, 14, 16)):
            acc += k * (.4 * min(g / .3, 1) + 1.0 * gr + 2.0 * fist); put(f"thumb_0{j + 1}_{s}", hr @ axis(ax, acc))
