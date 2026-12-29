import { connectRedis } from './cloud/bus.js';
import { createGameServer } from './app.js';

// Vercel runs as many copies of this as it likes and closes every connection after five minutes, so the copies share
// their sessions through Redis and the devices renew their connections between balls.
const url = process.env.REDIS_URL || process.env.KV_URL;
const bus = url ? await connectRedis(url).catch((err: Error) => { console.error(`[CreaseStrike Server] no Redis: ${err.message}`); return undefined; }) : undefined;
if (!bus) console.warn('[CreaseStrike Server] Without Redis, a phone pairs only if it happens to reach the same copy of the server as the game.');

export default createGameServer({ bus, maxConnectionMs: Number(process.env.MAX_CONNECTION_MS) || 300_000, network: () => ({ serverPort: 443, clientDevPort: 443, securePort: null }) });
