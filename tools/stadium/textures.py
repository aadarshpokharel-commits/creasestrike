"""Paints the ground, sky and stand textures (numpy and Pillow): python tools/stadium/textures.py <what> <work folder> <output folder>"""
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
WHAT, WORK, OUT = sys.argv[1:4]
rng = np.random.default_rng(11)

def tile(n, cells, seed):
    """Smooth noise that repeats at the edges, 0..1."""
    r = np.random.default_rng(seed).random((cells, cells)).astype(np.float32); s = max(1, n // cells); k = 3; r = np.pad(r, k, mode="wrap")
    return np.clip(np.asarray(Image.fromarray(r).resize(((cells + 2 * k) * s,) * 2, Image.BICUBIC))[k * s:k * s + n, k * s:k * s + n], 0, 1)
def fbm(n, cells, seed, octs=5):
    a = 0; w = 0
    for o in range(octs):
        if cells * 2 ** o > n: break
        a = a + tile(n, cells * 2 ** o, seed + o) * .5 ** o; w += .5 ** o
    a = a / w; return (a - a.min()) / (a.max() - a.min())
def noise(w, h, cx, cy, seed):
    r = np.random.default_rng(seed).random((cy + 3, cx + 3)).astype(np.float32); return np.asarray(Image.fromarray(r).resize((int(w * (cx + 3) / cx) + 1, int(h * (cy + 3) / cy) + 1), Image.BICUBIC))[:h, :w]
def sample(t, u, v):
    n = t.shape[0]; x = (u % 1) * n; y = (v % 1) * n; i = np.floor(x).astype(int); j = np.floor(y).astype(int); fx = x - i; fy = y - j; i %= n; j %= n; a = (i + 1) % n; b = (j + 1) % n
    return (t[j, i] * (1 - fx) + t[j, a] * fx) * (1 - fy) + (t[b, i] * (1 - fx) + t[b, a] * fx) * fy
def sm(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def save(a, name, q=88): Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)).save(f"{OUT}/{name}.webp", quality=q, method=5); print(name)
def normal(h, k): n = np.stack([-(np.roll(h, -1, 1) - np.roll(h, 1, 1)) * k, (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * k, 1 + 0 * h], -1); return n / np.linalg.norm(n, axis=-1, keepdims=True) * .5 + .5

if WHAT == "grass":
    n = 1024; m = 1.6                                         # pixels and metres a side
    col = Image.new("RGB", (n, n), (34, 66, 20)); hi = Image.new("L", (n, n), 20); dc, dh = ImageDraw.Draw(col), ImageDraw.Draw(hi)
    N = 70000; hue = fbm(n, 8, 3)
    for i in range(N):
        t = i / N; x, y = rng.random(2) * n; a = rng.normal(0, .9) - np.pi / 2; L = rng.uniform(9, 24); b = .42 + .58 * t; dry = rng.random() < .05 + .09 * hue[int(y), int(x)]
        c = np.array([150, 150, 78] if dry else [84 + rng.normal(0, 12), 134 + rng.normal(0, 14), 44 + rng.normal(0, 8)]) * b; c = tuple(int(np.clip(q, 0, 255)) for q in c); w = 2 if rng.random() < .6 else 1; e = (x + np.cos(a) * L, y + np.sin(a) * L)
        for ox in ((0, -n) if max(x, e[0]) > n - 2 else (0, n) if min(x, e[0]) < 2 else (0,)):
            for oy in ((0, -n) if max(y, e[1]) > n - 2 else (0, n) if min(y, e[1]) < 2 else (0,)):
                p = [(x + ox, y + oy), (e[0] + ox, e[1] + oy)]; dc.line(p, fill=c, width=w); dh.line(p, fill=int(60 + 190 * t), width=w)
    c = np.asarray(col).astype(np.float32) / 255; c = c / c.reshape(-1, 3).mean(0) * .5            # mean 0.5, so the shader can tint it
    save(c, "grass", 84); save(normal(np.asarray(hi).astype(np.float32) / 255, 1.5), "grass_n", 84); f = fbm(512, 4, 40, 6); save(np.stack([f, fbm(512, 8, 60, 5), fbm(512, 2, 80, 7)], -1), "macro", 86)

if WHAT == "pitch":
    # 3.35 m by 23.2 m; row 0 is the bowler's end
    W, H = 1024, 4096; X, Z = np.meshgrid(((np.arange(W) + .5) / W - .5) * 3.35, (np.arange(H) + .5) / H * 23.2 - 11.6)
    cl = noise(W, H, 5, 24, 1); md = noise(W, H, 26, 170, 2); fn = noise(W, H, 170, 900, 3); vf = rng.random((H, W)).astype(np.float32)
    c = np.array([.735, .640, .475], np.float32) * (1 + .13 * (cl - .5) + .13 * (md - .5) + .12 * (fn - .5) + .12 * (vf - .5))[..., None]
    roll = noise(W, H, 60, 5, 4); c *= (1 + .05 * (roll - .5))[..., None]
    h = .35 * md + .25 * fn + .12 * vf
    # clipped straw-coloured and green stubble, heavier away from the middle and in patches
    st = Image.new("L", (W, H), 0); d = ImageDraw.Draw(st); gr = Image.new("L", (W, H), 0); dg = ImageDraw.Draw(gr); keep = noise(W, H, 7, 34, 5)
    for _ in range(90000):
        x, y = rng.random() * W, rng.random() * H; e = abs(x / W - .5) * 2
        if keep[int(y), int(x)] * .75 + e ** 5 * .9 + .12 < rng.random(): continue
        a = rng.normal(np.pi / 2, .8); L = rng.uniform(2, 7); (dg if rng.random() < .33 + .5 * e ** 6 else d).line([(x, y), (x + np.cos(a) * L, y + np.sin(a) * L * .6)], fill=int(rng.uniform(70, 200)), width=1)
    s = np.asarray(st).astype(np.float32)[..., None] / 255; g = np.asarray(gr).astype(np.float32)[..., None] / 255
    c = c * (1 - .55 * s) + np.array([.80, .72, .52]) * .55 * s; c = c * (1 - .6 * g) + np.array([.42, .47, .22]) * .6 * g; h = h + .25 * s[..., 0] + .2 * g[..., 0]
    # dried cracks: edges of irregular cells, only in places
    P = rng.random((1500, 2)) * [3.35, 23.2] - [1.675, 11.6]; P = P[[i for i, p in enumerate(P) if not len(P[:i]) or np.hypot(*(P[:i] - p).T).min() > .11]]; best = np.full((H // 2, W // 2), 9., np.float32); sec = best.copy(); x2, z2 = X[::2, ::2] + .05 * (noise(W // 2, H // 2, 40, 260, 6) - .5), Z[::2, ::2] + .05 * (noise(W // 2, H // 2, 40, 260, 7) - .5)
    for px, pz in P:
        j0, j1 = [int(np.clip((q + 11.6) / 23.2 * H / 2, 0, H / 2)) for q in (pz - .8, pz + .8)]; dd = np.hypot(x2[j0:j1] - px, z2[j0:j1] - pz); b, q = best[j0:j1], sec[j0:j1]; sec[j0:j1] = np.where(dd < b, b, np.minimum(q, dd)); best[j0:j1] = np.minimum(b, dd)
    up = lambda a: np.asarray(Image.fromarray(a.astype(np.float32)).resize((W, H), Image.BICUBIC)); cr = up(1 - sm(.0, .011, sec - best)) * sm(.60, .84, noise(W, H, 5, 20, 8)) * .85 * (np.abs(X) < 1.45)
    c *= (1 - .46 * cr)[..., None]; h = h - 1.1 * cr
    # wear: landing foot marks, the batter's guard, the good-length area
    def wear(x, z, rx, rz, a):
        global c, h
        q = np.exp(-(((X - x) / rx) ** 2 + ((Z - z) / rz) ** 2) ** 1.2) * a * (.55 + .9 * md); q = np.clip(q, 0, 1); c = c * (1 - q[..., None]) + np.array([.52, .40, .265]) * (.86 + .3 * fn + .2 * vf - .25)[..., None] * q[..., None]; h = h + q * (.7 * fn + .9 * md - .8)
    for z, s_ in ((-1, -1), (1, 1)):
        for x, r, k, l, a in ((-.52, .24, 8.55, .42, .80), (.42, .22, 8.6, .36, .55), (-.30, .16, 7.75, .34, .45), (.10, .34, 9.15, .22, .40), (-.75, .15, 9.9, .30, .45)): wear(x * s_, k * z, r, l, a)
    wear(.0, 4.2, .62, 1.7, .16); wear(.0, -4.2, .62, 1.7, .13)
    for _ in range(170):                                       # ball marks
        x, z = rng.normal(0, .30), rng.choice([-1, 1]) * rng.normal(4.3, 1.3); r = rng.uniform(.018, .034); q = np.exp(-(((X[0] - x) / r) ** 2)[None] - ((Z[:, 0] - z) / (r * 1.7))[:, None] ** 2) * .22; c *= (1 - q)[..., None]
    # painted creases
    line = np.zeros((H, W), np.float32); box = lambda x0, x1, z0, z1: np.maximum(line, sm(-.004, .004, np.minimum(np.minimum(X - x0, x1 - X), np.minimum(Z - z0, z1 - Z)) + (fn - .5) * .010))
    for e in (-1, 1):
        zz = lambda a, b: sorted((e * a, e * b))
        line = box(-1.32, 1.32, *zz(10.035, 10.085)); line = box(-1.66, 1.66, *zz(8.80, 8.85))
        for x in (-1.345, 1.345): line = box(x - .025, x + .025, *zz(8.6, 11.45))
        for x in (-.92, .92): line = box(x - .02, x + .02, *zz(8.80, 10.085))
    lw = line * (.80 + .2 * sm(.2, .45, md * .5 + fn * .5)) * (1 - .55 * sm(.35, .75, vf * .2 + fn * .55 + noise(W, H, 30, 200, 9) * .4) * sm(.0, 1., np.exp(-((X / .8) ** 2)))); c = c * (1 - lw[..., None]) + np.array([.95, .95, .93]) * lw[..., None]; h = h + .12 * lw
    # the edge of the strip dissolves into grass: kept as alpha
    a = 1 - sm(1.40, 1.62, np.abs(X) + (md - .5) * .22 + (fn - .5) * .20); a = np.maximum(a * (1 - sm(11.2, 11.6, np.abs(Z) + (md - .5) * .5)), line * (np.abs(X) < 1.66))
    save(np.dstack([c, a]), "pitch", 86); save(normal(h, 1.15), "pitch_n", 82)

if WHAT == "sky":
    W, H = 2048, 640; az, el = np.meshgrid((np.arange(W) + .5) / W * 2 * np.pi, (1 - (np.arange(H) + .5) / H) ** 1.35 * np.pi / 2); D = np.stack([np.sin(az) * np.cos(el), np.sin(el), np.cos(az) * np.cos(el)], -1); base = fbm(1024, 4, 100, 8); wisp = fbm(1024, 4, 200, 7)
    for name, sun, zen, mid, hor, lit, dark, cover in (
        ("day", (40, 75, 27), (.085, .245, .58), (.27, .52, .86), (.72, .84, .94), (.80, .86, .93), (.50, .60, .75), .59),
        ("golden", (52, 40, 30), (.12, .22, .45), (.42, .52, .68), (.98, .76, .50), (1.0, .86, .66), (.55, .47, .50), .55),
        ("night", (40, 60, 27), (.008, .014, .040), (.018, .032, .078), (.075, .095, .16), (.10, .125, .19), (.018, .026, .055), .52)):
        S = np.array(sun) / np.linalg.norm(sun); e = np.sin(el); t = np.clip(e, 0, 1)
        c = np.where((t < .28)[..., None], np.array(hor) + (np.array(mid) - np.array(hor)) * sm(0, .28, t)[..., None], np.array(mid) + (np.array(zen) - np.array(mid)) * sm(.28, 1, t)[..., None])
        g = np.clip(D @ S, 0, 1); c = c + (np.array(lit) - c) * (.55 * g ** 40 + .25 * g ** 6 * (name == "golden"))[..., None]
        if name == "night":
            s = np.zeros((H, W)); k = 1500; s[rng.integers(0, H, k), rng.integers(0, W, k)] = rng.random(k) ** 5; s = np.asarray(Image.fromarray((s * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(.55))) / 255 * 1.6; c = c + (s * sm(.1, .45, t))[..., None]
        else: c = c + np.clip(sm(.99955, .99985, D @ S), 0, 1)[..., None] * 3
        # one layer of cumulus on a flat ceiling, lit from the sun's side
        k = 1 / (D[..., 1] + .085); u, v = D[..., 0] * k * .21 + .13, D[..., 2] * k * .21 + .37; den = lambda du=0, dv=0: sample(base, u + du + .02 * sample(wisp, u * 3, v * 3), v + dv); b = den(); a = sm(cover, cover + .13, b); thick = sm(cover, cover + .32, b)
        shade = sum(sm(cover, cover + .3, den(S[0] * q, S[2] * q)) for q in (.006, .014, .026)) / 3
        cl = np.array(lit) + (np.array(dark) - np.array(lit)) * np.clip(.62 * shade + .38 * thick * (1 - t * .3), 0, 1)[..., None]; far = sm(.0, .16, t); cl = cl * far[..., None] + (np.array(hor) * .55 + cl * .45) * (1 - far)[..., None]
        a = a * sm(.0, .07, t) * (.96 if name != "night" else .75); c = c * (1 - a[..., None]) + cl * a[..., None]; ci = sm(.55, .9, sample(wisp, u * .5, v * 1.6)) * .20 * sm(.05, .3, t) * (name != "night"); c = c * (1 - ci[..., None]) + np.array(lit) * ci[..., None]
        save(c, "sky_" + name, 88)

if WHAT == "stand":
    n = 512; OUT = WORK                                        # these go inside the stadium model
    f = fbm(n, 4, 300, 7); st = tile(n, 64, 320); g = .86 + .16 * (f - .5) + .07 * (st - .5); j = np.zeros((n, n)); j[:3] = j[:, :3] = 1; g = g * (1 - .32 * j); save(np.repeat(g[..., None], 3, -1), "concrete", 85)
    # one seat: back in the top half, pan in the bottom half
    w, h = 128, 256; x, y = np.meshgrid((np.arange(w) + .5) / w * 2 - 1, (np.arange(h) + .5) / h); top = y < .5; q = np.where(top, y * 2, y * 2 - 1); rr = lambda ax, ay, p: 1 - sm(.86, .96, (np.abs(ax) ** p + np.abs(ay) ** p) ** (1 / p))
    m = np.where(top, rr(x / .93, (q - .47) * 2 / .98, 5), rr(x / .93, (q - .45) * 2 / .96, 5)); sh = np.where(top, .74 + .26 * (1 - q) + .10 * x ** 2, .92 - .35 * q - .22 * (1 - x ** 2) * (1 - q)); slot = top * (np.abs(q - .30) < .035) * (np.abs(x) < .38); s = np.where(m > .01, sh * m, 0) * (1 - .8 * slot) + .03
    save(np.repeat(s[..., None], 3, -1), "seat", 90)
    w = 256; x = np.arange(w) / w; rib = np.clip(1 - np.abs(((x * 8) % 1) - .5) * 14, 0, 1); a = np.tile(.88 - .22 * np.roll(rib, 2) + .12 * rib, (w, 1)) * (.94 + .1 * fbm(w, 4, 330, 5)); a[:3] *= .75; save(np.repeat(a[..., None], 3, -1), "roof", 88)
    # hospitality boxes seen through the glass: lit rooms, blinds and people
    W, H = 1024, 256; im = Image.new("RGB", (W, H), (16, 22, 30)); d = ImageDraw.Draw(im)
    for i in range(8):
        x0 = i * 128; l = rng.uniform(.35, 1); d.rectangle([x0 + 5, 8, x0 + 122, 250], fill=tuple(int(v * l) for v in (150, 122, 84))); d.rectangle([x0 + 5, 8, x0 + 122, 60], fill=tuple(int(v * l) for v in (196, 170, 126)))
        for _ in range(3): a = x0 + rng.uniform(15, 105); d.ellipse([a, 30, a + 12, 36], fill=(255, 240, 205))
        for _ in range(rng.integers(2, 6)):
            a, k = x0 + rng.uniform(14, 100), rng.uniform(.85, 1.1); c = tuple(int(v) for v in rng.uniform(25, 120, 3)); d.ellipse([a + 4, 112 / k, a + 16, 132 / k], fill=(92, 64, 48)); d.rounded_rectangle([a, 131 / k, a + 21, 250], 7, fill=c)
        d.rectangle([x0, 0, x0 + 5, H], fill=(196, 202, 208))
    d.rectangle([0, 0, W, 9], fill=(196, 202, 208)); d.rectangle([0, 246, W, H], fill=(196, 202, 208)); im = im.filter(ImageFilter.GaussianBlur(.8)); im.save(f"{WORK}/boxes.png")
