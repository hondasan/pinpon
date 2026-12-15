function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * バウンド前 100% 完了型 Adaptive Time-Warp 遅延吸収コントローラー
 * 相手から打球イベントを受信した際、片道遅延分 (0〜160ms) を
 * 自コートへバウンドする前までに動的倍率（1.06x〜1.42x）で完全消化し、
 * バウンド後およびタイミングバー判定中は完全な 1.0x 実時間で進行させる。
 */
export class SyncController {
  private pendingWarpSec = 0;
  private warpRate = 0.25;

  public reset(): void {
    this.pendingWarpSec = 0;
    this.warpRate = 0.25;
  }

  /**
   * 相手打球受信時に片道遅延と予測バウンド時間から動的早送り倍率を算出する
   */
  public registerRemoteHit(
    rttMs: number | null,
    timeUntilBounceSec?: number,
  ): void {
    const oneWaySec = rttMs !== null ? rttMs / 2000 : 0.04;
    this.pendingWarpSec = clamp(oneWaySec, 0, 0.160);

    // シミュレーション時間 bounceWindow (= バウンド時刻の85%) に達するまでに
    // 遅延を 100% 消化する厳密倍率: T_real * (1 + r) = bounceWindow, T_real * r = pendingWarpSec
    const bounceWindow = Math.max((timeUntilBounceSec ?? 0.28) * 0.85, 0.12);
    const realBudget = Math.max(bounceWindow - this.pendingWarpSec, 0.08);
    this.warpRate = clamp(this.pendingWarpSec / realBudget, 0.06, 1.25);
  }

  public getRemainingWarpSec(): number {
    return this.pendingWarpSec;
  }

  /**
   * このフレームの物理進行時間へ加算する追従量を計算し、通常 dt との合計を返す
   */
  public advanceFrameTime(
    baseDt: number,
    isBallApproachingLocal: boolean,
  ): number {
    if (!isBallApproachingLocal || this.pendingWarpSec <= 1e-5) {
      return baseDt;
    }
    const maxExtra = baseDt * this.warpRate;
    const extra = Math.min(this.pendingWarpSec, maxExtra);
    this.pendingWarpSec -= extra;
    return baseDt + extra;
  }
}
