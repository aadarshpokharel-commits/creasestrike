import { MOTION_PRESETS, type CalibrationProfile, type CalibrationProgress, type CalibrationStep, type Triple } from '@creasestrike/shared';
import { BatOrientationCalculator } from '../bat/BatOrientationCalculator';
import { SensorFusionEngine, defaultConventions, detectConventions, gyroVector } from '../fusion/SensorFusionEngine';
import { DEG, clamp, dot, len, rotate, rotateBack, turn, unit } from '../math';
import { readFeatures } from '../swing/ShotRecognitionEngine';
import { SwingDetectionEngine } from '../swing/SwingDetectionEngine';
import type { RawSample, StrokeReading } from '../types';

export const PRACTICE_SWINGS = 3;
const HOLD_AIM_MS = 700;
const HOLD_STANCE_MS = 1000;
const MAX_SAMPLES = 9000;

export interface CalibrationResult { profile: CalibrationProfile; fusion: SensorFusionEngine; bat: BatOrientationCalculator }

/** A profile for a phone held upright with its screen to the bowler. Only a starting point for tests and practice swings. */
export function baseProfile(handedness: 'right' | 'left' = 'right'): CalibrationProfile {
  return {
    version: 2, handedness, conventions: defaultConventions(), toe: [0, 1, 0], face: [0, 0, 1], stanceToe: [0, -1, 0], stanceFace: [0, 0, -1],
    noiseDps: 3, noiseAccel: 0.15, typicalPeakDps: 650, riseMs: 55, levelDeg: 0, practiceSwings: 0, sampleHz: 60, calibratedAt: 0,
  };
}

/**
 * Learns how one player holds one phone.
 *
 * Pointing the bat at the screen gives the direction of the bowler. Standing ready with the bat down then shows
 * which end of the phone is the toe and which side is the face, whatever the grip. The turn between those poses also
 * reveals how the browser reports its sensors. A few ordinary drives set the player's own scale.
 */
export class MotionCalibrationEngine {
  step: CalibrationStep = 'aim';
  message = 'Point the top of your phone at the screen and hold it steady';
  result: CalibrationResult | null = null;

  private samples: RawSample[] = [];
  private holdFrom = -1;
  private aimEnd = 0;
  private aimAcc: Triple = [0, 0, 0];
  private acc: Triple = [0, 0, 0];
  private gyro: Triple = [0, 0, 0];
  private meanGyro: Triple = [0, 0, 0];
  private meanPull = 9.81;
  private lastT = -1;
  private progress = 0;
  private strokes: StrokeReading[] = [];
  private rises: number[] = [];
  private commitT = 0;
  private detector: SwingDetectionEngine | null = null;

  constructor(private handedness: 'right' | 'left', private ios: boolean, private onProgress: (p: CalibrationProgress) => void = () => {}) {
    this.report();
  }

  feed(s: RawSample): void {
    if (this.step === 'done' || this.step === 'failed') return;
    if (this.step === 'swings') { this.feedSwing(s); return; }
    this.samples.push(s);
    if (this.samples.length > MAX_SAMPLES) { this.fail('That took too long. Try again'); return; }
    const need = this.step === 'aim' ? HOLD_AIM_MS : HOLD_STANCE_MS;
    if (!this.steady(s) || !this.posed(s)) {
      if (this.holdFrom >= 0) { this.holdFrom = -1; this.setProgress(0); }
      return;
    }
    if (this.holdFrom < 0) this.holdFrom = s.t;
    const held = s.t - this.holdFrom;
    this.setProgress(clamp(held / need, 0, 1));
    if (held < need) return;
    this.holdFrom = -1;
    if (this.step === 'aim') {
      this.aimEnd = this.samples.length - 1;
      this.meanAcc(this.aimEnd, need, this.aimAcc);
      this.go('stance', 'Now stand ready to bat: turn side-on and hang the bat straight down, face to the bowler');
    } else this.solve(need);
  }

  /** The player would rather play than practise. */
  skipSwings(): void { if (this.step === 'swings') this.finish(); }

  // ---- poses ----

  private steady(s: RawSample): boolean {
    this.acc[0] = s.ax; this.acc[1] = s.ay; this.acc[2] = s.az;
    const k = this.lastT < 0 ? 1 : clamp((s.t - this.lastT) / 120, 0, 1);
    this.lastT = s.t;
    this.meanPull += (len(this.acc) - this.meanPull) * k;
    if (Math.abs(this.meanPull - 9.81) > 0.9) return false;
    if (Number.isNaN(s.ra)) return true;
    // Before the axes and units are known, only the size matters; radians look smaller, never bigger
    gyroVector(s, defaultConventions(), this.gyro);
    for (let i = 0; i < 3; i++) this.meanGyro[i] += (this.gyro[i] - this.meanGyro[i]) * k;
    return len(this.meanGyro) * DEG < 13;
  }

  private posed(s: RawSample): boolean {
    const g = len(this.acc);
    if (this.step === 'aim') return Math.abs(s.ay) / g < 0.62 || Math.abs(s.ax) / g < 0.62 && Math.abs(s.ay) / g < 0.8;
    // The phone must hang down, and must have moved from where it was pointing
    return Math.max(Math.abs(s.ax), Math.abs(s.ay)) / g > 0.72 && dot(this.acc, this.aimAcc) / (g * len(this.aimAcc)) < 0.8;
  }

  private meanAcc(end: number, ms: number, out: Triple): void {
    out.fill(0);
    const from = this.samples[end].t - ms;
    for (let i = end; i >= 0 && this.samples[i].t >= from; i--) { out[0] += this.samples[i].ax; out[1] += this.samples[i].ay; out[2] += this.samples[i].az; }
  }

  private solve(need: number): void {
    const { samples } = this;
    const { conventions } = detectConventions(samples, this.ios);
    // Follow the phone again from the start, now that its readings are understood
    const fusion = new SensorFusionEngine(conventions);
    const aimed: Triple = [0, 0, 0];
    const forward: Triple = [0, 0, 0];
    const end = samples[samples.length - 1].t;
    let q: [number, number, number, number] = [1, 0, 0, 0];
    let turn2 = 0;
    let shake2 = 0;
    let n = 0;
    samples.forEach((s, i) => {
      const f = fusion.feed(s);
      if (!f) return;
      if (i === this.aimEnd) q = [...f.q];
      if (end - s.t < need) {
        turn2 += dot(f.gyro, f.gyro);
        shake2 += dot(f.linear, f.linear);
        n++;
      }
    });
    if (fusion.source === 'none' || n < 5) { this.fail('This phone is not reporting its rotation'); return; }

    // The toe is whichever end hangs down now
    const down = this.acc;
    this.meanAcc(samples.length - 1, need, down);
    for (let i = 0; i < 3; i++) down[i] *= -conventions.accelSign;
    const long = Math.abs(down[1]) >= Math.abs(down[0]) * 0.8 ? 1 : 0;
    const toe: Triple = [0, 0, 0];
    toe[long] = Math.sign(down[long]) || 1;

    rotate(q, toe, aimed);
    if (Math.abs(aimed[2]) > 0.8) { this.restart('That did not look like the bat pointing at the screen. Point the top of the phone at it'); return; }
    const heading = Math.atan2(aimed[1], aimed[0]);
    forward[0] = Math.cos(heading);
    forward[1] = Math.sin(heading);

    // The face is whichever side of the phone now looks at the bowler
    const face = rotateBack(fusion.out.q, forward);
    const along = dot(face, toe);
    for (let i = 0; i < 3; i++) face[i] -= toe[i] * along;
    if (len(face) < 0.35) { this.restart('Hold the bat down by your feet, not pointed at the screen'); return; }
    unit(face);
    const axis = [0, 1, 2].reduce((a, b) => (Math.abs(face[b]) > Math.abs(face[a]) ? b : a));
    if (Math.abs(face[axis]) > 0.86) for (let i = 0; i < 3; i++) face[i] = i === axis ? Math.sign(face[i]) : 0;

    const ms = (samples[samples.length - 1].t - samples[0].t) || 1;
    const profile: CalibrationProfile = {
      ...baseProfile(this.handedness), conventions, toe, face,
      noiseDps: Math.sqrt(turn2 / n) * DEG, noiseAccel: Math.sqrt(shake2 / n),
      sampleHz: Math.round(((samples.length - 1) / ms) * 1000), calibratedAt: Date.now(),
    };
    const bat = new BatOrientationCalculator(profile, heading);
    bat.update({ ...fusion.out, still: false });
    profile.stanceToe = [...bat.state.toe];
    profile.stanceFace = [...bat.state.face];
    this.result = { profile, fusion, bat };
    this.samples = [];
    this.detector = new SwingDetectionEngine(profile, MOTION_PRESETS.beginner, {
      onStroke: (r) => {
        if (!r.final) { this.commitT = this.commitT || fusion.out.t; return; }
        this.addStroke(r);
      },
      onState: (st) => { if (st === 'READY') this.commitT = 0; },
    });
    this.go('swings', `Play ${PRACTICE_SWINGS} ordinary straight drives, back towards the screen`);
  }

  // ---- practice swings ----

  private feedSwing(s: RawSample): void {
    const { fusion, bat } = this.result!;
    const f = fusion.feed(s);
    if (f) this.detector!.feed(bat.update(f));
  }

  private addStroke(r: StrokeReading): void {
    const f = readFeatures(r, 1, 1, 0);
    if (r.peakDps < 170 || r.rotationDeg < 25) { this.say('A little bigger: swing right through the ball'); return; }
    if (Math.abs(f.path) > 48 || f.blade > -12) { this.say('Swing straight, back towards the screen'); return; }
    // The same stroke can be read again if the wrists speed it up
    if (this.strokes.length && this.strokes[this.strokes.length - 1].id === r.id) this.strokes[this.strokes.length - 1] = r;
    else this.strokes.push(r);
    if (this.commitT) this.rises.push(clamp(r.impactT - this.commitT, 15, 150));
    this.setProgress(this.strokes.length / PRACTICE_SWINGS);
    if (this.strokes.length >= PRACTICE_SWINGS) this.finish();
  }

  private finish(): void {
    const { profile, bat } = this.result!;
    const { strokes } = this;
    if (strokes.length) {
      const mid = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
      const f = strokes.map((r) => readFeatures(r, 1, 1, 0));
      profile.typicalPeakDps = Math.round(clamp(mid(strokes.map((r) => r.peakDps)), 320, 1300));
      profile.levelDeg = clamp(mid(f.map((x) => x.attack)), -28, 28);
      if (this.rises.length) profile.riseMs = mid(this.rises);
      // Their straight is straight: take out any small error left in the aim and the grip
      const off = clamp(mid(f.map((x) => x.path)), -22, 22);
      const up: Triple = [0, 1, 0];
      turn(profile.stanceToe, up, off, profile.stanceToe);
      turn(profile.stanceFace, up, off, profile.stanceFace);
      bat.shiftHeading(-off / DEG);
      const open = clamp(mid(f.map((x) => x.open)), -25, 25);
      profile.face = unit(turn(profile.face, profile.toe, -open));
      profile.practiceSwings = strokes.length;
    }
    this.go('done', 'Calibrated');
  }

  // ---- telling the player ----

  private go(step: CalibrationStep, message: string): void {
    this.step = step;
    this.progress = 0;
    this.say(message);
  }
  private say(message: string): void { this.message = message; this.report(); }
  private fail(message: string): void { this.result = null; this.go('failed', message); }
  private restart(message: string): void {
    this.samples = [];
    this.holdFrom = -1;
    this.go('aim', message);
  }
  private setProgress(v: number): void {
    if (Math.abs(v - this.progress) < 0.04 && v !== 0 && v !== 1) return;
    if (v === this.progress) return;
    this.progress = v;
    this.report();
  }
  private report(): void {
    this.onProgress({ step: this.step, progress: this.progress, swings: this.strokes.length, message: this.message });
  }
}

export const isProfile = (p: unknown): p is CalibrationProfile => !!p && typeof p === 'object' && (p as CalibrationProfile).version === 2 && Array.isArray((p as CalibrationProfile).toe);
