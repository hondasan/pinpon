export type PlayerSide = 1 | -1; // 1 = Host (手前 z > 0), -1 = Guest (奥 z < 0)

export type GameMode = 'DEMO' | 'CPU' | 'ONLINE';

export type CpuDifficulty = 'EASY' | 'NORMAL' | 'PRO';

export type QualityLevel = 'HIGH' | 'LOW';

export type HitJudgment = 'PERFECT' | 'EARLY' | 'LATE' | 'GOOD' | 'MISS';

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
  isConnected: boolean;
  isPaused: boolean;
  canLocalSwing: boolean;
  hasSwungOnce: boolean;
  stats: MatchStats;
  matchWinner: PlayerSide | null;
  lastPointWinner: PlayerSide | null;
  lastPointReason: PointReason | null;
  rematchState: RematchState;
}

export type PopupVariant =
  | 'PERFECT'
  | 'EARLY'
  | 'LATE'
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
