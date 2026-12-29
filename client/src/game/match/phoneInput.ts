import type { MotionSwing, SwingEvent } from '@creasestrike/shared';
import { audioEngine } from '../../services/audioEngine';
import type { ServerClock } from '../../services/serverClock';
import { useGameStore } from '../../stores/gameStore';
import { liveMatch, toSimSwing } from './liveMatch';

/** One stroke as the game received it, for the motion dashboard and for tuning the screen delay. */
export interface PhoneSwingRecord {
  motion: MotionSwing;
  power: number;
  /** Real time from the bat's fastest moment to the game knowing, ms. Negative while it is still a forecast. */
  delayMs: number;
  used: 'played' | 'practice' | 'ignored';
  /** Against the ball, after the screen delay was allowed for. Null if there was no ball. */
  timingMs: number | null;
}

export const phoneSwings: PhoneSwingRecord[] = [];
const listeners = new Set<() => void>();
export const onPhoneSwing = (fn: () => void) => { listeners.add(fn); return () => void listeners.delete(fn); };

let sounded = -1;
/** Too old to matter: the ball it was meant for has gone, ms. */
const STALE_MS = 450;

/** Hands a phone's stroke to the ball in play. */
export function playPhoneSwing(event: SwingEvent, clock: ServerClock): void {
  const m = event.motion!;
  const { phase, settings } = useGameStore.getState();
  const delayMs = clock.now() - m.impactAt;
  if (delayMs > STALE_MS) return;
  const ball = liveMatch.ball;
  let used: PhoneSwingRecord['used'] = 'ignored';
  let timingMs: number | null = null;
  if (phase === 'delivery' && ball) {
    used = ball.playMotion(toSimSwing(event, liveMatch.side), -(delayMs + settings.motion.responseMs) / 1000, settings.motion.timingHelp);
    if (used === 'played') timingMs = ball.swing!.timingErrorMs;
  } else if (phase === 'ready' || phase === 'runup') used = 'practice';
  if (used !== 'ignored' && sounded !== m.id) {
    sounded = m.id;
    audioEngine.unlock();
    audioEngine.playSwingWhoosh(event.intensity);
    if (used === 'played') useGameStore.getState().triggerSwingVisual(event);
  }
  const last = phoneSwings[phoneSwings.length - 1];
  const record = { motion: m, power: event.intensity, delayMs, used, timingMs };
  // A finished reading replaces its own forecast, but a stroke already played stays played
  if (last?.motion.id === m.id) phoneSwings[phoneSwings.length - 1] = used === 'ignored' ? { ...last, motion: m, delayMs } : record;
  else phoneSwings.push(record);
  if (phoneSwings.length > 60) phoneSwings.shift();
  listeners.forEach((fn) => fn());
}

/** The player's average timing over recent strokes: how much later they swing than the game thinks is right. */
export function typicalTiming(): { ms: number; count: number } | null {
  const good = phoneSwings.filter((s) => s.motion.final && s.timingMs !== null && Math.abs(s.timingMs) < 220).slice(-12).map((s) => s.timingMs!);
  if (good.length < 5) return null;
  good.sort((a, b) => a - b);
  return { ms: Math.round(good[Math.floor(good.length / 2)]), count: good.length };
}
