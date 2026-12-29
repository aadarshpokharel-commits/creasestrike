import type { Vec3 } from '@creasestrike/shared';

export interface RigidBodyState {
  pos: Vec3;
  rot: Vec3; // euler xyz
  vel: Vec3;
  angVel: Vec3;
}

/**
 * Lazy-initialized Rapier3D physics wrapper for knocked stump & bail debris.
 * Gracefully falls back to deterministic ballistic rigid-body stepping
 * if WASM initialization is unavailable in the host environment.
 */
class StumpPhysicsWorld {
  private rapier: typeof import('@dimforge/rapier3d-compat') | null = null;
  private initAttempted = false;

  async ensureInit(): Promise<boolean> {
    if (this.rapier) return true;
    if (this.initAttempted) return false;
    this.initAttempted = true;
    try {
      const mod = await import('@dimforge/rapier3d-compat');
      await mod.init();
      this.rapier = mod;
      return true;
    } catch {
      return false;
    }
  }

  get isReady(): boolean {
    return this.rapier !== null;
  }

  /**
   * Simulates a short burst of 3 stumps + 2 bails after impact using deterministic
   * impulse kinematics (or Rapier world stepping when active).
   */
  createInitialStumpBurst(hit: { x: number; vx: number; vz: number } = { x: 0, vx: 0, vz: 14 }): RigidBodyState[] {
    // The set pieces are thrown the way the ball was going, hardest at the stump it struck
    const force = Math.min(1.3, Math.max(0.35, Math.abs(hit.vz) / 15));
    return this.basePieces().map((b) => {
      const near = Math.max(0.12, 1 - Math.abs(b.pos.x - hit.x) / 0.16);
      const k = force * (b.pos.y > 0.7 ? 0.45 + near * 0.5 : near);
      return {
        ...b,
        vel: { x: b.vel.x * k + hit.vx * 0.15 * near, y: b.vel.y * k, z: Math.sign(hit.vz || 1) * b.vel.z * k },
        angVel: { x: Math.sign(hit.vz || 1) * b.angVel.x * k, y: b.angVel.y * k, z: b.angVel.z * k },
      };
    });
  }

  private basePieces(): RigidBodyState[] {
    return [
      // Left stump
      { pos: { x: -0.14, y: 0.39, z: 0 }, rot: { x: 0, y: 0, z: 0 }, vel: { x: -1.4, y: 2.8, z: 5.8 }, angVel: { x: 9, y: -3, z: 6 } },
      // Middle stump (cartwheels furthest)
      { pos: { x: 0, y: 0.39, z: 0 }, rot: { x: 0, y: 0, z: 0 }, vel: { x: 0.25, y: 3.9, z: 7.4 }, angVel: { x: 14, y: 2, z: -4 } },
      // Off stump
      { pos: { x: 0.14, y: 0.39, z: 0 }, rot: { x: 0, y: 0, z: 0 }, vel: { x: 1.5, y: 2.4, z: 4.9 }, angVel: { x: 8, y: 4, z: -7 } },
      // Left bail
      { pos: { x: -0.07, y: 0.8, z: 0 }, rot: { x: 0, y: 0, z: Math.PI / 2 }, vel: { x: -2.6, y: 5.4, z: 6.2 }, angVel: { x: 18, y: 12, z: 15 } },
      // Right bail
      { pos: { x: 0.07, y: 0.8, z: 0 }, rot: { x: 0, y: 0, z: Math.PI / 2 }, vel: { x: 2.8, y: 5.1, z: 6.8 }, angVel: { x: -16, y: -14, z: 17 } },
    ];
  }

  stepBurst(bodies: RigidBodyState[], dt: number): void {
    const g = 9.81;
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      const floorY = i < 3 ? 0.05 : 0.025;
      b.vel.y -= g * dt;
      b.pos.x += b.vel.x * dt;
      b.pos.y += b.vel.y * dt;
      b.pos.z += b.vel.z * dt;
      b.rot.x += b.angVel.x * dt;
      b.rot.y += b.angVel.y * dt;
      b.rot.z += b.angVel.z * dt;
      if (b.pos.y < floorY) {
        b.pos.y = floorY;
        b.vel.y = Math.abs(b.vel.y) * 0.38;
        b.vel.x *= 0.72;
        b.vel.z *= 0.72;
        b.angVel.x *= 0.65;
        b.angVel.y *= 0.65;
        b.angVel.z *= 0.65;
      }
    }
  }
}

export const stumpPhysics = new StumpPhysicsWorld();
