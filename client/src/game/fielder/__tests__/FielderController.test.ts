import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CONTACT_TIME, HAND_CLIPS, FielderManager, STEP, createDeliverySpec, createRng, MatchBall, type Fielder } from '@creasestrike/shared';
import { FielderController } from '../FielderController';
import { FIELDER_CLIPS, FIELDER_CONFIG } from '../fielderConfig';

/** The shipped model, without its pictures, which Node cannot decode. */
async function load(): Promise<GLTF> {
  const file = readFileSync(fileURLToPath(new URL('../../../../public/models/fielders/fielder.glb', import.meta.url)));
  const size = file.readUInt32LE(12);
  const json = JSON.parse(file.subarray(20, 20 + size).toString('utf8'));
  delete json.images; delete json.textures; delete json.samplers; delete json.materials;
  json.extensionsUsed = json.extensionsRequired = undefined;
  for (const m of json.meshes) for (const p of m.primitives) delete p.material;
  let text = JSON.stringify(json);
  while (Buffer.byteLength(text) % 4) text += ' ';
  const head = Buffer.alloc(20);
  file.copy(head, 0, 0, 20);
  const body = Buffer.from(text);
  head.writeUInt32LE(body.length, 12);
  const out = Buffer.concat([head, body, file.subarray(20 + size)]);
  out.writeUInt32LE(out.length, 8);
  return new GLTFLoader().parseAsync(new Uint8Array(out).buffer as ArrayBuffer, '');
}

let gltf: GLTF;
beforeAll(async () => { gltf = await load(); }, 30000);
const make = () => {
  const root = new THREE.Group();
  root.add(clone(gltf.scene));
  return new FielderController(root, gltf.animations);
};
const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

interface Frame { i: number; f: Fielder; c: FielderController; time: number; dt: number }
/** Plays one hit ball at 60 frames a second with a model on every fielder. */
function show(seed: number, side: 1 | -1, onFrame: (x: Frame) => void) {
  const r = createRng(seed);
  const field = new FielderManager(undefined, side);
  const ball = new MatchBall(createDeliverySpec({ id: 't', difficulty: 'easy', rng: r }), { seed, now: () => 0, field });
  const raw = ball as unknown as { stage: string; goLive(kind: string): void };
  const [angle, v] = [r() * 6.283, 9 + r() * 20];
  const pos = { x: 0, y: 0.8, z: 8.3 };
  const vel = { x: Math.sin(angle) * v, y: r() * 14 - 2, z: Math.cos(angle) * v };
  ball.ball = { pos: { ...pos }, vel, bounces: 0 };
  ball.contact = { at: 0, pos, vel, faceness: 1, edge: false, shot: 'straight_drive' };
  raw.stage = 'free';
  raw.goLive('hit');
  const models = field.fielders.slice(0, 9).map(make);
  const dt = 1 / 60;
  for (let t = 0; t < 7; t += dt) {
    ball.advance(dt);
    models.forEach((c, i) => {
      c.follow(field.fielders[i], side, dt, !ball.dead);
      onFrame({ i, f: field.fielders[i], c, time: t, dt });
    });
  }
  return ball;
}

describe('Fielder model in a match', () => {
  it('has every clip, and plays each on its own', () => {
    const c = make();
    for (const clip of FIELDER_CLIPS) {
      c.play(clip);
      for (let i = 0; i < 30; i++) c.update(1 / 60);
      expect(c.layers[0].clip).toBe(clip);
    }
  });

  it('puts the palms you see where the simulation tests them against the ball', () => {
    const gaps: number[] = [];
    let dives = 0;
    for (let seed = 1; seed <= 24; seed++) show(seed, seed % 2 ? 1 : -1, ({ f, c }) => {
      const m = f.move;
      if (!m?.aim || Math.abs(m.time - CONTACT_TIME) > 0.03) return;
      if (f.action === 'dive') dives++;
      c.root.updateMatrixWorld(true);
      const side = seed % 2 ? 1 : -1;
      for (const k of ['left', 'right'] as const) {
        const p = at(c.palms![k]);
        const h = f.hands[k];
        gaps.push(Math.hypot(p.x - h.x * side, p.y - h.y, p.z - h.z));
      }
    });
    gaps.sort((x, y) => x - y);
    expect(gaps.length).toBeGreaterThan(20);
    expect(dives).toBeGreaterThan(0);
    expect(gaps[Math.floor(gaps.length * 0.95)]).toBeLessThan(0.02);
    expect(gaps[gaps.length - 1]).toBeLessThan(0.07);
  });

  it('lets a throw go from the right hand', () => {
    let worst = 0;
    let throws = 0;
    for (let seed = 1; seed <= 10; seed++) show(seed, 1, ({ f, c }) => {
      const m = f.move;
      if (f.action !== 'throw' || !m) return;
      const release = HAND_CLIPS[m.clips[0].clip].release!;
      if (Math.abs(m.time - release) > 0.02) return;
      throws++;
      c.root.updateMatrixWorld(true);
      const p = at(c.palms!.right);
      worst = Math.max(worst, Math.hypot(p.x - f.hands.right.x, p.y - f.hands.right.y, p.z - f.hands.right.z));
    });
    expect(throws).toBeGreaterThan(3);
    expect(worst).toBeLessThan(0.05);
  });

  it('never snaps from one pose to another', () => {
    let worst = { v: 0, what: '' };
    for (let seed = 21; seed <= 27; seed++) {
      const last = new Map<number, { p: THREE.Vector3; hands: THREE.Vector3; head: THREE.Vector3; clip: string }>();
      show(seed, 1, ({ i, f, c, dt, time }) => {
        c.root.updateMatrixWorld(true);
        const now = { p: c.root.position.clone(), hands: at(c.palms!.right), head: at(c.root.getObjectByName('head')!), clip: c.layers[0].clip };
        const was = last.get(i);
        if (was) {
          const v = Math.max(now.hands.distanceTo(was.hands) / 2.6, now.head.distanceTo(was.head)) / dt;
          if (v > worst.v) worst = { v, what: `seed ${seed} t ${time.toFixed(2)} ${f.name} ${was.clip}->${now.clip} hand ${(now.hands.distanceTo(was.hands) / dt).toFixed(1)} head ${(now.head.distanceTo(was.head) / dt).toFixed(1)}` };
        }
        last.set(i, now);
      });
    }
    expect(worst.v, worst.what).toBeLessThan(11);
  });

  it('keeps standing feet on the ground', () => {
    let low = 0;
    show(5, 1, ({ f, c }) => {
      if (f.move) return;
      c.root.updateMatrixWorld(true);
      low = Math.min(low, at(c.root.getObjectByName('foot_l')!).y, at(c.root.getObjectByName('foot_r')!).y);
    });
    expect(low).toBeGreaterThan(-0.05);
  });

  it('matches the config to the file', () => {
    for (const clip of FIELDER_CLIPS) {
      expect(THREE.AnimationClip.findByName(gltf.animations, clip).duration).toBeCloseTo(FIELDER_CONFIG.clips[clip].duration, 2);
    }
    expect(STEP).toBeLessThan(1 / 60);
  });
});
