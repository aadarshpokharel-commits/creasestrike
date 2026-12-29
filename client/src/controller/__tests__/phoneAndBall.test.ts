/** A simulated phone batting against real simulated bowling, message delays included. No physical phone is involved. */
import { describe, expect, it } from 'vitest';
import { MOTION_PRESETS, MatchBall, createDeliverySpec, createRng, timeAtZ, type DeliveryType, type SwingEvent } from '@creasestrike/shared';
import { toSimSwing } from '../../game/match/liveMatch';
import { MotionPipeline } from '../MotionPipeline';
import { setUp, type Trial } from '../debug/accuracy';
import { playStroke, type StrokeName } from '../debug/syntheticPhone';

interface Options extends Trial { late?: number; delay?: number; type?: DeliveryType; power?: number; shake?: boolean }

function bat(name: StrokeName, o: Options) {
  const s = setUp(o);
  const spec = createDeliverySpec({ id: 'b', type: o.type ?? 'straight', difficulty: 'medium', rng: createRng(o.seed), allowExtras: false, overstep: -0.1, releasedAt: 0 });
  const ball = new MatchBall(spec, { seed: o.seed * 7 + 1, now: () => 0 });
  let hit = 0;
  const raw = s.film((b) => { if (o.shake) b.shake(900, [1, 0.4, 0.2], 9, 6); else hit = playStroke(b, name, s.player, o.power); });
  // Phone time at which the ball leaves the bowler's hand
  const release = 200_000 + hit + (o.late ?? 0) * -1 - timeAtZ(spec, 8.4) * 1000;
  const post: { at: number; run: () => void }[] = [];
  const delay = o.delay ?? 25;
  let t = 0;
  let clock = 0;
  const send = (run: () => void) => post.push({ at: t + delay, run });
  let used = 0;
  const pipe = new MotionPipeline(s.result!.profile, o.settings ?? MOTION_PRESETS.normal, {
    onNotice: (id) => send(() => ball.expectMotion(id)),
    onCancel: (id) => send(() => ball.cancelMotion(id)),
    onSwing: (w) => send(() => {
      const event: SwingEvent = { sessionId: 'T', intensity: w.power, direction: w.direction, angleDeg: w.motion.pathYawDeg, elevationDeg: 0, swingSpeed: 20, durationMs: 200, timestamp: 0, source: 'motion', motion: w.motion };
      if (ball.playMotion(toSimSwing(event, s.player.side), (w.motion.impactAt - release) / 1000 - clock, 1) === 'played') used++;
    }),
  });
  let i = 0;
  for (; clock < 40 && !ball.dead; clock += 1 / 60) {
    t = release + clock * 1000;
    while (i < raw.length && raw[i].t <= t) pipe.feed(raw[i++]);
    for (const m of post.filter((p) => p.at <= t)) { m.run(); post.splice(post.indexOf(m), 1); }
    ball.advance(1 / 60);
  }
  return { ball, outcome: ball.outcome!, used };
}
const many = (name: StrokeName, o: Omit<Options, 'seed'> = {}, n = 24) => Array.from({ length: n }, (_, i) => bat(name, { ...o, seed: 40 + i }));
const share = (rs: ReturnType<typeof many>, f: (r: ReturnType<typeof bat>) => boolean) => rs.filter(f).length / rs.length;
const angle = (rs: ReturnType<typeof many>) => { const h = rs.filter((r) => r.outcome.contact); return h.reduce((a, r) => a + r.outcome.shotAngleDeg, 0) / h.length; };

describe('Phone against bowling', () => {
  it('a swing at the right moment meets the ball', () => {
    const rs = many('straight_drive');
    expect(share(rs, (r) => r.used > 0)).toBeGreaterThan(0.95);
    expect(share(rs, (r) => r.outcome.contact)).toBeGreaterThan(0.85);
  });
  it('a swing far too early or late misses', () => {
    expect(share(many('straight_drive', { late: -330 }), (r) => r.outcome.contact)).toBeLessThan(0.15);
    expect(share(many('straight_drive', { late: 300 }), (r) => r.outcome.contact)).toBeLessThan(0.15);
  });
  it('different movements send the ball to different places', () => {
    const [cover, on, pull] = [angle(many('cover_drive')), angle(many('on_drive')), angle(many('pull_shot'))];
    expect(cover).toBeGreaterThan(12);
    expect(on).toBeLessThan(-12);
    expect(pull).toBeLessThan(on - 10);
  });
  it('mirrors for a left-hander, whose off side is the other way', () => {
    expect(angle(many('cover_drive', { side: -1 }))).toBeGreaterThan(12); // the simulation is always right-handed
    expect(angle(many('pull_shot', { side: -1 }))).toBeLessThan(-30);
  });
  it('a harder swing hits the ball harder, but power alone is not a six', () => {
    const speed = (rs: ReturnType<typeof many>) => { const h = rs.filter((r) => r.ball.contact); return h.reduce((a, r) => a + Math.hypot(r.ball.contact!.vel.x, r.ball.contact!.vel.y, r.ball.contact!.vel.z), 0) / h.length; };
    const [soft, hard] = [many('straight_drive', { power: 0.6 }), many('straight_drive', { power: 1.4 })];
    expect(speed(hard)).toBeGreaterThan(speed(soft) * 1.15);
    expect(share(hard, (r) => r.outcome.isSix)).toBeLessThan(0.35);
    expect(share(many('straight_drive', { power: 1.4, late: 90 }), (r) => r.outcome.isSix)).toBeLessThan(0.1);
  });
  it('a block stays near the bat', () => {
    const rs = many('defensive');
    expect(share(rs, (r) => r.outcome.isBoundary)).toBe(0);
  });
  it('a shake plays no shot', () => expect(share(many('straight_drive', { shake: true }), (r) => r.used > 0)).toBe(0));
  it('still meets the ball over a slow network', () => {
    expect(share(many('straight_drive', { delay: 90 }), (r) => r.outcome.contact)).toBeGreaterThan(0.75);
  });
});
