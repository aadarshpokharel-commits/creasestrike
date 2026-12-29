import { useRef } from 'react';
import * as THREE from 'three';
import { BOWLER, PITCH, type Fielder } from '@creasestrike/shared';
import { useGameStore } from '../../stores/gameStore';
import { liveRigState } from '../entities/liveRigState';
import { Bowler3D, preloadBowler } from './Bowler3D';
import type { BowlerController } from './BowlerController';
import { BOWLER_CONFIG, BOWLER_MOTION } from './bowlerConfig';
import { notifyRelease } from './releaseSignal';
import { liveMatch } from '../match/liveMatch';

/** Point the ball should leave the hand over: over the wicket, front foot behind the popping crease. */
const RELEASE = { x: 0.34, z: PITCH.BOWLER_CREASE_Z - 0.15 };
/** With the ball released there, the back of the front heel is this far down the pitch from the ball. */
const HEEL_BEHIND_BALL = 0.135;
/** The ankle bone sits this far in front of the back of the heel. */
const HEEL_BEHIND_ANKLE = 0.06;

/** Ground covered per second by the running and walking clips at normal rate, m/s. */
const RUN_PACE = 5.6;
const WALK_PACE = 1.45;
/** He can cover the ground between his follow-through and his place in the field a little quicker than he fields. */
const CATCH_UP = 7;

/** Connects the bowler to match state. The match decides nothing here: it is told when the ball leaves the hand. */
export function GameBowler() {
  const phaseRef = useRef('');
  const celebratedRef = useRef(false);
  const fieldingRef = useRef(false);
  const paceRef = useRef(0);

  /** Once he has bowled he is a fielder: go where the simulation has him, so throws to his end reach him. */
  const fieldBall = (c: BowlerController, f: Fielder, dt: number) => {
    const { position, rotation } = c.root;
    const dx = f.x * liveMatch.side - position.x;
    const dz = f.z - position.z;
    const d = Math.hypot(dx, dz);
    const step = Math.min(d, CATCH_UP * dt, (d / 0.12) * dt);
    if (d > 1e-4) { position.x += (dx / d) * step; position.z += (dz / d) * step; }
    if (dt > 0) paceRef.current += (step / dt - paceRef.current) * (1 - Math.exp(-dt / 0.08));
    const pace = paceRef.current;
    const look = pace > 0.6 ? Math.atan2(dx, dz) : liveMatch.side * f.facing;
    const turn = Math.atan2(Math.sin(look - rotation.y), Math.cos(look - rotation.y));
    rotation.y += THREE.MathUtils.clamp(turn, -9 * dt, 9 * dt);
    if (c.clip === 'celebrate' && c.time < 2.55) return;
    const running = pace > (c.clip === 'run_up' ? 2.1 : 2.6);
    const clip = running ? 'run_up' : pace > (c.clip === 'return' ? 0.3 : 0.5) ? 'return' : 'idle';
    const speed = running ? pace / RUN_PACE : clip === 'return' ? pace / WALK_PACE : 1;
    if (c.clip !== clip) c.play(clip, { loop: true, fade: 0.2, startAt: clip === 'return' ? BOWLER_MOTION.clips.return.loopStart : 0 });
    c.setRate(speed);
  };


  const drive = (c: BowlerController, delta: number) => {
    const { phase, lastOutcome } = useGameStore.getState();
    c.speed = phase === 'paused' ? 0 : 1;
    if (phase === 'paused') return;
    const prev = phaseRef.current;

    if (phase !== prev) {
      phaseRef.current = phase;
      if (phase === 'runup' || phase === 'ready' || phase === 'menu') {
        fieldingRef.current = false;
        c.rootMotion = true;
      }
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
    const { ball } = liveMatch;
    if (ball?.contact && (phase === 'ball_in_play' || phase === 'outcome') && !fieldingRef.current && (c.clip !== 'follow_through' || c.time > 0.9) && c.clip !== 'ball_release') {
      fieldingRef.current = true;
      c.rootMotion = false;
      paceRef.current = 0;
    }
    if (fieldingRef.current && ball) {
      fieldBall(c, ball.fielders[BOWLER], Math.min(delta, 0.1));
      c.ballWorld(liveRigState.bowlerHandWorld);
      return;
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
