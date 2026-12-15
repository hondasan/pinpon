export type PlayerSide = 1 | -1; // 1 = Host (手前 z > 0), -1 = Guest (奥 z < 0)

export type GameMode = 'DEMO' | 'CPU' | 'ONLINE';

export type CpuDifficulty = 'EASY' | 'NORMAL' | 'PRO';

export type QualityLevel = 'HIGH' | 'LOW';

export type HitJudgment = 'PERFECT' | 'EARLY' | 'LATE' | 'GOOD' | 'MISS';

export type ShotType = 'DRIVE' | 'CROSS_TOP' | 'SLICE' | 'GOOD';

export type NetworkQuality = 'EXCELLENT' | 'GOOD' | 'FAIR' | 'POOR';

export type RacketSide = 'FOREHAND' | 'BACKHAND';

export type MatchPhase =
  | 'LOBBY'
  | 'SERVE_READY'
  | 'SERVE_TOSS'
  | 'SERVE_FLIGHT'
  | 'RALLY'
  | 'POINT_OVER'
  | 'MATCH_OVER';

export type PointReason =
  | 'WINNER'
  | 'DOUBLE_BOUNCE'
  | 'OUT'
  | 'NET'
  | 'SELF_BOUNCE'
  | 'SERVE_FAULT'
  | 'LET';

export type Vec3Tuple = [number, number, number];

export interface GameSettings {
  soundEnabled: boolean;
  showTimingRing: boolean;
  quality: QualityLevel;
}

export interface MatchStats {
  maxRally: number;
  maxSpeedKmh: number;
  totalHits: number;
  perfectHits: number;
}

export type RematchState = 'NONE' | 'REQUESTED_BY_ME' | 'REQUESTED_BY_OPPONENT' | 'ACCEPTED';

export interface HudSnapshot {
  phase: MatchPhase;
  mode: GameMode;
  localSide: PlayerSide;
  score: [number, number]; // [Host, Guest]
  games: [number, number]; // [Host, Guest]
  gamesToWin: number;
  server: PlayerSide;
  rallyCount: number;
  isDeuce: boolean;
  isMatchPoint: boolean;
  pingMs: number | null;
  networkQuality: NetworkQuality | null;
  activeTransport: 'PEERJS' | 'TRYSTERO' | null;
  isConnected: boolean;
  isReconnecting: boolean;
  isPaused: boolean;
  canLocalSwing: boolean;
  hasSwungOnce: boolean;
  stats: MatchStats;
  matchWinner: PlayerSide | null;
  lastScorer: PlayerSide | null;
  scorePulseSeq: number;
  lastPointWinner: PlayerSide | null;
  lastPointReason: PointReason | null;
  rematchState: RematchState;
}

export interface TimingMeterState {
  visible: boolean;
  /** -1.0 (早すぎ) .. 0 (ジャスト) .. +1.0 (遅すぎ) */
  normalizedPos: number;
  isServe: boolean;
  incomingShot: ShotType | null;
  highPingAssist: boolean;
}

export type PopupVariant =
  | 'PERFECT'
  | 'EARLY'
  | 'LATE'
  | 'SLICE'
  | 'GOOD'
  | 'MISS'
  | 'EDGE'
  | 'NET'
  | 'INFO';

export interface PopupEvent {
  id: number;
  text: string;
  subtext?: string;
  variant: PopupVariant;
}
