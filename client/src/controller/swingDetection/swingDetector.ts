import type { CalibrationProfile, SwingDirection, SwingEvent } from '@creasestrike/shared';
import type { MotionSample } from '../sensors/motionSensor';

export interface SwingDetectorOptions {
  sessionId: string;
  profile: CalibrationProfile;
  cooldownMs?: number;
  maxSwingWindowMs?: number;
  onSwing: (event: SwingEvent) => void;
}

/**
 * Filtered peak-detection swing engine that runs purely on the phone and emits
 * normalized SwingEvents (never raw sample spam).
 */
export class SwingDetector {
  private profile: CalibrationProfile;
  private sessionId: string;
  private cooldownMs: number;
  private maxSwingWindowMs: number;
  private onSwing: (event: SwingEvent) => void;

  // Low-pass filtered acceleration components
  private filtX = 0;
  private filtY = 0;
  private filtZ = 0;
  private filtMag = 0;
  private filtGyro = 0;

  // Active swing state machine
  private inSwing = false;
  private swingStartTs = 0;
  private lastEmitTs = 0;
  private peakAccel = 0;
  private peakGyro = 0;
  private peakVector = { x: 0, y: 0, z: 0 };
  private peakGammaDelta = 0;
  private peakBetaDelta = 0;

  constructor(options: SwingDetectorOptions) {
    this.sessionId = options.sessionId;
    this.profile = options.profile;
    this.cooldownMs = options.cooldownMs ?? 520;
    this.maxSwingWindowMs = options.maxSwingWindowMs ?? 320;
    this.onSwing = options.onSwing;
  }

  setProfile(profile: CalibrationProfile): void {
    this.profile = profile;
  }

  setSessionId(sessionId: string): void {
    this.sessionId = sessionId;
  }

  reset(): void {
    this.inSwing = false;
    this.peakAccel = 0;
    this.peakGyro = 0;
  }

  feed(sample: MotionSample): void {
    // Exponential low-pass filter to ignore hand jitter
    const alpha = 0.42;
    this.filtX = this.filtX * (1 - alpha) + sample.ax * alpha;
    this.filtY = this.filtY * (1 - alpha) + sample.ay * alpha;
    this.filtZ = this.filtZ * (1 - alpha) + sample.az * alpha;
    this.filtMag = this.filtMag * (1 - alpha) + sample.accelMagnitude * alpha;
    this.filtGyro = this.filtGyro * (1 - alpha) + sample.gyroMagnitude * alpha;

    const now = sample.timestamp;
    if (now - this.lastEmitTs < this.cooldownMs) {
      return;
    }

    const triggerAccel = this.profile.accelThreshold;
    const triggerGyro = this.profile.gyroThreshold;
    const exceeds = this.filtMag >= triggerAccel || this.filtGyro >= triggerGyro;

    if (!this.inSwing && exceeds) {
      this.inSwing = true;
      this.swingStartTs = now;
      this.peakAccel = this.filtMag;
      this.peakGyro = this.filtGyro;
      this.peakVector = { x: this.filtX, y: this.filtY, z: this.filtZ };
      this.peakGammaDelta = sample.gamma - this.profile.neutralGamma;
      this.peakBetaDelta = sample.beta - this.profile.neutralBeta;
      return;
    }

    if (this.inSwing) {
      if (this.filtMag > this.peakAccel) {
        this.peakAccel = this.filtMag;
        this.peakVector = { x: this.filtX, y: this.filtY, z: this.filtZ };
        this.peakGammaDelta = sample.gamma - this.profile.neutralGamma;
        this.peakBetaDelta = sample.beta - this.profile.neutralBeta;
      }
      if (this.filtGyro > this.peakGyro) {
        this.peakGyro = this.filtGyro;
      }

      const elapsed = now - this.swingStartTs;
      const dropped = this.filtMag < triggerAccel * 0.62 && this.filtGyro < triggerGyro * 0.65;

      // Wait briefly (~85ms min) so we capture true peak acceleration before emitting
      if ((elapsed >= 85 && dropped) || elapsed >= this.maxSwingWindowMs) {
        this.emitSwing(now, elapsed);
      }
    }
  }

  private emitSwing(now: number, durationMs: number): void {
    this.inSwing = false;
    this.lastEmitTs = now;

    // Normalize swing intensity from accel & gyro combined
    const denomAccel = Math.max(16, this.profile.testSwingPeak * 1.15);
    const accelNorm = Math.min(1, Math.max(0, (this.peakAccel - this.profile.baselineNoise) / denomAccel));
    const gyroNorm = Math.min(1, Math.max(0, this.peakGyro / 620));
    const intensity = Math.min(1, Math.max(0.2, accelNorm * 0.65 + gyroNorm * 0.35));

    // Estimate horizontal shot angle from lateral acceleration & wrist roll delta
    const lateralSignal = this.peakVector.x * 1.8 + this.peakGammaDelta * 0.35;
    const angleDeg = Math.max(-55, Math.min(55, Math.round(lateralSignal * 2.1)));

    // Estimate elevation from upward acceleration & bat pitch
    const verticalSignal = Math.max(-10, this.peakVector.y * 1.5 - this.peakBetaDelta * 0.18);
    const elevationDeg = Math.max(
      2,
      Math.min(48, Math.round(14 + verticalSignal * 1.3 + intensity * 12)),
    );

    let direction: SwingDirection = 'straight';
    if (intensity < 0.3) direction = 'down';
    else if (angleDeg <= -30) direction = 'pull';
    else if (angleDeg <= -12) direction = 'left';
    else if (angleDeg >= 30) direction = 'cut';
    else if (angleDeg >= 12) direction = 'right';
    else if (elevationDeg >= 30) direction = 'up';

    const swingSpeed = Math.round((10 + intensity * 24) * 10) / 10;

    const event: SwingEvent = {
      sessionId: this.sessionId,
      intensity: Math.round(intensity * 100) / 100,
      direction,
      angleDeg,
      elevationDeg,
      swingSpeed,
      durationMs: Math.round(Math.max(80, durationMs)),
      timestamp: now,
      source: 'motion',
    };

    this.peakAccel = 0;
    this.peakGyro = 0;
    this.onSwing(event);
  }
}
