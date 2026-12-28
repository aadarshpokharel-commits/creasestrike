import { CheckCircle2, Lock, Play, RotateCcw, Trophy } from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import { useGameStore } from '../stores/gameStore';

export function TournamentModal({
  open,
  onClose,
  onPlayFixture,
}: {
  open: boolean;
  onClose: () => void;
  onPlayFixture: (fixtureId: string) => void;
}) {
  const fixtures = useGameStore((s) => s.tournamentFixtures);
  const resetTournament = useGameStore((s) => s.resetTournament);
  const allWon = fixtures.every((f) => f.status === 'completed');

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="CreaseStrike Cup"
      subtitle="Win each knockout chase to unlock the next round and lift the trophy."
      maxWidth="max-w-lg"
    >
      {allWon && (
        <div className="mb-4 rounded-2xl border border-amber-400/50 bg-amber-400/15 p-4 text-center">
          <Trophy className="mx-auto h-8 w-8 text-amber-300" aria-hidden="true" />
          <div className="mt-1 font-display text-2xl font-extrabold uppercase text-amber-200">
            Tournament Champion!
          </div>
          <p className="text-xs text-amber-100/80">You conquered every knockout chase.</p>
        </div>
      )}

      <div className="space-y-3">
        {fixtures.map((fx) => {
          const completed = fx.status === 'completed';
          const available = fx.status === 'available';
          return (
            <div
              key={fx.id}
              className={`flex items-center justify-between gap-3 rounded-2xl border p-4 ${
                completed
                  ? 'border-emerald-400/40 bg-emerald-500/15'
                  : available
                    ? 'border-amber-400/45 bg-amber-500/10'
                    : 'border-white/10 bg-slate-950/55 opacity-65'
              }`}
            >
              <div>
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-emerald-300">
                  <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                  {fx.round} · <span className="text-slate-300">{fx.difficulty}</span>
                </div>
                <div className="mt-0.5 font-display text-xl font-bold uppercase text-white">
                  vs {fx.opponent}
                </div>
                <div className="text-xs text-slate-300">
                  Target: <span className="font-mono font-bold text-amber-300">{fx.targetRuns}</span> runs in {fx.overs} overs
                </div>
              </div>
              {completed ? (
                <button
                  type="button"
                  onClick={() => onPlayFixture(fx.id)}
                  className="flex shrink-0 items-center gap-1 rounded-xl border border-emerald-400/40 bg-emerald-500/20 px-3 py-2 text-xs font-bold uppercase text-emerald-200 hover:bg-emerald-500/35"
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Won
                </button>
              ) : available ? (
                <button
                  type="button"
                  onClick={() => onPlayFixture(fx.id)}
                  className="flex shrink-0 items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 font-display text-sm font-extrabold uppercase tracking-wider text-slate-950 transition hover:bg-amber-300"
                >
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  Play
                </button>
              ) : (
                <div className="flex shrink-0 items-center gap-1 rounded-xl bg-white/5 px-3 py-2 text-xs font-semibold text-slate-400">
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  Locked
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex justify-end">
        <button
          type="button"
          onClick={resetTournament}
          className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-white/10 hover:text-white"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Reset Bracket
        </button>
      </div>
    </ModalDialog>
  );
}
