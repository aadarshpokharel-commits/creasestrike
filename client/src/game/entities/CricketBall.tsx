import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PITCH, batPose } from '@creasestrike/shared';
import { useGameStore } from '../../stores/gameStore';
import { liveMatch } from '../match/liveMatch';
import { liveRigState } from './RiggedCricketer';

export const liveBallPos = new THREE.Vector3(0.35, 1.8, -18.8);
export const liveBallVisible = { current: false };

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

  const lastDeliveryIdRef = useRef<string | null>(null);
  const trailHistoryRef = useRef<THREE.Vector3[]>([]);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const ballTex = useMemo(() => createLeatherBallTexture(), []);
  const showTrajectoryGuide = useGameStore((s) => s.settings.showTrajectoryGuide);

  useEffect(() => () => ballTex.dispose(), [ballTex]);

  useFrame((_state, delta) => {
    const store = useGameStore.getState();
    const { phase, currentDelivery, lastOutcome } = store;
    const ball = ballRef.current;
    const shadow = shadowRef.current;
    const marker = pitchMarkerRef.current;
    const trail = trailRef.current;
    if (!ball || !shadow || !marker || !trail) return;
    liveMatch.ballObject = ball;

    const match = liveMatch.ball;
    const live = phase === 'delivery' || phase === 'ball_in_play' || phase === 'outcome' || phase === 'paused';
    if (match && currentDelivery && live) {
      if (currentDelivery.id !== lastDeliveryIdRef.current) {
        lastDeliveryIdRef.current = currentDelivery.id;
        trailHistoryRef.current = [];
      }
      // The simulation owns the ball; this only draws it
      const { pos, bounces } = match.ball;
      const x = pos.x * liveMatch.side;
      const holder = match.holder >= 0 ? match.fielders[match.holder] : null;
      // A fielder's model holds the ball in its hands; the bowler takes it in his, and the keeper still uses a placeholder
      if (holder?.role === 'keeper') ball.position.set(holder.x * liveMatch.side, 0.9, holder.z);
      else if (holder?.role === 'bowler') ball.position.lerp(liveRigState.bowlerHandWorld, 1 - Math.exp(-(phase === 'paused' ? 0 : delta) * 14));
      else if (holder && liveMatch.carriedAt) ball.position.set(liveMatch.carriedAt.x, liveMatch.carriedAt.y, liveMatch.carriedAt.z);
      else ball.position.set(x, pos.y, pos.z);
      ball.visible = true;
      liveBallVisible.current = true;
      liveBallPos.copy(ball.position);
      if (phase !== 'paused' && !holder) {
        ball.rotation.x += delta * (match.contact ? -34 : 28);
        ball.rotation.z += delta * currentDelivery.swingAccelX * 14;
        trailHistoryRef.current.unshift(ball.position.clone());
        if (trailHistoryRef.current.length > TRAIL_COUNT) trailHistoryRef.current.pop();
      }
      shadow.visible = ball.position.y < 18;
      shadow.position.set(ball.position.x, 0.025, ball.position.z);
      shadow.scale.setScalar(Math.max(0.35, 1.25 - ball.position.y * 0.08));
      marker.visible = showTrajectoryGuide && bounces === 0 && !match.contact;
      if (marker.visible) marker.position.set(currentDelivery.bounceX * liveMatch.side, 0.024, currentDelivery.bounceZ);
      (trail.material as THREE.MeshBasicMaterial).color.set(lastOutcome?.isSix ? '#fbbf24' : lastOutcome?.isBoundary ? '#34d399' : '#f8fafc');
      if (holder) trail.visible = false;
      else updateTrail(trail, trailHistoryRef.current, dummy, match.contact ? 0.88 : 0.62);
      const sweet = match.swing ? batPose(match.swing, match.time).sweet : null;
      publishDebug({
        ballTime: +match.time.toFixed(3),
        contact: match.contact ? { ...match.contact.pos, edge: match.contact.edge } : null,
        batSweet: sweet,
        running: match.runs, dead: match.dead,
        frontFoot: liveMatch.frontFoot, heelZ: liveMatch.heelZ, noBall: currentDelivery.isNoBall,
      });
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
