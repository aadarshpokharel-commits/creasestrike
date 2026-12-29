import { MOTION_PRESETS, createRng, type CalibrationProfile, type MotionSettings } from '@creasestrike/shared';
import { MotionPipeline, type RecognisedSwing } from '../MotionPipeline';
import { MotionCalibrationEngine, type CalibrationResult } from '../calibration/MotionCalibrationEngine';
import type { RawSample } from '../types';
import { BatScript, STANCE, calibrationScript, goodPhone, playStroke, record, type PhoneModel, type Player, type StrokeName } from './syntheticPhone';

/** Runs calibration on recorded readings. */
export function calibrate(samples: readonly RawSample[], handedness: 'right' | 'left', ios = false): CalibrationResult | null {
  const engine = new MotionCalibrationEngine(handedness, ios);
  for (const s of samples) engine.feed(s);
  return engine.result && engine.step === 'done' ? engine.result : null;
}

export interface Replayed { finals: RecognisedSwing[]; first: Map<number, { swing: RecognisedSwing; t: number }>; finalAt: Map<number, number>; notices: number; cancels: string[]; microsPerSample: number }

/** Plays readings through the same code the phone runs. */
export function replay(samples: readonly RawSample[], profile: CalibrationProfile, settings: MotionSettings = MOTION_PRESETS.normal, warm?: CalibrationResult): Replayed {
  const out: Replayed = { finals: [], first: new Map(), finalAt: new Map(), notices: 0, cancels: [], microsPerSample: 0 };
  let now = 0;
  const pipe = new MotionPipeline(profile, settings, {
    onNotice: () => out.notices++,
    onCancel: (_id, why) => out.cancels.push(why),
    onSwing: (s) => {
      if (!out.first.has(s.motion.id)) out.first.set(s.motion.id, { swing: s, t: now });
      if (!s.motion.final) return;
      const last = out.finals[out.finals.length - 1];
      if (last?.motion.id === s.motion.id) out.finals[out.finals.length - 1] = s;
      else out.finals.push(s);
      out.finalAt.set(s.motion.id, now);
    },
  }, warm);
  const t0 = performance.now();
  for (const s of samples) { now = s.t; pipe.feed(s); }
  out.microsPerSample = ((performance.now() - t0) * 1000) / Math.max(1, samples.length);
  return out;
}

export interface Trial { seed: number; phone?: Partial<PhoneModel>; side?: 1 | -1; spread?: number; speed?: number; ios?: boolean; settings?: MotionSettings }

/** A player and a phone that have been through calibration. */
export function setUp(t: Trial) {
  const rng = createRng(t.seed);
  const player: Player = { side: t.side ?? 1, speed: t.speed ?? 1, spread: t.spread ?? 1, rng, reach: 0.45 + rng() * 0.25 };
  const phone = goodPhone(t.phone);
  const heading = rng() * 6.28;
  const { script, start } = calibrationScript(player);
  const samples = record(script, start, phone, rng, heading);
  const result = calibrate(samples, player.side === 1 ? 'right' : 'left', t.ios);
  const film = (act: (s: BatScript) => void, ms = 500) => {
    const s = new BatScript(STANCE);
    s.reach = player.reach;
    s.hold(ms);
    act(s);
    s.hold(500);
    return record(s, STANCE, phone, rng, heading, 200_000);
  };
  // A saved profile, as after a page reload: the heading is found again from the stance
  const run = (raw: RawSample[]) => replay(raw, result!.profile, t.settings);
  return { player, phone, result, film, run, rng };
}

export interface Score { played: number; detected: number; extra: number; right: number; timing: number[]; lead: number[]; late: number[]; table: Record<string, Record<string, number>> }

/** Plays every stroke many times and counts what came out. */
export function measure(names: readonly StrokeName[], trials: number, make: (i: number) => Trial): Score {
  const score: Score = { played: 0, detected: 0, extra: 0, right: 0, timing: [], lead: [], late: [], table: {} };
  for (let i = 0; i < trials; i++) {
    const s = setUp(make(i));
    for (const name of names) {
      score.played++;
      const row = (score.table[name] ??= {});
      if (!s.result) { row['not calibrated'] = (row['not calibrated'] ?? 0) + 1; continue; }
      let hit = 0;
      const raw = s.film((b) => { hit = playStroke(b, name, s.player); });
      const got = s.run(raw);
      if (!got.finals.length) { row.none = (row.none ?? 0) + 1; continue; }
      score.detected++;
      score.extra += got.finals.length - 1;
      // Everything but the reading nearest the real impact is a false one
      const m = got.finals.map((f) => f.motion).sort((a, b) => Math.abs(a.impactAt - 200_000 - hit) - Math.abs(b.impactAt - 200_000 - hit))[0];
      row[m.shot] = (row[m.shot] ?? 0) + 1;
      if (m.shot === name) score.right++;
      score.timing.push(m.impactAt - 200_000 - hit);
      score.lead.push(200_000 + hit - got.first.get(m.id)!.t);
      score.late.push(got.finalAt.get(m.id)! - 200_000 - hit);
    }
  }
  return score;
}
