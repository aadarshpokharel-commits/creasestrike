import type { Server, Socket } from 'socket.io';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  SwingDirection,
  SwingEvent,
} from '@creasestrike/shared';
import type { SessionManager } from '../sessions/sessionManager.js';

type TypedIO = Server<ClientToServerEvents, ServerToClientEvents>;
type TypedSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

const VALID_DIRECTIONS = new Set<SwingDirection>([
  'straight',
  'left',
  'right',
  'up',
  'down',
  'pull',
  'cut',
  'late_cut',
]);

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function sanitizeSwingEvent(raw: SwingEvent): SwingEvent | null {
  if (!raw || typeof raw.sessionId !== 'string') return null;
  if (!isFiniteNumber(raw.intensity) || !isFiniteNumber(raw.angleDeg) || !isFiniteNumber(raw.elevationDeg)) {
    return null;
  }
  const intensity = Math.max(0, Math.min(1, raw.intensity));
  if (intensity < 0.08) return null;

  const angleDeg = Math.max(-80, Math.min(80, raw.angleDeg));
  const elevationDeg = Math.max(-30, Math.min(65, raw.elevationDeg));
  const swingSpeed = isFiniteNumber(raw.swingSpeed) ? Math.max(1, Math.min(50, raw.swingSpeed)) : 18;
  const durationMs = isFiniteNumber(raw.durationMs) ? Math.max(40, Math.min(1500, raw.durationMs)) : 220;
  const direction: SwingDirection = VALID_DIRECTIONS.has(raw.direction) ? raw.direction : 'straight';
  const source =
    raw.source === 'motion' || raw.source === 'touch' || raw.source === 'mouse' || raw.source === 'keyboard'
      ? raw.source
      : 'motion';

  return {
    sessionId: raw.sessionId.trim().toUpperCase(),
    intensity,
    direction,
    angleDeg,
    elevationDeg,
    swingSpeed,
    durationMs,
    timestamp: isFiniteNumber(raw.timestamp) ? raw.timestamp : Date.now(),
    source,
    clientBallElapsedMs: isFiniteNumber(raw.clientBallElapsedMs) ? raw.clientBallElapsedMs : undefined,
  };
}

export function registerSocketHandlers(io: TypedIO, sessions: SessionManager): void {
  io.on('connection', (socket: TypedSocket) => {
    socket.on('create-session', (payload, ack) => {
      try {
        const managed = sessions.createSession(socket.id, payload?.sessionId);
        socket.join(managed.info.sessionId);
        ack?.({ ok: true, session: managed.info });
      } catch (err) {
        ack?.({ ok: false, error: err instanceof Error ? err.message : 'Failed to create session' });
      }
    });

    socket.on('join-session', (payload, ack) => {
      if (!payload?.sessionId || typeof payload.sessionId !== 'string') {
        ack?.({ ok: false, code: 'INVALID', error: 'Missing session ID.' });
        return;
      }
      const res = sessions.joinController(
        payload.sessionId,
        socket.id,
        payload.deviceLabel,
        payload.reconnectToken,
      );
      if (!res.ok) {
        ack?.({ ok: false, code: res.code, error: res.error });
        return;
      }

      const { session, reconnectToken, isReconnect } = res;
      socket.join(session.info.sessionId);
      ack?.({ ok: true, session: session.info, reconnectToken });

      // Notify desktop and controller
      io.to(session.info.sessionId).emit('session-connected', { session: session.info });
      if (isReconnect && session.desktopSocketId) {
        io.to(session.desktopSocketId).emit('peer-reconnected', {
          sessionId: session.info.sessionId,
          role: 'controller',
        });
      }
    });

    socket.on('controller-ready', (payload) => {
      const session = sessions.getSession(payload?.sessionId);
      if (!session || session.controllerSocketId !== socket.id) return;
      session.info.controllerReady = Boolean(payload.ready);
      if (payload.sensorMode) session.info.controllerSensorMode = payload.sensorMode;
      if (payload.battery !== undefined) session.info.controllerBattery = payload.battery;
      io.to(session.info.sessionId).emit('controller-ready', {
        sessionId: session.info.sessionId,
        ready: session.info.controllerReady,
        sensorMode: payload.sensorMode,
        battery: payload.battery,
      });
    });

    socket.on('controller-status', (payload) => {
      const session = sessions.getSession(payload?.sessionId);
      if (!session || session.controllerSocketId !== socket.id) return;
      if (payload.sensorMode) session.info.controllerSensorMode = payload.sensorMode;
      if (payload.battery !== undefined) session.info.controllerBattery = payload.battery;
      if (session.desktopSocketId) {
        io.to(session.desktopSocketId).emit('controller-status', payload);
      }
    });

    socket.on('settings-sync', (payload) => {
      const session = sessions.getSession(payload?.sessionId);
      if (!session || session.desktopSocketId !== socket.id) return;
      if (session.controllerSocketId) {
        io.to(session.controllerSocketId).emit('settings-sync', payload);
      }
    });

    socket.on('calibration-start', (payload) => {
      const session = sessions.getSession(payload?.sessionId);
      if (!session) return;
      io.to(session.info.sessionId).emit('calibration-start', { sessionId: session.info.sessionId });
    });

    socket.on('calibration-complete', (payload) => {
      const session = sessions.getSession(payload?.sessionId);
      if (!session || !payload.profile) return;
      session.info.controllerCalibrated = true;
      session.calibrationProfile = payload.profile;
      io.to(session.info.sessionId).emit('calibration-complete', {
        sessionId: session.info.sessionId,
        profile: payload.profile,
      });
    });

    socket.on('swing-detected', (rawEvent) => {
      const clean = sanitizeSwingEvent(rawEvent);
      if (!clean) {
        socket.emit('server-error', { message: 'Ignored malformed swing event.', code: 'BAD_SWING' });
        return;
      }
      const session = sessions.getSession(clean.sessionId);
      if (!session) {
        socket.emit('session-expired', { sessionId: clean.sessionId });
        return;
      }
      // Enforce controller ownership (when coming from non-desktop socket)
      if (session.controllerSocketId !== socket.id && session.desktopSocketId !== socket.id) {
        return;
      }
      // Rate limit excessive swing spam
      if (!sessions.canAcceptSwing(clean.sessionId, 200)) {
        return;
      }
      if (session.desktopSocketId) {
        io.to(session.desktopSocketId).emit('swing-detected', clean);
      }
    });

    socket.on('ball-delivered', (payload) => {
      const session = sessions.getSession(payload?.sessionId);
      if (!session || session.desktopSocketId !== socket.id) return;
      if (session.controllerSocketId) {
        io.to(session.controllerSocketId).emit('ball-delivered', payload);
      }
    });

    socket.on('shot-result', (payload) => {
      const session = sessions.getSession(payload?.sessionId);
      if (!session || session.desktopSocketId !== socket.id) return;
      if (session.controllerSocketId) {
        io.to(session.controllerSocketId).emit('shot-result', payload);
      }
    });

    socket.on('score-update', (payload) => {
      const session = sessions.getSession(payload?.sessionId);
      if (!session || session.desktopSocketId !== socket.id) return;
      if (session.controllerSocketId) {
        io.to(session.controllerSocketId).emit('score-update', payload);
      }
    });

    socket.on('game-over', (payload) => {
      const session = sessions.getSession(payload?.sessionId);
      if (!session || session.desktopSocketId !== socket.id) return;
      if (session.controllerSocketId) {
        io.to(session.controllerSocketId).emit('game-over', payload);
      }
    });

    socket.on('heartbeat', (payload) => {
      if (!payload?.sessionId || !payload?.role) return;
      sessions.recordHeartbeat(socket.id, payload.role, payload.sessionId);
      socket.emit('heartbeat-ack', { serverTs: Date.now() });
    });

    socket.on('disconnect', (reason) => {
      const result = sessions.handleDisconnect(socket.id);
      if (!result) return;
      const { session, role } = result;
      io.to(session.info.sessionId).emit('peer-disconnected', {
        sessionId: session.info.sessionId,
        role,
        reason,
      });
    });
  });

  // Periodic cleanup of expired sessions
  const cleanupTimer = setInterval(() => {
    for (const id of sessions.getExpiredSessions()) {
      io.to(id).emit('session-expired', { sessionId: id });
      sessions.deleteSession(id);
    }
  }, 30_000);
  cleanupTimer.unref?.();
}
