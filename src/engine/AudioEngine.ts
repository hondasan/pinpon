import type { HitJudgment } from '../types/game';

/**
 * Web Audio API による完全プロシージャル音響エンジン（外部音声ファイル不要）
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private enabled = true;

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 1.5;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private ensureReady(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx) return null;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  /**
   * 卓球台バウンド音（「コンッ」）
   */
  public playTableBounce(impactSpeed: number, isEdge = false): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const intensity = Math.min(Math.max(impactSpeed / 9, 0.25), 1.3);

    // 減衰サイン波（850Hz〜1200Hz）
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    const baseFreq = isEdge ? 1480 : 920 + intensity * 240;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.58, now + 0.042);

    oscGain.gain.setValueAtTime(0.24 * intensity, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.052);

    osc.connect(oscGain);
    oscGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);

    // 高Q値バンドパスノイズのクリック成分
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(isEdge ? 2900 : 2100, now);
    bp.Q.setValueAtTime(6.0, now);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.22 * intensity, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);

    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.03);
  }

  /**
   * ラケット打球音（「パコンッ」）
   */
  public playRacketHit(judgment: Exclude<HitJudgment, 'MISS'>, speed: number): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const intensity = Math.min(Math.max(speed / 16, 0.45), 1.25);
    const isPerfect = judgment === 'PERFECT';

    // 木材共鳴帯域 (450Hz)
    const woodOsc = ctx.createOscillator();
    const woodGain = ctx.createGain();
    woodOsc.type = 'sine';
    woodOsc.frequency.setValueAtTime(isPerfect ? 490 : 440, now);
    woodOsc.frequency.exponentialRampToValueAtTime(210, now + 0.065);
    woodGain.gain.setValueAtTime((isPerfect ? 0.36 : 0.25) * intensity, now);
    woodGain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    woodOsc.connect(woodGain);
    woodGain.connect(ctx.destination);
    woodOsc.start(now);
    woodOsc.stop(now + 0.075);

    // ラバー弾き音 (1800Hz 付近)
    const rubberOsc = ctx.createOscillator();
    const rubberGain = ctx.createGain();
    rubberOsc.type = 'triangle';
    rubberOsc.frequency.setValueAtTime(isPerfect ? 2050 : 1750, now);
    rubberOsc.frequency.exponentialRampToValueAtTime(860, now + 0.038);
    rubberGain.gain.setValueAtTime((isPerfect ? 0.28 : 0.18) * intensity, now);
    rubberGain.gain.exponentialRampToValueAtTime(0.001, now + 0.042);
    rubberOsc.connect(rubberGain);
    rubberGain.connect(ctx.destination);
    rubberOsc.start(now);
    rubberOsc.stop(now + 0.045);

    // PERFECT 時はサブベース (120Hz) + 高次倍音で快感を強調
    if (isPerfect) {
      const subOsc = ctx.createOscillator();
      const subGain = ctx.createGain();
      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(125, now);
      subOsc.frequency.exponentialRampToValueAtTime(52, now + 0.11);
      subGain.gain.setValueAtTime(0.38, now);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      subOsc.connect(subGain);
      subGain.connect(ctx.destination);
      subOsc.start(now);
      subOsc.stop(now + 0.13);

      const chimeOsc = ctx.createOscillator();
      const chimeGain = ctx.createGain();
      chimeOsc.type = 'sine';
      chimeOsc.frequency.setValueAtTime(3400, now);
      chimeOsc.frequency.exponentialRampToValueAtTime(2400, now + 0.09);
      chimeGain.gain.setValueAtTime(0.11, now);
      chimeGain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      chimeOsc.connect(chimeGain);
      chimeGain.connect(ctx.destination);
      chimeOsc.start(now);
      chimeOsc.stop(now + 0.1);
    }

    // パチンという高域スナップノイズ
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(isPerfect ? 2800 : 2200, now);
    hp.Q.setValueAtTime(2.5, now);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime((isPerfect ? 0.25 : 0.15) * intensity, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
    noise.connect(hp);
    hp.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.03);
  }

  /**
   * スイング風切り音
   */
  public playSwingWhoosh(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const lpf = ctx.createBiquadFilter();
    lpf.type = 'bandpass';
    lpf.Q.setValueAtTime(1.4, now);
    lpf.frequency.setValueAtTime(260, now);
    lpf.frequency.exponentialRampToValueAtTime(1400, now + 0.055);
    lpf.frequency.exponentialRampToValueAtTime(320, now + 0.13);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.12, now + 0.035);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    noise.connect(lpf);
    lpf.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.15);
  }

  /**
   * ネット接触音
   */
  public playNetHit(isCord: boolean): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isCord ? 340 : 185, now);
    osc.frequency.exponentialRampToValueAtTime(90, now + 0.08);
    gain.gain.setValueAtTime(isCord ? 0.18 : 0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  /**
   * サーブトス合図音
   */
  public playTossCue(): void {
    const ctx = this.ensureReady();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.08);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  /**
   * ポイント決着時の歓声＋スコアコールジングル
   */
  public playPointScore(won: boolean): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;

    // 歓声（バンドパスノイズのフェード）
    if (won) {
      const crowd = ctx.createBufferSource();
      crowd.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(950, now);
      bp.Q.setValueAtTime(0.7, now);

      const cGain = ctx.createGain();
      cGain.gain.setValueAtTime(0.001, now);
      cGain.gain.linearRampToValueAtTime(0.085, now + 0.14);
      cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.85);

      crowd.connect(bp);
      bp.connect(cGain);
      cGain.connect(ctx.destination);
      crowd.start(now);
      crowd.stop(now + 0.9);
    }

    // スコアジングル
    const notes = won ? [523.25, 659.25, 783.99] : [392.0, 329.63];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.07;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      g.gain.setValueAtTime(0.09, start);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.22);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.24);
    });
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
