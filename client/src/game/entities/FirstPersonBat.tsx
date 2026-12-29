import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { batPose, type StrokeKind, type SwingEvent } from '@creasestrike/shared';
import { useGameStore } from '../../stores/gameStore';
import { liveMatch } from '../match/liveMatch';
import { liveRigState } from './liveRigState';

export const BAT_MODEL_URL = '/models/bat/bat.glb';

/** Drawn a little small at rest so it does not fill the view; full size when it meets the ball. */
const REST_SCALE = 0.68;
/** Middle of the grip, up the handle from the sweet spot. The model's origin is the sweet spot. */
const GRIP_Y = 0.525;

/** Wrists and forearm directions for a right-hander, as printed by tools/bat/build.py. */
const HANDS = [
  { wrist: new THREE.Vector3(-0.0482, 0.4875, 0.1005), shoulder: new THREE.Vector3(0.27, -0.42, 0.06) },
  { wrist: new THREE.Vector3(0.0482, 0.5955, 0.1005), shoulder: new THREE.Vector3(-0.17, -0.46, 0.02) },
] as const;
const FORE = 0.27;
const UPPER = 0.3;

interface Pose {
  /** Middle of the grip, in camera space, for a right-hander. */
  hands: [number, number, number];
  /** Direction from the hands to the toe. */
  toe: [number, number, number];
  /** Direction the back of the bat faces. */
  back: [number, number, number];
}

/** Ready stance: bat raised, back of the blade to the player. */
const REST: Pose = { hands: [0.27, -0.33, -0.66], toe: [0.3, 0.95, -0.04], back: [-0.38, 0.05, 0.92] };

/** Where each stroke ends up, once the ball has gone. */
const FINISH: Record<StrokeKind, Pose> = {
  drive: { hands: [-0.1, -0.1, -0.6], toe: [-0.42, 0.9, 0.12], back: [0.35, 0.05, 0.93] },
  pull: { hands: [-0.3, -0.16, -0.58], toe: [-0.72, 0.62, 0.3], back: [0.5, 0.2, 0.84] },
  cut: { hands: [0.24, -0.14, -0.6], toe: [0.7, 0.68, 0.2], back: [-0.5, 0.2, 0.84] },
  block: { hands: [0.06, -0.2, -0.66], toe: [0.05, -0.97, -0.2], back: [0, -0.2, 0.98] },
  sweep: { hands: [-0.28, -0.26, -0.58], toe: [-0.8, 0.42, 0.3], back: [0.5, 0.3, 0.8] },
};

/** Positions from the phone older than this mean it has stopped sending, ms. */
const PHONE_FRESH = 900;

/** A practice swish in the run-up has no ball to meet, so these are only poses for the player to see. */
function swishPose({ direction, angleDeg, elevationDeg, intensity }: SwingEvent): Pose {
  if (direction === 'down' || intensity < 0.28) return { hands: [0.04, -0.12, -0.72], toe: [0, -0.97, 0.12], back: [0, 0.12, 1] };
  if (direction === 'pull' || angleDeg < -22) return { hands: [-0.12, -0.16, -0.62], toe: [-0.88, 0.12, -0.45], back: [0.45, 0.1, -0.88] };
  if (direction === 'cut' || direction === 'late_cut') return { hands: [0.2, -0.14, -0.62], toe: [0.9, -0.05, -0.42], back: [-0.42, 0.2, 0.88] };
  if (direction === 'up' || elevationDeg > 28) return { hands: [-0.08, 0.02, -0.66], toe: [-0.3, 0.72, -0.62], back: [0.1, -0.68, -0.7] };
  return { hands: [0.02, -0.06, -0.7], toe: [Math.sin((angleDeg * Math.PI) / 180) * 0.6, 0.1, -0.95], back: [0, -1, -0.1] };
}

/**
 * The player's bat, gloves and sleeves, seen from the player's own eyes.
 * During a stroke the blade is placed exactly where the simulation has it, so what is seen is what meets the ball.
 */
export function FirstPersonBat() {
  const { camera } = useThree();
  const { nodes } = useGLTF(BAT_MODEL_URL);
  const handedness = useGameStore((s) => s.settings.handedness);
  const sign = handedness === 'right' ? 1 : -1;

  const rootRef = useRef<THREE.Group>(null);
  const batRef = useRef<THREE.Group>(null);
  const foreRefs = useRef<(THREE.Object3D | null)[]>([]);
  const upperRefs = useRef<(THREE.Object3D | null)[]>([]);

  const parts = useMemo(() => {
    const copy = (name: string, shadow: boolean) => {
      const o = nodes[name].clone(true);
      o.position.set(0, 0, 0);
      o.quaternion.identity();
      o.traverse((m) => {
        m.castShadow = shadow;
        m.frustumCulled = false;
        const map = ((m as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined)?.map;
        if (map) map.anisotropy = 8;
      });
      return o;
    };
    return {
      bat: copy('Bat', true),
      gloves: copy('Gloves', true),
      fore: [copy('SleeveFore', false), copy('SleeveFore', false)],
      upper: [copy('SleeveUpper', false), copy('SleeveUpper', false)],
    };
  }, [nodes]);

  const v = useMemo(
    () => ({
      x: new THREE.Vector3(), y: new THREE.Vector3(), z: new THREE.Vector3(), pos: new THREE.Vector3(),
      m: new THREE.Matrix4(), q: new THREE.Quaternion(), inv: new THREE.Quaternion(), swish: new THREE.Quaternion(), swishPos: new THREE.Vector3(),
      wrist: new THREE.Vector3(), shoulder: new THREE.Vector3(), near: new THREE.Vector3(), elbow: new THREE.Vector3(), pole: new THREE.Vector3(), d: new THREE.Vector3(),
    }),
    [],
  );
  /** The phone's bat, eased between the thirty positions a second it sends. */
  const phone = useMemo(() => ({ q: new THREE.Quaternion(), pos: new THREE.Vector3(), target: new THREE.Quaternion(), to: new THREE.Vector3(), t: new THREE.Vector3(), on: 0 }), []);
  const forward = useMemo(() => new THREE.Vector3(0, 0, 1), []);

  useEffect(() => () => void (liveRigState.batSwingActive = false), []);

  useFrame((state, delta) => {
    const root = rootRef.current;
    const bat = batRef.current;
    if (!root || !bat) return;
    const { phase, activeSwing } = useGameStore.getState();
    const menu = phase === 'menu' || phase === 'connecting';
    root.visible = !menu && !liveMatch.lookingBack && !liveMatch.watchingUmpire && !liveMatch.drawnIn;
    if (menu) return;

    root.position.copy(camera.position);
    root.quaternion.copy(camera.quaternion);

    const setPose = (p: Pose, outQ: THREE.Quaternion, outP: THREE.Vector3) => {
      v.y.set(-p.toe[0] * sign, -p.toe[1], -p.toe[2]).normalize();
      v.z.set(p.back[0] * sign, p.back[1], p.back[2]);
      v.z.addScaledVector(v.y, -v.z.dot(v.y)).normalize();
      v.x.crossVectors(v.y, v.z);
      outQ.setFromRotationMatrix(v.m.makeBasis(v.x, v.y, v.z));
      outP.set(p.hands[0] * sign, p.hands[1], p.hands[2]).addScaledVector(v.y, -GRIP_Y * REST_SCALE);
    };

    const t = state.clock.elapsedTime;
    setPose(REST, bat.quaternion, bat.position);
    bat.position.y += Math.sin(t * 2.1) * 0.005;
    if (phase === 'runup' || phase === 'delivery') {
      // small lifts of the bat as the bowler comes in
      const lift = Math.max(0, Math.sin(t * 5.2));
      bat.position.y += lift * 0.014;
      bat.quaternion.premultiply(v.q.setFromAxisAngle(v.d.set(1, 0, 0), lift * 0.07));
    }

    // A paired phone holds the bat: show it where the player is really holding it
    const sent = liveMatch.phoneBat;
    const fresh = sent !== null && performance.now() - sent.at < PHONE_FRESH;
    if (sent && (fresh || phone.on > 0)) {
      const [tx, ty, tz, fx, fy, fz] = sent.p;
      // Seen from the eyes, a bat held right back would fill the view, so its backward lean is drawn in
      phone.t.set(tx, ty, tz > 0 ? tz * 0.4 : tz).normalize();
      v.y.copy(phone.t).negate();
      v.z.set(-fx, -fy, -fz);
      v.z.addScaledVector(v.y, -v.z.dot(v.y)).normalize();
      v.x.crossVectors(v.y, v.z);
      phone.target.setFromRotationMatrix(v.m.makeBasis(v.x, v.y, v.z));
      phone.to.set(0.14 * sign + phone.t.x * 0.1, -0.32 + 0.07 * phone.t.y, -0.64 + Math.min(0, phone.t.z) * 0.08).addScaledVector(v.y, -GRIP_Y * REST_SCALE);
      const ease = phone.on === 0 ? 1 : 1 - Math.exp(-delta / 0.022);
      phone.q.slerp(phone.target, ease);
      phone.pos.lerp(phone.to, ease);
      phone.on = THREE.MathUtils.clamp(phone.on + (fresh ? delta : -delta) / 0.25, 0.001, 1);
      if (!fresh && phone.on <= 0.001) phone.on = 0;
      // One hanging straight down would be out of sight, so the ready position stands in until it is lifted
      const seen = phone.on * (1 - 0.88 * THREE.MathUtils.smoothstep(-v.near.set(0, -1, 0).applyQuaternion(phone.q).y, 0.72, 0.96));
      bat.position.lerp(phone.pos, seen);
      bat.quaternion.slerp(phone.q, seen);
    }

    let swingActive = false;
    let swingProg = 0;
    let scale = REST_SCALE;
    const plan = liveMatch.ball?.swing ?? null;

    if (activeSwing && !plan && !fresh) {
      const p = (performance.now() - activeSwing.triggeredAt) / 620;
      if (p < 1) {
        const w = THREE.MathUtils.smoothstep(p, 0, 0.3) * (1 - THREE.MathUtils.smoothstep(p, 0.5, 1));
        swingProg = p;
        swingActive = w > 0.5;
        setPose(swishPose(activeSwing.event), v.swish, v.swishPos);
        bat.position.lerp(v.swishPos, w);
        bat.quaternion.slerp(v.swish, w);
      }
    }

    if (plan && liveMatch.ball) {
      const now = liveMatch.ball.time;
      // A phone's bat is already on its way, so it needs less time to join the line of the ball
      const into = THREE.MathUtils.smoothstep(now, plan.pressedAt, Math.max(plan.pressedAt + 0.02, plan.hitAt - 0.035));
      // The ball has left the bat well before this lets go of the simulated position
      const outOf = THREE.MathUtils.smoothstep(now, plan.hitAt + 0.06, plan.hitAt + 0.24);
      const w = into * (1 - outOf);
      const finish = outOf * (1 - THREE.MathUtils.smoothstep(now, plan.hitAt + 0.5, plan.hitAt + 1.05));
      if (!fresh && (finish > 0 || outOf > 0)) {
        setPose(FINISH[plan.kind], v.swish, v.swishPos);
        const held = outOf < 1 ? 1 : finish;
        bat.position.lerp(v.swishPos, held);
        bat.quaternion.slerp(v.swish, held);
      }
      swingActive = w > 0.5;
      swingProg = w;
      if (w > 0) {
        const pose = batPose(plan, now);
        const side = liveMatch.side;
        v.y.set(-pose.toToe.x * side, -pose.toToe.y, -pose.toToe.z);
        v.z.set(-pose.face.x * side, -pose.face.y, -pose.face.z);
        v.x.crossVectors(v.y, v.z);
        v.q.setFromRotationMatrix(v.m.makeBasis(v.x, v.y, v.z));
        // express it relative to the camera, which the group follows
        v.inv.copy(root.quaternion).invert();
        v.pos.set(pose.sweet.x * side, pose.sweet.y, pose.sweet.z).sub(root.position).applyQuaternion(v.inv);
        v.q.premultiply(v.inv);
        bat.position.lerp(v.pos, w);
        bat.quaternion.slerp(v.q, w);
        scale = REST_SCALE + (1 - REST_SCALE) * w;
      }
    }
    bat.scale.setScalar(scale);

    // Arms: the hands are fixed to the handle, so solve each elbow between the wrist and the shoulder
    HANDS.forEach((h, i) => {
      const fore = foreRefs.current[i];
      const upper = upperRefs.current[i];
      if (!fore || !upper) return;
      v.wrist.set(h.wrist.x * sign, h.wrist.y, h.wrist.z).multiplyScalar(scale).applyQuaternion(bat.quaternion).add(bat.position);
      v.shoulder.set(h.shoulder.x * sign, h.shoulder.y, h.shoulder.z);
      const a = FORE * scale;
      const b = UPPER * scale;
      // Reaching for the ball, the batter leans over it: the arm then drops from the hands to a shoulder below the view
      const lean = THREE.MathUtils.smoothstep(v.wrist.distanceTo(v.shoulder), (a + b) * 0.95, (a + b) * 1.35);
      if (lean > 0) {
        v.d.set((i === 0 ? 0.3 : -0.3) * sign, -0.86, 0.4).normalize();
        const clear = (v.wrist.y - 0.62 * v.wrist.z + 0.12) / (-v.d.y + 0.62 * v.d.z);
        v.near.copy(v.wrist).addScaledVector(v.d, THREE.MathUtils.clamp(clear, (a + b) * 0.93, (a + b) * 2.4));
        v.shoulder.lerp(v.near, lean);
      }
      v.d.subVectors(v.wrist, v.shoulder);
      const far = v.d.length();
      const reach = THREE.MathUtils.clamp(far, Math.abs(a - b) + 0.02, (a + b) * 0.97);
      v.d.divideScalar(far);
      v.near.copy(v.wrist).addScaledVector(v.d, -reach);
      const along = (a * a - b * b + reach * reach) / (2 * reach);
      const out = Math.sqrt(Math.max(0, a * a - along * along));
      v.pole.set((i === 0 ? 0.75 : -0.75) * sign, -1, 0.1);
      v.pole.addScaledVector(v.d, -v.pole.dot(v.d)).normalize();
      v.elbow.copy(v.wrist).addScaledVector(v.d, -along).addScaledVector(v.pole, out);
      fore.position.copy(v.wrist);
      fore.quaternion.setFromUnitVectors(forward, v.d.subVectors(v.elbow, v.wrist).normalize());
      fore.scale.set(scale * 0.84, scale * 0.84, scale);
      upper.position.copy(v.elbow);
      v.d.subVectors(v.shoulder, v.elbow);
      const length = v.d.length();
      upper.quaternion.setFromUnitVectors(forward, v.d.divideScalar(length));
      upper.scale.set(scale * 0.84, scale * 0.84, Math.max(scale, length / UPPER));
    });

    root.updateMatrixWorld(true);
    liveRigState.batHandleWorld.set(0, 0.34, 0).applyMatrix4(bat.matrixWorld);
    liveRigState.batToeWorld.set(0, -0.22, 0).applyMatrix4(bat.matrixWorld);
    liveRigState.batFaceNormal.set(0, 0, -1).transformDirection(bat.matrixWorld);
    liveRigState.batSwingActive = swingActive;
    liveRigState.batSwingProgress = swingProg;
  });

  return (
    <group ref={rootRef}>
      <group ref={batRef}>
        <primitive object={parts.bat} />
        <group scale={[sign, 1, 1]}>
          <primitive object={parts.gloves} />
        </group>
      </group>
      {[0, 1].map((i) => (
        <group key={i}>
          <group ref={(o) => void (foreRefs.current[i] = o)}><primitive object={parts.fore[i]} /></group>
          <group ref={(o) => void (upperRefs.current[i] = o)}><primitive object={parts.upper[i]} /></group>
        </group>
      ))}
    </group>
  );
}

useGLTF.preload(BAT_MODEL_URL);
