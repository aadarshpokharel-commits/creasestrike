import { describe, expect, it } from 'vitest';
import {
  FIELDER_SPOTS, PITCH, applyOutcomeToScore, batPose, calculateRunRate, calculateStrikeRate, createDeliverySpec,
  createField, createInitialScore, createRng, drawFrontFoot, formatOvers, isInningsOver, predictPath,
  sampleDeliveryPosition, type BallOutcome, type ScoreState,
} from '../index.js';
import { SWINGS, playBall, type SwingName } from './play.js';

const seeds = (n: number, from = 1) => Array.from({ length: n }, (_, i) => from + i);
const rate = <T,>(xs: T[], f: (x: T) => boolean) => xs.filter(f).length / xs.length;

describe('Ball flight', () => {
  it('bowls a ball that pitches and reaches the batter', () => {
    const spec = createDeliverySpec({ id: 'd', type: 'straight', difficulty: 'easy', rng: createRng(42) });
    const at = sampleDeliveryPosition(spec, spec.arrivalTimeSec);
    expect(at.hasBounced).toBe(true);
    expect(at.pos.z).toBeCloseTo(PITCH.CONTACT_Z, 2);
  });

  it('counts a landing as a bounce, however slowly the ball is moving', () => {
    // A block that dropped at the batter's feet used to roll without ever "bouncing", so it could be caught
    for (const y of [0.3, 0.79, 1.4]) for (const vy of [-0.5, 0, 1]) {
      const path = predictPath({ pos: { x: 0, y, z: 8.5 }, vel: { x: -0.7, y: vy, z: -2.2 }, bounces: 0 });
      expect(path.find((p) => p.y <= PITCH.BALL_RADIUS)!.bounces).toBeGreaterThan(0);
    }
  });
});

describe('Bat and ball', () => {
  it('meets the ball where the blade is', () => {
    const hits = seeds(60).map((seed) => playBall({ seed, type: 'straight', shot: 'straight' })).filter((r) => r.ball.contact);
    expect(hits.length).toBeGreaterThan(50);
    for (const { ball } of hits) {
      const c = ball.contact!;
      const { sweet } = batPose(ball.swing!, c.at);
      expect(Math.hypot(c.pos.x - sweet.x, c.pos.y - sweet.y, c.pos.z - sweet.z)).toBeLessThan(0.42);
    }
  });

  it('beats the bat when the stroke cannot reach the line of the ball', () => {
    const wideOfLeg = seeds(60).map((seed) => playBall({ seed, type: 'leg_side', shot: 'cut' }));
    expect(rate(wideOfLeg, (r) => r.outcome.contact)).toBeLessThan(0.1);
    const outsideOff = seeds(60).map((seed) => playBall({ seed, type: 'off_side', shot: 'cut' }));
    expect(rate(outsideOff, (r) => r.outcome.contact)).toBeGreaterThan(0.85);
  });

  it('misses when the swing is far too early, and the ball carries on', () => {
    for (const seed of seeds(40)) {
      const { outcome, events } = playBall({ seed, type: 'full_length', shot: 'loft', errorMs: -300 });
      expect(outcome.contact).toBe(false);
      if (outcome.wicketType !== 'bowled') continue;
      // out only when the ball gets there, not when the key was pressed
      const stumps = events.find((e) => e.type === 'stumps')!;
      expect(stumps.at).toBeGreaterThan(events.find((e) => e.type === 'pitched')!.at);
    }
  });

  it('sends cover drives to the off side, and pulls and on drives to leg', () => {
    const angle = (shot: SwingName) => {
      const rs = seeds(60).map((seed) => playBall({ seed, type: 'straight', shot }).outcome).filter((o) => o.contact);
      return rs.reduce((a, o) => a + o.shotAngleDeg, 0) / rs.length;
    };
    expect(angle('cover')).toBeGreaterThan(15);
    expect(angle('on')).toBeLessThan(-15);
    expect(angle('pull')).toBeLessThan(-35);
  });

  it('puts early swings in the air and late ones into the ground', () => {
    const lift = (errorMs: number) => {
      const rs = seeds(60).map((seed) => playBall({ seed, type: 'good_length', shot: 'straight', errorMs }).outcome).filter((o) => o.contact);
      return rs.reduce((a, o) => a + o.launchElevationDeg, 0) / rs.length;
    };
    expect(lift(-130)).toBeGreaterThan(lift(0) + 5);
    expect(lift(100)).toBeLessThan(lift(0) - 5);
  });

  it('rewards good timing', () => {
    const runs = (errorMs: number) => seeds(200).reduce((a, seed) => a + playBall({ seed, shot: 'loft', errorMs }).outcome.runs, 0);
    expect(runs(0)).toBeGreaterThan(runs(-140) * 2);
  });
});

describe('Results come from events', () => {
  const every = (Object.keys(SWINGS) as SwingName[]).flatMap((shot) =>
    [-130, 0, 90].flatMap((errorMs) => seeds(40).map((seed) => playBall({ seed: seed * 13, shot, errorMs, extras: true }))));

  it('ends every ball exactly once and leaves nobody running', () => {
    for (const { events, ball } of every) {
      expect(events.filter((e) => e.type === 'dead')).toHaveLength(1);
      expect(ball.time).toBeLessThan(16);
    }
  });

  it('matches each result to what happened on the field', () => {
    for (const { outcome: o, events, ball } of every) {
      const saw = (type: string) => events.some((e) => e.type === type);
      expect(o.contact).toBe(saw('bat'));
      expect(o.isBoundary).toBe(saw('rope'));
      if (o.isSix) expect(events.some((e) => e.type === 'rope' && e.full)).toBe(true);
      if (o.wicketType === 'bowled' || o.wicketType === 'run_out') expect(saw('stumps')).toBe(true);
      if (o.wicketType === 'caught') {
        expect(saw('caught')).toBe(true);
        expect(ball.ball.bounces).toBe(0);
      }
      const ran = events.filter((e) => e.type === 'run').length;
      if (!o.isBoundary && o.wicketType !== 'caught' && o.wicketType !== 'bowled' && o.wicketType !== 'lbw') expect(o.runsCompleted).toBe(ran);
      expect(o.runs).toBe(o.batRuns + o.extraRuns);
      expect(o.legalDelivery).toBe(!o.isWide && !o.isNoBall);
    }
  });

  it('gives the same result at 30, 60 and 144 frames a second', () => {
    for (const seed of seeds(40)) {
      const [a, b, c] = [30, 60, 144].map((fps) => playBall({ seed, shot: 'cover', errorMs: 40, frame: 1 / fps }).outcome);
      expect([b.runs, b.wicketType, b.contact]).toEqual([a.runs, a.wicketType, a.contact]);
      expect([c.runs, c.wicketType, c.contact]).toEqual([a.runs, a.wicketType, a.contact]);
    }
  });
});

describe('Laws', () => {
  it('fields eleven players', () => {
    expect(FIELDER_SPOTS).toHaveLength(9);
    expect(createField()).toHaveLength(11);
  });

  it('bowls out a batter who leaves a straight full ball, but not on a free hit or no-ball', () => {
    const left = (o: object) => seeds(80).map((seed) => playBall({ seed, type: 'yorker', ...o }).outcome);
    expect(rate(left({}), (o) => o.wicketType === 'bowled')).toBeGreaterThan(0.8);
    expect(left({ freeHit: true }).some((o) => o.isWicket)).toBe(false);
    expect(left({ noBall: true }).some((o) => o.isWicket)).toBe(false);
  });

  it('allows only a run out on a free hit', () => {
    const outs = seeds(300).map((seed) => playBall({ seed, shot: 'loft', errorMs: -100, freeHit: true }).outcome).filter((o) => o.isWicket);
    expect(outs.every((o) => o.wicketType === 'run_out')).toBe(true);
  });

  it('calls a wide from where the ball passes, and not if it is hit', () => {
    const wide = (shot?: SwingName) => playBall({ seed: 4, type: 'straight', shot, tweak: (s) => { s.bounceX = 0.95; s.initialVel.x = 0.9; s.seamDeviationX = 0; } }).outcome;
    const o = wide();
    expect(o.isWide).toBe(true);
    expect(o.legalDelivery).toBe(false);
    expect(o.runs).toBeGreaterThanOrEqual(1);
    expect(wide('cut').contact && wide('cut').isWide).toBe(false);
    expect(playBall({ seed: 4, type: 'straight' }).outcome.isWide).toBe(false);
  });

  it('gives lbw only when a ball pitched in line hits the pad and was going on to hit', () => {
    const lbws = seeds(500).map((seed) => playBall({ seed, difficulty: 'hard', shot: 'straight', errorMs: -260 })).filter((r) => r.outcome.wicketType === 'lbw');
    expect(lbws.length).toBeGreaterThan(0);
    for (const { spec, events, outcome } of lbws) {
      expect(spec.bounceX).toBeGreaterThan(-PITCH.STUMP_SPREAD / 2 - PITCH.BALL_RADIUS);
      expect(events.some((e) => e.type === 'pad')).toBe(true);
      expect(outcome.contact).toBe(false);
    }
    const pitchedOutsideLeg = playBall({ seed: 1, type: 'straight', tweak: (s) => { s.bounceX = -0.3; s.initialVel.x = 0; s.swingAccelX = 0; s.seamDeviationX = 0.4; s.restitution = 0.4; } }).outcome;
    expect(pitchedOutsideLeg.wicketType).not.toBe('lbw');
  });

  it('calls no-balls from the front foot at a believable rate', () => {
    const rng = createRng(3);
    const feet = Array.from({ length: 4000 }, () => drawFrontFoot('easy', rng));
    expect(rate(feet, (f) => f > 0)).toBeGreaterThan(0.02);
    expect(rate(feet, (f) => f > 0)).toBeLessThan(0.05);
  });
});

const result = (o: Partial<BallOutcome> = {}): BallOutcome => ({
  ...playBall({ seed: 3, type: 'medium' }).outcome,
  runs: 0, batRuns: 0, extraRuns: 0, runsCompleted: 0, isWide: false, isNoBall: false, isBye: false, isLegBye: false,
  legalDelivery: true, isWicket: false, wicketType: undefined, isBoundary: false, isSix: false, ...o,
});
const single = result({ runs: 1, batRuns: 1, runsCompleted: 1, contact: true });
const play = (balls: BallOutcome[], score: ScoreState = createInitialScore(12, 3)) => balls.reduce(applyOutcomeToScore, score);

describe('Scoring', () => {
  it('tracks overs, rates and the end of an innings', () => {
    const s = play([result({ runs: 6, batRuns: 6, isBoundary: true, isSix: true }), ...Array(5).fill(result())], createInitialScore(6, 2));
    expect([s.runs, s.sixes, s.balls, formatOvers(s.balls)]).toEqual([6, 1, 6, '1.0']);
    expect(calculateStrikeRate(6, 1)).toBe(600);
    expect(calculateRunRate(6, 6)).toBe(6);
    expect(isInningsOver(s)).toBe(true);
  });

  it('rotates the strike on odd runs and at the end of an over', () => {
    expect(play([single]).striker).toBe(1);
    expect(play([single, single]).striker).toBe(0);
    // a boundary keeps the strike, even if they had already crossed
    expect(play([result({ runs: 4, batRuns: 4, isBoundary: true, runsCompleted: 1 })]).striker).toBe(0);
    expect(play(Array(6).fill(result())).striker).toBe(1);
    expect(play([...Array(5).fill(result()), single]).striker).toBe(0);
    expect(play([single, single, single]).batters.map((b) => b.runs)).toEqual([2, 1]);
  });

  it('charges extras to the right place', () => {
    const wide = result({ runs: 3, extraRuns: 3, isWide: true, legalDelivery: false, runsCompleted: 2 });
    const noBall = result({ runs: 5, batRuns: 4, extraRuns: 1, isNoBall: true, legalDelivery: false, isBoundary: true });
    const byes = result({ runs: 2, extraRuns: 2, isBye: true, runsCompleted: 2 });
    const s = play([wide, noBall, byes]);
    expect([s.runs, s.wides, s.noBalls, s.byes, s.balls]).toEqual([10, 3, 1, 2, 1]);
    expect(s.batters[0]).toEqual({ runs: 4, balls: 2, out: false });
    expect(s.runs).toBe(s.batters.reduce((a, b) => a + b.runs, 0) + s.wides + s.noBalls + s.byes + s.legByes);
  });

  it('keeps a free hit when it is bowled as a wide', () => {
    const noBall = result({ runs: 1, extraRuns: 1, isNoBall: true, legalDelivery: false });
    const wide = result({ runs: 1, extraRuns: 1, isWide: true, legalDelivery: false });
    expect(play([noBall]).nextBallFreeHit).toBe(true);
    expect(play([noBall, wide]).nextBallFreeHit).toBe(true);
    expect(play([noBall, wide, result()]).nextBallFreeHit).toBe(false);
  });

  it('dismisses the right batter', () => {
    const bowled = play([result({ isWicket: true, wicketType: 'bowled' })]);
    expect([bowled.batters[0].out, bowled.striker, bowled.nonStriker]).toEqual([true, 2, 1]);
    // going for a first run: the partner is running to the striker's end
    const near = play([result({ isWicket: true, wicketType: 'run_out', wicketEnd: 'striker' })]);
    expect([near.batters[1].out, near.striker, near.nonStriker]).toEqual([true, 2, 0]);
    const far = play([result({ isWicket: true, wicketType: 'run_out', wicketEnd: 'bowler' })]);
    expect([far.batters[0].out, far.striker, far.nonStriker]).toEqual([true, 1, 2]);
  });

  it('adds up over 300 complete simulated innings', () => {
    const shots = Object.keys(SWINGS) as SwingName[];
    const rng = createRng(77);
    const seen = new Set<string>();
    for (let m = 0; m < 300; m++) {
      let s = createInitialScore(12, 3, 24);
      while (!isInningsOver(s)) {
        const { outcome } = playBall({
          seed: Math.floor(rng() * 1e9), shot: rng() < 0.92 ? shots[Math.floor(rng() * shots.length)] : undefined,
          errorMs: (rng() - 0.5) * 260, extras: true, freeHit: s.nextBallFreeHit, frame: 1 / 30,
        });
        if (outcome.wicketType) seen.add(outcome.wicketType);
        s = applyOutcomeToScore(s, outcome);
        expect(s.totalDeliveries).toBeLessThan(40);
      }
      expect(s.runs).toBe(s.batters.reduce((a, b) => a + b.runs, 0) + s.wides + s.noBalls + s.byes + s.legByes);
      expect(s.batters.filter((b) => b.out)).toHaveLength(s.wickets);
      expect(s.balls).toBeLessThanOrEqual(12);
      expect(s.history).toHaveLength(s.totalDeliveries);
    }
    for (const how of ['bowled', 'caught', 'run_out']) expect(seen).toContain(how);
  }, 60_000);
});
