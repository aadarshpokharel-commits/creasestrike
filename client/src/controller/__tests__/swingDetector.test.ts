import { describe, expect, it, vi } from 'vitest';
import { defaultCalibrationProfile, computeCalibrationProfile } from '../calibration/calibrator';
import { SwingDetector } from '../swingDetection/swingDetector';
import type { MotionSample } from '../sensors/motionSensor';

const sample = (overrides: Partial<MotionSample> = {}): MotionSample => ({
  ax: 0,
  ay: 0,
  az: 0,
  accelMagnitude: 0.5,
  alphaRate: 0,
  betaRate: 0,
  gammaRate: 0,
  gyroMagnitude: 5,
  alpha: 0,
  beta: 45,
  gamma: 0,
  timestamp: 1000,
  usingLinearAccel: true,
  ...overrides,
});

describe('Calibration & Swing Detection', () => {
  it('computes adaptive thresholds above neutral noise', () => {
    const neutral = [sample({ accelMagnitude: 0.4 }), sample({ accelMagnitude: 0.6 })];
    const testSwing = [sample({ accelMagnitude: 24, gyroMagnitude: 460 })];
    const profile = computeCalibrationProfile(neutral, testSwing);
    expect(profile.accelThreshold).toBeGreaterThan(8);
    expect(profile.testSwingPeak).toBe(24);
  });

  it('ignores minor hand jitter below threshold', () => {
    const onSwing = vi.fn();
    const detector = new SwingDetector({
      sessionId: 'ABC123',
      profile: defaultCalibrationProfile(),
      onSwing,
    });
    for (let i = 0; i < 20; i++) {
      detector.feed(sample({ accelMagnitude: 2.5, timestamp: 1000 + i * 20 }));
    }
    expect(onSwing).not.toHaveBeenCalled();
  });

  it('emits a single normalized SwingEvent on a genuine bat swing and enforces cooldown', () => {
    const onSwing = vi.fn();
    const detector = new SwingDetector({
      sessionId: 'ABC123',
      profile: defaultCalibrationProfile(),
      onSwing,
    });
    // Strong forward + upward swing lasting ~160ms
    for (let i = 0; i < 8; i++) {
      detector.feed(
        sample({
          ax: 8,
          ay: 16,
          az: -6,
          accelMagnitude: 22,
          gyroMagnitude: 380,
          timestamp: 1000 + i * 20,
        }),
      );
    }
    // Deceleration
    for (let i = 0; i < 6; i++) {
      detector.feed(sample({ accelMagnitude: 2, gyroMagnitude: 20, timestamp: 1160 + i * 20 }));
    }
    expect(onSwing).toHaveBeenCalledTimes(1);
    const ev = onSwing.mock.calls[0][0];
    expect(ev.sessionId).toBe('ABC123');
    expect(ev.intensity).toBeGreaterThan(0.3);
    expect(ev.intensity).toBeLessThanOrEqual(1);
    expect(ev.source).toBe('motion');
  });
});
