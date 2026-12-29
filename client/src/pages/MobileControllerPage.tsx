import { useCallback, useEffect, useRef, useState } from 'react';
import { Battery, Crosshair, Hand, Loader2, Settings, Smartphone, Wifi, WifiOff } from 'lucide-react';
import {
  MOTION_PRESETS, cleanMotionSettings, formatOvers,
  type BallOutcome, type BatteryInfo, type CalibrationProgress, type ConnectionStatus, type MotionSettings, type ScoreState, type SwingDirection,
} from '@creasestrike/shared';
import { MotionPipeline, type RecognisedSwing } from '../controller/MotionPipeline';
import { MotionCalibrationEngine, PRACTICE_SWINGS, isProfile, type CalibrationResult } from '../controller/calibration/MotionCalibrationEngine';
import { MobileControllerSocket } from '../controller/net/MobileControllerSocket';
import { MobileSensorManager, isAppleTouch, type SensorAccess } from '../controller/sensors/MobileSensorManager';
import { powerLevel } from '../controller/swing/SwingPowerCalculator';
import type { RawSample } from '../controller/types';
import { ControllerSettings, shotName } from '../controller/ui/ControllerSettings';

type HandSide = 'right' | 'left';
type Screen = 'setup' | 'calibrate' | 'play' | 'settings';
interface BatteryManagerLike { level: number; charging: boolean; addEventListener(ev: string, fn: () => void): void; removeEventListener(ev: string, fn: () => void): void }

const PROFILE_KEY = 'creasestrike.motion.profile';
const buzz = (pattern: number | number[]) => { try { navigator.vibrate?.(pattern); } catch { /* iPhones cannot */ } };

function savedProfile(hand: HandSide) {
  try {
    const p: unknown = JSON.parse(sessionStorage.getItem(PROFILE_KEY) ?? 'null');
    return isProfile(p) && p.handedness === hand ? p : null;
  } catch { return null; }
}

/** The phone as a bat. Everything here is about talking to the player; reading the movement is MotionPipeline's job. */
export function MobileControllerPage() {
  const [code, setCode] = useState(() => (new URLSearchParams(window.location.search).get('session') ?? '').toUpperCase().trim());
  const [status, setStatus] = useState<ConnectionStatus>('idle');
  const [statusText, setStatusText] = useState('');
  const [screen, setScreen] = useState<Screen>('setup');
  const [access, setAccess] = useState<SensorAccess>(() => MobileSensorManager.support());
  const [mode, setMode] = useState<'motion' | 'touch'>('motion');
  const [progress, setProgress] = useState<CalibrationProgress | null>(null);
  const [calibrated, setCalibrated] = useState(false);
  const [motion, setMotion] = useState<MotionSettings>(MOTION_PRESETS.normal);
  const [hand, setHand] = useState<HandSide>('right');
  const [battery, setBattery] = useState<BatteryInfo | null>(null);
  const [swing, setSwing] = useState<RecognisedSwing | null>(null);
  const [ball, setBall] = useState(false);
  const [outcome, setOutcome] = useState<BallOutcome | null>(null);
  const [score, setScore] = useState<ScoreState | null>(null);

  const link = useRef<MobileControllerSocket | null>(null);
  const sensors = useRef(new MobileSensorManager());
  const pipe = useRef<MotionPipeline | null>(null);
  const calibrator = useRef<MotionCalibrationEngine | null>(null);
  const latest = useRef<RawSample | null>(null);
  const wake = useRef<{ release(): Promise<void> } | null>(null);
  const now = useRef({ motion, hand, screen });
  now.current = { motion, hand, screen };

  const keepAwake = useCallback(async () => {
    try {
      const lock = (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock;
      wake.current = (await lock?.request('screen')) ?? null;
    } catch { /* low battery, or not supported */ }
  }, []);

  const startPipeline = useCallback((profile: CalibrationResult['profile'], warm?: CalibrationResult) => {
    pipe.current = new MotionPipeline(profile, now.current.motion, {
      onNotice: (id) => link.current?.notice(id),
      onCancel: (id) => link.current?.cancel(id),
      onSwing: (s) => {
        link.current?.swing(s);
        if (s.motion.final) { setSwing(s); buzz(25); }
      },
    }, warm);
    setCalibrated(true);
    link.current?.setProfile(profile);
  }, []);

  /** Every sensor reading comes through here. The object is reused by the browser side, so it is copied when kept. */
  const onSample = useCallback((s: RawSample) => {
    latest.current = s;
    const { health } = sensors.current;
    const learning = calibrator.current;
    if (learning) {
      learning.feed({ ...s });
      if (learning.step === 'done' && learning.result) {
        calibrator.current = null;
        const { result } = learning;
        try { sessionStorage.setItem(PROFILE_KEY, JSON.stringify(result.profile)); } catch { /* private browsing */ }
        startPipeline(result.profile, result);
        link.current?.setReady('motion');
        buzz([40, 40, 80]);
        setScreen('play');
      }
      link.current?.raw(s, 'CALIBRATING', health.hz, health.delayMs);
      return;
    }
    const p = pipe.current;
    if (!p) return;
    const bat = p.feed(s);
    if (bat) link.current?.pose(bat);
    link.current?.raw(s, p.swing.state, health.hz, health.delayMs);
  }, [startPipeline]);

  const calibrate = useCallback(() => {
    pipe.current = null;
    setCalibrated(false);
    setScreen('calibrate');
    link.current?.setReady(null);
    link.current?.calibrationStarted();
    let step = '';
    calibrator.current = new MotionCalibrationEngine(now.current.hand, isAppleTouch(), (p) => {
      if (p.step !== step) { if (step) buzz(60); step = p.step; }
      setProgress(p);
      link.current?.calibrationProgress(p);
    });
  }, []);

  const useTouch = () => {
    sensors.current.stop();
    calibrator.current = null;
    pipe.current = null;
    setMode('touch');
    setScreen('play');
    link.current?.setReady('touch');
    void keepAwake();
  };

  /** Runs straight from the tap, which iPhones insist on. */
  const useMotion = async () => {
    const got = await sensors.current.request();
    setAccess(got);
    if (got !== 'granted') return;
    setMode('motion');
    void keepAwake();
    sensors.current.start(onSample, () => {
      calibrator.current = null;
      setAccess('silent');
      setScreen('setup');
      link.current?.setReady(null);
    });
    const saved = savedProfile(now.current.hand);
    if (saved) {
      startPipeline(saved);
      setScreen('play');
      link.current?.setReady('motion');
    } else calibrate();
  };

  const applySettings = useCallback((next: MotionSettings, nextHand: HandSide) => {
    const changedHand = nextHand !== now.current.hand;
    setMotion(next);
    setHand(nextHand);
    now.current = { ...now.current, motion: next, hand: nextHand };
    if (changedHand && (pipe.current || calibrator.current)) calibrate(); // the grip and stance are different
    else pipe.current?.configure(next, nextHand);
  }, [calibrate]);

  useEffect(() => {
    let ballTimer = 0;
    const l = new MobileControllerSocket({
      onStatus: (s, text) => { setStatus(s); setStatusText(text); },
      onBall: () => {
        setBall(true);
        setOutcome(null);
        setSwing(null);
        window.clearTimeout(ballTimer);
        ballTimer = window.setTimeout(() => setBall(false), 2200);
      },
      onResult: (o) => { setOutcome(o); setBall(false); if (o.isSix || o.isWicket) buzz([90, 40, 120]); },
      onScore: setScore,
      onSettings: (m, h) => applySettings(cleanMotionSettings(m), h),
    });
    link.current = l;
    const manager = sensors.current;
    const first = new URLSearchParams(window.location.search).get('session');
    if (first) l.connect(first);

    // A phone that was asleep has missed readings, so nothing half-finished may survive
    const visible = () => { if (document.hidden) pipe.current?.interrupt(); else if (wake.current) void keepAwake(); };
    document.addEventListener('visibilitychange', visible);

    let bm: BatteryManagerLike | null = null;
    const readBattery = () => { if (bm) { const b = { level: bm.level, charging: bm.charging }; setBattery(b); l.setBattery(b); } };
    (navigator as Navigator & { getBattery?: () => Promise<BatteryManagerLike> }).getBattery?.().then((m) => {
      bm = m;
      readBattery();
      m.addEventListener('levelchange', readBattery);
      m.addEventListener('chargingchange', readBattery);
    }).catch(() => {});
    return () => {
      window.clearTimeout(ballTimer);
      document.removeEventListener('visibilitychange', visible);
      bm?.removeEventListener('levelchange', readBattery);
      bm?.removeEventListener('chargingchange', readBattery);
      manager.stop();
      void wake.current?.release();
      l.dispose();
    };
  }, [applySettings, keepAwake]);

  const connected = status === 'connected';
  const busy = status === 'connecting' || status === 'reconnecting';
  const header = (
    <div className="flex items-center justify-between gap-2 text-xs font-bold">
      <span className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 ${connected ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200' : busy ? 'border-amber-400/40 bg-amber-500/15 text-amber-200' : 'border-red-400/40 bg-red-500/15 text-red-200'}`} role="status">
        {connected ? <Wifi className="h-3.5 w-3.5" /> : busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <WifiOff className="h-3.5 w-3.5" />}
        {connected ? 'Connected' : busy ? 'Connecting' : 'Not connected'}
      </span>
      {score && screen === 'play' && <span className="font-mono text-sm text-white">{score.runs}/{score.wickets} <span className="text-slate-400">({formatOvers(score.balls)})</span></span>}
      {battery && <span className="flex items-center gap-1 text-slate-300"><Battery className="h-4 w-4" aria-label="Battery" />{Math.round(battery.level * 100)}%</span>}
    </div>
  );
  const page = 'flex h-[100dvh] w-full flex-col gap-3 bg-stadium-night text-white safe-top safe-bottom safe-x select-none';
  const main = 'w-full rounded-2xl bg-emerald-500 py-4 font-display text-2xl font-extrabold uppercase tracking-wider text-slate-950 active:scale-[0.98] disabled:opacity-40';
  const minor = 'flex w-full items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/5 py-3 text-sm font-bold text-slate-100';

  if (screen === 'settings') {
    return (
      <div className={`${page} overflow-y-auto`}>
        {header}
        <h1 className="font-display text-2xl font-extrabold uppercase">Motion settings</h1>
        <ControllerSettings motion={motion} hand={hand} onChange={(m, h) => { applySettings(m, h); link.current?.sendSettings(m, h); }} />
        {mode === 'motion' && calibrated && <Readings sample={latest} sensors={sensors.current} pipe={pipe} />}
        <div className="mt-auto space-y-2">
          {mode === 'motion' && <button type="button" className={minor} onClick={calibrate}><Crosshair className="h-4 w-4" />Recalibrate</button>}
          <button type="button" className={minor} onClick={useTouch}><Hand className="h-4 w-4" />Use the swipe pad instead</button>
          <button type="button" className={main} onClick={() => setScreen(calibrated || mode === 'touch' ? 'play' : 'setup')}>Done</button>
        </div>
      </div>
    );
  }

  if (screen === 'calibrate' && progress) {
    const at = progress.step === 'aim' ? 0 : progress.step === 'stance' ? 1 : 2;
    return (
      <div className={page}>
        {header}
        <div className="flex gap-1.5" aria-label={`Step ${at + 1} of 3`}>
          {[0, 1, 2].map((i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= at ? 'bg-emerald-400' : 'bg-white/15'}`} />)}
        </div>
        <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center">
          <Smartphone className="h-28 w-28 text-emerald-400 transition-transform duration-500" strokeWidth={1.2} aria-hidden="true"
            style={{ transform: at === 0 ? 'perspective(300px) rotateX(62deg)' : at === 1 ? 'rotate(180deg)' : 'rotate(135deg)' }} />
          <p className="max-w-xs text-xl font-bold leading-snug" role="status">{progress.message}</p>
          {progress.step === 'failed' ? <button type="button" className={main} onClick={calibrate}>Try again</button>
            : at === 2 ? <div className="font-display text-6xl font-extrabold text-emerald-300">{progress.swings}/{PRACTICE_SWINGS}</div>
              : (
                <div className="h-3 w-56 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label="Hold steady" aria-valuenow={Math.round(progress.progress * 100)}>
                  <div className="h-full bg-emerald-400" style={{ width: `${progress.progress * 100}%` }} />
                </div>
              )}
        </div>
        <p className="text-center text-xs text-slate-400">Hold the phone tightly and keep clear of people, lights and furniture.</p>
        {at === 2 && progress.step !== 'failed' && <button type="button" className={minor} onClick={() => calibrator.current?.skipSwings()}>Skip the practice swings</button>}
        <button type="button" className={minor} onClick={useTouch}><Hand className="h-4 w-4" />Use the swipe pad instead</button>
      </div>
    );
  }

  if (screen === 'play') {
    const colour = !connected ? 'border-red-400 bg-red-500/15' : outcome?.isWicket ? 'border-red-400 bg-red-500/20' : ball ? 'border-amber-300 bg-amber-500/25' : outcome?.isBoundary ? 'border-emerald-300 bg-emerald-500/25' : 'border-white/15 bg-slate-950/60';
    return (
      <div className={page}>
        {header}
        <SwipePad on={mode === 'touch'} onSwipe={(e) => { if (link.current?.swipe(e)) buzz(30); }} className={`flex flex-1 flex-col items-center justify-center gap-3 rounded-3xl border-4 p-5 text-center ${colour}`}>
          <div className="font-display text-6xl font-extrabold uppercase leading-none" role="status">
            {!connected ? 'Wait' : swing && mode === 'motion' ? shotName(swing.motion.shot) : outcome ? outcome.feedback : ball ? 'Ball!' : 'Ready'}
          </div>
          <p className="max-w-xs text-base font-semibold text-slate-200">
            {!connected ? statusText || 'Finding the computer again.'
              : swing && mode === 'motion' ? outcome ? `${outcome.feedback}. ${outcome.subtext}` : `${powerLevel(swing.power)} swing`
                : outcome ? outcome.subtext
                  : mode === 'motion' ? 'Stand side-on, hang the bat down and watch the big screen.' : 'Swipe up to drive, left or right to place it, down to block.'}
          </p>
          {swing && mode === 'motion' && (
            <div className="h-3 w-56 overflow-hidden rounded-full bg-white/10" role="meter" aria-label="Swing power" aria-valuenow={Math.round(swing.power * 100)}>
              <div className="h-full bg-emerald-400" style={{ width: `${swing.power * 100}%` }} />
            </div>
          )}
        </SwipePad>
        <div className="grid grid-cols-2 gap-2">
          {mode === 'motion' ? <HoldButton onHold={calibrate} /> : <button type="button" className={minor} onClick={() => setScreen('setup')}><Smartphone className="h-4 w-4" />Motion bat</button>}
          <button type="button" className={minor} onClick={() => setScreen('settings')}><Settings className="h-4 w-4" />Settings</button>
        </div>
      </div>
    );
  }

  const trouble: Partial<Record<SensorAccess, string>> = {
    insecure: 'This page was opened with http, and phones only share motion sensors with https pages. Scan the code on the computer again, and accept the warning about the certificate.',
    unsupported: 'This browser has no motion sensors. You can play with the swipe pad.',
    denied: 'Motion access was refused. On iPhone, close this tab and scan the code again to be asked once more. On Android, allow motion sensors in the site settings.',
    silent: 'Motion access is on, but the phone is sending no readings. Check that motion sensors are allowed in the browser’s site settings.',
  };
  return (
    <div className={`${page} overflow-y-auto`}>
      {header}
      <div className="font-display text-3xl font-extrabold uppercase tracking-wider">Crease<span className="text-emerald-400">Strike</span></div>
      {!connected && (
        <form className="glass-panel rounded-2xl p-4" onSubmit={(e) => { e.preventDefault(); link.current?.connect(code); }}>
          <label htmlFor="session-input" className="text-sm font-bold">Code on the computer</label>
          <div className="mt-2 flex gap-2">
            <input id="session-input" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={8} autoComplete="off" autoCapitalize="characters"
              className="min-w-0 flex-1 rounded-xl border border-white/15 bg-slate-950 px-3 py-2.5 font-mono text-lg font-bold tracking-widest focus:border-emerald-400 focus:outline-none" />
            <button type="submit" className="rounded-xl bg-white/15 px-4 text-sm font-bold">Connect</button>
          </div>
          {statusText && <p className="mt-2 text-sm font-semibold text-amber-200">{statusText}</p>}
        </form>
      )}
      <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
        <Smartphone className="h-24 w-24 rotate-180 text-emerald-400" strokeWidth={1.2} aria-hidden="true" />
        <p className="max-w-xs text-lg font-semibold">Your phone is the bat. Setting it up takes about 20 seconds.</p>
        {trouble[access] && <p className="max-w-sm rounded-xl border border-amber-400/40 bg-amber-500/10 p-3 text-sm text-amber-100" role="alert">{trouble[access]}</p>}
      </div>
      <button type="button" className={main} disabled={!connected || access === 'insecure' || access === 'unsupported'} onClick={useMotion}>Use as a bat</button>
      <button type="button" className={minor} disabled={!connected} onClick={useTouch}><Hand className="h-4 w-4" />Use the swipe pad instead</button>
    </div>
  );
}

/** A tight grip presses the screen by accident, so this only works when held. */
function HoldButton({ onHold }: { onHold: () => void }) {
  const [held, setHeld] = useState(false);
  const timer = useRef(0);
  const stop = () => { window.clearTimeout(timer.current); setHeld(false); };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <button type="button" onPointerDown={() => { setHeld(true); timer.current = window.setTimeout(() => { setHeld(false); onHold(); }, 700); }}
      onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} onContextMenu={(e) => e.preventDefault()} onKeyDown={(e) => { if (e.key === 'Enter') onHold(); }}
      className="relative flex touch-none items-center justify-center gap-2 overflow-hidden rounded-2xl bg-emerald-500 py-3 text-sm font-extrabold text-slate-950">
      <span className="absolute inset-y-0 left-0 bg-emerald-300" style={{ width: held ? '100%' : 0, transition: held ? 'width 700ms linear' : 'none' }} />
      <Crosshair className="relative h-4 w-4" /><span className="relative">Hold to recalibrate</span>
    </button>
  );
}

function SwipePad({ on, onSwipe, className, children }: {
  on: boolean; className: string; children: React.ReactNode;
  onSwipe: (e: { intensity: number; direction: SwingDirection; angleDeg: number; elevationDeg: number; swingSpeed: number; durationMs: number }) => void;
}) {
  const start = useRef<{ x: number; y: number; t: number } | null>(null);
  const end = (e: React.PointerEvent) => {
    const from = start.current;
    start.current = null;
    if (!on || !from) return;
    const dx = e.clientX - from.x;
    const dy = e.clientY - from.y;
    const dt = Math.max(40, performance.now() - from.t);
    const dist = Math.hypot(dx, dy);
    let [angleDeg, elevationDeg, intensity] = [0, 22, 0.85];
    let direction: SwingDirection = 'straight';
    if (dist > 28) {
      intensity = Math.min(1, Math.max(0.35, (dist / dt) * 0.65));
      angleDeg = Math.max(-52, Math.min(52, Math.round((dx / Math.max(40, Math.abs(dy) + 50)) * 68)));
      elevationDeg = Math.max(6, Math.min(46, Math.round(14 + Math.max(0, -dy) * 0.14)));
      if (dy > 90 && Math.abs(dx) < 60) { direction = 'down'; intensity = 0.24; elevationDeg = 6; }
      else if (angleDeg <= -26) direction = 'pull';
      else if (angleDeg < -10) direction = 'left';
      else if (angleDeg >= 34) direction = 'late_cut';
      else if (angleDeg >= 24) direction = 'cut';
      else if (angleDeg > 10) direction = 'right';
      else if (elevationDeg > 30) direction = 'up';
    }
    onSwipe({ intensity: Math.round(intensity * 100) / 100, direction, angleDeg, elevationDeg, swingSpeed: Math.round(12 + intensity * 22), durationMs: Math.round(dt) });
  };
  return (
    <div className={`touch-none ${className}`} onPointerDown={(e) => { start.current = { x: e.clientX, y: e.clientY, t: performance.now() }; }} onPointerUp={end} onPointerCancel={() => { start.current = null; }}>
      {children}
    </div>
  );
}

/** Live numbers, for checking that the sensors work. Kept off the playing screen. */
function Readings({ sample, sensors, pipe }: { sample: React.RefObject<RawSample | null>; sensors: MobileSensorManager; pipe: React.RefObject<MotionPipeline | null> }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = window.setInterval(() => tick((n) => n + 1), 150); return () => window.clearInterval(t); }, []);
  const s = sample.current;
  if (!s) return null;
  const n = (v: number, d = 0) => (Number.isNaN(v) ? 'none' : v.toFixed(d));
  const { health } = sensors;
  const rows: [string, string][] = [
    ['Sensors', [health.motion && 'accelerometer', health.gyroscope && 'gyroscope', health.orientation && 'orientation'].filter(Boolean).join(', ')],
    ['Rate', `${Math.round(health.hz)} per second, ${health.delayMs.toFixed(0)} ms old`],
    ['Accelerometer', `${n(s.ax, 1)}  ${n(s.ay, 1)}  ${n(s.az, 1)} m/s²`],
    ['Gyroscope', `${n(s.ra)}  ${n(s.rb)}  ${n(s.rg)} °/s`],
    ['Orientation', `${n(s.oa)}  ${n(s.ob)}  ${n(s.og)} °`],
    ['Swing', (pipe.current?.swing.state ?? '').replace(/_/g, ' ').toLowerCase()],
  ];
  return (
    <dl className="glass-panel grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 rounded-2xl p-3 text-xs">
      {rows.map(([k, v]) => [<dt key={k} className="text-slate-400">{k}</dt>, <dd key={`${k}v`} className="text-right font-mono tabular-nums">{v}</dd>])}
    </dl>
  );
}
