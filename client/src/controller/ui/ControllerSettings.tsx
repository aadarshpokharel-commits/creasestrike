import { MOTION_LIMITS, MOTION_PRESETS, SHOT_LABELS, cleanMotionSettings, type MotionPreset, type MotionSettings, type MotionSwing } from '@creasestrike/shared';

type Hand = 'right' | 'left';
type Dial = keyof typeof MOTION_LIMITS;

const PRESETS: [MotionPreset, string, string][] = [
  ['beginner', 'Beginner', 'Small swings count and timing is forgiving.'],
  ['normal', 'Normal', 'Balanced.'],
  ['pro', 'Pro', 'The bat face matters more and timing help is reduced.'],
  ['custom', 'Custom', 'Set everything yourself.'],
];

const DIALS: [Dial, string, string, (v: number) => string][] = [
  ['swingSensitivity', 'Swing sensitivity', 'Higher recognises gentler swings as attacking shots.', (v) => `${v.toFixed(2)}×`],
  ['rotationSensitivity', 'Rotation sensitivity', 'How much turning the bat face steers the ball.', (v) => `${v.toFixed(2)}×`],
  ['powerSensitivity', 'Power sensitivity', 'How much power your swing speed makes.', (v) => `${v.toFixed(2)}×`],
  ['gestureThreshold', 'Movement threshold', 'Higher ignores more small movements.', (v) => `${v.toFixed(2)}×`],
  ['smoothing', 'Motion smoothing', 'Steadies a shaky phone, but adds a little delay.', (v) => `${Math.round(v * 100)}%`],
  ['timingHelp', 'Timing help', 'How much the game tidies up a slightly early or late swing.', (v) => `${Math.round(v * 100)}%`],
];

/** Motion settings, shown the same way on the phone and on the computer. */
export function ControllerSettings({ motion, hand, onChange }: { motion: MotionSettings; hand: Hand; onChange: (motion: MotionSettings, hand: Hand) => void }) {
  const pick = (p: MotionPreset) => onChange(cleanMotionSettings(p === 'custom' ? { ...motion, preset: 'custom' } : { ...MOTION_PRESETS[p], responseMs: motion.responseMs }), hand);
  const button = (on: boolean) =>
    `rounded-xl border px-2 py-2.5 text-xs font-bold transition ${on ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200' : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'}`;
  const slider = (key: Dial, label: string, hint: string, show: (v: number) => string, change: (v: number) => void, step: number) => (
    <label key={key} className="block">
      <span className="flex justify-between text-xs font-semibold text-slate-200">
        {label}<span className="font-mono text-emerald-300">{show(motion[key])}</span>
      </span>
      <input type="range" min={MOTION_LIMITS[key][0]} max={MOTION_LIMITS[key][1]} step={step} value={motion[key]}
        onChange={(e) => change(Number(e.target.value))} className="mt-1.5 h-2 w-full accent-emerald-400" />
      <span className="text-[11px] text-slate-400">{hint}</span>
    </label>
  );
  return (
    <div className="space-y-4">
      <div>
        <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Motion preset">
          {PRESETS.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={motion.preset === id} onClick={() => pick(id)} className={button(motion.preset === id)}>{label}</button>
          ))}
        </div>
        <p className="mt-1 text-[11px] text-slate-400">{PRESETS.find(([id]) => id === motion.preset)![2]}</p>
      </div>
      {motion.preset === 'custom' && (
        <div className="grid gap-3 sm:grid-cols-2">
          {DIALS.map(([key, label, hint, show]) => slider(key, label, hint, show, (v) => onChange({ ...motion, [key]: v }, hand), 0.05))}
        </div>
      )}
      {slider('responseMs', 'Swing response', 'Raise this if good swings keep being called late. TVs often need more.', (v) => `${Math.round(v)} ms`,
        (v) => onChange({ ...motion, responseMs: v }, hand), 5)}
      <div>
        <div className="mb-1.5 text-xs font-semibold text-slate-200">Batting hand</div>
        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Batting hand">
          {(['right', 'left'] as const).map((h) => (
            <button key={h} type="button" aria-pressed={hand === h} onClick={() => onChange(motion, h)} className={button(hand === h)}>{h === 'right' ? 'Right-handed' : 'Left-handed'}</button>
          ))}
        </div>
      </div>
    </div>
  );
}

export const shotName = (shot: MotionSwing['shot']) => SHOT_LABELS[shot] ?? shot;
