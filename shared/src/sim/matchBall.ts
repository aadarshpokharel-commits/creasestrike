import { PITCH, SHOT_LABELS } from '../constants/game.js';
import { classifyTiming } from '../physics/shotEngine.js';
import { createRng, sampleDeliveryPosition } from '../physics/ballTrajectory.js';
import type { BallOutcome, DeliverySpec, InputSource, ShotType, SwingEvent, Vec3 } from '../types/game.js';
import { STEP, copyBall, predictPath, stepBall, type BallState, type PathPoint } from './ball.js';
import { clamp, collideBat, gauss, nameShot, planSwing, type SwingPlan } from './bat.js';
import {
  BOWLER, FIELDING, KEEPER, catchChance, createField, intercept, moveFielder, stopChance,
  type Fielder, type Interception,
} from './field.js';

export type StumpsEnd = 'striker' | 'bowler';
export type WicketType = NonNullable<BallOutcome['wicketType']>;

export type MatchEvent =
  | { type: 'pitched'; at: number }
  | { type: 'bat'; at: number; exitSpeed: number; edge: boolean }
  | { type: 'pad'; at: number }
  | { type: 'stumps'; at: number; end: StumpsEnd; vel: Vec3; x: number }
  | { type: 'caught' | 'dropped' | 'stopped' | 'misfield' | 'thrown'; at: number; fielder: number }
  | { type: 'run'; at: number; completed: number }
  | { type: 'rope'; at: number; full: boolean }
  | { type: 'dead'; at: number; outcome: BallOutcome };

interface Contact {
  at: number; pos: Vec3; vel: Vec3; faceness: number; edge: boolean; shot: ShotType;
}

const RUN = { REACT: 0.3, FIRST: 3.15, NEXT: 3.0, SAFE: 0.96 } as const;
const STUMP_HALF = PITCH.STUMP_SPREAD / 2 + PITCH.STUMP_RADIUS + PITCH.BALL_RADIUS - 0.008;
const PADS_Z = 8.92;

export interface MatchBallOptions { seed?: number; now?: () => number }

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
  fielders: Fielder[] = createField();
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
  private stage: 'bowled' | 'free' | 'held' | 'thrown' = 'bowled';
  private pitched = false;
  private wide = false;
  private padAt: number | null = null;
  private inPlay = false;
  private pathAt = 0;
  private path: PathPoint[] = [];
  private plan: Interception | null = null;
  private throwPlan: { end: StumpsEnd; arrive: number; direct: boolean; from: number } | null = null;
  private pendingThrowAt = 0;
  private nextCallAt = 0;
  private stumpsHit = { striker: false, bowler: false };
  private firstLanding: Vec3 | null = null;
  private farthest = 0;

  constructor(readonly spec: DeliverySpec, options: MatchBallOptions = {}) {
    this.rng = createRng(options.seed ?? Math.floor(Math.random() * 2 ** 31));
    this.now = options.now ?? Date.now;
    this.ball = { pos: { ...spec.releasePos }, vel: { ...spec.initialVel }, bounces: 0 };
  }

  /** The batter commits to a stroke now. One stroke per ball. */
  play(event: SwingEvent): boolean {
    if (this.swing || this.dead || this.stage !== 'bowled') return false;
    this.swing = planSwing(this.spec, event, this.time + this.carry, this.rng);
    return true;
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
      return;
    }
    if (this.stage === 'bowled') this.stepBowled();
    else if (this.stage === 'free') this.stepFree();
    else if (this.stage === 'thrown') this.stepThrown();
    if (this.dead) return;
    if (this.inPlay) {
      this.stepField();
      if (!this.dead) this.stepRunning();
    }
    if (!this.dead && this.time > 20) this.finish();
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
      if (this.swing && t >= this.swing.pressedAt) {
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
      this.goLive(0.05);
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
    this.goLive(FIELDING.REACTION);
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
    this.goLive(FIELDING.REACTION);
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
      if (end === 'striker' && this.canDismiss && !this.wide) {
        this.finish('bowled');
        return;
      }
      this.goLive(0.1);
    }
    if (Math.hypot(pos.x, pos.z) >= PITCH.BOUNDARY_RADIUS) {
      this.events.push({ type: 'rope', at: this.time, full: this.contact !== null && this.ball.bounces === 0 });
      this.finish(undefined, this.contact !== null && this.ball.bounces === 0 ? 6 : 4);
    }
  }

  /** Predicts the ball's path and sends the two best-placed fielders. */
  private goLive(reaction: number, exclude = -1): void {
    const starting = !this.inPlay;
    this.inPlay = true;
    this.path = predictPath(copyBall(this.ball));
    this.pathAt = this.time;
    this.plan = null;
    const hits: Interception[] = [];
    this.fielders.forEach((f, i) => {
      if (starting) f.readyAt = this.time + (f.role === 'keeper' ? Math.min(reaction, 0.14) : reaction);
      if (i === exclude) f.readyAt = this.time + 0.9;
      f.state = 'idle';
      f.target = null;
      const hit = intercept(f, i, this.path, this.time);
      if (hit) hits.push(hit);
    });
    hits.sort((a, b) => a.t - b.t);
    this.plan = hits[0] ?? null;
    for (const h of hits.slice(0, 2)) {
      const f = this.fielders[h.fielder];
      f.state = 'chase';
      const behind = h === hits[0] ? 0 : 3; // the second man backs up
      f.target = { x: h.point.x + Math.sign(h.point.x || 1) * behind, z: h.point.z };
    }
    if (!hits.length) {
      // nobody can cut it off: the nearest still gives chase
      const end = this.path[this.path.length - 1];
      const near = this.fielders.reduce((a, b) => (Math.hypot(a.x - end.x, a.z - end.z) < Math.hypot(b.x - end.x, b.z - end.z) ? a : b));
      const d = Math.hypot(end.x, end.z);
      const k = Math.min(1, (PITCH.BOUNDARY_RADIUS - 1) / Math.max(d, 1));
      if (near.role === 'field') {
        near.state = 'chase';
        near.target = { x: end.x * k, z: end.z * k };
      }
    }
    if (starting) this.nextCallAt = this.time + RUN.REACT;
  }

  private stepField(): void {
    for (const f of this.fielders) if (this.time >= f.readyAt) moveFielder(f, STEP);
    if (this.stage === 'free' && this.plan && this.time - this.pathAt >= this.plan.t) this.onReached(this.plan);
    else if (this.stage === 'free' && !this.plan && Math.hypot(this.ball.vel.x, this.ball.vel.y, this.ball.vel.z) < 0.05) this.goLive(0);
    if (this.dead || this.stage !== 'held') return;
    if (this.time < this.pendingThrowAt) return;
    if (!this.runs.active) {
      this.finish();
      return;
    }
    if (this.runProgress < RUN.SAFE) this.throwBall();
  }

  private onReached(hit: Interception): void {
    const f = this.fielders[hit.fielder];
    const index = hit.fielder;
    f.x += clamp(this.ball.pos.x - f.x, -FIELDING.DIVE, FIELDING.DIVE);
    f.z += clamp(this.ball.pos.z - f.z, -FIELDING.DIVE, FIELDING.DIVE);
    const catching = hit.airborne && this.contact !== null;
    const { vel } = this.ball;
    if (this.rng() < (catching ? catchChance(hit, f.role) : stopChance(hit))) {
      this.stage = 'held';
      this.holder = index;
      f.state = 'hold';
      this.events.push({ type: catching ? 'caught' : 'stopped', at: this.time, fielder: index });
      if (catching && this.canDismiss) {
        this.finish('caught');
        return;
      }
      this.pendingThrowAt = this.time + FIELDING.GATHER + 0.35 * hit.stretch;
      return;
    }
    this.events.push({ type: catching ? 'dropped' : 'misfield', at: this.time, fielder: index });
    const keep = catching ? 0.18 : 0.5;
    this.ball.vel = { x: vel.x * keep + gauss(this.rng) * 0.8, y: catching ? 0.5 : 0, z: vel.z * keep + gauss(this.rng) * 0.8 };
    this.ball.bounces = Math.max(1, this.ball.bounces);
    this.goLive(0.1, index);
  }

  private throwBall(): void {
    const f = this.fielders[this.holder];
    // Both batters are running, so go for whichever set of stumps the ball reaches sooner
    const end = this.throwTime(f, 'striker') <= this.throwTime(f, 'bowler') ? 'striker' : 'bowler';
    const flight = this.throwTime(f, end);
    const dist = Math.hypot(f.x, f.z - endZ(end));
    this.throwPlan = {
      end, from: this.time, arrive: this.time + flight,
      direct: this.rng() < clamp(0.5 - dist * 0.007, 0.08, 0.5),
    };
    f.state = 'throw';
    this.events.push({ type: 'thrown', at: this.time, fielder: this.holder });
    this.holder = -1;
    this.stage = 'thrown';
    const y0 = 1.7;
    this.ball.pos = { x: f.x, y: y0, z: f.z };
    this.ball.vel = { x: -f.x / flight, y: (0.55 - y0 + 0.5 * 9.81 * flight * flight) / flight, z: (endZ(end) - f.z) / flight };
  }

  private throwTime(f: Fielder, end: StumpsEnd): number {
    return Math.max(0.12, Math.hypot(f.x, f.z - endZ(end)) / FIELDING.THROW_SPEED);
  }

  private stepThrown(): void {
    const p = this.throwPlan!;
    const { pos, vel } = this.ball;
    if (this.time < p.arrive) {
      vel.y -= 9.81 * STEP;
      pos.x += vel.x * STEP;
      pos.y = Math.max(PITCH.BALL_RADIUS, pos.y + vel.y * STEP);
      pos.z += vel.z * STEP;
      return;
    }
    // a direct hit breaks the stumps at once; otherwise the keeper or bowler has to gather and do it
    const receiver = this.fielders[p.end === 'striker' ? KEEPER : BOWLER];
    receiver.target = { x: 0.35, z: endZ(p.end) + (p.end === 'striker' ? 0.4 : -0.4) };
    const brokenAt = p.arrive + (p.direct ? 0 : FIELDING.BREAK_STUMPS);
    if (this.time < brokenAt) return;
    if (this.runs.active && this.runProgress < RUN.SAFE) {
      this.stumpsHit[p.end] = true;
      this.events.push({ type: 'stumps', at: this.time, end: p.end, vel: { x: 0, y: 0, z: p.end === 'striker' ? 5 : -5 }, x: 0 });
      this.finish('run_out');
      return;
    }
    this.stage = 'held';
    this.holder = p.end === 'striker' ? KEEPER : BOWLER;
    this.throwPlan = null;
    this.pendingThrowAt = this.time;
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
    if (this.stage === 'thrown' || this.stage === 'held') {
      if (this.runs.completed === 0 || this.stage === 'thrown') return false;
    }
    // Law 25: no leg byes unless a stroke was played
    if (this.padAt !== null && !this.contact && !this.swing) return false;
    if (this.stage === 'free' && this.plan?.airborne && this.contact) return false;
    const need = this.runs.completed === 0 ? RUN.FIRST : RUN.NEXT;
    const back = this.ballBackIn();
    return back + gauss(this.rng) * 0.16 > need + 0.12;
  }

  /** Estimated seconds until either set of stumps could be broken. */
  private ballBackIn(): number {
    if (this.stage === 'held') {
      const f = this.fielders[this.holder];
      return Math.max(0, this.pendingThrowAt - this.time) + Math.min(this.throwTime(f, 'striker'), this.throwTime(f, 'bowler')) + 0.2;
    }
    if (!this.plan) return Infinity;
    const { point, t } = this.plan;
    const from = Math.min(Math.hypot(point.x, point.z - endZ('striker')), Math.hypot(point.x, point.z - endZ('bowler')));
    return this.pathAt + t - this.time + FIELDING.GATHER + from / FIELDING.THROW_SPEED + 0.2;
  }

  // ---- result ----

  private finish(wicket?: WicketType, boundary: 0 | 4 | 6 = 0): void {
    this.dead = true;
    const { spec, contact, swing, runs } = this;
    const ran = wicket && wicket !== 'run_out' ? 0 : runs.completed;
    const scored = boundary ? Math.max(boundary, ran) : ran;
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
      wicketEnd: wicket === 'run_out' ? this.throwPlan?.end : undefined,
      runsCompleted: ran,
      isBoundary: boundary > 0,
      isSix: boundary === 6,
      distanceMeters: distance,
      apexMeters: contact ? Math.round(this.apex * 10) / 10 : 0,
      exitVelocity: { ...v },
      landingPos: landing,
      ...this.describe(wicket, boundary, scored, { isWide, isBye, isLegBye, shotType, fielder, distance }),
      shotPower: swing ? Math.round(clamp(swing.swing.intensity, 0, 1) * 100) / 100 : 0,
      shotAngleDeg: contact ? Math.round(Math.atan2(v.x, -v.z) * deg) : 0,
      launchElevationDeg: contact ? Math.round(Math.atan2(v.y, Math.hypot(v.x, v.z)) * deg) : 0,
      inputSource: (swing?.swing.source ?? 'keyboard') as InputSource,
      timestamp: this.now(),
    };
    this.outcome = outcome;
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
    o: { isWide: boolean; isBye: boolean; isLegBye: boolean; shotType: ShotType; fielder?: number; distance: number },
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
