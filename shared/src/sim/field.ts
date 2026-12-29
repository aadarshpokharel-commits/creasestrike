import { FIELDER_SPOTS, PITCH } from '../constants/game.js';
import type { Vec3 } from '../types/game.js';
import { FieldingZone, type GroundPoint } from './fieldingZone.js';
import type { HAND_CLIPS } from './fielderHands.js';

export type FielderRole = 'field' | 'keeper' | 'bowler';
/** What a fielder is doing now. */
export type FielderAction =
  | 'ready' | 'return' | 'run' | 'backup' | 'collect' | 'catch' | 'dive' | 'recover' | 'hold' | 'throw' | 'celebrate';
export type ActionClip = keyof typeof HAND_CLIPS;

export interface FielderProfile {
  /** Flat-out running speed, m/s, and how quickly it is reached, m/s². */
  speed: number;
  acceleration: number;
  /** Seconds before the feet move once the ball has been hit. */
  reaction: number;
  /** How far the hands can be moved from where the action puts them, metres. */
  reach: number;
  /** 0..1. Better hands judge the ball more exactly. */
  catching: number;
  /** 0..1 accuracy, and release speed in m/s. */
  throwing: number;
  throwSpeed: number;
}

/** A fielder's intention to meet the ball at one place and time. */
export interface Interception {
  fielder: number;
  kind: 'collect' | 'catch' | 'dive';
  /** Match time at which hands and ball should meet. */
  at: number;
  point: Vec3;
  ballSpeed: number;
  /** The ball has not bounced since it was hit. */
  airborne: boolean;
  /** Where the feet should be when it arrives, or where a dive starts from. */
  stand: GroundPoint;
  /** Heading to take the ball with, radians; 0 looks along +Z. */
  face: number;
  /** One or two clips blended by the height of the ball. */
  clips: { clip: ActionClip; weight: number }[];
  /** Fastest he can be going when he takes it, m/s. */
  endPace: number;
  /** Dive: direction, ground covered by contact and extra height, metres. */
  dive?: { x: number; z: number; distance: number; lift: number };
  /** 0 is comfortable, 1 is everything he has. */
  stretch: number;
  cost: number;
}

export interface FielderMove {
  clips: { clip: ActionClip; weight: number }[];
  /** Seconds into the clips, and playback rate. */
  time: number;
  rate: number;
  /** Direction and scale of the ground the clip covers. */
  dir: GroundPoint;
  distance: number;
  /** 0 starts from a standstill, 1 from a sprint. */
  running: number;
  lift: number;
  /** Where he believes the ball will be, his judgement error included. */
  aim: Vec3 | null;
  /** How far the hands have been moved from the clip to get there. */
  offset: Vec3;
  /** The ball has touched the hands, or has gone past them. */
  settled: boolean;
}

export interface Fielder {
  name: string;
  role: FielderRole;
  home: GroundPoint;
  zone: FieldingZone;
  profile: FielderProfile;
  x: number;
  z: number;
  vx: number;
  vz: number;
  /** Heading, radians; 0 looks along +Z. */
  facing: number;
  action: FielderAction;
  target: GroundPoint | null;
  /** Match time before which he cannot move. */
  readyAt: number;
  plan: Interception | null;
  move: FielderMove | null;
  /** Centre of each palm. */
  hands: { left: Vec3; right: Vec3 };
  /** Seconds spent in the current action. */
  since: number;
}

export const FIELDING = {
  /** Slowing down, m/s², and the pace at which a ball on the ground is taken. */
  BRAKE: 8.5, GATHER_PACE: 1.1,
  TURN: 9.5,
  /** Shortest wind-up, seconds: actions are hurried when the ball leaves no more time. */
  HURRY: 0.2,
  BREAK_STUMPS: 0.2,
  /** Fielders keep at least this far apart, metres. */
  SPACING: 1.7,
} as const;

export const KEEPER = FIELDER_SPOTS.length;
export const BOWLER = KEEPER + 1;

const RING: FielderProfile = { speed: 6.8, acceleration: 6.4, reaction: 0.32, reach: 0.3, catching: 0.84, throwing: 0.78, throwSpeed: 27 };
const DEEP: FielderProfile = { speed: 7.1, acceleration: 6.2, reaction: 0.4, reach: 0.3, catching: 0.88, throwing: 0.72, throwSpeed: 30 };

/** Coverage, and where a player differs from the rest. Change these to set a different field. */
export const FIELD_SETTINGS: Record<string, { radius: number } & Partial<FielderProfile>> = {
  'Point': { radius: 21, reaction: 0.28, catching: 0.92, throwing: 0.86 },
  'Cover': { radius: 20, reaction: 0.29, speed: 7.0, catching: 0.88, throwing: 0.84 },
  'Mid-off': { radius: 19 },
  'Mid-on': { radius: 19, catching: 0.8 },
  'Mid-wicket': { radius: 20, catching: 0.86 },
  'Square Leg': { radius: 24 },
  'Deep Mid-wicket': { radius: 36, throwing: 0.8 },
  'Long Off': { radius: 38, catching: 0.92 },
  'Third Man': { radius: 40, catching: 0.82 },
};
// The keeper and bowler still use their own figures, which do not dive, so they get a longer lunge instead.
const KEEPING: FielderProfile = { speed: 5.8, acceleration: 7, reaction: 0.14, reach: 0.65, catching: 0.95, throwing: 0.8, throwSpeed: 24 };
const FOLLOWING: FielderProfile = { speed: 5.6, acceleration: 6, reaction: 0.36, reach: 0.5, catching: 0.74, throwing: 0.75, throwSpeed: 25 };

/** Nine fielders, the keeper and the bowler: eleven players. */
export function createField(): Fielder[] {
  const make = (name: string, role: FielderRole, home: GroundPoint, radius: number, profile: FielderProfile): Fielder => ({
    name, role, home, zone: new FieldingZone(home, radius), profile,
    x: home.x, z: home.z, vx: 0, vz: 0, facing: Math.atan2(-home.x, PITCH.STRIKER_CREASE_Z - home.z),
    action: 'ready', target: null, readyAt: 0, plan: null, move: null,
    hands: { left: { x: home.x, y: 0.5, z: home.z }, right: { x: home.x, y: 0.5, z: home.z } }, since: 0,
  });
  return [
    ...FIELDER_SPOTS.map((f) => {
      const { radius, ...own } = FIELD_SETTINGS[f.name] ?? { radius: 20 };
      return make(f.name, 'field', { x: f.x, z: f.z }, radius, { ...(f.role === 'deep' ? DEEP : RING), ...own });
    }),
    make('Wicketkeeper', 'keeper', { x: 0.3, z: PITCH.STRIKER_STUMPS_Z + 3.2 }, 14, KEEPING),
    make('Bowler', 'bowler', { x: 0.2, z: -6.6 }, 8, FOLLOWING),
  ];
}
