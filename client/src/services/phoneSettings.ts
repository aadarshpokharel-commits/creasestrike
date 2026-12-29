import { useGameStore } from '../stores/gameStore';
import { getSocket } from './socketClient';

/** Tells the paired phone the current motion settings and batting hand. */
export function syncPhoneSettings(): void {
  const { session, settings } = useGameStore.getState();
  const socket = getSocket();
  if (session?.controllerConnected && socket.connected) {
    socket.emit('settings-sync', { sessionId: session.sessionId, motion: settings.motion, handedness: settings.handedness });
  }
}
