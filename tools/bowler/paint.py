"""Texture painting helpers: UV rasteriser, noise, text and blur (numpy only)."""
import bpy
import numpy as np


def mesh_arrays(o):
    m = o.data; m.calc_loop_triangles()
    nt = len(m.loop_triangles)
    tv = np.empty(nt * 3, np.int32); m.loop_triangles.foreach_get("vertices", tv)
    tl = np.empty(nt * 3, np.int32); m.loop_triangles.foreach_get("loops", tl)
    co = np.empty(len(m.vertices) * 3); m.vertices.foreach_get("co", co)
    no = np.empty(len(m.vertices) * 3); m.vertices.foreach_get("normal", no)
    uv = np.empty(len(m.loops) * 2); m.uv_layers.active.data.foreach_get("uv", uv)
    return co.reshape(-1, 3), no.reshape(-1, 3), tv.reshape(-1, 3), uv.reshape(-1, 2)[tl.reshape(-1, 3)]


def raster(tri_uv, attrs, w, h=None):
    """Rasterise per-corner attributes (T,3,K) into a (h,w,K) map plus coverage mask."""
    h = h or w
    out = np.zeros((h, w, attrs.shape[2]), np.float32); mask = np.zeros((h, w), bool)
    P = tri_uv * np.array([w, h]) - .5
    for t in range(len(P)):
        a, b, c = P[t]
        x0, x1 = max(0, int(np.floor(min(a[0], b[0], c[0])))), min(w - 1, int(np.ceil(max(a[0], b[0], c[0]))))
        y0, y1 = max(0, int(np.floor(min(a[1], b[1], c[1])))), min(h - 1, int(np.ceil(max(a[1], b[1], c[1]))))
        d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        if x1 < x0 or y1 < y0 or abs(d) < 1e-9: continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        l1 = ((X - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (Y - a[1])) / d
        l2 = ((b[0] - a[0]) * (Y - a[1]) - (X - a[0]) * (b[1] - a[1])) / d
        l0 = 1 - l1 - l2
        s = (l0 >= -.02) & (l1 >= -.02) & (l2 >= -.02)
        if not s.any(): continue
        out[Y[s], X[s]] = l0[s, None] * attrs[t, 0] + l1[s, None] * attrs[t, 1] + l2[s, None] * attrs[t, 2]
        mask[Y[s], X[s]] = True
    return out, mask


def pad(img, mask, n=10):
    """Bleed colours past island borders so mip-maps do not show seams."""
    img = img.copy(); m = mask.copy()
    for _ in range(n):
        acc = np.zeros_like(img); cnt = np.zeros(m.shape, np.float32)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            r = np.roll(m, (dy, dx), (0, 1)); acc += np.roll(img, (dy, dx), (0, 1)) * r[..., None]; cnt += r
        f = (~m) & (cnt > 0); img[f] = acc[f] / cnt[f][:, None]; m |= f
    return img


def edge_dist(mask, n):
    d = np.full(mask.shape, n, np.float32); m = mask.copy(); d[~m] = 0
    for i in range(1, n):
        e = m & np.roll(m, 1, 0) & np.roll(m, -1, 0) & np.roll(m, 1, 1) & np.roll(m, -1, 1)
        d[m & ~e] = i; m = e
    return d


_T = np.random.default_rng(7).random(1 << 16).astype(np.float32)
def noise(p, f=(1, 1, 1), seed=0):
    """Smooth 3D value noise in 0..1."""
    q = p * np.asarray(f, np.float32) + 71.3 + seed * 13.7
    i = np.floor(q).astype(np.int64); u = (q - i).astype(np.float32); u = u * u * (3 - 2 * u)
    r = 0
    for k in range(8):
        o = np.array([k & 1, k >> 1 & 1, k >> 2 & 1]); j = i + o
        v = _T[(j[..., 0] * 73856093 ^ j[..., 1] * 19349663 ^ j[..., 2] * 83492791 ^ seed * 7919) & 65535]
        r = r + v * np.prod(np.where(o, u, 1 - u), -1)
    return r


def fbm(p, f, seed=0, oct=3):
    f = np.asarray(f, np.float32); a = s = 0.
    for k in range(oct):
        a = a + noise(p, f * 2 ** k, seed + k) * .5 ** k; s += .5 ** k
    return a / s


def ridge(n): return 1 - np.abs(n * 2 - 1)
def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def band(x, c, w, s): return 1 - smooth(w, w + s, np.abs(x - c))
def mix(a, b, t): return a + (np.asarray(b, np.float32) - a) * (t[..., None] if np.ndim(t) == 2 else t)


def blur(a, r):
    k = np.exp(-.5 * (np.arange(-2 * r, 2 * r + 1) / r) ** 2); k /= k.sum()
    for ax in (0, 1):
        a = sum(w * np.roll(a, i - 2 * r, ax) for i, w in enumerate(k))
    return a


def normal_map(height, pos, mask):
    """Tangent-space normal map from a height field in metres."""
    def g(a, ax): return (np.roll(a, -1, ax) - np.roll(a, 1, ax)) / 2
    ok = mask.copy()
    for d in (1, -1):
        for ax in (0, 1): ok &= np.roll(mask, d, ax)
    n = np.zeros(height.shape + (3,), np.float32); n[..., 2] = 1
    for i, ax in ((0, 1), (1, 0)):
        l = np.linalg.norm(g(pos, ax), axis=-1)
        l = np.clip(l, 1e-5, 4e-3)
        n[..., i] = np.where(ok, -g(height, ax) / l, 0)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * .5 + .5


def text_mask(s, h=256, bold=.035):
    """Render text to a bitmap through Blender's own font; returns (mask, aspect)."""
    c = bpy.data.curves.new("t", "FONT"); c.body = s; c.offset = bold; c.resolution_u = 6
    o = bpy.data.objects.new("t", c); bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.update()
    m = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); m.calc_loop_triangles()
    co = np.array([v.co[:2] for v in m.vertices]); t = np.array([x.vertices[:] for x in m.loop_triangles])
    lo, hi = co.min(0) - .06, co.max(0) + .06; asp = (hi[0] - lo[0]) / (hi[1] - lo[1])
    w = int(h * asp); uv = ((co - lo) / (hi - lo))[t]
    _, k = raster(uv, np.zeros((len(t), 3, 1)), w, h)
    bpy.data.objects.remove(o)
    return k.astype(np.float32), asp


def stamp(mask, u, v):
    """Sample a bitmap at 0..1 coordinates, zero outside."""
    h, w = mask.shape; x = u * w - .5; y = v * h - .5
    i = np.floor(x).astype(int); j = np.floor(y).astype(int); fx = x - i; fy = y - j; r = 0
    for dj in (0, 1):
        for di in (0, 1):
            a, b = i + di, j + dj; ok = (a >= 0) & (a < w) & (b >= 0) & (b < h)
            r = r + np.where(ok, mask[np.clip(b, 0, h - 1), np.clip(a, 0, w - 1)], 0) * np.where(di, fx, 1 - fx) * np.where(dj, fy, 1 - fy)
    return r
