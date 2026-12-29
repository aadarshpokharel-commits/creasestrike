import type { Triple } from '@creasestrike/shared';

export const DEG = 180 / Math.PI;
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const dot = (a: Triple, b: Triple) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len = (a: Triple) => Math.hypot(a[0], a[1], a[2]);

/** Writes into `out`, so the sensor loop makes no garbage. */
export function cross(a: Triple, b: Triple, out: Triple = [0, 0, 0]): Triple {
  const x = a[1] * b[2] - a[2] * b[1];
  const y = a[2] * b[0] - a[0] * b[2];
  out[2] = a[0] * b[1] - a[1] * b[0];
  out[0] = x;
  out[1] = y;
  return out;
}

export function unit(a: Triple, out: Triple = a): Triple {
  const l = len(a) || 1;
  out[0] = a[0] / l; out[1] = a[1] / l; out[2] = a[2] / l;
  return out;
}

export const angleBetween = (a: Triple, b: Triple) => Math.acos(clamp(dot(a, b), -1, 1)) * DEG;

/** Turns v about a unit axis by an angle in degrees. */
export function turn(v: Triple, axis: Triple, deg: number, out: Triple = [0, 0, 0]): Triple {
  const c = Math.cos(deg / DEG);
  const s = Math.sin(deg / DEG);
  const k = dot(axis, v) * (1 - c);
  const x = v[0] * c + (axis[1] * v[2] - axis[2] * v[1]) * s + axis[0] * k;
  const y = v[1] * c + (axis[2] * v[0] - axis[0] * v[2]) * s + axis[1] * k;
  out[2] = v[2] * c + (axis[0] * v[1] - axis[1] * v[0]) * s + axis[2] * k;
  out[0] = x;
  out[1] = y;
  return out;
}

/** Quaternion as [w, x, y, z], turning phone axes into world axes (z up). */
export type Quat = [number, number, number, number];

export function rotate(q: Quat, v: Triple, out: Triple = [0, 0, 0]): Triple {
  const [w, x, y, z] = q;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  const ox = v[0] + w * tx + (y * tz - z * ty);
  const oy = v[1] + w * ty + (z * tx - x * tz);
  out[2] = v[2] + w * tz + (x * ty - y * tx);
  out[0] = ox;
  out[1] = oy;
  return out;
}

export function rotateBack(q: Quat, v: Triple, out: Triple = [0, 0, 0]): Triple {
  tmp[0] = q[0]; tmp[1] = -q[1]; tmp[2] = -q[2]; tmp[3] = -q[3];
  return rotate(tmp, v, out);
}
const tmp: Quat = [1, 0, 0, 0];
