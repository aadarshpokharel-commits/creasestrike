import { PHYSICS } from '../constants/game.js';
import type { BallOutcome, ScoreState, TimingRating } from '../types/game.js';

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

const newBatter = () => ({ runs: 0, balls: 0, out: false });

export function createInitialScore(
  maxBalls: number | null,
  maxWickets: number,
  targetRuns: number | null = null,
): ScoreState {
  return {
    batters: [newBatter(), newBatter()],
    striker: 0,
    nonStriker: 1,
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
  const balls = score.balls + (outcome.legalDelivery ? 1 : 0);
  const isBetterShot =
    outcome.contact &&
    (outcome.distanceMeters > score.bestShotDistance ||
      (outcome.batRuns > score.bestShotRuns && outcome.distanceMeters >= score.bestShotDistance - 5));
  const penalty = outcome.isWide || outcome.isNoBall ? 1 : 0;

  // Batters: a no-ball counts as a ball faced, a wide does not
  const batters = score.batters.map((b) => ({ ...b }));
  batters[score.striker].runs += outcome.batRuns;
  batters[score.striker].balls += outcome.isWide ? 0 : 1;
  let { striker, nonStriker } = score;
  const swap = () => ([striker, nonStriker] = [nonStriker, striker]);
  // on a boundary the batters go back to the ends they started from, however far they had run
  // (except on overthrows, where the runs they ran do count)
  if ((!outcome.isBoundary || outcome.isOverthrow) && outcome.runsCompleted % 2 === 1) swap();
  if (outcome.isWicket) {
    batters.push(newBatter());
    const next = batters.length - 1;
    if (outcome.wicketType === 'run_out') {
      // the batters had set off again, so each was heading for the other end
      swap();
      if (outcome.wicketEnd === 'bowler') {
        batters[nonStriker].out = true;
        nonStriker = next;
      } else {
        batters[striker].out = true;
        striker = next;
      }
    } else {
      batters[striker].out = true;
      striker = next;
    }
  }
  if (outcome.legalDelivery && balls % 6 === 0) swap();

  return {
    ...score,
    batters,
    striker,
    nonStriker,
    runs: score.runs + outcome.runs,
    wickets: score.wickets + (outcome.isWicket ? 1 : 0),
    balls,
    totalDeliveries: score.totalDeliveries + 1,
    fours: score.fours + (outcome.isBoundary && !outcome.isSix && outcome.batRuns > 0 ? 1 : 0),
    sixes: score.sixes + (outcome.isSix ? 1 : 0),
    dots: score.dots + (outcome.legalDelivery && outcome.runs === 0 ? 1 : 0),
    wides: score.wides + (outcome.isWide ? outcome.runs : 0),
    noBalls: score.noBalls + (outcome.isNoBall ? penalty : 0),
    byes: score.byes + (outcome.isBye ? outcome.runs - penalty : 0),
    legByes: score.legByes + (outcome.isLegBye ? outcome.runs - penalty : 0),
    // a free hit is carried over if it is bowled as a wide
    nextBallFreeHit: outcome.isNoBall || (score.nextBallFreeHit && outcome.isWide),
    bestShotRuns: isBetterShot ? outcome.batRuns : score.bestShotRuns,
    bestShotDistance: isBetterShot ? outcome.distanceMeters : score.bestShotDistance,
    bestShotType: isBetterShot ? outcome.shotType : score.bestShotType,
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
