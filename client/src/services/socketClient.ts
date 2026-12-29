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
      // Safari may refuse a WebSocket when the certificate is home-made, though it allows ordinary requests.
      // Starting with those and upgrading works in both cases.
      transports: ['polling', 'websocket'],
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
