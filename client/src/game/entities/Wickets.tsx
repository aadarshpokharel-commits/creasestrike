import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PITCH } from '@creasestrike/shared';
import { stumpPhysics, type RigidBodyState } from '../physics/rapierStumps';
import type { StumpsBreak } from '../../stores/gameStore';

interface WicketsProps {
  z: number;
  hit?: StumpsBreak | null;
}

function createAshWoodTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e7d2a7';
  ctx.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(176,142,92,0.22)' : 'rgba(255,246,220,0.22)';
    ctx.fillRect(Math.random() * 128, 0, 1 + Math.random() * 2, 256);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function Wickets({ z, hit = null }: WicketsProps) {
  const broken = hit !== null;
  const stumpRefs = useRef<(THREE.Group | null)[]>([]);
  const bailRefs = useRef<(THREE.Group | null)[]>([]);
  const bodiesRef = useRef<RigidBodyState[] | null>(null);
  const impactTimerRef = useRef(0);
  const woodTex = useMemo(() => createAshWoodTexture(), []);

  useEffect(() => () => woodTex.dispose(), [woodTex]);
  useEffect(() => {
    stumpPhysics.ensureInit();
  }, []);

  useEffect(() => {
    const xs = [-PITCH.STUMP_SPREAD / 2, 0, PITCH.STUMP_SPREAD / 2];
    const bXs = [-PITCH.STUMP_SPREAD / 4, PITCH.STUMP_SPREAD / 4];
    if (hit) {
      bodiesRef.current = stumpPhysics.createInitialStumpBurst(hit);
      impactTimerRef.current = 0;
    } else {
      bodiesRef.current = null;
      stumpRefs.current.forEach((g, i) => {
        if (!g) return;
        g.position.set(xs[i], 0, 0);
        g.rotation.set(0, 0, 0);
      });
      bailRefs.current.forEach((g, i) => {
        if (!g) return;
        g.position.set(bXs[i], PITCH.STUMP_HEIGHT + 0.015, 0);
        g.rotation.set(0, 0, Math.PI / 2);
      });
    }
  }, [hit]);

  useFrame((_state, delta) => {
    if (!broken || !bodiesRef.current) return;
    const dt = Math.min(delta, 0.05);
    impactTimerRef.current += dt;
    if (impactTimerRef.current > 2.4) return;
    stumpPhysics.stepBurst(bodiesRef.current, dt);
    bodiesRef.current.slice(0, 3).forEach((b, i) => {
      const m = stumpRefs.current[i];
      if (!m) return;
      m.position.set(b.pos.x, b.pos.y - PITCH.STUMP_HEIGHT * 0.45, b.pos.z);
      m.rotation.set(b.rot.x, b.rot.y, b.rot.z);
    });
    bodiesRef.current.slice(3, 5).forEach((b, i) => {
      const m = bailRefs.current[i];
      if (!m) return;
      m.position.set(b.pos.x, b.pos.y, b.pos.z);
      m.rotation.set(b.rot.x, b.rot.y, b.rot.z);
    });
  });

  const xs = [-PITCH.STUMP_SPREAD / 2, 0, PITCH.STUMP_SPREAD / 2];
  const bailXs = [-PITCH.STUMP_SPREAD / 4, PITCH.STUMP_SPREAD / 4];

  return (
    <group position={[0, 0, z]}>
      {/* Turned ash-wood stumps with slightly domed crowns */}
      {xs.map((x, i) => (
        <group
          key={`stump-${i}`}
          ref={(el) => {
            stumpRefs.current[i] = el;
          }}
          position={[x, 0, 0]}
        >
          <mesh position={[0, PITCH.STUMP_HEIGHT / 2, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[PITCH.STUMP_RADIUS * 0.96, PITCH.STUMP_RADIUS * 1.04, PITCH.STUMP_HEIGHT, 16]} />
            <meshStandardMaterial map={woodTex} roughness={0.48} metalness={0.04} />
          </mesh>
          {/* Domed stump cap */}
          <mesh position={[0, PITCH.STUMP_HEIGHT, 0]} castShadow>
            <sphereGeometry args={[PITCH.STUMP_RADIUS * 0.96, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <meshStandardMaterial map={woodTex} roughness={0.45} />
          </mesh>
          {/* Subtle grass/soil contact collar at base */}
          <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[PITCH.STUMP_RADIUS * 0.95, PITCH.STUMP_RADIUS * 1.65, 14]} />
            <meshBasicMaterial color="#1e2918" transparent opacity={0.35} depthWrite={false} />
          </mesh>
        </group>
      ))}

      {/* Authentic turned wooden bails with grooved barrels */}
      {bailXs.map((x, i) => (
        <group
          key={`bail-${i}`}
          ref={(el) => {
            bailRefs.current[i] = el;
          }}
          position={[x, PITCH.STUMP_HEIGHT + 0.015, 0]}
          rotation={[0, 0, Math.PI / 2]}
        >
          <mesh castShadow>
            <cylinderGeometry args={[0.011, 0.011, PITCH.STUMP_SPREAD * 0.48, 10]} />
            <meshStandardMaterial
              map={woodTex}
              emissive={broken ? '#ef4444' : '#000000'}
              emissiveIntensity={broken ? 1.5 : 0}
              roughness={0.42}
            />
          </mesh>
          {[-0.025, 0, 0.025].map((off) => (
            <mesh key={off} position={[0, off, 0]}>
              <cylinderGeometry args={[0.016, 0.016, 0.018, 10]} />
              <meshStandardMaterial map={woodTex} roughness={0.42} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}
