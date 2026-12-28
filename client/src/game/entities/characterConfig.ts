import * as THREE from 'three';

/**
 * Central drop-in character model configuration.
 * To upgrade to photorealistic human players built in Blender/MPFB2/CC4/Move.ai:
 *   1. Drop `bowler.glb`, `umpire.glb`, `fielder.glb`, or `keeper.glb` into `client/public/models/`
 *   2. Update the `url` below (or call `probeCustomModels()`)
 *   3. Match clip names in `CLIP_ALIASES` — zero gameplay or physics changes required!
 */
export interface CharacterModelConfig {
  url: string;
  kitColor: string;
  trimColor: string;
  accentColor: string;
}

export const DEFAULT_MODEL_URL = '/models/Xbot.glb';

export const TEAM_KIT_CONFIG = {
  bowler: {
    url: DEFAULT_MODEL_URL,
    kitColor: '#0e5cd6', // Vibrant royal-blue international ODI kit
    trimColor: '#0a3d96',
    accentColor: '#f97316', // Bold saffron-orange accents
  },
  fielder: {
    url: DEFAULT_MODEL_URL,
    kitColor: '#0e5cd6',
    trimColor: '#0a3d96',
    accentColor: '#f97316',
  },
  keeper: {
    url: DEFAULT_MODEL_URL,
    kitColor: '#0a4eb8',
    trimColor: '#073582',
    accentColor: '#f97316',
  },
  umpire: {
    url: DEFAULT_MODEL_URL,
    kitColor: '#f8fafc',
    trimColor: '#1e293b',
    accentColor: '#0f172a',
  },
} as const satisfies Record<string, CharacterModelConfig>;

/** Flexible animation clip alias lookup so custom GLBs work out of the box */
export const CLIP_ALIASES = {
  idle: ['idle', 'idle_ready', 'Idle', 'Standing'],
  run: ['run', 'Run', 'bowler_runup', 'fielder_run', 'sprint'],
  delivery: ['bowler_delivery', 'delivery', 'throw', 'bowl'],
  crouch: ['sneak_pose', 'crouch', 'keeper_ready', 'idle'],
  celebrate: ['agree', 'celebrate', 'celebrate_wicket', 'cheer'],
  out: ['umpire_out', 'agree', 'signal_out'],
} as const;

export function findActionByAlias(
  actions: Record<string, THREE.AnimationAction>,
  role: keyof typeof CLIP_ALIASES,
): THREE.AnimationAction | undefined {
  for (const name of CLIP_ALIASES[role]) {
    if (actions[name]) return actions[name];
  }
  return undefined;
}

/**
 * Generates a tileable athletic knit-fabric normal map (micro weave + subtle cloth sheen)
 * so jerseys and trousers render like matte sportswear instead of flat shiny plastic.
 */
export function createFabricNormalTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Neutral normal RGB(128, 128, 255)
  ctx.fillStyle = 'rgb(128,128,255)';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 2) {
    for (let x = 0; x < size; x += 2) {
      const wave = ((x + y) % 4 === 0 ? 1 : -1) * 14;
      const r = 128 + wave;
      const g = 128 + (((x % 4 === 0) ? 1 : -1) * 12);
      ctx.fillStyle = `rgb(${r},${g},245)`;
      ctx.fillRect(x, y, 2, 2);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  return tex;
}

/**
 * Generates a subtle jersey roughness map (matte woven fabric 0.78..0.92).
 */
export function createFabricRoughnessTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgb(212,212,212)';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 1600; i++) {
    const v = 192 + Math.floor(Math.random() * 48);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 2, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  return tex;
}
