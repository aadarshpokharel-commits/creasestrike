/**
 * Every movement here comes from the simulated phone in debug/syntheticPhone.ts. It shows the recogniser does what it
 * was designed to do; it says nothing about how well a real phone in a real hand will work.
 */
import { describe, expect, it } from 'vitest';
import { MOTION_PRESETS, cleanMotionSettings } from '@creasestrike/shared';
import { MotionPipeline } from '../MotionPipeline';
import { measure, replay, setUp, type Trial } from '../debug/accuracy';
import { fromRow, parseRecording, toRow } from '../debug/recording';
import { playStroke, type StrokeName } from '../debug/syntheticPhone';

const DRIVES: StrokeName[] = ['straight_drive', 'cover_drive', 'on_drive'];
const CROSS: StrokeName[] = ['pull_shot', 'hook_shot', 'cut_shot', 'square_cut', 'late_cut'];
const ALL: StrokeName[] = [...DRIVES, ...CROSS, 'lofted_shot', 'sweep_shot', 'defensive'];
const right = (names: StrokeName[], make: (seed: number) => Trial, n = 12) => {
  const s = measure(names, n, (i) => make(500 + i));
  return { detected: s.detected / s.played, right: s.right / s.played, extra: s.extra / s.played, s };
};
/** One stroke by one player, as recognised. */
const play = (name: StrokeName, t: Trial, power = 1) => {
  const s = setUp(t);
  return s.run(s.film((b) => { playStroke(b, name, s.player, power); })).finals.at(-1);
};
const seeds = Array.from({ length: 12 }, (_, i) => 700 + i);
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

describe('Strokes', () => {
  it('forward and vertical swings become the drive they were aimed as', () => {
    const r = right(DRIVES, (seed) => ({ seed }));
    expect(r.detected).toBeGreaterThan(0.95);
    expect(r.right).toBeGreaterThan(0.85);
  });
  it('horizontal swings become pulls, hooks and cuts, by direction and height', () => {
    expect(right(CROSS, (seed) => ({ seed })).right).toBeGreaterThan(0.85);
  });
  it('an upward swing is a lofted drive and a low sideways one is a sweep', () => {
    expect(right(['lofted_shot', 'sweep_shot'], (seed) => ({ seed })).right).toBeGreaterThan(0.8);
  });
  it('works the same for left-handers', () => {
    expect(right(ALL, (seed) => ({ seed, side: -1 }), 8).right).toBeGreaterThan(0.85);
  });
  it('one swing is one stroke', () => {
    expect(right(ALL, (seed) => ({ seed }), 8).extra).toBeLessThan(0.03);
  });
  it('finds the moment of impact', () => {
    const { s } = right([...DRIVES, 'pull_shot'], (seed) => ({ seed }));
    const errors = s.timing.map(Math.abs).sort((a, b) => a - b);
    expect(errors[Math.floor(errors.length * 0.9)]).toBeLessThan(20);
  });
});

describe('Power', () => {
  const power = (name: StrokeName, k: number) => mean(seeds.map((seed) => play(name, { seed }, k)?.power ?? 0));
  it('grows from a slow swing to a fast one, without every swing being full power', () => {
    const [slow, usual, fast] = [power('straight_drive', 0.6), power('straight_drive', 1), power('straight_drive', 1.4)];
    expect(slow).toBeLessThan(usual - 0.1);
    expect(fast).toBeGreaterThan(usual + 0.08);
    expect(usual).toBeLessThan(0.95);
    expect(fast).toBeLessThanOrEqual(1);
  });
  it('is small for a defensive push', () => {
    expect(power('defensive', 1)).toBeLessThan(0.3);
  });
});

describe('Movements that are not strokes', () => {
  const quiet = (act: (s: ReturnType<typeof setUp>) => Parameters<ReturnType<typeof setUp>['film']>[0]) =>
    seeds.map((seed) => { const s = setUp({ seed }); return s.run(s.film(act(s))).finals; });
  it('standing ready', () => expect(quiet(() => (b) => { b.hold(15_000); }).flat()).toHaveLength(0));
  it('an accidental shake', () => {
    expect(quiet((s) => (b) => { b.shake(900, [s.rng() - 0.5, s.rng() - 0.5, s.rng() - 0.5], 8, 6); }).flat()).toHaveLength(0);
  });
  it('turning the phone in the hand', () => expect(quiet(() => (b) => { b.twist(140, 300).hold(300).twist(-140, 350); }).flat()).toHaveLength(0));
  it('tapping the bat', () => {
    expect(quiet(() => (b) => { for (let i = 0; i < 4; i++) b.turn([1, 0, 0], -12, 190).turn([1, 0, 0], 12, 170).hold(150); }).flat()).toHaveLength(0);
  });
  it('lowering a raised bat is never an attacking shot', () => {
    const got = quiet(() => (b) => { b.turn([1, 0, 0], -90, 420).hold(500).turn([1, 0, 0], 85, 1300); }).flat();
    expect(got.every((s) => s.motion.shot === 'defensive' && s.power < 0.2)).toBe(true);
  });
});

describe('Different and poor phones', () => {
  it('learns upside-down gravity and a different axis order', () => {
    expect(right(DRIVES, (seed) => ({ seed, ios: true, phone: { conventions: { gyroOrder: 'xyz', gyroUnit: 'deg', accelSign: -1 } } }), 8).right).toBeGreaterThan(0.8);
    expect(right(DRIVES, (seed) => ({ seed, phone: { conventions: { gyroOrder: 'zxy', gyroUnit: 'deg', accelSign: 1 } } }), 8).right).toBeGreaterThan(0.8);
  });
  it('manages with 30 noisy readings a second and some lost', () => {
    expect(right(ALL, (seed) => ({ seed, phone: { hz: 30, gyroNoiseDps: 4, accelNoise: 0.5, jitter: 0.35, loss: 0.04 } }), 8).right).toBeGreaterThan(0.75);
  });
  it('falls back to orientation without a gyroscope', () => {
    expect(right(ALL, (seed) => ({ seed, phone: { noGyro: true } }), 8).right).toBeGreaterThan(0.8);
  });
  it('refuses to calibrate a phone that reports no rotation at all', () => {
    expect(setUp({ seed: 3, phone: { noGyro: true, noOrientation: true } }).result).toBeNull();
  });
  it('does not join a swing across missing readings', () => {
    const s = setUp({ seed: 5 });
    let hit = 0;
    const raw = s.film((b) => { hit = playStroke(b, 'straight_drive', s.player); });
    const holed = raw.filter((r) => r.t < 200_000 + hit - 160 || r.t > 200_000 + hit + 260);
    expect(s.run(holed).finals).toHaveLength(0);
  });
  it('drops a half-made stroke when the page is hidden', () => {
    const s = setUp({ seed: 6 });
    let hit = 0;
    const raw = s.film((b) => { hit = playStroke(b, 'straight_drive', s.player); });
    let finals = 0;
    const pipe = new MotionPipeline(s.result!.profile, MOTION_PRESETS.normal, { onSwing: (x) => { if (x.motion.final) finals++; } });
    for (const r of raw) { if (r.t > 200_000 + hit - 40) { pipe.interrupt(); break; } pipe.feed(r); }
    expect(finals).toBe(0);
  });
});

describe('Settings and recordings', () => {
  it('keeps settings inside safe limits', () => {
    expect(cleanMotionSettings({ preset: 'custom', swingSensitivity: 99, smoothing: 'x', responseMs: NaN })).toMatchObject({ swingSensitivity: 1.8, smoothing: MOTION_PRESETS.normal.smoothing, responseMs: 45 });
    expect(cleanMotionSettings(null)).toEqual(MOTION_PRESETS.normal);
  });
  it('turns the same swing into more power when asked to', () => {
    const at = (powerSensitivity: number) => play('straight_drive', { seed: 9, speed: 0.75, settings: { ...MOTION_PRESETS.normal, preset: 'custom', powerSensitivity } })!.power;
    expect(at(1.5)).toBeGreaterThan(at(0.7));
  });
  it('replays a saved recording to the same answer', () => {
    const s = setUp({ seed: 11 });
    const raw = s.film((b) => { playStroke(b, 'cover_drive', s.player); });
    const file = JSON.stringify({ format: 'creasestrike-motion', version: 1, recordedAt: '', source: 'simulated', device: '', label: '', profile: s.result!.profile, settings: MOTION_PRESETS.normal, rows: raw.map(toRow) });
    const back = parseRecording(file)!;
    const again = replay(back.rows.map(fromRow), back.profile).finals;
    expect(again.map((f) => f.motion.shot)).toEqual(s.run(raw).finals.map((f) => f.motion.shot));
    expect(parseRecording('{"format":"other"}')).toBeNull();
  });
  it('reads a sample far faster than a phone can send one', () => {
    const s = setUp({ seed: 12 });
    expect(s.run(s.film((b) => { b.hold(20_000); })).microsPerSample).toBeLessThan(500);
  });
});
