import { useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, Trophy } from 'lucide-react';
import {
  GAME_MODES,
  type GameMode,
  type LeaderboardAggregate,
  type LeaderboardEntry,
} from '@creasestrike/shared';
import { ModalDialog } from './ModalDialog';
import { fetchLeaderboardData } from '../services/apiClient';

type SortKey = 'totalRuns' | 'highestScore' | 'gamesPlayed' | 'strikeRate';

export function LeaderboardModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [view, setView] = useState<'players' | 'innings'>('players');
  const [modeFilter, setModeFilter] = useState<GameMode | 'all'>('all');
  const [sortBy, setSortBy] = useState<SortKey>('totalRuns');
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [players, setPlayers] = useState<LeaderboardAggregate[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    fetchLeaderboardData(modeFilter === 'all' ? undefined : modeFilter).then((data) => {
      setEntries(data.entries);
      setPlayers(data.players);
      setLoading(false);
    });
  }, [open, modeFilter]);

  const sortedPlayers = useMemo(() => {
    return [...players].sort((a, b) => b[sortBy] - a[sortBy]);
  }, [players, sortBy]);

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Leaderboard"
      subtitle="Real saved match data only — no fabricated records."
      maxWidth="max-w-2xl"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setView('players')}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold uppercase ${
              view === 'players' ? 'bg-amber-400 text-slate-950' : 'bg-white/5 text-slate-300'
            }`}
          >
            Player Rankings
          </button>
          <button
            type="button"
            onClick={() => setView('innings')}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold uppercase ${
              view === 'innings' ? 'bg-amber-400 text-slate-950' : 'bg-white/5 text-slate-300'
            }`}
          >
            Best Innings
          </button>
        </div>
        <div className="flex flex-wrap gap-1">
          {(['all', 'quick', 'six_ball', 'tournament', 'practice'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setModeFilter(m)}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold uppercase ${
                modeFilter === m ? 'bg-emerald-500 text-slate-950' : 'bg-white/5 text-slate-400 hover:text-white'
              }`}
            >
              {m === 'all' ? 'All' : GAME_MODES[m].label.split(' ')[0]}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="py-10 text-center text-sm text-slate-400">Loading saved rankings…</div>
      ) : entries.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-slate-950/50 py-10 text-center">
          <Trophy className="mx-auto h-9 w-9 text-slate-600" aria-hidden="true" />
          <p className="mt-2 text-sm font-semibold text-slate-200">No saved games yet.</p>
          <p className="mt-1 text-xs text-slate-400">
            Finish a real innings and save your name to appear here.
          </p>
        </div>
      ) : view === 'players' ? (
        <div className="overflow-x-auto" role="region" aria-label="Player rankings" tabIndex={0}>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-slate-400">
                <th className="py-2 pr-2">#</th>
                <th className="py-2 pr-2">Player</th>
                {(
                  [
                    ['totalRuns', 'Total Runs'],
                    ['highestScore', 'Highest'],
                    ['gamesPlayed', 'Games'],
                    ['strikeRate', 'SR'],
                  ] as [SortKey, string][]
                ).map(([key, label]) => (
                  <th key={key} className="py-2 px-1 text-right">
                    <button
                      type="button"
                      onClick={() => setSortBy(key)}
                      className={`inline-flex items-center gap-1 font-bold uppercase hover:text-white ${
                        sortBy === key ? 'text-emerald-300' : 'text-slate-400'
                      }`}
                    >
                      {label}
                      <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {sortedPlayers.map((p, idx) => (
                <tr key={p.playerName} className="hover:bg-white/5">
                  <td className="py-2.5 pr-2 font-mono font-bold text-amber-300">{idx + 1}</td>
                  <td className="py-2.5 pr-2 font-semibold text-white">{p.playerName}</td>
                  <td className="py-2.5 px-1 text-right font-mono font-bold text-emerald-300">{p.totalRuns}</td>
                  <td className="py-2.5 px-1 text-right font-mono text-white">{p.highestScore}</td>
                  <td className="py-2.5 px-1 text-right font-mono text-slate-300">{p.gamesPlayed}</td>
                  <td className="py-2.5 px-1 text-right font-mono text-sky-300">{p.strikeRate}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto" role="region" aria-label="Best innings" tabIndex={0}>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 text-[10px] uppercase tracking-wider text-slate-400">
                <th className="py-2 pr-2">#</th>
                <th className="py-2 pr-2">Player</th>
                <th className="py-2 pr-2">Mode</th>
                <th className="py-2 pr-2 text-right">Score</th>
                <th className="py-2 pr-2 text-right">SR</th>
                <th className="py-2 text-right">4s/6s</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {entries.map((e, idx) => (
                <tr key={e.id} className="hover:bg-white/5">
                  <td className="py-2.5 pr-2 font-mono font-bold text-amber-300">{idx + 1}</td>
                  <td className="py-2.5 pr-2 font-semibold text-white">{e.playerName}</td>
                  <td className="py-2.5 pr-2 text-slate-400">{GAME_MODES[e.mode]?.label ?? e.mode}</td>
                  <td className="py-2.5 pr-2 text-right font-mono font-bold text-emerald-300">
                    {e.runs}/{e.wickets}
                  </td>
                  <td className="py-2.5 pr-2 text-right font-mono text-slate-200">{e.strikeRate}</td>
                  <td className="py-2.5 text-right font-mono text-amber-300">
                    {e.fours}/{e.sixes}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ModalDialog>
  );
}
