import { useMemo } from 'react';
import { Pause, Play, QrCode, Smartphone, Volume2, VolumeX } from 'lucide-react';
import {
  DELIVERY_PRESETS,
  GAME_MODES,
  SHOT_LABELS,
  formatOvers,
  type BallOutcome,
  type DeliveryType,
} from '@creasestrike/shared';
import { useGameStore } from '../stores/gameStore';
import { audioEngine } from '../services/audioEngine';

interface ScoreboardHUDProps {
  onOpenConnect: () => void;
  onManualBowl: () => void;
  onReturnMenu: () => void;
  onSwingClick: (direction: 'pull' | 'left' | 'straight' | 'right' | 'up' | 'down' | 'cut' | 'late_cut') => void;
}

function ballBadgeClass(o: BallOutcome): string {
  if (o.isWicket) return 'bg-red-500 text-white border-red-300';
  if (o.isSix) return 'bg-amber-400 text-slate-950 border-amber-200';
  if (o.isBoundary) return 'bg-emerald-400 text-slate-950 border-emerald-200';
  if (o.isWide || o.isNoBall) return 'bg-orange-400 text-slate-950 border-orange-200';
  if (o.runs === 0) return 'bg-slate-700 text-slate-200 border-white/15';
  return 'bg-sky-500 text-white border-sky-300';
}

function ballBadgeText(o: BallOutcome): string {
  if (o.isWicket) return 'W';
  if (o.isWide) return o.runs > 1 ? `${o.runs}wd` : 'Wd';
  if (o.isNoBall) return o.runs > 1 ? `${o.runs}nb` : 'Nb';
  if (o.isBye || o.isLegBye) return `${o.runs}${o.isBye ? 'b' : 'lb'}`;
  return String(o.runs);
}

export function ScoreboardHUD({
  onOpenConnect,
  onManualBowl,
  onReturnMenu,
  onSwingClick,
}: ScoreboardHUDProps) {
  const mode = useGameStore((s) => s.mode);
  const phase = useGameStore((s) => s.phase);
  const score = useGameStore((s) => s.score);
  const settings = useGameStore((s) => s.settings);
  const session = useGameStore((s) => s.session);
  const currentDelivery = useGameStore((s) => s.currentDelivery);
  const lastOutcome = useGameStore((s) => s.lastOutcome);
  const liveRuns = useGameStore((s) => s.liveRuns);
  const activeSwing = useGameStore((s) => s.activeSwing);
  const updateSettings = useGameStore((s) => s.updateSettings);
  const pauseGame = useGameStore((s) => s.pauseGame);

  const phoneConnected = Boolean(session?.controllerConnected);
  const showBanner = phase === 'outcome' && lastOutcome;
  const recentBalls = score.history.slice(-6);
  const ballsRemaining = score.maxBalls !== null ? Math.max(0, score.maxBalls - score.balls) : null;
  const reqRuns = score.targetRuns !== null ? Math.max(0, score.targetRuns - score.runs) : null;

  const shotStats = useMemo(() => {
    if (!lastOutcome) return null;
    const swingSpeedKmh = activeSwing?.event.swingSpeed
      ? Math.round(activeSwing.event.swingSpeed * 3.6)
      : Math.round(lastOutcome.shotPower * 112);
    return {
      shotType: SHOT_LABELS[lastOutcome.shotType],
      timing: lastOutcome.shotType === 'none' ? '--' : `${lastOutcome.timing.toUpperCase()} (${lastOutcome.timingErrorMs > 0 ? '+' : ''}${lastOutcome.timingErrorMs}ms)`,
      height: `${lastOutcome.apexMeters.toFixed(1)}m`,
      distance: `${lastOutcome.distanceMeters.toFixed(1)}m`,
      vAngle: `${lastOutcome.launchElevationDeg}°`,
      hAngle: `${lastOutcome.shotAngleDeg > 0 ? '+' : ''}${lastOutcome.shotAngleDeg}°`,
      contact: lastOutcome.contact ? 'YES' : 'NO',
      swingSpeed: `${swingSpeedKmh} km/h`,
    };
  }, [lastOutcome, activeSwing]);

  const toggleSound = () => {
    const next = !settings.soundEnabled;
    updateSettings({ soundEnabled: next });
    audioEngine.setConfig(next, settings.volume, settings.musicVolume);
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between safe-top safe-bottom safe-x">
      {/* Minimal Top Bar */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onReturnMenu}
            title="Return to Main Menu"
            className="pointer-events-auto glass-pill flex items-center gap-1.5 rounded-xl px-3 py-1.5 transition hover:border-emerald-400/50"
          >
            <span className="font-display text-sm font-extrabold uppercase tracking-wider text-white">
              Crease<span className="text-emerald-400">Strike</span>
            </span>
          </button>

          <div className="glass-pill rounded-xl px-3 py-1.5 font-display text-xs font-bold uppercase tracking-wider text-white">
            {GAME_MODES[mode].label}
          </div>

          {score.nextBallFreeHit && (
            <div className="animate-pulse rounded-xl border border-amber-300 bg-amber-400 px-3 py-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-950">
              Free Hit!
            </div>
          )}

          {mode === 'practice' && (
            <div className="pointer-events-auto glass-pill flex flex-wrap items-center gap-2 rounded-xl px-3 py-1 text-xs">
              <label htmlFor="practice-speed" className="font-mono font-bold text-emerald-300">
                {settings.practiceSpeedKmh} km/h
              </label>
              <input
                id="practice-speed"
                type="range"
                min={80}
                max={148}
                step={4}
                value={settings.practiceSpeedKmh}
                onChange={(e) => updateSettings({ practiceSpeedKmh: Number(e.target.value) })}
                className="h-1.5 w-20 accent-emerald-400"
              />
              <select
                aria-label="Practice delivery type"
                value={settings.practiceDeliveryType}
                onChange={(e) =>
                  updateSettings({ practiceDeliveryType: e.target.value as DeliveryType | 'random' })
                }
                className="rounded-lg border border-white/15 bg-slate-900 px-2 py-1 text-[11px] font-semibold text-white"
              >
                <option value="random">Random Mix</option>
                {Object.values(DELIVERY_PRESETS).map((p) => (
                  <option key={p.type} value={p.type}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenConnect}
            className={`glass-pill flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
              phoneConnected ? 'border-emerald-400/50 text-emerald-300' : 'text-slate-200 hover:text-white'
            }`}
          >
            {phoneConnected ? (
              <Smartphone className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            ) : (
              <QrCode className="h-4 w-4 text-amber-400" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{phoneConnected ? 'Phone Bat' : 'Connect Phone'}</span>
          </button>

          <button
            type="button"
            onClick={toggleSound}
            aria-label={settings.soundEnabled ? 'Mute sound' : 'Unmute sound'}
            className="glass-pill flex h-9 w-9 items-center justify-center rounded-xl text-slate-200"
          >
            {settings.soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4 text-red-400" />}
          </button>

          <button
            type="button"
            onClick={pauseGame}
            aria-label="Pause game"
            className="glass-pill flex h-9 w-9 items-center justify-center rounded-xl text-slate-200"
          >
            <Pause className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Center Action / Outcome Callout */}
      <div className="flex flex-1 flex-col items-center justify-start pt-6">
        {phase === 'ready' && (
          <div className="pointer-events-auto flex flex-col items-center gap-2 animate-pop-in">
            <div className="rounded-full border border-white/20 bg-slate-950/65 px-4 py-1 text-xs font-bold uppercase tracking-widest text-emerald-300 backdrop-blur-md">
              {score.balls === 0 ? (session?.controllerReady ? 'Face the bowler and swing your phone' : 'Face the Bowler — Swing with Space / W / A / D') : 'Next Delivery Incoming'}
            </div>
            <button
              type="button"
              onClick={onManualBowl}
              className="flex items-center gap-1.5 rounded-xl border border-emerald-400/50 bg-emerald-500/25 px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-white backdrop-blur-md hover:bg-emerald-500/40"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              Bowl Now
            </button>
          </div>
        )}

        {liveRuns > 0 && phase !== 'outcome' && (
          <div className="rounded-full border border-white/15 bg-slate-950/75 px-4 py-1 font-display text-lg font-extrabold uppercase text-white">
            {liveRuns} {liveRuns === 1 ? 'run' : 'runs'}
          </div>
        )}

        {showBanner && lastOutcome && (
          <div key={lastOutcome.timestamp} className="animate-pop-in flex flex-col items-center text-center">
            <div
              className={`font-display text-5xl font-extrabold italic uppercase leading-none tracking-tight drop-shadow-[0_6px_22px_rgba(0,0,0,0.9)] sm:text-6xl ${
                lastOutcome.isSix
                  ? 'text-amber-300'
                  : lastOutcome.isBoundary
                    ? 'text-emerald-300'
                    : lastOutcome.isWicket
                      ? 'text-red-400'
                      : 'text-white'
              }`}
            >
              {lastOutcome.feedback}
            </div>
            <div className="mt-1 rounded-full border border-white/15 bg-slate-950/75 px-3.5 py-0.5 text-xs font-bold uppercase tracking-wider text-slate-200">
              {lastOutcome.subtext}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Broadcast Suite: Shot Analysis (left) | Scoreboard (center) | Speed Badge (right) */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-end justify-between gap-2">
          {/* Lower-Left Shot Analysis Panel (live real values!) */}
          <div className="glass-panel w-[225px] rounded-xl px-3 py-2 text-[10px] leading-tight">
            <div className="mb-1 flex items-center justify-between border-b border-white/10 pb-1 font-display text-xs font-bold uppercase tracking-wider text-sky-300">
              <span>Shot Analysis</span>
              <span className="font-mono text-[9px] text-slate-400">
                {lastOutcome ? lastOutcome.inputSource.toUpperCase() : 'WAIT'}
              </span>
            </div>
            {shotStats ? (
              <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-slate-300">
                <span className="text-slate-400">Shot</span>
                <span className="truncate text-right font-semibold text-white">{shotStats.shotType}</span>
                <span className="text-slate-400">Timing</span>
                <span className="truncate text-right font-mono font-bold text-emerald-300">{shotStats.timing}</span>
                <span className="text-slate-400">Height</span>
                <span className="text-right font-mono text-white">{shotStats.height}</span>
                <span className="text-slate-400">Distance</span>
                <span className="text-right font-mono text-amber-300">{shotStats.distance}</span>
                <span className="text-slate-400">V. Angle</span>
                <span className="text-right font-mono text-white">{shotStats.vAngle}</span>
                <span className="text-slate-400">H. Angle</span>
                <span className="text-right font-mono text-white">{shotStats.hAngle}</span>
                <span className="text-slate-400">Contact</span>
                <span className={`text-right font-mono font-bold ${lastOutcome?.contact ? 'text-emerald-300' : 'text-red-400'}`}>
                  {shotStats.contact}
                </span>
                <span className="text-slate-400">Swing Spd</span>
                <span className="text-right font-mono text-sky-300">{shotStats.swingSpeed}</span>
              </div>
            ) : (
              <div className="py-2 text-center text-[10px] text-slate-400">
                Swing at a delivery to record live telemetry.
              </div>
            )}
          </div>

          {/* Center Translucent Broadcast Bottom Scoreboard */}
          <div className="glass-panel flex flex-wrap items-center gap-3.5 rounded-xl px-4 py-2">
            {/* Teams */}
            <div className="flex flex-col leading-tight">
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-sky-300">
                CS XI <span className="text-slate-500">vs</span> <span className="text-red-300">RIVALS</span>
              </div>
              <div className="text-[10px] font-semibold text-slate-300">
                {[score.striker, score.nonStriker].map((i, n) => (
                  <div key={n} className={n === 0 ? 'text-white' : 'text-slate-400'}>
                    Batter {i + 1}{n === 0 ? '*' : ''} <span className="font-mono">{score.batters[i].runs} ({score.batters[i].balls})</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Score & Overs */}
            <div className="flex items-baseline gap-2 border-l border-white/10 pl-3">
              <span className="font-display text-3xl font-extrabold leading-none text-white sm:text-4xl">
                {score.runs}
                <span className="text-slate-400">/</span>
                <span className={score.wickets > 0 ? 'text-red-400' : 'text-white'}>{score.wickets}</span>
              </span>
              <div className="font-mono text-[11px] font-bold text-slate-300">
                ({formatOvers(score.balls)})
              </div>
            </div>

            {/* Target / Req / Balls remaining */}
            {score.targetRuns !== null ? (
              <div className="border-l border-white/10 pl-3 text-[10px] leading-tight">
                <div className="font-bold text-amber-300">TGT {score.targetRuns}</div>
                <div className="text-slate-200">
                  Need <span className="font-mono font-bold text-white">{reqRuns}</span> off{' '}
                  <span className="font-mono font-bold text-white">{ballsRemaining}</span>
                </div>
              </div>
            ) : ballsRemaining !== null ? (
              <div className="border-l border-white/10 pl-3 text-[10px] leading-tight">
                <div className="font-bold uppercase text-emerald-300">Balls Left</div>
                <div className="font-mono font-bold text-white">{ballsRemaining}</div>
              </div>
            ) : null}

            {/* Previous delivery pips */}
            <div className="flex items-center gap-1 border-l border-white/10 pl-3">
              {Array.from({ length: 6 }).map((_, i) => {
                const o = recentBalls[i];
                return (
                  <div
                    key={i}
                    className={`flex h-6 min-w-[1.5rem] items-center justify-center rounded-full border px-1 font-mono text-[10px] font-bold ${
                      o ? ballBadgeClass(o) : 'border-white/15 bg-white/5 text-transparent'
                    }`}
                  >
                    {o ? ballBadgeText(o) : '•'}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Lower-Right Slanted Actual Ball Speed Indicator */}
          <div className="flex flex-col items-end gap-1.5">
            <div className="flex items-center overflow-hidden rounded-lg border border-white/20 shadow-xl">
              <div className="bg-gradient-to-r from-red-600 to-orange-500 px-3 py-1.5 font-display text-xs font-extrabold uppercase tracking-wider text-white">
                Speed
              </div>
              <div className="bg-white px-3.5 py-1.5 font-mono text-sm font-black text-slate-950">
                {currentDelivery ? `${currentDelivery.speedKmh} km/h` : '-- km/h'}
              </div>
            </div>
            {/* Compact shot buttons for quick desktop/mouse play */}
            <div className="pointer-events-auto flex flex-wrap justify-end gap-1">
              {(
                [
                  ['pull', 'Pull'],
                  ['left', 'On'],
                  ['straight', 'Drive'],
                  ['up', 'Loft'],
                  ['right', 'Cover'],
                  ['cut', 'Cut'],
                  ['down', 'Block'],
                ] as const
              ).map(([dir, label]) => (
                <button
                  key={dir}
                  type="button"
                  onClick={() => onSwingClick(dir)}
                  className="rounded-lg border border-white/15 bg-slate-950/70 px-2 py-1 text-[10px] font-bold uppercase text-slate-100 backdrop-blur-md hover:border-emerald-400 hover:bg-emerald-500/25"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
