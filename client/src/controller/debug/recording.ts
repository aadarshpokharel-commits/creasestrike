import { type CalibrationProfile, type MotionSettings } from '@creasestrike/shared';
import { isProfile } from '../calibration/MotionCalibrationEngine';
import type { RawSample } from '../types';

/** Real sensor readings kept in a file, so the recogniser can be improved against actual phones and players. */
export interface MotionRecording {
  format: 'creasestrike-motion';
  version: 1;
  recordedAt: string;
  /** 'phone' came from a real device through this game; 'simulated' came from the test generator. */
  source: 'phone' | 'simulated';
  device: string;
  /** Shot the player was asked to play, if any. */
  label: string;
  profile: CalibrationProfile;
  settings: MotionSettings;
  /** t, ax, ay, az, ra, rb, rg, oa, ob, og. Null where the phone gave nothing. */
  rows: (number | null)[][];
}

const round = (v: number) => (Number.isNaN(v) ? null : Math.round(v * 1000) / 1000);
export const toRow = (s: RawSample): (number | null)[] => [s.t, s.ax, s.ay, s.az, s.ra, s.rb, s.rg, s.oa, s.ob, s.og].map(round);
export const fromRow = (r: readonly (number | null)[]): RawSample => {
  const [t, ax, ay, az, ra, rb, rg, oa, ob, og] = r.map((v) => v ?? NaN);
  return { t, ax, ay, az, ra, rb, rg, oa, ob, og };
};

export function parseRecording(text: string): MotionRecording | null {
  try {
    const r = JSON.parse(text) as MotionRecording;
    const good = r.format === 'creasestrike-motion' && r.version === 1 && isProfile(r.profile) && Array.isArray(r.rows)
      && r.rows.length < 200_000 && r.rows.every((x) => Array.isArray(x) && x.length === 10 && x.every((v) => v === null || typeof v === 'number'));
    return good ? r : null;
  } catch {
    return null;
  }
}
