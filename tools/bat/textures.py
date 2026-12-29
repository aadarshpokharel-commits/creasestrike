"""Paints the bat's textures (needs numpy and Pillow): python tools/bat/textures.py <work folder>"""
import os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
sys.path.insert(0, os.path.dirname(__file__))
from shape import *
OUT = sys.argv[1]; W, H = 1536, 2048
rng = np.random.default_rng(3)
FONT = "C:/Windows/Fonts/bahnschrift.ttf"

def font(size, var="Bold Condensed"):
    f = ImageFont.truetype(FONT, size); f.set_variation_by_name(var); return f

def vnoise(w, h, cx, cy, seed=0):
    """Smooth noise with cx by cy cells."""
    r = np.random.default_rng(seed).random((cy + 3, cx + 3)).astype(np.float32)
    im = Image.fromarray(r).resize((int(w * (cx + 3) / cx) + 1, int(h * (cy + 3) / cy) + 1), Image.BICUBIC); return np.asarray(im)[:h, :w]

U, V = np.meshgrid((np.arange(W) + .5) / W, (np.arange(H) + .5) / H); Z = NECK + (TOE - NECK) * V      # row 0 is the neck
X, Y = section(U, Z); face = (U >= .5) & (U < .92); back = U < .42; edge = ~face & ~back

# willow: straight grains down the length, slightly wavy, with fibre streaks between them
wob = (vnoise(W, H, 3, 4, 1) - .5) * .004 + (vnoise(W, H, 8, 14, 2) - .5) * .0009
flat = np.where(back, 1 - 2 * U / .42, 2 * (U - .5) / .42 - 1) * HALF_W
g = (np.where(face | back, flat, .056 + Y * .8) + wob) / .0098
line = np.exp(-(np.abs(g - np.round(g)) / .10) ** 1.3) * (.45 + .55 * vnoise(W, H, 12, 9, 3))
fib = vnoise(W, H, 420, 26, 4) - .5; fib2 = vnoise(W, H, 900, 70, 5) - .5; blot = vnoise(W, H, 6, 9, 6) - .5
wood = np.stack([.895 + 0 * X, .775 + 0 * X, .585 + 0 * X], -1).astype(np.float32)
wood *= (1 + .09 * fib + .06 * fib2 + .07 * blot)[..., None]
wood = wood * (1 - line[..., None] * np.array([.17, .24, .33])) 
fleck = (vnoise(W, H, 260, 160, 7) > .93) * (vnoise(W, H, 10, 8, 8) > .5); wood *= (1 - .10 * fleck)[..., None]
# cane splice: a V let into the blade
v = (np.abs(X) < .0172 * np.clip((Z - .235) / .13, 0, 1)) & (face | back); vv = np.asarray(Image.fromarray((v * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))) / 255.
cane = np.array([.80, .60, .36]) * (1 + .22 * (vnoise(W, H, 300, 12, 9) - .5) - .25 * (np.abs(((X / .0055) % 1) - .5) < .05))[..., None]
rim = np.clip(1 - np.abs(vv - .5) * 2.4, 0, 1); wood = wood * (1 - vv[..., None]) + cane * vv[..., None]; wood *= (1 - .45 * rim)[..., None]

# ---- stickers, drawn flat in millimetres then mapped to the surface
K = 6      # sticker pixels per mm
NAVY, CYAN, ORANGE, WHITE = (13, 22, 48, 255), (24, 168, 240, 255), (255, 122, 26, 255), (246, 249, 252, 255)
def panel(wmm, hmm): im = Image.new("RGBA", (int(wmm * K), int(hmm * K)), (0, 0, 0, 0)); return im, ImageDraw.Draw(im)
def vertical(im, text, cx, cy, size, fill, var="Bold Condensed", spacing=0):
    f = font(int(size * K), var); l = [f.getlength(c) + spacing * K for c in text]; w = int(sum(l)) + 40; t = Image.new("RGBA", (w, int(size * K * 1.4)), (0, 0, 0, 0)); d = ImageDraw.Draw(t); x = 20
    for c, a in zip(text, l): d.text((x, t.height / 2), c, font=f, fill=fill, anchor="lm"); x += a
    t = t.rotate(90, expand=True, resample=Image.BICUBIC); im.alpha_composite(t, (int(cx * K - t.width / 2), int(cy * K - t.height / 2)))
def P(d, pts, fill): d.polygon([(x * K, y * K) for x, y in pts], fill=fill)
def crest(im, d, cx, cy, s):
    P(d, [(cx - s, cy - s), (cx + s, cy - s), (cx + s, cy + s * .35), (cx, cy + s * 1.25), (cx - s, cy + s * .35)], WHITE)
    q = s * .84; P(d, [(cx - q, cy - q), (cx + q, cy - q), (cx + q, cy + q * .35), (cx, cy + q * 1.22), (cx - q, cy + q * .35)], NAVY)
    for k in (-1, 0, 1): P(d, [(cx + k * s * .36 - s * .08, cy - s * .5), (cx + k * s * .36 + s * .08, cy - s * .5), (cx + k * s * .36 + s * .08, cy + s * .42), (cx + k * s * .36 - s * .08, cy + s * .42)], WHITE)
    r = s * .26; d.ellipse([(cx + s * .1 - r) * K, (cy - s * .15 - r) * K, (cx + s * .1 + r) * K, (cy - s * .15 + r) * K], fill=ORANGE)

# back: 112 x 360 mm, top at z=.285
B, d = panel(112, 400)
P(d, [(4, 8), (108, 8), (108, 300), (56, 372), (4, 300)], NAVY)
for i, (c, o, w) in enumerate(((CYAN, 0, 26), (ORANGE, 34, 9), (WHITE, 49, 3))): P(d, [(4, 250 + o - 60), (56, 322 + o - 60), (108, 250 + o - 60), (108, 250 + o + w - 60), (56, 322 + o + w - 60), (4, 250 + o + w - 60)], c)
for i in range(9): P(d, [(4, 12 + i * 5), (56, 42 + i * 5), (108, 12 + i * 5), (108, 13.2 + i * 5), (56, 43.2 + i * 5), (4, 13.2 + i * 5)], (24, 168, 240, 150 - i * 15))
vertical(B, "CREASE", 31, 146, 50, WHITE); vertical(B, "STRIKE", 83, 146, 50, CYAN); crest(B, d, 56, 318, 11)
# face: name down the upper blade, crest near the splice, small maker's details
F, d = panel(112, 400)
P(d, [(7, 40), (105, 40), (105, 176), (56, 206), (7, 176)], NAVY); P(d, [(7, 176), (56, 206), (105, 176), (105, 184), (56, 214), (7, 184)], CYAN); P(d, [(7, 187), (56, 217), (105, 187), (105, 190), (56, 220), (7, 190)], ORANGE)
vertical(F, "CREASE", 32, 110, 44, WHITE); vertical(F, "STRIKE", 82, 110, 44, CYAN)
d.text((56 * K, 232 * K), "VOLT 27", font=font(int(11 * K)), fill=NAVY, anchor="mm"); d.text((56 * K, 241 * K), "GRADE 1 WILLOW", font=font(int(4.6 * K), "SemiBold"), fill=(60, 44, 30, 255), anchor="mm")
# edges
E, d = panel(34, 400); P(d, [(0, 40), (34, 40), (34, 300), (0, 316)], NAVY); vertical(E, "CREASESTRIKE", 17, 150, 21, WHITE, spacing=1.5); P(d, [(0, 262), (34, 246), (34, 266), (0, 282)], CYAN); P(d, [(0, 286), (34, 270), (34, 275), (0, 291)], ORANGE)

def sample(im, xm, ym):
    a = np.asarray(im).astype(np.float32) / 255; a = np.dstack([a[..., :3] * a[..., 3:], a[..., 3]]); x = xm * K - .5; y = ym * K - .5; i = np.floor(x).astype(int); j = np.floor(y).astype(int); fx, fy = (x - i)[..., None], (y - j)[..., None]; r = 0
    for q in (0, 1):
        for p in (0, 1):
            ii, jj = i + p, j + q; ok = (ii >= 0) & (ii < a.shape[1]) & (jj >= 0) & (jj < a.shape[0]); r = r + np.where(ok[..., None], a[np.clip(jj, 0, a.shape[0] - 1), np.clip(ii, 0, a.shape[1] - 1)], 0) * (fx if p else 1 - fx) * (fy if q else 1 - fy)
    return r
down = (.300 - Z) * 1000
# seen from behind, +x is on the left... the back is read from -y, where +x is to the right
s_b = sample(B, 56 + X * 1000, down); s_f = sample(F, 56 - X * 1000, down)
t = np.where(U >= .92, (U - .92) / .08, (U - .42) / .08); s_e = sample(E, t * 34, down)
st = np.where(back[..., None], s_b, np.where(face[..., None], s_f, s_e)); a = st[..., 3:]
worn = np.clip((vnoise(W, H, 90, 120, 11) - .80) * 9, 0, 1) * np.clip(vnoise(W, H, 5, 7, 12) * 1.6 - .5, 0, 1) * (face | edge); a = a * (1 - .75 * worn[..., None]); st = st * (1 - .75 * worn[..., None])
col = wood * (1 - a) + st[..., :3]
# marks left by the ball around the middle of the face
marks = Image.new("L", (W, H), 0); md = ImageDraw.Draw(marks)
for _ in range(46):
    x = rng.normal(0, .017); z = rng.normal(-.035, .055); u = .5 + .42 * (x / .056 + 1) / 2; r = rng.uniform(.004, .010); px, py = u * W, (NECK - z) / (NECK - TOE) * H; rx, ry = r / .112 * .42 * W, r / (NECK - TOE) * H
    if .52 < u < .9: md.ellipse([px - rx, py - ry, px + rx, py + ry], outline=int(rng.uniform(40, 130)), width=int(rng.uniform(2, 7)))
m = np.asarray(marks.filter(ImageFilter.GaussianBlur(2.2))) / 255. * (vnoise(W, H, 200, 200, 13)); col = col * (1 - m[..., None] * np.array([.35, .62, .72]))
toe = smooth(TOE + .016, TOE + .003, Z); col = col * (1 - .55 * toe[..., None])
ht = -.00006 * line + .00004 * fib2 + .00012 * a[..., 0] - .00022 * rim * (Z > .2) - .00008 * m
dx = .27 / W; dz = (NECK - TOE) / H; n = np.stack([-(np.roll(ht, -1, 1) - np.roll(ht, 1, 1)) / 2 / dx, (np.roll(ht, -1, 0) - np.roll(ht, 1, 0)) / 2 / dz, 1 + 0 * ht], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
rough = .50 + .10 * fib - .20 * a[..., 0] + .12 * m
save = lambda a, n: Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)).save(f"{OUT}/{n}.png")
save(col, "blade"); save(n * .5 + .5, "blade_n"); save(np.stack([1 + 0 * rough, rough, 0 * rough], -1), "blade_r")

# rubber grip, tiles round the handle and up it; chevrons in the same colours
w, h = 512, 1024; u, v = np.meshgrid((np.arange(w) + .5) / w, (np.arange(h) + .5) / h)
c = v * 30 + np.abs(((u * 4) % 1) - .5) * 1.2; q = np.abs((c % 1) - .5) * 2; ht = np.clip(q * 1.5 - .25, 0, 1); band = np.floor(c).astype(int)
base = np.where((band % 10 == 7)[..., None], [1, .42, .06], np.where((band % 10 == 3)[..., None], [.93, .95, .97], [.05, .42, .78])); g_ = base * (.35 + .65 * ht[..., None]) * (.94 + .12 * vnoise(w, h, 90, 180, 21))[..., None]
sx = -(np.roll(ht, -1, 1) - np.roll(ht, 1, 1)) * 2.2; sy = (np.roll(ht, -1, 0) - np.roll(ht, 1, 0)) * 3.; n = np.stack([sx, sy, 1 + 0 * sx], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True); save(g_, "grip"); save(n * .5 + .5, "grip_n")
# leather and fabric tiles for the gloves and sleeves (multiplied by painted vertex colours)
def tile(n, cells, seed): r = np.random.default_rng(seed).random((cells, cells)).astype(np.float32); r = np.pad(r, 2, mode="wrap"); s = n // cells; return np.asarray(Image.fromarray(r).resize(((cells + 4) * s,) * 2, Image.BICUBIC))[2 * s:2 * s + n, 2 * s:2 * s + n]
n_ = 512; ht = tile(n_, 128, 31) * .5 + tile(n_, 64, 32); u, v = np.meshgrid(np.arange(n_), np.arange(n_)); hole = ((((u % 32) - 16) ** 2 + ((v % 32) - 16) ** 2) < 7)
def nrm(ht, k): n = np.stack([-(np.roll(ht, -1, 1) - np.roll(ht, 1, 1)) * k, (np.roll(ht, -1, 0) - np.roll(ht, 1, 0)) * k, 1 + 0 * ht], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True); return n * .5 + .5
save(np.repeat((.93 + .07 * tile(n_, 64, 33) - .22 * hole)[..., None], 3, -1), "leather"); save(nrm(ht - 1.5 * hole, .55), "leather_n")
weave = np.sin(u * np.pi / 8) * np.sin(v * np.pi / 8); save(np.repeat((.90 + .06 * weave + .04 * tile(n_, 32, 35))[..., None], 3, -1), "cloth"); save(nrm(weave, .35), "cloth_n")
