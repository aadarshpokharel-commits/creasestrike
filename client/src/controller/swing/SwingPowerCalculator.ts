import type { CalibrationProfile, MotionSettings } from '@creasestrike/shared';
import { clamp } from '../math';
import type { StrokeReading } from '../types';

export type PowerLevel = 'very soft' | 'soft' | 'controlled' | 'firm' | 'full';

/**
 * Power from 0 to 1, measured against the player's own ordinary swing, which comes out near 0.7.
 * Timing, the middle of the bat and an open face are not guessed here: the collision with the ball decides those.
 */
export function swingPower(r: StrokeReading, p: CalibrationProfile, s: MotionSettings): number {
  const typical = clamp(p.typicalPeakDps, 320, 1300);
  const speed = clamp((r.peakDps - typical * 0.15) / (typical * 1.2), 0, 1);
  const push = clamp(r.accel / 28, 0, 1);
  const arc = clamp(r.rotationDeg / 150, 0, 1);
  return clamp((speed * 0.84 + (push * 0.09 + arc * 0.07) * Math.min(1, speed * 2)) * s.powerSensitivity, 0, 1);
}

export function powerLevel(power: number): PowerLevel {
  return power < 0.2 ? 'very soft' : power < 0.4 ? 'soft' : power < 0.6 ? 'controlled' : power < 0.82 ? 'firm' : 'full';
}
