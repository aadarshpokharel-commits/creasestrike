import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Battery,
  Bug,
  CheckCircle2,
  Hand,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import {
  formatOvers,
  type BallOutcome,
  type BatteryInfo,
  type CalibrationProfile,
  type ConnectionStatus,
  type ScoreState,
  type SwingDirection,
  type SwingEvent,
} from '@creasestrike/shared';
import { getSocket } from '../services/socketClient';
import {
  MotionSensorService,
  type MotionSample,
  type SensorPermissionState,
} from '../controller/sensors/motionSensor';
import {
  computeCalibrationProfile,
  defaultCalibrationProfile,
} from '../controller/calibration/calibrator';
import { SwingDetector } from '../controller/swingDetection/swingDetector';

type CalibrationStep = 'idle' | 'hold' | 'test_swing' | 'done';

interface NavigatorWithBattery extends Navigator {
  getBattery?: () => Promise<{
    level: number;
    charging: boolean;
    addEventListener?: (ev: string, fn: () => void) => void;
  }>;
}

export function MobileControllerPage() {
  const params = new URLSearchParams(window.location.search);
  const initialSessionId = (params.get('session') || '').toUpperCase().trim();

  const [sessionIdInput, setSessionIdInput] = useState(initialSessionId);
  const [activeSessionId, setActiveSessionId] = useState(initialSessionId);
  const [connStatus, setConnStatus] = useState<ConnectionStatus>('idle');
  const [connError, setConnError] = useState('');

  const [sensorState, setSensorState] = useState<SensorPermissionState>('unknown');
  const [controlMode, setControlMode] = useState<'motion' | 'touch'>('motion');
  const [isPlaying, setIsPlaying] = useState(false);
  const [showDebug, setShowDebug] = useState(false);
  const [motionSensitivity, setMotionSensitivity] = useState(1.0);
  const [battery, setBattery] = useState<BatteryInfo | null>(null);

  const [calStep, setCalStep] = useState<CalibrationStep>('idle');
  const [profile, setProfile] = useState<CalibrationProfile | null>(null);
  const [liveSample, setLiveSample] = useState<MotionSample | null>(null);
  const [hasRealSensorData, setHasRealSensorData] = useState(false);

  const [swingLog, setSwingLog] = useState<SwingEvent[]>([]);
  const [lastSwing, setLastSwing] = useState<SwingEvent | null>(null);
  const [lastOutcome, setLastOutcome] = useState<BallOutcome | null>(null);
  const [ballIncoming, setBallIncoming] = useState(false);
  const [score, setScore] = useState<ScoreState | null>(null);

  const sensorRef = useRef<MotionSensorService | null>(null);
  const detectorRef = useRef<SwingDetector | null>(null);
  const stopSensorRef = useRef<(() => void) | null>(null);
  const neutralSamplesRef = useRef<MotionSample[]>([]);
  const testSwingSamplesRef = useRef<MotionSample[]>([]);
  const touchStartRef = useRef<{ x: number; y: number; ts: number } | null>(null);
  const calStepRef = useRef<CalibrationStep>('idle');
  const isPlayingRef = useRef(false);
  const activeSessionIdRef = useRef(initialSessionId);
  const batteryRef = useRef<BatteryInfo | null>(null);

  useEffect(() => {
    calStepRef.current = calStep;
  }, [calStep]);
  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);
  useEffect(() => {
    activeSessionIdRef.current = activeSessionId;
  }, [activeSessionId]);
  useEffect(() => {
    batteryRef.current = battery;
  }, [battery]);

  // Apply desktop motion sensitivity multiplier dynamically to detector threshold
  useEffect(() => {
    if (!profile || !detectorRef.current) return;
    const adjusted: CalibrationProfile = {
      ...profile,
      accelThreshold: Math.max(5.5, profile.accelThreshold / Math.max(0.5, motionSensitivity)),
      gyroThreshold: Math.max(120, profile.gyroThreshold / Math.max(0.5, motionSensitivity)),
    };
    detectorRef.current.setProfile(adjusted);
  }, [motionSensitivity, profile]);

  const emitSwing = useCallback((event: SwingEvent) => {
    setLastSwing(event);
    setSwingLog((prev) => [event, ...prev].slice(0, 6));
    try {
      navigator.vibrate?.(event.intensity > 0.7 ? [45, 25, 35] : 30);
    } catch {
      // vibrate unsupported on iOS Safari
    }
    const socket = getSocket();
    if (socket.connected) {
      socket.emit('swing-detected', event);
    }
  }, []);

  const joinSession = useCallback((sid: string) => {
    const clean = sid.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean.length < 4) {
      setConnError('Enter a valid 6-character session ID.');
      return;
    }
    setActiveSessionId(clean);
    setConnError('');
    setConnStatus('connecting');

    const socket = getSocket();
    const tokenKey = `creasestrike.token.${clean}`;
    const reconnectToken = sessionStorage.getItem(tokenKey) || undefined;
    const deviceLabel = /iPhone|iPad|iPod/i.test(navigator.userAgent)
      ? 'iPhone'
      : /Android/i.test(navigator.userAgent)
        ? 'Android Phone'
        : 'Mobile Browser';

    const doJoin = () => {
      socket.emit('join-session', { sessionId: clean, deviceLabel, reconnectToken }, (res) => {
        if (res.ok && res.session) {
          if (res.reconnectToken) sessionStorage.setItem(tokenKey, res.reconnectToken);
          setConnStatus('connected');
          setConnError('');
          if (batteryRef.current) {
            socket.emit('controller-status', {
              sessionId: clean,
              battery: batteryRef.current,
              sensorMode: controlMode,
            });
          }
        } else {
          setConnStatus(res.code === 'EXPIRED' ? 'session_expired' : 'disconnected');
          setConnError(res.error || 'Could not join session.');
        }
      });
    };

    if (socket.connected) doJoin();
    else socket.once('connect', doJoin);
  }, [controlMode]);

  useEffect(() => {
    // Check genuine Battery Status API (only available on supported Chromium/Android browsers)
    const nav = navigator as NavigatorWithBattery;
    if (typeof nav.getBattery === 'function') {
      nav
        .getBattery()
        .then((bm) => {
          const updateBat = () => {
            const info: BatteryInfo = { level: bm.level, charging: bm.charging };
            setBattery(info);
            const sid = activeSessionIdRef.current;
            const sock = getSocket();
            if (sid && sock.connected) {
              sock.emit('controller-status', { sessionId: sid, battery: info });
            }
          };
          updateBat();
          bm.addEventListener?.('levelchange', updateBat);
          bm.addEventListener?.('chargingchange', updateBat);
        })
        .catch(() => {});
    }

    const svc = new MotionSensorService();
    sensorRef.current = svc;
    const support = svc.checkSupport();
    setSensorState(support);
    if (support === 'insecure_context' || support === 'unsupported') {
      setControlMode('touch');
    }

    if (initialSessionId) {
      joinSession(initialSessionId);
    }

    const socket = getSocket();
    const onDisconnect = () => setConnStatus('reconnecting');
    const onConnect = () => {
      if (activeSessionIdRef.current) joinSession(activeSessionIdRef.current);
    };
    const onBallDelivered = () => {
      setBallIncoming(true);
      setLastOutcome(null);
      try {
        navigator.vibrate?.(20);
      } catch {
        // ignore
      }
      setTimeout(() => setBallIncoming(false), 1800);
    };
    const onShotResult = ({ outcome }: { outcome: BallOutcome }) => {
      setLastOutcome(outcome);
      setBallIncoming(false);
      if (outcome.isSix) navigator.vibrate?.([70, 40, 120]);
      else if (outcome.isWicket) navigator.vibrate?.([140, 50, 90]);
    };
    const onScoreUpdate = ({ score: nextScore }: { score: ScoreState }) => setScore(nextScore);
    const onSettingsSync = (payload: { motionSensitivity: number }) => {
      if (typeof payload.motionSensitivity === 'number') {
        setMotionSensitivity(payload.motionSensitivity);
      }
    };
    const onExpired = () => {
      setConnStatus('session_expired');
      setConnError('Session expired. Scan a fresh QR code on the desktop.');
    };

    socket.on('disconnect', onDisconnect);
    socket.on('connect', onConnect);
    socket.on('ball-delivered', onBallDelivered);
    socket.on('shot-result', onShotResult);
    socket.on('score-update', onScoreUpdate);
    socket.on('settings-sync', onSettingsSync);
    socket.on('session-expired', onExpired);

    const hb = window.setInterval(() => {
      if (activeSessionIdRef.current && socket.connected) {
        socket.emit('heartbeat', { sessionId: activeSessionIdRef.current, role: 'controller', ts: Date.now() });
      }
    }, 15_000);

    return () => {
      window.clearInterval(hb);
      stopSensorRef.current?.();
      socket.off('disconnect', onDisconnect);
      socket.off('connect', onConnect);
      socket.off('ball-delivered', onBallDelivered);
      socket.off('shot-result', onShotResult);
      socket.off('score-update', onScoreUpdate);
      socket.off('settings-sync', onSettingsSync);
      socket.off('session-expired', onExpired);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startMotionSensors = async () => {
    const svc = sensorRef.current;
    if (!svc) return;
    const perm = await svc.requestPermission();
    setSensorState(perm);
    if (perm !== 'granted') {
      setControlMode('touch');
      return;
    }

    setControlMode('motion');
    stopSensorRef.current?.();

    const activeProfile = profile ?? defaultCalibrationProfile();
    detectorRef.current = new SwingDetector({
      sessionId: activeSessionIdRef.current || 'LOCAL',
      profile: activeProfile,
      onSwing: (ev) => {
        if (isPlayingRef.current || showDebug) emitSwing(ev);
      },
    });

    let lastUiUpdate = 0;
    stopSensorRef.current = svc.start((sample) => {
      if (sample.accelMagnitude > 0 || sample.gyroMagnitude > 0) {
        setHasRealSensorData(true);
      }
      const now = performance.now();
      if (now - lastUiUpdate > 80) {
        lastUiUpdate = now;
        setLiveSample(sample);
      }

      if (calStepRef.current === 'hold') {
        neutralSamplesRef.current.push(sample);
      } else if (calStepRef.current === 'test_swing') {
        testSwingSamplesRef.current.push(sample);
      } else if (detectorRef.current) {
        detectorRef.current.feed(sample);
      }
    });
  };

  const runCalibration = async () => {
    if (sensorState !== 'granted' && controlMode === 'motion') {
      await startMotionSensors();
    }
    neutralSamplesRef.current = [];
    testSwingSamplesRef.current = [];
    setCalStep('hold');
    const socket = getSocket();
    if (activeSessionId && socket.connected) {
      socket.emit('calibration-start', { sessionId: activeSessionId });
    }

    setTimeout(() => {
      setCalStep('test_swing');
      setTimeout(() => {
        const computed = computeCalibrationProfile(
          neutralSamplesRef.current,
          testSwingSamplesRef.current,
        );
        setProfile(computed);
        detectorRef.current?.setProfile({
          ...computed,
          accelThreshold: Math.max(5.5, computed.accelThreshold / Math.max(0.5, motionSensitivity)),
        });
        setCalStep('done');
        if (activeSessionId && socket.connected) {
          socket.emit('calibration-complete', { sessionId: activeSessionId, profile: computed });
        }
      }, 2200);
    }, 1800);
  };

  const handleStartPlaying = () => {
    if (!activeSessionId) return;
    detectorRef.current?.setSessionId(activeSessionId);
    setIsPlaying(true);
    const socket = getSocket();
    if (socket.connected) {
      socket.emit('controller-ready', {
        sessionId: activeSessionId,
        ready: true,
        sensorMode: controlMode,
        battery: batteryRef.current,
      });
    }
  };

  const handleTouchStart = (e: React.TouchEvent | React.PointerEvent) => {
    const pt = 'touches' in e ? e.touches[0] : e;
    touchStartRef.current = { x: pt.clientX, y: pt.clientY, ts: performance.now() };
  };

  const handleTouchEnd = (e: React.TouchEvent | React.PointerEvent) => {
    const start = touchStartRef.current;
    if (!start || !activeSessionId) return;
    touchStartRef.current = null;
    const pt = 'changedTouches' in e ? e.changedTouches[0] : e;
    const dx = pt.clientX - start.x;
    const dy = pt.clientY - start.y;
    const dt = Math.max(40, performance.now() - start.ts);
    const dist = Math.hypot(dx, dy);

    let angleDeg = 0;
    let elevationDeg = 22;
    let intensity = 0.85;
    let direction: SwingDirection = 'straight';

    if (dist > 28) {
      const speedPx = dist / dt;
      intensity = Math.min(1, Math.max(0.35, speedPx * 0.65));
      angleDeg = Math.max(-52, Math.min(52, Math.round((dx / Math.max(40, Math.abs(dy) + 50)) * 68)));
      elevationDeg = Math.max(6, Math.min(46, Math.round(14 + Math.max(0, -dy) * 0.14)));
      if (dy > 90 && Math.abs(dx) < 60) {
        direction = 'down';
        intensity = 0.24;
        elevationDeg = 6;
      } else if (angleDeg <= -26) direction = 'pull';
      else if (angleDeg < -10) direction = 'left';
      else if (angleDeg >= 34) direction = 'late_cut';
      else if (angleDeg >= 24) direction = 'cut';
      else if (angleDeg > 10) direction = 'right';
      else if (elevationDeg > 30) direction = 'up';
    }

    emitSwing({
      sessionId: activeSessionId,
      intensity: Math.round(intensity * 100) / 100,
      direction,
      angleDeg,
      elevationDeg,
      swingSpeed: Math.round(12 + intensity * 22),
      durationMs: Math.round(dt),
      timestamp: Date.now(),
      source: 'touch',
    });
  };

  if (isPlaying && connStatus === 'connected') {
    return (
      <div className="flex h-[100dvh] w-full flex-col justify-between bg-stadium-night text-white safe-top safe-bottom safe-x select-none overflow-hidden">
        <div className="flex items-center justify-between gap-2 pb-2">
          <div className="flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-200">
            <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{activeSessionId}</span>
            <span className="text-emerald-400">• {controlMode === 'motion' ? 'Motion' : 'Swipe'}</span>
          </div>
          {score && (
            <div className="font-mono text-sm font-bold text-white">
              {score.runs}/{score.wickets}{' '}
              <span className="text-slate-400">({formatOvers(score.balls)})</span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setIsPlaying(false)}
            className="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-300"
          >
            Setup
          </button>
        </div>

        <div
          onPointerDown={handleTouchStart}
          onPointerUp={handleTouchEnd}
          className={`relative flex flex-1 touch-none flex-col items-center justify-center rounded-3xl border-2 p-6 text-center transition-all ${
            ballIncoming
              ? 'border-amber-400 bg-gradient-to-b from-amber-500/20 to-emerald-500/10 shadow-[0_0_50px_rgba(245,179,1,0.3)]'
              : lastOutcome?.isSix
                ? 'border-amber-300 bg-amber-500/20'
                : lastOutcome?.isWicket
                  ? 'border-red-500 bg-red-500/20'
                  : 'border-emerald-400/30 bg-gradient-to-b from-slate-900/90 to-slate-950'
          }`}
        >
          {ballIncoming ? (
            <div className="animate-pulse">
              <Zap className="mx-auto h-14 w-14 text-amber-400" aria-hidden="true" />
              <div className="mt-2 font-display text-4xl font-extrabold uppercase tracking-wider text-amber-300">
                Swing Now!
              </div>
              <p className="mt-1 text-xs text-amber-100/80">
                {controlMode === 'motion' ? 'Swing your phone like a bat' : 'Swipe upward to strike'}
              </p>
            </div>
          ) : lastOutcome ? (
            <div className="animate-pop-in">
              <div
                className={`font-display text-5xl font-extrabold uppercase italic ${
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
              <div className="mt-1 text-sm font-semibold text-slate-300">{lastOutcome.subtext}</div>
            </div>
          ) : (
            <div>
              <Smartphone
                className="mx-auto h-14 w-14 text-emerald-400"
                style={{ transform: `rotate(${Math.max(-35, Math.min(35, lastSwing?.angleDeg || 0))}deg)` }}
                aria-hidden="true"
              />
              <div className="mt-3 font-display text-3xl font-extrabold uppercase tracking-wider text-white">
                {controlMode === 'motion' ? 'Hold Like a Bat' : 'Swipe Pad Ready'}
              </div>
              <p className="mt-1 max-w-xs text-xs text-slate-400">
                {controlMode === 'motion'
                  ? 'Swing across your body to hit! You can also swipe upward on this pad.'
                  : 'Swipe straight up to drive, left to pull, right to cover drive.'}
              </p>
            </div>
          )}

          {controlMode === 'motion' && hasRealSensorData && liveSample && (
            <div className="mt-6 w-full max-w-[240px]">
              <div className="flex justify-between font-mono text-[10px] text-slate-400">
                <span>ACCEL {liveSample.accelMagnitude.toFixed(1)}</span>
                <span>GYRO {Math.round(liveSample.gyroMagnitude)}°/s</span>
              </div>
              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full bg-emerald-400 transition-all duration-75"
                  style={{ width: `${Math.min(100, (liveSample.accelMagnitude / 25) * 100)}%` }}
                />
              </div>
            </div>
          )}
        </div>

        <div className="mt-3 flex items-center justify-between gap-2 text-xs text-slate-400">
          <span>
            {lastSwing
              ? `Last: ${lastSwing.direction.toUpperCase()} • ${Math.round(lastSwing.intensity * 100)}% power`
              : 'Waiting for first swing…'}
          </span>
          {controlMode === 'motion' && (
            <button
              type="button"
              onClick={() => {
                setIsPlaying(false);
                runCalibration();
              }}
              className="flex items-center gap-1 rounded-lg bg-white/5 px-2.5 py-1.5 font-semibold text-slate-200"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Recalibrate
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[100dvh] w-full flex-col bg-stadium-night text-white safe-top safe-bottom safe-x overflow-y-auto">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col gap-3.5 py-3">
        <div className="flex items-center justify-between">
          <div>
            <div className="font-display text-2xl font-extrabold uppercase tracking-wider">
              Crease<span className="text-emerald-400">Strike</span>
            </div>
            <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">
              Mobile Bat Controller
            </div>
          </div>
          <div className="flex items-center gap-2">
            {battery && (
              <div className="flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 font-mono text-[10px] text-slate-200">
                <Battery className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                {Math.round(battery.level * 100)}%
              </div>
            )}
            <div
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${
                connStatus === 'connected'
                  ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                  : connStatus === 'connecting' || connStatus === 'reconnecting'
                    ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                    : 'border-red-400/40 bg-red-500/15 text-red-200'
              }`}
            >
              {connStatus === 'connected' ? (
                <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
              ) : connStatus === 'connecting' || connStatus === 'reconnecting' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span className="capitalize">{connStatus.replace('_', ' ')}</span>
            </div>
          </div>
        </div>

        {connStatus !== 'connected' && (
          <div className="glass-panel rounded-2xl p-4">
            <label htmlFor="session-input" className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Game Session ID
            </label>
            <div className="mt-2 flex gap-2">
              <input
                id="session-input"
                type="text"
                value={sessionIdInput}
                onChange={(e) => setSessionIdInput(e.target.value.toUpperCase())}
                maxLength={8}
                placeholder="ABC123"
                className="min-w-0 flex-1 rounded-xl border border-white/15 bg-slate-950 px-3 py-2.5 font-mono text-lg font-bold uppercase tracking-widest text-white focus:border-emerald-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => joinSession(sessionIdInput)}
                className="rounded-xl bg-emerald-500 px-4 py-2.5 font-display text-lg font-extrabold uppercase text-slate-950"
              >
                Connect
              </button>
            </div>
            {connError && <p className="mt-2 text-xs font-semibold text-red-400">{connError}</p>}
          </div>
        )}

        <div className="glass-panel rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-display text-xl font-bold uppercase">
              <Activity className="h-5 w-5 text-emerald-400" aria-hidden="true" />
              Motion Sensors
            </div>
            <div className="flex items-center gap-1.5">
              <span className="rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-200">
                {sensorState.replace('_', ' ')}
              </span>
              <button
                type="button"
                onClick={() => setShowDebug((v) => !v)}
                aria-label="Toggle sensor debug view"
                className={`rounded-md p-1 transition ${showDebug ? 'bg-amber-400 text-slate-950' : 'bg-white/10 text-slate-300'}`}
              >
                <Bug className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {sensorState === 'insecure_context' && (
            <div className="flex gap-2 rounded-xl border border-amber-400/40 bg-amber-500/10 p-3 text-xs text-amber-200">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <strong>HTTPS required for phone motion sensors.</strong> On local HTTP, use{' '}
                <strong>Swipe Pad Mode</strong> below, or serve via HTTPS to enable real accelerometer & gyroscope swing control.
              </div>
            </div>
          )}

          {sensorState === 'denied' && (
            <div className="rounded-xl border border-red-400/40 bg-red-500/10 p-3 text-xs text-red-200">
              Motion permission was denied. Reset site permissions in browser settings or switch to Swipe Pad Mode below.
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={startMotionSensors}
              disabled={sensorState === 'insecure_context' || sensorState === 'unsupported'}
              className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-bold uppercase transition disabled:opacity-40 ${
                controlMode === 'motion'
                  ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                  : 'border-white/10 bg-white/5 text-slate-300'
              }`}
            >
              <Smartphone className="h-4 w-4" aria-hidden="true" />
              Motion Bat
            </button>
            <button
              type="button"
              onClick={() => setControlMode('touch')}
              className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-bold uppercase transition ${
                controlMode === 'touch'
                  ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                  : 'border-white/10 bg-white/5 text-slate-300'
              }`}
            >
              <Hand className="h-4 w-4" aria-hidden="true" />
              Swipe Pad
            </button>
          </div>

          {showDebug && (
            <div className="rounded-xl border border-amber-400/30 bg-slate-950/85 p-3 font-mono text-[10px] text-slate-300 space-y-2">
              <div className="font-bold uppercase text-amber-300">
                Real Hardware Sensor Debug ({hasRealSensorData ? 'Live' : 'No hardware samples'})
              </div>
              {liveSample ? (
                <>
                  <div className="grid grid-cols-3 gap-1">
                    <span>AX: {liveSample.ax.toFixed(2)}</span>
                    <span>AY: {liveSample.ay.toFixed(2)}</span>
                    <span>AZ: {liveSample.az.toFixed(2)}</span>
                    <span>α: {Math.round(liveSample.alpha)}°</span>
                    <span>β: {Math.round(liveSample.beta)}°</span>
                    <span>γ: {Math.round(liveSample.gamma)}°</span>
                    <span>Gα: {Math.round(liveSample.alphaRate)}</span>
                    <span>Gβ: {Math.round(liveSample.betaRate)}</span>
                    <span>Gγ: {Math.round(liveSample.gammaRate)}</span>
                  </div>
                  <div className="text-emerald-300">
                    |A|: {liveSample.accelMagnitude.toFixed(2)} m/s² · |G|: {Math.round(liveSample.gyroMagnitude)}°/s · Sens: {motionSensitivity.toFixed(1)}×
                  </div>
                </>
              ) : (
                <div className="text-slate-500">
                  No real DeviceMotion events received yet. Enable Motion Bat over HTTPS on a smartphone.
                </div>
              )}
              {swingLog.length > 0 && (
                <div className="border-t border-white/10 pt-2 space-y-1">
                  <div className="text-sky-300 font-bold">Recent Swings:</div>
                  {swingLog.map((s, i) => (
                    <div key={`${s.timestamp}-${i}`}>
                      {s.source} · {s.direction} · {Math.round(s.intensity * 100)}% · {s.angleDeg}°
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {controlMode === 'motion' && (
          <div className="glass-panel rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="font-display text-xl font-bold uppercase">Bat Calibration</div>
              {calStep === 'done' && (
                <span className="flex items-center gap-1 text-xs font-bold text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Ready
                </span>
              )}
            </div>

            {calStep === 'hold' && (
              <div className="rounded-xl bg-sky-500/15 p-3 text-center text-sm font-bold text-sky-200">
                Hold your phone steady in your batting stance…
              </div>
            )}
            {calStep === 'test_swing' && (
              <div className="animate-pulse rounded-xl bg-amber-500/20 p-3 text-center text-sm font-bold text-amber-200">
                Perform one smooth test swing now!
              </div>
            )}
            {calStep === 'done' && profile && (
              <div className="rounded-xl bg-emerald-500/15 p-3 text-xs text-emerald-200">
                Calibrated! Threshold: {profile.accelThreshold} m/s² · Peak: {profile.testSwingPeak} m/s²
              </div>
            )}

            <button
              type="button"
              onClick={runCalibration}
              disabled={calStep === 'hold' || calStep === 'test_swing'}
              className="w-full rounded-xl border border-white/15 bg-white/10 py-2.5 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-white/20 disabled:opacity-50"
            >
              {calStep === 'done' ? 'Recalibrate Bat' : 'Start Calibration'}
            </button>
          </div>
        )}

        <button
          type="button"
          disabled={connStatus !== 'connected'}
          onClick={handleStartPlaying}
          className="mt-auto w-full rounded-2xl bg-gradient-to-r from-emerald-500 to-emerald-400 py-4 font-display text-2xl font-extrabold uppercase tracking-wider text-slate-950 shadow-[0_12px_32px_rgba(16,185,129,0.4)] transition active:scale-[0.98] disabled:opacity-40"
        >
          Start Playing
        </button>
      </div>
    </div>
  );
}
