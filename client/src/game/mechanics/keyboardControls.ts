import type { SwingEvent } from '@creasestrike/shared';

export interface KeySwingSpec {
  direction: SwingEvent['direction'];
  angleDeg: number;
  elevationDeg: number;
  intensity: number;
  swingSpeed: number;
}

/**
 * Full 10-shot keyboard batting mapping:
 *  - Space / Enter: Straight Drive
 *  - W / ArrowUp: Lofted Drive
 *  - A / ArrowLeft: On Drive (leg side)
 *  - Q: Pull / Hook Shot
 *  - D / ArrowRight: Cover / Off Drive
 *  - E: Cut Shot
 *  - C: Late Cut
 *  - S / ArrowDown: Defensive Block
 */
export function mapKeyToSwing(code: string): KeySwingSpec | null {
  switch (code) {
    case 'Space':
    case 'Enter':
      return { direction: 'straight', angleDeg: 0, elevationDeg: 18, intensity: 0.88, swingSpeed: 28 };
    case 'KeyW':
    case 'ArrowUp':
      return { direction: 'up', angleDeg: 0, elevationDeg: 38, intensity: 0.96, swingSpeed: 32 };
    case 'KeyA':
    case 'ArrowLeft':
      return { direction: 'left', angleDeg: -26, elevationDeg: 16, intensity: 0.86, swingSpeed: 27 };
    case 'KeyQ':
      return { direction: 'pull', angleDeg: -42, elevationDeg: 28, intensity: 0.94, swingSpeed: 30 };
    case 'KeyD':
    case 'ArrowRight':
      return { direction: 'right', angleDeg: 24, elevationDeg: 14, intensity: 0.86, swingSpeed: 27 };
    case 'KeyE':
      return { direction: 'cut', angleDeg: 40, elevationDeg: 16, intensity: 0.85, swingSpeed: 26 };
    case 'KeyC':
      return { direction: 'late_cut', angleDeg: 52, elevationDeg: 12, intensity: 0.78, swingSpeed: 23 };
    case 'KeyS':
    case 'ArrowDown':
      return { direction: 'down', angleDeg: 0, elevationDeg: 6, intensity: 0.24, swingSpeed: 10 };
    default:
      return null;
  }
}

export function buildSwingEvent(
  spec: KeySwingSpec,
  sessionId: string,
  source: SwingEvent['source'] = 'keyboard',
): SwingEvent {
  return {
    sessionId,
    intensity: spec.intensity,
    direction: spec.direction,
    angleDeg: spec.angleDeg,
    elevationDeg: spec.elevationDeg,
    swingSpeed: spec.swingSpeed,
    durationMs: 210,
    timestamp: Date.now(),
    source,
  };
}
