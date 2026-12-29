import { FIELDER_SPOTS, PITCH } from '../constants/game.js';
import { clamp } from './bat.js';
import type { PathPoint } from './ball.js';

export type FielderRole = 'field' | 'keeper' | 'bowler';
export type FielderState = 'idle' | 'chase' | 'hold' | 'throw';

export interface Fielder {
  name: string;
  role: FielderRole;
  home: { x: number; z: number };
  x: number;
  z: number;
  state: FielderState;
  target: { x: number; z: number } | null;
  /** Current running speed, m/s. */
  speed: number;
  /** Match time before which this fielder cannot react. */
  readyAt: number;
}

export interface Interception {
  fielder: number;
  /** Seconds from the start of the predicted path. */
  t: number;
  point: PathPoint;
  /** 0 is a stroll, 1 is a full stretch. */
  stretch: number;
  airborne: boolean;
}

export const FIELDING = {
  RUN_SPEED: 6.6, ACCEL: 6, REACTION: 0.36, REACH: 0.75, DIVE: 1.15, HIGH: 2.35, KEEPER_HIGH: 2.8,
  GATHER: 0.55, THROW_SPEED: 27, BREAK_STUMPS: 0.35,
} as const;

export const KEEPER = FIELDER_SPOTS.length;
export const BOWLER = KEEPER + 1;

/** Nine fielders, the keeper and the bowler: eleven players. */
export function createField(): Fielder[] {
  const make = (name: string, role: FielderRole, x: number, z: number): Fielder => ({
    name, role, home: { x, z }, x, z, state: 'idle', target: null, speed: 0, readyAt: 0,
  });
  return [
    ...FIELDER_SPOTS.map((f) => make(f.name, 'field', f.x, f.z)),
    make('Wicketkeeper', 'keeper', 0.3, PITCH.STRIKER_STUMPS_Z + 3.2),
    make('Bowler', 'bowler', 0.2, -6.6),
  ];
}

const coverable = (seconds: number) => {
  if (seconds <= 0) return 0;
  const tv = FIELDING.RUN_SPEED / FIELDING.ACCEL;
  return seconds < tv ? 0.5 * FIELDING.ACCEL * seconds * seconds : FIELDING.RUN_SPEED * (seconds - tv / 2);
};

/** Earliest point on the ball's path that a fielder can get to. */
export function intercept(f: Fielder, index: number, path: PathPoint[], now: number): Interception | null {
  const wait = Math.max(0, f.readyAt - now);
  const firstBounce = path[0].bounces;
  for (let i = 0; i < path.length; i += 2) {
    const p = path[i];
    if (Math.hypot(p.x, p.z) >= PITCH.BOUNDARY_RADIUS) return null;
    if (p.y > (f.role === 'keeper' ? FIELDING.KEEPER_HIGH : FIELDING.HIGH)) continue;
    const d = Math.hypot(p.x - f.x, p.z - f.z);
    // the bowler is still falling away after the delivery and only takes what comes to hand
    const run = f.role === 'bowler' ? Math.min(0.3, coverable(p.t - wait)) : coverable(p.t - wait);
    const arms = f.role === 'bowler' ? 0.7 : p.t < wait * 0.5 ? 0.35 : FIELDING.DIVE;
    if (d > run + arms) continue;
    const comfortable = run + FIELDING.REACH * 0.6;
    return {
      fielder: index, t: p.t, point: p,
      stretch: clamp((d - comfortable * 0.7) / Math.max(0.2, run + arms - comfortable * 0.7), 0, 1),
      airborne: p.bounces === firstBounce && firstBounce === 0,
    };
  }
  return null;
}

/** Chance of holding a catch: falls with ball speed and with how far the fielder is stretching. */
export function catchChance(hit: Interception, role: FielderRole): number {
  const pace = 0.4 * clamp((hit.point.speed - (role === 'keeper' ? 20 : 16)) / 20, 0, 1);
  return clamp(0.97 - pace - 0.42 * hit.stretch ** 2, 0.08, 0.97);
}

/** Chance of stopping a ball along the ground cleanly. */
export function stopChance(hit: Interception): number {
  return clamp(0.99 - 0.3 * clamp((hit.point.speed - 17) / 14, 0, 1) - 0.3 * hit.stretch ** 3, 0.2, 0.99);
}

export function moveFielder(f: Fielder, dt: number): void {
  if (!f.target || f.state === 'hold' || f.state === 'throw') {
    f.speed = 0;
    return;
  }
  const dx = f.target.x - f.x;
  const dz = f.target.z - f.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.05) {
    f.speed = 0;
    return;
  }
  f.speed = Math.min(FIELDING.RUN_SPEED, f.speed + FIELDING.ACCEL * dt);
  const step = Math.min(d, f.speed * dt);
  f.x += (dx / d) * step;
  f.z += (dz / d) * step;
}
