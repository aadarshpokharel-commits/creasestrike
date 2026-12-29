import { MatchBall, createDeliverySpec, createRng, drawFrontFoot, timeAtZ, type DeliveryType, type MatchEvent, type SwingEvent } from '../index.js';

export const SWINGS = {
  straight: { direction: 'straight', angleDeg: 0, elevationDeg: 18, intensity: 0.88, swingSpeed: 28 },
  loft: { direction: 'up', angleDeg: 0, elevationDeg: 38, intensity: 0.96, swingSpeed: 32 },
  on: { direction: 'left', angleDeg: -26, elevationDeg: 16, intensity: 0.86, swingSpeed: 27 },
  cover: { direction: 'right', angleDeg: 24, elevationDeg: 14, intensity: 0.86, swingSpeed: 27 },
  pull: { direction: 'pull', angleDeg: -42, elevationDeg: 28, intensity: 0.94, swingSpeed: 30 },
  cut: { direction: 'cut', angleDeg: 40, elevationDeg: 16, intensity: 0.85, swingSpeed: 26 },
  late_cut: { direction: 'late_cut', angleDeg: 52, elevationDeg: 12, intensity: 0.78, swingSpeed: 23 },
  block: { direction: 'down', angleDeg: 0, elevationDeg: 6, intensity: 0.24, swingSpeed: 10 },
} as const;
export type SwingName = keyof typeof SWINGS;

export const swing = (name: SwingName): SwingEvent => ({ sessionId: 'T', durationMs: 210, timestamp: 0, source: 'keyboard', ...SWINGS[name] });

export interface PlayOptions {
  seed: number;
  shot?: SwingName;
  /** Input error against ideal timing, ms. */
  errorMs?: number;
  type?: DeliveryType;
  difficulty?: 'easy' | 'medium' | 'hard';
  extras?: boolean;
  freeHit?: boolean;
  noBall?: boolean;
  frame?: number;
  tweak?: (spec: ReturnType<typeof createDeliverySpec>) => void;
}

const CONTACT_Z: Record<SwingName, number> = { straight: 8.3, loft: 8.3, on: 8.3, cover: 8.3, pull: 8.35, cut: 8.7, late_cut: 8.8, block: 8.5 };

/** Bowls and plays one ball without a screen. */
export function playBall(o: PlayOptions) {
  const rng = createRng(o.seed);
  const difficulty = o.difficulty ?? 'medium';
  const spec = createDeliverySpec({
    id: `b${o.seed}`, type: o.type, difficulty, rng, allowExtras: o.extras ?? false, isFreeHit: o.freeHit,
    overstep: o.noBall ? 0.1 : o.extras ? drawFrontFoot(difficulty, rng) : -0.1, releasedAt: 0,
  });
  o.tweak?.(spec);
  const ball = new MatchBall(spec, { seed: o.seed * 7 + 1, now: () => o.seed });
  const events: MatchEvent[] = [];
  const pressAt = o.shot ? timeAtZ(spec, CONTACT_Z[o.shot]) - 0.12 + (o.errorMs ?? 0) / 1000 : Infinity;
  const frame = o.frame ?? 1 / 60;
  let clock = 0;
  for (let i = 0; !ball.dead && i < 40 / frame; i++) {
    const end = clock + frame;
    if (clock < pressAt && end >= pressAt) {
      events.push(...ball.advance(pressAt - clock));
      ball.play(swing(o.shot!));
      clock = pressAt;
    }
    events.push(...ball.advance(end - clock));
    clock = end;
  }
  return { spec, ball, events, outcome: ball.outcome! };
}
