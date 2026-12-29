export type GameMode = 'quick' | 'practice' | 'six_ball' | 'tournament';

export type GamePhase =
  | 'menu'
  | 'connecting'
  | 'ready'
  | 'runup'
  | 'delivery'
  | 'ball_in_play'
  | 'outcome'
  | 'paused'
  | 'game_over';

export type DeliveryType =
  | 'straight'
  | 'fast'
  | 'medium'
  | 'slow'
  | 'yorker'
  | 'bouncer'
  | 'good_length'
  | 'full_length'
  | 'off_side'
  | 'leg_side'
  | 'outswinger'
  | 'inswinger';

export type ShotType =
  | 'straight_drive'
  | 'cover_drive'
  | 'off_drive'
  | 'on_drive'
  | 'pull_shot'
  | 'hook_shot'
  | 'cut_shot'
  | 'late_cut'
  | 'defensive'
  | 'lofted_shot'
  | 'miss'
  | 'none';

export type TimingRating = 'early' | 'perfect' | 'good' | 'late' | 'miss';

export type ConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'reconnecting'
  | 'session_expired';

export type SwingDirection =
  | 'straight'
  | 'left'
  | 'right'
  | 'up'
  | 'down'
  | 'pull'
  | 'cut'
  | 'late_cut';

export type InputSource = 'motion' | 'touch' | 'keyboard' | 'mouse';

export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';
export type LightingPreset = 'day' | 'golden' | 'night';
export type ControlPreference = 'auto' | 'phone' | 'keyboard';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface DeliverySpec {
  id: string;
  type: DeliveryType;
  label: string;
  speedKmh: number;
  releasePos: Vec3;
  initialVel: Vec3;
  swingAccelX: number;
  bounceZ: number;
  bounceX: number;
  restitution: number;
  seamDeviationX: number;
  arrivalTimeSec: number;
  creaseX: number;
  creaseHeightY: number;
  isNoBall: boolean;
  isFreeHit: boolean;
  releasedAt: number;
}

export interface SwingEvent {
  sessionId: string;
  intensity: number;
  direction: SwingDirection;
  angleDeg: number;
  elevationDeg: number;
  swingSpeed: number;
  durationMs: number;
  timestamp: number;
  source: InputSource;
  clientBallElapsedMs?: number;
}

export interface BallOutcome {
  deliveryId: string;
  deliveryType: DeliveryType;
  shotType: ShotType;
  timing: TimingRating;
  timingErrorMs: number;
  timingScore: number;
  contact: boolean;
  /** Everything added to the total, extras included. */
  runs: number;
  batRuns: number;
  extraRuns: number;
  /** Runs physically completed between the wickets. */
  runsCompleted: number;
  /** The ball went for four off a throw: runs run plus four. */
  isOverthrow?: boolean;
  isWide: boolean;
  isNoBall: boolean;
  isBye: boolean;
  isLegBye: boolean;
  legalDelivery: boolean;
  isWicket: boolean;
  wicketType?: 'bowled' | 'caught' | 'stumped' | 'run_out' | 'lbw';
  caughtByFielderIndex?: number;
  /** Run outs: the end where the stumps were broken. */
  wicketEnd?: 'striker' | 'bowler';
  isBoundary: boolean;
  isSix: boolean;
  distanceMeters: number;
  apexMeters: number;
  exitVelocity: Vec3;
  landingPos: Vec3;
  feedback: string;
  subtext: string;
  shotPower: number;
  shotAngleDeg: number;
  launchElevationDeg: number;
  inputSource: InputSource;
  timestamp: number;
}

export interface CalibrationProfile {
  neutralAlpha: number;
  neutralBeta: number;
  neutralGamma: number;
  baselineNoise: number;
  accelThreshold: number;
  gyroThreshold: number;
  testSwingPeak: number;
  calibratedAt: number;
}

export interface BatteryInfo {
  level: number; // 0..1
  charging: boolean;
}

export interface BatterCard {
  runs: number;
  balls: number;
  out: boolean;
}

export interface ScoreState {
  batters: BatterCard[];
  /** Indexes into `batters`. */
  striker: number;
  nonStriker: number;
  runs: number;
  wickets: number;
  balls: number; // legal deliveries only
  totalDeliveries: number; // includes wides & no-balls
  maxBalls: number | null;
  maxWickets: number;
  targetRuns: number | null; // used in Tournament chase
  fours: number;
  sixes: number;
  dots: number;
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
  nextBallFreeHit: boolean;
  bestShotRuns: number;
  bestShotDistance: number;
  bestShotType: ShotType | null;
  history: BallOutcome[];
}

export interface SessionInfo {
  sessionId: string;
  createdAt: number;
  expiresAt: number;
  desktopConnected: boolean;
  controllerConnected: boolean;
  controllerReady: boolean;
  controllerCalibrated: boolean;
  controllerDeviceLabel?: string;
  controllerBattery?: BatteryInfo | null;
  controllerSensorMode?: 'motion' | 'touch' | null;
}

export interface LeaderboardEntry {
  id: string;
  playerName: string;
  mode: GameMode;
  runs: number;
  wickets: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  bestDistance: number;
  createdAt: number;
}

export interface LeaderboardAggregate {
  playerName: string;
  totalRuns: number;
  highestScore: number;
  gamesPlayed: number;
  totalBalls: number;
  totalFours: number;
  totalSixes: number;
  strikeRate: number;
  bestDistance: number;
  lastPlayedAt: number;
}

export interface GameSettings {
  soundEnabled: boolean;
  volume: number;
  musicVolume: number;
  graphicsQuality: GraphicsQuality;
  lightingPreset: LightingPreset;
  cameraSensitivity: number; // 0.3..1.6
  motionSensitivity: number; // 0.5..1.8
  controlPreference: ControlPreference;
  difficulty: 'easy' | 'medium' | 'hard';
  practiceSpeedKmh: number;
  practiceDeliveryType: DeliveryType | 'random';
  handedness: 'right' | 'left';
  showTrajectoryGuide: boolean;
  showDebugHud: boolean;
}

export interface TournamentFixture {
  id: string;
  round: string;
  opponent: string;
  targetRuns: number;
  overs: number;
  difficulty: 'easy' | 'medium' | 'hard';
  status: 'locked' | 'available' | 'completed';
}
