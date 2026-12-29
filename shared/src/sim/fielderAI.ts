import type { Vec3 } from '../types/game.js';
import { clamp, gauss } from './bat.js';
import { CONTACT_TIME, DIVE_TRAVEL } from './ballInterception.js';
import { handsCentre } from './catchDetection.js';
import { FIELDING, type ActionClip, type Fielder, type FielderAction, type FielderMove, type Interception } from './field.js';
import { HAND_CLIPS, HAND_FPS, type HandClip } from './fielderHands.js';
import { insideRope, type GroundPoint } from './fieldingZone.js';

const smooth = (x: number) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clipData = (c: ActionClip): HandClip => HAND_CLIPS[c];
export const clipSeconds = (c: ActionClip) => (clipData(c).l.length - 1) / HAND_FPS;

const sample = (xs: number[][], t: number, i: number) => {
  const f = clamp(t * HAND_FPS, 0, xs.length - 1);
  const a = Math.floor(f);
  const b = Math.min(xs.length - 1, a + 1);
  return xs[a][i] + (xs[b][i] - xs[a][i]) * (f - a);
};
const travelled = (c: ActionClip, t: number) => {
  const xs = clipData(c).travel;
  if (!xs) return 0;
  const f = clamp(t * HAND_FPS, 0, xs.length - 1);
  const a = Math.floor(f);
  // a dive to the right is exported as negative travel; the direction is kept separately
  return Math.abs(xs[a] + (xs[Math.min(xs.length - 1, a + 1)] - xs[a]) * (f - a));
};

export interface SteerOptions {
  /** Match time left to get there. Without it he slows down and stops on the spot. */
  timeLeft?: number;
  /** Pace to arrive at. */
  endPace?: number;
  topSpeed?: number;
}

/**
 * One fielder's body: running, turning, reaching, diving, throwing.
 *
 * Positions only ever change by velocity or by the ground a clip covers, and the palms are read from the same
 * clips the 3D model plays, so what is tested against the ball is what is seen.
 */
export class FielderAI {
  /** @param side 1, or -1 when the scene is drawn mirrored for a left-handed batter */
  constructor(public side: 1 | -1 = 1) {}

  forward(f: Fielder): GroundPoint { return { x: Math.sin(f.facing), z: Math.cos(f.facing) }; }
  left(f: Fielder): GroundPoint { return { x: this.side * Math.cos(f.facing), z: -this.side * Math.sin(f.facing) }; }

  set(f: Fielder, action: FielderAction): void {
    if (f.action === action) return;
    f.action = action;
    f.since = 0;
  }

  /** Start for the place where the ball is to be met. */
  assign(f: Fielder, plan: Interception): void {
    f.plan = plan;
    f.target = plan.stand;
    f.move = null;
    this.set(f, 'run');
  }

  turn(f: Fielder, heading: number, dt: number): void {
    const d = wrap(heading - f.facing);
    f.facing = wrap(f.facing + clamp(d, -FIELDING.TURN * dt, FIELDING.TURN * dt));
  }

  /** Spreads a turn over the time there is for it. */
  turnBy(f: Fielder, heading: number, dt: number, seconds: number): void {
    const d = wrap(heading - f.facing);
    const step = Math.min(Math.abs(d), Math.min(FIELDING.TURN, (Math.abs(d) * 1.15) / Math.max(0.05, seconds)) * dt);
    f.facing = wrap(f.facing + Math.sign(d) * step);
  }

  steer(f: Fielder, goal: GroundPoint, dt: number, o: SteerOptions = {}): number {
    const dx = goal.x - f.x;
    const dz = goal.z - f.z;
    const d = Math.hypot(dx, dz);
    const top = o.topSpeed ?? f.profile.speed;
    const end = o.endPace ?? 0;
    const stopping = Math.sqrt(2 * FIELDING.BRAKE * 0.85 * d);
    const passing = Math.sqrt(end * end + stopping * stopping);
    // run through the spot only if there is no time to pull up at it
    let want = Math.min(top, o.timeLeft === undefined ? passing : Math.min(passing, Math.max(stopping, d / Math.max(0.03, o.timeLeft))));
    if (d < 0.02) want = 0;
    const k = d > 1e-6 ? want / d : 0;
    this.push(f, dx * k, dz * k, dt);
    return d;
  }

  /** Brings the velocity towards a wanted one, no faster than legs allow. */
  push(f: Fielder, vx: number, vz: number, dt: number): void {
    const ax = vx - f.vx;
    const az = vz - f.vz;
    const a = Math.hypot(ax, az);
    const slowing = vx * f.vx + vz * f.vz < f.vx * f.vx + f.vz * f.vz;
    const most = (slowing ? FIELDING.BRAKE : f.profile.acceleration) * dt;
    const k = a > most ? most / a : 1;
    f.vx += ax * k;
    f.vz += az * k;
    f.x += f.vx * dt;
    f.z += f.vz * dt;
    const p = insideRope(f);
    f.x = p.x;
    f.z = p.z;
  }

  /** Commit to the ball: hands start towards where he judges it will be. A throw to him is the
   *  easiest to judge, and a ball in the air the hardest. */
  reach(f: Fielder, now: number, ballVel: Vec3, rng: () => number, expected = false): void {
    const plan = f.plan!;
    const left = Math.max(0.05, plan.at - now);
    const rate = clamp(CONTACT_TIME / left, 1, CONTACT_TIME / FIELDING.HURRY);
    let clips = plan.clips;
    let dir = { x: 0, z: 0 };
    if (plan.kind === 'dive') {
      const l = this.left(f);
      dir = { x: plan.dive!.x, z: plan.dive!.z };
      clips = [{ clip: dir.x * l.x + dir.z * l.z >= 0 ? 'dive_left' : 'dive_right', weight: 1 }];
    }
    const { profile } = f;
    const spread = (expected ? 0.55 : plan.airborne ? 1.3 : 1) * (0.012 + 0.05 * (1 - profile.catching) + 0.0018 * Math.max(0, plan.ballSpeed - 12)
      + 0.026 * plan.stretch ** 2 + (plan.kind === 'dive' ? 0.012 : 0) + (rate > 1.3 ? 0.012 : 0));
    // misjudgement is across the ball's path; along it only changes the timing by a hair
    const h = Math.hypot(ballVel.x, ballVel.z) || 1;
    const across = gauss(rng) * spread;
    const up = gauss(rng) * spread;
    const { point } = plan;
    f.move = {
      clips, time: Math.max(0, CONTACT_TIME - left * rate), rate, dir, distance: plan.kind === 'dive' ? plan.dive!.distance : 0,
      running: clamp((f.vx * dir.x + f.vz * dir.z) / profile.speed, 0, 1), lift: plan.dive?.lift ?? 0,
      aim: { x: point.x + (ballVel.z / h) * across, y: Math.max(0.045, point.y + up), z: point.z - (ballVel.x / h) * across },
      offset: { x: 0, y: 0, z: 0 }, settled: false,
    };
    this.set(f, plan.kind);
  }

  /** Throw to a heading. Straight out of a pick-up when the ball was just gathered off the ground. */
  throw(f: Fielder, rate: number): void {
    const m = f.move;
    const scooped = f.action === 'hold' && m?.clips[0].clip === 'collect_ground_ball' && m.time < CONTACT_TIME + 0.12;
    f.move = {
      clips: [{ clip: scooped ? 'pickup_and_throw' : 'throw_overarm', weight: 1 }], time: scooped ? m!.time : 0, rate,
      // dir is the pace he still carries
      dir: { x: f.vx, z: f.vz }, distance: 0, running: 0, lift: 0, aim: null, offset: m?.offset ?? { x: 0, y: 0, z: 0 }, settled: true,
    };
    this.set(f, 'throw');
  }

  releaseTime(f: Fielder): number { return f.move ? clipData(f.move.clips[0].clip).release ?? 0 : 0; }

  /** Plays the current clip on by dt, moving the body by the ground it covers. */
  play(f: Fielder, dt: number, timeLeft: number): void {
    const m = f.move!;
    const was = m.time;
    const { clip } = m.clips[0];
    m.time = Math.min(clipSeconds(clip), was + dt * m.rate);
    if (clip === 'dive_left' || clip === 'dive_right') {
      // out of a run he carries his speed into the dive; from a standstill he has to push off
      const share = (t: number) => t <= CONTACT_TIME
        ? m.distance * (m.running * (t / CONTACT_TIME) + (1 - m.running) * (travelled(clip, t) / DIVE_TRAVEL))
        : m.distance + (travelled(clip, t) - DIVE_TRAVEL) * clamp(m.distance / DIVE_TRAVEL, 0.5, 1);
      const step = share(m.time) - share(was);
      f.vx = (m.dir.x * step) / dt;
      f.vz = (m.dir.z * step) / dt;
      this.slide(f, m.dir.x * step, m.dir.z * step);
    } else if (clipData(clip).travel) {
      const step = travelled(clip, m.time) - travelled(clip, was);
      const d = this.forward(f);
      const left = Math.exp(-f.since * 7);
      f.vx = (d.x * step) / dt + m.dir.x * left;
      f.vz = (d.z * step) / dt + m.dir.z * left;
      this.slide(f, f.vx * dt, f.vz * dt);
    }
    if (m.aim && !m.settled) this.aim(f, m, timeLeft);
  }

  private slide(f: Fielder, dx: number, dz: number): void {
    const p = insideRope({ x: f.x + dx, z: f.z + dz });
    f.x = p.x;
    f.z = p.z;
  }

  /** Works out how far the arms must depart from the clip to be at the aiming point on time. */
  private aim(f: Fielder, m: FielderMove, timeLeft: number): void {
    const t = Math.max(0, timeLeft);
    let px = f.x + f.vx * t;
    let pz = f.z + f.vz * t;
    if (f.action === 'dive') {
      const { clip } = m.clips[0];
      const done = m.distance * (m.running * (m.time / CONTACT_TIME) + (1 - m.running) * (travelled(clip, m.time) / DIVE_TRAVEL));
      const rest = m.time < CONTACT_TIME ? m.distance - done : 0;
      px = f.x + m.dir.x * rest;
      pz = f.z + m.dir.z * rest;
    }
    const at = this.palms(f, m.clips, CONTACT_TIME, px, pz);
    const c = { x: (at.left.x + at.right.x) / 2, y: (at.left.y + at.right.y) / 2 + m.lift, z: (at.left.z + at.right.z) / 2 };
    const o = { x: m.aim!.x - c.x, y: m.aim!.y - c.y, z: m.aim!.z - c.z };
    const far = Math.hypot(o.x, o.y, o.z);
    const k = far > f.profile.reach ? f.profile.reach / far : 1;
    m.offset = { x: o.x * k, y: o.y * k, z: o.z * k };
  }

  private palms(f: Fielder, clips: FielderMove['clips'], t: number, x: number, z: number): { left: Vec3; right: Vec3 } {
    const fwd = this.forward(f);
    const lft = this.left(f);
    const one = (k: 'l' | 'r'): Vec3 => {
      let a = 0, b = 0, c = 0, sum = 0;
      for (const { clip, weight } of clips) {
        const h = clipData(clip)[k];
        a += sample(h, t, 0) * weight;
        b += sample(h, t, 1) * weight;
        c += sample(h, t, 2) * weight;
        sum += weight;
      }
      a /= sum; b /= sum; c /= sum;
      return { x: x + lft.x * a + fwd.x * c, y: b, z: z + lft.z * a + fwd.z * c };
    };
    return { left: one('l'), right: one('r') };
  }

  /** How much of the reaching correction is in the arms at this moment, and how high he has jumped. */
  static envelope(m: FielderMove): { arms: number; lift: number } {
    const t = m.time;
    return {
      arms: t <= CONTACT_TIME ? smooth(t / CONTACT_TIME) : 1 - smooth((t - CONTACT_TIME) / 0.35),
      lift: m.lift * (t <= CONTACT_TIME ? smooth((t - 0.12) / (CONTACT_TIME - 0.12)) : Math.max(0, 1 - ((t - CONTACT_TIME) / 0.36) ** 2)),
    };
  }

  /** Puts the palms where the clip, the jump and the reach have them now. */
  pose(f: Fielder): void {
    const m = f.move;
    if (!m) { // walking with it: hands at his sides
      const [w, l] = [this.forward(f), this.left(f)];
      const at = (k: number): Vec3 => ({ x: f.x + l.x * k + w.x * 0.08, y: 0.82, z: f.z + l.z * k + w.z * 0.08 });
      f.hands = { left: at(0.27), right: at(-0.27) };
      return;
    }
    const h = this.palms(f, m.clips, m.time, f.x, f.z);
    const { arms, lift } = FielderAI.envelope(m);
    for (const p of [h.left, h.right]) {
      p.x += m.offset.x * arms;
      p.y = Math.max(0.03, p.y + m.offset.y * arms + lift);
      p.z += m.offset.z * arms;
    }
    f.hands = h;
  }

  /** Where a ball he is holding sits: between the palms, then in the throwing hand. */
  ballInHand(f: Fielder): Vec3 {
    const c = handsCentre(f);
    if (!f.move) return { ...f.hands.right };
    if (f.action !== 'throw' || !f.move) return c;
    const release = this.releaseTime(f);
    const k = smooth((f.move.time - (release - 34 / HAND_FPS)) / 0.16);
    const r = f.hands.right;
    return { x: c.x + (r.x - c.x) * k, y: c.y + (r.y - c.y) * k, z: c.z + (r.z - c.z) * k };
  }
}
