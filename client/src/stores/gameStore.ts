import { create } from 'zustand';
import {
  DEFAULT_SETTINGS,
  GAME_MODES,
  TOURNAMENT_FIXTURES,
  applyOutcomeToScore,
  cleanMotionSettings,
  createInitialScore,
  isInningsOver,
  type BallOutcome,
  type BatteryInfo,
  type CalibrationProfile,
  type CalibrationProgress,
  type ConnectionStatus,
  type DeliverySpec,
  type GameMode,
  type GamePhase,
  type GameSettings,
  type ScoreState,
  type SessionInfo,
  type SwingEvent,
  type TournamentFixture,
} from '@creasestrike/shared';

const SETTINGS_KEY = 'creasestrike.settings.v2';
const BEST_KEY = 'creasestrike.bestScores.v2';
const TOURNAMENT_KEY = 'creasestrike.tournament.v2';

function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const saved = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    return { ...saved, motion: cleanMotionSettings(saved.motion) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function loadBestScores(): Record<GameMode, number> {
  try {
    const raw = localStorage.getItem(BEST_KEY);
    if (!raw) return { quick: 0, practice: 0, six_ball: 0, tournament: 0 };
    return { quick: 0, practice: 0, six_ball: 0, tournament: 0, ...JSON.parse(raw) };
  } catch {
    return { quick: 0, practice: 0, six_ball: 0, tournament: 0 };
  }
}

function loadTournament(): TournamentFixture[] {
  try {
    const raw = localStorage.getItem(TOURNAMENT_KEY);
    if (!raw) return TOURNAMENT_FIXTURES.map((f) => ({ ...f }));
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length !== TOURNAMENT_FIXTURES.length) {
      return TOURNAMENT_FIXTURES.map((f) => ({ ...f }));
    }
    return parsed;
  } catch {
    return TOURNAMENT_FIXTURES.map((f) => ({ ...f }));
  }
}

export type ActiveModal = 'none' | 'connection' | 'settings' | 'howto' | 'leaderboard' | 'tournament' | 'motion';

export interface ActiveSwingState {
  id: number;
  event: SwingEvent;
  triggeredAt: number;
}

export interface StumpsBreak {
  end: 'striker' | 'bowler';
  /** Where along the stumps the ball struck, and its velocity. */
  x: number;
  vx: number;
  vz: number;
}

interface GameStore {
  mode: GameMode;
  phase: GamePhase;
  previousPhase: GamePhase;
  activeModal: ActiveModal;
  settings: GameSettings;
  bestScores: Record<GameMode, number>;
  score: ScoreState;

  // Tournament state
  tournamentFixtures: TournamentFixture[];
  activeFixtureId: string | null;
  lastTournamentWon: boolean | null;

  // Real-time session state
  session: SessionInfo | null;
  connectionStatus: ConnectionStatus;
  controllerSensorMode: 'motion' | 'touch' | null;
  controllerBattery: BatteryInfo | null;
  calibrationProfile: CalibrationProfile | null;
  calibrationProgress: CalibrationProgress | null;

  // Active delivery & animation triggers
  currentDelivery: DeliverySpec | null;
  /** Runs completed so far on the ball in play. */
  liveRuns: number;
  lastOutcome: BallOutcome | null;
  activeSwing: ActiveSwingState | null;
  stumpsBreak: StumpsBreak | null;
  fireworksBurst: number;

  // Actions
  setMode: (mode: GameMode) => void;
  setPhase: (phase: GamePhase) => void;
  setActiveModal: (modal: ActiveModal) => void;
  updateSettings: (partial: Partial<GameSettings>) => void;

  startMatch: (mode?: GameMode, openConnection?: boolean, fixtureId?: string) => void;
  resetTournament: () => void;
  pauseGame: () => void;
  resumeGame: () => void;
  resetToMenu: () => void;

  setSession: (session: SessionInfo | null) => void;
  setConnectionStatus: (status: ConnectionStatus) => void;
  setControllerSensorMode: (mode: 'motion' | 'touch' | null) => void;
  setControllerBattery: (battery: BatteryInfo | null) => void;
  setCalibrationProfile: (profile: CalibrationProfile | null) => void;
  setCalibrationProgress: (progress: CalibrationProgress | null) => void;

  startRunup: () => void;
  releaseDelivery: (delivery: DeliverySpec) => void;
  ballStruck: () => void;
  setLiveRuns: (runs: number) => void;
  breakStumps: (hit: StumpsBreak) => void;
  triggerSwingVisual: (event: SwingEvent) => void;
  recordOutcome: (outcome: BallOutcome) => void;
  triggerFireworks: () => void;
  finishOrNextBall: () => void;
}

let swingSeq = 0;

export const useGameStore = create<GameStore>((set, get) => ({
  mode: 'quick',
  phase: 'menu',
  previousPhase: 'ready',
  activeModal: 'none',
  settings: loadSettings(),
  bestScores: loadBestScores(),
  score: createInitialScore(GAME_MODES.quick.maxBalls, GAME_MODES.quick.maxWickets),

  tournamentFixtures: loadTournament(),
  activeFixtureId: null,
  lastTournamentWon: null,

  session: null,
  connectionStatus: 'idle',
  controllerSensorMode: null,
  controllerBattery: null,
  calibrationProfile: null,
  calibrationProgress: null,

  currentDelivery: null,
  liveRuns: 0,
  lastOutcome: null,
  activeSwing: null,
  stumpsBreak: null,
  fireworksBurst: 0,

  setMode: (mode) => set({ mode }),
  setPhase: (phase) => set({ phase }),
  setActiveModal: (activeModal) => set({ activeModal }),

  updateSettings: (partial) =>
    set((state) => {
      const next = { ...state.settings, ...partial };
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return { settings: next };
    }),

  startMatch: (modeOverride, openConnection = false, fixtureId) => {
    const state = get();
    const mode = modeOverride ?? state.mode;
    const cfg = GAME_MODES[mode];

    let maxBalls = cfg.maxBalls;
    let targetRuns: number | null = null;
    let diff = mode === 'practice' ? state.settings.difficulty : cfg.defaultDifficulty;
    let activeFixtureId: string | null = null;

    if (mode === 'tournament') {
      const fixture =
        state.tournamentFixtures.find((f) => f.id === fixtureId) ??
        state.tournamentFixtures.find((f) => f.status === 'available') ??
        state.tournamentFixtures[0];
      activeFixtureId = fixture.id;
      maxBalls = fixture.overs * 6;
      targetRuns = fixture.targetRuns;
      diff = fixture.difficulty;
    }

    set({
      mode,
      activeFixtureId,
      lastTournamentWon: null,
      settings: { ...state.settings, difficulty: diff },
      score: createInitialScore(maxBalls, cfg.maxWickets, targetRuns),
      currentDelivery: null,
      lastOutcome: null,
      activeSwing: null,
      stumpsBreak: null,
      activeModal: openConnection ? 'connection' : 'none',
      phase: openConnection ? 'connecting' : 'ready',
    });
  },

  resetTournament: () => {
    const fresh = TOURNAMENT_FIXTURES.map((f) => ({ ...f }));
    try {
      localStorage.setItem(TOURNAMENT_KEY, JSON.stringify(fresh));
    } catch {
      // ignore
    }
    set({ tournamentFixtures: fresh, activeFixtureId: null, lastTournamentWon: null });
  },

  pauseGame: () => {
    const cur = get().phase;
    if (cur === 'menu' || cur === 'paused' || cur === 'game_over' || cur === 'connecting') return;
    set({ previousPhase: cur, phase: 'paused' });
  },

  resumeGame: () => {
    if (get().phase !== 'paused') return;
    set({ phase: get().previousPhase });
  },

  resetToMenu: () =>
    set({
      phase: 'menu',
      activeModal: 'none',
      currentDelivery: null,
      lastOutcome: null,
      activeSwing: null,
      stumpsBreak: null,
    }),

  setSession: (session) => set({ session }),
  setConnectionStatus: (connectionStatus) => set({ connectionStatus }),
  setControllerSensorMode: (controllerSensorMode) => set({ controllerSensorMode }),
  setControllerBattery: (controllerBattery) => set({ controllerBattery }),
  setCalibrationProfile: (calibrationProfile) => set({ calibrationProfile }),
  setCalibrationProgress: (calibrationProgress) => set({ calibrationProgress }),

  startRunup: () =>
    set({
      phase: 'runup',
      currentDelivery: null,
      activeSwing: null,
      liveRuns: 0,
      lastOutcome: null,
      stumpsBreak: null,
    }),

  releaseDelivery: (delivery) => set({ phase: 'delivery', currentDelivery: delivery }),
  ballStruck: () => set({ phase: 'ball_in_play' }),
  setLiveRuns: (liveRuns) => set({ liveRuns }),
  breakStumps: (stumpsBreak) => set({ stumpsBreak }),

  triggerSwingVisual: (event) =>
    set({
      activeSwing: {
        id: ++swingSeq,
        event,
        triggeredAt: performance.now(),
      },
    }),

  recordOutcome: (outcome) =>
    set((state) => {
      const nextScore = applyOutcomeToScore(state.score, outcome);
      const nextBest = { ...state.bestScores };
      if (nextScore.runs > (nextBest[state.mode] || 0)) {
        nextBest[state.mode] = nextScore.runs;
        try {
          localStorage.setItem(BEST_KEY, JSON.stringify(nextBest));
        } catch {
          // ignore
        }
      }
      return {
        score: nextScore,
        bestScores: nextBest,
        lastOutcome: outcome,
        phase: 'outcome',
        fireworksBurst: outcome.isSix ? state.fireworksBurst + 1 : state.fireworksBurst,
      };
    }),

  triggerFireworks: () => set((s) => ({ fireworksBurst: s.fireworksBurst + 1 })),

  finishOrNextBall: () => {
    const state = get();
    if (isInningsOver(state.score)) {
      if (state.mode === 'tournament' && state.activeFixtureId && state.score.targetRuns !== null) {
        const won = state.score.runs >= state.score.targetRuns;
        let nextFixtures = state.tournamentFixtures;
        if (won) {
          const idx = nextFixtures.findIndex((f) => f.id === state.activeFixtureId);
          nextFixtures = nextFixtures.map((f, i) => {
            if (i === idx) return { ...f, status: 'completed' as const };
            if (i === idx + 1 && f.status === 'locked') return { ...f, status: 'available' as const };
            return f;
          });
          try {
            localStorage.setItem(TOURNAMENT_KEY, JSON.stringify(nextFixtures));
          } catch {
            // ignore
          }
        }
        set({
          phase: 'game_over',
          tournamentFixtures: nextFixtures,
          lastTournamentWon: won,
          fireworksBurst: won ? state.fireworksBurst + 1 : state.fireworksBurst,
        });
      } else {
        set({ phase: 'game_over' });
      }
    } else {
      set({ phase: 'ready', stumpsBreak: null, liveRuns: 0 });
    }
  },
}));
