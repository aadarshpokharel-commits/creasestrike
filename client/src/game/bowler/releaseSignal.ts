import type { ReleaseEvent } from './BowlerController';

let waiting: ((e: ReleaseEvent) => void) | null = null;

/** The next ball release calls `listener` once. Pass null to stop waiting. */
export function awaitRelease(listener: ((e: ReleaseEvent) => void) | null): void {
  waiting = listener;
}

export function notifyRelease(e: ReleaseEvent): void {
  const listener = waiting;
  waiting = null;
  listener?.(e);
}
