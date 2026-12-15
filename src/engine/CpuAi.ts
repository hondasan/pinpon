import type { CpuDifficulty, HitJudgment } from '../types/game';

interface DifficultyProfile {
  /** タイミング誤差の標準幅 (秒) */
  timingJitter: number;
  /** 通常時の空振り確率 */
  baseMissRate: number;
  /** 相手が PERFECT 打球した時の空振り確率 */
  underPressureMissRate: number;
  /** PERFECT 狙いバイアス (0..1) */
  perfectWeight: number;
}

const PROFILES: Record<CpuDifficulty | 'DEMO', DifficultyProfile> = {
  EASY: {
    timingJitter: 0.145,
    baseMissRate: 0.14,
    underPressureMissRate: 0.36,
    perfectWeight: 0.12,
  },
  NORMAL: {
    timingJitter: 0.095,
    baseMissRate: 0.05,
    underPressureMissRate: 0.22,
    perfectWeight: 0.30,
  },
  PRO: {
    timingJitter: 0.058,
    baseMissRate: 0.015,
    underPressureMissRate: 0.11,
    perfectWeight: 0.56,
  },
  DEMO: {
    timingJitter: 0.062,
    baseMissRate: 0.0,
    underPressureMissRate: 0.0,
    perfectWeight: 0.55,
  },
};

/**
 * CPU / デモAI の打球タイミング決定ロジック
 */
export class CpuAi {
  private mode: CpuDifficulty | 'DEMO' = 'NORMAL';
  private plannedHitTime: number | null = null;
  private plannedShouldMiss = false;
  private planKey = '';

  public setMode(mode: CpuDifficulty | 'DEMO'): void {
    this.mode = mode;
    this.resetPlan();
  }

  public resetPlan(): void {
    this.plannedHitTime = null;
    this.plannedShouldMiss = false;
    this.planKey = '';
  }

  /**
   * 飛来するボールに対する打球時刻を1ラリーターンにつき1回だけ決定する
   */
  public planShot(
    key: string,
    idealTime: number,
    lastOpponentJudgment: HitJudgment | null,
    isServe = false,
  ): void {
    if (this.planKey === key) return;
    this.planKey = key;

    const profile = PROFILES[this.mode];

    if (isServe) {
      // サーブ時は空振りせず、難易度に応じたサーブ品質にする
      const offset = (Math.random() * 2 - 1) * (profile.timingJitter * 0.75);
      this.plannedHitTime = idealTime + offset;
      this.plannedShouldMiss = false;
      return;
    }

    const missProb =
      lastOpponentJudgment === 'PERFECT'
        ? profile.underPressureMissRate
        : profile.baseMissRate;

    if (Math.random() < missProb) {
      this.plannedShouldMiss = true;
      // 遅れて空振りする演出
      this.plannedHitTime = idealTime + 0.21 + Math.random() * 0.05;
      return;
    }

    this.plannedShouldMiss = false;
    if (Math.random() < profile.perfectWeight) {
      this.plannedHitTime = idealTime + (Math.random() * 2 - 1) * 0.032;
    } else {
      const sign = Math.random() < 0.5 ? -1 : 1;
      const mag = 0.048 + Math.random() * profile.timingJitter;
      this.plannedHitTime = idealTime + sign * mag;
    }
  }

  public shouldSwingNow(currentTime: number): {
    swing: boolean;
    forceMiss: boolean;
  } {
    if (this.plannedHitTime === null) {
      return { swing: false, forceMiss: false };
    }
    if (currentTime >= this.plannedHitTime) {
      this.plannedHitTime = null;
      return { swing: true, forceMiss: this.plannedShouldMiss };
    }
    return { swing: false, forceMiss: false };
  }
}
