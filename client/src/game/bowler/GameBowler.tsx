import { useRef } from 'react';
import * as THREE from 'three';
import { PITCH } from '@creasestrike/shared';
import { useGameStore } from '../../stores/gameStore';
import { liveRigState } from '../entities/liveRigState';
import { Bowler3D, preloadBowler } from './Bowler3D';
import type { BowlerController } from './BowlerController';
import { BOWLER_CONFIG } from './bowlerConfig';
import { notifyRelease } from './releaseSignal';
import { liveMatch } from '../match/liveMatch';

/** Point the ball should leave the hand over: over the wicket, front foot behind the popping crease. */
const RELEASE = { x: 0.34, z: PITCH.BOWLER_CREASE_Z - 0.15 };
/** With the ball released there, the back of the front heel is this far down the pitch from the ball. */
const HEEL_BEHIND_BALL = 0.135;
/** The ankle bone sits this far in front of the back of the heel. */
const HEEL_BEHIND_ANKLE = 0.06;

/** Connects the bowler to match state. The match decides nothing here: it is told when the ball leaves the hand. */
export function GameBowler() {
  const phaseRef = useRef('');
  const celebratedRef = useRef(false);

  const drive = (c: BowlerController) => {
    const { phase, lastOutcome } = useGameStore.getState();
    c.speed = phase === 'paused' ? 0 : 1;
    if (phase === 'paused') return;
    const prev = phaseRef.current;

    if (phase !== prev) {
      phaseRef.current = phase;
      if (phase === 'runup') {
        celebratedRef.current = false;
        c.bowl({ x: RELEASE.x, z: PITCH.BOWLER_CREASE_Z + liveMatch.frontFoot + HEEL_BEHIND_BALL });
      } else if (phase === 'ready' || phase === 'menu' || phase === 'connecting') {
        c.place(...c.markFor(RELEASE));
        c.setBallVisible(true);
        c.play('idle', { fade: 0 });
      }
    }
    if (phase === 'outcome' && lastOutcome?.isWicket && !celebratedRef.current && (c.clip !== 'follow_through' || c.time > 0.6)) {
      celebratedRef.current = true;
      c.play('celebrate', { fade: 0.3 });
    }
    // walk back once the action (or the celebration) has finished
    const settled = (c.clip === 'follow_through' && c.time >= 1.73) || (c.clip === 'celebrate' && c.time >= 2.59);
    if (settled && phase !== 'game_over') c.play('return', { speed: BOWLER_CONFIG.returnRate });
    c.ballWorld(liveRigState.bowlerHandWorld);
  };

  const controllerRef = useRef<BowlerController>(null);
  const ankle = useRef(new THREE.Vector3());
  return (
    <Bowler3D
      ref={controllerRef}
      onFrame={drive}
      onBallRelease={(e) => {
        const foot = controllerRef.current?.root.getObjectByName('foot_l');
        liveMatch.heelZ = foot ? foot.getWorldPosition(ankle.current).z - HEEL_BEHIND_ANKLE : null;
        notifyRelease(e);
      }}
    />
  );
}

preloadBowler();
