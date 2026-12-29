import type { MotionBatch } from '@creasestrike/shared';

/** How the phone's messages are reaching this page, for the motion dashboard. */
export const phoneRoute = {
  isDirect: (): boolean => false,
  /** Tries to link the phone directly. */
  start: (): void => {},
  samples: (_batch: MotionBatch): void => {},
};
