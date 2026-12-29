import * as THREE from 'three';
import { BOWLER_CONFIG, BOWLER_MOTION, type BowlerClip, type ClipMotion } from './bowlerConfig';

export interface ReleaseEvent {
  type: 'ball_release';
  /** World position of the ball centre at the exact release time. */
  position: THREE.Vector3;
  /** Seconds between the exact release time and the frame that reported it. */
  lateBy: number;
}
export type BowlerEvent =
  | ReleaseEvent
  | { type: 'clip_start'; clip: BowlerClip }
  | { type: 'clip_end'; clip: BowlerClip };

export interface PlayOptions {
  fade?: number;
  speed?: number;
  loop?: boolean;
  startAt?: number;
  /** Clips to run back to back afterwards. */
  next?: BowlerClip[];
}

interface Playing {
  clip: BowlerClip;
  time: number;
  loop: boolean;
  speed: number;
  /** Heading and root-motion sample at the clip's start, so travel is added relative to them. */
  heading: number;
  cycles: number;
  maxCycles: number;
  accelerate: boolean;
}

/** Linear read of a root-motion curve. */
export function sampleRootMotion(clip: ClipMotion, time: number): [number, number, number] {
  const { fps, samples } = clip.rootMotion;
  const f = Math.min(Math.max(time * fps, 0), samples.length - 1);
  const i = Math.min(Math.floor(f), samples.length - 2);
  if (i < 0) return [samples[0][0], samples[0][1], samples[0][2]];
  const k = f - i;
  const [a, b] = [samples[i], samples[i + 1]];
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

const forwardOf = (clip: BowlerClip, time = BOWLER_MOTION.clips[clip].duration) =>
  sampleRootMotion(BOWLER_MOTION.clips[clip], time)[1];

/** Metres from the first run-up step to the ball leaving the hand. */
export function runUpDistance(cycles: number = BOWLER_CONFIG.runCycles): number {
  return (
    cycles * forwardOf('run_up') +
    forwardOf('gather') +
    forwardOf('delivery_stride') +
    forwardOf('ball_release', BOWLER_MOTION.release.time) +
    BOWLER_MOTION.release.offset[2]
  );
}

const runRate = (cyclesDone: number) => {
  const { runStartRate, runAccelCycles } = BOWLER_CONFIG;
  return runStartRate + (1 - runStartRate) * THREE.MathUtils.smoothstep(cyclesDone, 0, runAccelCycles);
};

/** Seconds from bowl() to release at speed 1. */
export function timeToRelease(cycles: number = BOWLER_CONFIG.runCycles): number {
  const { clips, release } = BOWLER_MOTION;
  let t = 0;
  const steps = 400;
  for (let i = 0; i < steps; i++) t += ((cycles / steps) * clips.run_up.duration) / runRate(((i + 0.5) * cycles) / steps);
  return t + clips.gather.duration + clips.delivery_stride.duration + release.time;
}

/**
 * Plays the bowler's clips on an AnimationMixer.
 *
 * Clip time is advanced here rather than by the mixer: leftover time carries into the next clip, so the
 * action has no dropped or repeated frames and the release instant is exact at any frame rate.
 * Travel comes from the baked root-motion curves, which keeps planted feet still at any speed.
 */
export class BowlerController {
  readonly mixer: THREE.AnimationMixer;
  /** Global playback rate. 0 freezes the bowler. */
  speed = 1;
  /** False plays every clip on the spot. */
  rootMotion = true;
  readonly ball: THREE.Object3D | null;

  private actions = new Map<BowlerClip, THREE.AnimationAction>();
  private fading: { action: THREE.AnimationAction; duration: number; loop: boolean }[] = [];
  private current: Playing | null = null;
  private queue: BowlerClip[] = [];
  private listeners = new Set<(e: BowlerEvent) => void>();

  /** @param root object that is moved through the world; the GLB scene is it or a child of it */
  constructor(readonly root: THREE.Object3D, clips: THREE.AnimationClip[]) {
    this.mixer = new THREE.AnimationMixer(root);
    for (const clip of clips) {
      const action = this.mixer.clipAction(clip);
      action.paused = true;
      this.actions.set(clip.name as BowlerClip, action);
    }
    this.ball = root.getObjectByName(BOWLER_CONFIG.bones.ball) ?? null;
  }

  get clip(): BowlerClip | null { return this.current?.clip ?? null; }
  get time(): number { return this.current?.time ?? 0; }

  on(listener: (e: BowlerEvent) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** Put the bowler somewhere without animating the move. heading 0 faces +Z. */
  place(x: number, z: number, headingDeg = 0): void {
    this.root.position.set(x, 0, z);
    this.root.rotation.set(0, THREE.MathUtils.degToRad(headingDeg), 0);
    if (this.current) this.current.heading = headingDeg - sampleRootMotion(BOWLER_MOTION.clips[this.current.clip], this.current.time)[2];
  }

  setBallVisible(visible: boolean): void {
    if (this.ball) this.ball.visible = visible;
  }

  play(clip: BowlerClip, options: PlayOptions = {}): void {
    this.queue = [...(options.next ?? [])];
    this.enter(clip, options.fade ?? BOWLER_CONFIG.fadeIn[clip], options.startAt ?? 0);
    const cur = this.current!;
    cur.loop = options.loop ?? BOWLER_MOTION.clips[clip].loop;
    cur.speed = options.speed ?? 1;
  }

  /** Changes the rate of the clip that is playing. */
  setRate(speed: number): void { if (this.current) this.current.speed = speed; }

  /** Run in and bowl. With a target, the bowler is placed so the ball leaves the hand exactly there. */
  bowl(target?: { x: number; z: number }, cycles: number = BOWLER_CONFIG.runCycles): void {
    if (target) this.place(...this.markFor(target, cycles));
    this.setBallVisible(true);
    this.play('run_up', { next: [...BOWLER_CONFIG.action] });
    this.current!.maxCycles = cycles;
    this.current!.accelerate = true;
  }

  /** Where to stand so that bowl() releases above the target point: [x, z]. */
  markFor(target: { x: number; z: number }, cycles: number = BOWLER_CONFIG.runCycles): [number, number] {
    return [target.x - BOWLER_MOTION.release.offset[0], target.z - runUpDistance(cycles)];
  }

  update(delta: number): void {
    let left = Math.max(0, delta) * this.speed;
    const released: ReleaseEvent[] = [];
    for (let guard = 0; this.current && left > 1e-9 && guard < 64; guard++) {
      const cur = this.current;
      const info = BOWLER_MOTION.clips[cur.clip];
      const rate = cur.speed * (cur.accelerate ? runRate(cur.cycles + cur.time / info.duration) : 1);
      if (rate <= 0) break;
      // small slices keep the accelerating run-up independent of frame rate
      const slice = cur.accelerate ? Math.min(left, 1 / 240) : left;
      const from = cur.time;
      const to = Math.min(info.duration, from + slice * rate);
      const used = (to - from) / rate;
      const { release } = BOWLER_MOTION;
      if (cur.clip === release.clip && from < release.time && to >= release.time) {
        this.travel(cur, from, release.time);
        cur.time = release.time;
        this.pose();
        released.push({ type: 'ball_release', position: this.ballWorld(), lateBy: Math.max(0, left - (release.time - from) / rate) / this.speed });
        this.travel(cur, release.time, to);
      } else {
        this.travel(cur, from, to);
      }
      cur.time = to;
      left -= used;
      if (to < info.duration - 1e-9) continue;

      cur.cycles++;
      const loops = cur.maxCycles > 0 ? cur.cycles < cur.maxCycles : cur.loop;
      if (loops) {
        cur.time = info.loopStart ?? 0;
        cur.heading += info.loopStart ? 0 : sampleRootMotion(info, info.duration)[2];
        continue;
      }
      this.emit({ type: 'clip_end', clip: cur.clip });
      if (this.current !== cur) break; // a listener started something else
      const next = this.queue.shift();
      if (!next) break; // hold the last pose
      const speed = cur.speed;
      this.enter(next, 0, 0);
      this.current!.speed = speed;
    }
    for (const f of this.fading) {
      const t = f.action.time + delta * this.speed;
      f.action.time = f.loop ? t % f.duration : Math.min(t, f.duration);
    }
    this.mixer.update(delta * this.speed);
    this.pose();
    this.fading = this.fading.filter((f) => f.action.getEffectiveWeight() > 0.001 || (f.action.stop(), false));
    for (const e of released) {
      this.setBallVisible(false);
      this.emit(e);
    }
  }

  /** World position of the ball centre in the hand. */
  ballWorld(target = new THREE.Vector3()): THREE.Vector3 {
    this.root.updateWorldMatrix(true, true);
    return (this.root.getObjectByName(BOWLER_CONFIG.bones.ballSocket) ?? this.root).getWorldPosition(target);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
    this.listeners.clear();
    this.current = null;
  }

  private emit(e: BowlerEvent): void { for (const l of [...this.listeners]) l(e); }

  private pose(): void {
    const cur = this.current;
    if (!cur) return;
    const action = this.actions.get(cur.clip);
    if (action) { action.time = cur.time; this.mixer.update(0); }
  }

  private travel(cur: Playing, from: number, to: number): void {
    if (!this.rootMotion) return;
    const info = BOWLER_MOTION.clips[cur.clip];
    const a = sampleRootMotion(info, from);
    const b = sampleRootMotion(info, to);
    const h = THREE.MathUtils.degToRad(cur.heading);
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    this.root.position.x += dx * Math.cos(h) + dz * Math.sin(h);
    this.root.position.z += -dx * Math.sin(h) + dz * Math.cos(h);
    this.root.rotation.y = h + THREE.MathUtils.degToRad(b[2]);
  }

  private enter(clip: BowlerClip, fade: number, startAt: number): void {
    const prev = this.current;
    const action = this.actions.get(clip);
    if (!action) throw new Error(`Bowler clip "${clip}" is missing from the model`);
    this.fading = this.fading.filter((f) => f.action !== action);
    if (prev) {
      const old = this.actions.get(prev.clip)!;
      if (old !== action) {
        if (fade > 0) {
          old.fadeOut(fade);
          this.fading.push({ action: old, duration: BOWLER_MOTION.clips[prev.clip].duration, loop: prev.loop });
        } else {
          old.stop();
        }
      }
    }
    const heading = THREE.MathUtils.radToDeg(this.root.rotation.y);
    action.reset();
    action.paused = true;
    action.setEffectiveWeight(1);
    if (prev && prev.clip !== clip && fade > 0) action.fadeIn(fade);
    action.play();
    this.current = { clip, time: startAt, loop: false, speed: 1, heading: heading - sampleRootMotion(BOWLER_MOTION.clips[clip], startAt)[2], cycles: 0, maxCycles: 0, accelerate: false };
    this.pose();
    this.emit({ type: 'clip_start', clip });
  }
}
