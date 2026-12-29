import { PITCH } from '../constants/game.js';
import type { Vec3 } from '../types/game.js';
import type { BallState, PathPoint } from './ball.js';
import { clamp } from './bat.js';
import { BallInterceptionSystem, CONTACT_TIME } from './ballInterception.js';
import { CatchDetectionSystem, handsCentre, type HandContact } from './catchDetection.js';
import { BOWLER, FIELDING, KEEPER, createField, type Fielder, type Interception } from './field.js';
import { FielderAI, clipSeconds } from './fielderAI.js';
import { insideRope, type GroundPoint } from './fieldingZone.js';

export type FieldEvent =
  | { type: 'touch'; fielder: number; contact: HandContact; airborne: boolean }
  | { type: 'missed'; fielder: number }
  | { type: 'release'; fielder: number };

export interface LiveBall {
  path: PathPoint[];
  time: number;
  /** Off the bat and not yet bounced. */
  catchable: boolean;
  /** 'hit' starts a play; 'loose' is a ball that got away; 'throw' is on its way to the stumps at `end`. */
  kind: 'hit' | 'loose' | 'throw';
  end?: 'striker' | 'bowler';
  /** Match time a throw reaches the stumps. */
  arrive?: number;
  /** Seconds after 'hit' before anyone can react: shorter when the ball was only left alone. */
  reaction?: number;
}

const stumpsZ = (end: 'striker' | 'bowler') => (end === 'striker' ? PITCH.STRIKER_STUMPS_Z : PITCH.BOWLER_STUMPS_Z);
/** Behind the stumps, ready to take a throw. */
const post = (end: 'striker' | 'bowler'): GroundPoint => ({ x: 0, z: stumpsZ(end) + (end === 'striker' ? 0.55 : -0.55) });

/**
 * Runs the whole fielding side. It alone decides who goes for the ball, so eleven players act as one team:
 * the best-placed fielder attacks it, one backs up behind, the keeper and bowler cover the stumps, and the
 * rest close in on their own zones. It lives through the whole match, so nobody jumps back to his mark.
 */
export class FielderManager {
  readonly ai: FielderAI;
  readonly interception = new BallInterceptionSystem();
  readonly catching = new CatchDetectionSystem();
  /** The one going for the ball, and the one backing up. -1 for nobody. */
  assigned = -1;
  backup = -1;

  private path: PathPoint[] = [];
  private live: LiveBall | null = null;
  private throwTo: { end: 'striker' | 'bowler'; by: number } | null = null;
  private nextReview = 0;
  private cheering = false;

  constructor(public fielders: Fielder[] = createField(), side: 1 | -1 = 1) { this.ai = new FielderAI(side); }

  get plan(): Interception | null { return this.assigned >= 0 ? this.fielders[this.assigned].plan : null; }

  /** The bowler is about to let go: forget the last ball, but stay wherever everyone has got to. */
  prepare(): void {
    this.assigned = this.backup = -1;
    this.live = null;
    this.path = [];
    this.throwTo = null;
    this.cheering = false;
    for (const f of this.fielders) {
      f.readyAt = 0;
      f.plan = null;
      f.target = null;
      if (!f.move) this.ai.set(f, 'ready');
      if (f.role !== 'field') { // these two have their own figures and are always back in time
        f.x = f.home.x; f.z = f.home.z; f.vx = f.vz = 0; f.move = null; f.action = 'ready';
      }
    }
  }

  /** The ball's path has changed. Everyone looks again. */
  ballLive(ball: LiveBall, exclude = -1): void {
    const { time } = ball;
    const was = this.assigned;
    this.live = ball;
    this.path = ball.path;
    if (ball.kind !== 'throw') this.throwTo = null;
    this.fielders.forEach((f, i) => {
      if (ball.kind === 'hit') f.readyAt = time + Math.min(f.profile.reaction, ball.reaction ?? 9);
      else if (i !== exclude) f.readyAt = Math.max(f.readyAt, time + (i === was ? 0 : 0.1));
    });
    this.assign(exclude, was);
  }

  /** The best plan for every fielder who could get to the ball, best first. */
  candidates(exclude = -1): Interception[] {
    const { live } = this;
    if (!live) return [];
    const out: Interception[] = [];
    const start = live.time;
    this.fielders.forEach((f, i) => {
      if (i === exclude || f.action === 'throw' || f.action === 'hold') return;
      const receiver = live.end === 'striker' ? KEEPER : BOWLER;
      const throwing = live.kind === 'throw';
      const hit = this.interception.solve({
        fielder: f, index: i, path: this.path, now: this.now, pathStart: start, catchable: live.catchable,
        notBefore: throwing ? live.arrive! + (i === receiver ? -0.3 : 0.12) : undefined,
        rooted: f.role === 'bowler' && live.kind === 'hit',
      });
      if (!hit) return;
      // leave it to the man whose ground it is, unless someone else is clearly quicker
      hit.cost += Math.min(0.8, f.zone.outside(hit.point) * 0.04);
      if (throwing && i !== receiver) hit.cost += 1;
      out.push(hit);
    });
    return out.sort((a, b) => a.cost - b.cost);
  }

  private now = 0;

  private assign(exclude: number, was: number): void {
    this.now = this.live!.time;
    const list = this.candidates(exclude);
    // do not swap a man who is already on his way for one who is no better
    const kept = list.find((c) => c.fielder === was);
    if (kept && kept !== list[0] && kept.cost < list[0].cost + 0.25) list.unshift(...list.splice(list.indexOf(kept), 1));
    this.assigned = list[0]?.fielder ?? -1;
    this.fielders.forEach((f, i) => {
      if (this.busy(f)) return;
      f.plan = null;
      f.move = null;
      if (i !== this.assigned) { f.target = null; this.ai.set(f, 'ready'); }
    });
    if (list[0]) this.ai.assign(this.fielders[this.assigned], list[0]);
    else this.chase(exclude);
    this.cover(list.slice(1));
    this.nextReview = this.live!.time + 0.2;
  }

  /** Someone in the middle of a dive, a throw or a recovery cannot simply be given another job. */
  private busy(f: Fielder): boolean {
    return f.action === 'throw' || f.action === 'hold' || (f.action === 'recover' && f.move !== null)
      || (f.move !== null && !f.move.settled && (f.action === 'dive' || f.action === 'catch' || f.action === 'collect'));
  }

  /** Nobody can cut it off: the nearest fielder still runs after it, all the way to the rope. */
  private chase(exclude: number): void {
    const end = this.path[this.path.length - 1];
    if (!end) return;
    const goal = insideRope(end, 1.2);
    let best = -1;
    let far = Infinity;
    this.fielders.forEach((f, i) => {
      if (f.role !== 'field' || i === exclude || this.busy(f)) return;
      const d = Math.hypot(f.x - goal.x, f.z - goal.z);
      if (d < far) { far = d; best = i; }
    });
    if (best < 0) return;
    this.assigned = best;
    const f = this.fielders[best];
    f.target = goal;
    this.ai.set(f, 'run');
  }

  /** Jobs for everyone who is not going for the ball. */
  private cover(others: Interception[]): void {
    const live = this.live!;
    const plan = this.plan;
    const main = this.fielders[this.assigned];
    const meet = plan?.point ?? main?.target ?? null;
    const pathAt = plan ? this.path[clamp(Math.round((plan.at - live.time) * 120), 0, this.path.length - 2)] : null;
    const next = plan ? this.path[clamp(Math.round((plan.at - live.time) * 120) + 1, 0, this.path.length - 1)] : null;
    for (const [i, end] of [[KEEPER, 'striker'], [BOWLER, 'bowler']] as const) {
      const f = this.fielders[i];
      if (i === this.assigned || this.busy(f)) continue;
      if (live.catchable && plan && plan.at - live.time < 0.9) continue; // over before he could get there
      f.target = post(end);
      this.ai.set(f, 'backup');
    }
    this.backup = -1;
    if (meet) {
      let vx = pathAt && next ? next.x - pathAt.x : meet.x;
      let vz = pathAt && next ? next.z - pathAt.z : meet.z;
      const v = Math.hypot(vx, vz);
      if (v < 1e-4) { vx = meet.x; vz = meet.z; }
      const n = Math.hypot(vx, vz) || 1;
      const spot = insideRope({ x: meet.x + (vx / n) * 6, z: meet.z + (vz / n) * 6 }, 1.5);
      const pick = others.find((o) => this.fielders[o.fielder].role === 'field' && !this.busy(this.fielders[o.fielder]))?.fielder
        ?? this.nearest(spot, [this.assigned]);
      if (pick >= 0) this.support(pick, spot);
    }
    this.fielders.forEach((f, i) => {
      if (f.role !== 'field' || i === this.assigned || i === this.backup || this.busy(f)) return;
      // close in towards the ball's line, but stay on your own ground
      let near: GroundPoint = f;
      let gap = Infinity;
      for (let k = 0; k < this.path.length; k += 12) {
        const p = this.path[k];
        const d = Math.hypot(p.x - f.x, p.z - f.z);
        if (d < gap) { gap = d; near = p; }
      }
      const step = clamp(gap * 0.3, 1.2, 5);
      const k = gap > 0.1 ? step / gap : 0;
      f.target = f.zone.clamp({ x: f.x + (near.x - f.x) * k, z: f.z + (near.z - f.z) * k });
      this.ai.set(f, 'backup');
    });
  }

  private support(i: number, spot: GroundPoint): void {
    this.backup = i;
    this.fielders[i].target = spot;
    this.ai.set(this.fielders[i], 'backup');
  }

  private nearest(p: GroundPoint, not: number[]): number {
    let best = -1;
    let far = Infinity;
    this.fielders.forEach((f, i) => {
      if (f.role !== 'field' || not.includes(i) || this.busy(f)) return;
      const d = Math.hypot(f.x - p.x, f.z - p.z);
      if (d < far) { far = d; best = i; }
    });
    return best;
  }

  /** The ball is safely in someone's hands. */
  hold(i: number, time: number): void {
    const f = this.fielders[i];
    f.move!.settled = true;
    f.plan = null;
    f.target = null;
    f.readyAt = time;
    this.live = null;
    this.assigned = -1;
    this.ai.set(f, 'hold');
  }

  /** The ball got away from him. He needs a moment, longer if he is on the ground. */
  fumble(i: number, time: number): void {
    const f = this.fielders[i];
    const dived = f.action === 'dive';
    if (f.move) f.move.settled = true;
    f.plan = null;
    f.target = null;
    f.readyAt = time + (dived ? 1.15 : 0.45);
    this.ai.set(f, 'recover');
  }

  /** Can he throw yet? Not while still lying on the grass or bringing a catch in. */
  canThrow(i: number): boolean {
    const f = this.fielders[i];
    const m = f.move;
    if (!m) return true;
    if (m.clips[0].clip === 'collect_ground_ball' && m.clips[0].weight > 0.6) return true;
    return m.time >= (m.clips[0].clip.startsWith('dive') ? 1.3 : CONTACT_TIME + 0.2);
  }

  /** Winds up to throw at one end, and sends someone round behind it. */
  startThrow(i: number, end: 'striker' | 'bowler', urgent: boolean): void {
    const f = this.fielders[i];
    this.ai.throw(f, urgent ? 1.25 : 1);
    this.throwTo = { end, by: i };
    const dx = -f.x;
    const dz = stumpsZ(end) - f.z;
    const d = Math.hypot(dx, dz) || 1;
    const spot = insideRope({ x: (dx / d) * 13, z: stumpsZ(end) + (dz / d) * 13 }, 2);
    const pick = this.nearest(spot, [i]);
    if (pick >= 0) this.support(pick, spot);
    for (const [j, e] of [[KEEPER, 'striker'], [BOWLER, 'bowler']] as const) if (j !== i) { this.fielders[j].target = post(e); this.ai.set(this.fielders[j], 'backup'); }
  }

  /** Seconds until a throw that has been started leaves the hand. */
  untilRelease(i: number): number {
    const f = this.fielders[i];
    return f.action === 'throw' && f.move ? Math.max(0, this.ai.releaseTime(f) - f.move.time) / f.move.rate : 0;
  }

  /** Moves everyone by one step and reports any contact between hands and ball. */
  step(dt: number, time: number, ballWas: Vec3 | null, ball: BallState, rng: () => number): FieldEvent[] {
    const events: FieldEvent[] = [];
    this.now = time;
    this.fielders.forEach((f, i) => {
      f.since += dt;
      const reaching = f.move !== null && !f.move.settled;
      const handsWas = reaching ? handsCentre(f) : null;
      this.act(f, i, dt, time, ball, rng, events);
      const m = f.move;
      if (!m) return;
      this.ai.pose(f); // nobody else's hands can meet the ball
      if (!ballWas || !handsWas || m.settled || !m.aim) return;
      const contact = this.catching.test(ballWas, ball.pos, handsWas, handsCentre(f));
      if (contact) {
        m.settled = true;
        events.push({ type: 'touch', fielder: i, contact, airborne: ball.bounces === 0 });
      } else if (m.time > CONTACT_TIME + 0.12 * m.rate) {
        m.settled = true;
        events.push({ type: 'missed', fielder: i });
      }
    });
    this.keepApart(dt);
    if (this.live && time >= this.nextReview) this.review(time);
    return events;
  }

  private act(f: Fielder, i: number, dt: number, time: number, ball: BallState, rng: () => number, events: FieldEvent[]): void {
    const look = Math.atan2(ball.pos.x - f.x, ball.pos.z - f.z);
    if (f.move) {
      const { plan } = f;
      const before = f.move.time;
      const reaching = !f.move.settled && plan;
      this.ai.play(f, dt, plan ? plan.at - time : 0);
      if (f.action === 'collect' || f.action === 'catch') {
        if (reaching) {
          this.ai.steer(f, plan.stand, dt, { timeLeft: plan.at - time, endPace: plan.endPace });
          this.ai.turn(f, plan.face, dt);
        }
      } else if (f.action === 'throw') {
        const t = this.throwTo;
        const release = this.ai.releaseTime(f);
        // turn as he comes up, so he is facing the target just before he lets go
        if (t) this.ai.turnBy(f, Math.atan2(-f.x, stumpsZ(t.end) - f.z), dt, (release - before) / f.move.rate - 0.1);
        if (before < release && f.move.time >= release) events.push({ type: 'release', fielder: i });
      } else if (f.action !== 'dive' && !this.lying(f)) this.ai.push(f, 0, 0, dt);
      if (f.move.time >= clipSeconds(f.move.clips[0].clip) - 1e-6 && f.action !== 'hold') {
        f.move = null;
        f.vx = f.vz = 0;
        if (f.action === 'throw' || f.action === 'recover') this.ai.set(f, 'ready');
      } else if (f.action === 'recover' && time >= f.readyAt && !this.lying(f)) f.move = null;
      return;
    }
    if (time < f.readyAt) {
      this.ai.push(f, 0, 0, dt);
      this.ai.turn(f, look, dt);
      return;
    }
    if (f.action === 'recover') this.ai.set(f, 'ready');
    const { plan } = f;
    if (f.action === 'run' && plan) {
      const left = plan.at - time;
      const d = plan.kind === 'dive'
        ? this.ai.steer(f, plan.stand, dt, { timeLeft: Math.max(0, left - CONTACT_TIME), endPace: plan.endPace })
        : this.ai.steer(f, plan.stand, dt, { timeLeft: left, endPace: plan.endPace });
      const settle = plan.kind !== 'dive' && (left < 0.6 || d < 1.6);
      this.ai.turn(f, settle || d < 0.4 ? plan.face : Math.atan2(plan.stand.x - f.x, plan.stand.z - f.z), dt);
      if (left <= CONTACT_TIME) {
        if (plan.kind === 'dive') this.square(f, plan);
        this.ai.reach(f, time, ball.vel, rng, this.live?.kind === 'throw');
      }
      return;
    }
    if (!f.target) {
      this.ai.push(f, 0, 0, dt);
      this.ai.turn(f, look, dt);
      return;
    }
    const urgent = f.action === 'run' || i === this.backup || f.role !== 'field';
    const d = this.ai.steer(f, f.target, dt, { topSpeed: urgent ? f.profile.speed : 3 });
    this.ai.turn(f, urgent && d > 2.2 ? Math.atan2(f.target.x - f.x, f.target.z - f.z) : look, dt);
  }

  private lying(f: Fielder): boolean { return Boolean(f.move?.clips[0].clip.startsWith('dive')); }

  /** Take-off: turn side-on and correct the dive for where he actually is. */
  private square(f: Fielder, plan: Interception): void {
    f.facing = plan.face;
    const dive = plan.dive!;
    const cover = Math.hypot(plan.point.x - plan.stand.x, plan.point.z - plan.stand.z);
    const dx = plan.point.x - f.x - Math.sin(plan.face) * 0.196;
    const dz = plan.point.z - f.z - Math.cos(plan.face) * 0.196;
    const along = dx * dive.x + dz * dive.z;
    dive.distance = clamp(along - (Math.sqrt(Math.max(0, cover * cover - 0.196 ** 2)) - dive.distance), 0.2, dive.distance + 0.25);
  }

  /** Checks that the man going for the ball will still get there, and hands it on if not. */
  private review(time: number): void {
    this.nextReview = time + 0.2;
    const f = this.fielders[this.assigned];
    if (!f || f.move) return;
    const again = this.candidates();
    const mine = again.find((c) => c.fielder === this.assigned);
    const best = again[0];
    if (!best) return;
    if (mine && mine.cost < best.cost + 0.5) {
      if (f.action === 'run') this.ai.assign(f, mine);
      return;
    }
    const was = this.assigned;
    this.live = { ...this.live!, kind: this.live!.kind === 'hit' ? 'loose' : this.live!.kind };
    const start = this.live.time;
    this.assigned = best.fielder;
    this.fielders[was].plan = null;
    this.ai.set(this.fielders[was], 'ready');
    this.ai.assign(this.fielders[best.fielder], best);
    this.cover(again.slice(1));
    this.live.time = start;
  }

  /** Nobody runs through a team-mate: whoever is not going for the ball gives way. */
  private keepApart(dt: number): void {
    const fs = this.fielders;
    for (let i = 0; i < fs.length; i++) for (let j = i + 1; j < fs.length; j++) {
      const dx = fs[j].x - fs[i].x;
      const dz = fs[j].z - fs[i].z;
      const d = Math.hypot(dx, dz);
      if (d >= FIELDING.SPACING || d < 1e-6) continue;
      const push = Math.min(3.2 * dt, FIELDING.SPACING - d);
      const free = (k: number) => (k === this.assigned || fs[k].move ? 0 : 1);
      const [a, b] = [free(i), free(j)];
      if (!a && !b) continue;
      const share = push / (a + b);
      fs[i].x -= (dx / d) * share * a; fs[i].z -= (dz / d) * share * a;
      fs[j].x += (dx / d) * share * b; fs[j].z += (dz / d) * share * b;
    }
  }

  celebrate(): void { this.cheering = true; for (const f of this.fielders) f.since = 0; }

  /** Between balls: finish what you are doing, celebrate a wicket, then make your way back. */
  rest(dt: number, ball?: Vec3): void {
    this.live = null;
    this.assigned = this.backup = -1;
    this.fielders.forEach((f, i) => {
      f.since += dt;
      f.plan = null;
      if (f.move) {
        if (f.move.aim) f.move.settled = true;
        this.ai.play(f, dt, 0);
        if (!this.lying(f) && f.action !== 'throw') this.ai.push(f, 0, 0, dt);
        if (f.move.time >= clipSeconds(f.move.clips[0].clip) - 1e-6 || (this.cheering && !this.lying(f) && f.move.time > 0.85)) { f.move = null; f.vx = f.vz = 0; f.since = 0; }
        this.ai.pose(f);
        return;
      }
      const wait = 0.15 + (i % 4) * 0.13; // they do not all jump at the same instant
      if (this.cheering && f.role === 'field') {
        if (f.action !== 'celebrate' && f.since > wait) this.ai.set(f, 'celebrate');
        if (f.action === 'celebrate' && f.since > 2.55) this.ai.set(f, 'return');
        if (f.action !== 'return') {
          this.ai.push(f, 0, 0, dt);
          if (ball) this.ai.turn(f, Math.atan2(-f.x, PITCH.STRIKER_CREASE_Z - f.z), dt);
          return;
        }
      }
      const d = Math.hypot(f.home.x - f.x, f.home.z - f.z);
      if (d > 0.12) {
        this.ai.set(f, 'return');
        f.target = f.home;
        this.ai.steer(f, f.home, dt, { topSpeed: d > 5 ? 4.8 : 1.6 });
        this.ai.turn(f, d > 0.7 ? Math.atan2(f.home.x - f.x, f.home.z - f.z) : Math.atan2(-f.x, PITCH.STRIKER_CREASE_Z - f.z), dt);
      } else {
        f.target = null;
        this.ai.push(f, 0, 0, dt);
        this.ai.turn(f, Math.atan2(-f.x, PITCH.STRIKER_CREASE_Z - f.z), dt);
        this.ai.set(f, 'ready');
      }
    });
    this.keepApart(dt);
  }
}
