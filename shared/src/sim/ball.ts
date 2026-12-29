import { PHYSICS, PITCH } from '../constants/game.js';
import type { Vec3 } from '../types/game.js';

/** Seconds per simulation step. Prediction uses the same step, so it agrees exactly with what then happens. */
export const STEP = 1 / 240;

export interface BallState { pos: Vec3; vel: Vec3; bounces: number }
export interface PathPoint extends Vec3 { t: number; speed: number; bounces: number }

export const copyBall = (b: BallState): BallState => ({ pos: { ...b.pos }, vel: { ...b.vel }, bounces: b.bounces });

/** Advances a ball that nobody is touching: gravity, air drag, bounce and rolling friction. */
export function stepBall(b: BallState, dt: number): void {
  const { pos, vel } = b;
  const r = PITCH.BALL_RADIUS;
  if (pos.y > r || vel.y !== 0) {
    const drag = PHYSICS.AIR_DRAG * Math.hypot(vel.x, vel.y, vel.z);
    vel.x -= vel.x * drag * dt;
    vel.y -= (PHYSICS.GRAVITY + vel.y * drag) * dt;
    vel.z -= vel.z * drag * dt;
  } else {
    const h = Math.hypot(vel.x, vel.z);
    const k = h > 0.05 ? Math.max(0, h - PHYSICS.OUTFIELD_FRICTION * dt) / h : 0;
    vel.x *= k;
    vel.z *= k;
    vel.y = 0;
  }
  pos.x += vel.x * dt;
  pos.y += vel.y * dt;
  pos.z += vel.z * dt;
  if (pos.y > r) return;
  pos.y = r;
  if (vel.y < -0.75) {
    b.bounces++;
    vel.y *= -(b.bounces === 1 ? PHYSICS.OUTFIELD_RESTITUTION : 0.34);
    vel.x *= 0.89;
    vel.z *= 0.89;
  } else {
    if (b.bounces === 0) b.bounces = 1; // rolling along the ground counts as having pitched
    vel.y = 0;
  }
}

/** Where the ball will go if nobody stops it. Fielders use this to judge where to run. */
export function predictPath(from: BallState, seconds = 12): PathPoint[] {
  const b = copyBall(from);
  const out: PathPoint[] = [{ ...b.pos, t: 0, speed: Math.hypot(b.vel.x, b.vel.y, b.vel.z), bounces: b.bounces }];
  for (let i = 1; i * STEP <= seconds; i++) {
    stepBall(b, STEP);
    if (i % 2) continue;
    const t = i * STEP;
    const speed = Math.hypot(b.vel.x, b.vel.y, b.vel.z);
    out.push({ ...b.pos, t, speed, bounces: b.bounces });
    if (Math.hypot(b.pos.x, b.pos.z) > PITCH.BOUNDARY_RADIUS + 60) break;
  }
  return out;
}
