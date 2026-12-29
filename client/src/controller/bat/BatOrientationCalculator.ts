import type { CalibrationProfile, Triple } from '@creasestrike/shared';
import { DEG, angleBetween, clamp, cross, dot, len, rotate } from '../math';
import type { FusedSample } from '../fusion/SensorFusionEngine';
import type { BatState } from '../types';

/** The bat may be this far from the ready position and still be used to check its heading, degrees. */
const NEAR_STANCE = 24;

/**
 * Turns the phone's attitude into the bat's: where the blade points, where it faces and how it is moving, as seen
 * by a player looking at the screen.
 */
export class BatOrientationCalculator {
  readonly state: BatState = {
    t: 0, dt: 0, toe: [0, -1, 0], face: [0, 0, -1], dir: [0, 0, -1], axis: [1, 0, 0], speed: 0, twist: 0, accel: 0, still: false, gap: true,
  };
  /** World heading of the screen, radians. Unknown until the player has stood in their stance. */
  private heading: number | null = null;
  private w: Triple = [0, 0, 0];
  private tmp: Triple = [0, 0, 0];
  private vel: Triple = [0, 0, 0];

  constructor(public profile: CalibrationProfile, heading: number | null = null) {
    this.heading = heading;
  }

  get ready(): boolean { return this.heading !== null; }

  update(f: FusedSample): BatState {
    const { state, profile, w, vel } = this;
    state.t = f.t;
    state.dt = f.dt;
    state.still = f.still;
    state.gap = f.gap;
    this.toPlayer(f, profile.toe, state.toe);
    this.toPlayer(f, profile.face, state.face);
    if (f.still) this.checkHeading(f);

    this.toPlayer(f, f.gyro, w);
    const along = dot(w, state.toe);
    state.twist = along * DEG;
    cross(w, state.toe, vel);
    const v = len(vel);
    state.speed = v * DEG;
    if (v > 1e-6) {
      for (let i = 0; i < 3; i++) {
        state.dir[i] = vel[i] / v;
        state.axis[i] = (w[i] - state.toe[i] * along) / v;
      }
    }
    state.accel = len(f.linear);
    return state;
  }

  /** World axes have z up and an arbitrary heading. The player's have x right, y up, z back from the screen. */
  private toPlayer(f: FusedSample, v: Triple, out: Triple): void {
    rotate(f.q, v, this.tmp);
    const h = this.heading ?? 0;
    const c = Math.cos(h);
    const s = Math.sin(h);
    const [x, y, z] = this.tmp;
    out[0] = x * s - y * c;
    out[1] = z;
    out[2] = -(x * c + y * s);
  }

  /** No compass is used, so the heading slowly drifts. Each time the player settles in their stance it is put right. */
  private checkHeading(f: FusedSample): void {
    const { state, profile } = this;
    const tilt = Math.abs(Math.asin(clamp(state.toe[1], -1, 1)) - Math.asin(clamp(profile.stanceToe[1], -1, 1))) * DEG;
    if (tilt > NEAR_STANCE) return;
    // The face tells the heading when the bat hangs down, the blade tells it when the bat is raised
    const flat = (v: Triple) => Math.hypot(v[0], v[2]);
    const useFace = flat(profile.stanceFace) > flat(profile.stanceToe);
    const now = useFace ? state.face : state.toe;
    const then = useFace ? profile.stanceFace : profile.stanceToe;
    if (flat(now) < 0.4) return;
    let off = Math.atan2(now[0], -now[2]) - Math.atan2(then[0], -then[2]);
    off = Math.atan2(Math.sin(off), Math.cos(off));
    if (this.heading === null) this.heading = -off;
    else if (Math.abs(off) < 40 / DEG) this.heading -= off * Math.min(1, f.dt * 1.2);
    else return;
    this.toPlayer(f, profile.toe, state.toe);
    this.toPlayer(f, profile.face, state.face);
  }

  forgetHeading(): void { this.heading = null; }

  shiftHeading(rad: number): void { if (this.heading !== null) this.heading += rad; }

  /** How far the bat is from the ready position, degrees. */
  fromStance(): number { return angleBetween(this.state.toe, this.profile.stanceToe); }
}
