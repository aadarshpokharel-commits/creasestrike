import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@creasestrike/shared';

export type TypedClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let singletonSocket: TypedClientSocket | null = null;

function resolveServerUrl(): string {
  const envUrl = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (envUrl && envUrl.trim()) return envUrl.trim();
  // In dev (Vite proxy) and prod (same-origin Express), connecting to current origin works cleanly!
  return window.location.origin;
}

export function getSocket(): TypedClientSocket {
  if (!singletonSocket) {
    singletonSocket = io(resolveServerUrl(), {
      transports: ['websocket', 'polling'],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 600,
      reconnectionDelayMax: 4000,
    });
  }
  return singletonSocket;
}

export function disconnectSocket(): void {
  if (singletonSocket) {
    singletonSocket.disconnect();
    singletonSocket = null;
  }
}
