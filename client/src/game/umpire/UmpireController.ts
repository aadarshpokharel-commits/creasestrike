import * as THREE from 'three';
import { UMPIRE_CONFIG, UMPIRE_MOTION, type UmpireClip, type UmpireSignal } from './umpireConfig';

export type UmpireEvent =
  | { type: 'clip_start'; clip: UmpireClip }
  | { type: 'clip_end'; clip: UmpireClip }
  | { type: 'arrived' };

interface Layer {
  clip: UmpireClip;
  action: THREE.AnimationAction;
  time: number;
  loop: boolean;
  speed: number;
  weight: number;
  /** Weight when the current cross-fade began. */
  from: number;
}

/**
 * Plays the umpire's clips on an AnimationMixer and gives his signals.
 *
 * Blend weights are kept here and always add up to one, so a signal can interrupt another at any moment
 * without the model dipping towards its bind pose.
 */
export class UmpireController {
  readonly mixer: THREE.AnimationMixer;
  /** Global playback rate. 0 freezes the umpire. */
  speed = 1;

  private actions = new Map<UmpireClip, THREE.AnimationAction>();
  private layers: Layer[] = [];
  private fade = { t: 1, duration: 0 };
  private queue: UmpireSignal[] = [];
  private walk: { x: number; z: number; heading: number } | null = null;
  private listeners = new Set<(e: UmpireEvent) => void>();

  /** @param root object that is moved through the world; the GLB scene is it or a child of it */
  constructor(readonly root: THREE.Object3D, clips: THREE.AnimationClip[]) {
    this.mixer = new THREE.AnimationMixer(root);
    for (const clip of clips) {
      const action = this.mixer.clipAction(clip);
      action.paused = true;
      this.actions.set(clip.name as UmpireClip, action);
    }
  }

  private get current(): Layer | undefined { return this.layers[this.layers.length - 1]; }
  get clip(): UmpireClip | null { return this.current?.clip ?? null; }
  get time(): number { return this.current?.time ?? 0; }
  /** Current blend weights, newest last. */
  get weights(): { clip: UmpireClip; weight: number }[] { return this.layers.map(({ clip, weight }) => ({ clip, weight })); }

  on(listener: (e: UmpireEvent) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** Put the umpire somewhere without animating the move. heading 0 faces +Z. */
  place(x: number, z: number, headingDeg = 0): void {
    this.walk = null;
    this.root.position.set(x, 0, z);
    this.root.rotation.set(0, THREE.MathUtils.degToRad(headingDeg), 0);
  }

  play(clip: UmpireClip, options: { fade?: number; speed?: number; loop?: boolean } = {}): void {
    this.queue = [];
    this.walk = null;
    this.enter(clip, options.fade ?? UMPIRE_CONFIG.fadeIn[clip], options.loop, options.speed);
  }

  /** Give one signal, or several in turn, then lower the arms and stand easy. */
  signal(first: UmpireSignal, ...then: UmpireSignal[]): void {
    this.play(first);
    this.queue = then;
  }

  signalFour(): void { this.signal('four_signal'); }
  signalSix(): void { this.signal('six_signal'); }
  signalOut(): void { this.signal('out_signal'); }
  signalNoBall(): void { this.signal('no_ball_signal'); }
  signalWide(): void { this.signal('wide_signal'); }
  signalDeadBall(): void { this.signal('dead_ball'); }
  signalOver(): void { this.signal('over_signal'); }
  /** Lower the arms from whatever he is doing. */
  returnToIdle(): void { this.play('return_to_idle'); }

  /** Walk to a point, then stand facing headingDeg. */
  walkTo(x: number, z: number, headingDeg = 0): void {
    this.play('walk');
    this.walk = { x, z, heading: headingDeg };
  }

  update(delta: number): void {
    const dt = Math.max(0, delta) * this.speed;
    if (dt > 0) {
      this.step(dt);
      for (const l of this.layers) {
        if (l === this.current) continue;
        const { duration } = UMPIRE_MOTION.clips[l.clip];
        const t = l.time + dt * l.speed;
        l.time = l.loop ? t % duration : Math.min(t, duration);
      }
      this.advance(dt);
      this.blend(dt);
    }
    this.pose();
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
    this.listeners.clear();
    this.layers = [];
  }

  private emit(e: UmpireEvent): void { for (const l of [...this.listeners]) l(e); }

  /** Clip time, carrying any remainder into the next clip. */
  private advance(dt: number): void {
    let left = dt;
    for (let guard = 0; left > 1e-9 && guard < 16; guard++) {
      const cur = this.current;
      if (!cur || cur.speed <= 0) return;
      const { duration } = UMPIRE_MOTION.clips[cur.clip];
      if (cur.loop) { cur.time = (cur.time + left * cur.speed) % duration; return; }
      const used = Math.min(left, (duration - cur.time) / cur.speed);
      cur.time += used * cur.speed;
      left -= used;
      if (cur.time < duration - 1e-9) return;
      this.emit({ type: 'clip_end', clip: cur.clip });
      if (this.current !== cur) return; // a listener started something else
      const next = this.queue.shift();
      if (next) this.enter(next, UMPIRE_CONFIG.betweenSignals);
      else if (cur.clip === 'return_to_idle') this.enter('idle', 0);
      else this.enter('return_to_idle', UMPIRE_CONFIG.fadeIn.return_to_idle);
    }
  }

  private step(dt: number): void {
    const w = this.walk;
    if (!w || !this.current) return;
    const p = this.root.position;
    const dx = w.x - p.x;
    const dz = w.z - p.z;
    const left = Math.hypot(dx, dz);
    const move = Math.min(left, (UMPIRE_MOTION.clips.walk.speed ?? 0) * this.current.speed * dt);
    if (left > 1e-6) {
      p.x += (dx / left) * move;
      p.z += (dz / left) * move;
    }
    const arrived = left - move < 1e-6;
    const goal = arrived ? THREE.MathUtils.degToRad(w.heading) : Math.atan2(dx, dz);
    const turn = Math.atan2(Math.sin(goal - this.root.rotation.y), Math.cos(goal - this.root.rotation.y));
    const most = THREE.MathUtils.degToRad(UMPIRE_CONFIG.turnDegPerSecond) * dt;
    this.root.rotation.y += THREE.MathUtils.clamp(turn, -most, most);
    if (arrived && Math.abs(turn) <= most) {
      this.walk = null;
      this.enter('idle', UMPIRE_CONFIG.fadeIn.idle);
      this.emit({ type: 'arrived' });
    }
  }

  private blend(dt: number): void {
    const f = this.fade;
    if (this.layers.length < 2) return;
    f.t = f.duration > 0 ? Math.min(1, f.t + dt / f.duration) : 1;
    const k = f.t * f.t * (3 - 2 * f.t);
    for (const l of this.layers) l.weight = l === this.current ? l.from + (1 - l.from) * k : l.from * (1 - k);
    if (f.t >= 1) this.dropOld();
  }

  private dropOld(): void {
    const cur = this.current!;
    for (const l of this.layers) if (l !== cur) l.action.stop();
    cur.weight = 1;
    this.layers = [cur];
  }

  private pose(): void {
    for (const l of this.layers) {
      l.action.time = l.time;
      l.action.setEffectiveWeight(l.weight);
    }
    this.mixer.update(0);
  }

  private enter(clip: UmpireClip, fade: number, loop: boolean = UMPIRE_MOTION.clips[clip].loop, speed = 1): void {
    const action = this.actions.get(clip);
    if (!action) throw new Error(`Umpire clip "${clip}" is missing from the model`);
    // one action can hold only one pose, so replaying a clip restarts it with the weight it already had
    const again = this.layers.find((l) => l.clip === clip);
    this.layers = this.layers.filter((l) => l !== again);
    const first = !this.layers.length;
    for (const l of this.layers) l.from = l.weight;
    const from = first ? 1 : (again?.weight ?? 0);
    if (!again) { action.reset(); action.paused = true; action.play(); }
    this.layers.push({ clip, action, time: 0, loop, speed, weight: from, from });
    this.fade = { t: 0, duration: fade };
    if (fade <= 0) this.dropOld();
    this.pose();
    this.emit({ type: 'clip_start', clip });
  }
}
