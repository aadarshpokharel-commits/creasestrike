import type {
  BallOutcome,
  BatteryInfo,
  DeliverySpec,
  ScoreState,
  SessionInfo,
  SwingEvent,
} from '../types/game.js';
import type { CalibrationProfile, CalibrationProgress, MotionSettings } from '../motion/motion.js';

/** Either end may change these; the server passes them to the other. */
export interface SettingsSync { sessionId: string; motion: MotionSettings; handedness: 'right' | 'left' }

/** Live readings for the motion dashboard. Only sent while it is open. */
export interface MotionBatch {
  sessionId: string;
  /** t, ax, ay, az, ra, rb, rg, oa, ob, og, exactly as the phone reported them. Missing values are null. */
  rows: (number | null)[][];
  state: string;
  sensorDelayMs: number;
  hz: number;
}

/** One step in setting up a direct link between the phone and the game page, bypassing the server. */
export interface DirectSignal { sessionId: string; kind: 'offer' | 'answer' | 'ice'; /** Which attempt this belongs to. */ attempt: number; data: string }

/** Messages that mean the same in both directions. */
interface MotionEvents {
  'direct-signal': (payload: DirectSignal) => void;
  'swing-notice': (payload: { sessionId: string; id: number }) => void;
  'swing-cancel': (payload: { sessionId: string; id: number }) => void;
  /** Blade and face directions: six numbers. */
  'bat-pose': (payload: { sessionId: string; p: number[] }) => void;
  'motion-samples': (payload: MotionBatch) => void;
  'motion-debug': (payload: { sessionId: string; on: boolean }) => void;
  'calibration-progress': (payload: { sessionId: string; progress: CalibrationProgress }) => void;
  'settings-sync': (payload: SettingsSync) => void;
}

export interface CreateSessionPayload {
  sessionId?: string;
  /** Proves this is the same game page coming back. */
  desktopToken?: string;
}

export interface CreateSessionAck {
  ok: boolean;
  session?: SessionInfo;
  desktopToken?: string;
  profile?: CalibrationProfile | null;
  /** Some hosts cut every connection after a while. Renew it before then. */
  maxConnectionMs?: number;
  error?: string;
}

export interface JoinSessionPayload {
  sessionId: string;
  deviceLabel?: string;
  reconnectToken?: string;
}

export interface JoinSessionAck {
  ok: boolean;
  session?: SessionInfo;
  reconnectToken?: string;
  maxConnectionMs?: number;
  error?: string;
  code?: 'NOT_FOUND' | 'EXPIRED' | 'OCCUPIED' | 'INVALID';
}

export interface ClientToServerEvents extends MotionEvents {
  /** This connection is about to be replaced on purpose, so the other side need not be told. */
  'renewing': (payload: { sessionId: string }, ack: (ok: boolean) => void) => void;
  'time-sync': (ack: (serverTs: number) => void) => void;
  'create-session': (
    payload: CreateSessionPayload,
    ack: (res: CreateSessionAck) => void,
  ) => void;
  'join-session': (
    payload: JoinSessionPayload,
    ack: (res: JoinSessionAck) => void,
  ) => void;
  'controller-ready': (payload: {
    sessionId: string;
    ready: boolean;
    sensorMode?: 'motion' | 'touch';
    battery?: BatteryInfo | null;
  }) => void;
  'controller-status': (payload: {
    sessionId: string;
    battery?: BatteryInfo | null;
    sensorMode?: 'motion' | 'touch';
  }) => void;
  'calibration-start': (payload: { sessionId: string }) => void;
  'calibration-complete': (payload: { sessionId: string; profile: CalibrationProfile }) => void;
  'swing-detected': (payload: SwingEvent) => void;
  'ball-delivered': (payload: { sessionId: string; delivery: DeliverySpec }) => void;
  'shot-result': (payload: { sessionId: string; outcome: BallOutcome }) => void;
  'score-update': (payload: { sessionId: string; score: ScoreState }) => void;
  'game-over': (payload: { sessionId: string; score: ScoreState }) => void;
  'heartbeat': (payload: { sessionId: string; role: 'desktop' | 'controller'; ts: number }) => void;
}

export interface ServerToClientEvents extends MotionEvents {
  'session-connected': (payload: { session: SessionInfo }) => void;
  'controller-ready': (payload: {
    sessionId: string;
    ready: boolean;
    sensorMode?: 'motion' | 'touch';
    battery?: BatteryInfo | null;
  }) => void;
  'controller-status': (payload: {
    sessionId: string;
    battery?: BatteryInfo | null;
    sensorMode?: 'motion' | 'touch';
  }) => void;
  'calibration-start': (payload: { sessionId: string }) => void;
  'calibration-complete': (payload: { sessionId: string; profile: CalibrationProfile }) => void;
  'swing-detected': (payload: SwingEvent) => void;
  'ball-delivered': (payload: { sessionId: string; delivery: DeliverySpec }) => void;
  'shot-result': (payload: { sessionId: string; outcome: BallOutcome }) => void;
  'score-update': (payload: { sessionId: string; score: ScoreState }) => void;
  'game-over': (payload: { sessionId: string; score: ScoreState }) => void;
  'peer-disconnected': (payload: { sessionId: string; role: 'desktop' | 'controller'; reason: string }) => void;
  'peer-reconnected': (payload: { sessionId: string; role: 'desktop' | 'controller' }) => void;
  'session-expired': (payload: { sessionId: string }) => void;
  'server-error': (payload: { message: string; code?: string }) => void;
  'heartbeat-ack': (payload: { serverTs: number }) => void;
}
