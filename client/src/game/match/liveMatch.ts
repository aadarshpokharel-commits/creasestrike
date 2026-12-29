import { FielderManager, type MatchBall, type SwingEvent } from '@creasestrike/shared';

/**
 * The ball being played, shared with everything that draws it. It lives outside React because it changes
 * hundreds of times a second. The simulation works in right-handed terms; `side` mirrors X for a left-hander.
 */
export const liveMatch = {
  ball: null as MatchBall | null,
  /** The fielding side. It lasts for the whole match, so everyone walks back rather than jumping. */
  field: new FielderManager(),
  /** Where a held ball sits, read from the hands of the model holding it. */
  carriedAt: null as { x: number; y: number; z: number } | null,
  /** The ball on screen, so whoever holds it can move it in the same frame as his hands. */
  ballObject: null as { position: { set(x: number, y: number, z: number): unknown } } | null,
  /** Played seconds since the phase began. */
  phaseTime: 0,
  side: 1 as 1 | -1,
  /** How far past the crease the bowler will land this ball, metres. */
  frontFoot: -0.15,
  /** World Z of the bowler's front heel at release, read from the model. */
  heelZ: null as number | null,
  /** The batter has turned round to see the broken stumps, so the bat in the foreground is out of view. */
  lookingBack: false,
  /** The batter is watching the umpire's signal, with the view drawn in on him. */
  watchingUmpire: false,
  /** The view has drawn in on the fielding, far too close for the bat to be in it. */
  drawnIn: false,
  /** The paired phone's bat: blade and face directions as the player sees them, and when they arrived. */
  phoneBat: null as { p: number[]; at: number } | null,
  /** Skips the wait before the next ball. */
  bowlNow: false,
};

/** Keys name a cricket shot; a phone or swipe gives a direction in space, which flips for a left-hander. */
export function toSimSwing(event: SwingEvent, side: 1 | -1): SwingEvent {
  if (side === 1 || event.source === 'keyboard' || event.source === 'mouse') return event;
  const angleDeg = -event.angleDeg;
  if (event.motion) {
    // The phone already named the shot for the player's own hand; only the directions are mirrored
    const m = event.motion;
    const direction = event.direction === 'left' ? 'right' : event.direction === 'right' ? 'left' : event.direction;
    return { ...event, angleDeg, direction, motion: { ...m, pathYawDeg: -m.pathYawDeg, faceOpenDeg: -m.faceOpenDeg } };
  }
  if (event.direction === 'down' || event.direction === 'up' || event.direction === 'straight') return { ...event, angleDeg };
  const direction = angleDeg <= -30 ? 'pull' : angleDeg < 0 ? 'left' : angleDeg >= 30 ? 'cut' : 'right';
  return { ...event, angleDeg, direction };
}

