import type { CalibrationProfile } from '@creasestrike/shared';
import type { MotionSample } from '../sensors/motionSensor';

/**
 * Computes baseline orientation & motion noise thresholds from real sensor samples
 * collected during the neutral stance + test swing calibration flow.
 */
export function computeCalibrationProfile(
  neutralSamples: MotionSample[],
  testSwingSamples: MotionSample[],
): CalibrationProfile {
  const n = Math.max(1, neutralSamples.length);
  const neutralAlpha = neutralSamples.reduce((s, x) => s + x.alpha, 0) / n;
  const neutralBeta = neutralSamples.reduce((s, x) => s + x.beta, 0) / n;
  const neutralGamma = neutralSamples.reduce((s, x) => s + x.gamma, 0) / n;
  const baselineNoise =
    neutralSamples.reduce((s, x) => s + x.accelMagnitude, 0) / n;

  const testSwingPeak = testSwingSamples.reduce(
    (max, x) => Math.max(max, x.accelMagnitude),
    0,
  );
  const testGyroPeak = testSwingSamples.reduce(
    (max, x) => Math.max(max, x.gyroMagnitude),
    0,
  );

  // Derive adaptive threshold: solidly above baseline noise, responsive to ~45% of test swing
  const accelThreshold = Math.max(
    8.5,
    Math.min(20, testSwingPeak > 6 ? Math.max(baselineNoise * 3.2, testSwingPeak * 0.48) : 11.5),
  );
  const gyroThreshold = Math.max(
    180,
    Math.min(480, testGyroPeak > 120 ? testGyroPeak * 0.45 : 240),
  );

  return {
    neutralAlpha: Math.round(neutralAlpha * 10) / 10,
    neutralBeta: Math.round(neutralBeta * 10) / 10,
    neutralGamma: Math.round(neutralGamma * 10) / 10,
    baselineNoise: Math.round(baselineNoise * 100) / 100,
    accelThreshold: Math.round(accelThreshold * 10) / 10,
    gyroThreshold: Math.round(gyroThreshold),
    testSwingPeak: Math.round(testSwingPeak * 10) / 10,
    calibratedAt: Date.now(),
  };
}

export function defaultCalibrationProfile(): CalibrationProfile {
  return {
    neutralAlpha: 0,
    neutralBeta: 45,
    neutralGamma: 0,
    baselineNoise: 0.4,
    accelThreshold: 11.5,
    gyroThreshold: 240,
    testSwingPeak: 22,
    calibratedAt: Date.now(),
  };
}
