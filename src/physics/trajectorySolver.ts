import type { HitJudgment, PlayerSide, RacketSide, Vec3Tuple } from '../types/game';
import {
  BALL_RADIUS,
  NET_HEIGHT,
  PHYSICS_DT,
  TABLE_HALF_LENGTH,
  TABLE_HALF_WIDTH,
} from './constants';
import {
  BallState,
  integrateRK4,
  stepBallPhysics,
} from './ballPhysics';

export interface SolveReturnParams {
  pos: Vec3Tuple;
  incomingOmega: Vec3Tuple;
  strikerSide: PlayerSide;
  judgment: Exclude<HitJudgment, 'MISS'>;
  rallyCount: number;
  racketSide: RacketSide;
  timingOffset: number; // dtHit (s)
  seed: number;
}

export interface SolveServeParams {
  pos: Vec3Tuple;
  strikerSide: PlayerSide;
  judgment: Exclude<HitJudgment, 'MISS'>;
  seed: number;
}

export interface SolvedShot {
  vel: Vec3Tuple;
  omega: Vec3Tuple;
  target: [number, number];
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function pseudoRand01(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

interface SimOutcome {
  endPos: Vec3Tuple;
  minNetClearance: number;
  crossedNet: boolean;
}

/**
 * 飛行中の軌道（テーブル着弾まで）を RK4 でシミュレートし、終点とネット高さを返す
 */
function simulateFlight(
  pos0: Vec3Tuple,
  vel0: Vec3Tuple,
  omega0: Vec3Tuple,
  flightTime: number,
): SimOutcome {
  let state: BallState = {
    pos: [pos0[0], pos0[1], pos0[2]],
    vel: [vel0[0], vel0[1], vel0[2]],
    omega: [omega0[0], omega0[1], omega0[2]],
    active: true,
  };

  const stepDt = PHYSICS_DT * 2; // 240Hz で十分高精度かつ高速
  const steps = Math.max(1, Math.round(flightTime / stepDt));
  const actualDt = flightTime / steps;

  let minNetClearance = Infinity;
  let crossedNet = false;

  for (let i = 0; i < steps; i++) {
    const prevZ = state.pos[2];
    const prevY = state.pos[1];
    state = integrateRK4(state, actualDt);
    const curZ = state.pos[2];
    const curY = state.pos[1];

    if ((prevZ > 0 && curZ <= 0) || (prevZ < 0 && curZ >= 0)) {
      const t = Math.abs(prevZ) / Math.max(Math.abs(prevZ - curZ), 1e-9);
      const yNet = prevY + (curY - prevY) * t;
      minNetClearance = yNet - (NET_HEIGHT + BALL_RADIUS);
      crossedNet = true;
    }
  }

  return {
    endPos: state.pos,
    minNetClearance,
    crossedNet,
  };
}

/**
 * RK4 反復補正により、(pos0 -> target) へ flightTime 秒で到達する初速を逆算する
 */
function solveVelocityForTarget(
  pos0: Vec3Tuple,
  targetX: number,
  targetY: number,
  targetZ: number,
  omega0: Vec3Tuple,
  flightTime: number,
): { vel: Vec3Tuple; outcome: SimOutcome } {
  // 初期推定：空気抵抗による減速を補償した放物線解
  let vx = ((targetX - pos0[0]) / flightTime) * 1.18;
  let vy =
    ((targetY - pos0[1] + 0.5 * 9.81 * flightTime * flightTime) / flightTime) *
    1.12;
  let vz = ((targetZ - pos0[2]) / flightTime) * 1.22;

  let outcome = simulateFlight(pos0, [vx, vy, vz], omega0, flightTime);

  for (let iter = 0; iter < 8; iter++) {
    const ex = targetX - outcome.endPos[0];
    const ey = targetY - outcome.endPos[1];
    const ez = targetZ - outcome.endPos[2];

    if (Math.hypot(ex, ey, ez) < 0.004) {
      break;
    }

    const gain = 1.12 / flightTime;
    vx += ex * gain;
    vy += ey * (1.05 / flightTime);
    vz += ez * gain;

    outcome = simulateFlight(pos0, [vx, vy, vz], omega0, flightTime);
  }

  return { vel: [vx, vy, vz], outcome };
}

/**
 * 返球用の物理ベース弾道ソルバー
 */
export function solveReturnShot(params: SolveReturnParams): SolvedShot {
  const {
    pos,
    incomingOmega,
    strikerSide,
    judgment,
    rallyCount,
    racketSide,
    timingOffset,
    seed,
  } = params;

  const dirZ = -strikerSide; // 打球が進む Z 方向 (-1 or +1)
  const r1 = pseudoRand01(seed + rallyCount * 3.17);
  const r2 = pseudoRand01(seed * 1.9 + rallyCount * 5.41);

  const rallyBoost = Math.min(rallyCount * 0.004, 0.045);

  let targetX = 0;
  let targetZ = dirZ * 0.9;
  let flightTime = 0.35;
  let desiredClearance = 0.05;
  let omega: Vec3Tuple = [0, 0, 0];
  let spinResidualRatio = 0;

  if (judgment === 'PERFECT') {
    // 強ドライブ / スマッシュ：エンドライン際へ高速・強トップスピン
    const cornerSign = pos[0] >= 0 ? -1 : 1;
    const crossBias = r1 < 0.72 ? cornerSign : -cornerSign;
    targetX = crossBias * (0.42 + r2 * 0.21);
    targetZ = dirZ * (1.06 + r1 * 0.19);
    flightTime = clamp(0.29 - rallyBoost - r2 * 0.02, 0.23, 0.30);
    desiredClearance = 0.032;

    const topSpin = 88 + r1 * 32; // 88..120 rad/s
    const sideSpin = -crossBias * (12 + r2 * 16);
    omega = [dirZ * topSpin, sideSpin, 0];
    spinResidualRatio = 0;
  } else if (judgment === 'EARLY') {
    // カウンター引っ張り（クロス狙い・強めサイド＋トップスピン）
    const crossDir =
      racketSide === 'FOREHAND' ? -strikerSide : strikerSide;
    targetX = crossDir * (0.36 + r1 * 0.24);
    targetZ = dirZ * (0.88 + r2 * 0.24);
    flightTime = clamp(0.34 - rallyBoost * 0.6 + r1 * 0.03, 0.29, 0.38);
    desiredClearance = 0.05;

    const topSpin = 55 + r2 * 25;
    const sideSpin = crossDir * (40 + r1 * 25);
    omega = [dirZ * topSpin, sideSpin, 0];
    spinResidualRatio = clamp(0.10 + Math.abs(timingOffset) * 0.6, 0.12, 0.18);
  } else if (judgment === 'LATE') {
    // 流し打ち（ストレート狙い・カット気味弱バックスピン）
    const straightX = clamp(pos[0] * 0.85, -0.56, 0.56);
    targetX = straightX + (r1 - 0.5) * 0.18;
    targetZ = dirZ * (0.76 + r2 * 0.28);
    flightTime = clamp(0.41 + r1 * 0.05, 0.37, 0.48);
    desiredClearance = 0.075;

    const backSpin = 28 + r2 * 26;
    const sideSpin = (r1 - 0.5) * 28;
    omega = [-dirZ * backSpin, sideSpin, 0];
    spinResidualRatio = clamp(0.12 + Math.abs(timingOffset) * 0.6, 0.12, 0.20);
  } else {
    // GOOD: チャンスボール（中央寄りの浮き球）
    targetX = clamp(-pos[0] * 0.18 + (r1 - 0.5) * 0.24, -0.26, 0.26);
    targetZ = dirZ * (0.62 + r2 * 0.24);
    flightTime = 0.50 + r1 * 0.07;
    desiredClearance = 0.14;

    omega = [dirZ * (10 + r2 * 14), (r1 - 0.5) * 12, 0];
    spinResidualRatio = 0.22;
  }

  targetX = clamp(targetX, -(TABLE_HALF_WIDTH - 0.07), TABLE_HALF_WIDTH - 0.07);
  const absZ = clamp(Math.abs(targetZ), 0.45, TABLE_HALF_LENGTH - 0.08);
  targetZ = dirZ * absZ;

  // ネットを越えるまで飛行時間を調整しつつ初速を逆算
  let solved = solveVelocityForTarget(
    pos,
    targetX,
    BALL_RADIUS,
    targetZ,
    omega,
    flightTime,
  );

  for (let retry = 0; retry < 5; retry++) {
    if (
      solved.outcome.crossedNet &&
      solved.outcome.minNetClearance >= desiredClearance
    ) {
      break;
    }
    flightTime += 0.045;
    solved = solveVelocityForTarget(
      pos,
      targetX,
      BALL_RADIUS,
      targetZ,
      omega,
      flightTime,
    );
  }

  // タイミングが甘い場合は相手の回転残存をわずかに反映し、リアルな軌道ブレを生む
  const finalOmega: Vec3Tuple = [
    omega[0] + incomingOmega[0] * spinResidualRatio,
    omega[1] + incomingOmega[1] * spinResidualRatio,
    omega[2] + incomingOmega[2] * spinResidualRatio,
  ];

  // スピン残存が大きいときの微妙な初期ズレ（GOOD のみ顕著）
  const residualVelShift =
    judgment === 'GOOD' ? spinResidualRatio * 0.0018 : spinResidualRatio * 0.0005;
  const finalVel: Vec3Tuple = [
    solved.vel[0] + incomingOmega[1] * residualVelShift,
    solved.vel[1] - incomingOmega[0] * dirZ * residualVelShift,
    solved.vel[2],
  ];

  return {
    vel: finalVel,
    omega: finalOmega,
    target: [targetX, targetZ],
  };
}

interface ServeSimResult {
  secondBounce: [number, number] | null;
  crossedNet: boolean;
  hitNetMesh: boolean;
}

function simulateServeTrajectory(
  pos0: Vec3Tuple,
  vel0: Vec3Tuple,
  omega0: Vec3Tuple,
  strikerSide: PlayerSide,
): ServeSimResult {
  const sim: BallState = {
    pos: [pos0[0], pos0[1], pos0[2]],
    vel: [vel0[0], vel0[1], vel0[2]],
    omega: [omega0[0], omega0[1], omega0[2]],
    active: true,
  };

  let ownBounce = false;
  let secondBounce: [number, number] | null = null;
  let crossedNet = false;
  let hitNetMesh = false;

  const totalSteps = Math.round(1.5 / PHYSICS_DT);
  for (let i = 0; i < totalSteps; i++) {
    const prevZ = sim.pos[2];
    const events = stepBallPhysics(sim, PHYSICS_DT, i * PHYSICS_DT);
    const curZ = sim.pos[2];

    if ((prevZ > 0 && curZ <= 0) || (prevZ < 0 && curZ >= 0)) {
      crossedNet = true;
    }

    for (const ev of events) {
      if (ev.type === 'NET_MESH') {
        hitNetMesh = true;
        return { secondBounce, crossedNet, hitNetMesh };
      }
      if (ev.type === 'TABLE_BOUNCE') {
        if (!ownBounce && ev.courtSide === strikerSide) {
          ownBounce = true;
        } else if (ownBounce && ev.courtSide === -strikerSide) {
          secondBounce = [ev.pos[0], ev.pos[2]];
          return { secondBounce, crossedNet, hitNetMesh };
        }
      }
      if (ev.type === 'FLOOR_BOUNCE') {
        return { secondBounce, crossedNet, hitNetMesh };
      }
    }
  }

  return { secondBounce, crossedNet, hitNetMesh };
}

/**
 * サーブ用の物理ベース弾道ソルバー（自コート1バウンド → ネット越え → 相手コート1バウンド）
 */
export function solveServeShot(params: SolveServeParams): SolvedShot {
  const { pos, strikerSide, judgment, seed } = params;
  const dirZ = -strikerSide;
  const r1 = pseudoRand01(seed + 11.3);
  const r2 = pseudoRand01(seed * 2.1 + 3.7);

  let targetX2 = 0;
  let targetZ2 = dirZ * 0.9;
  let ownBounceZ = strikerSide * 0.95;
  let t1 = 0.165;
  let omega: Vec3Tuple = [0, 0, 0];

  if (judgment === 'PERFECT') {
    // 高速ロングサーブ
    targetX2 = (r1 > 0.5 ? 1 : -1) * (0.32 + r2 * 0.24);
    targetZ2 = dirZ * (1.05 + r1 * 0.16);
    ownBounceZ = strikerSide * 1.02;
    t1 = 0.145;
    omega = [dirZ * 65, (r1 > 0.5 ? -1 : 1) * 35, 0];
  } else if (judgment === 'EARLY') {
    // クロス・サイドスピンサーブ
    targetX2 = (pos[0] >= 0 ? -1 : 1) * (0.34 + r1 * 0.22);
    targetZ2 = dirZ * (0.82 + r2 * 0.24);
    ownBounceZ = strikerSide * 0.92;
    t1 = 0.165;
    omega = [dirZ * 35, (pos[0] >= 0 ? 1 : -1) * 65, 0];
  } else if (judgment === 'LATE') {
    // 下回転ショートサーブ
    targetX2 = (r1 - 0.5) * 0.5;
    targetZ2 = dirZ * (0.50 + r2 * 0.20);
    ownBounceZ = strikerSide * 0.78;
    t1 = 0.185;
    omega = [-dirZ * 75, (r2 - 0.5) * 25, 0];
  } else {
    // GOOD: 安全ミディアムサーブ
    targetX2 = (r1 - 0.5) * 0.4;
    targetZ2 = dirZ * (0.78 + r2 * 0.22);
    ownBounceZ = strikerSide * 0.88;
    t1 = 0.175;
    omega = [dirZ * 20, 0, 0];
  }

  targetX2 = clamp(targetX2, -(TABLE_HALF_WIDTH - 0.1), TABLE_HALF_WIDTH - 0.1);
  const ownBounceX = pos[0] + (targetX2 - pos[0]) * 0.34;

  // 初期推定：第1バウンド (ownBounceX, BALL_RADIUS, ownBounceZ) へ t1 秒で落とす
  const firstStep = solveVelocityForTarget(
    pos,
    ownBounceX,
    BALL_RADIUS,
    ownBounceZ,
    omega,
    t1,
  );
  let vx = firstStep.vel[0];
  let vy = firstStep.vel[1];
  let vz = firstStep.vel[2];

  // 第2バウンドが targetZ2 / targetX2 に一致しネットを越えるように反復調整
  for (let iter = 0; iter < 12; iter++) {
    const res = simulateServeTrajectory(pos, [vx, vy, vz], omega, strikerSide);

    if (res.hitNetMesh) {
      // ネットに引っかかる場合はより急角度で強くバウンドさせて高さを出す
      vy -= 0.45;
      vz += dirZ * 0.25;
      continue;
    }

    if (!res.secondBounce) {
      // 届かないかオーバーしている
      if (!res.crossedNet) {
        vz += dirZ * 0.65;
        vy -= 0.25;
      } else {
        // オーバーアウト -> 減速
        vz *= 0.86;
        vx *= 0.90;
      }
      continue;
    }

    const [bx, bz] = res.secondBounce;
    const errZ = targetZ2 - bz;
    const errX = targetX2 - bx;

    if (Math.abs(errZ) < 0.05 && Math.abs(errX) < 0.05) {
      break;
    }

    vz += errZ * 1.45;
    vx += errX * 1.35;
  }

  return {
    vel: [vx, vy, vz],
    omega,
    target: [targetX2, targetZ2],
  };
}
