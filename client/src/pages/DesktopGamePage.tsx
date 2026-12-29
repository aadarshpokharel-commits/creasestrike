import { lazy, Suspense, useCallback, useEffect } from 'react';
import type { CalibrationProgress, SettingsSync, SwingEvent } from '@creasestrike/shared';
import { ServerClock } from '../services/serverClock';
import { playPhoneSwing } from '../game/match/phoneInput';
import { liveMatch, toSimSwing } from '../game/match/liveMatch';
import { CricketGameCanvas } from '../game/scenes/CricketGameCanvas';
import { MainMenu } from '../components/MainMenu';
import { ConnectionModal } from '../components/ConnectionModal';
import { ScoreboardHUD } from '../components/ScoreboardHUD';
import { ResultsScreen } from '../components/ResultsScreen';
import { PauseOverlay } from '../components/PauseOverlay';
import { SettingsPanel } from '../components/SettingsPanel';
import { HowToPlayModal } from '../components/HowToPlayModal';
import { LeaderboardModal } from '../components/LeaderboardModal';
import { TournamentModal } from '../components/TournamentModal';
import { useGameStore } from '../stores/gameStore';
import { getSocket } from '../services/socketClient';
import { audioEngine } from '../services/audioEngine';
import { syncPhoneSettings } from '../services/phoneSettings';
import { buildSwingEvent, mapKeyToSwing } from '../game/mechanics/keyboardControls';

const MotionDebugDashboard = lazy(() => import('../controller/debug/MotionDebugDashboard').then((m) => ({ default: m.MotionDebugDashboard })));

const DESKTOP_KEY = 'creasestrike.desktop';
const clock = new ServerClock(getSocket());
const PLAYING = ['ready', 'runup', 'delivery', 'ball_in_play', 'outcome'];

/** The last session this tab owned, so a reload or a dropped connection keeps its phone. */
function mySession(): { sessionId: string; desktopToken: string } | null {
  try { return JSON.parse(sessionStorage.getItem(DESKTOP_KEY) ?? 'null'); } catch { return null; }
}

/** Asks for a session: the one this tab already had, unless a fresh one is wanted. */
function claimSession(fresh = false) {
  const mine = fresh ? null : mySession();
  getSocket().emit('create-session', mine ?? {}, (res) => {
    const store = useGameStore.getState();
    if (!res.ok || !res.session) { store.setConnectionStatus('disconnected'); return; }
    if (res.desktopToken) sessionStorage.setItem(DESKTOP_KEY, JSON.stringify({ sessionId: res.session.sessionId, desktopToken: res.desktopToken }));
    store.setSession(res.session);
    store.setCalibrationProfile(res.profile ?? null);
    store.setConnectionStatus(res.session.controllerConnected ? 'connected' : 'connecting');
    if (res.session.controllerConnected) syncPhoneSettings();
  });
}

export function DesktopGamePage() {
  const phase = useGameStore((s) => s.phase);
  const activeModal = useGameStore((s) => s.activeModal);
  const setActiveModal = useGameStore((s) => s.setActiveModal);
  const startMatch = useGameStore((s) => s.startMatch);
  const resetToMenu = useGameStore((s) => s.resetToMenu);

  // Create or recreate a Socket.IO session
  const createSession = useCallback((fresh = false) => {
    const socket = getSocket();
    const store = useGameStore.getState();
    store.setConnectionStatus('connecting');

    if (socket.connected) claimSession(fresh);
    else if (fresh) socket.once('connect', () => claimSession(true)); // otherwise the connect listener claims it
  }, []);

  // Unified swing handler for phone motion, touch, keyboard, and mouse clicks
  const handleSwing = useCallback((event: SwingEvent) => {
    if (event.motion) { playPhoneSwing(event, clock); return; }
    const store = useGameStore.getState();
    const ball = liveMatch.ball;
    // One stroke per ball. A swing during the run-up is only a practice swish.
    if (store.phase === 'delivery' ? !ball?.play(toSimSwing(event, liveMatch.side)) : store.phase !== 'runup') return;
    audioEngine.unlock();
    audioEngine.playSwingWhoosh(event.intensity);
    store.triggerSwingVisual(event);
  }, []);

  const bowlNow = useCallback(() => {
    liveMatch.bowlNow = true;
  }, []);

  // Sync audio engine config
  useEffect(() => {
    const { soundEnabled, volume, musicVolume } = useGameStore.getState().settings;
    audioEngine.setConfig(soundEnabled, volume, musicVolume);
  }, []);

  // Wire Socket.IO listeners
  useEffect(() => {
    const socket = getSocket();
    let pausedForPhone = false;
    clock.start();

    const onConnect = () => { clock.burst(); claimSession(); };

    const onDisconnect = () => {
      useGameStore.getState().setConnectionStatus('disconnected');
    };

    const onSessionConnected = ({ session }: { session: NonNullable<ReturnType<typeof useGameStore.getState>['session']> }) => {
      useGameStore.getState().setSession(session);
      useGameStore.getState().setConnectionStatus('connected');
      syncPhoneSettings();
      audioEngine.playClick();
    };

    const onControllerReady = (payload: {
      sessionId: string;
      ready: boolean;
      sensorMode?: 'motion' | 'touch';
      battery?: { level: number; charging: boolean } | null;
    }) => {
      const store = useGameStore.getState();
      if (store.session && store.session.sessionId === payload.sessionId) {
        store.setSession({ ...store.session, controllerReady: payload.ready });
        if (payload.sensorMode) store.setControllerSensorMode(payload.sensorMode);
        if (payload.battery !== undefined) store.setControllerBattery(payload.battery);
        if (payload.ready && pausedForPhone) {
          pausedForPhone = false;
          if (store.phase === 'paused') store.resumeGame();
        }
        if (payload.ready && store.phase === 'connecting') {
          store.setActiveModal('none');
          store.setPhase('ready');
        }
      }
    };

    const onControllerStatus = (payload: {
      sessionId: string;
      battery?: { level: number; charging: boolean } | null;
      sensorMode?: 'motion' | 'touch';
    }) => {
      const store = useGameStore.getState();
      if (store.session && store.session.sessionId === payload.sessionId) {
        if (payload.battery !== undefined) store.setControllerBattery(payload.battery);
        if (payload.sensorMode) store.setControllerSensorMode(payload.sensorMode);
      }
    };

    const onCalibrationComplete = (payload: { sessionId: string; profile: NonNullable<ReturnType<typeof useGameStore.getState>['calibrationProfile']> }) => {
      const store = useGameStore.getState();
      if (store.session && store.session.sessionId === payload.sessionId) {
        store.setCalibrationProfile(payload.profile);
        store.setCalibrationProgress(null);
        store.setSession({ ...store.session, controllerCalibrated: true });
      }
    };

    const onPeerDisconnected = (payload: { role: 'desktop' | 'controller' }) => {
      if (payload.role === 'controller') {
        const store = useGameStore.getState();
        const wasPlaying = store.session?.controllerReady;
        if (store.session) {
          store.setSession({ ...store.session, controllerConnected: false, controllerReady: false });
        }
        store.setConnectionStatus('reconnecting');
        liveMatch.phoneBat = null;
        // Nobody can bat without a bat. It carries on by itself when the phone is back
        if (wasPlaying && PLAYING.includes(store.phase)) {
          store.pauseGame();
          pausedForPhone = true;
        }
      }
    };

    const onSettings = (p: SettingsSync) => useGameStore.getState().updateSettings({ motion: p.motion, handedness: p.handedness });
    const onProgress = (p: { progress: CalibrationProgress }) => useGameStore.getState().setCalibrationProgress(p.progress);
    const onNotice = (p: { id: number }) => { if (useGameStore.getState().phase === 'delivery') liveMatch.ball?.expectMotion(p.id); };
    const onCancel = (p: { id: number }) => liveMatch.ball?.cancelMotion(p.id);
    const onPose = (p: { p: number[] }) => { liveMatch.phoneBat = { p: p.p, at: performance.now() }; };

    const onSessionExpired = () => {
      useGameStore.getState().setConnectionStatus('session_expired');
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onDisconnect);
    socket.on('session-connected', onSessionConnected);
    socket.on('controller-ready', onControllerReady);
    socket.on('controller-status', onControllerStatus);
    socket.on('calibration-complete', onCalibrationComplete);
    socket.on('swing-detected', handleSwing);
    socket.on('peer-disconnected', onPeerDisconnected);
    socket.on('settings-sync', onSettings);
    socket.on('calibration-progress', onProgress);
    socket.on('swing-notice', onNotice);
    socket.on('swing-cancel', onCancel);
    socket.on('bat-pose', onPose);
    socket.on('session-expired', onSessionExpired);

    if (socket.connected && !useGameStore.getState().session) claimSession();

    const hb = window.setInterval(() => {
      const sid = useGameStore.getState().session?.sessionId;
      if (sid && socket.connected) {
        socket.emit('heartbeat', { sessionId: sid, role: 'desktop', ts: Date.now() });
      }
    }, 15_000);

    return () => {
      window.clearInterval(hb);
      clock.stop();
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onDisconnect);
      socket.off('session-connected', onSessionConnected);
      socket.off('controller-ready', onControllerReady);
      socket.off('controller-status', onControllerStatus);
      socket.off('calibration-complete', onCalibrationComplete);
      socket.off('swing-detected', handleSwing);
      socket.off('peer-disconnected', onPeerDisconnected);
      socket.off('settings-sync', onSettings);
      socket.off('calibration-progress', onProgress);
      socket.off('swing-notice', onNotice);
      socket.off('swing-cancel', onCancel);
      socket.off('bat-pose', onPose);
      socket.off('session-expired', onSessionExpired);
    };
  }, [createSession, handleSwing]);

  // Keyboard batting & pause listener
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const store = useGameStore.getState();
      if (e.code === 'F8') {
        e.preventDefault();
        store.setActiveModal(store.activeModal === 'motion' ? 'none' : 'motion');
        return;
      }

      if (e.code === 'KeyP' || (e.code === 'Escape' && store.activeModal === 'none')) {
        if (store.phase === 'paused') store.resumeGame();
        else if (['ready', 'runup', 'delivery', 'ball_in_play', 'outcome'].includes(store.phase)) {
          store.pauseGame();
        }
        return;
      }

      if (store.phase === 'delivery' || store.phase === 'runup') {
        const mapped = mapKeyToSwing(e.code);
        if (mapped) {
          e.preventDefault();
          const sid = store.session?.sessionId ?? 'LOCAL';
          handleSwing(buildSwingEvent(mapped, sid, 'keyboard'));
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSwing]);

  // Pause safely when tab loses visibility during active gameplay
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        const st = useGameStore.getState();
        if (['ready', 'runup', 'delivery', 'ball_in_play', 'outcome'].includes(st.phase)) st.pauseGame();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const handleSwingButton = (dir: 'pull' | 'left' | 'straight' | 'right' | 'up' | 'down' | 'cut' | 'late_cut') => {
    const keyMap = {
      pull: 'KeyQ',
      left: 'KeyA',
      straight: 'Space',
      right: 'KeyD',
      up: 'KeyW',
      cut: 'KeyE',
      late_cut: 'KeyC',
      down: 'KeyS',
    } as const;
    const spec = mapKeyToSwing(keyMap[dir]);
    if (!spec) return;
    handleSwing(buildSwingEvent(spec, useGameStore.getState().session?.sessionId ?? 'LOCAL', 'mouse'));
  };

  return (
    <main className="relative h-[100dvh] w-screen overflow-hidden bg-stadium-night">
      {/* Persistent full-bleed 3D Cricket Stadium */}
      <CricketGameCanvas />

      {/* Main menu overlay */}
      {phase === 'menu' && (
        <MainMenu
          onPlayWithPhone={(m) => {
            createSession();
            startMatch(m, true);
          }}
          onPlayKeyboard={(m) => {
            startMatch(m, false);
          }}
        />
      )}

      {/* Active gameplay HUD */}
      {['ready', 'runup', 'delivery', 'ball_in_play', 'outcome'].includes(phase) && (
        <ScoreboardHUD
          onOpenConnect={() => {
            if (!useGameStore.getState().session) createSession();
            setActiveModal('connection');
          }}
          onManualBowl={bowlNow}
          onReturnMenu={() => {
            resetToMenu();
          }}
          onSwingClick={handleSwingButton}
        />
      )}

      {/* Pause overlay */}
      {phase === 'paused' && (
        <PauseOverlay
          onRestart={() => {
            startMatch(useGameStore.getState().mode, false);
          }}
          onMenu={() => {
            resetToMenu();
          }}
        />
      )}

      {/* Game over results */}
      {phase === 'game_over' && (
        <ResultsScreen
          onPlayAgain={() => {
            startMatch(useGameStore.getState().mode, false);
          }}
          onReturnMenu={() => {
            resetToMenu();
          }}
        />
      )}

      {/* Modals */}
      <ConnectionModal
        open={activeModal === 'connection'}
        onClose={() => {
          setActiveModal('none');
          if (useGameStore.getState().phase === 'connecting') {
            useGameStore.getState().resetToMenu();
          }
        }}
        onStartMatch={() => {
          setActiveModal('none');
          useGameStore.getState().setPhase('ready');
        }}
        onRecreateSession={() => createSession(true)}
      />
      {activeModal === 'motion' && (
        <Suspense fallback={null}>
          <MotionDebugDashboard onClose={() => setActiveModal('none')} clock={clock} />
        </Suspense>
      )}
      <SettingsPanel open={activeModal === 'settings'} onClose={() => setActiveModal('none')} />
      <HowToPlayModal open={activeModal === 'howto'} onClose={() => setActiveModal('none')} />
      <LeaderboardModal open={activeModal === 'leaderboard'} onClose={() => setActiveModal('none')} />
      <TournamentModal
        open={activeModal === 'tournament'}
        onClose={() => setActiveModal('none')}
        onPlayFixture={(fixtureId) => {
          setActiveModal('none');
          startMatch('tournament', false, fixtureId);
        }}
      />
    </main>
  );
}
