import { describe, expect, it } from 'vitest';
import {
  PITCH,
  applyOutcomeToScore,
  calculateRunRate,
  calculateShotOutcome,
  calculateStrikeRate,
  createDeliverySpec,
  createInitialScore,
  createRng,
  formatOvers,
  isInningsOver,
  resolveMissOutcome,
  sampleDeliveryPosition,
  simulateHitTrajectory,
  type SwingEvent,
} from '../index.js';

const baseSwing = (overrides: Partial<SwingEvent> = {}): SwingEvent => ({
  sessionId: 'TEST12',
  intensity: 0.9,
  direction: 'straight',
  angleDeg: 0,
  elevationDeg: 24,
  swingSpeed: 28,
  durationMs: 200,
  timestamp: Date.now(),
  source: 'keyboard',
  ...overrides,
});

describe('Ball Trajectory & Delivery Physics', () => {
  it('generates a valid delivery that bounces on the pitch and reaches the crease', () => {
    const rng = createRng(42);
    const spec = createDeliverySpec({ id: 'd1', type: 'straight', difficulty: 'easy', rng });
    expect(spec.bounceZ).toBeGreaterThan(0);
    expect(spec.bounceZ).toBeLessThan(PITCH.CONTACT_Z);
    expect(spec.arrivalTimeSec).toBeGreaterThan(0.4);
    expect(spec.arrivalTimeSec).toBeLessThan(2.0);

    const sampleAtCrease = sampleDeliveryPosition(spec, spec.arrivalTimeSec);
    expect(sampleAtCrease.hasBounced).toBe(true);
    expect(sampleAtCrease.pos.y).toBeGreaterThanOrEqual(PITCH.BALL_RADIUS);
    expect(sampleAtCrease.pos.z).toBeGreaterThan(7.5);
  });

  it('simulates a towering six crossing the boundary rope on the full', () => {
    const sim = simulateHitTrajectory(
      { x: 0, y: 0.7, z: PITCH.CONTACT_Z },
      { x: 0, y: 20.5, z: -29 },
    );
    expect(sim.clearedBoundaryOnFull).toBe(true);
    expect(sim.crossedBoundary).toBe(true);
    expect(sim.distanceMeters).toBeGreaterThan(PITCH.BOUNDARY_RADIUS);
  });
});

describe('Deterministic Shot Calculation Engine', () => {
  it('awards a massive SIX for a perfectly timed lofted power swing', () => {
    const spec = createDeliverySpec({ id: 'd-six', type: 'straight', difficulty: 'easy', rng: createRng(7) });
    const swing = baseSwing({ direction: 'up', elevationDeg: 38, intensity: 1.0, angleDeg: 0 });
    const outcome = calculateShotOutcome(spec, swing, spec.arrivalTimeSec);
    expect(outcome.contact).toBe(true);
    expect(outcome.timing).toBe('perfect');
    expect(outcome.isSix).toBe(true);
    expect(outcome.runs).toBe(6);
  });

  it('directs off-side cover drives to +X and leg-side pulls to -X', () => {
    const spec = createDeliverySpec({ id: 'd-dir', type: 'medium', rng: createRng(99) });
    const cover = calculateShotOutcome(spec, baseSwing({ direction: 'right', angleDeg: 28 }), spec.arrivalTimeSec);
    const pull = calculateShotOutcome(spec, baseSwing({ direction: 'pull', angleDeg: -36 }), spec.arrivalTimeSec);
    expect(cover.exitVelocity.x).toBeGreaterThan(0);
    expect(pull.exitVelocity.x).toBeLessThan(0);
  });

  it('returns 0 runs on a defensive block', () => {
    const spec = createDeliverySpec({ id: 'd-def', type: 'straight', rng: createRng(12) });
    const outcome = calculateShotOutcome(
      spec,
      baseSwing({ direction: 'down', elevationDeg: 6, intensity: 0.22 }),
      spec.arrivalTimeSec,
    );
    expect(outcome.shotType).toBe('defensive');
    expect(outcome.runs).toBe(0);
    expect(outcome.isWicket).toBe(false);
  });

  it('registers a swing & miss when swung far outside the timing window', () => {
    const spec = createDeliverySpec({ id: 'd-miss', type: 'fast', rng: createRng(3) });
    const outcome = calculateShotOutcome(spec, baseSwing(), spec.arrivalTimeSec - 0.38);
    expect(outcome.contact).toBe(false);
    expect(outcome.timing).toBe('miss');
  });

  it('awards bowled wicket when missing a ball hitting the stumps', () => {
    const spec = {
      ...createDeliverySpec({ id: 'd-bwl', type: 'straight', rng: createRng(1), allowExtras: false }),
      hitsStumps: true,
      isWide: false,
      isNoBall: false,
      isFreeHit: false,
    };
    const outcome = resolveMissOutcome(spec);
    expect(outcome.isWicket).toBe(true);
    expect(outcome.wicketType).toBe('bowled');
    expect(outcome.runs).toBe(0);
  });

  it('does NOT award wicket on wide ball or free hit', () => {
    const wide = {
      ...createDeliverySpec({ id: 'd-wd', type: 'off_side', rng: createRng(5), allowExtras: false }),
      isWide: true,
      hitsStumps: false,
    };
    const wdOutcome = resolveMissOutcome(wide);
    expect(wdOutcome.isWide).toBe(true);
    expect(wdOutcome.legalDelivery).toBe(false);
    expect(wdOutcome.runs).toBe(1);
    expect(wdOutcome.isWicket).toBe(false);

    const freeHit = {
      ...createDeliverySpec({ id: 'd-fh', type: 'straight', rng: createRng(5), allowExtras: false }),
      hitsStumps: true,
      isFreeHit: true,
      isWide: false,
    };
    expect(resolveMissOutcome(freeHit).isWicket).toBe(false);
  });

  it('supports late_cut shot classification and keeps non-stump misses safe', () => {
    const spec = createDeliverySpec({ id: 'd-lc', type: 'off_side', rng: createRng(2), allowExtras: false });
    const outcome = calculateShotOutcome(
      spec,
      baseSwing({ direction: 'late_cut', angleDeg: 45, elevationDeg: 14, intensity: 0.78 }),
      spec.arrivalTimeSec + 0.04,
    );
    expect(outcome.shotType).toBe('late_cut');
    expect(outcome.contact).toBe(true);
    expect(outcome.exitVelocity.x).toBeGreaterThan(0);

    const safeMiss = resolveMissOutcome({ ...spec, hitsStumps: false, isWide: false, isNoBall: false });
    expect(safeMiss.isWicket).toBe(false);
  });
});

describe('Cricket Scoring System', () => {
  it('tracks runs, wickets, overs, strike rate, run rate, and innings completion', () => {
    let score = createInitialScore(6, 2);
    const spec = createDeliverySpec({ id: 's1', type: 'straight', rng: createRng(7) });
    const six = calculateShotOutcome(
      spec,
      baseSwing({ direction: 'up', elevationDeg: 38, intensity: 1.0 }),
      spec.arrivalTimeSec,
    );
    score = applyOutcomeToScore(score, six);
    expect(score.runs).toBe(6);
    expect(score.sixes).toBe(1);
    expect(score.balls).toBe(1);
    expect(formatOvers(score.balls)).toBe('0.1');
    expect(calculateStrikeRate(score.runs, score.balls)).toBe(600);
    expect(calculateRunRate(score.runs, score.balls)).toBe(36);
    expect(isInningsOver(score)).toBe(false);

    for (let i = 0; i < 5; i++) {
      score = applyOutcomeToScore(
        score,
        resolveMissOutcome({ ...spec, hitsStumps: false, isWide: false, isNoBall: false }),
      );
    }
    expect(formatOvers(score.balls)).toBe('1.0');
    expect(isInningsOver(score)).toBe(true);
  });
});
