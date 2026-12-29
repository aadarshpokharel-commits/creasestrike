import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGameServer } from '../src/app';
import { connectRedis, type Bus } from '../src/cloud/bus';
import { startMiniRedis } from './miniRedis';

// Three copies of the server that share nothing but Redis, as on Vercel
let redis: Awaited<ReturnType<typeof startMiniRedis>>;
const servers: http.Server[] = [];
const buses: Bus[] = [];
const urls: string[] = [];
const open: Socket[] = [];
const LIMIT = 300_000;

const connect = async (copy: number) => {
  const s = io(urls[copy], { forceNew: true, reconnection: false, transports: ['websocket'] });
  open.push(s);
  await new Promise<void>((ok, no) => { s.once('connect', ok); s.once('connect_error', no); });
  return s;
};
const next = <T,>(s: Socket, event: string, ms = 2000) => new Promise<T>((ok, no) => {
  const t = setTimeout(() => no(new Error(`no ${event}`)), ms);
  s.once(event, (p: T) => { clearTimeout(t); ok(p); });
});
const silent = (s: Socket, event: string, ms = 300) => next(s, event, ms).then(() => false, () => true);
const settle = (ms = 60) => new Promise((ok) => setTimeout(ok, ms));
const stroke = (sessionId: string, id: number, impactAt = Date.now()) => ({
  sessionId, intensity: 0.7, direction: 'straight', angleDeg: 0, elevationDeg: 5, swingSpeed: 20, durationMs: 200, timestamp: Date.now(), source: 'motion',
  motion: { id, revision: 1, final: true, shot: 'straight_drive', confidence: 0.9, startAt: impactAt - 200, impactAt, pathYawDeg: 0, attackDeg: 5, faceOpenDeg: 0, peakDps: 700, accel: 12, rotationDeg: 100 },
});
const pair = async (gameAt: number, phoneAt: number) => {
  const game = await connect(gameAt);
  const made = await game.emitWithAck('create-session', {});
  const sessionId = made.session.sessionId as string;
  const phone = await connect(phoneAt);
  const seen = next<{ session: { controllerConnected: boolean } }>(game, 'session-connected');
  const joined = await phone.emitWithAck('join-session', { sessionId, deviceLabel: 'Test phone' });
  expect(joined).toMatchObject({ ok: true, maxConnectionMs: LIMIT });
  expect((await seen).session.controllerConnected).toBe(true);
  return { game, phone, sessionId, desktopToken: made.desktopToken as string, token: joined.reconnectToken as string };
};
const swingArrives = async (phone: Socket, game: Socket, sessionId: string, id: number) => {
  const got = next<{ motion: { id: number } }>(game, 'swing-detected');
  phone.emit('swing-detected', stroke(sessionId, id));
  expect((await got).motion.id).toBe(id);
};

beforeAll(async () => {
  redis = await startMiniRedis();
  for (let i = 0; i < 3; i++) {
    const bus = await connectRedis(redis.url);
    const server = createGameServer({ bus, maxConnectionMs: LIMIT, network: () => ({ serverPort: 443, clientDevPort: 443, securePort: null }) });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    buses.push(bus); servers.push(server);
    urls.push(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  }
});
afterAll(async () => {
  open.forEach((s) => s.disconnect());
  await settle();
  servers.forEach((s) => { s.closeAllConnections(); s.close(); });
  await Promise.all(buses.map((b) => b.close()));
  await redis.close();
});

describe('Several copies of the server', () => {
  it('pairs devices that reached different copies, and carries messages both ways', async () => {
    const { game, phone, sessionId } = await pair(0, 1);
    await swingArrives(phone, game, sessionId, 1);
    const ready = next(game, 'controller-ready');
    phone.emit('controller-ready', { sessionId, ready: true, sensorMode: 'motion' });
    expect(await ready).toMatchObject({ ready: true });
    const result = next(phone, 'shot-result');
    game.emit('shot-result', { sessionId, outcome: { runs: 4 } });
    expect(await result).toMatchObject({ outcome: { runs: 4 } });
    expect(Math.abs((await phone.emitWithAck('time-sync')) - Date.now())).toBeLessThan(200);
  });

  it('follows the game to another copy, wherever the phone is', async () => {
    for (const phoneAt of [0, 1, 2]) {
      const { game, phone, sessionId, desktopToken } = await pair(0, phoneAt);
      phone.emit('controller-ready', { sessionId, ready: true, sensorMode: 'motion' });
      await next(game, 'controller-ready');
      const quiet = silent(phone, 'peer-disconnected');
      expect(await game.emitWithAck('renewing', { sessionId })).toBe(true);
      game.disconnect();
      const back = next(phone, 'peer-reconnected');
      const again = await connect(2);
      const res = await again.emitWithAck('create-session', { sessionId, desktopToken });
      expect(res.session).toMatchObject({ sessionId, controllerConnected: true, controllerReady: true });
      await back;
      expect(await quiet).toBe(true);
      await swingArrives(phone, again, sessionId, 5);
    }
  });

  it('takes the session even if the old copy has not noticed the page leave', async () => {
    const { phone, sessionId, desktopToken } = await pair(0, 0);
    const again = await connect(1);
    expect((await again.emitWithAck('create-session', { sessionId, desktopToken })).session.sessionId).toBe(sessionId);
    await settle();
    await swingArrives(phone, again, sessionId, 6);
  });

  it('lets the phone move to another copy without the game noticing', async () => {
    const { game, phone, sessionId, token } = await pair(0, 1);
    const quiet = silent(game, 'peer-disconnected', 600);
    expect(await phone.emitWithAck('renewing', { sessionId })).toBe(true);
    phone.disconnect();
    const again = await connect(2);
    expect(await again.emitWithAck('join-session', { sessionId, reconnectToken: token })).toMatchObject({ ok: true });
    await swingArrives(again, game, sessionId, 7);
    expect(await quiet).toBe(true);
  });

  it('says so when a device really leaves', async () => {
    const a = await pair(0, 1);
    const phoneLeft = next(a.game, 'peer-disconnected');
    a.phone.disconnect();
    expect(await phoneLeft).toMatchObject({ role: 'controller' });
    const b = await pair(0, 1);
    const gameLeft = next(b.phone, 'peer-disconnected');
    b.game.disconnect();
    expect(await gameLeft).toMatchObject({ role: 'desktop' });
    // Nobody is home now, so the phone is asked to wait
    const late = await connect(2);
    expect(await late.emitWithAck('join-session', { sessionId: b.sessionId, reconnectToken: b.token })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });

  it('notices on return that the phone left meanwhile', async () => {
    const { game, phone, sessionId, desktopToken } = await pair(0, 1);
    game.disconnect();
    await settle();
    phone.disconnect();
    await settle();
    const again = await connect(2);
    const gone = next(again, 'peer-disconnected');
    await again.emitWithAck('create-session', { sessionId, desktopToken });
    expect(await gone).toMatchObject({ role: 'controller' });
  });

  it('keeps strangers out across copies', async () => {
    const { game, sessionId } = await pair(0, 1);
    const stranger = await connect(2);
    expect(await stranger.emitWithAck('join-session', { sessionId })).toMatchObject({ ok: false, code: 'OCCUPIED' });
    stranger.emit('swing-detected', stroke(sessionId, 8));
    expect(await silent(game, 'swing-detected')).toBe(true);
    const thief = await connect(2);
    expect((await thief.emitWithAck('create-session', { sessionId, desktopToken: 'f'.repeat(32) })).session.sessionId).not.toBe(sessionId);
  });

  it('does not spend many Redis commands on the moving bat', async () => {
    const { phone, sessionId } = await pair(0, 1);
    const before = redis.counts.PUBLISH;
    for (let i = 0; i < 20; i++) { phone.emit('bat-pose', { sessionId, p: [0, 0, 1, 0, 1, 0] }); await settle(15); }
    expect(redis.counts.PUBLISH - before).toBeLessThan(8);
  });

  it('shares one leaderboard', async () => {
    const score = { playerName: 'Test', mode: 'quick', runs: 31, wickets: 0, balls: 12, fours: 3, sixes: 1, bestDistance: 80 };
    expect((await fetch(`${urls[0]}/api/leaderboard`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(score) })).status).toBe(201);
    expect(((await (await fetch(`${urls[2]}/api/leaderboard`)).json()) as { entries: unknown[] }).entries).toMatchObject([{ playerName: 'Test', runs: 31 }]);
    expect(await (await fetch(`${urls[1]}/api/health`)).json()).toMatchObject({ ok: true, shared: true });
  });
});
