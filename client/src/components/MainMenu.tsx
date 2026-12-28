import { Play, Smartphone, Target, Trophy, Zap, Settings, HelpCircle, Award } from 'lucide-react';
import { useGameStore } from '../stores/gameStore';
import { audioEngine } from '../services/audioEngine';

interface MainMenuProps {
  onPlayWithPhone: (mode: 'quick' | 'practice' | 'six_ball') => void;
  onPlayKeyboard: (mode: 'quick' | 'practice' | 'six_ball') => void;
}

export function MainMenu({ onPlayWithPhone, onPlayKeyboard }: MainMenuProps) {
  const setActiveModal = useGameStore((s) => s.setActiveModal);
  const bestScores = useGameStore((s) => s.bestScores);

  const click = (fn: () => void) => {
    audioEngine.unlock();
    audioEngine.playClick();
    fn();
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between safe-top safe-bottom safe-x">
      {/* Top gradient vignette & quick utility links */}
      <div className="flex items-start justify-between">
        <button
          type="button"
          onClick={() => click(() => useGameStore.getState().resetToMenu())}
          className="pointer-events-auto flex items-center gap-3 rounded-2xl border border-emerald-400/20 bg-stadium-night/65 px-3.5 py-2 text-left backdrop-blur-md transition hover:border-emerald-400/50"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-emerald-600 shadow-lg shadow-emerald-500/30">
            <svg viewBox="0 0 24 24" className="h-6 w-6 text-slate-950" fill="currentColor" aria-hidden="true">
              <path d="M18.6 2.6a1.5 1.5 0 0 1 2.1 0l.7.7a1.5 1.5 0 0 1 0 2.1l-9.9 9.9-2.8-2.8 9.9-9.9ZM7.2 14l2.8 2.8-4.7 4.7a1 1 0 0 1-1.4 0l-1.4-1.4a1 1 0 0 1 0-1.4L7.2 14Z" />
              <circle cx="17.5" cy="17.5" r="3" />
            </svg>
          </div>
          <div>
            <div className="font-display text-2xl font-extrabold uppercase leading-none tracking-wider text-white">
              Crease<span className="text-emerald-400">Strike</span>
            </div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-300">
              3D Motion Cricket
            </div>
          </div>
        </button>

        <nav className="pointer-events-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => click(() => setActiveModal('leaderboard'))}
            className="glass-pill flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-emerald-400/50 hover:text-white"
          >
            <Award className="h-4 w-4 text-amber-400" aria-hidden="true" />
            <span>Leaderboard</span>
          </button>
          <button
            type="button"
            onClick={() => click(() => setActiveModal('howto'))}
            className="glass-pill flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-emerald-400/50 hover:text-white"
          >
            <HelpCircle className="h-4 w-4 text-sky-400" aria-hidden="true" />
            <span>How to Play</span>
          </button>
          <button
            type="button"
            onClick={() => click(() => setActiveModal('settings'))}
            aria-label="Settings"
            className="glass-pill flex h-9 w-9 items-center justify-center rounded-xl text-slate-200 transition hover:border-emerald-400/50 hover:text-white"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
          </button>
        </nav>
      </div>

      {/* Center-left hero title & mode selector */}
      <div className="my-auto flex max-w-xl flex-col gap-5 py-4">
        <div className="pointer-events-none select-none">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-3 py-1 text-xs font-bold uppercase tracking-widest text-emerald-300 backdrop-blur-sm">
            <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
            Phone-as-a-Bat Motion Controls
          </div>
          <h1 className="mt-3 font-display text-5xl font-extrabold uppercase leading-[0.92] tracking-tight text-white drop-shadow-[0_6px_28px_rgba(0,0,0,0.8)] sm:text-7xl">
            Step up to <br />
            <span className="bg-gradient-to-r from-emerald-300 via-emerald-400 to-amber-300 bg-clip-text text-transparent">
              the crease.
            </span>
          </h1>
          <p className="mt-3 max-w-md text-sm font-medium text-slate-200/90 drop-shadow sm:text-base">
            Scan the QR code to swing your phone like a real willow bat — or jump straight in with keyboard controls.
          </p>
        </div>

        {/* Primary CTAs */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => click(() => onPlayWithPhone('quick'))}
            className="group flex items-center gap-2.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-emerald-400 px-7 py-3.5 font-display text-xl font-extrabold uppercase tracking-wider text-slate-950 shadow-[0_12px_36px_rgba(16,185,129,0.45)] transition hover:scale-[1.02] hover:from-emerald-400 hover:to-amber-300 active:scale-[0.98]"
          >
            <Smartphone className="h-5 w-5" aria-hidden="true" />
            Play with Phone
          </button>
          <button
            type="button"
            onClick={() => click(() => onPlayKeyboard('quick'))}
            className="flex items-center gap-2 rounded-2xl border border-white/25 bg-slate-950/65 px-6 py-3.5 font-display text-xl font-extrabold uppercase tracking-wider text-white backdrop-blur-md transition hover:border-emerald-400/60 hover:bg-slate-900/80 active:scale-[0.98]"
          >
            <Play className="h-5 w-5 fill-current text-emerald-400" aria-hidden="true" />
            Play Now
          </button>
        </div>

        {/* Mode cards */}
        <div className="pointer-events-auto grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => click(() => onPlayKeyboard('practice'))}
            className="glass-panel group rounded-xl p-3 text-left transition hover:border-sky-400/50 hover:bg-slate-900/90"
          >
            <div className="flex items-center justify-between">
              <Target className="h-4 w-4 text-sky-400" aria-hidden="true" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Unlimited</span>
            </div>
            <div className="mt-2 font-display text-lg font-bold uppercase tracking-wide text-white group-hover:text-sky-300">
              Practice Nets
            </div>
            <div className="text-[11px] text-slate-400">Dial speed & shot timing</div>
          </button>

          <button
            type="button"
            onClick={() => click(() => onPlayKeyboard('six_ball'))}
            className="glass-panel group rounded-xl p-3 text-left transition hover:border-amber-400/50 hover:bg-slate-900/90"
          >
            <div className="flex items-center justify-between">
              <Zap className="h-4 w-4 text-amber-400" aria-hidden="true" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                Best: {bestScores.six_ball || 0}
              </span>
            </div>
            <div className="mt-2 font-display text-lg font-bold uppercase tracking-wide text-white group-hover:text-amber-300">
              Six Ball Challenge
            </div>
            <div className="text-[11px] text-slate-400">6 balls • 1 wicket</div>
          </button>

          <button
            type="button"
            onClick={() => click(() => setActiveModal('tournament'))}
            className="glass-panel group rounded-xl p-3 text-left transition hover:border-emerald-400/50 hover:bg-slate-900/90"
          >
            <div className="flex items-center justify-between">
              <Trophy className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">3-Match Cup</span>
            </div>
            <div className="mt-2 font-display text-lg font-bold uppercase tracking-wide text-white group-hover:text-emerald-300">
              Tournament
            </div>
            <div className="text-[11px] text-slate-400">Knockout chase bracket</div>
          </button>
        </div>
      </div>

      {/* Bottom subtle status strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300/80">
        <div className="glass-pill rounded-full px-3 py-1.5">
          Controls: <span className="font-semibold text-white">Space</span> Drive ·{' '}
          <span className="font-semibold text-white">A/D</span> Leg/Off ·{' '}
          <span className="font-semibold text-white">W</span> Loft ·{' '}
          <span className="font-semibold text-white">S</span> Block ·{' '}
          <span className="font-semibold text-white">Q/E</span> Pull/Cut
        </div>
        {bestScores.quick > 0 && (
          <div className="glass-pill rounded-full px-3 py-1.5 font-semibold text-amber-300">
            Quick Play Best: {bestScores.quick} runs
          </div>
        )}
      </div>
    </div>
  );
}
