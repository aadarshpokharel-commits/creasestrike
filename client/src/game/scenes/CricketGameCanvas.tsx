import React, { Suspense } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { PITCH, type GraphicsQuality } from '@creasestrike/shared';
import { StadiumScene } from './StadiumScene';
import { LIGHTING } from './lighting';
import { BroadcastEnvironment, BroadcastPostFX } from './BroadcastFX';
import { RiggedCricketTeam } from '../entities/RiggedCricketer';
import { FirstPersonBat } from '../entities/FirstPersonBat';
import { Wickets } from '../entities/Wickets';
import { CricketBall } from '../entities/CricketBall';
import { CameraController } from '../camera/CameraController';
import { MatchDirector } from '../match/MatchDirector';
import { useGameStore } from '../../stores/gameStore';

const DPR_BY_QUALITY: Record<GraphicsQuality, [number, number]> = {
  low: [0.8, 1],
  medium: [1, 1.25],
  high: [1, 1.75],
  ultra: [1, 2],
};

class WebGLErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full items-center justify-center bg-stadium-night p-8 text-center">
          <div className="glass-panel max-w-md rounded-2xl p-6">
            <h2 className="font-display text-2xl font-bold text-amber-400">3D Renderer Unavailable</h2>
            <p className="mt-2 text-sm text-slate-300">
              WebGL could not initialize on this device ({this.state.message || 'unknown error'}). Try enabling hardware acceleration or using a modern browser.
            </p>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function CricketGameCanvas() {
  const stumpsBreak = useGameStore((s) => s.stumpsBreak);
  const graphicsQuality = useGameStore((s) => s.settings.graphicsQuality);
  const lightingPreset = useGameStore((s) => s.settings.lightingPreset);

  return (
    <WebGLErrorBoundary>
      <div className="absolute inset-0 h-full w-full">
        <Canvas
          key={graphicsQuality === 'low' ? 'low' : 'std'}
          shadows={graphicsQuality !== 'low'}
          dpr={DPR_BY_QUALITY[graphicsQuality]}
          camera={{ position: [0.0, 1.66, 9.15], fov: 56, near: 0.08, far: 420 }}
          gl={{
            antialias: graphicsQuality !== 'low',
            powerPreference: 'high-performance',
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: LIGHTING[lightingPreset].exposure,
            outputColorSpace: THREE.SRGBColorSpace,
          }}
        >
          <BroadcastEnvironment lightingPreset={lightingPreset} />
          <Suspense fallback={null}>
            <StadiumScene />
          </Suspense>
          <Wickets z={PITCH.BOWLER_STUMPS_Z} hit={stumpsBreak?.end === 'bowler' ? stumpsBreak : null} />
          <Wickets z={PITCH.STRIKER_STUMPS_Z} hit={stumpsBreak?.end === 'striker' ? stumpsBreak : null} />
          <Suspense fallback={null}>
            <RiggedCricketTeam />
          </Suspense>
          {/* The clock runs first, then the camera, then everything drawn from them */}
          <MatchDirector />
          <CameraController />
          <Suspense fallback={null}>
            <FirstPersonBat />
          </Suspense>
          <CricketBall />
          <BroadcastPostFX quality={graphicsQuality} />
        </Canvas>
      </div>
    </WebGLErrorBoundary>
  );
}
