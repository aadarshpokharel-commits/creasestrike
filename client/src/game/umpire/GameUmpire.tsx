import { useRef } from 'react';
import { useGameStore } from '../../stores/gameStore';
import { Umpire3D, preloadUmpire } from './Umpire3D';
import type { UmpireController } from './UmpireController';
import { UMPIRE_MARK, planSignals } from './umpireConfig';

/** He walks this far to his mark before the first ball. */
const WALK_IN = 1.4;

/** Connects the umpire to match state: he signals what the finished ball actually was. */
export function GameUmpire() {
  const phaseRef = useRef('');
  const sinceDead = useRef(0);
  const signalled = useRef(false);

  const drive = (c: UmpireController, delta: number) => {
    const { phase, lastOutcome, score } = useGameStore.getState();
    c.speed = phase === 'paused' ? 0 : 1;
    if (phase === 'paused') return;
    const prev = phaseRef.current;
    if (phase !== prev) {
      phaseRef.current = phase;
      sinceDead.current = 0;
      signalled.current = false;
      const idleScreen = prev === '' || prev === 'menu' || prev === 'connecting' || prev === 'game_over';
      if (phase === 'ready' && idleScreen) {
        c.place(UMPIRE_MARK.x, UMPIRE_MARK.z - WALK_IN);
        c.walkTo(UMPIRE_MARK.x, UMPIRE_MARK.z);
      } else if (idleScreen) {
        c.place(UMPIRE_MARK.x, UMPIRE_MARK.z);
      }
    }
    if (phase !== 'outcome' || !lastOutcome || signalled.current) return;
    const { signals: [first, ...rest], delay } = planSignals(lastOutcome, score.balls);
    sinceDead.current += Math.min(delta, 0.1);
    if (sinceDead.current < delay) return;
    signalled.current = true;
    if (first) c.signal(first, ...rest);
  };

  return <Umpire3D onFrame={drive} />;
}

preloadUmpire();
