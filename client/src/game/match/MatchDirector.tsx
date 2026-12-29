import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { FielderManager, MatchBall, createDeliverySpec, drawFrontFoot, PITCH, type BallOutcome, type MatchEvent } from '@creasestrike/shared';
import { useGameStore } from '../../stores/gameStore';
import { audioEngine } from '../../services/audioEngine';
import { getSocket } from '../../services/socketClient';
import { timeToRelease, type ReleaseEvent } from '../bowler/BowlerController';
import { awaitRelease } from '../bowler/releaseSignal';
import { planSignals } from '../umpire/umpireConfig';
import { liveMatch } from './liveMatch';

const READY_SECONDS = 1.05;
let deliverySeq = 0;

/** Tells a paired phone what is happening. */
function send(outcome?: BallOutcome) {
  const socket = getSocket();
  const { session, score, phase, currentDelivery } = useGameStore.getState();
  if (!session?.sessionId || !socket.connected) return;
  const { sessionId } = session;
  if (outcome) {
    socket.emit('shot-result', { sessionId, outcome });
    socket.emit('score-update', { sessionId, score });
  } else if (phase === 'game_over') socket.emit('game-over', { sessionId, score });
  else if (currentDelivery) socket.emit('ball-delivered', { sessionId, delivery: currentDelivery });
}

function release(hand: ReleaseEvent | null) {
  const store = useGameStore.getState();
  if (store.phase !== 'runup') return;
  awaitRelease(null);
  const { settings, mode, score } = store;
  const practice = mode === 'practice';
  const side = settings.handedness === 'left' ? -1 : 1;
  liveMatch.side = side;
  const spec = createDeliverySpec({
    id: `d-${++deliverySeq}-${Date.now()}`,
    type: practice && settings.practiceDeliveryType !== 'random' ? settings.practiceDeliveryType : undefined,
    difficulty: settings.difficulty,
    overrideSpeedKmh: practice ? settings.practiceSpeedKmh : undefined,
    isFreeHit: score.nextBallFreeHit,
    allowExtras: !practice,
    // The umpire looks at the foot, not at a flag
    overstep: hand && liveMatch.heelZ !== null ? liveMatch.heelZ - PITCH.BOWLER_CREASE_Z : liveMatch.frontFoot,
    releasePos: hand ? { x: hand.position.x * side, y: hand.position.y, z: hand.position.z } : undefined,
  });
  liveMatch.field.ai.side = side;
  liveMatch.ball = new MatchBall(spec, { field: liveMatch.field });
  audioEngine.playBowlRelease();
  store.releaseDelivery(spec);
  send();
  // catch up with the part of the frame that had already passed when the ball left the hand
  handle(liveMatch.ball.advance(hand?.lateBy ?? 0));
}

function handle(events: MatchEvent[]) {
  const store = useGameStore.getState();
  for (const e of events) {
    switch (e.type) {
      case 'pitched': audioEngine.playBounce(); break;
      case 'bat':
        audioEngine.playBatHit(Math.min(1, e.exitSpeed / 32), !e.edge && e.exitSpeed > 27);
        store.ballStruck();
        break;
      case 'pad': audioEngine.playBatHit(0.15, false); break;
      case 'stumps':
        audioEngine.playWicket();
        store.breakStumps({ end: e.end, x: e.x * liveMatch.side, vx: e.vel.x * liveMatch.side, vz: e.vel.z });
        break;
      case 'dropped': audioEngine.playCrowdCheer(0.3, 1); break;
      case 'run': store.setLiveRuns(e.completed); break;
      case 'dead': {
        const o = e.outcome;
        store.recordOutcome(o);
        if (o.isSix) audioEngine.playSixCelebration();
        else if (o.isBoundary) audioEngine.playBoundaryCelebration();
        else if (o.isWicket) audioEngine.playCrowdCheer(0.5, 1.5);
        else if (o.batRuns >= 2) audioEngine.playCrowdCheer(0.4, 1.4);
        send(o);
        break;
      }
    }
  }
}

/**
 * Runs the match clock. Everything is counted in played time, so pausing freezes the ball, the fielders and
 * the wait between balls, and carries on from the same instant.
 */
export function MatchDirector() {
  const phaseRef = useRef('');
  const waitRef = useRef(0);

  useEffect(() => () => { awaitRelease(null); liveMatch.ball = null; liveMatch.field = new FielderManager(); }, []);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    const store = useGameStore.getState();
    const { phase } = store;
    if (phase === 'paused') return;
    if (phase !== phaseRef.current) {
      phaseRef.current = phase;
      waitRef.current = 0;
      if (phase === 'menu' || phase === 'connecting') liveMatch.field = new FielderManager(); // a new match: everyone on his mark
      if (phase === 'menu' || phase === 'ready' || phase === 'connecting') {
        liveMatch.ball = null;
        liveMatch.bowlNow = false;
        awaitRelease(null);
      }
    }
    waitRef.current += dt;
    liveMatch.phaseTime = waitRef.current;
    if (!liveMatch.ball) {
      liveMatch.side = store.settings.handedness === 'left' ? -1 : 1;
      liveMatch.field.ai.side = liveMatch.side;
      liveMatch.field.rest(dt);
    }

    if (phase === 'ready' && (waitRef.current >= READY_SECONDS || liveMatch.bowlNow)) {
      liveMatch.frontFoot = store.mode === 'practice' ? -0.15 : drawFrontFoot(store.settings.difficulty);
      liveMatch.heelZ = null;
      awaitRelease(release);
      store.startRunup();
    } else if (phase === 'runup' && waitRef.current > timeToRelease() + 1.2) {
      release(null); // the bowler model never loaded
    } else if (liveMatch.ball && (phase === 'delivery' || phase === 'ball_in_play' || phase === 'outcome')) {
      handle(liveMatch.ball.advance(dt));
      const o = store.lastOutcome;
      if (phase === 'outcome' && o && waitRef.current >= planSignals(o, store.score.balls).hold) {
        store.finishOrNextBall();
        if (useGameStore.getState().phase === 'game_over') send();
      }
    }
  });
  return null;
}
