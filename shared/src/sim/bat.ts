import { PITCH } from '../constants/game.js';
import type { DeliverySpec, ShotType, SwingEvent, Vec3 } from '../types/game.js';
import { sampleDeliveryPosition } from '../physics/ballTrajectory.js';

/** Blade measured from the sweet spot, metres. */
export const BAT = { TO_SHOULDER: 0.34, TO_TOE: 0.22, HALF_WIDTH: 0.056, HALF_DEPTH: 0.02 } as const;

export type StrokeKind = 'drive' | 'block' | 'pull' | 'cut' | 'sweep';

export interface BatPose {
  /** Sweet spot. */
  sweet: Vec3;
  /** Unit vector from the hands to the toe. */
  toToe: Vec3;
  /** Unit normal of the hitting face. */
  face: Vec3;
}

export interface SwingPlan {
  kind: StrokeKind;
  swing: SwingEvent;
  /** Seconds after release: input received, and bat reaching its hitting position. */
  pressedAt: number;
  hitAt: number;
  /** Input time error in ms against ideal timing. Negative is early. */
  timingErrorMs: number;
  /** Line and height the batter expected when committing to the stroke. */
  expected: { x: number; y: number };
  aim: { yaw: number; pitch: number };
  /** Face turned about the blade, away from the direction of travel, radians. */
  open: number;
  /** The phone is still swinging, so this is a forecast. */
  provisional: boolean;
  sweetAtHit: Vec3;
  /** Rotation speed (rad/s) and swing radius (m). */
  omega: number;
  radius: number;
}

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Piecewise-linear table lookup. */
export function lookup(table: ReadonlyArray<readonly [number, number]>, x: number): number {
  if (x <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    const [x1, y1] = table[i];
    if (x <= x1) {
      const [x0, y0] = table[i - 1];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return table[table.length - 1][1];
}

/** Seconds after release when the bowled ball reaches a point down the pitch. */
export function timeAtZ(spec: DeliverySpec, z: number): number {
  const vz = spec.initialVel.z;
  const tBounce = (spec.bounceZ - spec.releasePos.z) / vz;
  return z <= spec.bounceZ ? (z - spec.releasePos.z) / vz : tBounce + (z - spec.bounceZ) / (vz * 0.94);
}

/** Time from input to the bat reaching the ball. A phone reports a swing that is already under way. */
export const SWING_LEAD: Record<SwingEvent['source'], number> = { keyboard: 0.12, mouse: 0.12, touch: 0.1, motion: 0.05 };

/** What the hands can still correct. Real bat-on-ball timing is a few milliseconds; a key press is not. */
const RESIDUAL_MS = [[0, 0], [62, 5], [135, 17], [225, 48], [400, 220]] as const;

const PITCH_FROM_ELEVATION = [[-20, -7], [6, -4], [18, -3], [28, 12], [38, 31], [60, 46]] as const;

/** How far across the crease each stroke can reach, and the heights it can be played at. */
const REACH: Record<StrokeKind, { x: [number, number]; y: [number, number]; z: number; radius: number }> = {
  drive: { x: [-0.45, 0.78], y: [0.24, 0.95], z: 8.3, radius: 1.1 },
  block: { x: [-0.4, 0.6], y: [0.24, 1.55], z: 8.5, radius: 1.1 },
  pull: { x: [-0.6, 0.32], y: [0.5, 1.75], z: 8.35, radius: 0.95 },
  cut: { x: [0.24, 1.15], y: [0.34, 1.35], z: 8.7, radius: 0.95 },
  sweep: { x: [-0.6, 0.42], y: [0.12, 0.72], z: 8.1, radius: 1 },
};

const KIND_OF_SHOT: Partial<Record<ShotType, StrokeKind>> = {
  defensive: 'block', pull_shot: 'pull', hook_shot: 'pull', cut_shot: 'cut', square_cut: 'cut', late_cut: 'cut', sweep_shot: 'sweep',
};
const isHorizontal = (k: StrokeKind) => k === 'pull' || k === 'cut' || k === 'sweep';

export function strokeKind(s: SwingEvent): StrokeKind {
  if (s.motion) return KIND_OF_SHOT[s.motion.shot] ?? 'drive';
  if (s.direction === 'down' || s.elevationDeg < -4 || s.intensity < 0.28) return 'block';
  if (s.direction === 'pull') return 'pull';
  if (s.direction === 'cut' || s.direction === 'late_cut') return 'cut';
  return 'drive';
}

/** Launch pitch of a straight-bat stroke from how steeply the phone was rising. The first part keeps a drive on the ground. */
const PITCH_FROM_ATTACK = [[-30, -8], [8, -4], [20, 1], [32, 14], [48, 26], [70, 36]] as const;

/** Turns what the phone measured into the line of the stroke, within what a body can do with that stroke. */
function motionAim(kind: StrokeKind, swing: SwingEvent) {
  const m = swing.motion!;
  const { pathYawDeg: yaw, attackDeg: up } = m;
  const flat = clamp(up * 0.6 - 6, -8, 30);
  switch (kind) {
    case 'block': return { yaw: clamp(yaw, -35, 35), pitch: -5, open: m.faceOpenDeg * 0.4 };
    case 'drive': return { yaw: clamp(yaw, -52, 58), pitch: lookup(PITCH_FROM_ATTACK, up), open: m.faceOpenDeg };
    case 'cut': return m.shot === 'late_cut'
      ? { yaw: lookup([[60, 62], [150, 76]], yaw), pitch: Math.min(flat, 8), open: m.faceOpenDeg * 0.4 }
      : { yaw: lookup([[10, 36], [110, 68]], yaw), pitch: flat, open: m.faceOpenDeg * 0.4 };
    default: return { yaw: lookup([[-125, -68], [-40, -26]], yaw), pitch: m.shot === 'hook_shot' ? Math.max(flat, 6) : flat, open: m.faceOpenDeg * 0.4 };
  }
}

export interface SwingTiming {
  /** When a phone's bat reaches, or reached, its fastest point: seconds after release. */
  impactAt?: number;
  /** 1 gives the usual help with timing, 0 none. */
  help?: number;
}

export function planSwing(spec: DeliverySpec, swing: SwingEvent, pressedAt: number, rng: () => number, timing: SwingTiming = {}): SwingPlan {
  const kind = strokeKind(swing);
  const reach = REACH[kind];
  const lead = SWING_LEAD[swing.source];
  const z = swing.direction === 'late_cut' ? 8.8 : reach.z;
  const ballAt = timeAtZ(spec, z);
  const measured = timing.impactAt !== undefined;
  const err = (timing.impactAt ?? pressedAt + lead) - ballAt;
  const absMs = Math.abs(err) * 1000;
  const helped = absMs <= 400 ? lookup(RESIDUAL_MS, absMs) : absMs - 180;
  const help = timing.help ?? 1;
  // Less help mixes in the player's own error; more help forgives a bigger one
  const residual = help > 1 ? lookup(RESIDUAL_MS, absMs / help) + Math.max(0, absMs / help - 400) : helped + (absMs - helped) * (1 - help);
  const asked = ballAt + (Math.sign(err) * residual) / 1000;
  // A key press cannot be in the past. A measured swing can: the message took time to arrive.
  const hitAt = measured ? asked : Math.max(asked, pressedAt + Math.min(0.03, lead));

  // The batter plays the line they have seen. Seam movement is only seen if the ball pitched long enough ago.
  const seenAt = pressedAt - 0.12;
  const tBounce = timeAtZ(spec, spec.bounceZ);
  const arrival = sampleDeliveryPosition(spec, ballAt).pos;
  const unseen = seenAt < tBounce && ballAt > tBounce ? spec.seamDeviationX * (ballAt - tBounce) : 0;
  const power = clamp(swing.intensity, 0.15, 1);
  const wobble = kind === 'block' ? 0.007 : 0.008 + 0.022 * Math.max(0, power - 0.5);
  const expected = {
    x: arrival.x - unseen + gauss(rng) * wobble,
    y: arrival.y + gauss(rng) * wobble,
  };

  const horizontal = isHorizontal(kind);
  const moved = swing.motion ? motionAim(kind, swing) : null;
  const angle = swing.direction === 'late_cut' ? swing.angleDeg + 24 : kind === 'cut' ? swing.angleDeg + 26 : swing.angleDeg;
  const yaw = moved ? (moved.yaw * Math.PI) / 180 : (clamp(angle, -80, 88) * (kind === 'drive' && angle > 0 ? 1 : 0.86) * Math.PI) / 180;
  const pitchDeg = moved ? moved.pitch : kind === 'block' ? -5 : horizontal ? clamp(swing.elevationDeg * 0.9 - 26, -7, 26) : lookup(PITCH_FROM_ELEVATION, swing.elevationDeg);
  const pitch = (pitchDeg * Math.PI) / 180;
  const speed = kind === 'block' ? 1.2 + power * 2 : 7.5 + power * 15;

  const plan: SwingPlan = {
    kind, swing, pressedAt, hitAt, timingErrorMs: err * 1000, expected,
    aim: { yaw, pitch },
    open: moved ? (clamp(moved.open, -40, 40) * Math.PI) / 180 : 0,
    provisional: swing.motion ? !swing.motion.final : false,
    sweetAtHit: { x: 0, y: 0, z: 0 },
    omega: speed / reach.radius,
    radius: reach.radius,
  };
  const face = orient(plan, 0).face;
  const gap = PITCH.BALL_RADIUS + BAT.HALF_DEPTH;
  plan.sweetAtHit = {
    x: clamp(expected.x, ...reach.x) - face.x * gap,
    y: clamp(expected.y, ...reach.y) - face.y * gap,
    z: z - face.z * gap,
  };
  return plan;
}

/** Where the blade and face point. An open face is turned about the blade, so the bat still travels the same way. */
function orient(p: SwingPlan, turn: number): { toToe: Vec3; face: Vec3 } {
  const square = orientSquare(p, turn);
  if (p.open === 0) return square;
  const { toToe: t, face: f } = square;
  // positive opens the face to the right for a hanging bat, whose toe points down
  const c = Math.cos(p.open);
  const s = Math.sin(p.open);
  return {
    toToe: t,
    face: {
      x: f.x * c + (t.y * f.z - t.z * f.y) * s,
      y: f.y * c + (t.z * f.x - t.x * f.z) * s,
      z: f.z * c + (t.x * f.y - t.y * f.x) * s,
    },
  };
}

function orientSquare(p: SwingPlan, turn: number): { toToe: Vec3; face: Vec3 } {
  if (isHorizontal(p.kind)) {
    const yaw = p.aim.yaw - turn; // sweeps from the off side round to leg
    const c = Math.cos(p.aim.pitch);
    return {
      toToe: { x: Math.cos(yaw), y: 0, z: Math.sin(yaw) },
      face: { x: Math.sin(yaw) * c, y: Math.sin(p.aim.pitch), z: -Math.cos(yaw) * c },
    };
  }
  const yaw = p.aim.yaw - turn * 0.3;
  const tilt = p.aim.pitch + turn;
  const f = { x: Math.sin(yaw), z: -Math.cos(yaw) };
  return {
    toToe: { x: f.x * Math.sin(tilt), y: -Math.cos(tilt), z: f.z * Math.sin(tilt) },
    face: { x: f.x * Math.cos(tilt), y: Math.sin(tilt), z: f.z * Math.cos(tilt) },
  };
}

/** The bat at any moment. The 3D bat is drawn from this same function, so what is seen is what collides. */
export function batPose(p: SwingPlan, t: number): BatPose {
  const back = p.kind === 'block' ? 0.5 : 2;
  const through = p.kind === 'block' ? 0.25 : 2.2;
  const raw = p.omega * (t - p.hitAt);
  const limit = raw < 0 ? back : through;
  const turn = limit * Math.tanh(raw / limit);
  const at = orient(p, 0).toToe;
  const now = orient(p, turn);
  const { sweetAtHit: s, radius: r } = p;
  return {
    sweet: {
      x: s.x + (now.toToe.x - at.x) * r,
      y: s.y + (now.toToe.y - at.y) * r,
      z: s.z + (now.toToe.z - at.z) * r,
    },
    ...now,
  };
}

export interface BatHit {
  vel: Vec3;
  /** 1 is flat on the face, near 0 is the edge. */
  faceness: number;
  /** Distance from the sweet spot along and across the blade. */
  along: number;
  across: number;
  exitSpeed: number;
}

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;

/** Tests the ball against the moving blade and returns its new velocity if they meet. */
export function collideBat(plan: SwingPlan, t: number, pos: Vec3, vel: Vec3): BatHit | null {
  const { sweet, toToe, face } = batPose(plan, t);
  const side: Vec3 = {
    x: toToe.y * face.z - toToe.z * face.y,
    y: toToe.z * face.x - toToe.x * face.z,
    z: toToe.x * face.y - toToe.y * face.x,
  };
  const rel = { x: pos.x - sweet.x, y: pos.y - sweet.y, z: pos.z - sweet.z };
  const along = dot(rel, toToe);
  const across = dot(rel, side);
  const out = dot(rel, face);
  const ca = clamp(along, -BAT.TO_SHOULDER, BAT.TO_TOE);
  const cw = clamp(across, -BAT.HALF_WIDTH, BAT.HALF_WIDTH);
  const co = clamp(out, -BAT.HALF_DEPTH, BAT.HALF_DEPTH);
  const d = { a: along - ca, w: across - cw, o: out - co };
  const dist = Math.hypot(d.a, d.w, d.o);
  if (dist >= PITCH.BALL_RADIUS || dist < 1e-6) return null;

  const mix = (a: number, w: number, o: number): Vec3 => ({
    x: toToe.x * a + side.x * w + face.x * o,
    y: toToe.y * a + side.y * w + face.y * o,
    z: toToe.z * a + side.z * w + face.z * o,
  });
  // An off-centre hit twists the bat in the hands and drags the ball that way
  const twist = (cw / BAT.HALF_WIDTH) * 0.16;
  let n = mix(d.a / dist, d.w / dist + twist, d.o / dist);
  const len = Math.hypot(n.x, n.y, n.z);
  n = { x: n.x / len, y: n.y / len, z: n.z / len };

  const h = 1e-4;
  const before = batPose(plan, t - h);
  const after = batPose(plan, t + h);
  const pointVel = (k: 'x' | 'y' | 'z') =>
    (after.sweet[k] + after.toToe[k] * ca - before.sweet[k] - before.toToe[k] * ca) / (2 * h);
  const bv: Vec3 = { x: pointVel('x'), y: pointVel('y'), z: pointVel('z') };
  const closing = -dot({ x: vel.x - bv.x, y: vel.y - bv.y, z: vel.z - bv.z }, n);
  if (closing <= 0) return null;

  const faceness = Math.abs(d.o) / dist;
  // Rebound efficiency: best at the sweet spot, poor at the shoulder, toe and edges
  const clean = (plan.kind === 'block' ? 0.03 : 0.24) - 3.2 * ca * ca - 26 * cw * cw;
  const q = -0.35 + (clean + 0.35) * faceness * faceness;
  const vn = dot(vel, n);
  const outN = vn + (1 + q) * closing;
  const grip = 0.2 * faceness;
  const bn = dot(bv, n);
  const comp = (k: 'x' | 'y' | 'z') => (vel[k] - vn * n[k]) * (1 - grip) + (bv[k] - bn * n[k]) * grip + outN * n[k];
  const next = { x: comp('x'), y: comp('y'), z: comp('z') };
  return { vel: next, faceness, along: ca, across: cw, exitSpeed: Math.hypot(next.x, next.y, next.z) };
}

export function gauss(rng: () => number): number {
  return Math.sqrt(-2 * Math.log(1 - rng() * 0.999999)) * Math.cos(2 * Math.PI * rng());
}

/** Names the stroke for the scoreboard, from the shot chosen and the height of the ball. */
export function nameShot(swing: SwingEvent, ballY: number): ShotType {
  if (swing.motion && swing.motion.shot !== 'straight_drive') return swing.motion.shot;
  const kind = strokeKind(swing);
  if (kind === 'block') return 'defensive';
  if (kind === 'pull') return ballY > 1.2 || swing.elevationDeg > 34 ? 'hook_shot' : 'pull_shot';
  if (kind === 'cut') return swing.direction === 'late_cut' ? 'late_cut' : 'cut_shot';
  if (swing.elevationDeg > 27) return 'lofted_shot';
  if (swing.angleDeg < -7) return 'on_drive';
  if (swing.angleDeg >= 12) return 'cover_drive';
  return swing.angleDeg >= 4 ? 'off_drive' : 'straight_drive';
}
