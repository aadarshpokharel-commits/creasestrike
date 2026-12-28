export type SensorPermissionState =
  | 'unknown'
  | 'prompt'
  | 'granted'
  | 'denied'
  | 'unsupported'
  | 'insecure_context';

export interface MotionSample {
  /** Linear acceleration without gravity when available, else including gravity */
  ax: number;
  ay: number;
  az: number;
  accelMagnitude: number;
  /** Gyroscope rotation rate in deg/s */
  alphaRate: number;
  betaRate: number;
  gammaRate: number;
  gyroMagnitude: number;
  /** Absolute/relative orientation angles in degrees */
  alpha: number;
  beta: number;
  gamma: number;
  timestamp: number;
  usingLinearAccel: boolean;
}

type SampleListener = (sample: MotionSample) => void;

/**
 * Wraps DeviceMotionEvent & DeviceOrientationEvent with real iOS 13+ permission handling,
 * secure-context detection, Android support, and zero faked sensor readings.
 */
export class MotionSensorService {
  private listeners = new Set<SampleListener>();
  private running = false;
  private latestOrientation = { alpha: 0, beta: 0, gamma: 0 };
  private hasSeenMotionEvent = false;
  private lastSampleTime = 0;

  checkSupport(): SensorPermissionState {
    if (typeof window === 'undefined') return 'unsupported';
    if (!window.isSecureContext && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
      return 'insecure_context';
    }
    if (!('DeviceMotionEvent' in window)) {
      return 'unsupported';
    }
    const DME = DeviceMotionEvent as unknown as { requestPermission?: () => Promise<'granted' | 'denied'> };
    if (typeof DME.requestPermission === 'function') {
      return 'prompt';
    }
    return 'granted';
  }

  async requestPermission(): Promise<SensorPermissionState> {
    if (typeof window === 'undefined') return 'unsupported';
    if (!window.isSecureContext && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
      return 'insecure_context';
    }
    if (!('DeviceMotionEvent' in window)) {
      return 'unsupported';
    }
    const DME = DeviceMotionEvent as unknown as { requestPermission?: () => Promise<'granted' | 'denied'> };
    try {
      if (typeof DME.requestPermission === 'function') {
        const res = await DME.requestPermission();
        if (res !== 'granted') return 'denied';
      }
      const DOE = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<'granted' | 'denied'> };
      if (typeof DOE?.requestPermission === 'function') {
        await DOE.requestPermission().catch(() => 'denied');
      }
      return 'granted';
    } catch {
      return 'denied';
    }
  }

  start(onSample: SampleListener): () => void {
    this.listeners.add(onSample);
    if (!this.running) {
      this.running = true;
      window.addEventListener('deviceorientation', this.handleOrientation, true);
      window.addEventListener('devicemotion', this.handleMotion, true);
    }
    return () => {
      this.listeners.delete(onSample);
      if (this.listeners.size === 0 && this.running) {
        this.running = false;
        window.removeEventListener('deviceorientation', this.handleOrientation, true);
        window.removeEventListener('devicemotion', this.handleMotion, true);
      }
    };
  }

  get receivedRealEvent(): boolean {
    return this.hasSeenMotionEvent;
  }

  private handleOrientation = (e: DeviceOrientationEvent) => {
    this.latestOrientation = {
      alpha: typeof e.alpha === 'number' ? e.alpha : 0,
      beta: typeof e.beta === 'number' ? e.beta : 0,
      gamma: typeof e.gamma === 'number' ? e.gamma : 0,
    };
  };

  private handleMotion = (e: DeviceMotionEvent) => {
    const now = performance.now();
    // Cap slightly above 60Hz to avoid excessive CPU load on high-refresh phones
    if (now - this.lastSampleTime < 12) return;
    this.lastSampleTime = now;

    const lin = e.acceleration;
    const grav = e.accelerationIncludingGravity;
    const hasLin = lin && (lin.x !== null || lin.y !== null || lin.z !== null);

    const ax = hasLin ? lin!.x ?? 0 : grav?.x ?? 0;
    const ay = hasLin ? lin!.y ?? 0 : grav?.y ?? 0;
    const az = hasLin ? lin!.z ?? 0 : grav?.z ?? 0;
    const rawMag = Math.hypot(ax, ay, az);
    const accelMagnitude = hasLin ? rawMag : Math.max(0, Math.abs(rawMag - 9.81));

    const rot = e.rotationRate;
    const alphaRate = rot?.alpha ?? 0;
    const betaRate = rot?.beta ?? 0;
    const gammaRate = rot?.gamma ?? 0;
    const gyroMagnitude = Math.hypot(alphaRate, betaRate, gammaRate);

    if (rawMag > 0 || gyroMagnitude > 0) {
      this.hasSeenMotionEvent = true;
    }

    const sample: MotionSample = {
      ax,
      ay,
      az,
      accelMagnitude,
      alphaRate,
      betaRate,
      gammaRate,
      gyroMagnitude,
      alpha: this.latestOrientation.alpha,
      beta: this.latestOrientation.beta,
      gamma: this.latestOrientation.gamma,
      timestamp: Date.now(),
      usingLinearAccel: Boolean(hasLin),
    };

    for (const listener of this.listeners) {
      listener(sample);
    }
  };
}
