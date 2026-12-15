import { describe, expect, it } from 'vitest';
import { BallState, integrateRK4, stepBallPhysics } from '../ballPhysics';
import {
  BALL_RADIUS,
  PHYSICS_DT,
  TABLE_HALF_LENGTH,
  TABLE_HALF_WIDTH,
} from '../constants';
import { evaluateTiming } from '../timingJudge';
import { solveReturnShot, solveServeShot } from '../trajectorySolver';
import { normalizeRoomCode } from '../../network/P2PManager';

function simulateUntilBounceOrEnd(state: BallState, maxSec = 1.5) {
  const bounces: { side: number; x: number; z: number; isEdge: boolean }[] = [];
  let hitNetMesh = false;
  let hitNetCord = false;

  const steps = Math.round(maxSec / PHYSICS_DT);
  for (let i = 0; i < steps; i++) {
    const events = stepBallPhysics(state, PHYSICS_DT, i * PHYSICS_DT);
    for (const ev of events) {
      if (ev.type === 'NET_MESH') hitNetMesh = true;
      if (ev.type === 'NET_CORD') hitNetCord = true;
      if (ev.type === 'TABLE_BOUNCE') {
        bounces.push({
          side: ev.courtSide,
          x: ev.pos[0],
          z: ev.pos[2],
          isEdge: ev.isEdge,
        });
      }
      if (ev.type === 'FLOOR_BOUNCE') {
        return { bounces, hitNetMesh, hitNetCord };
      }
    }
  }
  return { bounces, hitNetMesh, hitNetCord };
}

describe('RK4 & マグヌス効果', () => {
  it('トップスピンは無回転より早く沈み、バックスピンは浮き上がる（Host/Guest双方）', () => {
    const runFlight = (vz: number, ox: number): number => {
      let s: BallState = {
        pos: [0, 0.35, vz < 0 ? 1.2 : -1.2],
        vel: [0, 1.0, vz],
        omega: [ox, 0, 0],
        active: true,
      };
      for (let i = 0; i < 140; i++) {
        s = integrateRK4(s, PHYSICS_DT);
      }
      return s.pos[1];
    };

    // Host (-Z方向): トップスピンは omega_x < 0
    const yHostFlat = runFlight(-10, 0);
    const yHostTop = runFlight(-10, -100);
    const yHostBack = runFlight(-10, 100);
    expect(yHostTop).toBeLessThan(yHostFlat);
    expect(yHostBack).toBeGreaterThan(yHostFlat);

    // Guest (+Z方向): トップスピンは omega_x > 0
    const yGuestFlat = runFlight(10, 0);
    const yGuestTop = runFlight(10, 100);
    const yGuestBack = runFlight(10, -100);
    expect(yGuestTop).toBeLessThan(yGuestFlat);
    expect(yGuestBack).toBeGreaterThan(yGuestFlat);
  });

  it('サイドスピン (omega_y) で横方向にカーブする', () => {
    let sLeft: BallState = {
      pos: [0, 0.3, 1.2],
      vel: [0, 1.0, -10],
      omega: [0, 80, 0],
      active: true,
    };
    let sRight: BallState = {
      pos: [0, 0.3, 1.2],
      vel: [0, 1.0, -10],
      omega: [0, -80, 0],
      active: true,
    };
    for (let i = 0; i < 160; i++) {
      sLeft = integrateRK4(sLeft, PHYSICS_DT);
      sRight = integrateRK4(sRight, PHYSICS_DT);
    }
    expect(sLeft.pos[0]).toBeLessThan(-0.02);
    expect(sRight.pos[0]).toBeGreaterThan(0.02);
  });
});

describe('CCD衝突・スピン連成バウンド・エッジ・ネット判定', () => {
  it('30m/s の超高速球でも卓球台天板をすり抜けない', () => {
    const fastBall: BallState = {
      pos: [0, 0.35, 0.8],
      vel: [0, -14, -27], // 合成速度 > 30 m/s
      omega: [-90, 0, 0],
      active: true,
    };
    let bounced = false;
    for (let i = 0; i < 480; i++) {
      const evs = stepBallPhysics(fastBall, PHYSICS_DT, i * PHYSICS_DT);
      if (evs.some((e) => e.type === 'TABLE_BOUNCE')) {
        bounced = true;
        break;
      }
    }
    expect(bounced).toBe(true);
    expect(fastBall.pos[1]).toBeGreaterThanOrEqual(BALL_RADIUS);
    expect(fastBall.vel[1]).toBeGreaterThan(0);
  });

  it('トップスピンはバックスピンよりバウンド後の前進速度が速い', () => {
    const bounceWithSpin = (ox: number): number => {
      const b: BallState = {
        pos: [0, 0.08, 0.5],
        vel: [0, -3.5, -6.0],
        omega: [ox, 0, 0],
        active: true,
      };
      for (let i = 0; i < 80; i++) {
        const evs = stepBallPhysics(b, PHYSICS_DT, i * PHYSICS_DT);
        if (evs.some((e) => e.type === 'TABLE_BOUNCE')) {
          return Math.abs(b.vel[2]);
        }
      }
      return 0;
    };

    const speedAfterTop = bounceWithSpin(-110);
    const speedAfterBack = bounceWithSpin(110);
    expect(speedAfterTop).toBeGreaterThan(speedAfterBack);
  });

  it('エッジ衝突時は isEdge が発火し外側へ不規則バウンドする', () => {
    const edgeBall: BallState = {
      pos: [TABLE_HALF_WIDTH - 0.005, 0.08, -0.5],
      vel: [0, -3.0, -5.0],
      omega: [0, 0, 0],
      active: true,
    };
    let edgeTriggered = false;
    for (let i = 0; i < 80; i++) {
      const evs = stepBallPhysics(edgeBall, PHYSICS_DT, i * PHYSICS_DT);
      const edgeEv = evs.find((e) => e.type === 'TABLE_BOUNCE' && e.isEdge);
      if (edgeEv) {
        edgeTriggered = true;
        break;
      }
    }
    expect(edgeTriggered).toBe(true);
    expect(edgeBall.vel[0]).toBeGreaterThan(0.5);
  });

  it('ネットメッシュは手前に跳ね返り、ネットコードは減速しつつ通過する', () => {
    const meshBall: BallState = {
      pos: [0, 0.07, 0.05],
      vel: [0, 0, -8],
      omega: [0, 0, 0],
      active: true,
    };
    let hitMesh = false;
    for (let i = 0; i < 40; i++) {
      const evs = stepBallPhysics(meshBall, PHYSICS_DT, i * PHYSICS_DT);
      if (evs.some((e) => e.type === 'NET_MESH')) hitMesh = true;
    }
    expect(hitMesh).toBe(true);
    expect(meshBall.vel[2]).toBeGreaterThan(0); // 跳ね返る

    const cordBall: BallState = {
      pos: [0, 0.148, 0.05],
      vel: [0, 0, -8],
      omega: [0, 0, 0],
      active: true,
    };
    let hitCord = false;
    for (let i = 0; i < 40; i++) {
      const evs = stepBallPhysics(cordBall, PHYSICS_DT, i * PHYSICS_DT);
      if (evs.some((e) => e.type === 'NET_CORD')) hitCord = true;
    }
    expect(hitCord).toBe(true);
    expect(cordBall.vel[2]).toBeLessThan(0); // 通過方向を維持
    expect(Math.abs(cordBall.vel[2])).toBeLessThan(6); // 減速
  });
});

describe('弾道ソルバー & タイミング判定', () => {
  it('リターン弾道ソルバーは各判定でネットを越え相手コートへ着弾する', () => {
    const judgments = ['PERFECT', 'EARLY', 'LATE', 'GOOD'] as const;
    for (const side of [1, -1] as const) {
      for (const j of judgments) {
        const startPos: [number, number, number] = [0.2 * side, 0.22, side * 1.45];
        const solved = solveReturnShot({
          pos: startPos,
          incomingOmega: [0, 0, 0],
          strikerSide: side,
          judgment: j,
          rallyCount: 3,
          racketSide: 'FOREHAND',
          timingOffset: 0,
          seed: 42,
        });

        const sim: BallState = {
          pos: [...startPos],
          vel: [...solved.vel],
          omega: [...solved.omega],
          active: true,
        };
        const res = simulateUntilBounceOrEnd(sim);
        expect(res.hitNetMesh).toBe(false);
        expect(res.bounces.length).toBeGreaterThanOrEqual(1);
        expect(res.bounces[0].side).toBe(-side);
        expect(Math.abs(res.bounces[0].x)).toBeLessThanOrEqual(TABLE_HALF_WIDTH);
        expect(Math.abs(res.bounces[0].z)).toBeLessThanOrEqual(TABLE_HALF_LENGTH);
      }
    }
  });

  it('サーブ弾道ソルバーは自コート1バウンド後に相手コートへ着弾する', () => {
    for (const side of [1, -1] as const) {
      for (const j of ['PERFECT', 'EARLY', 'LATE', 'GOOD'] as const) {
        const startPos: [number, number, number] = [side * 0.24, 0.24, side * 1.31];
        const solved = solveServeShot({
          pos: startPos,
          strikerSide: side,
          judgment: j,
          seed: 19,
        });

        const sim: BallState = {
          pos: [...startPos],
          vel: [...solved.vel],
          omega: [...solved.omega],
          active: true,
        };
        const res = simulateUntilBounceOrEnd(sim);
        expect(res.hitNetMesh).toBe(false);
        expect(res.bounces.length).toBeGreaterThanOrEqual(2);
        expect(res.bounces[0].side).toBe(side);
        expect(res.bounces[1].side).toBe(-side);
      }
    }
  });

  it('タイミング判定閾値 (42ms / 115ms / 180ms) とルームコード正規化が正しい', () => {
    expect(evaluateTiming(1.04, 1.0).judgment).toBe('PERFECT');
    expect(evaluateTiming(0.92, 1.0).judgment).toBe('EARLY');
    expect(evaluateTiming(1.09, 1.0).judgment).toBe('LATE');
    expect(evaluateTiming(1.15, 1.0).judgment).toBe('GOOD');
    expect(evaluateTiming(1.22, 1.0).judgment).toBe('MISS');

    expect(normalizeRoomCode('4k9a')).toBe('TT-4K9A');
    expect(normalizeRoomCode('tt-4k9a')).toBe('TT-4K9A');
    expect(normalizeRoomCode('ab')).toBe('');
  });

  it('CROSS_TOP と SLICE で左右コースとバウンド後速度に明確な差が出る', () => {
    const startPos: [number, number, number] = [0.42, 0.22, 1.45];

    const crossShot = solveReturnShot({
      pos: startPos,
      incomingOmega: [0, 0, 0],
      strikerSide: 1,
      judgment: 'EARLY',
      rallyCount: 2,
      racketSide: 'FOREHAND',
      timingOffset: -0.07,
      seed: 10,
    });
    expect(crossShot.shotType).toBe('CROSS_TOP');

    const sliceShot = solveReturnShot({
      pos: startPos,
      incomingOmega: [0, 0, 0],
      strikerSide: 1,
      judgment: 'LATE',
      rallyCount: 2,
      racketSide: 'FOREHAND',
      timingOffset: 0.07,
      seed: 10,
    });
    expect(sliceShot.shotType).toBe('SLICE');

    const crossSim: BallState = {
      pos: [...startPos],
      vel: [...crossShot.vel],
      omega: [...crossShot.omega],
      active: true,
    };
    const sliceSim: BallState = {
      pos: [...startPos],
      vel: [...sliceShot.vel],
      omega: [...sliceShot.omega],
      active: true,
    };

    const crossRes = simulateUntilBounceOrEnd(crossSim);
    const sliceRes = simulateUntilBounceOrEnd(sliceSim);

    // 右側(+X)から打つと CROSS_TOP は左コート(-X)、SLICE は右ストレート(+X)へ着弾する
    expect(crossRes.bounces[0].x).toBeLessThan(-0.2);
    expect(sliceRes.bounces[0].x).toBeGreaterThan(0.15);

    // SLICE のバウンド後前進速度は CROSS_TOP より遅い（急ブレーキ効果）
    const speedAfterCross = Math.abs(crossSim.vel[2]);
    const speedAfterSlice = Math.abs(sliceSim.vel[2]);
    expect(speedAfterSlice).toBeLessThan(speedAfterCross);
  });
});
