import type { CalibrationProfile, MotionSettings } from '@creasestrike/shared';
import { MotionPipeline, type RecognisedSwing } from '../MotionPipeline';
import type { SwingState } from '../swing/SwingDetectionEngine';
import type { RawSample } from '../types';

/** One reading with everything the recogniser made of it. */
export interface Frame { t: number; gyro: number[]; accel: number[]; angles: number[]; speed: number[]; state: SwingState | 'CALIBRATING' }

/** Follows readings through the same recogniser the phone runs, keeping what the graphs need. */
export class Tracer {
  frames: Frame[] = [];
  swings: RecognisedSwing[] = [];
  private pipe: MotionPipeline | null;

  /** keepMs drops older frames, for live use. */
  constructor(profile: CalibrationProfile | null, settings: MotionSettings, private keepMs = Infinity) {
    this.pipe = profile && new MotionPipeline(profile, settings, {
      onSwing: (s) => {
        if (!s.motion.final) return;
        const last = this.swings[this.swings.length - 1];
        if (last?.motion.id === s.motion.id) this.swings[this.swings.length - 1] = s;
        else this.swings.push(s);
        if (this.keepMs !== Infinity && this.swings.length > 20) this.swings.shift();
      },
    });
  }

  feed(s: RawSample): void {
    const b = this.pipe?.feed(s);
    this.frames.push({
      t: s.t, gyro: [s.ra, s.rb, s.rg], accel: [s.ax, s.ay, s.az], angles: [s.oa, s.ob, s.og],
      speed: [b ? b.speed : NaN], state: this.pipe?.swing.state ?? 'CALIBRATING',
    });
    if (this.frames[0].t < s.t - this.keepMs) this.frames.shift();
  }
}
