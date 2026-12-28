import { useState } from 'react';
import { Award, Check, Home, RotateCcw, Trophy } from 'lucide-react';
import {
  GAME_MODES,
  SHOT_LABELS,
  calculateStrikeRate,
  formatOvers,
} from '@creasestrike/shared';
import { useGameStore } from '../stores/gameStore';
import { submitLeaderboardEntry } from '../services/apiClient';
import { audioEngine } from '../services/audioEngine';

interface ResultsScreenProps {
  onPlayAgain: () => void;
  onReturnMenu: () => void;
}

export function ResultsScreen({ onPlayAgain, onReturnMenu }: ResultsScreenProps) {
  const mode = useGameStore((s) => s.mode);
  const score = useGameStore((s) => s.score);
  const bestScores = useGameStore((s) => s.bestScores);
  const lastTournamentWon = useGameStore((s) => s.lastTournamentWon);
  const setActiveModal = useGameStore((s) => s.setActiveModal);

  const [playerName, setPlayerName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [saved, setSaved] = useState(false);

  const sr = calculateStrikeRate(score.runs, score.balls);
  const contacts = score.history.filter((h) => h.contact);
  const avgTiming =
    contacts.length > 0
      ? Math.round((contacts.reduce((s, h) => s + h.timingScore, 0) / contacts.length) * 100)
      : 0;

  const isNewBest = score.runs > 0 && score.runs >= (bestScores[mode] || 0);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saved || submitting || score.balls < 1) return;
    setSubmitting(true);
    const res = await submitLeaderboardEntry({
      playerName: playerName.trim() || 'Striker',
      mode,
      runs: score.runs,
      wickets: score.wickets,
      balls: score.balls,
      fours: score.fours,
      sixes: score.sixes,
      bestDistance: score.bestShotDistance,
    });
    setSubmitting(false);
    if (res) {
      setSaved(true);
      audioEngine.playClick();
    }
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-stadium-night/70 p-4 backdrop-blur-md">
      <div className="glass-panel animate-slide-up w-full max-w-2xl max-h-[90dvh] overflow-y-auto rounded-3xl p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-emerald-400">
              <Trophy className="h-4 w-4" aria-hidden="true" />
              {mode === 'tournament' && lastTournamentWon !== null
                ? lastTournamentWon
                  ? 'VICTORY! Next Round Unlocked'
                  : 'Knocked Out — Try Again'
                : `Innings Complete · ${GAME_MODES[mode].label}`}
            </div>
            <h1 className="mt-1 font-display text-5xl font-extrabold uppercase leading-none text-white sm:text-6xl">
              {score.runs}
              <span className="text-slate-400">/</span>
              <span className="text-red-400">{score.wickets}</span>
            </h1>
            <p className="mt-1 text-sm text-slate-300">
              Overs {formatOvers(score.balls)} · Strike Rate <span className="font-mono font-bold text-emerald-300">{sr}</span>
            </p>
          </div>
          {isNewBest && (
            <div className="flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-400/15 px-3 py-1.5 text-xs font-extrabold uppercase tracking-wider text-amber-300">
              <Award className="h-4 w-4" aria-hidden="true" />
              New Personal Best!
            </div>
          )}
        </div>

        {/* Stat tiles */}
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: 'Boundaries (4s)', value: score.fours, color: 'text-emerald-300' },
            { label: 'Sixes (6s)', value: score.sixes, color: 'text-amber-300' },
            { label: 'Avg Timing', value: `${avgTiming}%`, color: 'text-sky-300' },
            {
              label: 'Best Shot',
              value: score.bestShotDistance > 0 ? `${Math.round(score.bestShotDistance)}m` : '—',
              sub: score.bestShotType ? SHOT_LABELS[score.bestShotType] : 'None',
              color: 'text-white',
            },
          ].map((stat) => (
            <div key={stat.label} className="rounded-2xl border border-white/10 bg-slate-950/55 p-3.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{stat.label}</div>
              <div className={`mt-1 font-display text-3xl font-extrabold leading-none ${stat.color}`}>
                {stat.value}
              </div>
              {stat.sub && <div className="mt-1 truncate text-[11px] text-slate-400">{stat.sub}</div>}
            </div>
          ))}
        </div>

        {/* Ball-by-ball summary */}
        {score.history.length > 0 && (
          <div className="mt-5">
            <div className="mb-2 text-[11px] font-bold uppercase tracking-widest text-slate-400">
              Ball-by-Ball Recap
            </div>
            <div className="flex flex-wrap gap-2">
              {score.history.map((h, i) => (
                <div
                  key={`${h.deliveryId}-${i}`}
                  title={h.subtext}
                  className={`flex h-9 min-w-[2.25rem] items-center justify-center rounded-xl border px-2 font-mono text-sm font-bold ${
                    h.isWicket
                      ? 'border-red-400/60 bg-red-500/25 text-red-200'
                      : h.isSix
                        ? 'border-amber-300/70 bg-amber-400/25 text-amber-200'
                        : h.isBoundary
                          ? 'border-emerald-300/70 bg-emerald-400/25 text-emerald-200'
                          : 'border-white/10 bg-white/5 text-slate-200'
                  }`}
                >
                  {h.isWicket ? 'W' : h.runs}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Leaderboard submission */}
        <form onSubmit={handleSave} className="mt-6 flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-slate-950/45 p-3">
          <input
            type="text"
            value={playerName}
            onChange={(e) => setPlayerName(e.target.value)}
            maxLength={24}
            placeholder="Your name for the leaderboard"
            aria-label="Player name for leaderboard"
            disabled={saved}
            className="min-w-[180px] flex-1 rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={saved || submitting || score.balls < 1}
            className="flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-extrabold uppercase tracking-wider text-slate-950 transition hover:bg-amber-300 disabled:opacity-60"
          >
            {saved ? (
              <>
                <Check className="h-4 w-4" aria-hidden="true" />
                Saved!
              </>
            ) : submitting ? (
              'Saving…'
            ) : (
              'Save Score'
            )}
          </button>
        </form>

        {/* Actions */}
        <div className="mt-6 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={mode === 'tournament' && lastTournamentWon ? () => { onReturnMenu(); setActiveModal('tournament'); } : onPlayAgain}
            className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-emerald-500 px-6 py-3 font-display text-xl font-extrabold uppercase tracking-wider text-slate-950 transition hover:bg-emerald-400"
          >
            <RotateCcw className="h-5 w-5" aria-hidden="true" />
            {mode === 'tournament' && lastTournamentWon ? 'View Bracket' : 'Play Again'}
          </button>
          <button
            type="button"
            onClick={onReturnMenu}
            className="flex items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/5 px-6 py-3 font-display text-xl font-extrabold uppercase tracking-wider text-white transition hover:bg-white/15"
          >
            <Home className="h-5 w-5" aria-hidden="true" />
            Main Menu
          </button>
        </div>
      </div>
    </div>
  );
}
