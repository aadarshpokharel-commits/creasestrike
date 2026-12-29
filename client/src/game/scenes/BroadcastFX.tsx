import { Environment, Lightformer } from '@react-three/drei';
import { EffectComposer, Bloom, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import type { GraphicsQuality, LightingPreset } from '@creasestrike/shared';

/**
 * Procedural HDRI Image-Based Lighting (zero external .hdr downloads, instant 60 FPS).
 * Reflects sky dome, sun disk, warm horizon bounce, and green turf onto skin, helmet, bat, and ball.
 */
export function BroadcastEnvironment({ lightingPreset }: { lightingPreset: LightingPreset }) {
  const isNight = lightingPreset === 'night';
  const isDay = lightingPreset === 'day';

  return (
    <Environment
      resolution={256}
      frames={1}
      environmentIntensity={isNight ? 0.55 : isDay ? 0.72 : 0.78}
    >
      {/* Overhead sky hemisphere */}
      <Lightformer
        form="ring"
        intensity={isNight ? 0.9 : 2.1}
        color={isNight ? '#60a5fa' : isDay ? '#bfdbfe' : '#fde68a'}
        position={[0, 12, 0]}
        rotation={[Math.PI / 2, 0, 0]}
        scale={22}
      />
      {/* Directional sun / floodlight specular key */}
      <Lightformer
        form="circle"
        intensity={isNight ? 3.5 : 4.2}
        color={isNight ? '#fffbeb' : isDay ? '#ffffff' : '#ffedd5'}
        position={[12, 10, 8]}
        scale={5}
      />
      {/* Opposite soft sky fill */}
      <Lightformer
        form="rect"
        intensity={isNight ? 1.1 : 1.4}
        color="#93c5fd"
        position={[-14, 6, -8]}
        rotation={[0, Math.PI / 3, 0]}
        scale={[14, 6, 1]}
      />
      {/* Warm sunlit stadium rim */}
      <Lightformer
        form="rect"
        intensity={isNight ? 1.8 : 1.1}
        color={isNight ? '#fef08a' : '#fed7aa'}
        position={[0, 3, -18]}
        rotation={[0, 0, 0]}
        scale={[26, 4, 1]}
      />
      {/* Subtle green turf ground bounce (huge realism boost on underside of shoes, pads & chin!) */}
      <Lightformer
        form="rect"
        intensity={0.6}
        color="#69705a"
        position={[0, -6, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[30, 30, 1]}
      />
    </Environment>
  );
}

/**
 * Broadcast television post-processing:
 * Smooth edges, a glow round the floodlights, and the same film-like tone curve the other presets use.
 * Enabled automatically on `high` / `ultra` graphics presets; bypassed on `low` / `medium` for speed.
 */
export function BroadcastPostFX({ quality }: { quality: GraphicsQuality }) {
  if (quality === 'low' || quality === 'medium') return null;

  return (
    <EffectComposer multisampling={4}>
      <Bloom mipmapBlur intensity={0.55} luminanceThreshold={1.25} luminanceSmoothing={0.35} radius={0.62} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette eskil={false} offset={0.32} darkness={0.28} />
    </EffectComposer>
  );
}
