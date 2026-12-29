import { MOTION_PRESETS } from '../motion/motion.js';
import type { DeliveryType, GameMode, ShotType, TournamentFixture } from '../types/game.js';

export const PITCH = {
  LENGTH: 20.12,
  STRIKER_STUMPS_Z: 10.06,
  BOWLER_STUMPS_Z: -10.06,
  STRIKER_CREASE_Z: 8.84,
  BOWLER_CREASE_Z: -8.84,
  CONTACT_Z: 8.62,
  WIDTH: 3.05,
  STUMP_SPREAD: 0.27,
  STUMP_HEIGHT: 0.78,
  STUMP_RADIUS: 0.023,
  BALL_RADIUS: 0.052,
  BOUNDARY_RADIUS: 68,
  INNER_CIRCLE_RADIUS: 27.4,
  WIDE_LINE_X: 0.92,
} as const;

export const PHYSICS = {
  GRAVITY: 9.81,
  AIR_DRAG: 0.0042,
  FIXED_DT: 1 / 120,
  OUTFIELD_RESTITUTION: 0.42,
  OUTFIELD_FRICTION: 3.2,
  PERFECT_WINDOW_MS: 62,
  GOOD_WINDOW_MS: 135,
  CONTACT_WINDOW_MS: 225,
  RUNUP_DURATION_MS: 1650,
} as const;

/** Nine fielders; with the bowler and keeper that makes eleven. Used by the simulation and the 3D scene. */
export const FIELDER_SPOTS: ReadonlyArray<{ name: string; x: number; z: number; role: 'ring' | 'deep' }> = [
  { name: 'Point', x: 27, z: 8, role: 'ring' },
  { name: 'Cover', x: 25, z: -10, role: 'ring' },
  { name: 'Mid-off', x: 13, z: -26, role: 'ring' },
  { name: 'Mid-on', x: -12, z: -27, role: 'ring' },
  { name: 'Mid-wicket', x: -23, z: -15, role: 'ring' },
  { name: 'Square Leg', x: -33, z: 16, role: 'ring' },
  { name: 'Deep Mid-wicket', x: -54, z: -25, role: 'deep' },
  { name: 'Long Off', x: 23, z: -55, role: 'deep' },
  { name: 'Third Man', x: 32, z: 46, role: 'deep' },
];

export interface ModeConfig {
  id: GameMode;
  label: string;
  tagline: string;
  maxBalls: number | null;
  maxWickets: number;
  allowSpeedControl: boolean;
  defaultDifficulty: 'easy' | 'medium' | 'hard';
}

export const GAME_MODES: Record<GameMode, ModeConfig> = {
  quick: {
    id: 'quick',
    label: 'Quick Play',
    tagline: 'One thrilling 6-ball over against mixed pace.',
    maxBalls: 6,
    maxWickets: 3,
    allowSpeedControl: false,
    defaultDifficulty: 'easy',
  },
  practice: {
    id: 'practice',
    label: 'Practice Nets',
    tagline: 'Unlimited balls. Select speed, length, and master timing.',
    maxBalls: null,
    maxWickets: 99,
    allowSpeedControl: true,
    defaultDifficulty: 'easy',
  },
  six_ball: {
    id: 'six_ball',
    label: 'Six Ball Challenge',
    tagline: '6 legal deliveries. 1 wicket. Chase your personal best.',
    maxBalls: 6,
    maxWickets: 1,
    allowSpeedControl: false,
    defaultDifficulty: 'medium',
  },
  tournament: {
    id: 'tournament',
    label: 'Tournament',
    tagline: '3-stage knockout chase to lift the CreaseStrike Cup.',
    maxBalls: 12,
    maxWickets: 3,
    allowSpeedControl: false,
    defaultDifficulty: 'medium',
  },
};

export const TOURNAMENT_FIXTURES: TournamentFixture[] = [
  { id: 'qf-1', round: 'Quarter-Final', opponent: 'Harbour Strikers', targetRuns: 12, overs: 2, difficulty: 'easy', status: 'available' },
  { id: 'sf-1', round: 'Semi-Final', opponent: 'Metro Thunder', targetRuns: 18, overs: 2, difficulty: 'medium', status: 'locked' },
  { id: 'f-1', round: 'Grand Final', opponent: 'Crown Royals', targetRuns: 24, overs: 2, difficulty: 'hard', status: 'locked' },
];

export interface DeliveryPreset {
  type: DeliveryType;
  label: string;
  speedRangeKmh: [number, number];
  bounceZRange: [number, number];
  bounceXRange: [number, number];
  swingAccelRange: [number, number];
  seamDevRange: [number, number];
  restitution: number;
  weight: number;
}

export const DELIVERY_PRESETS: Record<DeliveryType, DeliveryPreset> = {
  straight: {
    type: 'straight',
    label: 'Straight',
    speedRangeKmh: [98, 114],
    bounceZRange: [2.4, 4.4],
    bounceXRange: [-0.08, 0.08],
    swingAccelRange: [-0.12, 0.12],
    seamDevRange: [-0.08, 0.08],
    restitution: 0.62,
    weight: 2.0,
  },
  good_length: {
    type: 'good_length',
    label: 'Good Length',
    speedRangeKmh: [112, 128],
    bounceZRange: [2.1, 3.7],
    bounceXRange: [-0.12, 0.18],
    swingAccelRange: [-0.35, 0.35],
    seamDevRange: [-0.25, 0.25],
    restitution: 0.64,
    weight: 2.1,
  },
  full_length: {
    type: 'full_length',
    label: 'Full Length',
    speedRangeKmh: [114, 130],
    bounceZRange: [4.8, 6.4],
    bounceXRange: [-0.14, 0.18],
    swingAccelRange: [-0.35, 0.35],
    seamDevRange: [-0.2, 0.2],
    restitution: 0.58,
    weight: 1.8,
  },
  medium: {
    type: 'medium',
    label: 'Medium Pace',
    speedRangeKmh: [108, 122],
    bounceZRange: [1.8, 3.8],
    bounceXRange: [-0.16, 0.22],
    swingAccelRange: [-0.45, 0.45],
    seamDevRange: [-0.35, 0.35],
    restitution: 0.64,
    weight: 1.7,
  },
  fast: {
    type: 'fast',
    label: 'Fast',
    speedRangeKmh: [132, 148],
    bounceZRange: [1.2, 3.2],
    bounceXRange: [-0.14, 0.2],
    swingAccelRange: [-0.3, 0.3],
    seamDevRange: [-0.25, 0.25],
    restitution: 0.68,
    weight: 1.4,
  },
  slow: {
    type: 'slow',
    label: 'Slower Ball',
    speedRangeKmh: [82, 95],
    bounceZRange: [2.8, 4.8],
    bounceXRange: [-0.12, 0.14],
    swingAccelRange: [-0.2, 0.2],
    seamDevRange: [-0.25, 0.25],
    restitution: 0.56,
    weight: 1.2,
  },
  bouncer: {
    type: 'bouncer',
    label: 'Bouncer',
    speedRangeKmh: [122, 138],
    bounceZRange: [-2.1, 0.5],
    bounceXRange: [-0.16, 0.18],
    swingAccelRange: [-0.1, 0.1],
    seamDevRange: [-0.1, 0.1],
    restitution: 0.78,
    weight: 1.1,
  },
  yorker: {
    type: 'yorker',
    label: 'Yorker',
    speedRangeKmh: [126, 142],
    bounceZRange: [7.15, 8.3],
    bounceXRange: [-0.1, 0.12],
    swingAccelRange: [-0.35, 0.35],
    seamDevRange: [-0.15, 0.15],
    restitution: 0.52,
    weight: 1.0,
  },
  off_side: {
    type: 'off_side',
    label: 'Off-Side Line',
    speedRangeKmh: [110, 128],
    bounceZRange: [2.8, 4.6],
    bounceXRange: [0.22, 0.52],
    swingAccelRange: [0.2, 0.55],
    seamDevRange: [0.15, 0.35],
    restitution: 0.63,
    weight: 1.3,
  },
  leg_side: {
    type: 'leg_side',
    label: 'Leg-Side Line',
    speedRangeKmh: [108, 126],
    bounceZRange: [2.6, 4.5],
    bounceXRange: [-0.46, -0.18],
    swingAccelRange: [-0.45, -0.15],
    seamDevRange: [-0.25, -0.1],
    restitution: 0.62,
    weight: 1.1,
  },
  outswinger: {
    type: 'outswinger',
    label: 'Outswinger',
    speedRangeKmh: [115, 130],
    bounceZRange: [2.4, 4.5],
    bounceXRange: [-0.08, 0.28],
    swingAccelRange: [0.55, 1.05],
    seamDevRange: [0.25, 0.55],
    restitution: 0.63,
    weight: 0.9,
  },
  inswinger: {
    type: 'inswinger',
    label: 'Inswinger',
    speedRangeKmh: [115, 130],
    bounceZRange: [2.4, 4.5],
    bounceXRange: [-0.24, 0.12],
    swingAccelRange: [-1.05, -0.55],
    seamDevRange: [-0.55, -0.25],
    restitution: 0.63,
    weight: 0.9,
  },
};

export const SHOT_LABELS: Record<ShotType, string> = {
  straight_drive: 'Straight Drive',
  cover_drive: 'Cover Drive',
  off_drive: 'Off Drive',
  on_drive: 'On Drive',
  pull_shot: 'Pull Shot',
  hook_shot: 'Hook Shot',
  cut_shot: 'Cut Shot',
  late_cut: 'Late Cut',
  defensive: 'Defensive Block',
  lofted_shot: 'Lofted Drive',
  square_cut: 'Square Cut',
  sweep_shot: 'Sweep Shot',
  miss: 'Swing & Miss',
  none: 'No Shot',
};

export const DEFAULT_SETTINGS = {
  soundEnabled: true,
  volume: 0.78,
  musicVolume: 0.22,
  graphicsQuality: 'high' as const,
  lightingPreset: 'day' as const,
  cameraSensitivity: 1.0,
  motion: MOTION_PRESETS.normal,
  controlPreference: 'auto' as const,
  difficulty: 'easy' as const,
  practiceSpeedKmh: 110,
  practiceDeliveryType: 'random' as const,
  handedness: 'right' as const,
  showTrajectoryGuide: true,
  showDebugHud: false,
};

export const STADIUM_BRANDS = [
  'CREASESTRIKE',
  'VELOCITY SPORT',
  'STRIKER PRO',
  'APEX HYDRATE',
  'TURBINE AIR',
  'SOLAR PULSE',
  'NOVA BANK',
  'KINETIC GEAR',
];
