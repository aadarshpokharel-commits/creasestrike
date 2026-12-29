import { PITCH } from '../constants/game.js';

export interface GroundPoint { x: number; z: number }

/** The patch of grass a fielder looks after. Neighbouring zones overlap so that nothing falls between two players. */
export class FieldingZone {
  constructor(readonly centre: GroundPoint, readonly radius: number) {}

  contains(p: GroundPoint): boolean { return this.outside(p) === 0; }

  /** Metres outside the zone, 0 inside it. */
  outside(p: GroundPoint): number {
    return Math.max(0, Math.hypot(p.x - this.centre.x, p.z - this.centre.z) - this.radius);
  }

  /** The nearest place to p that is still in this zone and inside the rope. */
  clamp(p: GroundPoint, margin = 1.5): GroundPoint {
    const dx = p.x - this.centre.x;
    const dz = p.z - this.centre.z;
    const k = Math.min(1, this.radius / Math.max(1e-6, Math.hypot(dx, dz)));
    return insideRope({ x: this.centre.x + dx * k, z: this.centre.z + dz * k }, margin);
  }
}

export function insideRope(p: GroundPoint, margin = 0.6): GroundPoint {
  const k = Math.min(1, (PITCH.BOUNDARY_RADIUS - margin) / Math.max(1e-6, Math.hypot(p.x, p.z)));
  return { x: p.x * k, z: p.z * k };
}
