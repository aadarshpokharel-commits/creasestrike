import { PITCH } from '../constants/game.js';
import type { PathPoint } from './ball.js';
import { clamp } from './bat.js';
import { FIELDING, type ActionClip, type Fielder, type Interception } from './field.js';
import { HAND_CLIPS, HAND_FPS } from './fielderHands.js';

/** Every collecting and catching clip brings the hands to the ball at this time, so they can be blended. */
export const CONTACT_TIME = HAND_CLIPS.collect_ground_ball.contact;

const FRAME = Math.round(CONTACT_TIME * HAND_FPS);
/** Middle of the two palms at contact: [left, up, forward]. */
const grab = (clip: ActionClip) => HAND_CLIPS[clip].l[FRAME].map((v, i) => (v + HAND_CLIPS[clip].r[FRAME][i]) / 2);
const LADDER = (['collect_ground_ball', 'catch_low', 'catch_chest', 'catch_high'] as const).map((clip) => ({ clip, at: grab(clip) }));
const DIVE = grab('dive_left');
/** Ground a dive covers between take-off and contact. */
export const DIVE_TRAVEL = HAND_CLIPS.dive_left.travel[FRAME];
const HIGHEST = LADDER[3].at[1];
const JUMP = 0.22;

/** Clips to blend so that the hands arrive at height y, and where that puts them in front of the feet. */
export function clipsForHeight(y: number): { clips: Interception['clips']; hand: number[]; lift: number } {
  const lift = clamp(y - HIGHEST - 0.12, 0, JUMP);
  if (y <= LADDER[0].at[1] + 0.08) return { clips: [{ clip: LADDER[0].clip, weight: 1 }], hand: LADDER[0].at, lift: 0 };
  let i = 0;
  while (i < LADDER.length - 2 && y > LADDER[i + 1].at[1]) i++;
  const [a, b] = [LADDER[i], LADDER[i + 1]];
  const k = clamp((y - a.at[1]) / (b.at[1] - a.at[1]), 0, 1);
  return {
    clips: [{ clip: a.clip, weight: 1 - k }, { clip: b.clip, weight: k }].filter((c) => c.weight > 0.02),
    hand: a.at.map((v, n) => v + (b.at[n] - v) * k), lift,
  };
}

/** Seconds to cover d metres from speed v0, passing the end at vEnd. */
export function runTime(d: number, v0: number, top: number, accel: number, vEnd: number): number {
  if (d <= 0) return 0;
  const brake = FIELDING.BRAKE;
  const end = Math.min(vEnd, top);
  const peak = Math.sqrt((2 * accel * brake * d + brake * v0 * v0 + accel * end * end) / (accel + brake));
  if (peak <= Math.max(v0, end)) { // no room to slow down, or still speeding up at the end
    if (v0 >= end) return d / Math.max(0.5, (v0 + end) / 2);
    const v = Math.min(top, Math.sqrt(v0 * v0 + 2 * accel * d));
    return (v - v0) / accel + Math.max(0, d - (v * v - v0 * v0) / (2 * accel)) / v;
  }
  if (peak <= top) return (peak - v0) / accel + (peak - end) / brake;
  const ramp = (top * top - v0 * v0) / (2 * accel) + (top * top - end * end) / (2 * brake);
  return (top - v0) / accel + (top - end) / brake + (d - ramp) / top;
}

/** Metres covered in t seconds, running flat out. */
export function runDistance(t: number, v0: number, top: number, accel: number): number {
  if (t <= 0) return 0;
  const ramp = Math.max(0, (top - v0) / accel);
  return t < ramp ? v0 * t + 0.5 * accel * t * t : v0 * ramp + 0.5 * accel * ramp * ramp + top * (t - ramp);
}

export interface InterceptQuery {
  fielder: Fielder;
  index: number;
  path: PathPoint[];
  /** Match time now, and at the first point of the path. */
  now: number;
  pathStart: number;
  /** A ball that has not bounced since the bat: catching it is out. */
  catchable: boolean;
  /** Ignore the path before this match time. */
  notBefore?: number;
  /** The bowler has just let go and is off balance, so he only takes what comes to him. */
  rooted?: boolean;
}

/**
 * Works out where a fielder should meet the ball.
 *
 * It walks along the predicted path and asks of each point: can he be standing where his hands would reach it,
 * in time? Failing that, can he dive to it? The best answer is the earliest one that is not a desperate stretch.
 */
export class BallInterceptionSystem {
  solve(q: InterceptQuery): Interception | null {
    const { fielder: f, path, now, pathStart } = q;
    const p = f.profile;
    const wait = Math.max(0, f.readyAt - now);
    let best: Interception | null = null;
    for (let i = 0; i < path.length - 1; i += 3) {
      const b = path[i];
      const at = pathStart + b.t;
      if (at <= now + 0.02 || at < (q.notBefore ?? 0)) continue;
      if (Math.hypot(b.x, b.z) >= PITCH.BOUNDARY_RADIUS - 0.05) break;
      if (best && at > best.at + 2.5) break;
      if (b.y > HIGHEST + JUMP + p.reach) continue;
      const time = at - now;
      const n = path[i + 1];
      const vx = (n.x - b.x) / (n.t - b.t);
      const vz = (n.z - b.z) / (n.t - b.t);
      const pace = Math.hypot(vx, vz);
      const dx = b.x - f.x;
      const dz = b.z - f.z;
      const d = Math.hypot(dx, dz);
      // a quick reject: nobody covers more ground than this
      if (d > p.speed * time + 3.2) continue;
      const airborne = q.catchable && b.bounces === 0;
      const chasing = pace > 0.3 && d > 1 && (dx * vx + dz * vz) / (d * pace) > 0.35;
      const face = chasing ? Math.atan2(dx, dz) : pace > 0.3 ? Math.atan2(-vx, -vz) : d > 0.3 ? Math.atan2(dx, dz) : f.facing;
      const { clips, hand, lift } = clipsForHeight(b.y);
      const stand = { x: b.x - Math.sin(face) * hand[2], z: b.z - Math.cos(face) * hand[2] };
      const run = Math.hypot(stand.x - f.x, stand.z - f.z);
      const slack = p.reach * (f.role === 'field' ? 0.5 : 0.85);
      const toward = run > 0.05 ? Math.max(0, (f.vx * (stand.x - f.x) + f.vz * (stand.z - f.z)) / run) : 0;
      const onGround = clips[0].clip === 'collect_ground_ball' && clips[0].weight > 0.6;
      // the lower he has to bend, the slower he must be going; only a ball at chest height can be taken at a sprint
      const endPace = onGround ? FIELDING.GATHER_PACE : Math.max(FIELDING.GATHER_PACE, p.speed * clamp((b.y - 0.15) / 0.95, 0, 1));
      // already moving too fast to pull up there
      const overrun = (toward * toward - endPace * endPace) / (2 * FIELDING.BRAKE) > run + slack;
      const need = wait + runTime(run - slack, toward, p.speed, p.acceleration, endPace);
      const value = airborne ? -1.6 : 0; // a catch is worth waiting or diving for
      if (!overrun && time >= Math.max(need, FIELDING.HURRY * 0.5 + wait * 0.6) && !(q.rooted && run > slack + 0.35)) {
        const stretch = clamp((need / time - 0.45) / 0.55, 0, 1);
        const awkward = airborne ? Math.abs(b.y - 1.35) * 0.3 : Math.max(0, b.y - 0.25) * 0.35;
        const cost = at + value + 0.4 * stretch * stretch + awkward;
        if (!best || cost < best.cost) {
          best = { fielder: q.index, kind: onGround ? 'collect' : 'catch', at, point: { x: b.x, y: b.y, z: b.z }, ballSpeed: b.speed, airborne, stand, face, clips, endPace, stretch, cost, dive: lift > 0 ? { x: 0, z: 0, distance: 0, lift } : undefined };
        }
        continue;
      }
      if (f.role !== 'field' || b.y > 1.2 || d < DIVE[0] + 0.35 || time < wait + CONTACT_TIME * 0.75) continue;
      const dirx = dx / d;
      const dirz = dz / d;
      const v0 = Math.max(0, f.vx * dirx + f.vz * dirz);
      const before = runDistance(time - wait - CONTACT_TIME, v0, p.speed, p.acceleration);
      const pushed = Math.min(p.speed, v0 + p.acceleration * Math.max(0, time - wait - CONTACT_TIME)) / p.speed;
      const distance = Math.max(0.35, d - DIVE[0] - before);
      const most = DIVE_TRAVEL * (0.95 + 0.45 * pushed);
      if (distance > most) continue;
      // side-on to the dive, whichever way round lets him watch the ball
      const side = -(vx * dirz - vz * dirx) >= 0 ? 1 : -1;
      const fx = dirz * side;
      const fz = -dirx * side;
      const cost = at + value + 0.95 + 0.4 * (distance / most);
      if (best && cost >= best.cost) continue;
      const covered = DIVE[0] + distance;
      best = {
        fielder: q.index, kind: 'dive', at, point: { x: b.x, y: b.y, z: b.z }, ballSpeed: b.speed, airborne,
        stand: { x: b.x - dirx * covered - fx * DIVE[2], z: b.z - dirz * covered - fz * DIVE[2] },
        face: Math.atan2(fx, fz), clips: [{ clip: 'dive_left', weight: 1 }], endPace: p.speed,
        dive: { x: dirx, z: dirz, distance, lift: clamp(b.y - DIVE[1] - 0.05, 0, 0.85) },
        stretch: clamp(distance / most, 0, 1), cost,
      };
    }
    return best;
  }
}
