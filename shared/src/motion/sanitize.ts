import type { MotionBatch } from '../events/socket.js';
import type { ShotType, SwingDirection, SwingEvent } from '../types/game.js';
import type { CalibrationProfile, CalibrationProgress, MotionSwing, Triple } from './motion.js';

// Checks on what a phone sends. The server uses them, and so does the game page for messages that reach it directly.

const DIRECTIONS = new Set<SwingDirection>(['straight', 'left', 'right', 'up', 'down', 'pull', 'cut', 'late_cut']);
const MOTION_SHOTS = new Set<ShotType>([
  'straight_drive', 'cover_drive', 'on_drive', 'lofted_shot', 'pull_shot', 'hook_shot', 'sweep_shot', 'cut_shot', 'square_cut', 'late_cut', 'defensive',
]);
/** A swing this old is about a ball that has gone, ms. */
export const STALE_SWING_MS = 700;

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const within = (v: unknown, lo: number, hi: number, other: number) => (num(v) ? clamp(v, lo, hi) : other);

export function cleanSwing(raw: SwingEvent, now = Date.now()): SwingEvent | 'stale' | null {
  if (!raw || typeof raw !== 'object' || typeof raw.sessionId !== 'string') return null;
  if (!num(raw.intensity) || !num(raw.angleDeg) || !num(raw.elevationDeg)) return null;
  const source = raw.source === 'touch' ? 'touch' : 'motion';
  let motion: MotionSwing | undefined;
  if (raw.motion) {
    const cleaned = cleanMotion(raw.motion);
    if (!cleaned) return null;
    // Two-way: a wrong clock must not put a swing in the future either
    if (Math.abs(now - cleaned.impactAt) > STALE_SWING_MS) return 'stale';
    motion = cleaned;
  } else if (raw.intensity < 0.08) return null;
  return {
    sessionId: raw.sessionId.trim().toUpperCase().slice(0, 12),
    intensity: clamp(raw.intensity, 0, 1),
    direction: DIRECTIONS.has(raw.direction) ? raw.direction : 'straight',
    angleDeg: clamp(raw.angleDeg, -180, 180),
    elevationDeg: clamp(raw.elevationDeg, -90, 90),
    swingSpeed: within(raw.swingSpeed, 1, 50, 18),
    durationMs: within(raw.durationMs, 0, 3000, 220),
    timestamp: num(raw.timestamp) ? raw.timestamp : now,
    source,
    motion,
  };
}

function cleanMotion(m: MotionSwing): MotionSwing | null {
  if (typeof m !== 'object' || !Number.isInteger(m.id) || !Number.isInteger(m.revision) || !MOTION_SHOTS.has(m.shot)) return null;
  if (![m.startAt, m.impactAt, m.pathYawDeg, m.attackDeg, m.faceOpenDeg, m.peakDps].every(num)) return null;
  return {
    id: m.id, revision: m.revision, final: m.final === true, shot: m.shot,
    confidence: within(m.confidence, 0, 1, 0), startAt: m.startAt, impactAt: m.impactAt,
    pathYawDeg: clamp(m.pathYawDeg, -180, 180), attackDeg: clamp(m.attackDeg, -120, 120), faceOpenDeg: clamp(m.faceOpenDeg, -40, 40),
    peakDps: clamp(m.peakDps, 0, 4000), accel: within(m.accel, 0, 200, 0), rotationDeg: within(m.rotationDeg, 0, 360, 0),
  };
}

const triple = (v: unknown): Triple | null => (Array.isArray(v) && v.length === 3 && v.every(num) ? [clamp(v[0], -1, 1), clamp(v[1], -1, 1), clamp(v[2], -1, 1)] : null);

export function cleanPose(p: unknown): number[] | null {
  return Array.isArray(p) && p.length === 6 && p.every(num) ? p.map((v) => clamp(v, -1, 1)) : null;
}

export function cleanProfile(p: CalibrationProfile | undefined): CalibrationProfile | null {
  if (!p || typeof p !== 'object' || p.version !== 2 || !p.conventions) return null;
  const [toe, face, stanceToe, stanceFace] = [p.toe, p.face, p.stanceToe, p.stanceFace].map(triple);
  if (!toe || !face || !stanceToe || !stanceFace) return null;
  return {
    version: 2, handedness: p.handedness === 'left' ? 'left' : 'right',
    conventions: {
      gyroOrder: p.conventions.gyroOrder === 'zxy' ? 'zxy' : 'xyz',
      gyroUnit: p.conventions.gyroUnit === 'rad' ? 'rad' : 'deg',
      accelSign: p.conventions.accelSign === -1 ? -1 : 1,
    },
    toe, face, stanceToe, stanceFace,
    noiseDps: within(p.noiseDps, 0, 60, 3), noiseAccel: within(p.noiseAccel, 0, 10, 0.2),
    typicalPeakDps: within(p.typicalPeakDps, 200, 2000, 650), riseMs: within(p.riseMs, 5, 200, 55), levelDeg: within(p.levelDeg, -45, 45, 0),
    practiceSwings: within(p.practiceSwings, 0, 20, 0), sampleHz: within(p.sampleHz, 0, 1000, 0), calibratedAt: within(p.calibratedAt, 0, 1e15, 0),
  };
}

const STEPS = new Set(['aim', 'stance', 'swings', 'done', 'failed']);
export function cleanProgress(p: CalibrationProgress | undefined): CalibrationProgress | null {
  if (!p || typeof p !== 'object' || !STEPS.has(p.step)) return null;
  return { step: p.step, progress: within(p.progress, 0, 1, 0), swings: within(p.swings, 0, 20, 0), message: String(p.message ?? '').slice(0, 160) };
}

export function cleanBatch(b: MotionBatch, sessionId: string): MotionBatch | null {
  if (!b || !Array.isArray(b.rows) || b.rows.length > 200) return null;
  if (!b.rows.every((r) => Array.isArray(r) && r.length === 10 && r.every((v) => v === null || num(v)))) return null;
  return { sessionId, rows: b.rows, state: String(b.state).slice(0, 24), sensorDelayMs: within(b.sensorDelayMs, 0, 5000, 0), hz: within(b.hz, 0, 1000, 0) };
}
