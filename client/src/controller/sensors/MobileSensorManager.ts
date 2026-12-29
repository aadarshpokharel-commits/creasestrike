import type { RawSample } from '../types';

export type SensorAccess =
  /** Not a secure page, so the browser hides the sensors. */
  | 'insecure'
  | 'unsupported'
  /** The player must allow it with a tap (iPhone). */
  | 'prompt'
  | 'granted'
  | 'denied'
  /** Allowed, but nothing arrives: a computer, or sensors switched off in the browser's site settings. */
  | 'silent';

export interface SensorHealth {
  motion: boolean;
  gyroscope: boolean;
  orientation: boolean;
  hz: number;
  /** From the sensor being read to this code seeing it, ms. */
  delayMs: number;
}

type AskFirst = { requestPermission?: () => Promise<'granted' | 'denied'> };

export const isAppleTouch = () =>
  /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Reads the phone's sensors and passes them on untouched, with honest times. Nothing is ever filled in or invented. */
export class MobileSensorManager {
  readonly health: SensorHealth = { motion: false, gyroscope: false, orientation: false, hz: 0, delayMs: 0 };
  private sample: RawSample = { t: 0, ax: 0, ay: 0, az: 0, ra: NaN, rb: NaN, rg: NaN, oa: NaN, ob: NaN, og: NaN };
  private listener: ((s: RawSample) => void) | null = null;
  private last = -1;
  private silence: number | undefined;

  static support(): SensorAccess {
    if (!window.isSecureContext) return 'insecure';
    if (!('DeviceMotionEvent' in window)) return 'unsupported';
    return typeof (DeviceMotionEvent as unknown as AskFirst).requestPermission === 'function' ? 'prompt' : 'granted';
  }

  /** Must be called straight from a tap: iPhones refuse otherwise. */
  async request(): Promise<SensorAccess> {
    const support = MobileSensorManager.support();
    if (support !== 'prompt') return support;
    try {
      // Both questions are asked in the same tap; Safari shows one dialog for the two
      const orientation = (window.DeviceOrientationEvent as unknown as AskFirst | undefined)?.requestPermission?.().catch(() => 'denied');
      const motion = await (DeviceMotionEvent as unknown as Required<AskFirst>).requestPermission();
      await orientation;
      return motion === 'granted' ? 'granted' : 'denied';
    } catch {
      return 'denied';
    }
  }

  /** The object passed to the listener is reused, so copy it to keep it. */
  start(listener: (s: RawSample) => void, onSilent: () => void): void {
    this.stop();
    this.listener = listener;
    window.addEventListener('deviceorientation', this.onOrientation);
    window.addEventListener('devicemotion', this.onMotion);
    this.silence = window.setTimeout(() => { if (!this.health.motion) onSilent(); }, 1800);
  }

  stop(): void {
    window.clearTimeout(this.silence);
    window.removeEventListener('deviceorientation', this.onOrientation);
    window.removeEventListener('devicemotion', this.onMotion);
    this.listener = null;
    this.last = -1;
  }

  private onOrientation = (e: DeviceOrientationEvent) => {
    if (e.beta === null || e.gamma === null) return;
    this.health.orientation = true;
    this.sample.oa = e.alpha ?? NaN;
    this.sample.ob = e.beta;
    this.sample.og = e.gamma;
  };

  private onMotion = (e: DeviceMotionEvent) => {
    const g = e.accelerationIncludingGravity;
    if (!g || g.x === null || g.y === null || g.z === null) return;
    const { sample: s, health } = this;
    const now = performance.now();
    // Some browsers stamp events with a different clock; then the moment of arrival is the best there is
    const age = now - e.timeStamp;
    s.t = age >= 0 && age < 500 ? e.timeStamp : now;
    if (this.last >= 0 && s.t <= this.last) return;
    s.ax = g.x; s.ay = g.y; s.az = g.z;
    const r = e.rotationRate;
    const turning = r && r.alpha !== null && r.beta !== null && r.gamma !== null;
    s.ra = turning ? r.alpha! : NaN;
    s.rb = turning ? r.beta! : NaN;
    s.rg = turning ? r.gamma! : NaN;
    health.motion = true;
    if (turning) health.gyroscope = true;
    if (this.last >= 0) {
      const rate = 1000 / (s.t - this.last);
      health.hz += (rate - health.hz) * (health.hz ? 0.03 : 1);
    }
    health.delayMs += ((now - s.t) - health.delayMs) * 0.05;
    this.last = s.t;
    this.listener?.(s);
  };
}
