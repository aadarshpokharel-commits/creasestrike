import { cleanMotionSettings, type CalibrationProfile, type MotionSettings, type MotionSwing, type SwingDirection } from '@creasestrike/shared';
import { BatOrientationCalculator } from './bat/BatOrientationCalculator';
import type { CalibrationResult } from './calibration/MotionCalibrationEngine';
import { SensorFusionEngine } from './fusion/SensorFusionEngine';
import { clamp } from './math';
import { ShotRecognitionEngine, type ShotFeatures } from './swing/ShotRecognitionEngine';
import { SwingDetectionEngine, type SwingState } from './swing/SwingDetectionEngine';
import { swingPower } from './swing/SwingPowerCalculator';
import type { BatState, RawSample } from './types';

/** A recognised stroke. Times are the phone's own; the socket turns them into server time. */
export interface RecognisedSwing { motion: MotionSwing; power: number; direction: SwingDirection; features: ShotFeatures; second: string | null }

export interface PipelineListener {
  onNotice?(id: number): void;
  onSwing?(swing: RecognisedSwing): void;
  onCancel?(id: number, reason: string): void;
  onState?(state: SwingState, t: number): void;
}

const DIRECTION: Partial<Record<MotionSwing['shot'], SwingDirection>> = {
  defensive: 'down', lofted_shot: 'up', pull_shot: 'pull', hook_shot: 'pull', sweep_shot: 'pull', cut_shot: 'cut', square_cut: 'cut', late_cut: 'late_cut',
};

/**
 * Raw sensor readings in, cricket shots out. The phone, the recordings and the tests all run this same code, and it
 * knows nothing about the screen, the network or the 3D game.
 */
export class MotionPipeline {
  readonly fusion: SensorFusionEngine;
  readonly bat: BatOrientationCalculator;
  readonly swing: SwingDetectionEngine;
  private shots = new ShotRecognitionEngine();
  settings: MotionSettings;

  constructor(public profile: CalibrationProfile, settings: MotionSettings, private listener: PipelineListener = {}, warm?: CalibrationResult) {
    this.settings = cleanMotionSettings(settings);
    this.fusion = warm?.fusion ?? new SensorFusionEngine(profile.conventions);
    this.bat = warm?.bat ?? new BatOrientationCalculator(profile);
    this.fusion.smoothing = this.settings.smoothing;
    this.swing = new SwingDetectionEngine(profile, this.settings, {
      onNotice: (id) => this.listener.onNotice?.(id),
      onCancel: (id, reason) => this.listener.onCancel?.(id, reason),
      onState: (s, t) => this.listener.onState?.(s, t),
      onStroke: (r) => {
        const { profile: p, settings: s } = this;
        const power = swingPower(r, p, s);
        const { shot, confidence, features, second } = this.shots.recognise(r, p.handedness === 'left' ? -1 : 1, power, p.levelDeg);
        // Small face angles are within the error of any grip, so only a clear turn counts
        // and one near edge-on means the wrists never turned over, which says nothing about where they meant to hit
        const size = Math.abs(features.open);
        const open = Math.sign(features.open) * Math.max(0, size - 7) * clamp((80 - size) / 25, 0, 1) * s.rotationSensitivity;
        const side = p.handedness === 'left' ? -1 : 1;
        this.listener.onSwing?.({
          power, features, second, direction: DIRECTION[shot] ?? (features.path * side < -12 ? 'left' : features.path * side > 12 ? 'right' : 'straight'),
          motion: {
            id: r.id, revision: r.revision, final: r.final, shot, confidence, startAt: r.startT, impactAt: r.impactT,
            pathYawDeg: features.path * side, attackDeg: features.attack, faceOpenDeg: clamp(open, -40, 40),
            peakDps: r.peakDps, accel: r.accel, rotationDeg: r.rotationDeg,
          },
        });
      },
    });
  }

  configure(settings: MotionSettings, handedness = this.profile.handedness): void {
    this.settings = cleanMotionSettings(settings);
    this.profile.handedness = handedness;
    this.fusion.smoothing = this.settings.smoothing;
    this.swing.configure(this.profile, this.settings);
  }

  /** Returns the bat, or null while the phone's position is unknown. */
  feed(s: RawSample): BatState | null {
    const f = this.fusion.feed(s);
    if (!f) return null;
    const b = this.bat.update(f);
    if (!this.bat.ready) return null;
    this.swing.feed(b);
    return b;
  }

  /** The page was hidden or the sensors stopped. */
  interrupt(): void {
    this.swing.reset();
    this.fusion.reset();
    this.bat.forgetHeading();
  }
}
