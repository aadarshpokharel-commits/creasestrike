import { describe, expect, it } from 'vitest';
import {
  BOWLER, CONTACT_TIME, CatchDetectionSystem, FIELDER_SPOTS, FIELDING, FielderManager, FieldingZone, HANDS, HAND_CLIPS, KEEPER, MatchBall, PITCH, STEP,
  createDeliverySpec, createField, createRng, handsCentre, type Fielder, type MatchEvent, type Vec3,
} from '../index.js';

const COVER = 1, MID_OFF = 2, LONG_OFF = 7;
const seeds = (n: number, from = 1) => Array.from({ length: n }, (_, i) => from + i);

interface Setup {
  pos: Vec3; vel: Vec3; seed?: number;
  /** Already bounced: a ball along the ground. */
  rolling?: boolean;
  /** Leave only these fielders on the ground (indices). */
  only?: number[];
  runners?: boolean;
  side?: 1 | -1;
  tweak?: (f: Fielder[]) => void;
}

/** Puts a ball into play as if it had just come off the bat, and plays it out. */
function field(o: Setup) {
  const spec = createDeliverySpec({ id: 't', type: 'straight', difficulty: 'easy', rng: createRng(1) });
  const fielders = createField();
  if (o.only) fielders.forEach((f, i) => { if (!o.only!.includes(i)) { f.x = 400 + i * 9; f.z = 400; f.profile = { ...f.profile, speed: 0.01 }; } });
  o.tweak?.(fielders);
  const manager = new FielderManager(fielders, o.side ?? 1);
  const at = fielders.map((f) => ({ x: f.x, z: f.z }));
  const ball = new MatchBall(spec, { seed: o.seed ?? 5, now: () => 0, field: manager });
  fielders.forEach((f, i) => Object.assign(f, at[i])); // prepare() sends keeper and bowler home
  const raw = ball as unknown as Record<string, unknown> & { goLive(kind: string): void; shouldRun(): boolean };
  ball.ball = { pos: { ...o.pos }, vel: { ...o.vel }, bounces: o.rolling ? 1 : 0 };
  ball.contact = { at: 0, pos: { ...o.pos }, vel: { ...o.vel }, faceness: 1, edge: false, shot: 'straight_drive' };
  raw.stage = 'free';
  if (!o.runners) raw.shouldRun = () => false;
  raw.goLive('hit');

  const events: (MatchEvent & { hands?: number; ball?: Vec3 })[] = [];
  const clips = new Set<string>();
  const actions = new Set<string>();
  const chasing: number[] = [];
  let fastest = 0;
  let ballJump = 0;
  const holders: number[] = [];
  for (let i = 0; !ball.dead && i < 24 / STEP; i++) {
    const was = fielders.map((f) => ({ x: f.x, z: f.z }));
    const ballWas = { ...ball.ball.pos };
    const speed = Math.hypot(ball.ball.vel.x, ball.ball.vel.y, ball.ball.vel.z);
    const holder = ball.holder;
    for (const e of ball.advance(STEP)) {
      const near = 'fielder' in e ? handsCentre(fielders[e.fielder]) : null;
      events.push({ ...e, ball: ballWas, hands: near ? Math.hypot(near.x - ballWas.x, near.y - ballWas.y, near.z - ballWas.z) : undefined });
    }
    fielders.forEach((f, k) => {
      fastest = Math.max(fastest, Math.hypot(f.x - was[k].x, f.z - was[k].z) / STEP);
      if (f.move) { f.move.clips.forEach((c) => clips.add(c.clip)); }
      actions.add(`${k}:${f.action}`);
    });
    chasing.push(fielders.filter((f) => f.action === 'run').length);
    if (ball.holder >= 0) holders.push(ball.holder);
    if (holder < 0 && ball.holder < 0) {
      const b = ball.ball.pos;
      ballJump = Math.max(ballJump, Math.hypot(b.x - ballWas.x, b.y - ballWas.y, b.z - ballWas.z) - speed * STEP);
    }
  }
  const saw = (type: string) => events.find((e) => e.type === type);
  return { ball, events, fielders, clips, actions, chasing, fastest, ballJump, saw, outcome: ball.outcome!, manager, at };
}

/** Velocity that takes a ball from one place to another in a given time. */
const lob = (from: Vec3, to: Vec3, t: number): Vec3 => ({ x: (to.x - from.x) / t, y: (to.y - from.y) / t + 4.905 * t, z: (to.z - from.z) / t });
const BAT: Vec3 = { x: 0, y: 0.8, z: 8.3 };
const LOW: Vec3 = { x: 0, y: PITCH.BALL_RADIUS, z: 8.3 };
const towards = (i: number, speed: number, aside = 0): Vec3 => {
  const s = FIELDER_SPOTS[i];
  const d = Math.hypot(s.x, s.z - LOW.z);
  const [ux, uz] = [s.x / d, (s.z - LOW.z) / d];
  const k = aside / d;
  return { x: (ux + uz * k) * speed, y: 0, z: (uz - ux * k) * speed };
};
/** A catch to a fielder, arriving off to his side by `aside` metres. */
const catchTo = (i: number, y: number, t: number, aside = 0, seed = 5) => {
  const s = FIELDER_SPOTS[i];
  const d = Math.hypot(s.x, s.z - BAT.z);
  const to = { x: s.x + ((s.z - BAT.z) / d) * aside, y, z: s.z - (s.x / d) * aside };
  return field({ pos: BAT, vel: lob(BAT, to, t), only: [i, KEEPER, BOWLER], seed });
};

describe('Balls along the ground', () => {
  it('1. slow rolling ball: a fielder runs in, picks it up and returns it', () => {
    const r = field({ pos: LOW, vel: towards(COVER, 11), rolling: true });
    const stop = r.saw('stopped')!;
    expect(stop).toBeDefined();
    expect(r.clips.has('collect_ground_ball')).toBe(true);
    const f = FIELDER_SPOTS[COVER];
    expect(Math.hypot(stop.ball!.x, stop.ball!.z - LOW.z)).toBeLessThan(Math.hypot(f.x, f.z - LOW.z) - 1); // he came in to meet it
  });

  it('2. fast rolling ball: it is stopped by hands, or it carries on', () => {
    const rs = seeds(40).map((seed) => field({ pos: LOW, vel: towards(COVER, 27), rolling: true, seed }));
    for (const r of rs) {
      const first = r.events.find((e) => ['stopped', 'misfield', 'missed'].includes(e.type))!;
      if (first.type !== 'missed') expect(first.hands!).toBeLessThan(HANDS.BOWL + PITCH.BALL_RADIUS + 0.13);
    }
    expect(rs.filter((r) => r.saw('stopped')).length).toBeGreaterThan(30);
  });

  it.each([['3. from the left', 4], ['4. from the right', -4]])('%s: he moves across and gets behind it', (_, aside) => {
    const r = field({ pos: LOW, vel: towards(COVER, 17, aside), rolling: true, only: [COVER, KEEPER, BOWLER] });
    const stop = r.saw('stopped')!;
    expect(stop).toMatchObject({ fielder: COVER });
    const line = r.fielders[COVER];
    expect(Math.hypot(line.x - r.at[COVER].x, line.z - r.at[COVER].z)).toBeGreaterThan(1.5);
  });
});

describe('Balls in the air', () => {
  it('5. high ball: he gets under it and takes it above his head', () => {
    const r = catchTo(LONG_OFF, 2.1, 4.4, 5);
    expect(r.saw('caught') ?? r.saw('dropped')).toMatchObject({ fielder: LONG_OFF });
    const caught = seeds(20).map((s) => catchTo(LONG_OFF, 2.1, 4.4, 5, s)).filter((x) => x.outcome.wicketType === 'caught');
    expect(caught.length).toBeGreaterThan(13);
    // flat and hard over his head is only reachable with the arms up
    const over = seeds(20).map((s) => catchTo(MID_OFF, 2.2, 1.25, 0, s));
    expect(over.some((x) => x.clips.has('catch_high') && x.saw('caught'))).toBe(true);
  });

  it('6. chest-height catch', () => {
    const rs = seeds(20).map((s) => catchTo(MID_OFF, 1.3, 1.3, 0, s));
    expect(rs.every((r) => r.clips.has('catch_chest'))).toBe(true);
    const ys = rs.filter((r) => r.saw('caught')).map((r) => r.saw('caught')!.ball!.y);
    expect(ys.length).toBeGreaterThan(12);
    for (const y of ys) { expect(y).toBeGreaterThan(0.9); expect(y).toBeLessThan(1.8); }
  });

  it('7. low catch', () => {
    // dropping short of him, so there is nowhere to take it but by his boots
    const s = FIELDER_SPOTS[MID_OFF];
    const k = 0.985;
    const rs = seeds(30).map((seed) => field({ pos: BAT, vel: lob(BAT, { x: s.x * k, y: 0.3, z: BAT.z + (s.z - BAT.z) * k }, 1.5), only: [MID_OFF], seed }));
    const low = rs.filter((r) => r.saw('caught') && r.saw('caught')!.ball!.y < 0.75);
    expect(low.length).toBeGreaterThan(8);
    expect(low.every((r) => r.clips.has('catch_low'))).toBe(true);
  });

  it('8. running catch: he covers the ground first', () => {
    const rs = seeds(20).map((s) => catchTo(LONG_OFF, 1.3, 3.4, 12, s));
    const got = rs.filter((r) => r.outcome.wicketType === 'caught');
    expect(got.length).toBeGreaterThan(10);
    for (const r of got) expect(Math.hypot(r.fielders[LONG_OFF].x - r.at[LONG_OFF].x, r.fielders[LONG_OFF].z - r.at[LONG_OFF].z)).toBeGreaterThan(8);
  });

  it('9. diving catch, to either side', () => {
    const dives = { left: 0, right: 0 };
    for (const sign of [1, -1]) for (let aside = 3; aside <= 8; aside += 0.25) for (const seed of seeds(4)) {
      const r = catchTo(MID_OFF, 0.6, 1.6, aside * sign, seed);
      if (!r.saw('caught')) continue;
      const how = [...r.clips].find((c) => c.startsWith('dive'));
      if (how) dives[how === 'dive_left' ? 'left' : 'right']++;
    }
    expect(dives.left).toBeGreaterThan(3);
    expect(dives.right).toBeGreaterThan(3);
  });

  it('10. failed catch: no wicket, and the ball stays in play', () => {
    const rs = seeds(150).map((s) => catchTo(MID_OFF, 0.9, 0.98, 1.2, s)).filter((r) => r.saw('dropped'));
    expect(rs.length).toBeGreaterThan(0);
    for (const r of rs) {
      const drop = r.events.findIndex((e) => e.type === 'dropped');
      expect(r.outcome.wicketType === 'caught' && !r.events.slice(drop).some((e) => e.type === 'caught')).toBe(false);
      expect(r.events.slice(drop + 1).some((e) => ['stopped', 'rope', 'caught'].includes(e.type))).toBe(true);
    }
  });

  it('never lets a ball past the hands count as a catch', () => {
    const system = new CatchDetectionSystem();
    const hands = { x: 0, y: 1, z: 0 };
    const pass = (off: number) => system.test({ x: off, y: 1, z: 0.3 }, { x: off, y: 1, z: -0.3 }, hands, hands);
    expect(pass(0)!.clean).toBe(true);
    expect(pass(0.12)!.clean).toBe(false); // fingertips
    expect(pass(0.15)).toBeNull();
    for (const r of seeds(60).map((s) => catchTo(MID_OFF, 1.3, 1.1, 2, s))) {
      const e = r.saw('caught');
      if (e) expect(e.hands!).toBeLessThan(HANDS.BOWL + PITCH.BALL_RADIUS + 0.13); // plus one step of travel
    }
  });
});

describe('Throwing', () => {
  it('11. collects, throws from the hand, and the ball flies to the stumps', () => {
    const r = field({ pos: LOW, vel: towards(COVER, 16), rolling: true });
    const stop = r.saw('stopped')!;
    const thrown = r.saw('thrown')!;
    expect(thrown).toMatchObject({ fielder: (stop as { fielder: number }).fielder });
    expect(thrown.at - stop.at).toBeGreaterThan(0.35); // time to stand up and wind up
    expect(r.clips.has('pickup_and_throw')).toBe(true);
    expect(thrown.ball!.y).toBeGreaterThan(1.2);
    const back = r.events.filter((e) => e.type === 'stopped').at(-1)!;
    expect([KEEPER, BOWLER]).toContain((back as { fielder: number }).fielder);
    expect(Math.min(Math.abs(back.ball!.z - PITCH.STRIKER_STUMPS_Z), Math.abs(back.ball!.z - PITCH.BOWLER_STUMPS_Z))).toBeLessThan(2.5);
  });

  it('runs a batter out only when the stumps are broken while they are short', () => {
    const outs = seeds(400).map((seed) => field({ pos: LOW, vel: towards(MID_OFF, 9 + (seed % 9)), rolling: true, runners: true, seed })).filter((r) => r.outcome.wicketType === 'run_out');
    for (const r of outs) {
      expect(r.saw('thrown')).toBeDefined();
      expect(r.saw('stumps')).toBeDefined();
      expect(r.ball.runProgress).toBeLessThan(0.96);
    }
  });
});

describe('Working as a team', () => {
  it('12. several fielders respond, but only one goes for the ball', () => {
    const r = field({ pos: LOW, vel: towards(COVER, 20, 7), rolling: true });
    expect(Math.max(...r.chasing)).toBe(1);
    const moved = r.fielders.slice(0, 9).filter((f, i) => Math.hypot(f.x - r.at[i].x, f.z - r.at[i].z) > 0.8);
    expect(moved.length).toBeGreaterThanOrEqual(7);
    expect([...r.actions].filter((a) => a.endsWith(':backup')).length).toBeGreaterThanOrEqual(6);
  });

  it('hands the ball on when the first man cannot stop it', () => {
    const rs = seeds(200).map((seed) => field({ pos: LOW, vel: towards(COVER, 29, 2.5), rolling: true, seed }));
    const beaten = rs.filter((r) => r.saw('missed') || r.saw('misfield'));
    expect(beaten.length).toBeGreaterThan(5);
    for (const r of beaten) {
      const i = r.events.findIndex((e) => e.type === 'missed' || e.type === 'misfield');
      expect(r.events.slice(i + 1).some((e) => e.type === 'stopped' || e.type === 'rope')).toBe(true);
    }
  });

  it('leaves the ball to the man whose zone it is in', () => {
    const zone = new FieldingZone({ x: 0, z: 0 }, 10);
    expect(zone.contains({ x: 6, z: 6 })).toBe(true);
    expect(zone.outside({ x: 13, z: 0 })).toBeCloseTo(3);
    for (let i = 0; i < 9; i++) {
      const r = field({ pos: LOW, vel: towards(i, 24), rolling: true });
      const e = r.events.find((x) => 'fielder' in x) as { fielder: number } | undefined;
      expect(e && createField()[e.fielder].zone.contains(r.events.find((x) => 'fielder' in x)!.ball!)).toBe(true);
    }
  });
});

describe('Nothing is faked', () => {
  const all = seeds(150).map((seed) => {
    const r = createRng(seed);
    const a = r() * Math.PI * 2;
    const v = 8 + r() * 24;
    return field({ pos: BAT, vel: { x: Math.sin(a) * v, y: r() * 16 - 2, z: Math.cos(a) * v }, seed, runners: true, side: seed % 2 ? 1 : -1 });
  });

  it('never moves a fielder faster than he can run or dive', () => {
    for (const r of all) expect(r.fastest).toBeLessThan(9.5);
  });

  it('never moves a loose ball except by its own flight', () => {
    for (const r of all) expect(r.ballJump).toBeLessThan(0.02);
  });

  it('gives nobody the ball unless it touched his hands', () => {
    for (const r of all) for (const e of r.events) {
      if (e.type === 'caught' || e.type === 'stopped') expect(e.hands!).toBeLessThan(HANDS.BOWL + PITCH.BALL_RADIUS + 0.16);
    }
  });

  it('keeps the simulated hands and the animation clips on the same data', () => {
    for (const [name, c] of Object.entries(HAND_CLIPS)) {
      expect(c.l.length).toBe(c.r.length);
      if (c.contact !== null) expect(c.contact, name).toBe(CONTACT_TIME);
    }
    expect(FIELDING.HURRY).toBeLessThan(CONTACT_TIME);
  });
});
