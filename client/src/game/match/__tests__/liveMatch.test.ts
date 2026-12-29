import { afterEach, describe, expect, it } from 'vitest';
import type { BallOutcome, SwingEvent } from '@creasestrike/shared';
import { useGameStore } from '../../../stores/gameStore';
import { toSimSwing } from '../liveMatch';

const swing = (o: Partial<SwingEvent>) => ({ direction: 'cut', angleDeg: 45, elevationDeg: 0, intensity: 0.8, source: 'motion', ...o }) as SwingEvent;

describe('Left-handers', () => {
  it('turns a physical swing round, so a swing to the right is a leg-side shot', () => {
    expect(toSimSwing(swing({}), -1)).toMatchObject({ direction: 'pull', angleDeg: -45 });
    expect(toSimSwing(swing({ direction: 'left', angleDeg: -20 }), -1)).toMatchObject({ direction: 'right', angleDeg: 20 });
    expect(toSimSwing(swing({ direction: 'up', angleDeg: 10 }), -1)).toMatchObject({ direction: 'up', angleDeg: -10 });
  });
  it('leaves named keys and right-handers alone', () => {
    const key = swing({ source: 'keyboard' });
    expect(toSimSwing(key, -1)).toBe(key);
    expect(toSimSwing(swing({}), 1)).toMatchObject({ direction: 'cut', angleDeg: 45 });
  });
});

describe('Pausing', () => {
  const g = () => useGameStore.getState();
  afterEach(() => g().resetToMenu());
  it('goes back to exactly what was happening', () => {
    g().startMatch('quick');
    for (const phase of ['ready', 'runup', 'delivery', 'ball_in_play', 'outcome'] as const) {
      useGameStore.setState({ phase });
      g().pauseGame();
      expect(g().phase).toBe('paused');
      g().resumeGame();
      expect(g().phase).toBe(phase);
    }
  });
  it('does not let a pause after the last ball add another', () => {
    g().startMatch('quick');
    const dot = { runs: 0, batRuns: 0, extraRuns: 0, runsCompleted: 0, legalDelivery: true, contact: false, distanceMeters: 0, shotType: 'none' } as BallOutcome;
    for (let i = 0; i < 6; i++) {
      g().recordOutcome(dot);
      g().pauseGame();
      g().resumeGame();
      g().finishOrNextBall();
    }
    expect(g().phase).toBe('game_over');
    expect(g().score.balls).toBe(6);
  });
});
