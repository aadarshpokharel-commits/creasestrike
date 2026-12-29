import net from 'node:net';
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { Server } from 'socket.io';
import { io, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MOTION_PRESETS } from '@creasestrike/shared';
import { SessionManager } from '../src/sessions/sessionManager';
import { registerSocketHandlers } from '../src/sockets/socketHandlers';
import { listenPatiently } from '../src/utils/listen';
import { startSecureDoor } from '../src/utils/secureDoor';

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'creasestrike-'));
const file = path.join(folder, 'cert.json');
const web = http.createServer((_q, r) => r.end('hello'));
const server = new Server(web);
let port = 0;
let secure = 0;
let ca = '';
const open: Socket[] = [];

const connect = async (url = `http://localhost:${port}`, extra = {}) => {
  const s = io(url, { forceNew: true, reconnection: false, ...extra });
  open.push(s);
  await new Promise<void>((ok, no) => { s.once('connect', ok); s.once('connect_error', no); });
  return s;
};
const next = <T,>(s: Socket, event: string, ms = 1500) => new Promise<T>((ok, no) => {
  const t = setTimeout(() => no(new Error(`no ${event}`)), ms);
  s.once(event, (p: T) => { clearTimeout(t); ok(p); });
});
const silent = (s: Socket, event: string) => next(s, event, 200).then(() => false, () => true);
const pair = async () => {
  const game = await connect();
  const made = await game.emitWithAck('create-session', {});
  const phone = await connect();
  const sessionId = made.session.sessionId as string;
  const joined = await phone.emitWithAck('join-session', { sessionId, deviceLabel: 'Test phone' });
  return { game, phone, sessionId, desktopToken: made.desktopToken as string, token: joined.reconnectToken as string };
};
const stroke = (sessionId: string, id: number, revision = 1, impactAt = Date.now()) => ({
  sessionId, intensity: 0.7, direction: 'straight', angleDeg: 0, elevationDeg: 5, swingSpeed: 20, durationMs: 200, timestamp: Date.now(), source: 'motion',
  motion: { id, revision, final: revision > 1, shot: 'straight_drive', confidence: 0.9, startAt: impactAt - 200, impactAt, pathYawDeg: 0, attackDeg: 5, faceOpenDeg: 0, peakDps: 700, accel: 12, rotationDeg: 100 },
});

beforeAll(async () => {
  registerSocketHandlers(server as never, new SessionManager());
  await new Promise<void>((ok) => web.listen(0, ok));
  port = (web.address() as AddressInfo).port;
  // Any free port: ask for one, then hand it over
  const probe = http.createServer().listen(0);
  await new Promise((ok) => probe.once('listening', ok));
  secure = (probe.address() as AddressInfo).port;
  await new Promise((ok) => probe.close(ok));
  await startSecureDoor({ port: secure, host: '127.0.0.1', target: port, names: ['localhost', '127.0.0.1'], file });
  ca = JSON.parse(fs.readFileSync(file, 'utf8')).cert;
});
afterAll(() => { open.forEach((s) => s.disconnect()); void server.close(); fs.rmSync(folder, { recursive: true, force: true }); });

describe('Phone link', () => {
  it('carries pages and live messages over HTTPS, with a certificate that is valid for this address', async () => {
    const body = await new Promise<string>((ok, no) => https.get({ host: '127.0.0.1', port: secure, ca }, (r) => { let s = ''; r.on('data', (d) => { s += d; }).on('end', () => ok(s)); }).on('error', no));
    expect(body).toBe('hello');
    for (const transports of [['websocket'], ['polling']]) {
      const s = await connect(`https://127.0.0.1:${secure}`, { ca, transports });
      expect(Math.abs((await s.emitWithAck('time-sync')) - Date.now())).toBeLessThan(200);
    }
  });

  it('passes on the forecast and the final reading of one stroke, but not a flood of strokes', async () => {
    const { game, phone, sessionId } = await pair();
    const got: number[][] = [];
    game.on('swing-detected', (e) => got.push([e.motion.id, e.motion.revision]));
    phone.emit('swing-detected', stroke(sessionId, 1, 1));
    phone.emit('swing-detected', stroke(sessionId, 1, 2));
    for (let id = 2; id < 12; id++) phone.emit('swing-detected', stroke(sessionId, id));
    await phone.emitWithAck('time-sync');
    await new Promise((ok) => setTimeout(ok, 60));
    expect(got).toEqual([[1, 1], [1, 2]]);
  });

  it('ignores old, broken and foreign strokes', async () => {
    const { game, phone, sessionId } = await pair();
    const stranger = await connect();
    phone.emit('swing-detected', stroke(sessionId, 1, 1, Date.now() - 3000));
    phone.emit('swing-detected', { ...stroke(sessionId, 2), motion: { id: 2 } });
    stranger.emit('swing-detected', stroke(sessionId, 3));
    expect(await silent(game, 'swing-detected')).toBe(true);
  });

  it('keeps the phone when the game reconnects', async () => {
    const { game, phone, sessionId, desktopToken } = await pair();
    game.disconnect();
    const again = await connect();
    const back = next(phone, 'peer-reconnected');
    const res = await again.emitWithAck('create-session', { sessionId, desktopToken });
    expect(res.session.sessionId).toBe(sessionId);
    expect(res.session.controllerConnected).toBe(true);
    await back;
    const swing = next<{ motion: { id: number } }>(again, 'swing-detected');
    phone.emit('swing-detected', stroke(sessionId, 9));
    expect((await swing).motion.id).toBe(9);
  });

  it('does not give a session to a page without its token', async () => {
    const { sessionId } = await pair();
    const thief = await connect();
    const res = await thief.emitWithAck('create-session', { sessionId, desktopToken: 'f'.repeat(32) });
    expect(res.session?.sessionId).not.toBe(sessionId);
  });

  it('lets the same phone back in after its connection drops', async () => {
    const { game, phone, sessionId, token } = await pair();
    const gone = next(game, 'peer-disconnected');
    phone.disconnect();
    await gone;
    const again = await connect();
    expect((await again.emitWithAck('join-session', { sessionId, reconnectToken: token })).ok).toBe(true);
  });

  it('shares settings both ways and sends raw readings only to the game', async () => {
    const { game, phone, sessionId } = await pair();
    const onPhone = next<{ motion: unknown }>(phone, 'settings-sync');
    game.emit('settings-sync', { sessionId, motion: MOTION_PRESETS.pro, handedness: 'left' });
    expect(await onPhone).toMatchObject({ motion: MOTION_PRESETS.pro, handedness: 'left' });
    const onGame = next(game, 'settings-sync');
    phone.emit('settings-sync', { sessionId, motion: { preset: 'custom', swingSensitivity: 50 }, handedness: 'right' });
    expect(await onGame).toMatchObject({ motion: { swingSensitivity: 1.8 } });
    const rows = [[1, 2, 3, 4, 5, 6, 7, null, null, null]];
    const batch = next(game, 'motion-samples');
    phone.emit('motion-samples', { sessionId, rows, state: 'READY', hz: 60, sensorDelayMs: 3 });
    expect(await batch).toMatchObject({ rows });
  });
});

describe('starting up', () => {
  it('waits for a port the previous copy has not released yet', async () => {
    const old = net.createServer();
    await new Promise<void>((r) => old.listen(0, '127.0.0.1', r));
    const { port } = old.address() as net.AddressInfo;
    const next = net.createServer();
    const started = listenPatiently(next, port, '127.0.0.1');
    setTimeout(() => old.close(), 400);
    await started;
    expect(next.listening).toBe(true);
    await expect(listenPatiently(net.createServer(), port, '127.0.0.1', 0)).rejects.toThrow('EADDRINUSE');
    next.close();
  });
});
