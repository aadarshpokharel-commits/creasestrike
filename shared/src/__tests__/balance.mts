// npx tsx shared/src/__tests__/balance.mts  -- prints what happens to thousands of simulated balls
import { playBall, SWINGS, type SwingName } from './play.js';
import { createRng, DELIVERY_PRESETS } from '../index.js';
const N = Number(process.argv[2] ?? 300);
const pct = (n: number, d = N) => ((100 * n) / d).toFixed(0).padStart(4);
console.log('shot      err  miss edge   dot   1    2+   4    6   out  runs/b  exit dur | bowled lbw caught runout | elev ang who');
for (const shot of Object.keys(SWINGS) as SwingName[]) for (const errorMs of [-250, -130, -60, 0, 60, 110]) {
  const c = { miss: 0, edge: 0, d: 0, one: 0, two: 0, four: 0, six: 0, out: 0, runs: 0, exit: 0, dur: 0 } as Record<string, number>;
  const w: Record<string, number> = {}, who: Record<string, number> = {}; let el = 0, an = 0;
  for (let i = 0; i < N; i++) {
    const { outcome: o, ball } = playBall({ seed: i + 1, shot, errorMs });
    if (!o.contact) c.miss++; else c.exit += ball.contact!.vel && Math.hypot(ball.contact!.vel.x, ball.contact!.vel.y, ball.contact!.vel.z);
    if (ball.contact?.edge) c.edge++;
    if (o.contact) { el += o.launchElevationDeg; an += o.shotAngleDeg; }
    if (o.wicketType === 'caught') { const n = ball.fielders[o.caughtByFielderIndex!].name; who[n] = (who[n] ?? 0) + 1; }
    if (o.isWicket) { c.out++; w[o.wicketType!] = (w[o.wicketType!] ?? 0) + 1; }
    else if (o.isSix) c.six++; else if (o.isBoundary) c.four++; else if (o.runs >= 2) c.two++; else if (o.runs === 1) c.one++; else c.d++;
    c.runs += o.runs; c.dur += ball.time;
  }
  console.log(shot.padEnd(9), String(errorMs).padStart(4), pct(c.miss), pct(c.edge), pct(c.d), pct(c.one), pct(c.two), pct(c.four), pct(c.six), pct(c.out), (c.runs / N).toFixed(2).padStart(6), (c.exit / Math.max(1, N - c.miss)).toFixed(1).padStart(6), (c.dur / N).toFixed(1), '|', w.bowled ?? 0, w.lbw ?? 0, w.caught ?? 0, w.run_out ?? 0, '|', (el / Math.max(1, N - c.miss)).toFixed(0), (an / Math.max(1, N - c.miss)).toFixed(0), JSON.stringify(who));
}
console.log('\nno stroke, extras on, by delivery: wide% noball% bowled% lbw% byes%');
for (const type of Object.keys(DELIVERY_PRESETS) as (keyof typeof DELIVERY_PRESETS)[]) {
  let wd = 0, nb = 0, b = 0, l = 0, by = 0;
  for (let i = 0; i < N; i++) {
    const { outcome: o } = playBall({ seed: i + 1, type, extras: true });
    wd += +o.isWide; nb += +o.isNoBall; b += +(o.wicketType === 'bowled'); l += +(o.wicketType === 'lbw'); by += +(o.isBye || o.isLegBye);
  }
  console.log(type.padEnd(12), pct(wd), pct(nb), pct(b), pct(l), pct(by));
}
// a decent human: sensible shots, 55 ms timing spread
const r = createRng(5);
for (const [label, spread] of [['good player', 45], ['casual', 90]] as const) for (const difficulty of ['easy', 'medium', 'hard'] as const) {
  let runs = 0, wk = 0, legal = 0; const M = N * 6; const how: Record<string, number> = {};
  for (let i = 0; i < M; i++) {
    const g = Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.283 * r());
    const shots: SwingName[] = ['straight', 'cover', 'on', 'loft', 'pull', 'block'];
    const { outcome: o } = playBall({ seed: 9000 + i, shot: shots[Math.floor(r() * shots.length)], errorMs: g * spread, difficulty, extras: true });
    runs += o.runs; wk += +o.isWicket; legal += +o.legalDelivery; if (o.wicketType) how[o.wicketType] = (how[o.wicketType] ?? 0) + 1;
  }
  console.log(label, difficulty, 'runs/over', ((runs / legal) * 6).toFixed(1), 'balls/wicket', (legal / wk).toFixed(1), JSON.stringify(how));
}
