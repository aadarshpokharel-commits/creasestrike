import crypto from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import {
  cleanBatch, cleanMotionSettings, cleanPose, cleanProfile, cleanProgress, cleanSwing,
  type ClientToServerEvents, type ServerToClientEvents,
} from '@creasestrike/shared';
import type { Bus } from '../cloud/bus.js';
import type { ManagedSession, SessionManager } from '../sessions/sessionManager.js';

type TypedIO = Server<ClientToServerEvents, ServerToClientEvents>;
type TypedSocket = Socket<ClientToServerEvents, ServerToClientEvents>;
type Out = keyof ServerToClientEvents;
type Ack = (res: unknown) => void;
/** Payloads come from outside, so nothing about them is certain until it has been checked. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (id: string, payload: any, ack?: Ack) => void | Promise<void>;

export interface HandlerOptions {
  /** Links this copy of the server to the others. Without it, this copy is the only one. */
  bus?: Bus;
  /** How long the host lets a connection live, ms. */
  maxConnectionMs?: number;
}

/** A device that said it was only renewing its connection gets this long before the other side is told, ms. */
const RENEW_GRACE_MS = 4000;
const SILENT_MS = 50_000;
const RELAYED_POSE_MS = 100;
const SIGNALS = new Set(['offer', 'answer', 'ice']);

/**
 * Pairs a game page with a phone.
 *
 * Some hosts run several copies of the server, and the two devices may reach different ones. The copy that holds the
 * game page's connection is then the session's home and makes every decision. A copy that only has the phone passes its
 * messages there. The session is saved after each change, so when the page reconnects elsewhere, that copy becomes home.
 */
export function registerSocketHandlers(io: TypedIO, sessions: SessionManager, { bus, maxConnectionMs }: HandlerOptions = {}): void {
  const me = crypto.randomUUID();
  const homeOf = (sessionId: string) => `cs:home:${sessionId}`;
  const peerOf = (socketId: string) => `cs:peer:${socketId}`;
  const savedAs = (sessionId: string) => `cs:session:${sessionId}`;
  const warn = (err: unknown) => console.warn('[CreaseStrike Server] pairing:', err instanceof Error ? err.message : err);

  /** Phones connected to this copy, and the session each belongs to. */
  const phones = new Map<string, string>();
  const waiting = new Map<number, Ack>();
  const renewing = new Set<string>();
  const poseAt = new Map<string, number>();
  let asked = 0;

  /** Resolves to false if nobody could have heard it. */
  async function send<E extends Out>(id: string | null, event: E, payload: Parameters<ServerToClientEvents[E]>[0], volatile = false): Promise<boolean> {
    if (!id) return false;
    const local = io.sockets.sockets.get(id) as Socket | undefined;
    if (local) { (volatile ? local.volatile : local).emit(event, payload); return true; }
    return bus ? (await bus.publish(peerOf(id), JSON.stringify({ event, payload }))) > 0 : false;
  }
  const tell = <E extends Out>(id: string | null, event: E, payload: Parameters<ServerToClientEvents[E]>[0], volatile = false) =>
    void send(id, event, payload, volatile).catch(warn);
  const tellBoth = <E extends Out>(s: ManagedSession, event: E, payload: Parameters<ServerToClientEvents[E]>[0]) => {
    tell(s.desktopSocketId, event, payload);
    tell(s.controllerSocketId, event, payload);
  };

  const save = (s: ManagedSession) => {
    if (bus) bus.set(savedAs(s.info.sessionId), JSON.stringify(s), s.info.expiresAt - Date.now()).catch(warn);
  };
  /** Stops being the home of a session, without telling anyone it ended. */
  const release = (sessionId: string) => {
    sessions.deleteSession(sessionId);
    bus?.unsubscribe(homeOf(sessionId)).catch(warn);
  };

  const asPhone = (id: string, sessionId: unknown): ManagedSession | null => {
    const s = typeof sessionId === 'string' ? sessions.getSession(sessionId) : undefined;
    return s && s.controllerSocketId === id ? s : null;
  };
  const asGame = (id: string, sessionId: unknown): ManagedSession | null => {
    const s = typeof sessionId === 'string' ? sessions.getSession(sessionId) : undefined;
    return s && s.desktopSocketId === id ? s : null;
  };
  const toPhone = (event: 'ball-delivered' | 'shot-result' | 'score-update' | 'game-over'): Handler => (id, payload) => {
    const s = asGame(id, payload?.sessionId);
    if (s) tell(s.controllerSocketId, event, payload);
  };

  const phoneGone = (s: ManagedSession, reason: string) =>
    tellBoth(s, 'peer-disconnected', { sessionId: s.info.sessionId, role: 'controller', reason });

  const handlers: Record<string, Handler> = {
    'time-sync': (_id, _payload, ack) => ack?.(Date.now()),

    'create-session': async (id, payload, ack) => {
      let wanted = typeof payload?.sessionId === 'string' ? sessions.normalizeId(payload.sessionId) : undefined;
      const token = typeof payload?.desktopToken === 'string' ? payload.desktopToken : undefined;
      if (bus && wanted && !sessions.getSession(wanted)) {
        const saved = await bus.get(savedAs(wanted)).then((t) => (t ? JSON.parse(t) as ManagedSession : null)).catch((e) => { warn(e); return null; });
        if (saved && token && saved.desktopToken === token) sessions.adopt(saved);
        else if (saved) wanted = undefined; // someone else's
      }
      const s = sessions.createSession(id, wanted, token);
      const { sessionId } = s.info;
      if (bus) {
        await bus.subscribe(homeOf(sessionId), (text) => fromOtherCopy(sessionId, text)).catch(warn);
        await bus.publish(homeOf(sessionId), JSON.stringify({ moved: me })).catch(warn);
        save(s);
      }
      ack?.({ ok: true, session: s.info, desktopToken: s.desktopToken, profile: s.calibrationProfile, maxConnectionMs });
      const phone = s.controllerSocketId;
      if (phone && !(await send(phone, 'peer-reconnected', { sessionId, role: 'desktop' }).catch(() => true))) {
        // The phone left while no copy was looking after the session
        if (sessions.handleDisconnect(phone)) { phoneGone(s, 'gone'); save(s); }
      }
    },

    'join-session': (id, payload, ack) => {
      if (!payload?.sessionId || typeof payload.sessionId !== 'string') {
        ack?.({ ok: false, code: 'INVALID', error: 'Missing session ID.' });
        return;
      }
      const text = (v: unknown) => (typeof v === 'string' ? v : undefined);
      const res = sessions.joinController(payload.sessionId, id, text(payload.deviceLabel), text(payload.reconnectToken));
      if (!res.ok) { ack?.({ ok: false, code: res.code, error: res.error }); return; }
      const { session: s, reconnectToken, isReconnect } = res;
      ack?.({ ok: true, session: s.info, reconnectToken, maxConnectionMs });
      tellBoth(s, 'session-connected', { session: s.info });
      if (isReconnect) tell(s.desktopSocketId, 'peer-reconnected', { sessionId: s.info.sessionId, role: 'controller' });
      save(s);
    },

    'renewing': (id, payload, ack) => {
      const known = Boolean(asPhone(id, payload?.sessionId) || asGame(id, payload?.sessionId));
      if (known) {
        renewing.add(id);
        setTimeout(() => renewing.delete(id), 10_000).unref?.(); // it changed its mind
      }
      ack?.(known);
    },

    'controller-ready': (id, payload) => {
      const s = asPhone(id, payload?.sessionId);
      if (!s) return;
      const { sessionId } = s.info;
      s.info.controllerReady = Boolean(payload.ready);
      if (payload.sensorMode) s.info.controllerSensorMode = payload.sensorMode;
      if (payload.battery !== undefined) s.info.controllerBattery = payload.battery;
      tellBoth(s, 'controller-ready', { sessionId, ready: s.info.controllerReady, sensorMode: payload.sensorMode, battery: payload.battery });
      save(s);
    },

    'controller-status': (id, payload) => {
      const s = asPhone(id, payload?.sessionId);
      if (!s) return;
      if (payload.sensorMode) s.info.controllerSensorMode = payload.sensorMode;
      if (payload.battery !== undefined) s.info.controllerBattery = payload.battery;
      tell(s.desktopSocketId, 'controller-status', payload);
    },

    'settings-sync': (id, payload) => {
      const phone = asPhone(id, payload?.sessionId);
      const s = phone ?? asGame(id, payload?.sessionId);
      if (!s) return;
      tell(phone ? s.desktopSocketId : s.controllerSocketId, 'settings-sync', {
        sessionId: s.info.sessionId,
        motion: cleanMotionSettings(payload.motion),
        handedness: payload.handedness === 'left' ? 'left' : 'right',
      });
    },

    'calibration-start': (id, payload) => {
      const s = asPhone(id, payload?.sessionId);
      if (!s) return;
      s.info.controllerCalibrated = false;
      tellBoth(s, 'calibration-start', { sessionId: s.info.sessionId });
    },

    'calibration-progress': (id, payload) => {
      const s = asPhone(id, payload?.sessionId);
      const progress = cleanProgress(payload?.progress);
      if (s && progress) tell(s.desktopSocketId, 'calibration-progress', { sessionId: s.info.sessionId, progress });
    },

    'calibration-complete': (id, payload) => {
      const s = asPhone(id, payload?.sessionId);
      const profile = cleanProfile(payload?.profile);
      if (!s || !profile) return;
      s.info.controllerCalibrated = true;
      s.calibrationProfile = profile;
      tellBoth(s, 'calibration-complete', { sessionId: s.info.sessionId, profile });
      save(s);
    },

    'swing-notice': (id, payload) => {
      const s = asPhone(id, payload?.sessionId);
      if (s && Number.isInteger(payload.id)) tell(s.desktopSocketId, 'swing-notice', { sessionId: s.info.sessionId, id: payload.id });
    },

    'swing-cancel': (id, payload) => {
      const s = asPhone(id, payload?.sessionId);
      if (s && Number.isInteger(payload.id)) tell(s.desktopSocketId, 'swing-cancel', { sessionId: s.info.sessionId, id: payload.id });
    },

    // Only the newest position matters, so a slow connection may skip some
    'bat-pose': (id, payload) => {
      const s = asPhone(id, payload?.sessionId);
      const p = cleanPose(payload?.p);
      if (s && p) tell(s.desktopSocketId, 'bat-pose', { sessionId: s.info.sessionId, p }, true);
    },

    'motion-debug': (id, payload) => {
      const s = asGame(id, payload?.sessionId);
      if (s) tell(s.controllerSocketId, 'motion-debug', { sessionId: s.info.sessionId, on: payload.on === true });
    },

    'motion-samples': (id, payload) => {
      const s = asPhone(id, payload?.sessionId);
      const batch = s && cleanBatch(payload, s.info.sessionId);
      if (s && batch) tell(s.desktopSocketId, 'motion-samples', batch);
    },

    'direct-signal': (id, payload) => {
      const phone = asPhone(id, payload?.sessionId);
      const s = phone ?? asGame(id, payload?.sessionId);
      if (!s || !SIGNALS.has(payload.kind) || !Number.isInteger(payload.attempt) || typeof payload.data !== 'string' || payload.data.length > 20_000) return;
      tell(phone ? s.desktopSocketId : s.controllerSocketId, 'direct-signal', {
        sessionId: s.info.sessionId, kind: payload.kind, attempt: payload.attempt, data: payload.data,
      });
    },

    'swing-detected': (id, raw) => {
      const clean = cleanSwing(raw);
      if (!clean) { tell(id, 'server-error', { message: 'Ignored malformed swing event.', code: 'BAD_SWING' }); return; }
      if (clean === 'stale') return;
      const s = sessions.getSession(clean.sessionId);
      if (!s) { tell(id, 'session-expired', { sessionId: clean.sessionId }); return; }
      if (s.controllerSocketId !== id || !s.desktopSocketId) return;
      if (!sessions.canAcceptSwing(s, clean.motion?.id ?? null)) return;
      tell(s.desktopSocketId, 'swing-detected', clean);
    },

    'ball-delivered': toPhone('ball-delivered'),
    'shot-result': toPhone('shot-result'),
    'score-update': toPhone('score-update'),
    'game-over': toPhone('game-over'),

    'heartbeat': (id, payload) => {
      if (!payload?.sessionId || !payload?.role) return;
      const known = sessions.recordHeartbeat(id, payload.role, payload.sessionId);
      tell(id, 'heartbeat-ack', { serverTs: Date.now() });
      if (known && payload.role === 'desktop') save(sessions.getSession(payload.sessionId)!);
    },

    'disconnect': (id, reason) => {
      const planned = renewing.delete(id);
      const wasReady = [...sessions.all()].find((s) => s.controllerSocketId === id)?.info.controllerReady ?? false;
      const gone = sessions.handleDisconnect(id);
      if (!gone) return;
      const { session: s, role } = gone;
      const { sessionId } = s.info;
      const away = () => (role === 'controller' ? !s.info.controllerConnected : !s.info.desktopConnected);
      const report = () => tellBoth(s, 'peer-disconnected', { sessionId, role, reason: String(reason) });
      if (planned && role === 'controller') s.info.controllerReady = wasReady;
      if (!planned) report();
      else if (!bus || role === 'controller') {
        setTimeout(() => { if (away() && sessions.getSession(sessionId) === s) { s.info.controllerReady &&= role !== 'controller'; report(); } }, RENEW_GRACE_MS).unref?.();
      }
      save(s);
      // The page may come back to any copy. Keeping a second, ageing record here would mislead its phone
      if (bus && role === 'desktop') release(sessionId);
    },
  };

  const run = (event: string, id: string, payload: unknown, ack?: Ack) => {
    void Promise.resolve().then(() => handlers[event](id, payload, ack)).catch((err) => {
      warn(err);
      if (event === 'create-session' || event === 'join-session') ack?.({ ok: false, code: 'INVALID', error: 'The server could not do that. Try again.' });
    });
  };

  /** News for a session whose home is here. */
  function fromOtherCopy(sessionId: string, text: string): void {
    const m = JSON.parse(text) as { moved?: string; from: string; event: string; payload: unknown; n?: number };
    if (m.moved) { if (m.moved !== me) release(sessionId); return; }
    if (!Object.hasOwn(handlers, m.event)) return;
    run(m.event, m.from, m.payload, m.n ? (res) => void bus!.publish(peerOf(m.from), JSON.stringify({ answers: m.n, res })).catch(warn) : undefined);
  }

  /** Passes a phone's message to its session's home. */
  async function forward(socket: TypedSocket, sessionId: string, event: string, payload: unknown, ack?: Ack): Promise<void> {
    let n: number | undefined;
    if (ack) {
      const mine = n = ++asked;
      waiting.set(mine, ack);
      setTimeout(() => {
        if (waiting.delete(mine) && event === 'join-session') ack({ ok: false, code: 'NOT_FOUND', error: 'The game did not answer. Trying again.' });
      }, 3000).unref?.();
    }
    const heard = await bus!.publish(homeOf(sessionId), JSON.stringify({ from: socket.id, event, payload, n }));
    if (heard > 0) return;
    if (n) waiting.delete(n);
    if (event === 'join-session') ack!({ ok: false, code: 'NOT_FOUND', error: 'Waiting for the game on your computer. If this stays, scan a fresh QR code.' });
    if (event === 'heartbeat') socket.emit('peer-disconnected', { sessionId, role: 'desktop', reason: 'gone' });
  }

  async function phoneArrives(socket: TypedSocket, sessionId: string): Promise<void> {
    const known = phones.has(socket.id);
    phones.set(socket.id, sessionId);
    if (known) return;
    await bus!.subscribe(peerOf(socket.id), (text) => {
      const m = JSON.parse(text) as { event: Out; payload: never; answers?: number; res?: unknown };
      if (m.answers) { waiting.get(m.answers)?.(m.res); waiting.delete(m.answers); return; }
      (socket as Socket).emit(m.event, m.payload);
    });
  }

  io.on('connection', (socket: TypedSocket) => {
    const { id } = socket;
    const receive = async (event: string, payload: unknown, ack?: Ack) => {
      if (!bus) { run(event, id, payload, ack); return; }
      if (event === 'join-session') {
        const wanted = (payload as { sessionId?: unknown } | null)?.sessionId;
        if (typeof wanted === 'string') await phoneArrives(socket, sessions.normalizeId(wanted));
      }
      const home = phones.get(id);
      if (!home || sessions.getSession(home)) { run(event, id, payload, ack); return; }
      if (event === 'bat-pose') { // each relayed message costs a Redis command
        const now = Date.now();
        if (now - (poseAt.get(id) ?? 0) < RELAYED_POSE_MS) return;
        poseAt.set(id, now);
      }
      await forward(socket, home, event, payload, ack);
    };

    for (const event of Object.keys(handlers)) {
      if (event === 'disconnect') continue;
      (socket as Socket).on(event, (...args: unknown[]) => {
        const last = args[args.length - 1];
        const ack = typeof last === 'function' ? (last as Ack) : undefined;
        receive(event, ack && args.length === 1 ? undefined : args[0], ack).catch((err) => {
          warn(err);
          if (event === 'join-session') ack?.({ ok: false, code: 'NOT_FOUND', error: 'The server is having trouble. Trying again.' });
        });
      });
    }
    socket.on('disconnect', (reason) => {
      receive('disconnect', reason).catch(warn).finally(() => {
        poseAt.delete(id);
        if (phones.delete(id)) bus?.unsubscribe(peerOf(id)).catch(warn);
      });
    });
  });

  // Periodic cleanup of expired sessions
  const cleanupTimer = setInterval(() => {
    for (const id of sessions.getExpiredSessions()) {
      for (const s of sessions.all()) if (s.info.sessionId === id) tellBoth(s, 'session-expired', { sessionId: id });
      if (bus) release(id); else sessions.deleteSession(id);
    }
    // A copy that stops suddenly cannot say that its phone has gone
    for (const s of sessions.all()) {
      const phone = s.controllerSocketId;
      if (!phone || io.sockets.sockets.has(phone) || Date.now() - s.lastHeartbeatController < SILENT_MS) continue;
      sessions.handleDisconnect(phone);
      phoneGone(s, 'silent');
      save(s);
    }
  }, 15_000);
  cleanupTimer.unref?.();
}
