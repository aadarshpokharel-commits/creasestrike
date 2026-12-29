import { MatchBall, type SwingEvent } from '@creasestrike/shared';

/**
 * The ball being played, shared with everything that draws it. It lives outside React because it changes
 * hundreds of times a second. The simulation works in right-handed terms; `side` mirrors X for a left-hander.
 */
export const liveMatch = {
  ball: null as MatchBall | null,
  side: 1 as 1 | -1,
  /** How far past the crease the bowler will land this ball, metres. */
  frontFoot: -0.15,
  /** World Z of the bowler's front heel at release, read from the model. */
  heelZ: null as number | null,
  /** The batter has turned round to see the broken stumps, so the bat in the foreground is out of view. */
  lookingBack: false,
  /** The batter is watching the umpire's signal, with the view drawn in on him. */
  watchingUmpire: false,
  /** Skips the wait before the next ball. */
  bowlNow: false,
};

/** Keys name a cricket shot; a phone or swipe gives a direction in space, which flips for a left-hander. */
export function toSimSwing(event: SwingEvent, side: 1 | -1): SwingEvent {
  if (side === 1 || event.source === 'keyboard' || event.source === 'mouse') return event;
  const angleDeg = -event.angleDeg;
  if (event.direction === 'down' || event.direction === 'up' || event.direction === 'straight') return { ...event, angleDeg };
  const direction = angleDeg <= -30 ? 'pull' : angleDeg < 0 ? 'left' : angleDeg >= 30 ? 'cut' : 'right';
  return { ...event, angleDeg, direction };
}

