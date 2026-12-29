import crypto from 'node:crypto';
import type { CalibrationProfile, SessionInfo } from '@creasestrike/shared';

const ID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface ManagedSession {
  info: SessionInfo;
  desktopSocketId: string | null;
  controllerSocketId: string | null;
  controllerReconnectToken: string | null;
  /** Lets the same game page take its session back after a dropped connection. */
  desktopToken: string;
  calibrationProfile: CalibrationProfile | null;
  lastHeartbeatDesktop: number;
  lastHeartbeatController: number;
  /** The stroke being reported, how many readings of it have come, and when it began. */
  swing: { id: number; count: number; at: number };
}

export class SessionManager {
  private sessions = new Map<string, ManagedSession>();
  private socketToSession = new Map<string, { sessionId: string; role: 'desktop' | 'controller' }>();
  private readonly ttlMs: number;

  constructor(ttlMs = 30 * 60 * 1000) {
    this.ttlMs = ttlMs;
  }

  generateId(length = 6): string {
    let attempt = '';
    do {
      attempt = Array.from(crypto.randomBytes(length))
        .map((b) => ID_CHARS[b % ID_CHARS.length])
        .join('');
    } while (this.sessions.has(attempt));
    return attempt;
  }

  normalizeId(raw: string): string {
    return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  createSession(desktopSocketId: string, requestedId?: string, desktopToken?: string): ManagedSession {
    const cleanRequested = requestedId ? this.normalizeId(requestedId) : '';
    const mine = cleanRequested ? this.getSession(cleanRequested) : undefined;
    if (mine && desktopToken && mine.desktopToken === desktopToken) {
      const old = this.socketToSession.get(desktopSocketId);
      if (old && old.sessionId !== cleanRequested) this.handleDisconnect(desktopSocketId);
      if (mine.desktopSocketId) this.socketToSession.delete(mine.desktopSocketId);
      mine.desktopSocketId = desktopSocketId;
      mine.info.desktopConnected = true;
      mine.info.expiresAt = Date.now() + this.ttlMs;
      this.socketToSession.set(desktopSocketId, { sessionId: cleanRequested, role: 'desktop' });
      return mine;
    }
    const sessionId =
      cleanRequested.length >= 4 && cleanRequested.length <= 12 && !this.sessions.has(cleanRequested)
        ? cleanRequested
        : this.generateId(6);

    const now = Date.now();
    const session: ManagedSession = {
      info: {
        sessionId,
        createdAt: now,
        expiresAt: now + this.ttlMs,
        desktopConnected: true,
        controllerConnected: false,
        controllerReady: false,
        controllerCalibrated: false,
      },
      desktopSocketId,
      controllerSocketId: null,
      controllerReconnectToken: null,
      // After a server restart the page brings its old token, so its own phone and tab still match
      desktopToken: desktopToken && /^[0-9a-f]{32}$/.test(desktopToken) ? desktopToken : crypto.randomBytes(16).toString('hex'),
      calibrationProfile: null,
      lastHeartbeatDesktop: now,
      lastHeartbeatController: 0,
      swing: { id: -1, count: 0, at: 0 },
    };

    // Detach any prior session owned by this socket
    const prev = this.socketToSession.get(desktopSocketId);
    if (prev && prev.sessionId !== sessionId) {
      this.handleDisconnect(desktopSocketId);
    }

    this.sessions.set(sessionId, session);
    this.socketToSession.set(desktopSocketId, { sessionId, role: 'desktop' });
    return session;
  }

  /** Takes over a session that another copy of the server was looking after. Its game page is not connected yet. */
  adopt(saved: ManagedSession): void {
    const id = saved.info.sessionId;
    this.sessions.set(id, { ...saved, desktopSocketId: null, info: { ...saved.info, desktopConnected: false } });
    if (saved.controllerSocketId) this.socketToSession.set(saved.controllerSocketId, { sessionId: id, role: 'controller' });
  }

  all(): Iterable<ManagedSession> { return this.sessions.values(); }

  getSession(sessionId: string): ManagedSession | undefined {
    const id = this.normalizeId(sessionId);
    const session = this.sessions.get(id);
    if (!session) return undefined;
    if (Date.now() > session.info.expiresAt) {
      this.deleteSession(id);
      return undefined;
    }
    return session;
  }

  joinController(
    sessionId: string,
    controllerSocketId: string,
    deviceLabel?: string,
    reconnectToken?: string,
  ):
    | { ok: true; session: ManagedSession; reconnectToken: string; isReconnect: boolean }
    | { ok: false; code: 'NOT_FOUND' | 'EXPIRED' | 'OCCUPIED' | 'INVALID'; error: string } {
    const id = this.normalizeId(sessionId);
    if (!id || id.length < 4) {
      return { ok: false, code: 'INVALID', error: 'Invalid session ID.' };
    }

    const raw = this.sessions.get(id);
    if (!raw) {
      return { ok: false, code: 'NOT_FOUND', error: 'Game session not found. Scan a fresh QR code.' };
    }
    if (Date.now() > raw.info.expiresAt) {
      this.deleteSession(id);
      return { ok: false, code: 'EXPIRED', error: 'This game session has expired.' };
    }

    const isSameToken = Boolean(reconnectToken && raw.controllerReconnectToken === reconnectToken);
    const isSameSocket = raw.controllerSocketId === controllerSocketId;

    if (raw.info.controllerConnected && !isSameToken && !isSameSocket) {
      return {
        ok: false,
        code: 'OCCUPIED',
        error: 'A phone controller is already connected to this game session.',
      };
    }

    const token = isSameToken && reconnectToken ? reconnectToken : crypto.randomBytes(16).toString('hex');
    const isReconnect = isSameToken;
    if (!isReconnect) {
      raw.calibrationProfile = null;
      raw.info.controllerCalibrated = false;
    }

    // Clean up old socket mapping if reconnecting on a new socket ID
    if (raw.controllerSocketId && raw.controllerSocketId !== controllerSocketId) {
      this.socketToSession.delete(raw.controllerSocketId);
    }

    raw.controllerSocketId = controllerSocketId;
    raw.controllerReconnectToken = token;
    raw.info.controllerConnected = true;
    raw.info.controllerDeviceLabel = deviceLabel?.slice(0, 64) || raw.info.controllerDeviceLabel || 'Smartphone';
    raw.info.expiresAt = Date.now() + this.ttlMs;
    raw.lastHeartbeatController = Date.now();

    this.socketToSession.set(controllerSocketId, { sessionId: id, role: 'controller' });

    return { ok: true, session: raw, reconnectToken: token, isReconnect };
  }

  recordHeartbeat(socketId: string, role: 'desktop' | 'controller', sessionId: string): boolean {
    const session = this.getSession(sessionId);
    if (!session) return false;
    const now = Date.now();
    if (role === 'desktop' && session.desktopSocketId === socketId) {
      session.lastHeartbeatDesktop = now;
      session.info.expiresAt = now + this.ttlMs;
      return true;
    }
    if (role === 'controller' && session.controllerSocketId === socketId) {
      session.lastHeartbeatController = now;
      session.info.expiresAt = now + this.ttlMs;
      return true;
    }
    return false;
  }

  handleDisconnect(socketId: string): { session: ManagedSession; role: 'desktop' | 'controller' } | null {
    const mapping = this.socketToSession.get(socketId);
    if (!mapping) return null;
    this.socketToSession.delete(socketId);

    const session = this.sessions.get(mapping.sessionId);
    if (!session) return null;

    if (mapping.role === 'desktop' && session.desktopSocketId === socketId) {
      session.info.desktopConnected = false;
      session.desktopSocketId = null;
      // Give 2 minutes grace period before expiry for desktop reloads
      session.info.expiresAt = Math.min(session.info.expiresAt, Date.now() + 2 * 60 * 1000);
    } else if (mapping.role === 'controller' && session.controllerSocketId === socketId) {
      session.info.controllerConnected = false;
      session.info.controllerReady = false;
      session.controllerSocketId = null;
    }

    return { session, role: mapping.role };
  }

  /** One stroke may be reported a few times as it develops, but strokes themselves cannot come in a flood. */
  canAcceptSwing(session: ManagedSession, id: number | null, now = Date.now()): boolean {
    const { swing } = session;
    if (id !== null && id === swing.id) return ++swing.count <= 6;
    if (now - swing.at < 150) return false;
    session.swing = { id: id ?? -1, count: 1, at: now };
    return true;
  }

  getExpiredSessions(): string[] {
    const now = Date.now();
    const expired: string[] = [];
    for (const [id, session] of this.sessions.entries()) {
      if (now > session.info.expiresAt) {
        expired.push(id);
      }
    }
    return expired;
  }

  deleteSession(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    if (session.desktopSocketId) this.socketToSession.delete(session.desktopSocketId);
    if (session.controllerSocketId) this.socketToSession.delete(session.controllerSocketId);
    this.sessions.delete(sessionId);
  }

  stats() {
    let activeControllers = 0;
    for (const s of this.sessions.values()) {
      if (s.info.controllerConnected) activeControllers++;
    }
    return {
      activeSessions: this.sessions.size,
      activeControllers,
    };
  }
}
