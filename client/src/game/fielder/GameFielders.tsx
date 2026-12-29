import { Vector3 } from 'three';
import { FIELDER_SPOTS, type Fielder } from '@creasestrike/shared';
import { useGameStore } from '../../stores/gameStore';
import { liveMatch } from '../match/liveMatch';
import { Fielder3D, preloadFielder } from './Fielder3D';
import type { FielderController } from './FielderController';

const left = new Vector3();
const right = new Vector3();
let carrier: FielderController | null = null;
/** 0 is between both palms, 1 in the right hand alone. */
let grip = 0;

/** Keeps the ball in the hands you see: gathered in both, then moved to the right hand to throw or to walk with. */
function carry(c: FielderController, f: Fielder, delta: number) {
  if (!c.palms) return;
  if (carrier !== c) { carrier = c; grip = 0; }
  if (f.action === 'throw' || !f.move) grip = Math.min(1, grip + delta / 0.16);
  c.palms.left.getWorldPosition(left);
  c.palms.right.getWorldPosition(right);
  liveMatch.carriedAt = left.lerp(right, 0.5 + grip / 2);
  liveMatch.ballObject?.position.set(left.x, left.y, left.z);
}

/** The nine fielders of the match. The simulation decides everything they do; this only shows it. */
export function GameFielders() {
  return (
    <>
      {FIELDER_SPOTS.map((spot, i) => (
        <Fielder3D
          key={spot.name}
          onFrame={(controller, delta) => {
            const { phase } = useGameStore.getState();
            const alert = phase === 'delivery' || phase === 'ball_in_play' || (phase === 'runup' && liveMatch.phaseTime > 1.2);
            controller.follow(liveMatch.field.fielders[i], liveMatch.side, phase === 'paused' ? 0 : delta, phase === 'paused' ? controller.alert : alert);
            const { ball } = liveMatch;
            if (ball?.holder === i) carry(controller, ball.fielders[i], delta);
            else if (carrier === controller) { carrier = null; liveMatch.carriedAt = null; }
            return true;
          }}
        />
      ))}
    </>
  );
}

preloadFielder();
