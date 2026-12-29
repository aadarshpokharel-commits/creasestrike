import { PITCH } from '../constants/game.js';
import type { Vec3 } from '../types/game.js';
import type { Fielder } from './field.js';

/** Radius of the bowl made by the hands, and how far from its middle a ball can land and still stick, metres. */
export const HANDS = { BOWL: 0.085, HOLD: 0.092 } as const;

export interface HandContact {
  /** The ball settled in the palms rather than hitting fingers or heels of the hands. */
  clean: boolean;
  /** How far from the middle of the hands the ball was heading, metres. */
  offset: number;
  /** From the hands to the ball at the moment of contact, unit length. */
  normal: Vec3;
}

const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;

export const handsCentre = (f: Fielder): Vec3 => ({
  x: (f.hands.left.x + f.hands.right.x) / 2, y: (f.hands.left.y + f.hands.right.y) / 2, z: (f.hands.left.z + f.hands.right.z) / 2,
});

/**
 * Collision between a moving ball and a fielder's moving hands. The hands are where the animation puts them;
 * nothing else about the fielder can take the ball.
 */
export class CatchDetectionSystem {
  /** Sweeps ball and hands over one step, so a fast ball cannot pass through between frames. */
  test(ballWas: Vec3, ball: Vec3, handsWas: Vec3, hands: Vec3): HandContact | null {
    const a = sub(ballWas, handsWas);
    const travel = sub(sub(ball, hands), a);
    const size = HANDS.BOWL + PITCH.BALL_RADIUS;
    const len2 = dot(travel, travel);
    const k = len2 > 1e-12 ? Math.min(1, Math.max(0, -dot(a, travel) / len2)) : 0;
    const near = { x: a.x + travel.x * k, y: a.y + travel.y * k, z: a.z + travel.z * k };
    const gap = Math.sqrt(dot(near, near));
    if (gap > size) return null;
    // carry the line of approach on to find how squarely it would have hit
    const along = len2 > 1e-12 ? dot(a, travel) / len2 : 0;
    const miss = len2 > 1e-12 ? { x: a.x - travel.x * along, y: a.y - travel.y * along, z: a.z - travel.z * along } : a;
    const offset = Math.sqrt(dot(miss, miss));
    const n = gap > 1e-6 ? { x: near.x / gap, y: near.y / gap, z: near.z / gap } : { x: 0, y: 1, z: 0 };
    return { clean: offset <= HANDS.HOLD, offset, normal: n };
  }

  /** The ball comes off the hands, losing most of its pace. */
  spill(vel: Vec3, contact: HandContact): Vec3 {
    const speed = Math.hypot(vel.x, vel.y, vel.z);
    const { normal: n } = contact;
    return { x: vel.x * 0.28 + n.x * speed * 0.16, y: Math.max(0.4, vel.y * 0.15 + Math.abs(n.y) * speed * 0.1), z: vel.z * 0.28 + n.z * speed * 0.16 };
  }
}
