import { useState } from 'react';
import { Award, Keyboard, Smartphone, Timer } from 'lucide-react';
import { ModalDialog } from './ModalDialog';

type Tab = 'phone' | 'timing' | 'rules' | 'keyboard';

export function HowToPlayModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('phone');

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="How to Play"
      subtitle="Interactive guide to phone batting, timing, rules & keyboard shots."
      maxWidth="max-w-xl"
    >
      <div className="mb-4 flex flex-wrap gap-1.5">
        {(
          [
            ['phone', 'Phone Bat', Smartphone],
            ['timing', 'Shot Timing', Timer],
            ['rules', 'Scoring & Rules', Award],
            ['keyboard', 'Keyboard', Keyboard],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold uppercase tracking-wider transition ${
              tab === id ? 'bg-emerald-500 text-slate-950' : 'bg-white/5 text-slate-300 hover:bg-white/10'
            }`}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      {tab === 'phone' && (
        <div className="space-y-3 text-xs leading-relaxed text-slate-300">
          <div className="rounded-2xl border border-emerald-400/25 bg-emerald-500/10 p-4">
            <div className="font-display text-lg font-bold uppercase text-emerald-300">1. Pair via QR Code</div>
            <p className="mt-1">
              Choose <strong>Play with Phone</strong> and scan the code with a phone on the same Wi-Fi. The first time, the phone warns about this computer's own certificate; continue past it. Then tap <strong>Use as a bat</strong> and allow motion.
            </p>
          </div>
          <div className="rounded-2xl border border-sky-400/25 bg-sky-500/10 p-4">
            <div className="font-display text-lg font-bold uppercase text-sky-300">2. Calibrate</div>
            <p className="mt-1">
              Point the phone at the screen, then stand side-on with it hanging down like a bat, then play three straight drives. This teaches the game your grip, your stance and your normal swing. Recalibrate whenever it feels off.
            </p>
          </div>
          <div className="rounded-2xl border border-amber-400/25 bg-amber-500/10 p-4">
            <div className="font-display text-lg font-bold uppercase text-amber-300">3. Hold & Swing</div>
            <p className="mt-1">
              Play real strokes: down the line to drive, across the body to pull, towards the off side to cut, up through the ball to loft it, and a short push to block. Swing as the ball reaches you. Hold the phone tightly and keep the space around you clear.
            </p>
          </div>
        </div>
      )}

      {tab === 'timing' && (
        <div className="space-y-4 text-xs leading-relaxed text-slate-300">
          <p>
            The bat has to meet the ball. Early swings lift it, late swings hit it down, and the wrong shot for the line misses:
          </p>
          <div className="rounded-2xl border border-white/10 bg-slate-950/60 p-4">
            <div className="flex h-6 w-full overflow-hidden rounded-full text-[10px] font-extrabold uppercase text-slate-950">
              <div className="flex w-[22%] items-center justify-center bg-orange-400">Early</div>
              <div className="flex w-[16%] items-center justify-center bg-sky-400">Good</div>
              <div className="flex w-[24%] items-center justify-center bg-emerald-400">Perfect</div>
              <div className="flex w-[16%] items-center justify-center bg-sky-400">Good</div>
              <div className="flex w-[22%] items-center justify-center bg-orange-400">Late</div>
            </div>
            <div className="mt-3 flex justify-between font-mono text-[10px] text-slate-400">
              <span>-225ms</span>
              <span>-62ms</span>
              <span className="text-emerald-300 font-bold">0ms (Crease)</span>
              <span>+62ms</span>
              <span>+225ms</span>
            </div>
          </div>
          <p>
            Watch the amber <strong>pitch bounce ring</strong> to read bouncers, yorkers, and slower balls before committing to your swing!
          </p>
        </div>
      )}

      {tab === 'rules' && (
        <div className="grid grid-cols-1 gap-2.5 text-xs text-slate-300 sm:grid-cols-2">
          <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3">
            <strong className="text-emerald-300">Runs & Boundaries</strong>
            <p className="mt-1">The batters run while fielders chase, dive, gather and throw, so finding the gaps matters. Past the rope after bouncing = <strong>4</strong>. Clears the rope on the full = <strong>6</strong>.</p>
          </div>
          <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3">
            <strong className="text-amber-300">Extras (Wides & No-Balls)</strong>
            <p className="mt-1">A <strong>wide</strong> passes out of reach; a <strong>no-ball</strong> is a front foot over the crease. Each gives <strong>+1</strong> and is bowled again. After a no-ball comes a <strong>Free Hit</strong>: only a run out counts. Byes and leg byes count too.</p>
          </div>
          <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3">
            <strong className="text-red-300">Wickets & Dismissals</strong>
            <p className="mt-1"><strong>Bowled</strong> only when the ball physically hits the stumps. <strong>Caught</strong> when a fielder reaches it before it bounces. <strong>LBW</strong> when it hits the pads in line and was hitting the stumps. <strong>Run out</strong> when the throw beats the batter.</p>
          </div>
          <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3">
            <strong className="text-sky-300">Over Progression</strong>
            <p className="mt-1">6 legal deliveries = 1.0 over. Strike Rate = (Runs / Balls) × 100. Run Rate = Runs per over.</p>
          </div>
        </div>
      )}

      {tab === 'keyboard' && (
        <div className="grid grid-cols-2 gap-2.5 text-xs text-slate-300">
          {[
            ['Space / Enter', 'Straight Drive'],
            ['W / ↑', 'Lofted Drive (Six Shot)'],
            ['A / ←', 'On Drive (Leg Side)'],
            ['D / →', 'Cover / Off Drive'],
            ['Q', 'Pull / Hook Shot'],
            ['E', 'Cut Shot'],
            ['C', 'Late Cut'],
            ['S / ↓', 'Defensive Block'],
            ['P / Esc', 'Pause Game'],
          ].map(([key, action]) => (
            <div key={key} className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2">
              <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[11px] font-bold text-white">{key}</kbd>
              <span className="text-right text-[11px]">{action}</span>
            </div>
          ))}
        </div>
      )}
    </ModalDialog>
  );
}
