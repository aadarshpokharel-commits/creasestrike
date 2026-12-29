import * as THREE from 'three';
import { CONTACT_TIME, FielderAI, HAND_CLIPS, HAND_FPS, type Fielder } from '@creasestrike/shared';
import { FIELDER_CLIPS, FIELDER_CONFIG, type FielderClip } from './fielderConfig';

export interface FielderPlayOptions { loop?: boolean; speed?: number; startAt?: number }
type Part = 'legs' | 'body';
interface Layer { clip: FielderClip; time: number; weight: number }

const smooth = (x: number) => { const t = THREE.MathUtils.clamp(x, 0, 1); return t * t * (3 - 2 * t); };
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const V = () => new THREE.Vector3();
const Q = () => new THREE.Quaternion();
const [a, b, c, palm, goal, u, v, axis] = Array.from({ length: 8 }, V);
const [q1, q2, q3, keep] = Array.from({ length: 4 }, Q);

/**
 * Drives one fielder model.
 *
 * In a match `follow` shows a simulated fielder: same place, same clip, same clip time, and arms moved so the
 * model's palms are where the simulation tests them against the ball. On its own, `play` runs any clip.
 */
export class FielderController {
  readonly mixer: THREE.AnimationMixer;
  readonly palms: { left: THREE.Object3D; right: THREE.Object3D } | null;
  speed = 1;
  /** What is playing, strongest clip first. */
  layers: Layer[] = [];
  clip: FielderClip = 'idle';
  time = 0;
  /** Last stance asked for, kept while the match is paused. */
  alert = false;

  private actions = new Map<string, THREE.AnimationAction>();
  private bones: { bone: THREE.Object3D; raw: THREE.Quaternion; shown: THREE.Quaternion; offset: THREE.Quaternion; rawPos: THREE.Vector3; shownPos: THREE.Vector3; offsetPos: THREE.Vector3 }[] = [];
  private arms: { upper: THREE.Object3D; lower: THREE.Object3D; hand: THREE.Object3D; palm: THREE.Object3D; side: 'left' | 'right' }[] = [];
  private key = '';
  private sinceChange = 9;
  private started = false;
  private heading = 0;
  private headingOffset = 0;
  private phase = Math.random();
  private moveStart = 0;
  private lastMove: Fielder['move'] = null;
  private loop = true;
  private rate = 1;
  private origin = { x: 0, z: 0, heading: 0 };

  constructor(readonly root: THREE.Object3D, clips: THREE.AnimationClip[]) {
    this.mixer = new THREE.AnimationMixer(root);
    for (const name of FIELDER_CLIPS) {
      const source = THREE.AnimationClip.findByName(clips, name);
      if (!source) throw new Error(`fielder.glb has no clip "${name}"`);
      for (const part of ['legs', 'body'] as Part[]) {
        // the root's travel is applied to the whole model instead, so the simulation can own it
        const tracks = source.tracks.filter((t) => {
          const bone = t.name.slice(0, t.name.lastIndexOf('.'));
          return bone !== FIELDER_CONFIG.bones.root && FIELDER_CONFIG.legs.test(bone) === (part === 'legs') && !t.name.endsWith('.scale');
        });
        const action = this.mixer.clipAction(new THREE.AnimationClip(`${name}:${part}`, source.duration, tracks));
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.weight = 0;
        this.actions.set(`${name}:${part}`, action);
      }
    }
    root.traverse((o) => {
      if (!(o as THREE.Bone).isBone) return;
      this.bones.push({ bone: o, raw: o.quaternion.clone(), shown: o.quaternion.clone(), offset: Q(), rawPos: o.position.clone(), shownPos: o.position.clone(), offsetPos: V() });
    });
    for (const side of ['left', 'right'] as const) {
      const n = FIELDER_CONFIG.bones[side];
      const [upper, lower, hand, end] = [n.upper, n.lower, n.hand, n.palm].map((x) => root.getObjectByName(x));
      if (upper && lower && hand && end) this.arms.push({ upper, lower, hand, palm: end, side });
    }
    this.palms = this.arms.length === 2 ? { left: this.arms[0].palm, right: this.arms[1].palm } : null;
  }

  /** Stand here, looking along this heading (0 is +Z). */
  place(x: number, z: number, headingDeg = 0): void {
    this.origin = { x, z, heading: THREE.MathUtils.degToRad(headingDeg) };
    this.heading = this.origin.heading;
    this.headingOffset = 0;
    this.root.position.set(x, 0, z);
    this.root.rotation.y = this.heading;
  }

  /** Runs one clip on its own. */
  play(clip: FielderClip, options: FielderPlayOptions = {}): void {
    this.clip = clip;
    this.time = options.startAt ?? 0;
    this.loop = options.loop ?? FIELDER_CONFIG.clips[clip].loop;
    this.rate = options.speed ?? 1;
    this.key = '';
  }

  /** Advances the clip started with `play`. */
  update(delta: number): void {
    const dt = delta * this.speed;
    const { duration } = FIELDER_CONFIG.clips[this.clip];
    this.time += dt * this.rate;
    if (this.time >= duration) {
      if (this.loop) this.time %= duration;
      else if (this.time > duration + 0.4) { this.play('idle'); this.key = ''; } else this.time = Math.min(this.time, duration + 0.4);
    }
    const t = Math.min(this.time, duration - 1e-4);
    const data = (HAND_CLIPS as Record<string, { travel?: number[] }>)[this.clip]?.travel;
    const gone = data ? data[Math.min(data.length - 1, Math.round(t * HAND_FPS))] : 0;
    const { x, z, heading } = this.origin;
    const [dx, dz] = this.clip.startsWith('dive') ? [Math.cos(heading), -Math.sin(heading)] : [Math.sin(heading), Math.cos(heading)];
    this.root.position.set(x + dx * gone, 0, z + dz * gone);
    this.root.rotation.y = heading;
    const layer = [{ clip: this.clip, time: t, weight: 1 }];
    this.pose(`play:${this.clip}:${this.loop}`, layer, layer, dt);
  }

  /**
   * Shows a simulated fielder.
   * @param side -1 mirrors the ground for a left-handed batter
   * @param alert crouch and watch the ball, rather than stand about
   */
  follow(f: Fielder, side: 1 | -1, delta: number, alert: boolean): void {
    const dt = delta * this.speed;
    this.alert = alert;
    const heading = side * f.facing;
    // Turning is limited to what feet can do, except at take-off for a dive: smooth out that jump
    const jump = wrap(heading - this.heading);
    if (this.started && Math.abs(jump) > 0.35) this.headingOffset = wrap(this.headingOffset - jump);
    this.heading = heading;
    this.headingOffset *= Math.exp(-dt / 0.055);
    this.root.rotation.y = heading + this.headingOffset;

    const m = f.move;
    const vx = f.vx * side;
    const [s, co] = [Math.sin(heading), Math.cos(heading)];
    const ahead = vx * s + f.vz * co;
    const across = vx * co - f.vz * s;
    const speed = Math.hypot(ahead, across);
    const gait = this.gait(ahead, across, speed, dt, f.action === 'return', alert);

    if (m !== this.lastMove) {
      this.lastMove = m;
      this.moveStart = m?.time ?? 0;
    }
    let lift = 0;
    if (m) {
      lift = FielderAI.envelope(m).lift;
      const layers = m.clips.map((l) => ({ clip: l.clip as FielderClip, time: m.time, weight: l.weight }));
      const palmsUp = (f.hands.left.y + f.hands.right.y) / 2;
      // A catch on the run keeps the legs running; a low one needs the knees
      const running = f.action === 'catch' || f.action === 'recover'
        ? smooth((speed - 1.4) / 2) * smooth((palmsUp - 0.55) / 0.5) * (m.clips[0].clip.startsWith('dive') ? 0 : 1) : 0;
      const legs = running > 0.01
        ? [...layers.map((l) => ({ ...l, weight: l.weight * (1 - running) })), ...gait.map((l) => ({ ...l, weight: l.weight * running }))]
        : layers;
      this.root.position.set(f.x * side, lift, f.z);
      this.pose(`move:${m.clips.map((l) => l.clip).join()}`, legs, layers, dt);
      // Hands go from where they were to where the simulation has them by the time the ball arrives
      const w = m.aim ? smooth((m.time - this.moveStart) / Math.max(0.08, CONTACT_TIME * 0.92 - this.moveStart))
        : smooth((m.time - this.moveStart) / 0.24);
      this.reach(f, side, w);
    } else {
      this.root.position.set(f.x * side, 0, f.z);
      if (f.action === 'celebrate') {
        const layer = [{ clip: 'celebrate' as const, time: Math.min(f.since, FIELDER_CONFIG.clips.celebrate.duration - 1e-3), weight: 1 }];
        this.pose('celebrate', layer, layer, dt);
      } else this.pose(alert ? 'alert' : 'gait', gait, gait, dt);
    }
    this.started = true;
  }

  /** Blend of standing, walking and running clips for a velocity, all kept in step with each other. */
  private gait(ahead: number, across: number, speed: number, dt: number, strolling: boolean, alert: boolean): Layer[] {
    const clips = FIELDER_CONFIG.clips;
    const moving = smooth((speed - 0.15) / 0.9);
    const n = Math.max(speed, 1e-4);
    const fwd = Math.max(0, ahead / n) ** 2;
    const walk = fwd * (1 - smooth((speed - 1.7) / (strolling ? 1.6 : 1)));
    const parts: [FielderClip, number][] = [
      ['return_to_position', walk], ['run_forward', fwd - walk], ['run_backward', Math.max(0, -ahead / n) ** 2],
      ['run_left', Math.max(0, across / n) ** 2], ['run_right', Math.max(0, -across / n) ** 2],
    ];
    const stride = parts.reduce((sum, [clip, w]) => sum + w * clips[clip].speed! * clips[clip].duration, 0);
    this.phase = (this.phase + (dt * speed) / Math.max(0.6, stride)) % 1;
    this.time += dt;
    const still: FielderClip = alert ? 'ready_position' : 'idle';
    return [
      { clip: still, time: (this.time + this.origin.x) % clips[still].duration, weight: 1 - moving },
      ...parts.map(([clip, w]) => ({ clip, time: this.phase * clips[clip].duration, weight: w * moving })),
    ].filter((l) => l.weight > 0.004);
  }

  /** Poses the skeleton from weighted clips. A new key fades out the difference from the last pose shown. */
  private pose(key: string, legs: Layer[], body: Layer[], dt: number): void {
    // Post-processing below edits the bones, and the mixer skips values it believes are unchanged: put them back
    for (const s of this.bones) { s.bone.quaternion.copy(s.raw); s.bone.position.copy(s.rawPos); }
    const wanted = new Map<string, Layer>();
    for (const [part, layers] of [['legs', legs], ['body', body]] as [Part, Layer[]][]) {
      const sum = layers.reduce((t, l) => t + l.weight, 0) || 1;
      for (const l of layers) wanted.set(`${l.clip}:${part}`, { ...l, weight: l.weight / sum });
    }
    for (const [name, action] of this.actions) {
      const l = wanted.get(name);
      if (l) {
        if (!action.isRunning()) action.play();
        action.enabled = true;
        action.setEffectiveWeight(l.weight);
        action.time = l.time;
      } else if (action.isRunning() || action.weight > 0) { action.weight = 0; action.stop(); }
    }
    this.mixer.update(0);
    this.layers = [...body].sort((x, y) => y.weight - x.weight);

    const changed = key !== this.key;
    if (changed) { this.key = key; this.sinceChange = 0; }
    this.sinceChange += dt;
    const fade = this.sinceChange >= FIELDER_CONFIG.blend ? 0 : 1 - smooth(this.sinceChange / FIELDER_CONFIG.blend);
    for (const s of this.bones) {
      s.raw.copy(s.bone.quaternion);
      s.rawPos.copy(s.bone.position);
      if (changed && this.posed) {
        s.offset.copy(s.raw).invert().multiply(s.shown);
        if (s.offset.w < 0) s.offset.set(-s.offset.x, -s.offset.y, -s.offset.z, -s.offset.w);
        s.offsetPos.copy(s.shownPos).sub(s.rawPos);
      } else if (changed) { s.offset.identity(); s.offsetPos.set(0, 0, 0); }
      if (fade > 0) {
        s.bone.quaternion.multiply(q1.identity().slerp(s.offset, fade));
        s.bone.position.addScaledVector(s.offsetPos, fade);
      }
      s.shown.copy(s.bone.quaternion);
      s.shownPos.copy(s.bone.position);
    }
    this.posed = true;
  }

  private posed = false;

  /** Two-bone IK: brings each palm to the simulated palm, leaving the hand's own angle as animated. */
  private reach(f: Fielder, side: 1 | -1, weight: number): void {
    if (weight <= 0) return;
    this.root.updateMatrixWorld(true);
    this.lunge(f, side, weight);
    for (const arm of this.arms) {
      const at = f.hands[arm.side];
      arm.palm.getWorldPosition(palm);
      goal.set(at.x * side, at.y, at.z).sub(palm).multiplyScalar(weight);
      if (goal.lengthSq() < 1e-8) continue;
      arm.upper.getWorldPosition(a);
      arm.lower.getWorldPosition(b);
      arm.hand.getWorldPosition(c);
      arm.hand.getWorldQuaternion(keep);
      goal.add(c); // where the wrist has to be
      const upper = a.distanceTo(b);
      const lower = b.distanceTo(c);
      const far = THREE.MathUtils.clamp(a.distanceTo(goal), Math.abs(upper - lower) + 0.02, (upper + lower) * 0.998);
      // open or close the elbow in the plane it is already bent in
      u.copy(a).sub(b).normalize();
      v.copy(c).sub(b).normalize();
      const now = Math.acos(THREE.MathUtils.clamp(u.dot(v), -1, 1));
      const want = Math.acos(THREE.MathUtils.clamp((upper * upper + lower * lower - far * far) / (2 * upper * lower), -1, 1));
      axis.crossVectors(u, v);
      if (axis.lengthSq() < 1e-8) axis.set(0, 0, 1);
      this.turnWorld(arm.lower, q1.setFromAxisAngle(axis.normalize(), want - now));
      arm.hand.getWorldPosition(c);
      u.copy(c).sub(a).normalize();
      v.copy(goal).sub(a).normalize();
      this.turnWorld(arm.upper, q1.setFromUnitVectors(u, v));
      arm.lower.getWorldQuaternion(q2);
      arm.hand.quaternion.copy(q2.invert().multiply(keep));
      arm.hand.updateMatrixWorld(true);
    }
    for (const s of this.bones) s.shown.copy(s.bone.quaternion);
  }

  /** Arms already at full stretch: the whole body goes the last few centimetres. */
  private lunge(f: Fielder, side: 1 | -1, weight: number): void {
    for (let pass = 0; pass < 2; pass++) for (const arm of this.arms) {
      const at = f.hands[arm.side];
      arm.palm.getWorldPosition(palm);
      arm.upper.getWorldPosition(a);
      arm.lower.getWorldPosition(b);
      arm.hand.getWorldPosition(c);
      const length = (a.distanceTo(b) + b.distanceTo(c)) * 0.995;
      goal.set(at.x * side, at.y, at.z).sub(palm).multiplyScalar(weight).add(c).sub(a);
      const short = goal.length() - length;
      if (short <= 0) continue;
      this.root.position.addScaledVector(goal.normalize(), Math.min(short, 0.3));
      this.root.updateMatrixWorld(true);
    }
  }

  private turnWorld(o: THREE.Object3D, turn: THREE.Quaternion): void {
    o.getWorldQuaternion(q2);
    o.parent!.getWorldQuaternion(q3);
    o.quaternion.copy(q3.invert().multiply(turn).multiply(q2));
    o.updateMatrixWorld(true);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
  }
}
