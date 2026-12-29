import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import cors from 'cors';
import { Server } from 'socket.io';
import type { ClientToServerEvents, GameMode, ServerToClientEvents } from '@creasestrike/shared';
import { SessionManager } from './sessions/sessionManager.js';
import { LeaderboardStore } from './game/leaderboardStore.js';
import { registerSocketHandlers } from './sockets/socketHandlers.js';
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
const SESSION_TTL_MS = Number(process.env.SESSION_TTL_MS || 30 * 60 * 1000);

const app = express();
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '256kb' }));

const server = http.createServer(app);
const io = new Server<ClientToServerEvents, ServerToClientEvents>(server, {
  cors: {
    origin: true,
    methods: ['GET', 'POST'],
    credentials: true,
  },
  pingInterval: 10000,
  pingTimeout: 8000,
});

const sessions = new SessionManager(SESSION_TTL_MS);
const leaderboard = new LeaderboardStore();
registerSocketHandlers(io, sessions);

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'creasestrike-server',
    uptimeSec: Math.round(process.uptime()),
    ...sessions.stats(),
  });
});

app.get('/api/network-info', (_req, res) => {
  const info = getNetworkInfo();
  res.json({
    ...info,
    serverPort: PORT,
    clientDevPort: CLIENT_DEV_PORT,
    securePort,
  });
});

app.get('/api/sessions/:id', (req, res) => {
  const session = sessions.getSession(req.params.id);
  if (!session) {
    res.status(404).json({ ok: false, error: 'Session not found or expired' });
    return;
  }
  res.json({ ok: true, session: session.info });
});

app.get('/api/leaderboard', (req, res) => {
  const modeParam = typeof req.query.mode === 'string' ? req.query.mode : undefined;
  const validModes: GameMode[] = ['quick', 'practice', 'six_ball', 'tournament'];
  const mode = modeParam && validModes.includes(modeParam as GameMode) ? (modeParam as GameMode) : undefined;
  const limit = Number(req.query.limit || 25);
  const safeLimit = Number.isFinite(limit) ? limit : 25;
  res.json({
    ok: true,
    entries: leaderboard.list(mode, safeLimit),
    players: leaderboard.aggregatePlayers(mode, safeLimit),
  });
});

app.post('/api/leaderboard', (req, res) => {
  const body = req.body ?? {};
  const validModes: GameMode[] = ['quick', 'practice', 'six_ball', 'tournament'];
  const mode: GameMode = validModes.includes(body.mode) ? body.mode : 'quick';
  if (typeof body.runs !== 'number' || typeof body.balls !== 'number' || body.balls < 1) {
    res.status(400).json({ ok: false, error: 'Invalid score payload' });
    return;
  }
  const entry = leaderboard.add({
    playerName: typeof body.playerName === 'string' ? body.playerName : 'Striker',
    mode,
    runs: body.runs,
    wickets: typeof body.wickets === 'number' ? body.wickets : 0,
    balls: body.balls,
    fours: typeof body.fours === 'number' ? body.fours : 0,
    sixes: typeof body.sixes === 'number' ? body.sixes : 0,
    bestDistance: typeof body.bestDistance === 'number' ? body.bestDistance : 0,
  });
  res.status(201).json({ ok: true, entry });
});

// Serve built client in production
const clientDist = path.resolve(process.cwd(), '../client/dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io/')) {
      next();
      return;
    }
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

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
