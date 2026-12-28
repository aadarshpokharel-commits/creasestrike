import { timeToRelease, type ReleaseEvent } from '../game/bowler/BowlerController';
import { awaitRelease } from '../game/bowler/releaseSignal';
import { useCallback, useEffect, useRef } from 'react';
import {
  PHYSICS,
  calculateShotOutcome,
  createDeliverySpec,
  resolveMissOutcome,
  type DeliverySpec,
  type SwingEvent,
} from '@creasestrike/shared';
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

  const timersRef = useRef<number[]>([]);
  const swungThisBallRef = useRef(false);
  const deliverySeqRef = useRef(0);

  const clearAllTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);

  const schedule = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timersRef.current.push(id);
    return id;
  }, []);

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
  const handleSwing = useCallback(
    (swing: SwingEvent) => {
      const store = useGameStore.getState();
      if (store.phase !== 'delivery' && store.phase !== 'runup') return;
      if (swungThisBallRef.current) return;

      audioEngine.unlock();
      audioEngine.playSwingWhoosh(swing.intensity);
      store.triggerSwingVisual(swing);

      if (store.phase !== 'delivery' || !store.currentDelivery) {
        // Swung way too early during run-up — visual only
        return;
      }

      swungThisBallRef.current = true;
      clearAllTimers();

      const delivery = store.currentDelivery;
      const elapsedSec = Math.max(0, (performance.now() - store.ballReleasedAt) / 1000);
      const outcome = calculateShotOutcome(delivery, swing, elapsedSec);

      store.recordOutcome(outcome);

      // Audio feedback
      if (outcome.contact) {
        audioEngine.playBatHit(outcome.shotPower, outcome.timing === 'perfect');
        if (outcome.isSix) {
          schedule(() => audioEngine.playSixCelebration(), 260);
        } else if (outcome.isBoundary) {
          schedule(() => audioEngine.playBoundaryCelebration(), 260);
        } else if (outcome.isWicket) {
          schedule(() => audioEngine.playCrowdCheer(0.5, 1.5), 400);
        } else if (outcome.runs >= 2) {
          schedule(() => audioEngine.playCrowdCheer(0.4, 1.4), 350);
        }
      } else if (outcome.wicketType === 'bowled') {
        audioEngine.playWicket();
      }

      // Broadcast outcome & updated score to connected mobile controller
      const socket = getSocket();
      const sessionId = store.session?.sessionId;
      if (sessionId && socket.connected) {
        socket.emit('shot-result', { sessionId, outcome });
        const latestScore = useGameStore.getState().score;
        socket.emit('score-update', { sessionId, score: latestScore });
      }

      // Transition after ball animation completes
      const waitMs = outcome.isSix ? 3100 : outcome.isBoundary ? 2500 : outcome.contact ? 2100 : 1750;
      schedule(() => {
        const cur = useGameStore.getState();
        if (cur.phase === 'ball_in_play' || cur.phase === 'outcome') {
          cur.finishOrNextBall();
          if (useGameStore.getState().phase === 'game_over' && sessionId && socket.connected) {
            socket.emit('game-over', { sessionId, score: useGameStore.getState().score });
          }
        }
      }, waitMs);
    },
    [clearAllTimers, schedule],
  );

  // Trigger a delivery sequence (run-up -> release -> miss guard)
  const triggerBowl = useCallback(() => {
    const store = useGameStore.getState();
    if (store.phase !== 'ready') return;
    clearAllTimers();
    swungThisBallRef.current = false;
    store.startRunup();

    // The bowler's hand decides when and where the ball starts. `hand` is null only if the model never loaded.
    const release = (hand: ReleaseEvent | null) => {
      const cur = useGameStore.getState();
      if (cur.phase !== 'runup') return;
      clearAllTimers();
      awaitRelease(null);
      const lateMs = (hand?.lateBy ?? 0) * 1000;

      const practiceType =
        cur.mode === 'practice' && cur.settings.practiceDeliveryType !== 'random'
          ? cur.settings.practiceDeliveryType
          : undefined;

      const delivery: DeliverySpec = createDeliverySpec({
        id: `d-${++deliverySeqRef.current}-${Date.now()}`,
        type: practiceType,
        difficulty: cur.settings.difficulty,
        overrideSpeedKmh: cur.mode === 'practice' ? cur.settings.practiceSpeedKmh : undefined,
        isFreeHit: cur.score.nextBallFreeHit,
        allowExtras: cur.mode !== 'practice',
        releasePos: hand ? { x: hand.position.x, y: hand.position.y, z: hand.position.z } : undefined,
        releasedAt: Date.now() - lateMs,
      });

      audioEngine.playBowlRelease();
      cur.releaseDelivery(delivery, performance.now() - lateMs);

      const socket = getSocket();
      if (cur.session?.sessionId && socket.connected) {
        socket.emit('ball-delivered', { sessionId: cur.session.sessionId, delivery });
      }

      // If player doesn't swing within contact window past arrival -> miss / bowled
      const missDelayMs = Math.round(delivery.arrivalTimeSec * 1000 + PHYSICS.CONTACT_WINDOW_MS + 110);
      schedule(() => {
        const latest = useGameStore.getState();
        if (latest.phase === 'delivery' && !swungThisBallRef.current) {
          swungThisBallRef.current = true;
          const miss = resolveMissOutcome(delivery, 999, 'keyboard');
          latest.recordOutcome(miss);
          if (miss.wicketType === 'bowled') {
            audioEngine.playWicket();
          }
          if (latest.session?.sessionId && socket.connected) {
            socket.emit('shot-result', { sessionId: latest.session.sessionId, outcome: miss });
            socket.emit('score-update', {
              sessionId: latest.session.sessionId,
              score: useGameStore.getState().score,
            });
          }
          schedule(() => {
            const post = useGameStore.getState();
            if (post.phase === 'outcome') {
              post.finishOrNextBall();
              if (useGameStore.getState().phase === 'game_over' && post.session?.sessionId && socket.connected) {
                socket.emit('game-over', {
                  sessionId: post.session.sessionId,
                  score: useGameStore.getState().score,
                });
              }
            }
          }, 1750);
        }
      }, missDelayMs);
    };
    awaitRelease(release);
    schedule(() => release(null), (timeToRelease() + 1.2) * 1000);
  }, [clearAllTimers, schedule]);

  // Auto-bowl shortly after entering `ready` phase
  useEffect(() => {
    if (phase !== 'ready') return;
    const id = window.setTimeout(() => {
      if (useGameStore.getState().phase === 'ready') {
        triggerBowl();
      }
    }, 1050);
    return () => window.clearTimeout(id);
  }, [phase, triggerBowl]);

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
          clearAllTimers();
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
  }, [clearAllTimers, handleSwing]);

  // Pause safely when tab loses visibility during active gameplay
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        const st = useGameStore.getState();
        if (st.phase === 'delivery' || st.phase === 'runup') {
          clearAllTimers();
          st.pauseGame();
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [clearAllTimers]);

  useEffect(() => clearAllTimers, [clearAllTimers]);

  const handleSwingButton = (dir: 'left' | 'straight' | 'right' | 'up' | 'down' | 'cut' | 'late_cut') => {
    const keyMap = {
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
            clearAllTimers();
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
          onManualBowl={triggerBowl}
          onReturnMenu={() => {
            clearAllTimers();
            resetToMenu();
          }}
          onSwingClick={handleSwingButton}
        />
      )}

      {/* Pause overlay */}
      {phase === 'paused' && (
        <PauseOverlay
          onRestart={() => {
            clearAllTimers();
            startMatch(useGameStore.getState().mode, false);
          }}
          onMenu={() => {
            clearAllTimers();
            resetToMenu();
          }}
        />
      )}

      {/* Game over results */}
      {phase === 'game_over' && (
        <ResultsScreen
          onPlayAgain={() => {
            clearAllTimers();
            startMatch(useGameStore.getState().mode, false);
          }}
          onReturnMenu={() => {
            clearAllTimers();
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
          clearAllTimers();
          startMatch('tournament', false, fixtureId);
        }}
      />
    </main>
  );
}
