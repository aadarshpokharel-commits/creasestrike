import { useEffect, useMemo, useRef, useState } from 'react';
import { Circle, Download, FolderOpen, Square, X } from 'lucide-react';
import { SHOT_LABELS, cleanMotionSettings, type CalibrationProfile, type MotionBatch, type MotionPreset, type ShotType } from '@creasestrike/shared';
import { onPhoneSwing, phoneSwings, typicalTiming } from '../../game/match/phoneInput';
import { syncPhoneSettings } from '../../services/phoneSettings';
import type { ServerClock } from '../../services/serverClock';
import { getSocket } from '../../services/socketClient';
import { phoneRoute } from '../../services/phoneRoute';
import { useGameStore } from '../../stores/gameStore';
import { shotName } from '../ui/ControllerSettings';
import { setUp } from './accuracy';
import { SensorChart, type ChartMark } from './SensorChart';
import { fromRow, parseRecording, toRow, type MotionRecording } from './recording';
import { playStroke, type StrokeName } from './syntheticPhone';
import { Tracer, type Frame } from './trace';

const LIVE_MS = 6000;
const STROKES: StrokeName[] = ['straight_drive', 'cover_drive', 'on_drive', 'lofted_shot', 'pull_shot', 'hook_shot', 'sweep_shot', 'cut_shot', 'square_cut', 'late_cut', 'defensive'];

function simulated(name: StrokeName): MotionRecording {
  const s = setUp({ seed: Math.floor(Math.random() * 1e6) });
  const rows = s.film((b) => { playStroke(b, name, s.player); }).map(toRow);
  return { format: 'creasestrike-motion', version: 1, recordedAt: new Date().toISOString(), source: 'simulated', device: 'Simulated phone', label: name, profile: s.result!.profile, settings: cleanMotionSettings({ preset: 'normal' }), rows };
}

/**
 * Shows what the phone feels and what the game makes of it. With `clock` it sits beside a match; without, it is a page
 * for studying recordings.
 */
export function MotionDebugDashboard({ onClose, clock }: { onClose?: () => void; clock?: ServerClock }) {
  const session = useGameStore((s) => s.session);
  const profile = useGameStore((s) => s.calibrationProfile);
  const settings = useGameStore((s) => s.settings);
  const updateSettings = useGameStore((s) => s.updateSettings);
  const [recording, setRecording] = useState(false);
  const [label, setLabel] = useState('');
  const [tape, setTape] = useState<MotionRecording | null>(null);
  const [preset, setPreset] = useState<MotionPreset | 'recorded'>('recorded');
  const [error, setError] = useState('');
  const [, redraw] = useState(0);
  const hover = useRef<number | null>(null);
  const batch = useRef<MotionBatch | null>(null);
  const batchAt = useRef(0);
  const rows = useRef<(number | null)[][]>([]);
  const recordingNow = useRef(false);
  recordingNow.current = recording;
  const live = useRef(new Tracer(null, settings.motion, LIVE_MS + 500));
  const picker = useRef<HTMLInputElement>(null);
  const phone = Boolean(clock && session?.controllerConnected);

  useEffect(() => { live.current = new Tracer(profile, settings.motion, LIVE_MS + 500); }, [profile, settings.motion]);

  useEffect(() => {
    if (!clock || !session?.sessionId || !session.controllerConnected) return;
    const socket = getSocket();
    const { sessionId } = session;
    const on = (b: MotionBatch) => {
      batch.current = b;
      batchAt.current = performance.now();
      for (const r of b.rows) live.current.feed(fromRow(r));
      if (recordingNow.current) rows.current.push(...b.rows);
    };
    socket.on('motion-samples', on);
    phoneRoute.samples = on;
    socket.emit('motion-debug', { sessionId, on: true });
    return () => {
      socket.off('motion-samples', on);
      phoneRoute.samples = () => {};
      socket.emit('motion-debug', { sessionId, on: false });
    };
  }, [clock, session?.sessionId, session?.controllerConnected]);

  useEffect(() => {
    const t = window.setInterval(() => redraw((n) => n + 1), 150);
    const off = onPhoneSwing(() => redraw((n) => n + 1));
    return () => { window.clearInterval(t); off(); };
  }, []);

  /** The loaded recording, put through today's recogniser. */
  const replayed = useMemo(() => {
    if (!tape) return null;
    const t = new Tracer(tape.profile, preset === 'recorded' ? cleanMotionSettings(tape.settings) : cleanMotionSettings({ ...tape.settings, preset }));
    for (const r of tape.rows) t.feed(fromRow(r));
    return t;
  }, [tape, preset]);

  const source = () => replayed ?? live.current;
  const view = () => {
    const { frames } = source();
    const end = frames.length ? frames[frames.length - 1].t : 0;
    return { from: replayed && frames.length ? frames[0].t : end - LIVE_MS, to: end, hover: hover.current };
  };
  const marks = (): ChartMark[] => source().swings.map((s) => ({ t: s.motion.impactAt, label: shotName(s.motion.shot) }));

  const stop = () => {
    setRecording(false);
    if (!profile || rows.current.length < 10) { setError(profile ? 'Nothing arrived from the phone.' : 'Calibrate the phone before recording.'); return; }
    setTape({
      format: 'creasestrike-motion', version: 1, recordedAt: new Date().toISOString(), source: 'phone', device: session?.controllerDeviceLabel ?? 'Phone',
      label, profile: profile as CalibrationProfile, settings: settings.motion, rows: rows.current,
    });
    setPreset('recorded');
  };
  const save = () => {
    if (!tape) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(tape)], { type: 'application/json' }));
    a.download = `creasestrike-${tape.source}-${tape.label || 'motion'}-${tape.recordedAt.replace(/[:.]/g, '-')}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const open = async (file: File | undefined) => {
    if (!file) return;
    const got = parseRecording(await file.text());
    setError(got ? '' : 'That file is not a motion recording.');
    if (got) { setTape(got); setPreset('recorded'); }
  };

  const { frames, swings } = source();
  const at = hover.current;
  const frame: Frame | undefined = at === null ? frames[frames.length - 1] : frames.reduce<Frame | undefined>((a, f) => (!a || Math.abs(f.t - at) < Math.abs(a.t - at) ? f : a), undefined);
  const swing = swings[swings.length - 1];
  const played = phoneSwings[phoneSwings.length - 1];
  const fresh = performance.now() - batchAt.current < 600;
  const timing = typicalTiming();
  const n = (v: number | undefined, d = 0) => (v === undefined || Number.isNaN(v) ? '–' : v.toFixed(d));
  const three = (v: number[] | undefined, d = 0) => (v ?? [NaN, NaN, NaN]).map((x) => n(x, d));
  const btn = 'flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-bold text-slate-100 hover:bg-white/15 disabled:opacity-40';
  const chart = { frames: () => source().frames, view, live: !replayed, onHover: (t: number | null) => { hover.current = t; } };
  const facts: [string, string][] = [
    ['State', (frame?.state ?? 'NO DATA').replace(/_/g, ' ').toLowerCase()],
    ['Blade speed', `${n(frame?.speed[0])} °/s`],
    ['Shot', swing ? shotName(swing.motion.shot) : '–'],
    ['Next closest', swing?.second ? shotName(swing.second as ShotType) : '–'],
    ['Confidence', swing ? `${Math.round(swing.motion.confidence * 100)}%` : '–'],
    ['Power', swing ? `${Math.round(swing.power * 100)}%` : '–'],
    ['Path, rise, face', swing ? `${n(swing.motion.pathYawDeg)}° ${n(swing.motion.attackDeg)}° ${n(swing.motion.faceOpenDeg)}°` : '–'],
  ];
  if (clock) {
    facts.push(
      ['Contact timing', played?.timingMs != null ? `${played.timingMs > 0 ? '+' : ''}${Math.round(played.timingMs)} ms` : '–'],
      ['Sensor rate', fresh ? `${Math.round(batch.current!.hz)} per second` : '–'],
      ['Sensor delay', fresh ? `${n(batch.current!.sensorDelayMs, 1)} ms` : '–'],
      ['Phone link', !phone ? '–' : phoneRoute.isDirect() ? 'direct' : 'through the server'],
      ['Computer to server', Number.isNaN(clock.rtt) ? '–' : `${(clock.rtt / 2).toFixed(1)} ms`],
      ['Impact to game', played ? `${Math.round(played.delayMs)} ms` : '–'],
    );
  }

  return (
    <aside className={clock ? 'fixed inset-y-0 right-0 z-50 w-[min(560px,94vw)] overflow-y-auto border-l border-white/10 bg-[#0b1220]/95 p-4 text-white' : 'min-h-screen bg-[#0b1220] p-6 text-white'} aria-label="Motion dashboard">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-xl font-extrabold uppercase tracking-wider">Motion dashboard</h2>
        {onClose && <button type="button" onClick={onClose} aria-label="Close" className={btn}><X className="h-4 w-4" /></button>}
      </div>
      <p className="mt-1 text-xs text-slate-300" role="status">
        {tape ? `${tape.source === 'phone' ? 'Recorded on a phone' : 'Simulated movement, not a real phone'}: ${tape.device}, ${n((tape.rows[tape.rows.length - 1][0]! - tape.rows[0][0]!) / 1000, 1)} s`
          : !clock ? 'Open a recording, or try a simulated stroke.'
            : !phone ? 'No phone is connected.' : fresh ? 'Live from the phone.' : 'Waiting for readings. Choose “Use as a bat” on the phone.'}
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {clock && !recording && <button type="button" className={btn} disabled={!phone || !profile} onClick={() => { rows.current = []; setTape(null); setError(''); setRecording(true); }}><Circle className="h-3.5 w-3.5 fill-red-500 text-red-500" />Record</button>}
        {recording && <button type="button" className={btn} onClick={stop}><Square className="h-3.5 w-3.5 fill-white" />Stop</button>}
        {clock && (
          <select value={label} onChange={(e) => setLabel(e.target.value)} aria-label="Shot being recorded" className="rounded-lg border border-white/15 bg-slate-950 px-2 py-1.5 text-xs">
            <option value="">Any movement</option>
            {STROKES.map((s) => <option key={s} value={s}>{SHOT_LABELS[s]}</option>)}
          </select>
        )}
        <button type="button" className={btn} onClick={() => picker.current?.click()}><FolderOpen className="h-3.5 w-3.5" />Open</button>
        <input ref={picker} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ''; }} />
        {tape && <button type="button" className={btn} onClick={save}><Download className="h-3.5 w-3.5" />Save</button>}
        {tape && clock && <button type="button" className={btn} onClick={() => setTape(null)}>Back to live</button>}
        {!clock && (
          <select value="" onChange={(e) => { setTape(simulated(e.target.value as StrokeName)); setPreset('recorded'); setError(''); }} aria-label="Simulate a stroke" className="rounded-lg border border-white/15 bg-slate-950 px-2 py-1.5 text-xs">
            <option value="" disabled>Simulate…</option>
            {STROKES.map((s) => <option key={s} value={s}>{SHOT_LABELS[s]}</option>)}
          </select>
        )}
        {tape && (
          <select value={preset} onChange={(e) => setPreset(e.target.value as typeof preset)} aria-label="Settings for the replay" className="rounded-lg border border-white/15 bg-slate-950 px-2 py-1.5 text-xs">
            <option value="recorded">Settings as recorded</option>
            <option value="beginner">Beginner</option><option value="normal">Normal</option><option value="pro">Pro</option>
          </select>
        )}
      </div>
      {error && <p className="mt-2 text-xs font-semibold text-amber-200" role="alert">{error}</p>}

      <div className={`mt-3 grid gap-3 ${clock ? '' : 'lg:grid-cols-[1fr,340px]'}`}>
        <div className="space-y-3">
          <SensorChart title="Blade speed" unit="°/s" names={['speed']} pick={(f) => f.speed} marks={marks} floor={300} zeroBased {...chart} />
          <SensorChart title="Gyroscope" unit="°/s" names={['alpha', 'beta', 'gamma']} pick={(f) => f.gyro} floor={200} {...chart} />
          <SensorChart title="Accelerometer" unit="m/s²" names={['x', 'y', 'z']} pick={(f) => f.accel} floor={20} {...chart} />
        </div>
        <div className="space-y-3 text-xs">
          <table className="w-full tabular-nums">
            <thead><tr className="text-left text-slate-400"><th className="font-normal">{at === null ? 'Latest' : 'At the pointer'}</th><th className="text-right font-normal">x / alpha</th><th className="text-right font-normal">y / beta</th><th className="text-right font-normal">z / gamma</th></tr></thead>
            <tbody className="font-mono">
              {([['Gyroscope', three(frame?.gyro)], ['Accelerometer', three(frame?.accel, 1)], ['Orientation', [three(frame?.angles)[0], three(frame?.angles)[1], three(frame?.angles)[2]]]] as const).map(([k, v]) => (
                <tr key={k}><th className="text-left font-sans font-normal text-slate-300">{k}</th>{v.map((x, i) => <td key={i} className="text-right">{x}</td>)}</tr>
              ))}
            </tbody>
          </table>
          <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-0.5 border-t border-white/10 pt-2">
            {facts.map(([k, v]) => [<dt key={k} className="text-slate-400">{k}</dt>, <dd key={`${k}v`} className="text-right font-mono tabular-nums">{v}</dd>])}
          </dl>
          {tape && (
            <p className="border-t border-white/10 pt-2 text-sm">
              {tape.label ? <>Asked for <strong>{shotName(tape.label as ShotType)}</strong>, recognised </> : 'Recognised '}
              <strong>{swings.length ? swings.map((s) => shotName(s.motion.shot)).join(', ') : 'no stroke'}</strong>.
            </p>
          )}
          {clock && timing && Math.abs(timing.ms) >= 10 && (
            <div className="rounded-lg border border-white/15 p-2">
              Your last {timing.count} swings were typically {Math.abs(timing.ms)} ms {timing.ms > 0 ? 'late' : 'early'}.
              <button type="button" className={`${btn} mt-2`} onClick={() => {
                updateSettings({ motion: cleanMotionSettings({ ...settings.motion, responseMs: settings.motion.responseMs + timing.ms }) });
                phoneSwings.length = 0;
                syncPhoneSettings();
              }}>Allow for it</button>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
