import { FIELDER_SPOTS, PHYSICS, PITCH, SHOT_LABELS } from '../constants/game.js';
import type {
  BallOutcome,
  DeliverySpec,
  ScoreState,
  ShotType,
  SwingEvent,
  TimingRating,
  Vec3,
} from '../types/game.js';
import { sampleDeliveryPosition, simulateHitTrajectory } from './ballTrajectory.js';

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function classifyTiming(timingErrorMs: number): {
  rating: TimingRating;
  quality: number;
} {
  const absErr = Math.abs(timingErrorMs);
  if (absErr <= PHYSICS.PERFECT_WINDOW_MS) {
    return {
      rating: 'perfect',
      quality: 1 - (absErr / PHYSICS.PERFECT_WINDOW_MS) * 0.14,
    };
  }
  if (absErr <= PHYSICS.GOOD_WINDOW_MS) {
    const t = (absErr - PHYSICS.PERFECT_WINDOW_MS) / (PHYSICS.GOOD_WINDOW_MS - PHYSICS.PERFECT_WINDOW_MS);
    return {
      rating: 'good',
      quality: 0.85 - t * 0.25,
    };
  }
  if (absErr <= PHYSICS.CONTACT_WINDOW_MS) {
    const t = (absErr - PHYSICS.GOOD_WINDOW_MS) / (PHYSICS.CONTACT_WINDOW_MS - PHYSICS.GOOD_WINDOW_MS);
    return {
      rating: timingErrorMs < 0 ? 'early' : 'late',
      quality: 0.52 - t * 0.32,
    };
  }
  return { rating: 'miss', quality: 0 };
}

export function classifyShotType(
  swing: SwingEvent,
  ballHeightY: number,
  timing: TimingRating,
): ShotType {
  if (timing === 'miss') return 'miss';
  if (swing.direction === 'down' || swing.elevationDeg < -4 || swing.intensity < 0.28) {
    return 'defensive';
  }
  if (swing.direction === 'late_cut' || (swing.angleDeg >= 36 && timing === 'late')) {
    return 'late_cut';
  }
  const angle = swing.angleDeg;
  if (ballHeightY > 1.05 && angle < -8) {
    return swing.elevationDeg > 20 ? 'hook_shot' : 'pull_shot';
  }
  if (swing.elevationDeg > 32) {
    return 'lofted_shot';
  }
  if (angle <= -22) {
    return ballHeightY > 0.72 ? 'pull_shot' : 'on_drive';
  }
  if (angle < -7) {
    return 'on_drive';
  }
  if (angle >= 28) {
    return 'cut_shot';
  }
  if (angle >= 12) {
    return 'cover_drive';
  }
  if (angle >= 4) {
    return 'off_drive';
  }
  return 'straight_drive';
}

function findNearestFielder(pos: Vec3): { index: number; distance: number; name: string } {
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < FIELDER_SPOTS.length; i++) {
    const f = FIELDER_SPOTS[i];
    const d = Math.hypot(pos.x - f.x, pos.z - f.z);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return { index: bestIdx, distance: bestDist, name: FIELDER_SPOTS[bestIdx].name };
}

export function resolveMissOutcome(
  delivery: DeliverySpec,
  timingErrorMs = 999,
  inputSource: SwingEvent['source'] = 'keyboard',
): BallOutcome {
  // Authentic extras: wide ball not hit gives +1 wide extra & is NOT a wicket or legal delivery!
  if (delivery.isWide) {
    return {
      deliveryId: delivery.id,
      deliveryType: delivery.type,
      shotType: 'miss',
      timing: 'miss',
      timingErrorMs: Math.round(timingErrorMs),
      timingScore: 0,
      contact: false,
      runs: 1,
      extraRuns: 1,
      isWide: true,
      isNoBall: false,
      isBye: false,
      isLegBye: false,
      legalDelivery: false,
      isWicket: false,
      isBoundary: false,
      isSix: false,
      distanceMeters: 0,
      exitVelocity: { x: 0, y: 0, z: delivery.initialVel.z * 0.6 },
      landingPos: { x: delivery.creaseX, y: 0.05, z: PITCH.STRIKER_STUMPS_Z + 2 },
      feedback: 'WIDE BALL! +1',
      subtext: 'Extra run • Re-bowl required',
      shotPower: 0,
      shotAngleDeg: 0,
      launchElevationDeg: 0,
      inputSource,
      timestamp: Date.now(),
    };
  }

  // Free hit / no-ball cannot dismiss the batsman bowled or stumped!
  const canDismiss = !delivery.isFreeHit && !delivery.isNoBall;
  const isBowled = canDismiss && delivery.hitsStumps;
  // Wildly early charge outside off stump risks stumping
  const isStumped = canDismiss && !isBowled && timingErrorMs < -290 && Math.abs(delivery.creaseX) > 0.45 && delivery.type === 'slow';
  const isWicket = isBowled || isStumped;
  const extraRuns = delivery.isNoBall ? 1 : 0;

  return {
    deliveryId: delivery.id,
    deliveryType: delivery.type,
    shotType: 'miss',
    timing: 'miss',
    timingErrorMs: Math.round(timingErrorMs),
    timingScore: 0,
    contact: false,
    runs: extraRuns,
    extraRuns,
    isWide: false,
    isNoBall: delivery.isNoBall,
    isBye: false,
    isLegBye: false,
    legalDelivery: !delivery.isNoBall,
    isWicket,
    wicketType: isBowled ? 'bowled' : isStumped ? 'stumped' : undefined,
    isBoundary: false,
    isSix: false,
    distanceMeters: 0,
    exitVelocity: { x: 0, y: 0, z: delivery.initialVel.z * 0.6 },
    landingPos: { x: delivery.creaseX, y: 0.05, z: PITCH.STRIKER_STUMPS_Z + 2.2 },
    feedback: isBowled
      ? 'BOWLED!'
      : isStumped
        ? 'STUMPED!'
        : delivery.isNoBall
          ? 'NO BALL! +1'
          : timingErrorMs < 0
            ? 'TOO EARLY!'
            : timingErrorMs > 500
              ? 'DOT BALL'
              : 'BEATEN!',
    subtext: isBowled
      ? `Timber! ${delivery.label} crashes into the stumps.`
      : isStumped
        ? 'Down the track and beaten — bails whipped off!'
        : delivery.isNoBall
          ? 'Overstep! +1 extra and FREE HIT next ball.'
          : `${delivery.speedKmh} km/h ${delivery.label}`,
    shotPower: 0,
    shotAngleDeg: 0,
    launchElevationDeg: 0,
    inputSource,
    timestamp: Date.now(),
  };
}

export function calculateShotOutcome(
  delivery: DeliverySpec,
  swing: SwingEvent,
  ballElapsedSec: number,
): BallOutcome {
  const timingErrorMs = (ballElapsedSec - delivery.arrivalTimeSec) * 1000;
  const { rating: timing, quality: timingQuality } = classifyTiming(timingErrorMs);

  const ballSample = sampleDeliveryPosition(delivery, ballElapsedSec);
  const ballHeightY = ballSample.pos.y;

  const idealHeight = swing.direction === 'up' ? 0.56 : swing.direction === 'pull' ? 0.98 : 0.62;
  const heightDiff = Math.abs(ballHeightY - idealHeight);
  const heightFactor = clamp(1 - Math.max(0, heightDiff - 0.35) * 0.52, 0.6, 1.0);

  if (timing === 'miss') {
    return resolveMissOutcome(delivery, timingErrorMs, swing.source);
  }

  const shotType = classifyShotType(swing, ballHeightY, timing);
  const normalizedPower = clamp(swing.intensity, 0.15, 1);

  const timingAngleShift = clamp(timingErrorMs * 0.12, -16, 16);
  const shotAngleDeg =
    shotType === 'late_cut'
      ? clamp(swing.angleDeg + 18, 42, 74)
      : clamp(swing.angleDeg + timingAngleShift, -68, 68);
  const azimuthRad = (shotAngleDeg * Math.PI) / 180;

  let exitSpeed = 0;
  let launchElevationDeg = 0;

  if (shotType === 'defensive') {
    exitSpeed = 4.2 + normalizedPower * 7.2 * timingQuality;
    launchElevationDeg = 7 + timingQuality * 5;
  } else {
    const ballPaceBonus = clamp((delivery.speedKmh - 90) / 120, 0, 0.25);
    const baseSpeed = 14.5 + normalizedPower * 21.5;
    const timingMultiplier =
      timing === 'perfect' ? 1.07 + ballPaceBonus * 0.34 : timing === 'good' ? 0.89 : 0.55;
    exitSpeed = baseSpeed * timingMultiplier * heightFactor;

    const baseElevation =
      shotType === 'lofted_shot'
        ? 30 + normalizedPower * 12
        : shotType === 'hook_shot'
          ? 24 + normalizedPower * 14
          : shotType === 'pull_shot'
            ? 14 + normalizedPower * 14
            : shotType === 'cut_shot' || shotType === 'late_cut'
              ? 10 + normalizedPower * 12
              : clamp(swing.elevationDeg, 6, 36);

    const earlyPop = timing === 'early' && timingErrorMs < -130 ? 22 : 0;
    launchElevationDeg = clamp(baseElevation + earlyPop, 4, 58);
  }

  const elevRad = (launchElevationDeg * Math.PI) / 180;
  const horizSpeed = exitSpeed * Math.cos(elevRad);
  const exitVelocity: Vec3 = {
    x: Math.sin(azimuthRad) * horizSpeed,
    y: Math.sin(elevRad) * exitSpeed,
    z: -Math.cos(azimuthRad) * horizSpeed,
  };

  const contactPos: Vec3 = {
    x: clamp(ballSample.pos.x, -0.55, 0.65),
    y: Math.max(0.28, ballHeightY),
    z: PITCH.CONTACT_Z,
  };

  const sim = simulateHitTrajectory(contactPos, exitVelocity);
  const nearestFielder = sim.firstBouncePos ? findNearestFielder(sim.firstBouncePos) : null;
  const canDismiss = !delivery.isFreeHit && !delivery.isNoBall;

  let batRuns = 0;
  let isBoundary = false;
  let isSix = false;
  let isWicket = false;
  let wicketType: BallOutcome['wicketType'];
  let caughtByFielderIndex: number | undefined;

  if (sim.clearedBoundaryOnFull && sim.firstBounceDistance >= PITCH.BOUNDARY_RADIUS - 3) {
    batRuns = 6;
    isSix = true;
    isBoundary = true;
  } else if (sim.crossedBoundary) {
    batRuns = 4;
    isBoundary = true;
  } else if (
    // Caught only when a mishit aerial ball actually lands near a real fielder!
    canDismiss &&
    (timing === 'early' || timing === 'late') &&
    timingQuality < 0.44 &&
    launchElevationDeg > 24 &&
    sim.firstBouncePos &&
    nearestFielder &&
    nearestFielder.distance <= 11.5
  ) {
    isWicket = true;
    wicketType = 'caught';
    caughtByFielderIndex = nearestFielder.index;
    batRuns = 0;
  } else if (shotType === 'defensive' || sim.distanceMeters < 14) {
    batRuns = 0;
  } else if (sim.distanceMeters < 32) {
    batRuns = 1;
  } else if (sim.distanceMeters < 52) {
    batRuns = 2;
  } else {
    batRuns = 3;
  }

  const extraRuns = delivery.isNoBall ? 1 : 0;
  const totalRuns = batRuns + extraRuns;
  const legalDelivery = !delivery.isNoBall;

  let feedback = 'GOOD SHOT!';
  if (isWicket && wicketType === 'caught') {
    feedback = 'CAUGHT OUT!';
  } else if (isSix) {
    feedback = sim.distanceMeters >= 92 ? 'MONSTER SIX!' : 'MASSIVE SIX!';
  } else if (isBoundary) {
    feedback = timing === 'perfect' ? 'CRACKING FOUR!' : 'BOUNDARY! 4';
  } else if (shotType === 'defensive') {
    feedback = timing === 'perfect' ? 'SOLID DEFENSE' : 'DEFENDED';
  } else if (timing === 'perfect') {
    feedback = batRuns >= 2 ? 'PERFECT!' : 'SWEET TIMING!';
  } else if (timing === 'early') {
    feedback = 'TOO EARLY!';
  } else if (timing === 'late') {
    feedback = 'TOO LATE!';
  } else if (batRuns >= 2) {
    feedback = 'GREAT SHOT!';
  }

  if (delivery.isNoBall && !isWicket) {
    feedback = `NO BALL! ${feedback}`;
  }

  const subtext = isSix
    ? `${SHOT_LABELS[shotType]} • ${Math.round(sim.distanceMeters)}m`
    : isBoundary
      ? `${SHOT_LABELS[shotType]} • Raced past the rope`
      : isWicket
        ? `Caught at ${nearestFielder?.name ?? 'mid-off'} • ${SHOT_LABELS[shotType]}`
        : delivery.isNoBall
          ? `${SHOT_LABELS[shotType]} • ${batRuns} + 1 nb (FREE HIT next!)`
          : `${SHOT_LABELS[shotType]} • ${batRuns} run${batRuns === 1 ? '' : 's'}`;

  return {
    deliveryId: delivery.id,
    deliveryType: delivery.type,
    shotType,
    timing,
    timingErrorMs: Math.round(timingErrorMs),
    timingScore: Math.round(timingQuality * 100) / 100,
    contact: true,
    runs: totalRuns,
    extraRuns,
    isWide: false,
    isNoBall: delivery.isNoBall,
    isBye: false,
    isLegBye: false,
    legalDelivery,
    isWicket,
    wicketType,
    caughtByFielderIndex,
    isBoundary,
    isSix,
    distanceMeters: sim.distanceMeters,
    exitVelocity,
    landingPos: sim.firstBouncePos ?? sim.landingPos,
    feedback,
    subtext,
    shotPower: Math.round(normalizedPower * 100) / 100,
    shotAngleDeg: Math.round(shotAngleDeg),
    launchElevationDeg: Math.round(launchElevationDeg),
    inputSource: swing.source,
    timestamp: Date.now(),
  };
}

export function createInitialScore(
  maxBalls: number | null,
  maxWickets: number,
  targetRuns: number | null = null,
): ScoreState {
  return {
    runs: 0,
    wickets: 0,
    balls: 0,
    totalDeliveries: 0,
    maxBalls,
    maxWickets,
    targetRuns,
    fours: 0,
    sixes: 0,
    dots: 0,
    wides: 0,
    noBalls: 0,
    byes: 0,
    legByes: 0,
    nextBallFreeHit: false,
    bestShotRuns: 0,
    bestShotDistance: 0,
    bestShotType: null,
    history: [],
  };
}

export function applyOutcomeToScore(score: ScoreState, outcome: BallOutcome): ScoreState {
  const nextRuns = score.runs + outcome.runs;
  const nextWickets = score.wickets + (outcome.isWicket ? 1 : 0);
  const nextBalls = score.balls + (outcome.legalDelivery ? 1 : 0);
  const isBetterShot =
    outcome.distanceMeters > score.bestShotDistance ||
    (outcome.runs > score.bestShotRuns && outcome.distanceMeters >= score.bestShotDistance - 5);

  return {
    ...score,
    runs: nextRuns,
    wickets: nextWickets,
    balls: nextBalls,
    totalDeliveries: score.totalDeliveries + 1,
    fours: score.fours + (outcome.isBoundary && !outcome.isSix ? 1 : 0),
    sixes: score.sixes + (outcome.isSix ? 1 : 0),
    dots: score.dots + (outcome.legalDelivery && outcome.runs === 0 && !outcome.isWicket ? 1 : 0),
    wides: score.wides + (outcome.isWide ? 1 : 0),
    noBalls: score.noBalls + (outcome.isNoBall ? 1 : 0),
    byes: score.byes + (outcome.isBye ? 1 : 0),
    legByes: score.legByes + (outcome.isLegBye ? 1 : 0),
    nextBallFreeHit: outcome.isNoBall,
    bestShotRuns: isBetterShot ? outcome.runs : score.bestShotRuns,
    bestShotDistance: isBetterShot ? outcome.distanceMeters : score.bestShotDistance,
    bestShotType: isBetterShot && outcome.contact ? outcome.shotType : score.bestShotType,
    history: [...score.history, outcome],
  };
}

export function formatOvers(balls: number): string {
  const completedOvers = Math.floor(balls / 6);
  const rem = balls % 6;
  return `${completedOvers}.${rem}`;
}

export function calculateStrikeRate(runs: number, balls: number): number {
  if (balls <= 0) return 0;
  return Math.round((runs / balls) * 1000) / 10;
}

export function calculateRunRate(runs: number, balls: number): number {
  if (balls <= 0) return 0;
  return Math.round((runs / (balls / 6)) * 100) / 100;
}

export function isInningsOver(score: ScoreState): boolean {
  if (score.targetRuns !== null && score.runs >= score.targetRuns) return true;
  if (score.wickets >= score.maxWickets) return true;
  if (score.maxBalls !== null && score.balls >= score.maxBalls) return true;
  return false;
}
