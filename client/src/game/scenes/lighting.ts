import type { LightingPreset } from '@creasestrike/shared';

export interface LightingSetup {
  sun: { position: [number, number, number]; color: string; intensity: number };
  sky: string;
  hemisphere: { sky: string; ground: string; intensity: number };
  ambient: { color: string; intensity: number };
  fill: { color: string; intensity: number };
  fog: { color: string; near: number; far: number };
  /** Brightness of the lamps, the boards and the lit rooms. */
  lamps: number;
  boards: number;
  rooms: number;
  exposure: number;
}

/** The sun positions match the ones painted into the sky by tools/stadium/textures.py. */
export const LIGHTING: Record<LightingPreset, LightingSetup> = {
  day: {
    sun: { position: [40, 75, 27], color: '#fff6e6', intensity: 2.7 },
    sky: '/textures/stadium/sky_day.webp',
    hemisphere: { sky: '#bfdcff', ground: '#767b62', intensity: 0.95 },
    ambient: { color: '#f2f6ff', intensity: 0.2 },
    fill: { color: '#a9ccff', intensity: 0.4 },
    fog: { color: '#bcd6ee', near: 70, far: 620 },
    lamps: 0.95, boards: 0.9, rooms: 0.35, exposure: 1.02,
  },
  golden: {
    sun: { position: [52, 40, 30], color: '#ffc98a', intensity: 3.1 },
    sky: '/textures/stadium/sky_golden.webp',
    hemisphere: { sky: '#b9c6e4', ground: '#8a7d60', intensity: 0.85 },
    ambient: { color: '#ffeedd', intensity: 0.2 },
    fill: { color: '#9fb6e6', intensity: 0.4 },
    fog: { color: '#e9c79c', near: 70, far: 560 },
    lamps: 2.2, boards: 1, rooms: 0.7, exposure: 1.04,
  },
  night: {
    sun: { position: [40, 60, 27], color: '#f4f7ff', intensity: 2.3 },
    sky: '/textures/stadium/sky_night.webp',
    hemisphere: { sky: '#9db7e6', ground: '#4c5a4a', intensity: 0.7 },
    ambient: { color: '#dbe6ff', intensity: 0.16 },
    fill: { color: '#dfe9ff', intensity: 1.1 },
    fog: { color: '#16233f', near: 60, far: 700 },
    lamps: 6, boards: 1.15, rooms: 1.1, exposure: 1.08,
  },
};
