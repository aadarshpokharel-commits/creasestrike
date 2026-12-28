import { useRef } from 'react';
import { PITCH } from '@creasestrike/shared';
import { useGameStore } from '../../stores/gameStore';
import { liveRigState } from '../entities/liveRigState';
import { Bowler3D, preloadBowler } from './Bowler3D';
import type { BowlerController } from './BowlerController';
import { BOWLER_CONFIG } from './bowlerConfig';
import { notifyRelease } from './releaseSignal';

/** Point the ball should leave the hand over: over the wicket, front foot behind the popping crease. */
const RELEASE = { x: 0.34, z: PITCH.BOWLER_CREASE_Z - 0.15 };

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
        c.bowl(RELEASE);
      } else if (phase === 'ready' || phase === 'menu' || phase === 'connecting') {
        c.place(...c.markFor(RELEASE));
        c.setBallVisible(true);
        c.play('idle', { fade: 0 });
      }
    }
    // a caught ball is still travelling, so give it a moment longer than a bowled one
    const reactAt = phase === 'ball_in_play' ? 1.2 : 0.6;
    if ((phase === 'outcome' || phase === 'ball_in_play') && lastOutcome?.isWicket && !celebratedRef.current && (c.clip !== 'follow_through' || c.time > reactAt)) {
      celebratedRef.current = true;
      c.play('celebrate', { fade: 0.3 });
    }
    // walk back once the action (or the celebration) has finished
    const settled = (c.clip === 'follow_through' && c.time >= 1.73) || (c.clip === 'celebrate' && c.time >= 2.59);
    if (settled && phase !== 'game_over') c.play('return', { speed: BOWLER_CONFIG.returnRate });
    c.ballWorld(liveRigState.bowlerHandWorld);
  };

  return <Bowler3D onFrame={drive} onBallRelease={notifyRelease} />;
}

preloadBowler();
