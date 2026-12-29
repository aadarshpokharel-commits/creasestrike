// npx tsx shared/src/__tests__/fielding-stats.mts [balls] -- how the fielders deal with thousands of hit balls
import { playBall, SWINGS, type SwingName } from './play.js';
import { FielderManager, createRng } from '../index.js';
const N = Number(process.argv[2] ?? 1200);
const r = createRng(11); const shots = Object.keys(SWINGS) as SwingName[];
const plans: Record<string, number> = {}; const ev: Record<string, number> = {}; const long: string[] = []; const kinds: Record<string, Record<string, number>> = {};
const reach = FielderManager.prototype.step; let fast = 0, close = 9; const began: Record<string, number> = {}; let last = '', which = '';
FielderManager.prototype.step = function (dt, t, a, b, rng) {
  const was = this.fielders.map((f) => ({ x: f.x, z: f.z, m: f.move }));
  const out = reach.call(this, dt, t, a, b, rng);
  this.fielders.forEach((f, i) => {
    if (f.role === 'field') { const v = Math.hypot(f.x - was[i].x, f.z - was[i].z) / dt; if (v > fast) { fast = v; which = f.action + ' ' + (f.move?.clips[0].clip ?? '') + ' ' + (f.move?.time ?? 0).toFixed(2); } }
    if (f.move && f.move !== was[i].m) { last = f.move.clips.map((c) => c.clip).join('+'); began[last] = (began[last] ?? 0) + 1; }
    for (let j = 0; j < i; j++) { const g = this.fielders[j]; if (f.role === 'field' && g.role === 'field') close = Math.min(close, Math.hypot(f.x - g.x, f.z - g.z)); }
  });
  for (const e of out) if (e.type !== 'release') { const k = this.fielders[e.fielder].action + (e.type === 'touch' ? (e.airborne ? ' air' : ' ground') + (e.contact.clean ? ' held' : ' spilt') : ' missed'); ev[k] = (ev[k] ?? 0) + 1; }
  return out;
};
const t0 = performance.now(); let over = 0, dur = 0;
for (let i = 0; i < N; i++) {
  const g = Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.283 * r());
  const shot = shots[Math.floor(r() * shots.length)];
  const { ball, outcome, events } = playBall({ seed: 5000 + i, shot, errorMs: g * 80, difficulty: 'medium', extras: true });
  dur += ball.time; if (outcome.isOverthrow) over++;
  if (ball.time > 13) long.push(`${5000 + i} ${shot} ${ball.time.toFixed(1)}s ${events.map((e) => e.type + ('fielder' in e ? e.fielder : '')).join(' ')}`);
}
console.log(`${((performance.now() - t0) / N).toFixed(1)} ms/ball, mean ${(dur / N).toFixed(1)} s, overthrow fours ${over}, top speed ${fast.toFixed(1)} m/s (${which}), closest pair ${close.toFixed(2)} m`);
console.log(began); console.log(ev); console.log(long.slice(0, 12).join('\n'));
