import { useCallback, useEffect } from 'react';
import type { SwingEvent } from '@creasestrike/shared';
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
import { buildSwingEvent, mapKeyToSwing } from '../game/mechanics/keyboardControls';

export function DesktopGamePage() {
  const phase = useGameStore((s) => s.phase);
  const activeModal = useGameStore((s) => s.activeModal);
  const setActiveModal = useGameStore((s) => s.setActiveModal);
  const startMatch = useGameStore((s) => s.startMatch);
  const resetToMenu = useGameStore((s) => s.resetToMenu);

  // Create or recreate a Socket.IO session
  const createSession = useCallback(() => {
    const socket = getSocket();
    const store = useGameStore.getState();
    store.setConnectionStatus('connecting');

    const doCreate = () => {
      socket.emit('create-session', {}, (res) => {
        if (res.ok && res.session) {
          useGameStore.getState().setSession(res.session);
          useGameStore.getState().setConnectionStatus(
            res.session.controllerConnected ? 'connected' : 'connecting',
          );
        } else {
          useGameStore.getState().setConnectionStatus('disconnected');
        }
      });
    };

    if (socket.connected) {
      doCreate();
    } else {
      socket.once('connect', doCreate);
    }
  }, []);

  // Unified swing handler for phone motion, touch, keyboard, and mouse clicks
  const handleSwing = useCallback((event: SwingEvent) => {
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

    const onConnect = () => {
      const store = useGameStore.getState();
      if (!store.session) {
        createSession();
      } else {
        socket.emit('create-session', { sessionId: store.session.sessionId }, (res) => {
          if (res.ok && res.session) {
            useGameStore.getState().setSession(res.session);
            useGameStore.getState().setConnectionStatus(
              res.session.controllerConnected ? 'connected' : 'connecting',
            );
          }
        });
      }
    };

    const onDisconnect = () => {
      useGameStore.getState().setConnectionStatus('disconnected');
    };

    const onSessionConnected = ({ session }: { session: NonNullable<ReturnType<typeof useGameStore.getState>['session']> }) => {
      useGameStore.getState().setSession(session);
      useGameStore.getState().setConnectionStatus('connected');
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
        store.setSession({ ...store.session, controllerCalibrated: true });
      }
    };

    const onPeerDisconnected = (payload: { role: 'desktop' | 'controller' }) => {
      if (payload.role === 'controller') {
        const store = useGameStore.getState();
        if (store.session) {
          store.setSession({ ...store.session, controllerConnected: false, controllerReady: false });
        }
        store.setConnectionStatus('reconnecting');
      }
    };

    const onSessionExpired = () => {
      useGameStore.getState().setConnectionStatus('session_expired');
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('session-connected', onSessionConnected);
    socket.on('controller-ready', onControllerReady);
    socket.on('controller-status', onControllerStatus);
    socket.on('calibration-complete', onCalibrationComplete);
    socket.on('swing-detected', handleSwing);
    socket.on('peer-disconnected', onPeerDisconnected);
    socket.on('session-expired', onSessionExpired);

    if (socket.connected && !useGameStore.getState().session) {
      createSession();
    }

    const hb = window.setInterval(() => {
      const sid = useGameStore.getState().session?.sessionId;
      if (sid && socket.connected) {
        socket.emit('heartbeat', { sessionId: sid, role: 'desktop', ts: Date.now() });
      }
    }, 15_000);

    return () => {
      window.clearInterval(hb);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('session-connected', onSessionConnected);
      socket.off('controller-ready', onControllerReady);
      socket.off('controller-status', onControllerStatus);
      socket.off('calibration-complete', onCalibrationComplete);
      socket.off('swing-detected', handleSwing);
      socket.off('peer-disconnected', onPeerDisconnected);
      socket.off('session-expired', onSessionExpired);
    };
  }, [createSession, handleSwing]);

  // Keyboard batting & pause listener
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const store = useGameStore.getState();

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
        onRecreateSession={createSession}
      />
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
