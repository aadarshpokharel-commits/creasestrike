import type {
  ClientToServerEvents, BallOutcome, BatteryInfo, CalibrationProfile, CalibrationProgress, ConnectionStatus, DirectSignal, MotionSettings, ScoreState, SwingEvent,
} from '@creasestrike/shared';
import { getSocket } from '../../services/socketClient';
import { ServerClock } from '../../services/serverClock';
import { DirectLink } from '../../services/directLink';
import { ConnectionRenewal } from '../../services/renewal';
import { angleBetween, clamp } from '../math';
import type { RecognisedSwing } from '../MotionPipeline';
import type { BatState, RawSample } from '../types';
import { toRow } from '../debug/recording';

const POSE_EVERY_MS = 33;
const JOIN_AGAIN_MS = 1500;

export interface ControllerEvents {
  onStatus(status: ConnectionStatus, message: string): void;
  onBall(): void;
  onResult(outcome: BallOutcome): void;
  onScore(score: ScoreState): void;
  onSettings(motion: MotionSettings, handedness: 'right' | 'left'): void;
}

/** Everything the phone says to the game and hears back. Only finished readings are sent, never the raw sensor stream. */
export class MobileControllerSocket {
  readonly socket = getSocket();
  readonly clock = new ServerClock(this.socket);
  readonly direct: DirectLink;
  private renewal = new ConnectionRenewal(this.socket, 0.65);
  private asks = new Map<number, (t: number) => void>();
  private asked = 0;
  private quietly: number | undefined;
  sessionId = '';
  /** The motion dashboard is open on the computer and wants raw readings. */
  debugging = false;
  private ready: { mode: 'motion' | 'touch' } | null = null;
  private battery: BatteryInfo | null = null;
  private profile: CalibrationProfile | null = null;
  private retry: number | undefined;
  private beat: number | undefined;
  private poseAt = 0;
  private sentToe: [number, number, number] = [0, 0, 0];
  private sentFace: [number, number, number] = [0, 0, 0];
  private rows: (number | null)[][] = [];
  private rowsAt = 0;
  private joined = false;

  constructor(private events: ControllerEvents) {
    const { socket } = this;
    this.direct = new DirectLink(
      (s) => socket.emit('direct-signal', { ...s, sessionId: this.sessionId }),
      ({ event, payload }) => {
        const p = payload as { n?: number; t?: number } | null;
        if (event !== 'time' || typeof p?.t !== 'number') return;
        this.asks.get(p.n!)?.(p.t);
      },
      (open) => { this.clock.askDirectly(open ? this.askGame : null); if (open) this.events.onStatus('connected', ''); },
    );
    socket.on('direct-signal', this.onSignal);
    socket.on('connect', this.join);
    socket.on('disconnect', this.lost);
    socket.on('ball-delivered', this.onBall);
    socket.on('shot-result', this.onResult);
    socket.on('score-update', this.onScore);
    socket.on('settings-sync', this.onSettings);
    socket.on('session-expired', this.onExpired);
    socket.on('peer-disconnected', this.onPeerGone);
    socket.on('peer-reconnected', this.onPeerBack);
    socket.on('motion-debug', this.onDebug);
    this.clock.start();
    this.beat = window.setInterval(() => {
      if (this.live) socket.emit('heartbeat', { sessionId: this.sessionId, role: 'controller', ts: Date.now() });
    }, 15_000);
  }

  dispose(): void {
    const { socket } = this;
    window.clearInterval(this.beat);
    window.clearTimeout(this.retry);
    window.clearTimeout(this.quietly);
    this.renewal.stop();
    this.direct.close();
    this.clock.stop();
    socket.off('direct-signal', this.onSignal);
    socket.off('connect', this.join);
    socket.off('disconnect', this.lost);
    socket.off('ball-delivered', this.onBall);
    socket.off('shot-result', this.onResult);
    socket.off('score-update', this.onScore);
    socket.off('settings-sync', this.onSettings);
    socket.off('session-expired', this.onExpired);
    socket.off('peer-disconnected', this.onPeerGone);
    socket.off('peer-reconnected', this.onPeerBack);
    socket.off('motion-debug', this.onDebug);
  }

  get live(): boolean { return this.joined && this.socket.connected; }
  /** Strokes can reach the game, one way or the other. */
  get reachable(): boolean { return this.direct.open || this.live; }

  private onSignal = (s: DirectSignal) => void this.direct.receive(s);
  private askGame = () => new Promise<number>((ok, no) => {
    const n = ++this.asked;
    const timer = window.setTimeout(() => { this.asks.delete(n); no(new Error('no answer')); }, 2000);
    this.asks.set(n, (t) => { window.clearTimeout(timer); this.asks.delete(n); ok(t); });
    if (!this.direct.send('time', { n }, true)) { window.clearTimeout(timer); this.asks.delete(n); no(new Error('no link')); }
  });

  connect(session: string): void {
    this.sessionId = session.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (this.sessionId.length < 4) {
      this.sessionId = '';
      this.events.onStatus('disconnected', 'Enter the 6-letter code shown on the computer.');
      return;
    }
    this.events.onStatus('connecting', '');
    if (this.socket.connected) this.join();
  }

  private join = (): void => {
    if (!this.sessionId) return;
    window.clearTimeout(this.retry);
    const { sessionId } = this;
    const key = `creasestrike.token.${sessionId}`;
    const ua = navigator.userAgent;
    const deviceLabel = /iPhone/i.test(ua) ? 'iPhone' : /iPad/i.test(ua) ? 'iPad' : /Android/i.test(ua) ? 'Android phone' : 'Browser';
    this.clock.burst();
    this.socket.emit('join-session', { sessionId, deviceLabel, reconnectToken: sessionStorage.getItem(key) ?? undefined }, (res) => {
      if (sessionId !== this.sessionId) return;
      if (res.ok) {
        if (res.reconnectToken) sessionStorage.setItem(key, res.reconnectToken);
        this.joined = true;
        this.renewal.arm(sessionId, res.maxConnectionMs);
        this.events.onStatus('connected', '');
        this.sayReady();
        if (this.profile) this.socket.emit('calibration-complete', { sessionId, profile: this.profile });
        return;
      }
      this.joined = false;
      const code = res.code;
      if (!this.direct.open || code === 'EXPIRED') this.events.onStatus(code === 'EXPIRED' ? 'session_expired' : 'reconnecting', res.error ?? 'Could not join the game.');
      // After a hiccup the computer may simply not be back yet
      if (code !== 'INVALID') this.retry = window.setTimeout(this.join, JOIN_AGAIN_MS);
    });
  };

  private lost = () => { this.joined = false; if (!this.renewal.active && !this.direct.open) this.events.onStatus('reconnecting', 'Connection lost. Trying again.'); };
  private onBall = () => this.events.onBall();
  private onResult = ({ outcome }: { outcome: BallOutcome }) => {
    this.events.onResult(outcome);
    window.clearTimeout(this.quietly);
    this.quietly = window.setTimeout(() => this.renewal.quiet(), 1200);
  };
  private onScore = ({ score }: { score: ScoreState }) => this.events.onScore(score);
  private onSettings = (p: { motion: MotionSettings; handedness: 'right' | 'left' }) => this.events.onSettings(p.motion, p.handedness);
  private onExpired = () => { this.joined = false; this.events.onStatus('session_expired', 'This game has ended. Scan the new code on the computer.'); };
  private onPeerGone = (p: { role: string }) => { if (p.role === 'desktop' && !this.direct.open) this.events.onStatus('reconnecting', 'Waiting for the computer to come back.'); };
  private onPeerBack = (p: { role: string }) => { if (p.role === 'desktop') { this.events.onStatus('connected', ''); this.clock.burst(); this.sayReady(); } };
  private onDebug = (p: { on: boolean }) => { this.debugging = p.on; this.rows = []; };

  setReady(mode: 'motion' | 'touch' | null): void {
    this.ready = mode ? { mode } : null;
    this.sayReady();
  }
  private sayReady(): void {
    if (!this.live) return;
    this.socket.emit('controller-ready', { sessionId: this.sessionId, ready: this.ready !== null, sensorMode: this.ready?.mode, battery: this.battery });
  }

  setBattery(battery: BatteryInfo): void {
    this.battery = battery;
    if (this.live) this.socket.emit('controller-status', { sessionId: this.sessionId, battery });
  }

  sendSettings(motion: MotionSettings, handedness: 'right' | 'left'): void {
    if (this.live) this.socket.emit('settings-sync', { sessionId: this.sessionId, motion, handedness });
  }

  calibrationStarted(): void { if (this.live) this.socket.emit('calibration-start', { sessionId: this.sessionId }); }
  calibrationProgress(progress: CalibrationProgress): void {
    if (this.live) this.socket.emit('calibration-progress', { sessionId: this.sessionId, progress });
  }
  setProfile(profile: CalibrationProfile): void {
    this.profile = profile;
    if (this.live) this.socket.emit('calibration-complete', { sessionId: this.sessionId, profile });
  }

  // ---- strokes. Nothing is queued while offline: a late swing would hit the wrong ball ----

  notice(id: number): void { this.quick('swing-notice', { sessionId: this.sessionId, id }); }
  cancel(id: number): void { this.quick('swing-cancel', { sessionId: this.sessionId, id }); }

  /** Straight to the game if possible, otherwise through the server. */
  private quick<E extends 'swing-notice' | 'swing-cancel' | 'swing-detected' | 'bat-pose' | 'motion-samples'>(event: E, payload: Parameters<ClientToServerEvents[E]>[0]): boolean {
    if (this.direct.send(event, payload)) return true;
    if (!this.live) return false;
    const via = (event === 'bat-pose' ? this.socket.volatile : this.socket) as { emit(event: string, payload: unknown): void };
    via.emit(event, payload);
    return true;
  }

  swing(s: RecognisedSwing): boolean {
    const m = s.motion;
    return this.quick('swing-detected', {
      sessionId: this.sessionId,
      intensity: s.power,
      direction: s.direction,
      angleDeg: m.pathYawDeg,
      elevationDeg: clamp(m.attackDeg, -30, 65),
      swingSpeed: 8 + s.power * 26,
      durationMs: clamp(m.impactAt - m.startAt, 0, 3000),
      timestamp: this.clock.now(),
      source: 'motion',
      motion: { ...m, startAt: this.clock.toServer(m.startAt), impactAt: this.clock.toServer(m.impactAt) },
    });
  }

  swipe(event: Omit<SwingEvent, 'sessionId' | 'timestamp' | 'source'>): boolean {
    return this.quick('swing-detected', { ...event, sessionId: this.sessionId, timestamp: this.clock.now(), source: 'touch' });
  }

  /** Shows the bat moving on screen. Thirty times a second at most, and not at all while it is still. */
  pose(b: BatState): void {
    if (!this.reachable || b.t - this.poseAt < POSE_EVERY_MS) return;
    if (b.t - this.poseAt < 500 && angleBetween(b.toe, this.sentToe) < 0.7 && angleBetween(b.face, this.sentFace) < 1) return;
    this.poseAt = b.t;
    for (let i = 0; i < 3; i++) { this.sentToe[i] = b.toe[i]; this.sentFace[i] = b.face[i]; }
    const round = (v: number) => Math.round(v * 1000) / 1000;
    this.quick('bat-pose', { sessionId: this.sessionId, p: [...b.toe.map(round), ...b.face.map(round)] });
  }

  raw(s: RawSample, state: string, hz: number, sensorDelayMs: number): void {
    if (!this.debugging || !this.reachable) return;
    this.rows.push(toRow(s));
    if (s.t - this.rowsAt < 100) return;
    this.rowsAt = s.t;
    this.quick('motion-samples', { sessionId: this.sessionId, rows: this.rows, state, hz, sensorDelayMs });
    this.rows = [];
  }
}
