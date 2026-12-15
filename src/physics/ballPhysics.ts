import type { PlayerSide, Vec3Tuple } from '../types/game';
import {
  AIR_DENSITY,
  BALL_AREA,
  BALL_MASS,
  BALL_RADIUS,
  CD,
  CL_MAX,
  CL_MIN,
  E_FLOOR,
  E_NET,
  E_TABLE,
  EDGE_MARGIN,
  FLOOR_Y,
  GRAVITY,
  MU_TABLE,
  NET_CORD_BOTTOM,
  NET_HALF_WIDTH,
  NET_HEIGHT,
  SPIN_DECAY,
  TABLE_HALF_LENGTH,
  TABLE_HALF_WIDTH,
} from './constants';

export interface BallState {
  pos: Vec3Tuple;
  vel: Vec3Tuple;
  omega: Vec3Tuple;
  active: boolean;
}

export type PhysicsEvent =
  | {
      type: 'TABLE_BOUNCE';
      time: number;
      pos: Vec3Tuple;
      courtSide: PlayerSide;
      isEdge: boolean;
      impactSpeed: number;
    }
  | {
      type: 'NET_MESH';
      time: number;
      pos: Vec3Tuple;
      impactSpeed: number;
    }
  | {
      type: 'NET_CORD';
      time: number;
      pos: Vec3Tuple;
      impactSpeed: number;
    }
  | {
      type: 'FLOOR_BOUNCE';
      time: number;
      pos: Vec3Tuple;
      impactSpeed: number;
    };

export function cloneBallState(state: BallState): BallState {
  return {
    pos: [state.pos[0], state.pos[1], state.pos[2]],
    vel: [state.vel[0], state.vel[1], state.vel[2]],
    omega: [state.omega[0], state.omega[1], state.omega[2]],
    active: state.active,
  };
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * 重力・空気抵抗・マグヌス力による加速度を算出する
 */
export function computeAcceleration(vel: Vec3Tuple, omega: Vec3Tuple): Vec3Tuple {
  const vx = vel[0];
  const vy = vel[1];
  const vz = vel[2];
  const speed = Math.hypot(vx, vy, vz);

  const ox = omega[0];
  const oy = omega[1];
  const oz = omega[2];
  const omegaMag = Math.hypot(ox, oy, oz);

  // 速度・回転比に応じて CL を 0.25〜0.35 の範囲で調整
  const spinRatio = (BALL_RADIUS * omegaMag) / Math.max(speed, 0.5);
  const cl = clamp(CL_MIN + (CL_MAX - CL_MIN) * clamp(spinRatio * 4, 0, 1), CL_MIN, CL_MAX);

  const dragFactor = (-0.5 * AIR_DENSITY * CD * BALL_AREA * speed) / BALL_MASS;
  const magnusFactor = (0.5 * AIR_DENSITY * cl * BALL_AREA * BALL_RADIUS) / BALL_MASS;

  // cross(omega, vel)
  const cx = oy * vz - oz * vy;
  const cy = oz * vx - ox * vz;
  const cz = ox * vy - oy * vx;

  return [
    dragFactor * vx + magnusFactor * cx,
    -GRAVITY + dragFactor * vy + magnusFactor * cy,
    dragFactor * vz + magnusFactor * cz,
  ];
}

/**
 * 4次ルンゲ＝クッタ法（RK4）で1ステップ積分する
 */
export function integrateRK4(state: BallState, dt: number): BallState {
  const [px, py, pz] = state.pos;
  const [vx, vy, vz] = state.vel;
  const [ox, oy, oz] = state.omega;

  const spinDecayFactor = -SPIN_DECAY;

  // k1
  const a1 = computeAcceleration([vx, vy, vz], [ox, oy, oz]);
  const k1px = vx;
  const k1py = vy;
  const k1pz = vz;
  const k1vx = a1[0];
  const k1vy = a1[1];
  const k1vz = a1[2];
  const k1ox = spinDecayFactor * ox;
  const k1oy = spinDecayFactor * oy;
  const k1oz = spinDecayFactor * oz;

  // k2
  const halfDt = dt * 0.5;
  const v2: Vec3Tuple = [vx + halfDt * k1vx, vy + halfDt * k1vy, vz + halfDt * k1vz];
  const o2: Vec3Tuple = [ox + halfDt * k1ox, oy + halfDt * k1oy, oz + halfDt * k1oz];
  const a2 = computeAcceleration(v2, o2);
  const k2px = v2[0];
  const k2py = v2[1];
  const k2pz = v2[2];
  const k2vx = a2[0];
  const k2vy = a2[1];
  const k2vz = a2[2];
  const k2ox = spinDecayFactor * o2[0];
  const k2oy = spinDecayFactor * o2[1];
  const k2oz = spinDecayFactor * o2[2];

  // k3
  const v3: Vec3Tuple = [vx + halfDt * k2vx, vy + halfDt * k2vy, vz + halfDt * k2vz];
  const o3: Vec3Tuple = [ox + halfDt * k2ox, oy + halfDt * k2oy, oz + halfDt * k2oz];
  const a3 = computeAcceleration(v3, o3);
  const k3px = v3[0];
  const k3py = v3[1];
  const k3pz = v3[2];
  const k3vx = a3[0];
  const k3vy = a3[1];
  const k3vz = a3[2];
  const k3ox = spinDecayFactor * o3[0];
  const k3oy = spinDecayFactor * o3[1];
  const k3oz = spinDecayFactor * o3[2];

  // k4
  const v4: Vec3Tuple = [vx + dt * k3vx, vy + dt * k3vy, vz + dt * k3vz];
  const o4: Vec3Tuple = [ox + dt * k3ox, oy + dt * k3oy, oz + dt * k3oz];
  const a4 = computeAcceleration(v4, o4);
  const k4px = v4[0];
  const k4py = v4[1];
  const k4pz = v4[2];
  const k4vx = a4[0];
  const k4vy = a4[1];
  const k4vz = a4[2];
  const k4ox = spinDecayFactor * o4[0];
  const k4oy = spinDecayFactor * o4[1];
  const k4oz = spinDecayFactor * o4[2];

  const dt6 = dt / 6;
  return {
    pos: [
      px + dt6 * (k1px + 2 * k2px + 2 * k3px + k4px),
      py + dt6 * (k1py + 2 * k2py + 2 * k3py + k4py),
      pz + dt6 * (k1pz + 2 * k2pz + 2 * k3pz + k4pz),
    ],
    vel: [
      vx + dt6 * (k1vx + 2 * k2vx + 2 * k3vx + k4vx),
      vy + dt6 * (k1vy + 2 * k2vy + 2 * k3vy + k4vy),
      vz + dt6 * (k1vz + 2 * k2vz + 2 * k3vz + k4vz),
    ],
    omega: [
      ox + dt6 * (k1ox + 2 * k2ox + 2 * k3ox + k4ox),
      oy + dt6 * (k1oy + 2 * k2oy + 2 * k3oy + k4oy),
      oz + dt6 * (k1oz + 2 * k2oz + 2 * k3oz + k4oz),
    ],
    active: state.active,
  };
}

/**
 * 中空球（I = 2/3 * m * r^2）に対する法線反発＋クーロン摩擦・スピン連成インパルス
 */
function applyHollowSphereImpact(
  state: BallState,
  normal: Vec3Tuple,
  restitution: number,
  friction: number,
): number {
  const [nx, ny, nz] = normal;
  const [vx, vy, vz] = state.vel;
  const [ox, oy, oz] = state.omega;

  const vn = vx * nx + vy * ny + vz * nz;
  if (vn >= 0) {
    return 0;
  }

  // 法線方向インパルス Jn = m * (1 + e) * |vn|
  const jn = BALL_MASS * (1 + restitution) * -vn;

  // 接触点の速度 v_c = v - r * cross(omega, n)
  const crossONx = oy * nz - oz * ny;
  const crossONy = oz * nx - ox * nz;
  const crossONz = ox * ny - oy * nx;

  const vcx = vx - BALL_RADIUS * crossONx;
  const vcy = vy - BALL_RADIUS * crossONy;
  const vcz = vz - BALL_RADIUS * crossONz;

  const vcn = vcx * nx + vcy * ny + vcz * nz;
  const vtx = vcx - vcn * nx;
  const vty = vcy - vcn * ny;
  const vtz = vcz - vcn * nz;
  const vtMag = Math.hypot(vtx, vty, vtz);

  let jtx = 0;
  let jty = 0;
  let jtz = 0;

  if (vtMag > 1e-7) {
    // 中空球 I = (2/3) m r^2 -> 完全粘着時 J_t_stick = -(2/5) * m * v_t
    const stickScale = 0.4 * BALL_MASS;
    const jtStickMag = stickScale * vtMag;
    const jtMax = friction * jn;

    if (jtStickMag <= jtMax) {
      jtx = -stickScale * vtx;
      jty = -stickScale * vty;
      jtz = -stickScale * vtz;
    } else {
      const invVt = -jtMax / vtMag;
      jtx = invVt * vtx;
      jty = invVt * vty;
      jtz = invVt * vtz;
    }
  }

  // 並進速度更新
  const invM = 1 / BALL_MASS;
  state.vel = [
    vx + (jn * nx + jtx) * invM,
    vy + (jn * ny + jty) * invM,
    vz + (jn * nz + jtz) * invM,
  ];

  // 角速度更新: Δω = -(3 / (2 * m * r)) * cross(n, J_t)
  const torqueCoeff = -3 / (2 * BALL_MASS * BALL_RADIUS);
  const crossNJx = ny * jtz - nz * jty;
  const crossNJy = nz * jtx - nx * jtz;
  const crossNJz = nx * jty - ny * jtx;

  state.omega = [
    ox + torqueCoeff * crossNJx,
    oy + torqueCoeff * crossNJy,
    oz + torqueCoeff * crossNJz,
  ];

  return -vn;
}

/**
 * エッジ衝突時の傾いた法線ベクトルを決定論的に生成する（外側へ15°〜35°傾斜）
 */
function computeEdgeNormal(x: number, z: number): Vec3Tuple {
  const dx = TABLE_HALF_WIDTH - Math.abs(x);
  const dz = TABLE_HALF_LENGTH - Math.abs(z);

  let outX = 0;
  let outZ = 0;
  if (dx <= EDGE_MARGIN) {
    outX = x >= 0 ? 1 : -1;
  }
  if (dz <= EDGE_MARGIN) {
    outZ = z >= 0 ? 1 : -1;
  }

  const outLen = Math.hypot(outX, outZ) || 1;
  outX /= outLen;
  outZ /= outLen;

  // 衝突座標から決定論的に 15°〜35° の傾き角を算出
  const hash = Math.abs(Math.sin(x * 137.3 + z * 251.7));
  const tiltRad = ((15 + hash * 20) * Math.PI) / 180;
  const sinT = Math.sin(tiltRad);
  const cosT = Math.cos(tiltRad);

  return [outX * sinT, cosT, outZ * sinT];
}

interface CollisionCandidate {
  kind: 'NET' | 'TABLE' | 'FLOOR';
  t: number; // 0..1 内の補間比
  x: number;
  y: number;
  z: number;
}

/**
 * 連続衝突判定（CCD）付きでボール物理を dt 秒進める
 */
export function stepBallPhysics(
  state: BallState,
  dt: number,
  currentTime: number,
): PhysicsEvent[] {
  const events: PhysicsEvent[] = [];
  if (!state.active || dt <= 0) {
    return events;
  }

  let remainingDt = dt;
  let simTime = currentTime;

  for (let iter = 0; iter < 2 && remainingDt > 1e-7; iter++) {
    const p0 = state.pos;
    const next = integrateRK4(state, remainingDt);
    const p1 = next.pos;

    let best: CollisionCandidate | null = null;

    // 1. ネットとの衝突判定（z が 0 を跨ぐ瞬間）
    const crossesNet =
      (p0[2] > 0 && p1[2] <= 0) || (p0[2] < 0 && p1[2] >= 0);
    if (crossesNet) {
      const dz = p0[2] - p1[2];
      const tNet = Math.abs(dz) > 1e-12 ? clamp(p0[2] / dz, 0, 1) : 0.5;
      const xNet = p0[0] + (p1[0] - p0[0]) * tNet;
      const yNet = p0[1] + (p1[1] - p0[1]) * tNet;

      if (
        Math.abs(xNet) <= NET_HALF_WIDTH &&
        yNet >= 0 &&
        yNet <= NET_HEIGHT + BALL_RADIUS
      ) {
        best = { kind: 'NET', t: tNet, x: xNet, y: yNet, z: 0 };
      }
    }

    // 2. 卓球台天板との衝突判定
    if (p0[1] >= BALL_RADIUS && p1[1] < BALL_RADIUS && state.vel[1] < 0) {
      const dy = p0[1] - p1[1];
      const tTable =
        Math.abs(dy) > 1e-12 ? clamp((p0[1] - BALL_RADIUS) / dy, 0, 1) : 0.5;
      const xTable = p0[0] + (p1[0] - p0[0]) * tTable;
      const zTable = p0[2] + (p1[2] - p0[2]) * tTable;

      if (
        Math.abs(xTable) <= TABLE_HALF_WIDTH &&
        Math.abs(zTable) <= TABLE_HALF_LENGTH
      ) {
        if (!best || tTable < best.t) {
          best = {
            kind: 'TABLE',
            t: tTable,
            x: xTable,
            y: BALL_RADIUS,
            z: zTable,
          };
        }
      }
    }

    // 3. 床との衝突判定
    const floorSurface = FLOOR_Y + BALL_RADIUS;
    if (p0[1] >= floorSurface && p1[1] < floorSurface && state.vel[1] < 0) {
      const dy = p0[1] - p1[1];
      const tFloor =
        Math.abs(dy) > 1e-12 ? clamp((p0[1] - floorSurface) / dy, 0, 1) : 0.5;
      const xFloor = p0[0] + (p1[0] - p0[0]) * tFloor;
      const zFloor = p0[2] + (p1[2] - p0[2]) * tFloor;

      if (!best || tFloor < best.t) {
        best = {
          kind: 'FLOOR',
          t: tFloor,
          x: xFloor,
          y: floorSurface,
          z: zFloor,
        };
      }
    }

    if (!best) {
      state.pos = next.pos;
      state.vel = next.vel;
      state.omega = next.omega;
      break;
    }

    // 衝突時刻まで積分を進める
    const hitDt = remainingDt * best.t;
    const atHit = hitDt > 1e-8 ? integrateRK4(state, hitDt) : cloneBallState(state);
    state.pos = atHit.pos;
    state.vel = atHit.vel;
    state.omega = atHit.omega;
    simTime += hitDt;

    if (best.kind === 'NET') {
      const zSide = p0[2] >= 0 ? 1 : -1;
      const impactSpeed = Math.hypot(state.vel[0], state.vel[1], state.vel[2]);

      if (best.y < NET_CORD_BOTTOM) {
        // ネットメッシュに吸収され手前へ落ちる
        state.pos = [best.x, best.y, zSide * 0.004];
        state.vel = [
          state.vel[0] * 0.25,
          Math.min(state.vel[1] * 0.25, 0.25),
          -state.vel[2] * E_NET,
        ];
        state.omega = [
          state.omega[0] * 0.3,
          state.omega[1] * 0.3,
          state.omega[2] * 0.3,
        ];
        events.push({
          type: 'NET_MESH',
          time: simTime,
          pos: [best.x, best.y, 0],
          impactSpeed,
        });
      } else {
        // ネットコード（白帯）接触：減速し上向き成分をわずかに与えて通過
        const cordSpan = Math.max(NET_HEIGHT + BALL_RADIUS - NET_CORD_BOTTOM, 1e-4);
        const cordRatio = clamp((best.y - NET_CORD_BOTTOM) / cordSpan, 0, 1);
        const zAtten = 0.35 + 0.25 * cordRatio;
        const upKick = 0.65 + 0.40 * cordRatio;

        state.pos = [best.x, best.y + 0.002, -zSide * 0.004];
        state.vel = [
          state.vel[0] * 0.8,
          Math.max(state.vel[1] * 0.4, 0) + upKick,
          state.vel[2] * zAtten,
        ];
        state.omega = [
          state.omega[0] * 0.55,
          state.omega[1] * 0.55,
          state.omega[2] * 0.55,
        ];
        events.push({
          type: 'NET_CORD',
          time: simTime,
          pos: [best.x, best.y, 0],
          impactSpeed,
        });
      }
    } else if (best.kind === 'TABLE') {
      const dxEdge = TABLE_HALF_WIDTH - Math.abs(best.x);
      const dzEdge = TABLE_HALF_LENGTH - Math.abs(best.z);
      const isEdge = dxEdge <= EDGE_MARGIN || dzEdge <= EDGE_MARGIN;

      const normal: Vec3Tuple = isEdge
        ? computeEdgeNormal(best.x, best.z)
        : [0, 1, 0];

      state.pos = [best.x, BALL_RADIUS + 1e-5, best.z];
      const impactSpeed = applyHollowSphereImpact(state, normal, E_TABLE, MU_TABLE);

      const courtSide: PlayerSide = best.z >= 0 ? 1 : -1;
      events.push({
        type: 'TABLE_BOUNCE',
        time: simTime,
        pos: [best.x, BALL_RADIUS, best.z],
        courtSide,
        isEdge,
        impactSpeed,
      });
    } else {
      // FLOOR
      const impactSpeed = Math.abs(state.vel[1]);
      state.pos = [best.x, floorSurface + 1e-5, best.z];
      state.vel = [
        state.vel[0] * 0.72,
        Math.abs(state.vel[1]) * E_FLOOR,
        state.vel[2] * 0.72,
      ];
      state.omega = [
        state.omega[0] * 0.5,
        state.omega[1] * 0.5,
        state.omega[2] * 0.5,
      ];
      events.push({
        type: 'FLOOR_BOUNCE',
        time: simTime,
        pos: [best.x, FLOOR_Y + BALL_RADIUS, best.z],
        impactSpeed,
      });
    }

    remainingDt *= 1 - best.t;
  }

  return events;
}
