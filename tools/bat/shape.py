"""The bat's shape, shared by the texture painter and the Blender builder.

Metres, measured from the sweet spot: x across the blade, y towards the bowler (the face), z up the handle.
The outline matches BAT in shared/src/sim/bat.ts, so the blade you see is the blade that hits the ball.
"""
import numpy as np

HALF_W, FACE_Y, TOE, SHOULDER, NECK, TOP = .056, .020, -.22, .34, .392, .655
NU, NV = 96, 150


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def half_width(z):
    toe = np.sqrt(np.clip(1 - np.clip((TOE + .024 - z) / .024, 0, 1) ** 2, 0, 1))
    w = HALF_W - .0015 * smooth(.05, SHOULDER, z)
    w = w * (.80 + .20 * toe)
    t = smooth(SHOULDER - .012, NECK, z)
    return w * (1 - t) + .0175 * t


def section(u, z):
    """Point on the outline. u runs 0..1: back (from +x to -x), left edge, face (-x to +x), right edge."""
    w = half_width(z)
    swell = np.exp(-((z + .005) / .15) ** 2)
    edge = .012 + .007 * swell - .008 * smooth(.12, .36, z)              # how far back the edges go
    spine = .024 + .023 * swell - .006 * smooth(.2, .38, z) - .010 * smooth(-.15, TOE, z)
    face = FACE_Y - .003 * smooth(SHOULDER, NECK, z)
    # corner positions along u: back 0-.42, left edge .42-.5, face .5-.92, right edge .92-1
    b = np.clip(u / .42, 0, 1); l = np.clip((u - .42) / .08, 0, 1); f = np.clip((u - .5) / .42, 0, 1); r = np.clip((u - .92) / .08, 0, 1)
    on_b, on_l, on_f = u < .42, (u >= .42) & (u < .5), (u >= .5) & (u < .92)
    s = 1 - 2 * b
    ridge = np.exp(-np.abs(s / .34) ** 1.55); ridge = (ridge - np.exp(-(1 / .34) ** 1.55)) / (1 - np.exp(-(1 / .34) ** 1.55))
    y_back = -(edge + (spine - edge) * ridge) + .0045 * smooth(.86, 1, np.abs(s)) ** 2
    y_face = face - .0022 * (2 * f - 1) ** 2 - .003 * smooth(.9, 1, np.abs(2 * f - 1)) ** 2
    yb0, yf0 = -edge + .0045, face - .0052
    bulge = lambda t: .0022 * np.sin(np.pi * t)
    x = np.where(on_b, s * w, np.where(on_l, -w - bulge(l), np.where(on_f, (2 * f - 1) * w, w + bulge(r))))
    y = np.where(on_b, y_back, np.where(on_l, yb0 + (yf0 - yb0) * l, np.where(on_f, y_face, yf0 + (yb0 - yf0) * r)))
    # the neck turns into the round handle
    t = smooth(SHOULDER, NECK, z); a = np.where(on_b, np.pi * -b, np.where(on_l, -np.pi - .35 * (l - .5), np.where(on_f, -np.pi - np.pi * f, -2 * np.pi - .35 * (r - .5))))
    a = np.where(on_b, -.12 - (np.pi - .24) * b, np.where(on_l, -np.pi + .12 - .24 * l, np.where(on_f, -np.pi - .12 - (np.pi - .24) * f, -2 * np.pi + .12 - .24 * r)))
    x = x * (1 - t) + .0165 * np.cos(a) * t; y = y * (1 - t) + .0185 * np.sin(a) * t
    return x, y
