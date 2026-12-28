import { Home, Play, RotateCcw, Settings } from 'lucide-react';
import { useGameStore } from '../stores/gameStore';

interface PauseOverlayProps {
  onRestart: () => void;
  onMenu: () => void;
}

export function PauseOverlay({ onRestart, onMenu }: PauseOverlayProps) {
  const resumeGame = useGameStore((s) => s.resumeGame);
  const setActiveModal = useGameStore((s) => s.setActiveModal);

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-stadium-night/65 p-4 backdrop-blur-md">
      <div className="glass-panel animate-pop-in w-full max-w-sm rounded-3xl p-6 text-center">
        <h2 className="font-display text-4xl font-extrabold uppercase tracking-wider text-white">Paused</h2>
        <p className="mt-1 text-sm text-slate-300">Take a breather at the crease.</p>
        <div className="mt-6 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={resumeGame}
            className="flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 py-3 font-display text-xl font-extrabold uppercase tracking-wider text-slate-950 transition hover:bg-emerald-400"
          >
            <Play className="h-5 w-5 fill-current" aria-hidden="true" />
            Resume
          </button>
          <button
            type="button"
            onClick={onRestart}
            className="flex items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/5 py-3 font-display text-lg font-bold uppercase tracking-wider text-white transition hover:bg-white/15"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Restart Innings
          </button>
          <button
            type="button"
            onClick={() => setActiveModal('settings')}
            className="flex items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/5 py-3 font-display text-lg font-bold uppercase tracking-wider text-white transition hover:bg-white/15"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
            Settings
          </button>
          <button
            type="button"
            onClick={onMenu}
            className="flex items-center justify-center gap-2 rounded-2xl border border-white/10 py-2.5 text-sm font-semibold text-slate-300 transition hover:text-white"
          >
            <Home className="h-4 w-4" aria-hidden="true" />
            Return to Menu
          </button>
        </div>
      </div>
    </div>
  );
}
