"""Packs the rendered spectators into one sheet: python tools/stadium/crowd_atlas.py <work folder> <output folder>

16 by 12 cells of 128 by 170 pixels: two people to a row, eight poses each. Shirts are stored as grey so the game can tint them.
"""
import sys
import numpy as np
from PIL import Image, ImageFilter
W, OUT = sys.argv[1:3]; CW, CH = 128, 170; sheet = np.zeros((CH * 12, CW * 16, 4), np.float32); mask = np.zeros((CH * 12, CW * 16), np.float32)
for p in range(24):
    a = [np.asarray(Image.open(f"{W}/crowd/{p:02d}_{f}.png").convert("RGBA")).astype(np.float32) / 255 for f in range(8)]; m = [np.asarray(Image.open(f"{W}/crowd/{p:02d}_{f}m.png").convert("RGBA")).astype(np.float32)[..., 0] / 255 * (a[f][..., 3] > .5) for f in range(8)]
    lum = [x[..., :3] @ np.array([.3, .59, .11]) for x in a]; mean = np.mean(np.concatenate([l[k > .9] for l, k in zip(lum, m)]))
    for f in range(8):
        g = np.clip(.5 + (lum[f] - mean) * min(1.6, .5 / mean) * .8, .12, .95)[..., None]; rgb = a[f][..., :3] * (1 - m[f][..., None]) + g * m[f][..., None]; al = a[f][..., 3:]
        im = np.dstack([rgb * al, al]); q = np.stack([np.asarray(Image.fromarray(im[..., c]).resize((CW, CH), Image.LANCZOS)) for c in range(4)], -1); k = np.asarray(Image.fromarray(m[f]).resize((CW, CH), Image.BOX))
        # carry the colours outwards so smaller mip levels have no dark outline
        acc = q.copy()
        for r in (1, 2, 4, 8): b = np.stack([np.asarray(Image.fromarray(q[..., c]).resize((CW // r, CH // r), Image.BOX).resize((CW, CH), Image.BILINEAR)) for c in range(4)], -1); acc = acc + b * np.clip(1 - acc[..., 3:], 0, 1) * (acc[..., 3:] < .99)
        y, x = (p // 2) * CH, ((p % 2) * 8 + f) * CW; sheet[y:y + CH, x:x + CW, :3] = acc[..., :3] / np.maximum(acc[..., 3:], 1e-3); sheet[y:y + CH, x:x + CW, 3] = q[..., 3]; mask[y:y + CH, x:x + CW] = k
Image.fromarray((np.clip(sheet, 0, 1) * 255).astype(np.uint8), "RGBA").save(f"{OUT}/crowd.webp", quality=84, method=5, exact=True)
Image.fromarray((np.clip(mask, 0, 1) * 255).astype(np.uint8)).save(f"{OUT}/crowd_shirt.webp", quality=70, method=5)
o = Image.new("RGB", (2048, 2040), (120, 130, 140)); o.paste(Image.open(f"{OUT}/crowd.webp"), (0, 0), Image.open(f"{OUT}/crowd.webp")); o.save(f"{W}/atlas.png")
