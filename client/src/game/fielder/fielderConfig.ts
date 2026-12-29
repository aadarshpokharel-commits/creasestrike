import motion from './fielderMotion.json';

export const FIELDER_CLIPS = [
  'idle', 'ready_position', 'run_forward', 'run_backward', 'run_left', 'run_right', 'collect_ground_ball', 'catch_low', 'catch_chest',
  'catch_high', 'dive_left', 'dive_right', 'pickup_and_throw', 'throw_overarm', 'celebrate', 'return_to_position',
] as const;
export type FielderClip = (typeof FIELDER_CLIPS)[number];

export interface ClipInfo { duration: number; loop: boolean; /** Ground covered per second at normal rate, m/s. */ speed?: number }

export const FIELDER_CONFIG = {
  url: '/models/fielders/fielder.glb',
  scale: 1,
  clips: motion.clips as Record<FielderClip, ClipInfo>,
  /** Seconds for a change of clip to settle. */
  blend: 0.22,
  /** Meshes too small to see from the bat; hidden beyond this many metres. */
  detail: { distance: 26, meshes: /lash|brow/i },
  bones: {
    root: 'Root',
    left: { upper: 'upperarm_l', lower: 'lowerarm_l', hand: 'hand_l', palm: 'PalmLeft' },
    right: { upper: 'upperarm_r', lower: 'lowerarm_r', hand: 'hand_r', palm: 'PalmRight' },
  },
  /** These come from the running clip when a catch is taken on the run; everything above comes from the catch. */
  legs: /^(pelvis|thigh|calf|foot|ball)(_|$)/,
} as const;
