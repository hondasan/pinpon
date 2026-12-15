import type {
  HitJudgment,
  PlayerSide,
  PointReason,
  RacketSide,
  ShotType,
  Vec3Tuple,
} from './game';

export type ConnectionState =
  | 'IDLE'
  | 'CREATING'
  | 'WAITING'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'RECONNECTING'
  | 'DISCONNECTED'
  | 'ERROR';

export interface ReadyPacket {
  type: 'READY';
  role: 'HOST' | 'GUEST';
}

export interface HitPacket {
  type: 'HIT';
  rallyId: number;
  hitSeq: number;
  timestamp: number;
  sentEpochMs: number;
  pos: Vec3Tuple;
  vel: Vec3Tuple;
  omega: Vec3Tuple;
  judgment: Exclude<HitJudgment, 'MISS'>;
  shotType: ShotType;
  racketSide: RacketSide;
  isServe: boolean;
}

export interface ServeTossPacket {
  type: 'SERVE_TOSS';
  rallyId: number;
  timestamp: number;
  pos: Vec3Tuple;
  vel: Vec3Tuple;
}

export interface SwingMissPacket {
  type: 'SWING_MISS';
  rallyId: number;
  racketSide: RacketSide;
}

export interface MatchStartPacket {
  type: 'MATCH_START';
  gamesToWin: number;
  server: PlayerSide;
}

export interface PointEndPacket {
  type: 'POINT_END';
  rallyId: number;
  winner: PlayerSide | null; // null on LET
  reason: PointReason;
  score: [number, number];
  games: [number, number];
  nextServer: PlayerSide;
  matchWinner: PlayerSide | null;
}

export interface PointClaimPacket {
  type: 'POINT_CLAIM';
  rallyId: number;
  winner: PlayerSide;
  reason: PointReason;
}

export interface PingPacket {
  type: 'PING';
  seq: number;
  sentAt: number;
}

export interface PongPacket {
  type: 'PONG';
  seq: number;
  sentAt: number;
  responderTime: number;
}

export interface RematchPacket {
  type: 'REMATCH';
  action: 'REQUEST' | 'ACCEPT' | 'DECLINE';
}

export interface LeavePacket {
  type: 'LEAVE';
}

export type NetworkPacket =
  | ReadyPacket
  | HitPacket
  | ServeTossPacket
  | SwingMissPacket
  | MatchStartPacket
  | PointEndPacket
  | PointClaimPacket
  | PingPacket
  | PongPacket
  | RematchPacket
  | LeavePacket;
