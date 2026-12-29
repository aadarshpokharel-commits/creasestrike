import type { Server } from 'node:net';

/**
 * Listens, waiting a little if the port is still held. When the server restarts itself after an edit, the old copy can
 * take a moment to let go, and giving up at once would leave the game without a server.
 */
export function listenPatiently(server: Server, port: number, host: string, patienceMs = 10_000): Promise<void> {
  const giveUp = Date.now() + patienceMs;
  return new Promise((resolve, reject) => {
    const onError = (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE' && Date.now() < giveUp) { setTimeout(() => server.listen(port, host), 250); return; }
      server.off('listening', onListening);
      server.off('error', onError);
      reject(err);
    };
    const onListening = () => { server.off('error', onError); resolve(); };
    server.on('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}
