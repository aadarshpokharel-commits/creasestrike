import type { ShotType } from '../types/game.js';

/**
 * One stroke read from a phone. Angles are in the player's view of the screen: yaw is positive to the right of
 * the bowler, whichever hand they bat with. The game mirrors them for a left-hander.
 */
export interface MotionSwing {
  /** Same for every message about one stroke. A higher revision replaces a lower one. */
  id: number;
  revision: number;
  /** False while the stroke is still speeding up and the impact is only predicted. */
  final: boolean;
  shot: ShotType;
  /** 0..1, how clearly the movement matched the shot. */
  confidence: number;
  /** Server clock, ms. */
  startAt: number;
  impactAt: number;
  /** Where the bat was travelling at impact. */
  pathYawDeg: number;
  /** Upward (+) or downward (-) travel at impact. */
  attackDeg: number;
  /** Face turned away from the direction of travel; positive turns it to the right. */
  faceOpenDeg: number;
  /** Peak speed of the blade, degrees per second. */
  peakDps: number;
  /** Peak linear acceleration, m/s^2. */
  accel: number;
  /** Rotation from the top of the backlift to impact. */
  rotationDeg: number;
}

export type MotionPreset = 'beginner' | 'normal' | 'pro' | 'custom';

export interface MotionSettings {
  preset: MotionPreset;
  /** How little movement starts an attacking stroke, 0.5..1.8. */
  swingSensitivity: number;
  /** How much turning the bat face changes the shot, 0..1.5. */
  rotationSensitivity: number;
  /** How much power a given swing makes, 0.5..1.8. */
  powerSensitivity: number;
  /** Smallest movement treated as a stroke, 0.5..2. Higher ignores more. */
  gestureThreshold: number;
  /** 0 is raw, 1 is smoothest. */
  smoothing: number;
  /** Moves every swing earlier, to make up for the delay of the screen and speakers, ms. */
  responseMs: number;
  /** How much the game tidies up timing. 1 is the same help a key press gets, 0 is none. */
  timingHelp: number;
}

export const MOTION_PRESETS: Record<Exclude<MotionPreset, 'custom'>, MotionSettings> = {
  beginner: { preset: 'beginner', swingSensitivity: 1.3, rotationSensitivity: 0.3, powerSensitivity: 1.2, gestureThreshold: 0.85, smoothing: 0.5, responseMs: 45, timingHelp: 1.3 },
  normal: { preset: 'normal', swingSensitivity: 1, rotationSensitivity: 0.65, powerSensitivity: 1, gestureThreshold: 1, smoothing: 0.35, responseMs: 45, timingHelp: 1 },
  pro: { preset: 'pro', swingSensitivity: 0.9, rotationSensitivity: 1, powerSensitivity: 0.92, gestureThreshold: 1, smoothing: 0.15, responseMs: 45, timingHelp: 0.7 },
};

export const MOTION_LIMITS: Record<Exclude<keyof MotionSettings, 'preset'>, readonly [number, number]> = {
  swingSensitivity: [0.5, 1.8], rotationSensitivity: [0, 1.5], powerSensitivity: [0.5, 1.8], gestureThreshold: [0.5, 2],
  smoothing: [0, 1], responseMs: [-50, 200], timingHelp: [0, 1.6],
};

/** Accepts settings from storage or the network and returns something safe to use. */
export function cleanMotionSettings(raw: unknown): MotionSettings {
  const from = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const preset = from.preset;
  if (preset === 'beginner' || preset === 'normal' || preset === 'pro') {
    // the delay belongs to the player's screen, not to the preset
    return { ...MOTION_PRESETS[preset], responseMs: inRange('responseMs', from.responseMs) };
  }
  const out = { ...MOTION_PRESETS.normal };
  if (preset !== 'custom') return out;
  out.preset = 'custom';
  for (const key of Object.keys(MOTION_LIMITS) as (keyof typeof MOTION_LIMITS)[]) out[key] = inRange(key, from[key]);
  return out;
}

function inRange(key: keyof typeof MOTION_LIMITS, v: unknown): number {
  const [lo, hi] = MOTION_LIMITS[key];
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : MOTION_PRESETS.normal[key];
}

export type Triple = [number, number, number];

/** How a phone's browser reports its sensors. Browsers disagree, so calibration works it out. */
export interface SensorConventions {
  /** Which axes rotationRate alpha, beta, gamma turn about. */
  gyroOrder: 'xyz' | 'zxy';
  gyroUnit: 'deg' | 'rad';
  /** -1 where gravity is reported upside down. */
  accelSign: 1 | -1;
}

/** What calibration learned about the phone, the grip and the player. */
export interface CalibrationProfile {
  version: 2;
  handedness: 'right' | 'left';
  conventions: SensorConventions;
  /** Blade and face directions in the phone's own axes. */
  toe: Triple;
  face: Triple;
  /** Blade and face directions when standing ready. */
  stanceToe: Triple;
  stanceFace: Triple;
  /** Hand tremor while standing still. */
  noiseDps: number;
  noiseAccel: number;
  /** The player's normal swing. */
  typicalPeakDps: number;
  riseMs: number;
  /** How far up the player's ordinary drive is already travelling at its fastest, degrees. */
  levelDeg: number;
  practiceSwings: number;
  sampleHz: number;
  calibratedAt: number;
}

export type CalibrationStep = 'aim' | 'stance' | 'swings' | 'done' | 'failed';

export interface CalibrationProgress {
  step: CalibrationStep;
  /** 0..1 within the step. */
  progress: number;
  swings: number;
  message: string;
}
