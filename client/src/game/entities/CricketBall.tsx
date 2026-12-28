import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PITCH, sampleDeliveryPosition, simulateHitTrajectory, type Vec3 } from '@creasestrike/shared';
import { useGameStore } from '../../stores/gameStore';
import { audioEngine } from '../../services/audioEngine';
import { liveRigState } from './RiggedCricketer';

export const liveBallPos = new THREE.Vector3(0.35, 1.8, -18.8);
export const liveBallVisible = { current: false };

/** Computes closest distance between point P and line segment AB (used for real 3D bat-blade vs ball collision!) */
function pointToSegmentDistance(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): { dist: number; t: number; closest: THREE.Vector3 } {
  const ab = b.clone().sub(a);
  const lenSq = ab.lengthSq();
  if (lenSq < 1e-6) return { dist: p.distanceTo(a), t: 0, closest: a.clone() };
  const t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / lenSq));
  const closest = a.clone().addScaledVector(ab, t);
  return { dist: p.distanceTo(closest), t, closest };
}

/** Exposes real live telemetry for debugging & automated Playwright gameplay verification */
function publishDebug(extra: Record<string, unknown> = {}) {
  const st = useGameStore.getState();
  (window as unknown as Record<string, unknown>).__CREASESTRIKE_DEBUG__ = {
    phase: st.phase,
    runs: st.score.runs,
    wickets: st.score.wickets,
    balls: st.score.balls,
    lastShotType: st.lastOutcome?.shotType ?? null,
    lastFeedback: st.lastOutcome?.feedback ?? null,
    lastContact: st.lastOutcome?.contact ?? false,
    lastDistance: st.lastOutcome?.distanceMeters ?? 0,
    ballPos: { x: +liveBallPos.x.toFixed(2), y: +liveBallPos.y.toFixed(2), z: +liveBallPos.z.toFixed(2) },
    batHandle: {
      x: +liveRigState.batHandleWorld.x.toFixed(2),
      y: +liveRigState.batHandleWorld.y.toFixed(2),
      z: +liveRigState.batHandleWorld.z.toFixed(2),
    },
    batToe: {
      x: +liveRigState.batToeWorld.x.toFixed(2),
      y: +liveRigState.batToeWorld.y.toFixed(2),
      z: +liveRigState.batToeWorld.z.toFixed(2),
    },
    bowlerHand: {
      x: +liveRigState.bowlerHandWorld.x.toFixed(2),
      y: +liveRigState.bowlerHandWorld.y.toFixed(2),
      z: +liveRigState.bowlerHandWorld.z.toFixed(2),
    },
    bonesFound: liveRigState.bonesFound,
    ...extra,
  };
}

const TRAIL_COUNT = 22;

function createLeatherBallTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // White limited-overs ball, matching the one in the bowler's hand
  ctx.fillStyle = '#e9e4d6';
  ctx.fillRect(0, 0, w, h);

  // Subtle leather sheen variation
  for (let i = 0; i < 3200; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(120,110,90,0.10)';
    ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }

  // Subtle gold embossed quarter band
  ctx.fillStyle = 'rgba(120, 100, 60, 0.45)';
  ctx.fillRect(w * 0.22, h * 0.2, 6, 42);
  ctx.fillRect(w * 0.72, h * 0.65, 6, 42);

  // Crisp double-stitched white cricket seam around equator
  const mid = h / 2;
  ctx.fillStyle = '#cfc8b6';
  ctx.fillRect(0, mid - 12, w, 24);
  for (let x = 0; x < w; x += 14) {
    ctx.fillStyle = '#6f6a5e';
    ctx.fillRect(x, mid - 9, 8, 3);
    ctx.fillRect(x + 3, mid - 3, 8, 2.5);
    ctx.fillRect(x + 3, mid + 1, 8, 2.5);
    ctx.fillRect(x, mid + 6, 8, 3);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function CricketBall() {
  const ballRef = useRef<THREE.Group>(null);
  const shadowRef = useRef<THREE.Mesh>(null);
  const pitchMarkerRef = useRef<THREE.Mesh>(null);
  const trailRef = useRef<THREE.InstancedMesh>(null);

  const hitPointsRef = useRef<Vec3[] | null>(null);
  const hitStartPerfRef = useRef(0);
  const lastDeliveryIdRef = useRef<string | null>(null);
  const lastOutcomeIdRef = useRef<number>(0);
  const bounceSoundPlayedRef = useRef(false);
  const trailHistoryRef = useRef<THREE.Vector3[]>([]);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const ballTex = useMemo(() => createLeatherBallTexture(), []);
  const showTrajectoryGuide = useGameStore((s) => s.settings.showTrajectoryGuide);

  useEffect(() => () => ballTex.dispose(), [ballTex]);

  useFrame((_state, delta) => {
    const store = useGameStore.getState();
    const { phase, currentDelivery, ballReleasedAt, lastOutcome } = store;
    const ball = ballRef.current;
    const shadow = shadowRef.current;
    const marker = pitchMarkerRef.current;
    const trail = trailRef.current;
    if (!ball || !shadow || !marker || !trail) return;

    if (currentDelivery && currentDelivery.id !== lastDeliveryIdRef.current) {
      lastDeliveryIdRef.current = currentDelivery.id;
      bounceSoundPlayedRef.current = false;
      hitPointsRef.current = null;
      trailHistoryRef.current = [];
    }

    if (phase === 'delivery' && currentDelivery && ballReleasedAt > 0) {
      const elapsedSec = (performance.now() - ballReleasedAt) / 1000;
      store.setBallElapsed(elapsedSec);
      const sample = sampleDeliveryPosition(currentDelivery, elapsedSec);

      if (sample.bounceJustOccurred && !bounceSoundPlayedRef.current) {
        bounceSoundPlayedRef.current = true;
        audioEngine.playBounce();
      }

      ball.visible = true;
      shadow.visible = true;
      liveBallVisible.current = true;

      ball.position.set(sample.pos.x, sample.pos.y, sample.pos.z);
      ball.rotation.x += delta * 28;
      ball.rotation.z += delta * (currentDelivery.swingAccelX * 14);
      liveBallPos.copy(ball.position);

      shadow.position.set(sample.pos.x, 0.025, sample.pos.z);
      shadow.scale.setScalar(Math.max(0.38, 1.2 - sample.pos.y * 0.2));

      if (showTrajectoryGuide && !sample.hasBounced) {
        marker.visible = true;
        marker.position.set(currentDelivery.bounceX, 0.024, currentDelivery.bounceZ);
      } else {
        marker.visible = false;
      }

      // Compute exact 3D distance between moving ball sphere and live bat blade segment
      const col = pointToSegmentDistance(liveBallPos, liveRigState.batHandleWorld, liveRigState.batToeWorld);
      publishDebug({
        batBallDist: +col.dist.toFixed(3),
        sweetSpotT: +col.t.toFixed(2),
        batSwingActive: liveRigState.batSwingActive,
      });

      trailHistoryRef.current.unshift(ball.position.clone());
      if (trailHistoryRef.current.length > TRAIL_COUNT) trailHistoryRef.current.pop();
      const mat = trail.material as THREE.MeshBasicMaterial;
      mat.color.set(currentDelivery.isNoBall ? '#fbbf24' : '#f8fafc');
      updateTrail(trail, trailHistoryRef.current, dummy, 0.62);
      return;
    }

    if (phase === 'ball_in_play' && lastOutcome && lastOutcome.contact) {
      marker.visible = false;
      if (lastOutcome.timestamp !== lastOutcomeIdRef.current) {
        lastOutcomeIdRef.current = lastOutcome.timestamp;
        const contactStart: Vec3 = {
          x: Math.max(-0.55, Math.min(0.65, liveBallPos.x)),
          y: Math.max(0.3, Math.min(1.6, liveBallPos.y)),
          z: PITCH.CONTACT_Z,
        };
        const sim = simulateHitTrajectory(contactStart, lastOutcome.exitVelocity);
        hitPointsRef.current = sim.points;
        hitStartPerfRef.current = performance.now();
        trailHistoryRef.current = [];
      }

      const pts = hitPointsRef.current;
      if (pts && pts.length > 1) {
        const elapsed = (performance.now() - hitStartPerfRef.current) / 1000;
        const idx = Math.min(pts.length - 1, Math.floor(elapsed * 60));
        const p = pts[idx];

        ball.visible = true;
        shadow.visible = p.y < 18;
        liveBallVisible.current = true;
        ball.position.set(p.x, p.y, p.z);
        ball.rotation.x -= delta * 34;
        liveBallPos.copy(ball.position);

        shadow.position.set(p.x, 0.025, p.z);
        shadow.scale.setScalar(Math.max(0.35, 1.3 - p.y * 0.05));

        trailHistoryRef.current.unshift(ball.position.clone());
        if (trailHistoryRef.current.length > TRAIL_COUNT) trailHistoryRef.current.pop();
        const mat = trail.material as THREE.MeshBasicMaterial;
        mat.color.set(lastOutcome.isSix ? '#fbbf24' : lastOutcome.isBoundary ? '#34d399' : '#f8fafc');
        updateTrail(trail, trailHistoryRef.current, dummy, lastOutcome.isSix ? 1.3 : 0.88);
        publishDebug({ ballInFlightIdx: idx, ballTotalPts: pts.length });
      }
      return;
    }

    // During the run-up the bowler model carries its own ball; only track where it is
    if (phase === 'runup') {
      ball.visible = false;
      shadow.visible = false;
      marker.visible = false;
      trail.visible = false;
      ball.position.copy(liveRigState.bowlerHandWorld);
      liveBallPos.copy(ball.position);
      publishDebug({ ballInBowlerHand: true });
      return;
    }

    // Subtle hero resting ball right next to striker off-stump on menu
    if (phase === 'menu') {
      ball.visible = true;
      shadow.visible = true;
      marker.visible = false;
      trail.visible = false;
      ball.position.set(0.18, PITCH.BALL_RADIUS, PITCH.STRIKER_STUMPS_Z - 0.14);
      ball.rotation.set(0.25, 0.6, 0.5);
      shadow.position.set(0.18, 0.022, PITCH.STRIKER_STUMPS_Z - 0.14);
      shadow.scale.setScalar(0.95);
      liveBallVisible.current = false;
      publishDebug();
      return;
    }

    ball.visible = false;
    shadow.visible = false;
    marker.visible = false;
    trail.visible = false;
    liveBallVisible.current = false;
    publishDebug();
  });

  return (
    <group>
      <group ref={ballRef} visible={false}>
        <mesh castShadow>
          <sphereGeometry args={[PITCH.BALL_RADIUS, 24, 24]} />
          <meshStandardMaterial map={ballTex} roughness={0.22} metalness={0.14} />
        </mesh>
      </group>

      <mesh ref={shadowRef} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <circleGeometry args={[0.12, 16]} />
        <meshBasicMaterial color="#0b1610" transparent opacity={0.42} depthWrite={false} />
      </mesh>

      <mesh ref={pitchMarkerRef} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <ringGeometry args={[0.13, 0.23, 24]} />
        <meshBasicMaterial color="#f59e0b" transparent opacity={0.86} depthWrite={false} />
      </mesh>

      <instancedMesh ref={trailRef} args={[undefined, undefined, TRAIL_COUNT]} visible={false} frustumCulled={false}>
        <sphereGeometry args={[PITCH.BALL_RADIUS * 0.85, 8, 8]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.42} depthWrite={false} />
      </instancedMesh>
    </group>
  );
}

function updateTrail(
  mesh: THREE.InstancedMesh,
  points: THREE.Vector3[],
  dummy: THREE.Object3D,
  scaleBoost: number,
) {
  mesh.visible = points.length > 1;
  if (!mesh.visible) return;
  for (let i = 0; i < TRAIL_COUNT; i++) {
    const pt = points[i];
    if (!pt) {
      dummy.scale.setScalar(0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      continue;
    }
    const factor = (1 - i / TRAIL_COUNT) * scaleBoost;
    dummy.position.copy(pt);
    dummy.scale.setScalar(Math.max(0.01, factor));
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
}
