import { describe, expect, it } from 'vitest';
import { SyncController } from '../SyncController';

describe('SyncController (バウンド前完了 Time-Warp)', () => {
  it('RTT=40ms / 120ms / 260ms でもバウンド到達前に遅延を100%消化し、その後は1.0x実時間に戻る', () => {
    for (const rttMs of [40, 120, 260]) {
      const sync = new SyncController();
      const bounceSec = 0.28;
      sync.registerRemoteHit(rttMs, bounceSec);

      const frameDt = 1 / 60;
      let simElapsed = 0;

      // バウンド時刻まで物理シミュレーションを進める
      while (simElapsed < bounceSec) {
        simElapsed += sync.advanceFrameTime(frameDt, true);
      }

      // バウンド時点では残余ワープが 0 となり、バウンド後は厳密に 1.0x 実時間になる
      expect(sync.getRemainingWarpSec()).toBe(0);
      expect(sync.advanceFrameTime(frameDt, true)).toBe(frameDt);
    }
  });

  it('自打球側（相手へ飛んでいる間）は早送りを行わない', () => {
    const sync = new SyncController();
    sync.registerRemoteHit(120, 0.28);
    const before = sync.getRemainingWarpSec();
    const dt = sync.advanceFrameTime(1 / 60, false);
    expect(dt).toBe(1 / 60);
    expect(sync.getRemainingWarpSec()).toBe(before);
  });
});
