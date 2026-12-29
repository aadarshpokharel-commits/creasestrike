import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useGameStore } from '../../stores/gameStore';
import { liveBallPos, liveBallVisible } from '../entities/CricketBall';
import { liveMatch } from '../match/liveMatch';
import { UMPIRE_MARK, planSignals } from '../umpire/umpireConfig';

const FOV = 56;
/** Attention on the umpire, 21 m away: close enough to read his signal, wide enough to keep the bowler in view. */
const SIGNAL_FOV = 17;
/** Following the ball into the deep: keep about this many metres in view, top to bottom, so the fielding can be seen. */
const PLAY_VIEW = 13;
const PLAY_FOV = 13;

/**
 * TRUE FIRST-PERSON BATTING CAMERA.
 * Represents the player's eyes standing right at the striker's popping crease (y = 1.66m eye height)
 * facing straight down the sandy-clay pitch toward the bowler, sightscreen, and towering stadium!
 * Never shows a third-person batsman from behind.
 */
export function CameraController() {
  const { camera } = useThree();
  const targetPos = useRef(new THREE.Vector3(0.0, 1.66, 9.15));
  const targetLook = useRef(new THREE.Vector3(0.0, 1.28, -14.0));
  const currentLook = useRef(new THREE.Vector3(0.0, 1.28, -14.0));

  const bowledFor = useRef(0);
  const deadFor = useRef(0);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const { phase, lastOutcome, activeSwing, settings, score } = useGameStore.getState();
    const sens = settings.cameraSensitivity;
    const t = state.clock.elapsedTime;
    if (phase === 'paused') return;

    // Once the ball is dead, the batter looks to the umpire for the signal
    deadFor.current = phase === 'outcome' ? deadFor.current + dt : 0;
    const plan = phase === 'outcome' && lastOutcome ? planSignals(lastOutcome, score.balls) : null;
    const watching = !!plan?.signals.length && deadFor.current >= plan.delay;
    liveMatch.watchingUmpire = watching;

    // Bowled: turn round and look at the stumps
    bowledFor.current = phase === 'outcome' && lastOutcome?.wicketType === 'bowled' ? bowledFor.current + dt : 0;
    const lookingBack = bowledFor.current > 0.12 && !watching;
    let wanted = watching ? SIGNAL_FOV : FOV;
    const turned = lookingBack !== liveMatch.lookingBack;
    liveMatch.lookingBack = lookingBack;

    if (phase === 'menu' || phase === 'connecting') {
      // Wide majestic first-person stadium vista from right at the batting crease!
      const sway = Math.sin(t * 0.18) * 1.4 * sens;
      targetPos.current.set(sway, 2.05 + Math.sin(t * 0.26) * 0.12, 10.2);
      targetLook.current.set(0, 2.0, -24);
    } else if (watching) {
      targetPos.current.set(0.0, 1.66, 9.45);
      targetLook.current.set(UMPIRE_MARK.x, 1.3, UMPIRE_MARK.z);
    } else if ((phase === 'ball_in_play' || (phase === 'outcome' && lastOutcome?.wicketType !== 'bowled')) && liveBallVisible.current && liveMatch.ball?.contact) {
      // First-person head-turn tracking the struck cricket ball cleanly across the oval (no orbiting behind player!)
      targetPos.current.set(0.0, 1.72, 9.45);
      // Turn the head after the ball: as far as square of the wicket, never right round
      const dx = liveBallPos.x;
      const dz = liveBallPos.z - 9.45;
      let bearing = Math.atan2(dx, -dz);
      const away = Math.max(6, Math.hypot(dx, dz));
      const pitch = THREE.MathUtils.clamp(Math.atan2(liveBallPos.y - (away > 18 ? 0.9 : 1.72), away), -0.22, 0.6);
      wanted = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(PLAY_VIEW / 2 / away)), PLAY_FOV, FOV);
      // Out in the field, frame the ball together with the man going for it
      const { holder, field } = liveMatch.ball;
      const chaser = field.fielders[holder >= 0 ? holder : field.assigned];
      if (away > 14 && chaser?.role === 'field') {
        const to = Math.atan2(chaser.x * liveMatch.side, 9.45 - chaser.z);
        const gap = Math.atan2(Math.sin(to - bearing), Math.cos(to - bearing));
        if (Math.abs(gap) < 0.7) {
          bearing += gap / 2;
          const across = Math.tan(Math.abs(gap) / 2 + 0.05) / (camera as THREE.PerspectiveCamera).aspect;
          wanted = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(across)), wanted, FOV);
        }
      }
      const yaw = THREE.MathUtils.clamp(bearing, -1.75, 1.75);
      targetLook.current.set(Math.sin(yaw) * 20, 1.72 + Math.tan(pitch) * 20, 9.45 - Math.cos(yaw) * 20);
    } else if (phase === 'delivery') {
      // Locked razor-sharp eye-height batting gaze subtly tracking the incoming ball!
      // Eyes follow the ball down onto the bat, then come back up once it has gone past
      targetPos.current.set(0.0, 1.66, 9.45);
      const z = liveBallPos.z;
      const follow = z < 8.6 ? THREE.MathUtils.smoothstep(z, -3, 5) * 0.85 : 0;
      const pitch = Math.atan2(liveBallPos.y - 1.66, Math.max(0.7, 9.45 - z)) * follow - 0.02 * (1 - follow);
      const yaw = THREE.MathUtils.clamp(Math.atan2(liveBallPos.x, Math.max(1.5, 9.45 - z)), -0.4, 0.4) * follow;
      targetLook.current.set(Math.sin(yaw) * 20, 1.66 + Math.tan(pitch) * 20, 9.45 - Math.cos(yaw) * 20);
    } else if (lookingBack) {
      targetPos.current.set(0.35, 1.62, 8.1);
      targetLook.current.set(0, 0.62, 10.6);
    } else if (phase === 'outcome' && lastOutcome?.isWicket) {
      // Subtle shocked look toward stumps/bowler celebrating!
      targetPos.current.set(0.0, 1.6, 9.45);
      targetLook.current.set(0.0, 1.15, -10.5);
    } else {
      // Natural standing eye height at the batting crease looking straight at the bowler
      const microBreath = Math.sin(t * 2.1) * 0.012;
      targetPos.current.set(0.0, 1.66 + microBreath, 9.45);
      targetLook.current.set(0.0, 1.26, -14.0);
    }

    // Subtle crisp head-kick during active bat swing for kinetic impact feel!
    if (activeSwing) {
      const elapsed = (performance.now() - activeSwing.triggeredAt) / 1000;
      if (elapsed < 0.35) {
        const kick = Math.sin((elapsed / 0.35) * Math.PI) * 0.09 * sens;
        targetLook.current.x += Math.sin((activeSwing.event.angleDeg * Math.PI) / 180) * (activeSwing.event.source === 'motion' || activeSwing.event.source === 'touch' ? 1 : liveMatch.side) * kick * 8;
        targetPos.current.z -= kick * 0.45;
      }
    }

    if (turned) {
      // the view swings through half a circle, so cut to it
      camera.position.copy(targetPos.current);
      currentLook.current.copy(targetLook.current);
    }
    const damp = (phase === 'delivery' ? 18 : phase === 'ball_in_play' ? 6 : 4.2) * Math.max(0.5, sens);
    camera.position.lerp(targetPos.current, 1 - Math.exp(-damp * dt));
    currentLook.current.lerp(targetLook.current, 1 - Math.exp(-damp * dt));
    camera.lookAt(currentLook.current);

    const lens = camera as THREE.PerspectiveCamera;
    const fov = THREE.MathUtils.lerp(lens.fov, wanted, 1 - Math.exp(-(watching ? 6 : wanted < FOV ? 4.5 : 9) * dt));
    liveMatch.drawnIn = fov < 44;
    if (Math.abs(fov - lens.fov) > 0.01) {
      lens.fov = fov;
      lens.updateProjectionMatrix();
    }
  });

  return null;
}
