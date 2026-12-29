// npx tsx client/src/controller/__tests__/accuracy.mts [players] [first seed] -- how well simulated swings are recognised
import { measure, setUp } from '../debug/accuracy';
import type { StrokeName } from '../debug/syntheticPhone';
const N = Number(process.argv[2] ?? 60);
const S = Number(process.argv[3] ?? 1);
const ALL: StrokeName[] = ['straight_drive', 'cover_drive', 'on_drive', 'lofted_shot', 'pull_shot', 'hook_shot', 'sweep_shot', 'cut_shot', 'square_cut', 'late_cut', 'defensive'];
const q = (v: number[], p: number) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * p))]?.toFixed(0);
const cases: [string, (i: number) => Parameters<typeof setUp>[0]][] = [
  ['ordinary phone, 60 Hz', (i) => ({ seed: S + i })],
  ['left-handed', (i) => ({ seed: S + 1000 + i, side: -1 })],
  ['sideways grip, 100 Hz', (i) => ({ seed: S + 2000 + i, phone: { hz: 100, face: [1, 0, 0] } })],
  ['iPhone-style signs', (i) => ({ seed: S + 3000 + i, ios: true, phone: { conventions: { gyroOrder: 'xyz', gyroUnit: 'deg', accelSign: -1 } } })],
  ['alternative axis order', (i) => ({ seed: S + 4000 + i, phone: { conventions: { gyroOrder: 'zxy', gyroUnit: 'deg', accelSign: 1 } } })],
  ['poor sensor: 30 Hz, noisy, 4% lost', (i) => ({ seed: S + 5000 + i, phone: { hz: 30, gyroNoiseDps: 4, accelNoise: 0.5, jitter: 0.35, loss: 0.04, biasDps: [2, -1.5, 1] } })],
  ['no gyroscope', (i) => ({ seed: S + 6000 + i, phone: { noGyro: true } })],
  ['very loose strokes', (i) => ({ seed: S + 7000 + i, spread: 1.8 })],
  ['gentle player', (i) => ({ seed: S + 8000 + i, speed: 0.6 })],
];
for (const [name, make] of cases) {
  const r = measure(ALL, N, make);
  console.log(`${name.padEnd(36)} detected ${(100 * r.detected / r.played).toFixed(1)}%  right shot ${(100 * r.right / r.played).toFixed(1)}%  extra ${r.extra}  impact error ms p5/50/95 ${q(r.timing, .05)}/${q(r.timing, .5)}/${q(r.timing, .95)}  first word before impact ms p5/50 ${q(r.lead, .05)}/${q(r.lead, .5)}  final after impact ms p50/95 ${q(r.late, .5)}/${q(r.late, .95)}`);
  if (name.startsWith('ordinary') || process.argv[4] === 'all') for (const [k, row] of Object.entries(r.table)) console.log('   ', k.padEnd(15), Object.entries(row).sort((a, b) => b[1] - a[1]).map(([a, b]) => `${a} ${b}`).join(', '));
}
// Movements that are not strokes
const bad: Record<string, [number, number]> = {};
for (let i = 0; i < N; i++) {
  const s = setUp({ seed: S + 9000 + i });
  const r = s.rng;
  const acts: [string, Parameters<typeof s.film>[0]][] = [
    ['standing ready 20 s', (b) => { b.hold(20000); }],
    ['shake, small', (b) => { b.shake(900, [r() - .5, r() - .5, r() - .5], 5 + r() * 6, 4 + r() * 4); }],
    ['shake, big', (b) => { b.shake(900, [r() - .5, r() - .5, r() - .5], 12 + r() * 16, 3 + r() * 3); }],
    ['twist in the hand', (b) => { b.twist(90 + r() * 80, 250 + r() * 200).hold(300).twist(-120, 350); }],
    ['tapping the bat', (b) => { for (let k = 0; k < 4; k++) b.turn([1, 0, 0], -(8 + r() * 8), 190).turn([1, 0, 0], 8 + r() * 8, 170).hold(60 + r() * 200); }],
    ['picking the bat up and lowering it', (b) => { b.turn([1, 0, 0], -(70 + r() * 40), 420).hold(500).turn([1, 0, 0], 80, 1100 + r() * 400); }],
  ];
  for (const [name, act] of acts) {
    const got = s.result ? s.run(s.film(act)) : null;
    bad[name] ??= [0, 0];
    if (got?.finals.length) bad[name][0]++;
    if (got?.finals.some((f) => f.motion.shot !== 'defensive')) bad[name][1]++;
  }
}
for (const [k, [any, hard]] of Object.entries(bad)) console.log(`not a stroke: ${k.padEnd(36)} false strokes ${any}/${N}, of them attacking ${hard}`);
