import type { HitJudgment, PlayerSide, RacketSide, Vec3Tuple } from '../types/game';
import {
  BALL_RADIUS,
  GOOD_WINDOW,
  GREAT_WINDOW,
  PERFECT_WINDOW,
  PHYSICS_DT,
  SERVE_GOOD_WINDOW,
  TABLE_HALF_LENGTH,
  TABLE_HALF_WIDTH,
} from './constants';
import { BallState, cloneBallState, stepBallPhysics } from './ballPhysics';

export interface IncomingPrediction {
  willBounceOnCourt: boolean;
  bounceTime: number | null;
  bouncePos: Vec3Tuple | null;
  idealTime: number;
  idealPos: Vec3Tuple;
  racketSide: RacketSide;
}

export interface ServeTossPrediction {
  idealTime: number;
  idealPos: Vec3Tuple;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function determineRacketSide(
  ballX: number,
  playerSide: PlayerSide,
): RacketSide {
  // Host (+1) から見て右側 (+X) がフォア、左側 (-X) がバック
  // Guest (-1) から見て右側 (-X) がフォア、左側 (+X) がバック
  return ballX * playerSide >= -0.05 ? 'FOREHAND' : 'BACKHAND';
}

/**
 * 飛来するボールを物理シミュレーションで先読みし、バウンド時刻・理想打点位置と時刻を予測する
 */
export function predictIncomingBall(
  state: BallState,
  currentTime: number,
  receiverSide: PlayerSide,
): IncomingPrediction {
  const sim = cloneBallState(state);
  const stepDt = PHYSICS_DT * 2; // 240Hz 先読み
  const maxSteps = Math.round(1.6 / stepDt);

  let bouncedOnTarget = false;
  let bounceTime: number | null = null;
  let bouncePos: Vec3Tuple | null = null;

  let bestScore = -Infinity;
  let idealTime = currentTime + 0.35;
  let idealPos: Vec3Tuple = [
    clamp(state.pos[0], -0.85, 0.85),
    0.16,
    receiverSide * 1.48,
  ];

  // 自コート端から打球ゾーンまでの標準位置
  const idealZoneZ = receiverSide * (TABLE_HALF_LENGTH + 0.16);

  for (let i = 0; i < maxSteps; i++) {
    const t = currentTime + (i + 1) * stepDt;
    const events = stepBallPhysics(sim, stepDt, t - stepDt);

    for (const ev of events) {
      if (ev.type === 'NET_MESH') {
        break;
      }
      if (ev.type === 'TABLE_BOUNCE') {
        if (!bouncedOnTarget && ev.courtSide === receiverSide) {
          bouncedOnTarget = true;
          bounceTime = ev.time;
          bouncePos = [ev.pos[0], ev.pos[1], ev.pos[2]];
        } else if (bouncedOnTarget) {
          // 2バウンド目以降は打てない
          return {
            willBounceOnCourt: bouncedOnTarget,
            bounceTime,
            bouncePos,
            idealTime,
            idealPos,
            racketSide: determineRacketSide(idealPos[0], receiverSide),
          };
        }
      }
      if (ev.type === 'FLOOR_BOUNCE') {
        return {
          willBounceOnCourt: bouncedOnTarget,
          bounceTime,
          bouncePos,
          idealTime,
          idealPos,
          racketSide: determineRacketSide(idealPos[0], receiverSide),
        };
      }
    }

    if (bouncedOnTarget && bounceTime !== null) {
      const sinceBounce = t - bounceTime;
      const zSigned = sim.pos[2] * receiverSide; // > 0 が自コート側

      // バウンド後、上昇頂点付近〜エンドライン通過前後が理想打点
      if (sinceBounce >= 0.09 && sinceBounce <= 0.55 && zSigned > 0.3) {
        const heightScore = clamp(sim.pos[1] / 0.30, 0, 1.2);
        const zoneDist = Math.abs(sim.pos[2] - idealZoneZ);
        const zoneScore = Math.max(0, 1 - zoneDist / 0.75);
        const peakBonus = Math.abs(sim.vel[1]) < 0.7 ? 0.35 : 0;
        const score = heightScore * 0.9 + zoneScore * 1.1 + peakBonus;

        if (score > bestScore) {
          bestScore = score;
          idealTime = t;
          idealPos = [sim.pos[0], sim.pos[1], sim.pos[2]];
        }
      }
    } else if (!bouncedOnTarget) {
      // まだバウンドしていない間の待機予測位置
      const zSigned = sim.pos[2] * receiverSide;
      if (zSigned > TABLE_HALF_LENGTH - 0.15 && zSigned < TABLE_HALF_LENGTH + 0.5) {
        idealPos = [
          clamp(sim.pos[0], -(TABLE_HALF_WIDTH + 0.25), TABLE_HALF_WIDTH + 0.25),
          clamp(sim.pos[1], BALL_RADIUS + 0.06, 0.45),
          clamp(sim.pos[2], -1.85, 1.85),
        ];
        idealTime = t;
      }
    }
  }

  return {
    willBounceOnCourt: bouncedOnTarget,
    bounceTime,
    bouncePos,
    idealTime,
    idealPos,
    racketSide: determineRacketSide(idealPos[0], receiverSide),
  };
}

/**
 * サーブトスの理想打点時刻・座標を予測する
 */
export function predictServeToss(
  state: BallState,
  currentTime: number,
): ServeTossPrediction {
  const sim = cloneBallState(state);
  const stepDt = PHYSICS_DT * 2;
  const maxSteps = Math.round(1.2 / stepDt);

  let reachedApex = sim.vel[1] <= 0;
  let idealTime = currentTime + 0.32;
  let idealPos: Vec3Tuple = [sim.pos[0], 0.24, sim.pos[2]];

  for (let i = 0; i < maxSteps; i++) {
    const prevVy = sim.vel[1];
    const t = currentTime + (i + 1) * stepDt;
    stepBallPhysics(sim, stepDt, t - stepDt);

    if (prevVy > 0 && sim.vel[1] <= 0) {
      reachedApex = true;
    }

    if (reachedApex && sim.pos[1] <= 0.24) {
      idealTime = t;
      idealPos = [sim.pos[0], sim.pos[1], sim.pos[2]];
      break;
    }
  }

  return { idealTime, idealPos };
}

/**
 * 入力時刻と理想打点時刻の差からタイミング判定を行う
 */
export function evaluateTiming(
  inputTime: number,
  idealTime: number,
  isServe = false,
): { judgment: HitJudgment; dtHit: number } {
  const dtHit = inputTime - idealTime;
  const absDt = Math.abs(dtHit);
  const maxGood = isServe ? SERVE_GOOD_WINDOW : GOOD_WINDOW;

  if (absDt <= PERFECT_WINDOW) {
    return { judgment: 'PERFECT', dtHit };
  }
  if (absDt <= GREAT_WINDOW) {
    return {
      judgment: dtHit < 0 ? 'EARLY' : 'LATE',
      dtHit,
    };
  }
  if (absDt <= maxGood) {
    return { judgment: 'GOOD', dtHit };
  }
  return { judgment: 'MISS', dtHit };
}
