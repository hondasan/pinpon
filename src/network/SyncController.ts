/**
 * Time-Warp 遅延吸収コントローラー
 * 相手から打球イベントを受信した際、片道遅延分 (0〜150ms) を
 * ボールの自コート到達までに滑らかな早送り（1.0x〜1.18x）で消化する。
 */
export class SyncController {
  private pendingWarpSec = 0;

  public reset(): void {
    this.pendingWarpSec = 0;
  }

  /**
   * 相手打球受信時に片道遅延分の追従時間 (最大 150ms) を登録する
   */
  public registerRemoteHit(rttMs: number | null): void {
    const oneWaySec = rttMs !== null ? rttMs / 2000 : 0.03;
    this.pendingWarpSec = Math.min(Math.max(oneWaySec, 0), 0.150);
  }

  /**
   * このフレームの物理進行時間へ加算する追従量を計算し、通常 dt との合計を返す
   */
  public advanceFrameTime(baseDt: number, isBallApproachingLocal: boolean): number {
    if (!isBallApproachingLocal || this.pendingWarpSec <= 1e-5) {
      return baseDt;
    }
    // 最大 18% 加速で滑らかに遅延を吸収し、バウンド前後に 0 へ収束させる
    const maxExtra = baseDt * 0.18;
    const extra = Math.min(this.pendingWarpSec, maxExtra);
    this.pendingWarpSec -= extra;
    return baseDt + extra;
  }
}
