import { PITCH, SHOT_LABELS } from '../constants/game.js';
import { classifyTiming } from '../physics/shotEngine.js';
import { createRng, sampleDeliveryPosition } from '../physics/ballTrajectory.js';
import type { BallOutcome, DeliverySpec, InputSource, ShotType, SwingEvent, Vec3 } from '../types/game.js';
import type { HandContact } from './catchDetection.js';
import { STEP, copyBall, predictPath, stepBall, type BallState } from './ball.js';
import { clamp, collideBat, gauss, nameShot, planSwing, timeAtZ, type SwingPlan } from './bat.js';
import { BOWLER, FIELDING, KEEPER, type Fielder, type Interception } from './field.js';
import { FielderManager } from './fielderManager.js';

export type StumpsEnd = 'striker' | 'bowler';
export type WicketType = NonNullable<BallOutcome['wicketType']>;

export type MatchEvent =
  | { type: 'pitched'; at: number }
  | { type: 'bat'; at: number; exitSpeed: number; edge: boolean }
  | { type: 'pad'; at: number }
  | { type: 'stumps'; at: number; end: StumpsEnd; vel: Vec3; x: number }
  | { type: 'caught' | 'dropped' | 'stopped' | 'misfield' | 'missed' | 'thrown'; at: number; fielder: number }
  | { type: 'run'; at: number; completed: number }
  | { type: 'rope'; at: number; full: boolean }
  | { type: 'dead'; at: number; outcome: BallOutcome };

interface Contact {
  at: number; pos: Vec3; vel: Vec3; faceness: number; edge: boolean; shot: ShotType;
}

const RUN = { REACT: 0.3, FIRST: 3.15, NEXT: 3.0, SAFE: 0.96 } as const;
const STUMP_HALF = PITCH.STUMP_SPREAD / 2 + PITCH.STUMP_RADIUS + PITCH.BALL_RADIUS - 0.008;
const PADS_Z = 8.92;
/** A swing seen this long before the ball arrives is only a practice swish, seconds. */
const TOO_SOON = 0.45;
/** Longest the ball may wait on the bat for a phone's final reading, seconds. */
const MAX_HOLD = 0.12;
/** A ball this far down the pitch has reached the batter. */
const WAIT_Z = 8.78;

export interface MatchBallOptions {
  seed?: number;
  now?: () => number;
  /** The fielding side, carried from ball to ball. Left out, a fresh field is set. */
  field?: FielderManager;
}

/**
 * Plays one ball from the bowler's hand until it is dead.
 *
 * Nothing here looks up a result. The ball, bat, pads, stumps, eleven fielders and two runners move in
 * fixed steps, and the outcome is written down from what happened. X is positive on the off side of a
 * right-handed batter; the caller mirrors X for a left-hander.
 */
export class MatchBall {
  time = 0;
  ball: BallState;
  swing: SwingPlan | null = null;
  contact: Contact | null = null;
  readonly field: FielderManager;
  /** Fielder holding the ball, or -1. */
  holder = -1;
  runs = { completed: 0, active: false, startedAt: 0, duration: RUN.FIRST as number };
  dead = false;
  outcome: BallOutcome | null = null;
  /** Highest point after contact, metres. */
  apex = 0;

  private rng: () => number;
  private now: () => number;
  private events: MatchEvent[] = [];
  private carry = 0;
  /** Seconds the ball has waited for a phone, and the stroke it is waiting for. */
  private held = 0;
  private notice: number | null = null;
  private stage: 'bowled' | 'free' | 'held' = 'bowled';
  private pitched = false;
  private wide = false;
  private padAt: number | null = null;
  private inPlay = false;
  /** A fielder has touched the ball, so hitting the stumps is now a run out and not bowled. */
  private fielded = false;
  /** The throw in the air: which end, who threw it, when it gets there and how far the batters had run. */
  private thrown: { end: StumpsEnd; by: number; arrive: number; crossed: number } | null = null;
  private throwEnd: StumpsEnd = 'striker';
  private brokenEnd: StumpsEnd = 'striker';
  private breakAt = 0;
  private nextCallAt = 0;
  private stumpsHit = { striker: false, bowler: false };
  private firstLanding: Vec3 | null = null;
  private farthest = 0;

  constructor(readonly spec: DeliverySpec, options: MatchBallOptions = {}) {
    this.rng = createRng(options.seed ?? Math.floor(Math.random() * 2 ** 31));
    this.now = options.now ?? Date.now;
    this.field = options.field ?? new FielderManager();
    this.field.prepare();
    this.ball = { pos: { ...spec.releasePos }, vel: { ...spec.initialVel }, bounces: 0 };
  }

  get fielders(): Fielder[] { return this.field.fielders; }
  private get plan(): Interception | null { return this.field.plan; }

  /** The batter commits to a stroke now. One stroke per ball. */
  play(event: SwingEvent): boolean {
    if (this.swing || this.dead || this.stage !== 'bowled') return false;
    this.swing = planSwing(this.spec, event, this.time + this.carry, this.rng);
    return true;
  }

  /**
   * A phone has been swung. The reading comes while the bat is still speeding up and again once it has peaked,
   * so a later reading of the same stroke replaces the first until the ball has been hit.
   * `impactIn` is how far ahead of now the bat is, or was, at its fastest, seconds.
   */
  playMotion(event: SwingEvent, impactIn: number, help = 1): 'played' | 'practice' | 'ignored' {
    const m = event.motion;
    if (!m || this.dead || this.stage !== 'bowled') return 'ignored';
    const before = this.swing?.swing.motion;
    const newer = before?.id === m.id && m.revision > before.revision;
    if (this.swing && !(newer && (this.swing.provisional || this.time < this.swing.hitAt - 0.01))) {
      // Only a small push of the bat can be followed by a real stroke at the same ball
      const upgrade = before && this.swing.kind === 'block' && m.shot !== 'defensive' && this.time < this.swing.hitAt - 0.02;
      if (!upgrade) return 'ignored';
    }
    const now = this.time + this.carry;
    const impactAt = now + this.held + impactIn;
    if (impactAt < timeAtZ(this.spec, 8.4) - TOO_SOON) {
      if (this.notice === m.id) this.notice = null;
      if (before?.id === m.id) this.swing = null;
      return 'practice';
    }
    this.swing = planSwing(this.spec, event, this.swing?.pressedAt ?? now, this.rng, { impactAt, help });
    this.notice = null;
    if (!this.swing.provisional) this.catchUp();
    return 'played';
  }

  /** A phone has started a stroke that is too young to read. The ball waits a moment at the bat for it. */
  expectMotion(id: number): void {
    if (this.stage === 'bowled' && !this.swing) this.notice = id;
  }

  /** The movement came to nothing. */
  cancelMotion(id: number): void {
    if (this.notice === id) this.notice = null;
    if (this.stage === 'bowled' && this.swing?.provisional && this.swing.swing.motion?.id === id) this.swing = null;
  }

  /** The bat was, in truth, already there: check the last few hundredths of a second. */
  private catchUp(): void {
    const plan = this.swing!;
    for (let t = Math.max(0, plan.hitAt - 0.035); t <= this.time; t += STEP / 16) {
      const s = sampleDeliveryPosition(this.spec, t);
      const hit = collideBat(plan, t, s.pos, s.vel);
      if (!hit) continue;
      this.ball.pos = s.pos;
      this.onBat(t, hit.vel, hit.faceness, hit.exitSpeed);
      return;
    }
  }

  private waiting(): boolean {
    if (this.stage !== 'bowled' || this.held >= MAX_HOLD) return false;
    if (this.swing) return this.swing.provisional && this.time >= this.swing.hitAt;
    return this.notice !== null && this.ball.pos.z >= WAIT_Z;
  }

  /** Seconds since release when the bowled ball has gone past the batter. */
  get pastBatter(): boolean { return this.inPlay || this.ball.pos.z > PITCH.STRIKER_CREASE_Z; }

  /** 0..1 progress of the run in progress. */
  get runProgress(): number {
    return this.runs.active ? clamp((this.time - this.runs.startedAt) / this.runs.duration, 0, 1) : 0;
  }

  /** Moves the match on and returns what happened. Keeps the ball flying for display after it is dead. */
  advance(seconds: number): MatchEvent[] {
    this.carry += Math.max(0, seconds);
    while (this.carry >= STEP) {
      this.carry -= STEP;
      if (this.waiting()) {
        this.held += STEP;
        if (this.held >= MAX_HOLD && this.swing) {
          this.swing.provisional = false; // no more news: play the forecast
          this.catchUp();
        }
        continue;
      }
      this.step();
    }
    const out = this.events;
    this.events = [];
    return out;
  }

  private step(): void {
    this.time += STEP;
    if (this.dead) {
      if (this.stage === 'free') stepBall(this.ball, STEP);
      this.field.rest(STEP, this.ball.pos);
      if (this.stage === 'held') this.carryBall();
      return;
    }
    const was = { ...this.ball.pos };
    if (this.stage === 'bowled') this.stepBowled();
    else if (this.stage === 'free') this.stepFree();
    if (this.dead) return;
    if (this.inPlay) {
      this.stepField(was);
      if (!this.dead) this.stepRunning();
    } else this.field.step(STEP, this.time, null, this.ball, this.rng);
    if (!this.dead && this.time > 24) this.finish();
  }

  private carryBall(): void {
    const f = this.fielders[this.holder];
    if (!f.move) this.field.ai.pose(f);
    this.ball.pos = this.field.ai.ballInHand(f);
  }

  // ---- bowler to batter ----

  private stepBowled(): void {
    const { spec } = this;
    const was = this.ball.pos;
    // The bat moves up to 11 cm in a step, so test contact in slices of about 6 mm
    const slices = this.swing && Math.abs(this.time - this.swing.hitAt) < 0.4 ? 16 : 1;
    for (let i = 1; i <= slices; i++) {
      const t = this.time - STEP + (STEP * i) / slices;
      const s = sampleDeliveryPosition(spec, t);
      this.ball.pos = s.pos;
      this.ball.vel = s.vel;
      if (this.swing && !this.swing.provisional && t >= this.swing.pressedAt) {
        const hit = collideBat(this.swing, t, s.pos, s.vel);
        if (hit) {
          this.onBat(t, hit.vel, hit.faceness, hit.exitSpeed);
          return;
        }
      }
    }
    if (!this.pitched && this.ball.pos.z >= spec.bounceZ) {
      this.pitched = true;
      this.ball.bounces = 1;
      this.events.push({ type: 'pitched', at: this.time });
    }
    const z = this.ball.pos.z;
    const crease = PITCH.STRIKER_CREASE_Z;
    if (was.z < crease && z >= crease) {
      // Judged where the ball passes the batter, not when it was bowled
      this.wide = Math.abs(this.ball.pos.x) - PITCH.BALL_RADIUS > PITCH.WIDE_LINE_X || this.ball.pos.y > 2.05;
    }
    if (was.z < PADS_Z && z >= PADS_Z && this.hitsBody()) {
      this.onPad();
      return;
    }
    // keeper lines up with the ball as it comes through
    const keeper = this.fielders[KEEPER];
    if (z > 0) keeper.x += clamp(this.ball.pos.x - keeper.x, -3.2 * STEP, 3.2 * STEP);
    if (z >= 9.1) {
      this.stage = 'free';
      this.goLive('hit', -1, 0.05);
    }
  }

  /** The front pad goes beside the line the batter is playing; with no stroke the legs stay on leg stump. */
  private hitsBody(): boolean {
    const kind = this.swing?.kind;
    const centre = this.swing && (kind === 'drive' || kind === 'block') ? this.swing.expected.x - 0.17 : -0.3;
    return Math.abs(this.ball.pos.x - centre) < 0.1 + PITCH.BALL_RADIUS && this.ball.pos.y < 1.45;
  }

  private onBat(t: number, vel: Vec3, faceness: number, exitSpeed: number): void {
    const swing = this.swing!;
    this.ball.vel = vel;
    this.ball.bounces = 0;
    this.wide = false;
    const edge = faceness < 0.75;
    this.contact = { at: t, pos: { ...this.ball.pos }, vel: { ...vel }, faceness, edge, shot: nameShot(swing.swing, this.ball.pos.y) };
    this.apex = this.ball.pos.y;
    this.stage = 'free';
    this.events.push({ type: 'bat', at: this.time, exitSpeed, edge });
    this.goLive('hit');
  }

  private onPad(): void {
    const { spec } = this;
    const { pos, vel } = this.ball;
    this.padAt = this.time;
    this.wide = false;
    this.events.push({ type: 'pad', at: this.time });
    if (this.isLbw(pos, vel)) {
      this.finish('lbw');
      return;
    }
    const away = pos.x < (this.swing?.expected.x ?? -0.32) - 0.2 ? -1 : 1;
    this.ball.vel = { x: vel.x * 0.4 + away * 2.2, y: Math.min(vel.y, 0.6), z: -Math.abs(spec.initialVel.z) * 0.12 };
    this.ball.bounces = 1;
    this.stage = 'free';
    this.goLive('hit');
  }

  /** Law 36: pitched outside leg is never out; struck outside off is only out with no stroke played. */
  private isLbw(pos: Vec3, vel: Vec3): boolean {
    const { spec } = this;
    if (!this.canDismiss || pos.y > 0.85) return false;
    const stump = PITCH.STUMP_SPREAD / 2;
    if (spec.bounceX < -stump - PITCH.BALL_RADIUS) return false;
    if (this.swing && pos.x > stump + PITCH.BALL_RADIUS) return false;
    const t = (PITCH.STRIKER_STUMPS_Z - pos.z) / vel.z;
    const x = pos.x + vel.x * t;
    const y = pos.y + vel.y * t - 0.5 * 9.81 * t * t;
    return Math.abs(x) < stump + 0.02 && y < PITCH.STUMP_HEIGHT;
  }

  private get canDismiss(): boolean { return !this.spec.isNoBall && !this.spec.isFreeHit; }

  // ---- ball in the field ----

  private stepFree(): void {
    const was = { ...this.ball.pos };
    const bounces = this.ball.bounces;
    stepBall(this.ball, STEP);
    const { pos, vel } = this.ball;
    if (this.contact) {
      this.apex = Math.max(this.apex, pos.y);
      if (bounces === 0 && this.ball.bounces > 0) this.firstLanding ??= { ...pos };
      this.farthest = Math.max(this.farthest, Math.hypot(pos.x - this.contact.pos.x, pos.z - this.contact.pos.z));
    }
    for (const end of ['striker', 'bowler'] as const) {
      const z = end === 'striker' ? PITCH.STRIKER_STUMPS_Z : PITCH.BOWLER_STUMPS_Z;
      if (this.stumpsHit[end] || (was.z - z) * (pos.z - z) > 0 || was.z === pos.z) continue;
      const k = (z - was.z) / (pos.z - was.z);
      const x = was.x + (pos.x - was.x) * k;
      const y = was.y + (pos.y - was.y) * k;
      if (Math.abs(x) > STUMP_HALF || y > PITCH.STUMP_HEIGHT + PITCH.BALL_RADIUS * 0.8) continue;
      this.stumpsHit[end] = true;
      this.events.push({ type: 'stumps', at: this.time, end, vel: { ...vel }, x });
      vel.x = vel.x * 0.5 + x * 4;
      vel.z *= 0.45;
      if (end === 'striker' && !this.fielded && this.canDismiss && !this.wide) {
        this.finish('bowled');
        return;
      }
      if (this.fielded && this.short) {
        this.runOut(end);
        return;
      }
      this.goLive('loose');
    }
    if (Math.hypot(pos.x, pos.z) >= PITCH.BOUNDARY_RADIUS) {
      this.events.push({ type: 'rope', at: this.time, full: this.contact !== null && this.ball.bounces === 0 });
      this.finish(undefined, this.contact !== null && this.ball.bounces === 0 ? 6 : 4);
    }
  }

  /** Works out where the ball is going and lets the fielding side react to it. */
  private goLive(kind: 'hit' | 'loose' | 'throw', exclude = -1, reaction?: number): void {
    const starting = !this.inPlay;
    this.inPlay = true;
    this.field.ballLive({
      path: predictPath(copyBall(this.ball)), time: this.time, kind: starting ? 'hit' : kind, reaction,
      catchable: this.contact !== null && this.ball.bounces === 0 && !this.thrown,
      end: this.thrown?.end, arrive: this.thrown?.arrive,
    }, exclude);
    if (starting) this.nextCallAt = this.time + RUN.REACT;
  }

  private stepField(ballWas: Vec3): void {
    const free = this.stage === 'free';
    for (const e of this.field.step(STEP, this.time, free ? ballWas : null, this.ball, this.rng)) {
      if (this.dead) return;
      if (e.type === 'release') this.release(e.fielder);
      else if (this.stage !== 'free') continue;
      else if (e.type === 'missed') {
        this.events.push({ type: 'missed', at: this.time, fielder: e.fielder });
        this.field.fumble(e.fielder, this.time);
        this.goLive('loose', e.fielder);
      } else this.touch(e.fielder, e.contact, e.airborne);
    }
    if (this.dead || this.stage !== 'held') return;
    this.carryBall();
    this.useBall();
  }

  /** Hands have met the ball. Whether it stays there depends on where in the hands it hit. */
  private touch(index: number, contact: HandContact, airborne: boolean): void {
    const f = this.fielders[index];
    const catching = airborne && this.contact !== null && !this.thrown;
    this.fielded = true;
    if (!contact.clean) {
      this.events.push({ type: catching ? 'dropped' : 'misfield', at: this.time, fielder: index });
      this.ball.vel = this.field.catching.spill(this.ball.vel, contact);
      this.field.fumble(index, this.time);
      this.goLive('loose', index);
      return;
    }
    this.stage = 'held';
    this.holder = index;
    this.field.hold(index, this.time);
    this.events.push({ type: catching ? 'caught' : 'stopped', at: this.time, fielder: index });
    if (catching && this.canDismiss) {
      this.finish('caught');
      return;
    }
    // a keeper or bowler at the stumps can take the bails off once he has gathered it
    const far = Math.min(Math.hypot(f.x, f.z - endZ('striker')), Math.hypot(f.x, f.z - endZ('bowler')));
    this.breakAt = this.time + FIELDING.BREAK_STUMPS + Math.max(0, far - 1) / 5;
  }

  /** The runners have set off and at least one of them is not home. */
  private get short(): boolean { return this.runs.active && this.runProgress < RUN.SAFE; }

  /** What the man with the ball does next. */
  private useBall(): void {
    const f = this.fielders[this.holder];
    if (f.action === 'throw') return;
    const near: StumpsEnd = Math.abs(f.z - endZ('striker')) < Math.abs(f.z - endZ('bowler')) ? 'striker' : 'bowler';
    const atStumps = Math.hypot(f.x, f.z - endZ(near)) < 3.5;
    if (f.role !== 'field' && (atStumps || !this.short)) {
      if (!this.short) this.finish();
      else if (this.time >= this.breakAt) {
        this.events.push({ type: 'stumps', at: this.time, end: near, vel: { x: 0, y: 0, z: near === 'striker' ? -4 : 4 }, x: 0 });
        this.runOut(near);
      }
      return;
    }
    if (f.role !== 'field') {
      if (this.time >= this.breakAt) this.release(this.holder, near); // underarm from where he picked it up
      return;
    }
    if (!this.field.canThrow(this.holder)) return;
    if (this.thrown && !this.short) { // it has been back once and nobody is running: the umpire calls it over
      this.finish();
      return;
    }
    // both batters are running, so go for whichever end the ball reaches sooner
    this.throwEnd = this.throwTime(f, 'striker') <= this.throwTime(f, 'bowler') ? 'striker' : 'bowler';
    this.field.startThrow(this.holder, this.throwEnd, this.short);
  }

  /** The ball leaves the hand, with enough speed and height to carry, and flies like any other ball. */
  private release(index: number, end: StumpsEnd = this.throwEnd): void {
    const f = this.fielders[index];
    const { profile } = f;
    const from = this.field.ai.ballInHand(f);
    const flight = this.throwTime(f, end);
    // with a batter short of his ground aim at the stumps, otherwise at the hands of the man behind them
    const left = this.runs.active ? this.runs.duration * RUN.SAFE - (this.time - this.runs.startedAt) : Infinity;
    const atStumps = this.short && flight + FIELDING.BREAK_STUMPS > left - 0.25;
    const target = { x: 0, y: atStumps ? 0.42 : 1.0, z: endZ(end) + (atStumps ? 0 : end === 'striker' ? 0.2 : -0.2) };
    const vel = { x: (target.x - from.x) / flight, y: (target.y - from.y) / flight + 4.905 * flight, z: (target.z - from.z) / flight };
    for (let i = 0; i < 4; i++) { // allow for air drag
      const trial: BallState = { pos: { ...from }, vel: { ...vel }, bounces: 0 };
      for (let t = 0; t < flight; t += STEP) stepBall(trial, STEP);
      if (trial.bounces) break;
      vel.x += (target.x - trial.pos.x) / flight;
      vel.y += (target.y - trial.pos.y) / flight;
      vel.z += (target.z - trial.pos.z) / flight;
    }
    const dist = Math.hypot(from.x, from.z - target.z);
    const wild = (0.05 + dist * 0.016) * (1.65 - profile.throwing) * (atStumps ? 1 : 0.7);
    const nx = (target.z - from.z) / dist;
    const nz = -(target.x - from.x) / dist;
    const across = (gauss(this.rng) * wild) / flight;
    this.ball = { pos: from, vel: { x: vel.x + nx * across, y: vel.y + (gauss(this.rng) * wild * 0.6) / flight, z: vel.z + nz * across }, bounces: 0 };
    this.thrown = { end, by: index, arrive: this.time + flight, crossed: this.runs.active && this.runProgress > 0.5 ? 1 : 0 };
    this.holder = -1;
    this.stage = 'free';
    this.events.push({ type: 'thrown', at: this.time, fielder: index });
    if (f.role !== 'field') { f.move = null; this.field.ai.set(f, 'ready'); }
    f.readyAt = this.time + 0.6;
    this.goLive('throw', index);
  }

  private throwTime(f: Fielder, end: StumpsEnd): number {
    return Math.max(0.16, Math.hypot(f.x, f.z - endZ(end)) / f.profile.throwSpeed);
  }

  private runOut(end: StumpsEnd): void {
    this.stumpsHit[end] = true;
    this.brokenEnd = end;
    this.finish('run_out');
  }

  // ---- running between the wickets ----

  private stepRunning(): void {
    const r = this.runs;
    if (r.active) {
      if (this.time - r.startedAt < r.duration) return;
      r.active = false;
      r.completed++;
      this.events.push({ type: 'run', at: this.time, completed: r.completed });
      this.nextCallAt = this.time;
    }
    if (this.time < this.nextCallAt) return;
    this.nextCallAt = this.time + 0.15;
    if (this.shouldRun()) {
      r.active = true;
      r.startedAt = this.time;
      r.duration = r.completed === 0 ? RUN.FIRST : RUN.NEXT;
    }
  }

  /** The caller's judgement: is the ball far enough away to get home? The estimate is imperfect. */
  private shouldRun(): boolean {
    if (this.stage === 'held' && this.runs.completed === 0) return false;
    if (this.thrown && this.plan && this.fielders[this.plan.fielder].role !== 'field') return false; // on its way to the stumps
    // Law 25: no leg byes unless a stroke was played
    if (this.padAt !== null && !this.contact && !this.swing) return false;
    if (this.stage === 'free' && this.plan?.airborne && this.contact) return false;
    const need = this.runs.completed === 0 ? RUN.FIRST : RUN.NEXT;
    const back = this.ballBackIn();
    return back + gauss(this.rng) * 0.14 > need + 0.3;
  }

  /** Estimated seconds until either set of stumps could be broken. */
  private ballBackIn(): number {
    if (this.stage === 'held') {
      const f = this.fielders[this.holder];
      const wait = f.action === 'throw' ? this.field.untilRelease(this.holder) : 0.7;
      return wait + Math.min(this.throwTime(f, 'striker'), this.throwTime(f, 'bowler')) + 0.2;
    }
    const { plan } = this;
    if (!plan) return Infinity;
    const { point, at, fielder, kind } = plan;
    const from = Math.min(Math.hypot(point.x, point.z - endZ('striker')), Math.hypot(point.x, point.z - endZ('bowler')));
    const f = this.fielders[fielder];
    const pickUp = f.role === 'field' ? (kind === 'dive' ? 1.4 : 0.62) : from < 3.5 ? 0 : 0.4;
    return at - this.time + pickUp + from / f.profile.throwSpeed + 0.2;
  }

  // ---- result ----

  private finish(wicket?: WicketType, boundary: 0 | 4 | 6 = 0): void {
    this.dead = true;
    const { spec, contact, swing, runs } = this;
    let ran = wicket && wicket !== 'run_out' ? 0 : runs.completed;
    // Law 19.8: an overthrow to the rope adds four to the runs already made, counting one if they had crossed
    const overthrow = boundary > 0 && this.thrown !== null;
    if (overthrow) ran += this.thrown!.crossed;
    const scored = overthrow ? ran + 4 : boundary ? Math.max(boundary, ran) : ran;
    const isNoBall = spec.isNoBall;
    const isWide = this.wide && !isNoBall && !contact && this.padAt === null; // a no-ball is never also a wide
    const isLegBye = !contact && this.padAt !== null && scored > 0;
    const isBye = !contact && this.padAt === null && !isWide && scored > 0;
    const penalty = isWide || isNoBall ? 1 : 0;
    const batRuns = contact ? scored : 0;
    const total = scored + penalty;

    const timing = swing ? classifyTiming(swing.timingErrorMs) : { rating: 'miss' as const, quality: 0 };
    const shotType: ShotType = contact ? contact.shot : swing ? 'miss' : 'none';
    const landing = this.landing();
    const distance = contact ? Math.round((boundary === 6 ? this.carry6() : this.farthest) * 10) / 10 : 0;
    const v = contact?.vel ?? this.ball.vel;
    const deg = 180 / Math.PI;
    const fielder = wicket === 'caught' ? this.holder : undefined;

    const outcome: BallOutcome = {
      deliveryId: spec.id,
      deliveryType: spec.type,
      shotType,
      timing: timing.rating,
      timingErrorMs: swing ? Math.round(swing.timingErrorMs) : 0,
      timingScore: Math.round(timing.quality * 100) / 100,
      contact: contact !== null,
      runs: total,
      batRuns,
      extraRuns: total - batRuns,
      isWide,
      isNoBall,
      isBye,
      isLegBye,
      legalDelivery: !isWide && !isNoBall,
      isWicket: wicket !== undefined,
      wicketType: wicket,
      caughtByFielderIndex: fielder,
      wicketEnd: wicket === 'run_out' ? this.brokenEnd : undefined,
      runsCompleted: ran,
      isOverthrow: overthrow || undefined,
      isBoundary: boundary > 0,
      isSix: boundary === 6,
      distanceMeters: distance,
      apexMeters: contact ? Math.round(this.apex * 10) / 10 : 0,
      exitVelocity: { ...v },
      landingPos: landing,
      ...this.describe(wicket, boundary, scored, { isWide, isBye, isLegBye, shotType, fielder, distance, overthrow }),
      shotPower: swing ? Math.round(clamp(swing.swing.intensity, 0, 1) * 100) / 100 : 0,
      shotAngleDeg: contact ? Math.round(Math.atan2(v.x, -v.z) * deg) : 0,
      launchElevationDeg: contact ? Math.round(Math.atan2(v.y, Math.hypot(v.x, v.z)) * deg) : 0,
      inputSource: (swing?.swing.source ?? 'keyboard') as InputSource,
      timestamp: this.now(),
    };
    this.outcome = outcome;
    if (wicket) this.field.celebrate();
    this.events.push({ type: 'dead', at: this.time, outcome });
  }

  private landing(): Vec3 {
    return this.firstLanding ?? { ...this.ball.pos };
  }

  /** How far a six would have carried. */
  private carry6(): number {
    const start = this.contact!.pos;
    const land = predictPath(copyBall(this.ball)).find((p) => p.bounces > 0) ?? this.ball.pos;
    return Math.hypot(land.x - start.x, land.z - start.z);
  }

  private describe(
    wicket: WicketType | undefined, boundary: 0 | 4 | 6, scored: number,
    o: { isWide: boolean; isBye: boolean; isLegBye: boolean; shotType: ShotType; fielder?: number; distance: number; overthrow: boolean },
  ): { feedback: string; subtext: string } {
    const { spec, contact, swing } = this;
    const shot = SHOT_LABELS[o.shotType];
    const runsText = `${scored} run${scored === 1 ? '' : 's'}`;
    const ball = `${spec.speedKmh} km/h ${spec.label}`;
    const freeHit = spec.isNoBall ? ' • Free hit next' : '';
    if (wicket === 'bowled') return { feedback: 'BOWLED!', subtext: contact ? 'Off the bat and onto the stumps' : ball };
    if (wicket === 'lbw') return { feedback: 'LBW!', subtext: 'Hit in line and going on to the stumps' };
    if (wicket === 'caught') {
      const f = this.fielders[o.fielder!];
      const by = f.role === 'bowler' ? 'Caught and bowled' : f.role === 'keeper' ? 'Caught behind' : `Caught at ${f.name.toLowerCase()}`;
      return { feedback: 'CAUGHT!', subtext: `${by} • ${contact!.edge ? 'Edged' : shot}` };
    }
    if (wicket === 'run_out') return { feedback: 'RUN OUT!', subtext: scored ? `${runsText} completed` : 'Short of the crease' };
    if (o.isWide) return { feedback: 'WIDE!', subtext: scored ? `Wide and ${runsText}` : 'One extra, ball to be bowled again' };
    const nb = spec.isNoBall ? 'NO BALL! ' : '';
    if (o.overthrow) return { feedback: `${nb}OVERTHROWS! ${scored}`, subtext: `The throw beat everyone to the rope${freeHit}` };
    if (boundary && !contact) return { feedback: `${nb}FOUR ${o.isLegBye ? 'LEG BYES' : 'BYES'}`, subtext: `Beat everyone to the rope${freeHit}` };
    if (boundary === 6) return { feedback: `${nb}SIX!`, subtext: `${shot} • ${Math.round(o.distance)} m${freeHit}` };
    if (boundary === 4) return { feedback: `${nb}FOUR!`, subtext: `${contact!.edge ? 'Edged' : shot} to the rope${freeHit}` };
    if (o.isBye || o.isLegBye) return { feedback: `${nb}${o.isBye ? 'BYES' : 'LEG BYES'}`, subtext: `${runsText}${freeHit}` };
    if (contact) {
      if (scored) return { feedback: `${nb}${scored === 1 ? 'SINGLE' : `${scored} RUNS`}`, subtext: `${contact.edge ? 'Edged' : shot}${freeHit}` };
      return { feedback: `${nb}${o.shotType === 'defensive' ? 'DEFENDED' : 'NO RUN'}`, subtext: `${contact.edge ? 'Edged' : shot}${freeHit}` };
    }
    if (spec.isNoBall) return { feedback: 'NO BALL!', subtext: 'Overstepped • Free hit next' };
    if (this.padAt !== null) return { feedback: 'HIT THE PADS', subtext: ball };
    if (!swing) return { feedback: 'LEFT ALONE', subtext: ball };
    return { feedback: swing.timingErrorMs < -225 ? 'TOO EARLY!' : swing.timingErrorMs > 160 ? 'TOO LATE!' : 'BEATEN!', subtext: ball };
  }
}

const endZ = (end: StumpsEnd) => (end === 'striker' ? PITCH.STRIKER_STUMPS_Z : PITCH.BOWLER_STUMPS_Z);
