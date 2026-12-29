import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { FIELDER_SPOTS, PHYSICS, PITCH } from '@creasestrike/shared';
import { liveMatch } from '../match/liveMatch';
import { useGameStore } from '../../stores/gameStore';

/**
 * Procedural English willow texture for the sculpted cricket bat blade.
 */
function createWillowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e6c38d';
  ctx.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 42; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(170,126,72,0.18)' : 'rgba(255,244,218,0.18)';
    ctx.fillRect(i * 3, 0, 1.5, 256);
  }
  // Original CreaseStrike emblem sticker on upper face
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(14, 24, 100, 92);
  ctx.fillStyle = '#10b981';
  ctx.fillRect(14, 24, 100, 12);
  ctx.fillRect(14, 104, 100, 12);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 22px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('CS', 64, 68);
  ctx.fillStyle = '#fbbf24';
  ctx.font = '800 12px system-ui, sans-serif';
  ctx.fillText('PRO WILLOW', 64, 92);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Sculpted contoured cricket batting pad with vertical cane ribs, 3 knee rolls & straps */
function BattingPad({ side }: { side: -1 | 1 }) {
  return (
    <group position={[0, -0.1, 0.068]}>
      {/* Main curved shin guard */}
      <mesh castShadow receiveShadow>
        <cylinderGeometry args={[0.095, 0.088, 0.44, 10, 1, false, -Math.PI * 0.48, Math.PI * 0.96]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.38} metalness={0.04} />
      </mesh>
      {/* 3 Horizontal knee rolls */}
      {[0.14, 0.19, 0.24].map((ry) => (
        <mesh key={ry} position={[0, ry, 0.042]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <capsuleGeometry args={[0.024, 0.115, 4, 8]} />
          <meshStandardMaterial color="#ffffff" roughness={0.35} />
        </mesh>
      ))}
      {/* Vertical cane rib ridges */}
      {[-0.048, -0.016, 0.016, 0.048].map((rx) => (
        <mesh key={rx} position={[rx, -0.06, 0.085]} castShadow>
          <capsuleGeometry args={[0.015, 0.34, 3, 6]} />
          <meshStandardMaterial color="#f1f5f9" roughness={0.42} />
        </mesh>
      ))}
      {/* Thigh wing flap */}
      <mesh position={[0.065 * side, 0.29, 0.02]} rotation={[0, -0.35 * side, 0.08 * side]}>
        <boxGeometry args={[0.085, 0.16, 0.045]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.4} />
      </mesh>
      {/* Dark navy Velcro straps wrapping leg */}
      {[-0.14, 0.04, 0.18].map((sy) => (
        <mesh key={sy} position={[0, sy, -0.025]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.086, 0.011, 5, 14]} />
          <meshStandardMaterial color="#0f172a" roughness={0.75} />
        </mesh>
      ))}
    </group>
  );
}

/** Athletic cricket helmet with curved dome, visor peak & multi-bar steel grille */
function CricketHelmet() {
  return (
    <group>
      {/* Natural head & neck */}
      <mesh position={[0, -0.09, 0]} castShadow>
        <cylinderGeometry args={[0.056, 0.064, 0.12, 12]} />
        <meshStandardMaterial color="#d8a882" roughness={0.76} />
      </mesh>
      <mesh castShadow>
        <sphereGeometry args={[0.128, 20, 18]} />
        <meshStandardMaterial color="#d8a882" roughness={0.74} />
      </mesh>
      {/* Helmet matte navy shell */}
      <mesh position={[0, 0.028, -0.012]} castShadow>
        <sphereGeometry args={[0.148, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.63]} />
        <meshStandardMaterial color="#172554" roughness={0.32} metalness={0.38} />
      </mesh>
      {/* Rear neck guard flap */}
      <mesh position={[0, -0.055, -0.115]} rotation={[0.35, 0, 0]}>
        <boxGeometry args={[0.17, 0.08, 0.045]} />
        <meshStandardMaterial color="#172554" roughness={0.4} />
      </mesh>
      {/* Curved front peak visor */}
      <mesh position={[0, 0.016, 0.132]} rotation={[0.18, 0, 0]} castShadow>
        <cylinderGeometry args={[0.125, 0.14, 0.022, 14, 1, false, -Math.PI * 0.35, Math.PI * 0.7]} />
        <meshStandardMaterial color="#172554" roughness={0.32} metalness={0.3} />
      </mesh>
      {/* Multi-bar titanium face grille */}
      {[-0.02, -0.055, -0.09].map((gy) => (
        <mesh key={gy} position={[0, gy, 0.068]} rotation={[0, 0, 0]}>
          <torusGeometry args={[0.115, 0.0045, 5, 18, Math.PI * 0.92]} />
          <meshStandardMaterial color="#64748b" metalness={0.88} roughness={0.22} />
        </mesh>
      ))}
      {[-0.055, 0, 0.055].map((gx) => (
        <mesh key={gx} position={[gx, -0.055, 0.15]} rotation={[0.25, gx * 2, 0]}>
          <cylinderGeometry args={[0.004, 0.004, 0.105, 6]} />
          <meshStandardMaterial color="#64748b" metalness={0.88} roughness={0.22} />
        </mesh>
      ))}
      {/* Chin cup */}
      <mesh position={[0, -0.12, 0.115]}>
        <boxGeometry args={[0.075, 0.028, 0.04]} />
        <meshStandardMaterial color="#1e293b" roughness={0.6} />
      </mesh>
    </group>
  );
}

/** Sculpted English Willow Cricket Bat with grip, spine & blade */
function CricketBat({ texture }: { texture: THREE.CanvasTexture }) {
  return (
    <group>
      {/* Black rubber grip handle */}
      <mesh position={[0, 0.17, 0]} castShadow>
        <cylinderGeometry args={[0.019, 0.021, 0.33, 12]} />
        <meshStandardMaterial color="#0f172a" roughness={0.88} />
      </mesh>
      {/* Sloped willow shoulders */}
      <mesh position={[0, 0.35, 0]} castShadow>
        <boxGeometry args={[0.122, 0.06, 0.042]} />
        <meshStandardMaterial color="#e6c38d" roughness={0.48} />
      </mesh>
      {/* Main blade */}
      <mesh position={[0, 0.65, 0]} castShadow>
        <boxGeometry args={[0.128, 0.56, 0.042]} />
        <meshStandardMaterial map={texture} roughness={0.44} metalness={0.04} />
      </mesh>
      {/* Rear spine ridge */}
      <mesh position={[0, 0.62, -0.025]} castShadow>
        <boxGeometry args={[0.052, 0.5, 0.022]} />
        <meshStandardMaterial color="#d9b27a" roughness={0.48} />
      </mesh>
      {/* Rounded toe */}
      <mesh position={[0, 0.935, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.021, 0.021, 0.124, 10]} />
        <meshStandardMaterial color="#c99f68" roughness={0.55} />
      </mesh>
    </group>
  );
}

/** Athletic articulated spiked cricket shoe */
function CricketShoe({ accent = '#f97316' }: { accent?: string }) {
  return (
    <group>
      <mesh position={[0, 0, 0.055]} castShadow>
        <boxGeometry args={[0.105, 0.072, 0.25]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.45} />
      </mesh>
      <mesh position={[0, -0.032, 0.055]}>
        <boxGeometry args={[0.108, 0.022, 0.255]} />
        <meshStandardMaterial color={accent} roughness={0.65} />
      </mesh>
      <mesh position={[0, 0.012, 0.08]}>
        <boxGeometry args={[0.11, 0.022, 0.12]} />
        <meshStandardMaterial color="#1e293b" roughness={0.5} />
      </mesh>
    </group>
  );
}

function Batsman() {
  const rootRef = useRef<THREE.Group>(null);
  const torsoRef = useRef<THREE.Group>(null);
  const batPivotRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const frontLegRef = useRef<THREE.Group>(null);
  const willowTex = useMemo(() => createWillowTexture(), []);

  useEffect(() => () => willowTex.dispose(), [willowTex]);

  const handedness = useGameStore((s) => s.settings.handedness);
  const sign = handedness === 'right' ? 1 : -1;

  useFrame((state) => {
    const { phase, activeSwing, lastOutcome } = useGameStore.getState();
    const t = state.clock.elapsedTime;
    const root = rootRef.current;
    const torso = torsoRef.current;
    const batPivot = batPivotRef.current;
    const head = headRef.current;
    const frontLeg = frontLegRef.current;
    if (!root || !torso || !batPivot || !head || !frontLeg) return;

    const stanceX = -0.46 * sign;
    root.position.set(stanceX, 0, PITCH.STRIKER_CREASE_Z + 0.12);
    root.rotation.y = sign > 0 ? Math.PI * 0.48 : -Math.PI * 0.48;

    let torsoYaw = 0;
    let torsoPitch = 0.22;
    let batRotX = -0.58;
    let batRotZ = 0.12 * sign;
    let batRotY = 0;
    let headPitch = 0.06;
    let strideX = 0;
    let bobY = Math.sin(t * 2.5) * 0.012;

    if (phase === 'runup' || phase === 'delivery') {
      // Iconic poised high backlift stance (honoring broadcast photo!)
      const tap = Math.max(0, Math.sin(t * 6.5));
      batRotX = -0.82 - tap * 0.1;
      torsoPitch = 0.25;
      bobY = Math.sin(t * 4.5) * 0.01;
    }

    if (activeSwing) {
      const elapsed = (performance.now() - activeSwing.triggeredAt) / 1000;
      const swingDur = 0.62;
      if (elapsed < swingDur) {
        const p = elapsed / swingDur;
        const driveCurve = p < 0.26 ? p / 0.26 : 1 - ((p - 0.26) / 0.74) * 0.3;
        const angleRad = (activeSwing.event.angleDeg * Math.PI) / 180;
        const isLoft = activeSwing.event.elevationDeg > 28;
        const isPull = activeSwing.event.direction === 'pull' || activeSwing.event.angleDeg < -22;
        const isLateCut = activeSwing.event.direction === 'late_cut';
        const isDefend = activeSwing.event.direction === 'down' || activeSwing.event.intensity < 0.28;

        if (isDefend) {
          batRotX = -0.42 + driveCurve * 0.85;
          torsoPitch = 0.34;
          strideX = 0.14 * driveCurve;
        } else if (isLateCut) {
          batRotX = -0.5 + driveCurve * 0.9;
          batRotZ = 0.95 * driveCurve * sign;
          torsoYaw = 0.65 * driveCurve * sign;
          batRotY = 0.85 * driveCurve * sign;
        } else if (isPull) {
          batRotX = -0.95 + driveCurve * 0.92;
          batRotZ = (-0.38 - driveCurve * 1.48) * sign;
          torsoYaw = -0.82 * driveCurve * sign;
          torsoPitch = 0.12;
          batRotY = -0.6 * driveCurve * sign;
        } else {
          const followH = isLoft ? 2.65 : 2.0;
          batRotX = -1.08 + driveCurve * followH;
          batRotZ = (0.1 + angleRad * 0.62 * driveCurve) * sign;
          torsoYaw = angleRad * 0.56 * driveCurve;
          torsoPitch = 0.36 - (isLoft ? 0.2 * driveCurve : 0.08 * driveCurve);
          batRotY = -angleRad * 0.45 * driveCurve;
          strideX = 0.22 * driveCurve;
        }
      }
    }

    if ((phase === 'ball_in_play' || phase === 'outcome') && (lastOutcome?.isSix || lastOutcome?.isBoundary)) {
      if (!activeSwing || performance.now() - activeSwing.triggeredAt > 680) {
        batRotX = 0.95 + Math.sin(t * 6) * 0.12;
        torsoPitch = 0.04;
        bobY = Math.abs(Math.sin(t * 7)) * 0.055;
      }
    }

    if (phase === 'outcome' && lastOutcome?.isWicket) {
      torsoPitch = 0.44;
      headPitch = 0.38;
      batRotX = -0.18;
    }

    torso.position.y = 0.96 + bobY;
    torso.rotation.set(torsoPitch, torsoYaw, 0);
    batPivot.rotation.set(batRotX, batRotY, batRotZ);
    head.rotation.x = headPitch;
    frontLeg.position.z = strideX * sign * -1;
    frontLeg.rotation.x = strideX * 0.65;
  });

  return (
    <group ref={rootRef}>
      {/* Back leg + sculpted pad */}
      <group position={[-0.135 * sign, 0.47, 0]}>
        <mesh position={[0, 0.19, 0]} castShadow>
          <capsuleGeometry args={[0.088, 0.28, 6, 12]} />
          <meshStandardMaterial color="#f8fafc" roughness={0.68} />
        </mesh>
        <mesh position={[0, -0.15, 0]} castShadow>
          <capsuleGeometry args={[0.072, 0.3, 6, 10]} />
          <meshStandardMaterial color="#f8fafc" roughness={0.68} />
        </mesh>
        <BattingPad side={-1} />
        <group position={[0, -0.42, 0]}>
          <CricketShoe />
        </group>
      </group>

      {/* Front leg + sculpted pad (strides into drives!) */}
      <group ref={frontLegRef} position={[0.135 * sign, 0.47, 0]}>
        <mesh position={[0, 0.19, 0]} castShadow>
          <capsuleGeometry args={[0.088, 0.28, 6, 12]} />
          <meshStandardMaterial color="#f8fafc" roughness={0.68} />
        </mesh>
        <mesh position={[0, -0.15, 0]} castShadow>
          <capsuleGeometry args={[0.072, 0.3, 6, 10]} />
          <meshStandardMaterial color="#f8fafc" roughness={0.68} />
        </mesh>
        <BattingPad side={1} />
        <group position={[0, -0.42, 0]}>
          <CricketShoe />
        </group>
      </group>

      {/* Articulated sculpted upper body */}
      <group ref={torsoRef} position={[0, 0.96, 0]}>
        {/* Hip / waist belt */}
        <mesh position={[0, -0.02, 0]} castShadow>
          <cylinderGeometry args={[0.175, 0.18, 0.16, 16]} />
          <meshStandardMaterial color="#f8fafc" roughness={0.68} />
        </mesh>
        {/* Tailored torso / athletic cricket jersey */}
        <mesh position={[0, 0.24, 0]} castShadow>
          <capsuleGeometry args={[0.18, 0.28, 8, 16]} />
          <meshStandardMaterial color="#f8fafc" roughness={0.66} />
        </mesh>
        {/* Shoulder yoke broadness */}
        <mesh position={[0, 0.4, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <capsuleGeometry args={[0.095, 0.28, 6, 12]} />
          <meshStandardMaterial color="#f8fafc" roughness={0.65} />
        </mesh>
        {/* Polo collar */}
        <mesh position={[0, 0.51, 0]}>
          <cylinderGeometry args={[0.095, 0.11, 0.06, 14]} />
          <meshStandardMaterial color="#059669" roughness={0.55} />
        </mesh>
        {/* Chest emblem crest */}
        <mesh position={[0.08, 0.34, 0.175]}>
          <circleGeometry args={[0.032, 12]} />
          <meshStandardMaterial color="#059669" />
        </mesh>
        {/* Subtle torso sponsor text bar */}
        <mesh position={[0, 0.22, 0.18]}>
          <boxGeometry args={[0.2, 0.048, 0.008]} />
          <meshStandardMaterial color="#0f172a" />
        </mesh>

        {/* Helmet & head */}
        <group ref={headRef} position={[0, 0.67, 0.015]}>
          <CricketHelmet />
        </group>

        {/* Arms, sculpted gloves & English willow bat */}
        <group ref={batPivotRef} position={[0.1 * sign, 0.35, 0.18]}>
          {/* Left sleeve & forearm */}
          <mesh position={[-0.16 * sign, -0.1, 0.05]} rotation={[0.5, 0, -0.28 * sign]} castShadow>
            <capsuleGeometry args={[0.05, 0.28, 6, 10]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.66} />
          </mesh>
          <mesh position={[-0.08 * sign, -0.22, 0.11]} rotation={[0.9, 0, -0.35 * sign]} castShadow>
            <capsuleGeometry args={[0.042, 0.2, 5, 10]} />
            <meshStandardMaterial color="#d8a882" roughness={0.74} />
          </mesh>
          {/* Right sleeve & forearm */}
          <mesh position={[0.16 * sign, -0.12, 0.05]} rotation={[0.55, 0, 0.28 * sign]} castShadow>
            <capsuleGeometry args={[0.05, 0.28, 6, 10]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.66} />
          </mesh>
          <mesh position={[0.08 * sign, -0.25, 0.12]} rotation={[0.92, 0, 0.35 * sign]} castShadow>
            <capsuleGeometry args={[0.042, 0.2, 5, 10]} />
            <meshStandardMaterial color="#d8a882" roughness={0.74} />
          </mesh>
          {/* Padded batting gloves */}
          <mesh position={[-0.02 * sign, -0.24, 0.17]} castShadow>
            <boxGeometry args={[0.095, 0.09, 0.095]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.42} />
          </mesh>
          <mesh position={[0.02 * sign, -0.29, 0.17]} castShadow>
            <boxGeometry args={[0.095, 0.09, 0.095]} />
            <meshStandardMaterial color="#1e3a8a" roughness={0.45} />
          </mesh>
          {/* Sculpted English Willow Cricket Bat */}
          <group position={[0, -0.22, 0.19]} rotation={[Math.PI, 0, 0]}>
            <CricketBat texture={willowTex} />
          </group>
        </group>
      </group>
    </group>
  );
}

function ArticulatedHumanBody({
  jerseyColor,
  pantsColor,
  skinColor,
  capColor,
  showCap = true,
}: {
  jerseyColor: string;
  pantsColor: string;
  skinColor: string;
  capColor: string;
  showCap?: boolean;
}) {
  return (
    <group>
      {/* Torso */}
      <mesh position={[0, 1.15, 0]} castShadow>
        <capsuleGeometry args={[0.175, 0.28, 6, 14]} />
        <meshStandardMaterial color={jerseyColor} roughness={0.65} />
      </mesh>
      <mesh position={[0, 1.31, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <capsuleGeometry args={[0.088, 0.26, 5, 10]} />
        <meshStandardMaterial color={jerseyColor} roughness={0.65} />
      </mesh>
      <mesh position={[0, 0.9, 0]} castShadow>
        <cylinderGeometry args={[0.165, 0.17, 0.16, 14]} />
        <meshStandardMaterial color={pantsColor} roughness={0.68} />
      </mesh>
      {/* Neck & Head */}
      <mesh position={[0, 1.46, 0]}>
        <cylinderGeometry args={[0.052, 0.06, 0.1, 10]} />
        <meshStandardMaterial color={skinColor} roughness={0.76} />
      </mesh>
      <mesh position={[0, 1.59, 0]} castShadow>
        <sphereGeometry args={[0.125, 16, 14]} />
        <meshStandardMaterial color={skinColor} roughness={0.74} />
      </mesh>
      {showCap && (
        <group>
          <mesh position={[0, 1.63, -0.01]}>
            <sphereGeometry args={[0.132, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56]} />
            <meshStandardMaterial color={capColor} roughness={0.55} />
          </mesh>
          <mesh position={[0, 1.615, 0.12]} rotation={[0.15, 0, 0]}>
            <boxGeometry args={[0.16, 0.018, 0.1]} />
            <meshStandardMaterial color={capColor} roughness={0.55} />
          </mesh>
        </group>
      )}
    </group>
  );
}

function Bowler() {
  const rootRef = useRef<THREE.Group>(null);
  const armRightRef = useRef<THREE.Group>(null);
  const armLeftRef = useRef<THREE.Group>(null);
  const legLeftRef = useRef<THREE.Group>(null);
  const legRightRef = useRef<THREE.Group>(null);
  const torsoTiltRef = useRef<THREE.Group>(null);
  const runupStartPerfRef = useRef(0);
  const prevPhaseRef = useRef('');

  useFrame((state) => {
    const { phase } = useGameStore.getState();
    const ballElapsedSec = liveMatch.ball?.time ?? 0;
    const root = rootRef.current;
    const armR = armRightRef.current;
    const armL = armLeftRef.current;
    const legL = legLeftRef.current;
    const legR = legRightRef.current;
    const tilt = torsoTiltRef.current;
    if (!root || !armR || !armL || !legL || !legR || !tilt) return;

    if (phase === 'runup' && prevPhaseRef.current !== 'runup') {
      runupStartPerfRef.current = performance.now();
    }
    prevPhaseRef.current = phase;

    const t = state.clock.elapsedTime;
    const startZ = -18.8;
    const releaseZ = PITCH.BOWLER_CREASE_Z - 0.15;

    if (phase === 'runup') {
      const elapsedMs = performance.now() - runupStartPerfRef.current;
      const p = Math.min(1, elapsedMs / PHYSICS.RUNUP_DURATION_MS);
      const z = startZ + (releaseZ - startZ) * p;
      const stride = Math.sin(p * Math.PI * 6.8);
      const hop = p > 0.78 ? Math.sin(((p - 0.78) / 0.22) * Math.PI) * 0.28 : Math.abs(stride) * 0.08;

      root.position.set(0.35, hop, z);
      root.rotation.y = 0;
      tilt.rotation.x = 0.16 + p * 0.12;
      legL.rotation.x = stride * 0.82;
      legR.rotation.x = -stride * 0.82;

      if (p < 0.64) {
        armR.rotation.x = -stride * 0.7;
        armL.rotation.x = stride * 0.7;
      } else {
        const w = (p - 0.64) / 0.36;
        armR.rotation.x = -w * Math.PI * 1.5;
        armL.rotation.x = -0.95 + w * 1.5;
      }
    } else if (phase === 'delivery') {
      const follow = Math.min(1, ballElapsedSec / 0.58);
      root.position.set(0.35, Math.max(0, (1 - follow) * 0.12), releaseZ + follow * 2.5);
      tilt.rotation.x = 0.38 - follow * 0.18;
      armR.rotation.x = -Math.PI * 1.5 - follow * 1.3;
      armL.rotation.x = 0.55 + follow * 0.45;
      legL.rotation.x = -0.42 * (1 - follow);
      legR.rotation.x = 0.42 * (1 - follow);
    } else {
      root.position.set(0.35, 0, startZ);
      root.rotation.y = 0;
      tilt.rotation.x = 0.04;
      legL.rotation.x = Math.sin(t * 2) * 0.03;
      legR.rotation.x = -Math.sin(t * 2) * 0.03;
      armR.rotation.x = 0.15;
      armL.rotation.x = -0.15;
    }
  });

  return (
    <group ref={rootRef} position={[0.35, 0, -18.8]}>
      <group ref={torsoTiltRef}>
        <ArticulatedHumanBody
          jerseyColor="#b91c1c"
          pantsColor="#f1f5f9"
          skinColor="#c68f67"
          capColor="#7f1d1d"
        />
        <group ref={armLeftRef} position={[-0.24, 1.32, 0]}>
          <mesh position={[0, -0.24, 0]} castShadow>
            <capsuleGeometry args={[0.048, 0.42, 6, 10]} />
            <meshStandardMaterial color="#c68f67" roughness={0.72} />
          </mesh>
        </group>
        <group ref={armRightRef} position={[0.24, 1.32, 0]}>
          <mesh position={[0, -0.24, 0]} castShadow>
            <capsuleGeometry args={[0.048, 0.42, 6, 10]} />
            <meshStandardMaterial color="#c68f67" roughness={0.72} />
          </mesh>
        </group>
      </group>
      <group ref={legLeftRef} position={[-0.12, 0.85, 0]}>
        <mesh position={[0, -0.38, 0]} castShadow>
          <capsuleGeometry args={[0.075, 0.62, 6, 10]} />
          <meshStandardMaterial color="#f1f5f9" roughness={0.68} />
        </mesh>
        <group position={[0, -0.78, 0]}><CricketShoe accent="#0f172a" /></group>
      </group>
      <group ref={legRightRef} position={[0.12, 0.85, 0]}>
        <mesh position={[0, -0.38, 0]} castShadow>
          <capsuleGeometry args={[0.075, 0.62, 6, 10]} />
          <meshStandardMaterial color="#f1f5f9" roughness={0.68} />
        </mesh>
        <group position={[0, -0.78, 0]}><CricketShoe accent="#0f172a" /></group>
      </group>
    </group>
  );
}

function WicketKeeper() {
  const ref = useRef<THREE.Group>(null);
  useFrame((state) => {
    const { phase, lastOutcome } = useGameStore.getState();
    if (!ref.current) return;
    const bounce = Math.sin(state.clock.elapsedTime * 3.2) * 0.015;
    if (phase === 'outcome' && lastOutcome?.wicketType === 'stumped') {
      ref.current.position.set(0.08, 0.06, PITCH.STRIKER_STUMPS_Z + 0.9);
    } else {
      ref.current.position.set(0.08, bounce, PITCH.STRIKER_STUMPS_Z + 2.25);
    }
  });

  return (
    <group ref={ref} position={[0.08, 0, PITCH.STRIKER_STUMPS_Z + 2.25]} rotation={[0, Math.PI, 0]}>
      {[-0.17, 0.17].map((x, idx) => (
        <group key={idx} position={[x, 0.34, 0]}>
          <mesh rotation={[0.45, 0, 0]} castShadow>
            <capsuleGeometry args={[0.08, 0.34, 5, 10]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.45} />
          </mesh>
          <BattingPad side={idx === 0 ? -1 : 1} />
        </group>
      ))}
      <group position={[0, -0.18, -0.06]} rotation={[0.35, 0, 0]}>
        <ArticulatedHumanBody
          jerseyColor="#b91c1c"
          pantsColor="#f1f5f9"
          skinColor="#d19d74"
          capColor="#1e293b"
          showCap={false}
        />
        <group position={[0, 1.59, 0]}>
          <CricketHelmet />
        </group>
      </group>
      {/* Prominent padded keeping gloves */}
      <mesh position={[-0.22, 0.72, 0.3]} castShadow>
        <boxGeometry args={[0.13, 0.15, 0.09]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.4} />
      </mesh>
      <mesh position={[0.22, 0.72, 0.3]} castShadow>
        <boxGeometry args={[0.13, 0.15, 0.09]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.4} />
      </mesh>
    </group>
  );
}

/** Intelligent Fielder AI: sprints toward hit ball landing zone & raises hands on catch! */
function Fielder({ homeX, homeZ, index }: { homeX: number; homeZ: number; index: number }) {
  const ref = useRef<THREE.Group>(null);
  const legL = useRef<THREE.Mesh>(null);
  const legR = useRef<THREE.Mesh>(null);
  const armL = useRef<THREE.Mesh>(null);
  const armR = useRef<THREE.Mesh>(null);
  const posRef = useRef(new THREE.Vector3(homeX, 0, homeZ));

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const { phase, lastOutcome } = useGameStore.getState();
    const g = ref.current;
    if (!g) return;

    let targetX = homeX;
    let targetZ = homeZ;
    let speed = 5.5;
    let catching = false;

    if (phase === 'ball_in_play' && lastOutcome?.contact) {
      const lp = lastOutcome.landingPos;
      const d = Math.hypot(lp.x - homeX, lp.z - homeZ);
      // Closest fielders sprint to intercept the ball!
      if (lastOutcome.caughtByFielderIndex === index || d < 24) {
        targetX = lp.x;
        targetZ = lp.z;
        speed = lastOutcome.caughtByFielderIndex === index ? 11.5 : 8.5;
        catching = lastOutcome.caughtByFielderIndex === index;
      }
    }

    const dx = targetX - posRef.current.x;
    const dz = targetZ - posRef.current.z;
    const dist = Math.hypot(dx, dz);

    if (dist > 0.35) {
      const step = Math.min(dist, speed * dt);
      posRef.current.x += (dx / dist) * step;
      posRef.current.z += (dz / dist) * step;
      g.rotation.y = Math.atan2(dx, dz);

      const stride = Math.sin(state.clock.elapsedTime * 12 + index);
      if (legL.current) legL.current.rotation.x = stride * 0.7;
      if (legR.current) legR.current.rotation.x = -stride * 0.7;
      if (armL.current) armL.current.rotation.x = catching ? -2.4 : -stride * 0.6;
      if (armR.current) armR.current.rotation.x = catching ? -2.4 : stride * 0.6;
      g.position.set(posRef.current.x, Math.abs(stride) * 0.07, posRef.current.z);
    } else {
      g.rotation.y = Math.atan2(-posRef.current.x, PITCH.STRIKER_CREASE_Z - posRef.current.z);
      if (legL.current) legL.current.rotation.x = 0;
      if (legR.current) legR.current.rotation.x = 0;
      if (armL.current) armL.current.rotation.x = catching ? -2.5 : 0.1;
      if (armR.current) armR.current.rotation.x = catching ? -2.5 : 0.1;
      g.position.set(posRef.current.x, Math.abs(Math.sin(state.clock.elapsedTime * 2 + index)) * 0.025, posRef.current.z);
    }
  });

  return (
    <group ref={ref} position={[homeX, 0, homeZ]}>
      <ArticulatedHumanBody
        jerseyColor="#b91c1c"
        pantsColor="#f1f5f9"
        skinColor={index % 2 === 0 ? '#c9936a' : '#8f5d38'}
        capColor="#7f1d1d"
      />
      <mesh ref={armL} position={[-0.24, 1.12, 0]} castShadow>
        <capsuleGeometry args={[0.044, 0.36, 5, 8]} />
        <meshStandardMaterial color={index % 2 === 0 ? '#c9936a' : '#8f5d38'} roughness={0.74} />
      </mesh>
      <mesh ref={armR} position={[0.24, 1.12, 0]} castShadow>
        <capsuleGeometry args={[0.044, 0.36, 5, 8]} />
        <meshStandardMaterial color={index % 2 === 0 ? '#c9936a' : '#8f5d38'} roughness={0.74} />
      </mesh>
      <mesh ref={legL} position={[-0.12, 0.44, 0]} castShadow>
        <capsuleGeometry args={[0.072, 0.56, 5, 8]} />
        <meshStandardMaterial color="#f1f5f9" roughness={0.68} />
      </mesh>
      <mesh ref={legR} position={[0.12, 0.44, 0]} castShadow>
        <capsuleGeometry args={[0.072, 0.56, 5, 8]} />
        <meshStandardMaterial color="#f1f5f9" roughness={0.68} />
      </mesh>
    </group>
  );
}

export function CricketCharacters() {
  return (
    <group>
      <Batsman />
      <Bowler />
      <WicketKeeper />
      {FIELDER_SPOTS.map((f, i) => (
        <Fielder key={f.name} homeX={f.x} homeZ={f.z} index={i} />
      ))}
    </group>
  );
}
