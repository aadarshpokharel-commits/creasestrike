import type { SensorConventions, Triple } from '@creasestrike/shared';
import { DEG, angleBetween, clamp, cross, len, rotate, rotateBack, type Quat } from '../math';
import type { FusionSource, RawSample } from '../types';

export const GRAVITY = 9.81;
/** A break in the readings longer than this cannot be bridged, ms. */
const GAP_MS = 120;

/** What Chrome and Safari appear to do. Calibration checks it against the phone in hand. */
export const defaultConventions = (ios = false): SensorConventions => ({ gyroOrder: 'xyz', gyroUnit: 'deg', accelSign: ios ? -1 : 1 });

/** Rotation rate about the phone's own axes, rad/s. */
export function gyroVector(s: RawSample, c: SensorConventions, out: Triple): Triple {
  const k = c.gyroUnit === 'deg' ? 1 / DEG : 1;
  if (c.gyroOrder === 'xyz') { out[0] = s.ra * k; out[1] = s.rb * k; out[2] = s.rg * k; }
  else { out[0] = s.rb * k; out[1] = s.rg * k; out[2] = s.ra * k; }
  return out;
}

/** Which way is up in the phone's axes, from the orientation event, as the specification defines it. */
export function upFromOrientation(s: RawSample, out: Triple): Triple {
  const b = s.ob / DEG;
  const g = s.og / DEG;
  out[0] = -Math.cos(b) * Math.sin(g);
  out[1] = Math.sin(b);
  out[2] = Math.cos(b) * Math.cos(g);
  return out;
}

export interface FusedSample {
  t: number;
  dt: number;
  q: Quat;
  /** Rotation in the phone's axes, rad/s, bias removed and lightly smoothed. */
  gyro: Triple;
  /** Movement without gravity, m/s^2, phone axes. */
  linear: Triple;
  still: boolean;
  gap: boolean;
}

/**
 * Works out how the phone is turned, and how it is really moving.
 *
 * The gyroscope is followed directly, because it is the only sensor quick enough for a swing. Gravity corrects its
 * tilt, but only while the phone is calm: in a swing the accelerometer mostly feels the swing. Slow gyroscope drift
 * is measured whenever the phone is still. Everything uses the time between readings, never an assumed rate.
 */
export class SensorFusionEngine {
  readonly out: FusedSample = { t: 0, dt: 0, q: [1, 0, 0, 0], gyro: [0, 0, 0], linear: [0, 0, 0], still: false, gap: true };
  source: FusionSource = 'none';
  /** 0 raw .. 1 smoothest. */
  smoothing = 0.35;

  private bias: Triple = [0, 0, 0];
  private last = -1;
  private calm = 0;
  private started = false;
  private rate: Triple = [0, 0, 0];
  private up: Triple = [0, 0, 1];
  private acc: Triple = [0, 0, 0];
  private err: Triple = [0, 0, 0];
  private slow: Triple = [0, 0, 0];
  private prev: Quat = [1, 0, 0, 0];
  /** Averaged over a tenth of a second, so sensor noise does not look like movement. */
  private settled: Triple = [0, 0, 0];

  constructor(public conventions: SensorConventions = defaultConventions()) {}

  reset(): void {
    this.last = -1;
    this.started = false;
    this.calm = 0;
    this.bias.fill(0);
    this.slow.fill(0);
    this.out.gyro.fill(0);
  }

  feed(s: RawSample): FusedSample | null {
    const { out } = this;
    const { q } = out;
    const ms = this.last < 0 ? 0 : s.t - this.last;
    if (this.last >= 0 && ms < 0.5) return null; // the same reading twice, or out of order
    this.last = s.t;
    out.t = s.t;
    out.gap = ms <= 0 || ms > GAP_MS;
    const dt = out.gap ? 0 : ms / 1000;
    out.dt = dt;
    this.acc[0] = s.ax * this.conventions.accelSign;
    this.acc[1] = s.ay * this.conventions.accelSign;
    this.acc[2] = s.az * this.conventions.accelSign;

    const hasGyro = !Number.isNaN(s.ra);
    const hasOrientation = !Number.isNaN(s.ob);
    this.source = hasGyro ? 'gyroscope' : hasOrientation ? 'orientation' : 'none';
    if (this.source === 'none') return null;

    if (!this.started) {
      this.level();
      this.started = true;
    }
    if (hasGyro) this.followGyro(s, dt);
    else this.followOrientation(s, dt);

    const w = len(this.rate) * DEG;
    const pull = len(this.acc);
    const ks = Math.min(1, dt / 0.1);
    for (let i = 0; i < 3; i++) this.settled[i] += (this.rate[i] - this.settled[i]) * ks;
    const drift = len(this.settled) * DEG;
    this.calm = drift < 12 && w < 45 && Math.abs(pull - GRAVITY) < 1.6 ? this.calm + dt : 0;
    out.still = this.calm > 0.25;
    if (out.still && hasGyro && drift < 7) {
      // Standing still, any steady turning is the sensor's own drift
      const k = Math.min(1, dt / 1.2);
      for (let i = 0; i < 3; i++) this.bias[i] = clamp(this.bias[i] + this.rate[i] * k, -0.12, 0.12);
    }

    // Adaptive low-pass: steady hands are smoothed, a fast swing goes straight through
    const tau = (this.smoothing * 0.03) / (1 + w / 90);
    const k = dt > 0 ? dt / (dt + tau) : 1;
    for (let i = 0; i < 3; i++) out.gyro[i] += (this.rate[i] - out.gyro[i]) * k;

    // Gravity removal, then a slow high-pass takes out what is left of a tilt error
    rotateBack(q, WORLD_UP, this.up);
    const hp = Math.min(1, dt / 0.8);
    for (let i = 0; i < 3; i++) {
      const linear = this.acc[i] - this.up[i] * GRAVITY;
      this.slow[i] += (linear - this.slow[i]) * hp;
      out.linear[i] = linear - this.slow[i];
    }
    return out;
  }

  private level(): void {
    // turn the measured "up" onto the world's; the heading is arbitrary until calibration
    const l = len(this.acc) || 1;
    const u: Triple = [this.acc[0] / l, this.acc[1] / l, this.acc[2] / l];
    const { q } = this.out;
    if (u[2] < -0.9999) { q[0] = 0; q[1] = 1; q[2] = 0; q[3] = 0; }
    else { q[0] = 1 + u[2]; q[1] = u[1]; q[2] = -u[0]; q[3] = 0; }
    this.normalise();
  }

  private followGyro(s: RawSample, dt: number): void {
    const { rate, bias, acc, up, err } = this;
    const { q } = this.out;
    gyroVector(s, this.conventions, rate);
    for (let i = 0; i < 3; i++) rate[i] -= bias[i];
    if (dt === 0) return;
    const w = len(rate) * DEG;
    const pull = len(acc);
    // Complementary filter: trust gravity only when little else is going on
    const trust = clamp(1 - Math.abs(pull - GRAVITY) / 1.2, 0, 1) * clamp(1 - w / 80, 0, 1);
    err.fill(0);
    if (trust > 0) {
      rotateBack(q, WORLD_UP, up);
      cross(acc, up, err);
    }
    const kp = (trust * 2.2) / (pull || 1);
    const x = rate[0] + err[0] * kp;
    const y = rate[1] + err[1] * kp;
    const z = rate[2] + err[2] * kp;
    const a = Math.hypot(x, y, z);
    if (a < 1e-9) return;
    const half = (a * dt) / 2;
    const k = Math.sin(half) / a;
    const c = Math.cos(half);
    const [w0, x0, y0, z0] = q;
    const bx = x * k;
    const by = y * k;
    const bz = z * k;
    q[0] = w0 * c - x0 * bx - y0 * by - z0 * bz;
    q[1] = w0 * bx + x0 * c + y0 * bz - z0 * by;
    q[2] = w0 * by - x0 * bz + y0 * c + z0 * bx;
    q[3] = w0 * bz + x0 * by - y0 * bx + z0 * c;
    this.normalise();
  }

  /** No gyroscope: the browser still knows the phone's attitude, so rates come from how it changes. */
  private followOrientation(s: RawSample, dt: number): void {
    const { q } = this.out;
    const { prev, rate } = this;
    for (let i = 0; i < 4; i++) prev[i] = q[i];
    const a = (Number.isNaN(s.oa) ? 0 : s.oa) / DEG / 2;
    const b = s.ob / DEG / 2;
    const g = s.og / DEG / 2;
    const [ca, sa, cb, sb, cg, sg] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(g), Math.sin(g)];
    q[0] = ca * cb * cg - sa * sb * sg;
    q[1] = ca * sb * cg - sa * cb * sg;
    q[2] = ca * cb * sg + sa * sb * cg;
    q[3] = sa * cb * cg + ca * sb * sg;
    if (dt === 0) { rate.fill(0); return; }
    // rate = 2 * conj(prev) * q / dt
    const sign = prev[0] * q[0] + prev[1] * q[1] + prev[2] * q[2] + prev[3] * q[3] < 0 ? -2 : 2;
    const k = sign / dt;
    rate[0] = k * (prev[0] * q[1] - prev[1] * q[0] - prev[2] * q[3] + prev[3] * q[2]);
    rate[1] = k * (prev[0] * q[2] + prev[1] * q[3] - prev[2] * q[0] - prev[3] * q[1]);
    rate[2] = k * (prev[0] * q[3] - prev[1] * q[2] + prev[2] * q[1] - prev[3] * q[0]);
  }

  private normalise(): void {
    const { q } = this.out;
    const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
    for (let i = 0; i < 4; i++) q[i] /= l;
  }
}

const WORLD_UP: Triple = [0, 0, 1];

/**
 * Finds out how this phone's browser reports its sensors. While the phone is turned from one pose to another, only
 * the right reading of the gyroscope predicts where gravity ends up.
 */
export function detectConventions(samples: readonly RawSample[], ios: boolean): { conventions: SensorConventions; errorDeg: number; turnedDeg: number } {
  const best = { conventions: defaultConventions(ios), errorDeg: Infinity, turnedDeg: 0 };
  const up: Triple = [0, 0, 0];
  let agree = 0;
  for (const s of samples) {
    if (Number.isNaN(s.ob)) continue;
    upFromOrientation(s, up);
    agree += Math.sign(up[0] * s.ax + up[1] * s.ay + up[2] * s.az);
  }
  const accelSign = Math.abs(agree) > samples.length * 0.3 ? (agree > 0 ? 1 : -1) : best.conventions.accelSign;
  best.conventions.accelSign = accelSign;

  let standard = Infinity;
  for (const gyroUnit of ['deg', 'rad'] as const) {
    for (const gyroOrder of ['xyz', 'zxy'] as const) {
      const { error, turned } = gravityError(samples, { gyroOrder, gyroUnit, accelSign });
      if (gyroOrder === 'xyz' && gyroUnit === 'deg') { standard = error; best.errorDeg = error; best.turnedDeg = turned; }
      else if (error < best.errorDeg && error < standard * 0.6) {
        best.errorDeg = error;
        best.conventions = { gyroOrder, gyroUnit, accelSign };
      }
    }
  }
  return best;
}

/** Average angle between where the gyroscope says gravity should be and where it is, at calm moments. */
function gravityError(samples: readonly RawSample[], c: SensorConventions): { error: number; turned: number } {
  const u: Triple = [0, 0, 0];
  const m: Triple = [0, 0, 0];
  const w: Triple = [0, 0, 0];
  const d: Triple = [0, 0, 0];
  const first: Triple = [0, 0, 0];
  let last = -1;
  let sum = 0;
  let n = 0;
  let turned = 0;
  for (const s of samples) {
    if (Number.isNaN(s.ra)) return { error: 0, turned: 0 };
    m[0] = s.ax; m[1] = s.ay; m[2] = s.az;
    const pull = len(m) || 1;
    for (let i = 0; i < 3; i++) m[i] /= pull;
    if (last < 0) for (let i = 0; i < 3; i++) u[i] = first[i] = m[i];
    else {
      const dt = clamp((s.t - last) / 1000, 0, 0.1);
      gyroVector(s, c, w);
      cross(w, u, d);
      for (let i = 0; i < 3; i++) u[i] -= d[i] * dt;
      const l = len(u) || 1;
      for (let i = 0; i < 3; i++) u[i] /= l;
    }
    last = s.t;
    if (Math.abs(pull - GRAVITY) < 0.5) {
      const moved = angleBetween(first, m);
      turned = Math.max(turned, moved);
      if (moved > 25) { sum += angleBetween(u, m); n++; }
    }
  }
  return { error: n ? sum / n : 0, turned };
}

/** World directions for tests and calibration. */
export const toWorld = (f: FusedSample, v: Triple, out?: Triple) => rotate(f.q, v, out);
