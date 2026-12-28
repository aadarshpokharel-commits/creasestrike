import type {
  BallOutcome,
  BatteryInfo,
  CalibrationProfile,
  DeliverySpec,
  ScoreState,
  SessionInfo,
  SwingEvent,
} from '../types/game.js';

export interface CreateSessionPayload {
  sessionId?: string;
}

export interface CreateSessionAck {
  ok: boolean;
  session?: SessionInfo;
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
  error?: string;
  code?: 'NOT_FOUND' | 'EXPIRED' | 'OCCUPIED' | 'INVALID';
}

export interface ClientToServerEvents {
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
  'settings-sync': (payload: { sessionId: string; motionSensitivity: number; handedness: 'right' | 'left' }) => void;
  'game-over': (payload: { sessionId: string; score: ScoreState }) => void;
  'heartbeat': (payload: { sessionId: string; role: 'desktop' | 'controller'; ts: number }) => void;
}

export interface ServerToClientEvents {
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
  'settings-sync': (payload: { sessionId: string; motionSensitivity: number; handedness: 'right' | 'left' }) => void;
  'game-over': (payload: { sessionId: string; score: ScoreState }) => void;
  'peer-disconnected': (payload: { sessionId: string; role: 'desktop' | 'controller'; reason: string }) => void;
  'peer-reconnected': (payload: { sessionId: string; role: 'desktop' | 'controller' }) => void;
  'session-expired': (payload: { sessionId: string }) => void;
  'server-error': (payload: { message: string; code?: string }) => void;
  'heartbeat-ack': (payload: { serverTs: number }) => void;
}
