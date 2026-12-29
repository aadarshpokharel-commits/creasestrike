import type { Triple } from '@creasestrike/shared';

/** One reading exactly as the browser gave it. Recordings are made of these, so a replay meets the same problems a phone did. */
export interface RawSample {
  /** When the sensor was read, ms. */
  t: number;
  /** Acceleration including gravity, m/s^2, in the phone's axes. */
  ax: number; ay: number; az: number;
  /** rotationRate alpha, beta, gamma, untouched. NaN when there is no gyroscope. */
  ra: number; rb: number; rg: number;
  /** Device orientation alpha, beta, gamma in degrees. NaN when not reported. */
  oa: number; ob: number; og: number;
}

/** Which sensors are being used for the bat's rotation. */
export type FusionSource = 'gyroscope' | 'orientation' | 'none';

/** The bat at one instant. x is to the player's right as they look at the screen, y is up, z points back from the screen. */
export interface BatState {
  t: number;
  dt: number;
  toe: Triple;
  face: Triple;
  /** Unit direction the end of the blade is moving. */
  dir: Triple;
  /** Unit axis the blade is swinging about. Steady through a clean swing, whatever its plane. */
  axis: Triple;
  /** Blade speed, degrees per second. Twisting the phone along its length does not count. */
  speed: number;
  /** Twist about the blade, degrees per second. */
  twist: number;
  /** Linear acceleration, m/s^2. */
  accel: number;
  still: boolean;
  /** Readings were lost just before this one. */
  gap: boolean;
}

/** A stroke as measured, before it is given a name. */
export interface StrokeReading {
  id: number;
  revision: number;
  final: boolean;
  startT: number;
  impactT: number;
  /** At impact. */
  toe: Triple;
  face: Triple;
  dir: Triple;
  axis: Triple;
  peakDps: number;
  accel: number;
  rotationDeg: number;
  durationMs: number;
}
