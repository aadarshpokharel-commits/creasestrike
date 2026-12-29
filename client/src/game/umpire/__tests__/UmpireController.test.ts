import * as THREE from 'three';
import type { BallOutcome } from '@creasestrike/shared';
import { describe, expect, it } from 'vitest';
import { UmpireController, type UmpireEvent } from '../UmpireController';
import { UMPIRE_CLIPS, UMPIRE_MOTION, planSignals, signalSeconds, signalsFor, type UmpireSignal } from '../umpireConfig';

function make() {
  const root = new THREE.Group();
  const c = new UmpireController(root, UMPIRE_CLIPS.map((n) => new THREE.AnimationClip(n, UMPIRE_MOTION.clips[n].duration, [])));
  const starts: string[] = [];
  c.on((e: UmpireEvent) => { if (e.type === 'clip_start') starts.push(e.clip); });
  c.play('idle', { fade: 0 });
  return { c, root, starts };
}
const run = (c: UmpireController, seconds: number, dt = 1 / 60) => { for (let t = 0; t < seconds; t += dt) c.update(dt); };
const ball = { isNoBall: false, isWide: false, isWicket: false, isSix: false, isBoundary: false };

describe('UmpireController', () => {
  it.each([
    ['signalFour', 'four_signal'], ['signalSix', 'six_signal'], ['signalOut', 'out_signal'], ['signalNoBall', 'no_ball_signal'],
    ['signalWide', 'wide_signal'], ['signalDeadBall', 'dead_ball'], ['signalOver', 'over_signal'],
  ] as const)('%s plays its clip, then lowers the arms and stands', (fn, clip) => {
    const { c, starts } = make();
    c[fn]();
    run(c, UMPIRE_MOTION.clips[clip].duration + 1.5);
    expect(starts).toEqual(['idle', clip, 'return_to_idle', 'idle']);
  });

  it('gives several signals in order', () => {
    const { c, starts } = make();
    c.signal('no_ball_signal', 'four_signal', 'over_signal');
    run(c, 8);
    expect(starts).toEqual(['idle', 'no_ball_signal', 'four_signal', 'over_signal', 'return_to_idle', 'idle']);
  });

  it('keeps blend weights at one through repeated interruptions', () => {
    const { c } = make();
    const signals = UMPIRE_CLIPS.slice(1, 8) as unknown as UmpireSignal[];
    for (let i = 0; i < 60; i++) {
      c.signal(signals[(i * 3) % 7]);
      for (let k = 0; k < 1 + (i % 9); k++) {
        c.update(1 / 60);
        expect(c.weights.reduce((s, l) => s + l.weight, 0)).toBeCloseTo(1, 9);
      }
    }
  });

  it('freezes at speed 0', () => {
    const { c } = make();
    c.signalOut();
    run(c, 0.5);
    const t = c.time;
    c.speed = 0;
    run(c, 1);
    expect(c.time).toBe(t);
  });

  it('walks to a point at the speed of the clip and turns back to face the batter', () => {
    const { c, root } = make();
    c.walkTo(2, -3, 0);
    run(c, 0.5);
    expect(Math.hypot(root.position.x, root.position.z)).toBeCloseTo(0.5 * UMPIRE_MOTION.clips.walk.speed!, 1);
    run(c, 4);
    expect(root.position.x).toBeCloseTo(2, 6);
    expect(root.position.z).toBeCloseTo(-3, 6);
    expect(Math.cos(root.rotation.y)).toBeCloseTo(1, 6);
    expect(c.clip).toBe('idle');
  });
});

describe('signalsFor', () => {
  it('maps real results to signals', () => {
    expect(signalsFor(ball, false)).toEqual([]);
    expect(signalsFor({ ...ball, isBoundary: true }, false)).toEqual(['four_signal']);
    expect(signalsFor({ ...ball, isBoundary: true, isSix: true }, false)).toEqual(['six_signal']);
    expect(signalsFor({ ...ball, isWicket: true }, true)).toEqual(['out_signal', 'over_signal']);
    expect(signalsFor({ ...ball, isNoBall: true, isBoundary: true }, false)).toEqual(['no_ball_signal', 'four_signal']);
    expect(signalsFor({ ...ball, isWide: true }, false)).toEqual(['wide_signal']);
  });

  it('leaves time for every signal and ends the over only on a legal ball', () => {
    const o = (extra: object) => ({ ...ball, legalDelivery: true, wicketType: null, ...extra }) as unknown as BallOutcome;
    expect(planSignals(o({}), 5)).toMatchObject({ signals: [], hold: 1.5 });
    expect(planSignals(o({}), 6).signals).toEqual(['over_signal']);
    expect(planSignals(o({ isWide: true, legalDelivery: false }), 6).signals).toEqual(['wide_signal']);
    const p = planSignals(o({ isBoundary: true }), 12);
    expect(p.signals).toEqual(['four_signal', 'over_signal']);
    expect(p.hold).toBeCloseTo(p.delay + signalSeconds(p.signals), 6);
  });
});
