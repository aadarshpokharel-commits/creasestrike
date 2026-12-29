import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import cors from 'cors';
import { Server } from 'socket.io';
import type { ClientToServerEvents, GameMode, ServerToClientEvents } from '@creasestrike/shared';
import type { Bus } from './cloud/bus.js';
import { SessionManager } from './sessions/sessionManager.js';
import { LeaderboardStore } from './game/leaderboardStore.js';
import { registerSocketHandlers } from './sockets/socketHandlers.js';
import { getNetworkInfo } from './utils/network.js';

export interface AppOptions {
  bus?: Bus;
  maxConnectionMs?: number;
  /** Ports to tell the game page about. */
  network: () => { serverPort: number; clientDevPort: number; securePort: number | null };
}

/** The whole game server, not yet listening. */
export function createGameServer(o: AppOptions): http.Server {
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

  const sessions = new SessionManager(Number(process.env.SESSION_TTL_MS || 30 * 60 * 1000));
  const leaderboard = new LeaderboardStore(o.bus);
  registerSocketHandlers(io, sessions, { bus: o.bus, maxConnectionMs: o.maxConnectionMs });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'creasestrike-server',
      /** Whether separate copies of the server can work together. */
      shared: Boolean(o.bus),
      uptimeSec: Math.round(process.uptime()),
      ...sessions.stats(),
    });
  });

  app.get('/api/network-info', (_req, res) => {
    res.json({ ...getNetworkInfo(), ...o.network() });
  });

  app.get('/api/sessions/:id', (req, res) => {
    const session = sessions.getSession(req.params.id);
    if (!session) {
      res.status(404).json({ ok: false, error: 'Session not found or expired' });
      return;
    }
    res.json({ ok: true, session: session.info });
  });

  app.get('/api/leaderboard', async (req, res) => {
    await leaderboard.refresh();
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

  app.post('/api/leaderboard', async (req, res) => {
    const body = req.body ?? {};
    const validModes: GameMode[] = ['quick', 'practice', 'six_ball', 'tournament'];
    const mode: GameMode = validModes.includes(body.mode) ? body.mode : 'quick';
    if (typeof body.runs !== 'number' || typeof body.balls !== 'number' || body.balls < 1) {
      res.status(400).json({ ok: false, error: 'Invalid score payload' });
      return;
    }
    const entry = await leaderboard.add({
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

  return server;
}
