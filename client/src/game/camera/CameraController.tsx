import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useGameStore } from '../../stores/gameStore';
import { liveBallPos, liveBallVisible } from '../entities/CricketBall';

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

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const { phase, lastOutcome, activeSwing, settings } = useGameStore.getState();
    const sens = settings.cameraSensitivity;
    const t = state.clock.elapsedTime;

    if (phase === 'menu' || phase === 'connecting') {
      // Wide majestic first-person stadium vista from right at the batting crease!
      const sway = Math.sin(t * 0.18) * 1.4 * sens;
      targetPos.current.set(sway, 2.05 + Math.sin(t * 0.26) * 0.12, 10.2);
      targetLook.current.set(0, 2.0, -24);
    } else if (phase === 'ball_in_play' && liveBallVisible.current && lastOutcome?.contact) {
      // First-person head-turn tracking the struck cricket ball cleanly across the oval (no orbiting behind player!)
      targetPos.current.set(0.0, 1.72, 9.05);
      const lx = THREE.MathUtils.clamp(liveBallPos.x * 0.72 * sens, -34, 34);
      const ly = THREE.MathUtils.clamp(1.25 + liveBallPos.y * 0.55, 0.9, 18);
      const lz = Math.min(-8, liveBallPos.z * 0.85);
      targetLook.current.set(lx, ly, lz);
    } else if (phase === 'delivery') {
      // Locked razor-sharp eye-height batting gaze subtly tracking the incoming ball!
      const trackX = liveBallVisible.current ? THREE.MathUtils.clamp(liveBallPos.x * 0.18, -0.35, 0.35) : 0;
      const trackY = liveBallVisible.current ? THREE.MathUtils.clamp(1.18 + liveBallPos.y * 0.08, 1.0, 1.45) : 1.22;
      targetPos.current.set(0.0, 1.66, 9.05);
      targetLook.current.set(trackX, trackY, -12.0);
    } else if (phase === 'outcome' && lastOutcome?.isWicket) {
      // Subtle shocked look toward stumps/bowler celebrating!
      targetPos.current.set(0.0, 1.56, 9.15);
      targetLook.current.set(0.0, 1.15, -10.5);
    } else {
      // Natural standing eye height at the batting crease looking straight at the bowler
      const microBreath = Math.sin(t * 2.1) * 0.012;
      targetPos.current.set(0.0, 1.66 + microBreath, 9.15);
      targetLook.current.set(0.0, 1.26, -14.0);
    }

    // Subtle crisp head-kick during active bat swing for kinetic impact feel!
    if (activeSwing) {
      const elapsed = (performance.now() - activeSwing.triggeredAt) / 1000;
      if (elapsed < 0.35) {
        const kick = Math.sin((elapsed / 0.35) * Math.PI) * 0.09 * sens;
        targetLook.current.x += Math.sin((activeSwing.event.angleDeg * Math.PI) / 180) * kick * 8;
        targetPos.current.z -= kick * 0.45;
      }
    }

    const damp = (phase === 'ball_in_play' ? 5.2 : 4.2) * Math.max(0.5, sens);
    camera.position.lerp(targetPos.current, 1 - Math.exp(-damp * dt));
    currentLook.current.lerp(targetLook.current, 1 - Math.exp(-damp * dt));
    camera.lookAt(currentLook.current);
  });

  return null;
}
