import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BowlerController, runUpDistance, timeToRelease, type BowlerEvent } from '../BowlerController';
import { BOWLER_CLIPS, BOWLER_MOTION } from '../bowlerConfig';

function make() {
  const root = new THREE.Group();
  const model = new THREE.Group();
  const socket = new THREE.Object3D();
  socket.name = 'BallSocket';
  const ball = new THREE.Object3D();
  ball.name = 'BowlerBall';
  socket.add(ball);
  model.add(socket);
  root.add(model);
  const clips = BOWLER_CLIPS.map((n) => new THREE.AnimationClip(n, BOWLER_MOTION.clips[n].duration, []));
  const c = new BowlerController(root, clips);
  const events: BowlerEvent[] = [];
  c.on((e) => events.push(e));
  return { c, root, events, ball };
}
const run = (c: BowlerController, seconds: number, dt: number) => {
  for (let t = 0; t < seconds - 1e-9; t += dt) c.update(dt);
};

describe('BowlerController', () => {
  it.each([1 / 240, 1 / 60, 1 / 23, 0.1])('releases at the exact time and place with a %f s frame', (dt) => {
    const { c, root, events, ball } = make();
    c.play('idle');
    c.bowl({ x: 0.34, z: -8.99 });
    expect(ball.visible).toBe(true);
    let t = 0;
    let hit: Extract<BowlerEvent, { type: 'ball_release' }> | undefined;
    while (!hit && t < 5) {
      c.update(dt);
      t += dt;
      hit = events.find((e) => e.type === 'ball_release') as typeof hit;
    }
    expect(t - hit!.lateBy).toBeCloseTo(timeToRelease(), 1);
    expect(hit!.lateBy).toBeLessThanOrEqual(dt + 1e-9);
    // the test rig has no pose, so the reported point is the root itself at release
    const [ox, , oz] = BOWLER_MOTION.release.offset;
    expect(hit!.position.x + ox).toBeCloseTo(0.34, 2);
    expect(hit!.position.z + oz).toBeCloseTo(-8.99, 2);
    expect(ball.visible).toBe(false);
    run(c, 3, dt);
    expect(events.filter((e) => e.type === 'ball_release')).toHaveLength(1);
    expect(root.position.z).toBeGreaterThan(-8.99);
  });

  it('reports lateness in real seconds at any speed', () => {
    const { c, events } = make();
    c.speed = 0.5;
    c.play('ball_release', { speed: 0.8 });
    let t = 0;
    while (!events.some((e) => e.type === 'ball_release') && t < 2) { c.update(0.05); t += 0.05; }
    const e = events.find((x) => x.type === 'ball_release') as Extract<BowlerEvent, { type: 'ball_release' }>;
    expect(t - e.lateBy).toBeCloseTo(BOWLER_MOTION.release.time / 0.4, 6);
  });

  it('plays the action in order', () => {
    const { c, events } = make();
    c.bowl();
    run(c, 6, 1 / 60);
    expect(events.filter((e) => e.type === 'clip_start').map((e) => (e as { clip: string }).clip)).toEqual([
      'run_up', 'gather', 'delivery_stride', 'ball_release', 'follow_through',
    ]);
  });

  it('honours playback speed and freezes at 0', () => {
    const { c, root } = make();
    c.play('run_up');
    c.speed = 0.5;
    run(c, 1.2, 1 / 60);
    expect(root.position.z).toBeCloseTo(3.36, 1);
    const z = root.position.z;
    c.speed = 0;
    run(c, 1, 1 / 60);
    expect(root.position.z).toBe(z);
  });

  it('loops the run-up at constant speed and can run on the spot', () => {
    const { c, root } = make();
    c.play('run_up');
    run(c, 3, 1 / 60);
    expect(root.position.z).toBeCloseTo(5.6 * 3, 1);
    c.rootMotion = false;
    c.place(0, 0);
    run(c, 1, 1 / 60);
    expect(root.position.z).toBe(0);
  });

  it('turns round and keeps walking back', () => {
    const { c, root } = make();
    c.play('return');
    run(c, 10, 1 / 60);
    expect(Math.abs(THREE.MathUtils.radToDeg(root.rotation.y))).toBeCloseTo(180, 1);
    expect(root.position.z).toBeLessThan(-12);
    expect(Math.abs(root.position.x)).toBeLessThan(0.3);
  });

  it('has a run-up that fits the game', () => {
    expect(runUpDistance()).toBeGreaterThan(9);
    expect(timeToRelease()).toBeGreaterThan(1.8);
    expect(timeToRelease()).toBeLessThan(3);
  });
});
