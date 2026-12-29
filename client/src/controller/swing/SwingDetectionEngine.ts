import type { CalibrationProfile, MotionSettings, Triple } from '@creasestrike/shared';
import { angleBetween, clamp, dot, turn, unit } from '../math';
import type { BatState, StrokeReading } from '../types';

export type SwingState =
  | 'IDLE' | 'READY' | 'BACKSWING' | 'SWING_START' | 'SWING_ACCELERATION' | 'CONTACT_WINDOW' | 'FOLLOW_THROUGH' | 'RECOVERY';

export interface SwingListener {
  /** A forward stroke has begun but is too young to read. */
  onNotice?(id: number, t: number): void;
  onStroke?(reading: StrokeReading): void;
  /** A stroke already announced came to nothing. */
  onCancel?(id: number, reason: string): void;
  onState?(state: SwingState, t: number): void;
}

/** Everything that decides what counts as a stroke. Speeds in degrees per second, times in ms. */
export interface SwingLimits {
  quiet: number;
  start: number;
  /** Peak speed of the softest block. */
  weak: number;
  /** Speed at which a stroke is certain enough to act on. */
  commit: number;
  weakTurn: number;
  commitTurn: number;
}

export function swingLimits(p: Pick<CalibrationProfile, 'typicalPeakDps' | 'noiseDps'>, s: MotionSettings): SwingLimits {
  const noise = clamp(p.noiseDps, 1, 15);
  return {
    quiet: Math.max(38, noise * 4),
    start: Math.max(58, noise * 5.5),
    weak: Math.max(85 * s.gestureThreshold, noise * 7),
    commit: clamp((0.42 * p.typicalPeakDps) / s.swingSensitivity, 150, 430),
    weakTurn: 18 * s.gestureThreshold,
    commitTurn: 30 * s.gestureThreshold,
  };
}

interface Frame { t: number; speed: number; accel: number; toe: Triple; face: Triple; axis: Triple }
const FRAMES = 64;
/** A bat that takes longer than this to reach its best speed is being put down, not swung, ms. */
const LOWERING_MS = 340;
/** A movement that reversed sooner than this was half of a shake, ms. */
const SHAKE_LEG_MS = 150;
const blank = (): Frame => ({ t: 0, speed: 0, accel: 0, toe: [0, 0, 0], face: [0, 0, 0], axis: [0, 0, 0] });

/**
 * Follows the bat through a stroke. A swing turns the blade about one steady axis; a shake keeps reversing it and a
 * twist barely moves the blade at all. That, more than any speed, is what tells a stroke from an accident.
 */
export class SwingDetectionEngine {
  state: SwingState = 'IDLE';
  limits: SwingLimits;

  private frames: Frame[] = Array.from({ length: FRAMES }, blank);
  private head = -1;
  private count = 0;
  private id = 0;
  private revision = 0;
  private announced = false;
  private committedAt = 0;
  private quietFor = 0;
  private startT = 0;
  private startToe: Triple = [0, -1, 0];
  private meanAxis: Triple = [1, 0, 0];
  private hasAxis = false;
  private peak = 0;
  private peakAt = -1;
  private turned = 0;
  private maxAccel = 0;
  private reversals: number[] = [0, 0, 0, 0];
  private reversalCount = 0;
  /** When the present movement began, and how long the one it reversed had lasted. */
  private legFrom = 0;
  private lastLeg = Infinity;
  private strokeEnd = -1e9;
  private lastPeak = 0;
  private weakSent = false;
  private lockUntil = 0;
  private rise: number;

  constructor(private profile: CalibrationProfile, private settings: MotionSettings, private listener: SwingListener = {}) {
    this.limits = swingLimits(profile, settings);
    this.rise = profile.riseMs;
  }

  configure(profile: CalibrationProfile, settings: MotionSettings): void {
    this.profile = profile;
    this.settings = settings;
    this.limits = swingLimits(profile, settings);
    this.rise = profile.riseMs;
  }

  reset(): void {
    this.drop('reset');
    this.go('IDLE', 0);
    this.quietFor = 0;
    this.count = 0;
  }

  feed(b: BatState): void {
    const { limits } = this;
    if (b.gap) {
      // Never join a swing across missing readings
      this.drop('readings lost');
      this.count = 0;
      this.quietFor = 0;
      this.go('IDLE', b.t);
      return;
    }
    this.record(b);
    this.quietFor = b.speed < limits.quiet ? this.quietFor + b.dt * 1000 : 0;
    const moving = b.speed > limits.start;
    const back = goingBack(b) || this.liftingAside(b);
    if (moving) this.followAxis(b);

    if (this.shaking(b.t)) {
      this.drop('shaking');
      this.lockUntil = b.t + 250;
      this.go('IDLE', b.t);
      return;
    }

    switch (this.state) {
      case 'IDLE':
        if (this.quietFor > 140 && b.t >= this.lockUntil) this.go('READY', b.t);
        break;
      case 'READY':
        if (!moving) break;
        this.begin(b);
        this.go(goingBack(b) || this.liftingAside(b) ? 'BACKSWING' : 'SWING_START', b.t);
        break;
      case 'BACKSWING':
        // Holding the bat up is still ready; the stroke starts when the blade turns round
        if (!moving) for (let i = 0; i < 3; i++) this.startToe[i] = b.toe[i]; // the lift is over; what follows starts from here
        if (this.quietFor > 140) this.go('READY', b.t);
        else if (moving && !back) {
          this.begin(b);
          this.go('SWING_START', b.t);
        }
        break;
      case 'SWING_START':
        if (back && moving) {
          this.drop('went back');
          this.go('BACKSWING', b.t);
          break;
        }
        this.track(b);
        if (!this.announced && this.turned > 7 && this.peak > limits.weak) {
          this.announced = true;
          this.listener.onNotice?.(this.id, b.t);
        }
        if (b.speed > limits.commit && this.turned > limits.commitTurn) {
          this.commit(b);
          break;
        }
        this.settleWeak(b);
        break;
      case 'SWING_ACCELERATION':
      case 'CONTACT_WINDOW':
        this.track(b);
        if (b.speed > limits.commit * 1.15) this.go('CONTACT_WINDOW', b.t);
        if (this.pastPeak(b, 0.97, 18)) this.finish(b);
        else if (b.t - this.committedAt > 420) this.finish(b);
        break;
      case 'FOLLOW_THROUGH': {
        this.track(b);
        // Arms first, wrists after: the true peak can come late in a full swing
        if (b.speed > this.lastPeak * 1.12 && b.t - this.strokeEnd < 170 && this.coherent(b)) {
          this.go('CONTACT_WINDOW', b.t);
          break;
        }
        if (b.speed < Math.max(limits.start, this.lastPeak * 0.25) || b.t - this.strokeEnd > 600) this.go('RECOVERY', b.t);
        break;
      }
      case 'RECOVERY':
        // Bringing the bat back is not a stroke, so wait for it to hang again or for the player to settle
        if (b.t - this.strokeEnd > 260 && (this.quietFor > 420 || (this.quietFor > 110 && b.toe[1] < -0.72))) this.go('READY', b.t);
        break;
    }
  }

  /** Taking the bat out sideways from where it hangs is how a cross-bat shot is set up, not a shot, unless it is fierce. */
  private liftingAside(b: BatState): boolean {
    const hung = this.state === 'READY' ? b.toe : this.startToe;
    return hung[1] < -0.72 && b.axis[0] < 0.62 && b.speed < this.profile.typicalPeakDps * 0.95;
  }

  // ---- one stroke ----

  private begin(b: BatState): void {
    this.id++;
    this.revision = 0;
    this.announced = false;
    this.weakSent = false;
    this.startT = b.t;
    for (let i = 0; i < 3; i++) this.startToe[i] = b.toe[i];
    this.peak = 0;
    this.peakAt = -1;
    this.turned = 0;
    this.maxAccel = 0;
  }

  private track(b: BatState): void {
    this.turned = Math.max(this.turned, angleBetween(this.startToe, b.toe));
    this.maxAccel = Math.max(this.maxAccel, b.accel);
    if (b.speed > this.peak) {
      this.peak = b.speed;
      this.peakAt = this.head;
    }
  }

  private commit(b: BatState): void {
    this.committedAt = b.t;
    this.go('SWING_ACCELERATION', b.t);
    // Carry the blade on along the same arc to where it should be fastest
    const left = this.rise;
    const peak = Math.max(b.speed * 1.2, Math.min(this.profile.typicalPeakDps, b.speed * 2.2));
    const deg = ((b.speed + peak) / 2) * (left / 1000);
    this.send(false, b.t + left, b.toe, b.face, b.axis, peak, deg);
  }

  private finish(b: BatState): void {
    const f = this.peakFrame();
    if (this.committedAt && this.revision === 1) {
      const rise = clamp(f.t - this.committedAt, 10, 160);
      this.rise += (rise - this.rise) * 0.25;
    }
    this.send(true, f.t, f.toe, f.face, f.axis, this.peak, 0);
    this.lastPeak = this.peak;
    this.strokeEnd = b.t;
    this.go('FOLLOW_THROUGH', b.t);
  }

  /** A soft push never gets quick enough to commit, so it is judged once it has clearly finished. */
  private settleWeak(b: BatState): void {
    const { limits } = this;
    const enough = this.peak > limits.weak && this.turned > limits.weakTurn;
    if (!this.weakSent) {
      if (enough && this.pastPeak(b, 0.8, 30)) {
        const f = this.peakFrame();
        if (f.t - this.startT > LOWERING_MS) {
          this.drop('only lowered');
          this.go('RECOVERY', b.t);
          return;
        }
        this.send(false, f.t, f.toe, f.face, f.axis, this.peak, 0);
        this.weakSent = true;
      } else if (this.quietFor > 60 || b.t - this.startT > 1400) {
        this.drop('too small');
        this.go('READY', b.t);
      }
      return;
    }
    const f = this.peakFrame();
    if (b.t - f.t > 85 && (b.speed < this.peak * 0.45 || b.t - f.t > 160)) {
      this.send(true, f.t, f.toe, f.face, f.axis, this.peak, 0);
      this.lastPeak = this.peak;
      this.strokeEnd = b.t;
      this.go('FOLLOW_THROUGH', b.t);
    }
  }

  private send(final: boolean, impactT: number, toe: Triple, face: Triple, axis: Triple, peak: number, ahead: number): void {
    const a = unit([axis[0], axis[1], axis[2]]);
    const at = turn(toe, a, ahead);
    const reading: StrokeReading = {
      id: this.id, revision: ++this.revision, final,
      startT: this.startT, impactT,
      toe: at, face: turn(face, a, ahead), axis: a,
      dir: [a[1] * at[2] - a[2] * at[1], a[2] * at[0] - a[0] * at[2], a[0] * at[1] - a[1] * at[0]],
      peakDps: peak, accel: this.maxAccel,
      rotationDeg: angleBetween(this.startToe, at),
      durationMs: impactT - this.startT,
    };
    this.announced = true;
    this.listener.onStroke?.(reading);
  }

  private drop(reason: string): void {
    const open = this.state === 'SWING_START' || this.state === 'SWING_ACCELERATION' || this.state === 'CONTACT_WINDOW';
    if (open && this.announced) this.listener.onCancel?.(this.id, reason);
    this.announced = false;
  }

  // ---- history ----

  private record(b: BatState): void {
    this.head = (this.head + 1) % FRAMES;
    this.count = Math.min(FRAMES, this.count + 1);
    const f = this.frames[this.head];
    f.t = b.t;
    f.speed = b.speed;
    f.accel = b.accel;
    for (let i = 0; i < 3; i++) { f.toe[i] = b.toe[i]; f.face[i] = b.face[i]; f.axis[i] = b.axis[i]; }
  }

  private pastPeak(b: BatState, share: number, ms: number): boolean {
    return this.peakAt >= 0 && b.speed < this.peak * share && b.t - this.frames[this.peakAt].t >= ms;
  }

  /** The fastest instant, found between readings, with the swing axis averaged over the readings round it. */
  private peakFrame(): Frame {
    const at = (i: number) => this.frames[(this.peakAt + i + FRAMES) % FRAMES];
    const mid = at(0);
    const out: Frame = { t: mid.t, speed: mid.speed, accel: mid.accel, toe: [...mid.toe], face: [...mid.face], axis: [0, 0, 0] };
    const after = this.peakAt !== this.head;
    for (let i = -2; i <= (after ? 1 : 0); i++) {
      const f = at(i);
      if (f.t < this.startT || Math.abs(f.t - mid.t) > 45) continue;
      for (let k = 0; k < 3; k++) out.axis[k] += f.axis[k] * f.speed;
    }
    unit(out.axis);
    const a = at(-1);
    const c = at(1);
    if (after && a.t < mid.t && c.t > mid.t && a.t >= this.startT) {
      const h1 = mid.t - a.t;
      const h2 = c.t - mid.t;
      const s1 = (mid.speed - a.speed) / h1;
      const s2 = (c.speed - mid.speed) / h2;
      if (s1 > s2) out.t = clamp((a.t + mid.t) / 2 + (s1 / (s1 - s2)) * ((h1 + h2) / 2), a.t, c.t);
      const ahead = (mid.speed * (out.t - mid.t)) / 1000;
      turn(out.toe, out.axis, ahead, out.toe);
      turn(out.face, out.axis, ahead, out.face);
    }
    return out;
  }

  // ---- shaking ----

  private followAxis(b: BatState): void {
    if (!this.hasAxis) {
      for (let i = 0; i < 3; i++) this.meanAxis[i] = b.axis[i];
      this.hasAxis = true;
      this.legFrom = b.t;
      this.lastLeg = Infinity;
      return;
    }
    if (dot(b.axis, this.meanAxis) < -0.3) {
      this.reversals[this.reversalCount++ % this.reversals.length] = b.t;
      this.lastLeg = b.t - this.legFrom;
      this.legFrom = b.t;
      for (let i = 0; i < 3; i++) this.meanAxis[i] = b.axis[i];
      return;
    }
    const k = Math.min(1, b.dt / 0.06);
    for (let i = 0; i < 3; i++) this.meanAxis[i] += (b.axis[i] - this.meanAxis[i]) * k;
  }

  private coherent(b: BatState): boolean { return dot(b.axis, this.meanAxis) > 0.3; }

  private shaking(t: number): boolean {
    // A backlift takes a while; a shake turns round almost at once
    const swinging = this.state === 'SWING_START' || this.state === 'SWING_ACCELERATION' || this.state === 'CONTACT_WINDOW';
    if (swinging && this.lastLeg < SHAKE_LEG_MS && t - this.legFrom < 260) return true;
    if (this.reversalCount < 3) return false;
    const n = this.reversals.length;
    return t - this.reversals[(this.reversalCount - 3 + n * 2) % n] < 520 && this.state !== 'IDLE';
  }

  private go(state: SwingState, t: number): void {
    if (state === this.state) return;
    this.state = state;
    if (state === 'READY') this.hasAxis = false;
    this.listener.onState?.(state, t);
  }
}

/** Is the blade being taken back or picked up, rather than swung at something in front? */
export function goingBack(b: BatState): boolean {
  return b.axis[0] < -0.45 || (b.dir[1] > 0.6 && b.toe[2] > -0.2);
}
