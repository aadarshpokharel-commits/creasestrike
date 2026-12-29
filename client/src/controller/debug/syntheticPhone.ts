import type { SensorConventions, Triple } from '@creasestrike/shared';
import { DEG, cross, dot, rotateBack, turn, unit, type Quat } from '../math';
import type { RawSample } from '../types';

/**
 * A made-up phone in a made-up hand. It moves a bat through strokes and reports what a phone's sensors would,
 * faults included. It is for testing the code, and says nothing about how well real people and phones do.
 */
export interface PhoneModel {
  hz: number;
  /** Which phone axis points along the blade, and which way the face looks, in phone axes. */
  toe: Triple;
  face: Triple;
  conventions: SensorConventions;
  gyroNoiseDps: number;
  accelNoise: number;
  biasDps: Triple;
  /** Random variation in the time between readings, 0..1. */
  jitter: number;
  /** Chance that a reading never arrives. */
  loss: number;
  noGyro?: boolean;
  noOrientation?: boolean;
}

export const goodPhone = (o: Partial<PhoneModel> = {}): PhoneModel => ({
  hz: 60, toe: [0, 1, 0], face: [0, 0, 1], conventions: { gyroOrder: 'xyz', gyroUnit: 'deg', accelSign: 1 },
  gyroNoiseDps: 0.6, accelNoise: 0.08, biasDps: [0.4, -0.3, 0.2], jitter: 0.12, loss: 0, ...o,
});

/** The bat: blade and face directions in the player's view. */
export interface Pose { toe: Triple; face: Triple }
interface Move { from: number; to: number; a: Pose; axis: Triple; deg: number; shape: 'smooth' | 'swing'; peak: number }

const smooth = (p: number) => p * p * p * (10 + p * (-15 + 6 * p));

/** Angle covered by a swing that speeds up, peaks at `peak` of its duration and slows: a skewed bell. */
function swingShare(p: number, peak: number): number {
  const half = (x: number) => (x - Math.sin(Math.PI * x) / Math.PI) / 2;
  return p < peak ? 2 * peak * half(p / peak) : peak + (1 - peak) * (1 - 2 * half((1 - p) / (1 - peak)));
}

export class BatScript {
  moves: Move[] = [];
  wobbles: { from: number; to: number; axis: Triple; amp: number; hz: number }[] = [];
  time = 0;
  /** Direction of the player's arm swing centre from the phone, for centripetal force, m. */
  reach = 0.55;
  constructor(public pose: Pose) {}

  hold(ms: number): this { this.time += ms; return this; }

  /** Turns the bat about an axis given in the player's view. */
  turn(axis: Triple, deg: number, ms: number, shape: Move['shape'] = 'smooth', peak = 0.5): this {
    const a = unit([...axis]);
    this.moves.push({ from: this.time, to: this.time + ms, a: this.pose, axis: a, deg, shape, peak });
    this.pose = { toe: turn(this.pose.toe, a, deg), face: turn(this.pose.face, a, deg) };
    this.time += ms;
    return this;
  }

  /** Turns the bat the short way to a new blade direction. */
  toBlade(toe: Triple, ms: number): this {
    const t = unit([...toe]);
    const axis = cross(this.pose.toe, t);
    const deg = Math.acos(Math.max(-1, Math.min(1, dot(this.pose.toe, t)))) * DEG;
    return this.turn(axis, deg, ms);
  }
  twist(deg: number, ms: number): this { return this.turn(this.pose.toe, deg, ms); }
  shake(ms: number, axis: Triple, amp: number, hz: number): this {
    this.wobbles.push({ from: this.time, to: this.time + ms, axis: unit([...axis]), amp, hz });
    this.time += ms;
    return this;
  }

  at(t: number, start: Pose): Pose {
    let p = start;
    for (const m of this.moves) {
      if (t < m.from) break;
      const x = Math.min(1, (t - m.from) / (m.to - m.from));
      const k = m.shape === 'smooth' ? smooth(x) : swingShare(x, m.peak);
      p = { toe: turn(m.a.toe, m.axis, m.deg * k), face: turn(m.a.face, m.axis, m.deg * k) };
    }
    for (const w of this.wobbles) {
      if (t < w.from || t > w.to) continue;
      const env = Math.min(1, (t - w.from) / 80, (w.to - t) / 80);
      const deg = w.amp * env * Math.sin((2 * Math.PI * w.hz * (t - w.from)) / 1000);
      p = { toe: turn(p.toe, w.axis, deg), face: turn(p.face, w.axis, deg) };
    }
    return p;
  }
}

/** Player's view (x right, y up, z back) to world axes with z up, with the screen at a heading. */
function worldOf(v: Triple, h: number): Triple {
  const c = Math.cos(h);
  const s = Math.sin(h);
  return [v[0] * s - v[2] * c, -v[0] * c - v[2] * s, v[1]];
}

function quatOf(p: Pose, phone: PhoneModel, heading: number): Quat {
  // columns of the rotation that carries the phone's axes to the world's
  const t = worldOf(p.toe, heading);
  const f = worldOf(p.face, heading);
  const s = cross(t, f);
  const side = cross(phone.toe, phone.face);
  const m = (r: number, c: number) => t[r] * phone.toe[c] + f[r] * phone.face[c] + s[r] * side[c];
  const [a, b, c] = [m(0, 0), m(1, 1), m(2, 2)];
  const q: Quat = [1, 0, 0, 0];
  if (a + b + c > 0) {
    const k = 2 * Math.sqrt(1 + a + b + c);
    q[0] = k / 4; q[1] = (m(2, 1) - m(1, 2)) / k; q[2] = (m(0, 2) - m(2, 0)) / k; q[3] = (m(1, 0) - m(0, 1)) / k;
  } else if (a > b && a > c) {
    const k = 2 * Math.sqrt(1 + a - b - c);
    q[0] = (m(2, 1) - m(1, 2)) / k; q[1] = k / 4; q[2] = (m(0, 1) + m(1, 0)) / k; q[3] = (m(0, 2) + m(2, 0)) / k;
  } else if (b > c) {
    const k = 2 * Math.sqrt(1 + b - a - c);
    q[0] = (m(0, 2) - m(2, 0)) / k; q[1] = (m(0, 1) + m(1, 0)) / k; q[2] = k / 4; q[3] = (m(1, 2) + m(2, 1)) / k;
  } else {
    const k = 2 * Math.sqrt(1 + c - a - b);
    q[0] = (m(1, 0) - m(0, 1)) / k; q[1] = (m(0, 2) + m(2, 0)) / k; q[2] = (m(1, 2) + m(2, 1)) / k; q[3] = k / 4;
  }
  return q;
}

/** Films a script with a phone. Blade speed peaks are the "true" impacts the detector should find. */
export function record(script: BatScript, start: Pose, phone: PhoneModel, rng: () => number, heading = 0.7, t0 = 1000): RawSample[] {
  const out: RawSample[] = [];
  const g = () => Math.sqrt(-2 * Math.log(1 - rng() * 0.999999)) * Math.cos(2 * Math.PI * rng());
  const step = 1000 / phone.hz;
  const h = 0.5;
  const tremor = [rng() * 6, rng() * 6, rng() * 6];
  const pose = (t: number): Pose => {
    // a hand is never quite still
    const p = script.at(t, start);
    const a = 0.35 * Math.sin(t / 90 + tremor[0]) + 0.25 * Math.sin(t / 37 + tremor[1]);
    const b = 0.4 * Math.sin(t / 130 + tremor[2]);
    const x = turn(p.toe, [1, 0, 0], a);
    const y = turn(p.face, [1, 0, 0], a);
    return { toe: turn(x, [0, 1, 0], b), face: turn(y, [0, 1, 0], b) };
  };
  for (let t = 0; t < script.time; t += step * (1 + (rng() - 0.5) * 2 * phone.jitter)) {
    if (rng() < phone.loss) continue;
    const p0 = quatOf(pose(t - h), phone, heading);
    const p1 = quatOf(pose(t + h), phone, heading);
    const q = quatOf(pose(t), phone, heading);
    const sgn = p0[0] * p1[0] + p0[1] * p1[1] + p0[2] * p1[2] + p0[3] * p1[3] < 0 ? -1 : 1;
    const k = (2 * sgn) / ((2 * h) / 1000);
    const w: Triple = [
      k * (p0[0] * p1[1] - p0[1] * p1[0] - p0[2] * p1[3] + p0[3] * p1[2]),
      k * (p0[0] * p1[2] + p0[1] * p1[3] - p0[2] * p1[0] - p0[3] * p1[1]),
      k * (p0[0] * p1[3] - p0[1] * p1[2] + p0[2] * p1[1] - p0[3] * p1[0]),
    ];
    // The hands travel round the body, so the phone feels a pull along the arm as well as gravity
    const up = rotateBack(q, [0, 0, 1]);
    const arm: Triple = [-phone.toe[0] * script.reach, -phone.toe[1] * script.reach, -phone.toe[2] * script.reach];
    const pull = cross(w, cross(w, arm));
    const a: Triple = [0, 1, 2].map((i) => up[i] * 9.81 - pull[i] * 0.6 + g() * phone.accelNoise) as Triple;
    const c = phone.conventions;
    const unitOut = c.gyroUnit === 'deg' ? DEG : 1;
    const r = w.map((v, i) => Math.max(-2000, Math.min(2000, v * DEG + phone.biasDps[i] + g() * phone.gyroNoiseDps)) / DEG * unitOut);
    const [ra, rb, rg] = c.gyroOrder === 'xyz' ? r : [r[2], r[0], r[1]];
    // Orientation angles, with alpha measured from an arbitrary direction
    const beta = Math.asin(Math.max(-1, Math.min(1, up[1])));
    const gamma = Math.atan2(-up[0], up[2]);
    const alpha = Math.atan2(-(2 * (q[1] * q[2] - q[0] * q[3])), 1 - 2 * (q[1] * q[1] + q[3] * q[3]));
    out.push({
      t: t0 + t, ax: a[0] * c.accelSign, ay: a[1] * c.accelSign, az: a[2] * c.accelSign,
      ra: phone.noGyro ? NaN : ra, rb: phone.noGyro ? NaN : rb, rg: phone.noGyro ? NaN : rg,
      oa: phone.noOrientation ? NaN : alpha * DEG, ob: phone.noOrientation ? NaN : beta * DEG, og: phone.noOrientation ? NaN : gamma * DEG,
    });
  }
  return out;
}

// ---- strokes, as people might play them ----

export type StrokeName =
  | 'straight_drive' | 'cover_drive' | 'on_drive' | 'lofted_shot' | 'pull_shot' | 'hook_shot' | 'sweep_shot'
  | 'cut_shot' | 'square_cut' | 'late_cut' | 'defensive';

export const STANCE: Pose = { toe: [0, -0.985, 0.17], face: [0, -0.17, -0.985] };
const ry = (deg: number): Triple => [Math.sin(deg / DEG), 0, -Math.cos(deg / DEG)];
/** Blade direction from a yaw (0 at the bowler, positive right) and a tilt above flat. */
const blade = (yaw: number, tilt: number): Triple => {
  const f = ry(yaw);
  const c = Math.cos(tilt / DEG);
  return [f[0] * c, Math.sin(tilt / DEG), f[2] * c];
};

export interface Player { side: 1 | -1; speed: number; spread: number; rng: () => number; reach: number }

/** Plays one stroke from the stance and goes back to it. Returns the moment the blade is fastest. */
export function playStroke(s: BatScript, name: StrokeName, p: Player, power = 1): number {
  const r = p.rng;
  const g = () => Math.max(-2.2, Math.min(2.2, Math.sqrt(-2 * Math.log(1 - r() * 0.999999)) * Math.cos(2 * Math.PI * r()))) * p.spread;
  const { side } = p;
  const vary = (v: number, by: number) => v + g() * by;
  // peak speed of the skewed bell is 2 x the average
  const time = (deg: number, dps: number) => (2 * deg * 1000) / dps;
  const go = (axis: Triple, deg: number, dps: number, peak: number): number => {
    const ms = time(deg, dps);
    const at = s.time + ms * peak;
    s.turn(axis, deg, ms, 'swing', peak);
    return at;
  };
  let hit = 0;
  const upright = (yaw: number, dps: number, back: number, through: number, atDeg: number) => {
    // axis lies flat, square to the line of the stroke
    const axis: Triple = [Math.cos((yaw * side) / DEG), vary(0, 0.07), Math.sin((yaw * side) / DEG)];
    s.turn(axis, -back, vary(420, 70)).hold(Math.max(20, vary(90, 60)));
    hit = go(axis, back + through, dps, (back + atDeg) / (back + through));
  };
  switch (name) {
    case 'defensive': upright(vary(0, 10), vary(150, 22), vary(24, 5), vary(16, 5), vary(0, 5)); break;
    case 'straight_drive': upright(vary(0, 5), vary(620, 60) * p.speed * power, vary(95, 12), vary(85, 14), vary(6, 8)); break;
    case 'cover_drive': upright(vary(33, 7), vary(620, 60) * p.speed * power, vary(92, 12), vary(85, 14), vary(6, 8)); break;
    case 'on_drive': upright(vary(-31, 6), vary(610, 60) * p.speed * power, vary(92, 12), vary(85, 14), vary(6, 8)); break;
    case 'lofted_shot': upright(vary(0, 14), vary(760, 80) * p.speed * power, vary(72, 12), vary(130, 14), vary(54, 7)); break;
    case 'pull_shot': case 'hook_shot': case 'sweep_shot': {
      const tilt = name === 'pull_shot' ? vary(0, 7) : name === 'hook_shot' ? vary(33, 6) : vary(-39, 6);
      s.toBlade(blade(vary(105, 12) * side, tilt), vary(430, 70)).hold(Math.max(20, vary(90, 60)));
      // sweep the blade round a level circle, off side to leg
      const deg = vary(185, 15);
      hit = go([0, side, 0], deg, vary(name === 'sweep_shot' ? 560 : 740, 70) * p.speed * power, vary(0.54, 0.05));
      break;
    }
    case 'cut_shot': {
      // taken back over the shoulder, then punched down and out
      s.toBlade(blade(vary(172, 7) * side, vary(48, 7)), vary(440, 60)).hold(Math.max(20, vary(90, 60)));
      const to = blade(vary(98, 8) * side, vary(-38, 6));
      const axis = cross(s.pose.toe, unit([...to]));
      hit = go(axis, Math.acos(dot(s.pose.toe, to)) * DEG + 12, vary(640, 60) * p.speed * power, vary(0.55, 0.04));
      break;
    }
    case 'square_cut': {
      s.toBlade(blade(vary(168, 8) * side, vary(0, 6)), vary(430, 60)).hold(Math.max(20, vary(90, 60)));
      hit = go([0, side, 0], vary(125, 12), vary(660, 60) * p.speed * power, vary(0.5, 0.05));
      break;
    }
    case 'late_cut': {
      s.toBlade(blade(vary(186, 6) * side, vary(4, 6)), vary(430, 60)).hold(Math.max(20, vary(90, 60)));
      hit = go(unit([0.12, side, 0]), vary(72, 8), vary(390, 35) * p.speed * power, vary(0.5, 0.05));
      break;
    }
  }
  s.hold(vary(160, 40));
  // back to the stance, the way it came
  s.toBlade(STANCE.toe, 650);
  const want = STANCE.face;
  const c = cross(s.pose.face, want);
  s.twist(Math.atan2(dot(c, s.pose.toe), dot(s.pose.face, want)) * DEG, 260).hold(420);
  return hit;
}

/** The calibration routine: point at the screen, stand ready, three drives. */
export function calibrationScript(p: Player): { script: BatScript; start: Pose } {
  const r = p.rng;
  const err = () => (r() - 0.5) * 2 * p.spread;
  const start: Pose = { toe: unit([err() * 0.09, err() * 0.15, -1]), face: [0, 0, 0] };
  start.face = unit(cross([1, 0, 0], start.toe));
  start.face = [-start.face[0], -start.face[1], -start.face[2]];
  if (start.face[1] < 0) start.face = [-start.face[0], -start.face[1], -start.face[2]];
  const s = new BatScript(start);
  s.reach = p.reach;
  s.hold(1100).toBlade(STANCE.toe, 700);
  const c = cross(s.pose.face, STANCE.face);
  s.twist(Math.atan2(dot(c, s.pose.toe), dot(s.pose.face, STANCE.face)) * DEG + err() * 7, 300).hold(1500);
  for (let i = 0; i < 3; i++) playStroke(s, 'straight_drive', p, 1);
  return { script: s, start };
}
