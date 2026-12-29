import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@creasestrike/shared';
import { SERVER_URL } from './serverUrl';

export type TypedClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let singletonSocket: TypedClientSocket | null = null;

export function getSocket(): TypedClientSocket {
  if (!singletonSocket) {
    singletonSocket = io(SERVER_URL || window.location.origin, {
      // Safari may refuse a WebSocket when the certificate is home-made, though it allows ordinary requests.
      // Starting with those and upgrading works in both cases.
      // A server on another host has a real certificate, and may run as several copies, which polling cannot cope with.
      transports: SERVER_URL ? ['websocket'] : ['polling', 'websocket'],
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
