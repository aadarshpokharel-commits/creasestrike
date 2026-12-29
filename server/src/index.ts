import { connectRedis } from './cloud/bus.js';
import { createGameServer } from './app.js';
import { getLanIps, getNetworkInfo } from './utils/network.js';
import { listenPatiently } from './utils/listen.js';
import { startSecureDoor } from './utils/secureDoor.js';

const HOST = process.env.HOST || '0.0.0.0';
/** Phones only share motion sensors with secure pages, so they come in through here. 0 turns it off. */
const HTTPS_PORT = Number(process.env.HTTPS_PORT ?? 3443);
const CLIENT_DEV_PORT = Number(process.env.CLIENT_DEV_PORT || 5173);
const DEV = process.argv.includes('--dev');
const askedPort = Number(process.env.PORT || 3001);
// Tools that launch both halves together may hand the page's port to this one as well. The page must keep it
const PORT = DEV && askedPort === CLIENT_DEV_PORT ? 3001 : askedPort;
let securePort: number | null = null;

const server = createGameServer({
  // Only needed when several copies of the server run at once
  bus: process.env.REDIS_URL ? await connectRedis(process.env.REDIS_URL) : undefined,
  maxConnectionMs: Number(process.env.MAX_CONNECTION_MS) || undefined,
  network: () => ({ serverPort: PORT, clientDevPort: CLIENT_DEV_PORT, securePort }),
});

listenPatiently(server, PORT, HOST).then(() => {
  const info = getNetworkInfo();
  console.log(`[CreaseStrike Server] listening on http://${HOST}:${PORT}`);
  console.log(`[CreaseStrike Server] LAN IP detected: http://${info.primaryIp}:${PORT}`);
  if (HTTPS_PORT) {
    // In development the pages come from Vite, which already passes /api and /socket.io back here
    startSecureDoor({ port: HTTPS_PORT, host: HOST, target: DEV ? CLIENT_DEV_PORT : PORT, names: ['localhost', ...getLanIps(), '127.0.0.1'] })
      .then((port) => {
        securePort = port;
        console.log(`[CreaseStrike Server] phones: https://${info.primaryIp}:${port}`);
      })
      .catch((err: Error) => console.warn(`[CreaseStrike Server] no HTTPS, so phones can only use the swipe pad: ${err.message}`));
  }
}).catch((err: Error) => {
  console.error(`[CreaseStrike Server] could not start: ${err.message}`);
  process.exit(1);
});
