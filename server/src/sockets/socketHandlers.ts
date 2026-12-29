import type { Server, Socket } from 'socket.io';
import { cleanMotionSettings, type ClientToServerEvents, type ServerToClientEvents } from '@creasestrike/shared';
import type { ManagedSession, SessionManager } from '../sessions/sessionManager.js';
import { cleanBatch, cleanPose, cleanProfile, cleanProgress, cleanSwing } from './sanitize.js';

type TypedIO = Server<ClientToServerEvents, ServerToClientEvents>;
type TypedSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

export function registerSocketHandlers(io: TypedIO, sessions: SessionManager): void {
  io.on('connection', (socket: TypedSocket) => {
    /** The session this socket is the phone of. */
    const asPhone = (id: unknown): ManagedSession | null => {
      const session = typeof id === 'string' ? sessions.getSession(id) : undefined;
      return session && session.controllerSocketId === socket.id ? session : null;
    };
    const asGame = (id: unknown): ManagedSession | null => {
      const session = typeof id === 'string' ? sessions.getSession(id) : undefined;
      return session && session.desktopSocketId === socket.id ? session : null;
    };

    socket.on('time-sync', (ack) => {
      if (typeof ack === 'function') ack(Date.now());
    });

    socket.on('create-session', (payload, ack) => {
      try {
        const managed = sessions.createSession(
          socket.id,
          typeof payload?.sessionId === 'string' ? payload.sessionId : undefined,
          typeof payload?.desktopToken === 'string' ? payload.desktopToken : undefined,
        );
        const { sessionId } = managed.info;
        socket.join(sessionId);
        ack?.({ ok: true, session: managed.info, desktopToken: managed.desktopToken, profile: managed.calibrationProfile });
        if (managed.controllerSocketId) io.to(managed.controllerSocketId).emit('peer-reconnected', { sessionId, role: 'desktop' });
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
      const phone = asPhone(payload?.sessionId);
      const session = phone ?? asGame(payload?.sessionId);
      const to = phone ? session?.desktopSocketId : session?.controllerSocketId;
      if (!session || !to) return;
      io.to(to).emit('settings-sync', {
        sessionId: session.info.sessionId,
        motion: cleanMotionSettings(payload.motion),
        handedness: payload.handedness === 'left' ? 'left' : 'right',
      });
    });

    socket.on('calibration-start', (payload) => {
      const session = asPhone(payload?.sessionId);
      if (!session) return;
      session.info.controllerCalibrated = false;
      io.to(session.info.sessionId).emit('calibration-start', { sessionId: session.info.sessionId });
    });

    socket.on('calibration-progress', (payload) => {
      const session = asPhone(payload?.sessionId);
      const progress = cleanProgress(payload?.progress);
      if (!session?.desktopSocketId || !progress) return;
      io.to(session.desktopSocketId).emit('calibration-progress', { sessionId: session.info.sessionId, progress });
    });

    socket.on('calibration-complete', (payload) => {
      const session = asPhone(payload?.sessionId);
      const profile = cleanProfile(payload?.profile);
      if (!session || !profile) return;
      session.info.controllerCalibrated = true;
      session.calibrationProfile = profile;
      io.to(session.info.sessionId).emit('calibration-complete', { sessionId: session.info.sessionId, profile });
    });

    socket.on('swing-notice', (payload) => {
      const session = asPhone(payload?.sessionId);
      if (session?.desktopSocketId && Number.isInteger(payload.id)) {
        io.to(session.desktopSocketId).emit('swing-notice', { sessionId: session.info.sessionId, id: payload.id });
      }
    });

    socket.on('swing-cancel', (payload) => {
      const session = asPhone(payload?.sessionId);
      if (session?.desktopSocketId && Number.isInteger(payload.id)) {
        io.to(session.desktopSocketId).emit('swing-cancel', { sessionId: session.info.sessionId, id: payload.id });
      }
    });

    // Only the newest position matters, so a slow connection may skip some
    socket.on('bat-pose', (payload) => {
      const session = asPhone(payload?.sessionId);
      const p = cleanPose(payload?.p);
      if (session?.desktopSocketId && p) io.to(session.desktopSocketId).volatile.emit('bat-pose', { sessionId: session.info.sessionId, p });
    });

    socket.on('motion-debug', (payload) => {
      const session = asGame(payload?.sessionId);
      if (session?.controllerSocketId) {
        io.to(session.controllerSocketId).emit('motion-debug', { sessionId: session.info.sessionId, on: payload.on === true });
      }
    });

    socket.on('motion-samples', (payload) => {
      const session = asPhone(payload?.sessionId);
      const batch = session && cleanBatch(payload, session.info.sessionId);
      if (session?.desktopSocketId && batch) io.to(session.desktopSocketId).emit('motion-samples', batch);
    });

    socket.on('swing-detected', (rawEvent) => {
      const clean = cleanSwing(rawEvent);
      if (!clean) {
        socket.emit('server-error', { message: 'Ignored malformed swing event.', code: 'BAD_SWING' });
        return;
      }
      if (clean === 'stale') return;
      const session = sessions.getSession(clean.sessionId);
      if (!session) {
        socket.emit('session-expired', { sessionId: clean.sessionId });
        return;
      }
      if (session.controllerSocketId !== socket.id || !session.desktopSocketId) return;
      if (!sessions.canAcceptSwing(session, clean.motion?.id ?? null)) return;
      io.to(session.desktopSocketId).emit('swing-detected', clean);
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
