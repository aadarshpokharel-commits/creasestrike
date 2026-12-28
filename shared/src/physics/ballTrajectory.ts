import { DELIVERY_PRESETS, PHYSICS, PITCH } from '../constants/game.js';
import type { DeliverySpec, DeliveryType, Vec3 } from '../types/game.js';

export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lerp(min: number, max: number, t: number): number {
  return min + (max - min) * t;
}

export function pickDeliveryType(
  difficulty: 'easy' | 'medium' | 'hard',
  rng: () => number = Math.random,
): DeliveryType {
  const allowed: DeliveryType[] =
    difficulty === 'easy'
      ? ['straight', 'good_length', 'full_length', 'slow', 'off_side']
      : difficulty === 'medium'
        ? ['straight', 'good_length', 'full_length', 'medium', 'fast', 'slow', 'bouncer', 'off_side', 'leg_side', 'outswinger']
        : ['fast', 'medium', 'good_length', 'full_length', 'bouncer', 'yorker', 'off_side', 'leg_side', 'outswinger', 'inswinger', 'slow'];

  const total = allowed.reduce((sum, type) => sum + DELIVERY_PRESETS[type].weight, 0);
  let roll = rng() * total;
  for (const type of allowed) {
    roll -= DELIVERY_PRESETS[type].weight;
    if (roll <= 0) return type;
  }
  return allowed[0];
}

export function createDeliverySpec(options: {
  id: string;
  type?: DeliveryType;
  difficulty?: 'easy' | 'medium' | 'hard';
  overrideSpeedKmh?: number;
  rng?: () => number;
  releasedAt?: number;
  isFreeHit?: boolean;
  allowExtras?: boolean;
  /** Where the ball really left the bowler's hand. Defaults to a nominal over-the-wicket release. */
  releasePos?: Vec3;
}): DeliverySpec {
  const rng = options.rng ?? Math.random;
  const difficulty = options.difficulty ?? 'medium';
  const type = options.type ?? pickDeliveryType(difficulty, rng);
  const preset = DELIVERY_PRESETS[type];

  const allowExtras = options.allowExtras ?? true;
  const extraRoll = allowExtras ? rng() : 0.99;
  const isWide = extraRoll < (difficulty === 'easy' ? 0.04 : 0.03);
  const isNoBall = !isWide && extraRoll < (difficulty === 'easy' ? 0.07 : 0.06);

  const diffSpeedBonus = difficulty === 'easy' ? -7 : difficulty === 'hard' ? 6 : 0;
  const speedKmh = Math.max(
    74,
    options.overrideSpeedKmh ?? lerp(preset.speedRangeKmh[0], preset.speedRangeKmh[1], rng()) + diffSpeedBonus,
  );

  // Arcade-calibrated speed scaling so 20.12m pitch feels responsive & readable
  const speedMs = (speedKmh / 3.6) * 0.66;

  // Bowler releases over the wicket (slightly closer to camera if no-ball overstep)
  const nominalRelease: Vec3 = {
    x: 0.34 + lerp(-0.04, 0.04, rng()),
    y: 2.08 + lerp(-0.06, 0.08, rng()),
    z: PITCH.BOWLER_CREASE_Z + (isNoBall ? 0.55 : -0.15),
  };

  const releasePos: Vec3 = options.releasePos ? { ...options.releasePos } : nominalRelease;

  const bounceZ = lerp(preset.bounceZRange[0], preset.bounceZRange[1], rng());
  const wideOffset = isWide ? (rng() > 0.5 ? 1.04 : -1.04) : 0;
  const bounceX = isWide
    ? wideOffset
    : lerp(preset.bounceXRange[0], preset.bounceXRange[1], rng());
  const swingAccelX = isWide ? 0 : lerp(preset.swingAccelRange[0], preset.swingAccelRange[1], rng());
  const seamDeviationX = isWide ? 0 : lerp(preset.seamDevRange[0], preset.seamDevRange[1], rng());

  const dzToBounce = Math.max(2.0, bounceZ - releasePos.z);
  const vz = speedMs;
  const tBounce = dzToBounce / vz;

  const g = PHYSICS.GRAVITY;
  const vy = (PITCH.BALL_RADIUS - releasePos.y + 0.5 * g * tBounce * tBounce) / tBounce;
  const vx = (bounceX - releasePos.x - 0.5 * swingAccelX * tBounce * tBounce) / tBounce;

  const preBounceVy = vy - g * tBounce;
  const postBounceVy = Math.abs(preBounceVy) * preset.restitution;
  const remainingZ = PITCH.CONTACT_Z - bounceZ;
  const tAfterBounce = Math.max(0.02, remainingZ / (vz * 0.94));
  const arrivalTimeSec = tBounce + tAfterBounce;

  const creaseHeightY = Math.max(
    PITCH.BALL_RADIUS,
    PITCH.BALL_RADIUS + postBounceVy * tAfterBounce - 0.5 * g * tAfterBounce * tAfterBounce,
  );
  const creaseX = bounceX + (vx + swingAccelX * tBounce + seamDeviationX) * tAfterBounce;

  // Authentic physical stump hit check at stumps plane (+10.06)
  const hitsStumps =
    !isWide &&
    Math.abs(creaseX) <= PITCH.STUMP_SPREAD * 0.62 &&
    creaseHeightY >= PITCH.BALL_RADIUS &&
    creaseHeightY <= PITCH.STUMP_HEIGHT * 1.02;

  return {
    id: options.id,
    type,
    label: isNoBall ? `NO BALL • ${preset.label}` : isWide ? `WIDE` : preset.label,
    speedKmh: Math.round(speedKmh),
    releasePos,
    initialVel: { x: vx, y: vy, z: vz },
    swingAccelX,
    bounceZ,
    bounceX,
    restitution: preset.restitution,
    seamDeviationX,
    arrivalTimeSec,
    creaseX,
    creaseHeightY,
    hitsStumps,
    isWide,
    isNoBall,
    isFreeHit: Boolean(options.isFreeHit),
    releasedAt: options.releasedAt ?? Date.now(),
  };
}

export interface DeliverySample {
  pos: Vec3;
  vel: Vec3;
  hasBounced: boolean;
  bounceJustOccurred: boolean;
  timeSinceBounce: number;
}

export function sampleDeliveryPosition(spec: DeliverySpec, t: number): DeliverySample {
  const g = PHYSICS.GRAVITY;
  const dzToBounce = Math.max(2.0, spec.bounceZ - spec.releasePos.z);
  const tBounce = dzToBounce / spec.initialVel.z;

  if (t <= tBounce) {
    const dt = Math.max(0, t);
    const x = spec.releasePos.x + spec.initialVel.x * dt + 0.5 * spec.swingAccelX * dt * dt;
    const y = Math.max(PITCH.BALL_RADIUS, spec.releasePos.y + spec.initialVel.y * dt - 0.5 * g * dt * dt);
    const z = spec.releasePos.z + spec.initialVel.z * dt;
    return {
      pos: { x, y, z },
      vel: {
        x: spec.initialVel.x + spec.swingAccelX * dt,
        y: spec.initialVel.y - g * dt,
        z: spec.initialVel.z,
      },
      hasBounced: false,
      bounceJustOccurred: false,
      timeSinceBounce: 0,
    };
  }

  const dt2 = t - tBounce;
  const postVz = spec.initialVel.z * 0.94;
  const preBounceVy = spec.initialVel.y - g * tBounce;
  const postVy = Math.abs(preBounceVy) * spec.restitution;
  const postVx = spec.initialVel.x + spec.swingAccelX * tBounce + spec.seamDeviationX;

  const x = spec.bounceX + postVx * dt2;
  let y = PITCH.BALL_RADIUS + postVy * dt2 - 0.5 * g * dt2 * dt2;
  let vy = postVy - g * dt2;
  if (y < PITCH.BALL_RADIUS) {
    y = PITCH.BALL_RADIUS;
    vy = Math.abs(vy) * 0.35;
  }
  const z = spec.bounceZ + postVz * dt2;

  return {
    pos: { x, y, z },
    vel: { x: postVx, y: vy, z: postVz },
    hasBounced: true,
    bounceJustOccurred: dt2 < 0.04,
    timeSinceBounce: dt2,
  };
}

export interface HitTrajectoryResult {
  points: Vec3[];
  distanceMeters: number;
  firstBounceDistance: number;
  firstBouncePos: Vec3 | null;
  landingPos: Vec3;
  maxHeight: number;
  totalFlightTime: number;
  clearedBoundaryOnFull: boolean;
  crossedBoundary: boolean;
}

export function simulateHitTrajectory(
  startPos: Vec3,
  initialVel: Vec3,
  maxSimSeconds = 6.5,
): HitTrajectoryResult {
  const dt = PHYSICS.FIXED_DT;
  const g = PHYSICS.GRAVITY;
  const points: Vec3[] = [{ ...startPos }];

  let x = startPos.x;
  let y = Math.max(PITCH.BALL_RADIUS, startPos.y);
  let z = startPos.z;
  let vx = initialVel.x;
  let vy = initialVel.y;
  let vz = initialVel.z;

  let maxHeight = y;
  let firstBouncePos: Vec3 | null = null;
  let firstBounceDistance = 0;
  let clearedBoundaryOnFull = false;
  let crossedBoundary = false;
  let totalTime = 0;
  let bounceCount = 0;
  let sampleAccum = 0;

  while (totalTime < maxSimSeconds) {
    totalTime += dt;
    sampleAccum += dt;

    if (y > PITCH.BALL_RADIUS + 0.005 || vy > 0) {
      const speed = Math.hypot(vx, vy, vz);
      const dragFactor = PHYSICS.AIR_DRAG * speed;
      vx -= vx * dragFactor * dt;
      vy -= (g + vy * dragFactor) * dt;
      vz -= vz * dragFactor * dt;
    } else {
      const hSpeed = Math.hypot(vx, vz);
      if (hSpeed > 0.05) {
        const drop = Math.min(hSpeed, PHYSICS.OUTFIELD_FRICTION * dt);
        const scale = (hSpeed - drop) / hSpeed;
        vx *= scale;
        vz *= scale;
      } else {
        vx = 0;
        vz = 0;
      }
      vy = 0;
    }

    x += vx * dt;
    y += vy * dt;
    z += vz * dt;

    if (y > maxHeight) maxHeight = y;

    if (y <= PITCH.BALL_RADIUS) {
      y = PITCH.BALL_RADIUS;
      if (vy < -0.75) {
        if (!firstBouncePos) {
          firstBouncePos = { x, y, z };
          firstBounceDistance = Math.hypot(x - startPos.x, z - startPos.z);
        }
        bounceCount++;
        vy = -vy * (bounceCount === 1 ? PHYSICS.OUTFIELD_RESTITUTION : 0.34);
        vx *= 0.86;
        vz *= 0.86;
      } else {
        if (!firstBouncePos && Math.hypot(x - startPos.x, z - startPos.z) > 1.2) {
          firstBouncePos = { x, y, z };
          firstBounceDistance = Math.hypot(x - startPos.x, z - startPos.z);
        }
        vy = 0;
      }
    }

    const r = Math.hypot(x, z);
    if (!crossedBoundary && r >= PITCH.BOUNDARY_RADIUS) {
      crossedBoundary = true;
      if (bounceCount === 0 && y > PITCH.BALL_RADIUS + 0.1) {
        clearedBoundaryOnFull = true;
      }
    }

    if (sampleAccum >= 1 / 60) {
      sampleAccum = 0;
      points.push({ x, y, z });
    }

    if (crossedBoundary && r >= PITCH.BOUNDARY_RADIUS + 18) break;
    if (y <= PITCH.BALL_RADIUS + 0.01 && Math.hypot(vx, vz) < 0.25 && totalTime > 0.6) break;
  }

  const finalDistance = Math.hypot(x - startPos.x, z - startPos.z);
  const landingPos = { x, y: PITCH.BALL_RADIUS, z };
  if (!firstBouncePos) {
    firstBounceDistance = finalDistance;
  }

  return {
    points,
    distanceMeters: Math.round(finalDistance * 10) / 10,
    firstBounceDistance: Math.round(firstBounceDistance * 10) / 10,
    firstBouncePos,
    landingPos,
    maxHeight: Math.round(maxHeight * 10) / 10,
    totalFlightTime: totalTime,
    clearedBoundaryOnFull,
    crossedBoundary,
  };
}
