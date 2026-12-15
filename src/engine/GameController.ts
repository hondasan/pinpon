import {
  BallState,
  PhysicsEvent,
  stepBallPhysics,
} from '../physics/ballPhysics';
import {
  GOOD_WINDOW,
  PHYSICS_DT,
  SERVE_GOOD_WINDOW,
  SWING_COOLDOWN,
  TABLE_HALF_LENGTH,
  TABLE_HALF_WIDTH,
} from '../physics/constants';
import {
  determineRacketSide,
  evaluateTiming,
  IncomingPrediction,
  predictIncomingBall,
  predictServeToss,
  ServeTossPrediction,
} from '../physics/timingJudge';
import { solveReturnShot, solveServeShot } from '../physics/trajectorySolver';
import { P2PManager } from '../network/P2PManager';
import { SyncController } from '../network/SyncController';
import { SceneManager } from '../render/SceneManager';
import type {
  CpuDifficulty,
  GameMode,
  GameSettings,
  HitJudgment,
  HudSnapshot,
  MatchPhase,
  MatchStats,
  PlayerSide,
  PointReason,
  PopupEvent,
  PopupVariant,
  RematchState,
  ShotType,
  TimingMeterState,
} from '../types/game';
import type { ConnectionState, NetworkPacket } from '../types/network';
import { AudioEngine } from './AudioEngine';
import { CpuAi } from './CpuAi';

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export class GameController {
  private readonly sceneMgr: SceneManager;
  private readonly audio: AudioEngine;
  private readonly cpuAi = new CpuAi();
  public readonly p2p = new P2PManager();
  private readonly sync = new SyncController();

  private rafId: number | null = null;
  private lastFrameTime = 0;
  private physicsAccumulator = 0;
  private simTime = 0;

  private mode: GameMode = 'DEMO';
  private phase: MatchPhase = 'LOBBY';
  private localSide: PlayerSide = 1;
  private cpuDifficulty: CpuDifficulty = 'NORMAL';
  private gamesToWin = 1;
  private isPaused = false;

  private score: [number, number] = [0, 0];
  private games: [number, number] = [0, 0];
  private initialServer: PlayerSide = 1;
  private server: PlayerSide = 1;
  private matchWinner: PlayerSide | null = null;
  private lastScorer: PlayerSide | null = null;
  private scorePulseSeq = 0;
  private lastPointWinner: PlayerSide | null = null;
  private lastPointReason: PointReason | null = null;
  private rematchState: RematchState = 'NONE';

  private rallyId = 0;
  private hitSeq = 0;
  private rallyCount = 0;
  private hasSwungOnce = false;
  private pointOverTimer = 0;
  private serveReadyTimer = 0;

  // オンライン READY ハンドシェイク & レシーバー猶予待機
  private readyConfirmed = true;
  private remoteReadyReceived = false;
  private readyRetryTimer = 0;
  private readyRetryCount = 0;
  private remoteGraceTimer: number | null = null;
  private pendingGraceWinner: PlayerSide | null = null;
  private pendingGraceReason: PointReason | null = null;

  private stats: MatchStats = {
    maxRally: 0,
    maxSpeedKmh: 0,
    totalHits: 0,
    perfectHits: 0,
  };

  private settings: GameSettings = {
    soundEnabled: true,
    showTimingRing: true,
    quality: 'HIGH',
  };

  private ball: BallState = {
    pos: [0, 0.3, 0],
    vel: [0, 0, 0],
    omega: [0, 0, 0],
    active: false,
  };

  // 物理・ルール追跡状態
  private lastStriker: PlayerSide = 1;
  private incomingShotType: ShotType | null = null;
  private bouncesSinceHit = 0;
  private serveOwnBounce = false;
  private serveTouchedNetCord = false;
  private swingCooldown = 0;
  private incomingPred: IncomingPrediction | null = null;
  private serveTossPred: ServeTossPrediction | null = null;
  private lastMeterVisible = false;

  private popupIdSeq = 0;
  private hudListeners = new Set<(hud: HudSnapshot) => void>();
  private popupListeners = new Set<(popup: PopupEvent) => void>();
  private connListeners = new Set<
    (state: ConnectionState, message?: string) => void
  >();
  private timingMeterListeners = new Set<(state: TimingMeterState) => void>();

  private unsubP2P: (() => void)[] = [];

  constructor(container: HTMLElement) {
    this.sceneMgr = new SceneManager(container);
    this.audio = new AudioEngine();

    let prevConnState: ConnectionState = 'IDLE';
    this.unsubP2P.push(
      this.p2p.onPacket((pkt) => this.handleNetworkPacket(pkt)),
      this.p2p.onStateChange((state, msg) => {
        const wasReconnecting = prevConnState === 'RECONNECTING';
        prevConnState = state;
        for (const cb of this.connListeners) cb(state, msg);
        if (this.mode === 'ONLINE') {
          if (state === 'RECONNECTING') {
            this.emitPopup('RECONNECTING', '再接続中...', 'INFO');
          } else if (state === 'CONNECTED' && wasReconnecting) {
            this.emitPopup('CONNECTED', '回線が復帰しました', 'INFO');
          } else if (state === 'DISCONNECTED') {
            this.emitPopup('DISCONNECTED', '接続が切断されました', 'MISS');
          }
          this.emitHud();
        }
      }),
      this.p2p.onPingUpdate(() => {
        if (this.mode === 'ONLINE') {
          this.emitHud();
        }
      }),
    );

    this.startDemoMode();
    this.startLoop();
  }

  // --- 購読 ---
  public onHudUpdate(cb: (hud: HudSnapshot) => void): () => void {
    this.hudListeners.add(cb);
    cb(this.getHudSnapshot());
    return () => this.hudListeners.delete(cb);
  }

  public onPopup(cb: (popup: PopupEvent) => void): () => void {
    this.popupListeners.add(cb);
    return () => this.popupListeners.delete(cb);
  }

  public onConnectionUpdate(
    cb: (state: ConnectionState, message?: string) => void,
  ): () => void {
    this.connListeners.add(cb);
    return () => this.connListeners.delete(cb);
  }

  public onTimingMeter(cb: (state: TimingMeterState) => void): () => void {
    this.timingMeterListeners.add(cb);
    return () => this.timingMeterListeners.delete(cb);
  }

  public getSettings(): GameSettings {
    return { ...this.settings };
  }

  public updateSettings(partial: Partial<GameSettings>): void {
    this.settings = { ...this.settings, ...partial };
    this.audio.setEnabled(this.settings.soundEnabled);
    this.sceneMgr.vfx.setShowTimingRing(this.settings.showTimingRing);
    this.sceneMgr.setQuality(this.settings.quality);
    this.emitHud();
  }

  public setPaused(paused: boolean): void {
    if (this.mode === 'CPU') {
      this.isPaused = paused;
      this.emitHud();
    }
  }

  // --- モード開始・遷移 ---
  public startDemoMode(): void {
    this.p2p.destroy();
    this.sync.reset();
    this.mode = 'DEMO';
    this.localSide = 1;
    this.isPaused = false;
    this.readyConfirmed = true;
    this.clearGraceTimer();
    this.cpuAi.setMode('DEMO');
    this.sceneMgr.setPerspective(1);
    this.resetMatchState(1);
    this.phase = 'LOBBY';
    this.startServeReady();
    this.emitHud();
  }

  public startCpuMatch(difficulty: CpuDifficulty, gamesToWin: number): void {
    this.audio.unlock();
    this.p2p.destroy();
    this.sync.reset();
    this.mode = 'CPU';
    this.localSide = 1;
    this.cpuDifficulty = difficulty;
    this.cpuAi.setMode(difficulty);
    this.isPaused = false;
    this.readyConfirmed = true;
    this.clearGraceTimer();
    this.sceneMgr.setPerspective(1);
    this.resetMatchState(gamesToWin);
    this.startServeReady();
    this.emitHud();
  }

  public async hostOnlineRoom(): Promise<string> {
    this.audio.unlock();
    const code = await this.p2p.createRoom();
    return code;
  }

  public async joinOnlineRoom(code: string): Promise<void> {
    this.audio.unlock();
    await this.p2p.joinRoom(code);
  }

  public startOnlineMatch(localSide: PlayerSide, gamesToWin: number): void {
    this.audio.unlock();
    this.sync.reset();
    this.mode = 'ONLINE';
    this.localSide = localSide;
    this.isPaused = false;
    this.clearGraceTimer();
    this.sceneMgr.setPerspective(localSide);
    this.resetMatchState(gamesToWin);

    this.readyConfirmed = false;
    this.remoteReadyReceived = false;
    this.readyRetryCount = 0;
    this.readyRetryTimer = 0.25;
    this.phase = 'SERVE_READY';
    this.serveReadyTimer = 999;
    this.ball.active = false;
    this.sceneMgr.vfx.clearTrail();

    this.p2p.send({
      type: 'READY',
      role: localSide === 1 ? 'HOST' : 'GUEST',
    });

    this.emitHud();
  }

  private confirmAndStartOnlinePlay(): void {
    if (this.readyConfirmed) return;
    this.readyConfirmed = true;
    this.p2p.send({
      type: 'MATCH_START',
      gamesToWin: this.gamesToWin,
      server: this.server,
    });
    this.startServeReady();
  }

  public returnToLobby(): void {
    if (this.mode === 'ONLINE') {
      this.p2p.send({ type: 'LEAVE' });
    }
    this.startDemoMode();
  }

  public requestRematch(): void {
    if (this.mode === 'CPU') {
      this.startCpuMatch(this.cpuDifficulty, this.gamesToWin);
      return;
    }
    if (this.mode !== 'ONLINE') return;

    if (this.rematchState === 'REQUESTED_BY_OPPONENT') {
      this.rematchState = 'ACCEPTED';
      this.p2p.send({ type: 'REMATCH', action: 'ACCEPT' });
      this.startOnlineMatch(this.localSide, this.gamesToWin);
    } else if (this.rematchState === 'NONE') {
      this.rematchState = 'REQUESTED_BY_ME';
      this.p2p.send({ type: 'REMATCH', action: 'REQUEST' });
      this.emitHud();
    }
  }

  private clearGraceTimer(): void {
    this.remoteGraceTimer = null;
    this.pendingGraceWinner = null;
    this.pendingGraceReason = null;
  }

  private resetMatchState(gamesToWin: number): void {
    this.gamesToWin = gamesToWin;
    this.score = [0, 0];
    this.games = [0, 0];
    this.initialServer = 1;
    this.server = 1;
    this.matchWinner = null;
    this.lastScorer = null;
    this.scorePulseSeq = 0;
    this.lastPointWinner = null;
    this.lastPointReason = null;
    this.rematchState = 'NONE';
    this.rallyId = 0;
    this.hitSeq = 0;
    this.rallyCount = 0;
    this.swingCooldown = 0;
    this.incomingShotType = null;
    this.stats = {
      maxRally: 0,
      maxSpeedKmh: 0,
      totalHits: 0,
      perfectHits: 0,
    };
  }

  private startServeReady(): void {
    this.phase = 'SERVE_READY';
    this.serveReadyTimer = this.mode === 'DEMO' ? 0.30 : 0.42;
    this.rallyCount = 0;
    this.hitSeq = 0;
    this.bouncesSinceHit = 0;
    this.serveOwnBounce = false;
    this.serveTouchedNetCord = false;
    this.incomingPred = null;
    this.serveTossPred = null;
    this.incomingShotType = null;
    this.clearGraceTimer();
    this.ball.active = false;
    this.sceneMgr.vfx.clearTrail();
    this.sceneMgr.hostRacket.resetHome();
    this.sceneMgr.guestRacket.resetHome();
    this.cpuAi.resetPlan();
    this.emitHud();
  }

  private launchServeToss(): void {
    this.rallyId++;
    this.hitSeq = 0;
    this.phase = 'SERVE_TOSS';
    const x = this.server * 0.24;
    const z = this.server * (TABLE_HALF_LENGTH - 0.06);
    this.ball = {
      pos: [x, 0.14, z],
      vel: [0, 2.25, 0],
      omega: [0, 0, 0],
      active: true,
    };
    this.lastStriker = this.server;
    this.serveTossPred = predictServeToss(this.ball, this.simTime);
    this.sceneMgr.getRacket(this.server).setTarget(
      [x, this.serveTossPred.idealPos[1], this.server * 1.44],
      'FOREHAND',
    );
    this.sceneMgr.vfx.clearTrail();
    this.audio.playTossCue();

    if (this.mode === 'ONLINE' && this.server === this.localSide) {
      this.p2p.send({
        type: 'SERVE_TOSS',
        rallyId: this.rallyId,
        timestamp: performance.now(),
        pos: [...this.ball.pos],
        vel: [...this.ball.vel],
      });
    }

    if (this.isCpuSide(this.server)) {
      this.cpuAi.planShot(
        `serve-${this.rallyId}`,
        this.serveTossPred.idealTime,
        null,
        true,
      );
    }
    this.emitHud();
  }

  private isCpuSide(side: PlayerSide): boolean {
    if (this.mode === 'DEMO') return true;
    if (this.mode === 'CPU') return side !== this.localSide;
    return false;
  }

  // --- プレイヤーワンアクション入力 ---
  public triggerSwing(): void {
    this.audio.unlock();
    if (this.mode === 'DEMO' || this.isPaused) return;
    if (this.phase !== 'SERVE_TOSS' && this.phase !== 'RALLY') return;
    if (this.swingCooldown > 0) return;

    const isServeToss = this.phase === 'SERVE_TOSS';
    if (isServeToss && this.server !== this.localSide) return;
    if (!isServeToss && this.lastStriker === this.localSide) return;

    this.hasSwungOnce = true;
    this.swingCooldown = SWING_COOLDOWN;

    this.executeSwing(this.localSide, isServeToss);
  }

  private executeSwing(
    side: PlayerSide,
    isServeToss: boolean,
    forceMiss = false,
  ): void {
    const racket = this.sceneMgr.getRacket(side);
    const racketSide = determineRacketSide(this.ball.pos[0], side);

    if (forceMiss) {
      racket.triggerSwing(racketSide, 'MISS');
      this.audio.playSwingWhoosh();
      return;
    }

    if (isServeToss) {
      const pred = this.serveTossPred ?? predictServeToss(this.ball, this.simTime);
      const { judgment, dtHit } = evaluateTiming(
        this.simTime,
        pred.idealTime,
        true,
      );

      if (judgment === 'MISS') {
        racket.triggerSwing(racketSide, 'MISS');
        this.audio.playSwingWhoosh();
        if (side === this.localSide) {
          this.emitPopup('MISS', undefined, 'MISS');
        }
        return;
      }

      const solved = solveServeShot({
        pos: [...this.ball.pos],
        strikerSide: side,
        judgment,
        seed: this.rallyId * 7.3 + dtHit * 100,
      });

      this.applyHit(
        side,
        judgment,
        solved.shotType,
        solved.vel,
        solved.omega,
        racketSide,
        true,
      );
      return;
    }

    // ラリー中の返球：自コートにバウンド済みかつ打てる距離内のみ成立
    if (!this.ball.active || this.bouncesSinceHit < 1) {
      racket.triggerSwing(racketSide, 'MISS');
      this.audio.playSwingWhoosh();
      if (side === this.localSide) {
        this.emitPopup('MISS', undefined, 'MISS');
        if (this.mode === 'ONLINE') {
          this.p2p.send({
            type: 'SWING_MISS',
            rallyId: this.rallyId,
            racketSide,
          });
        }
      }
      return;
    }

    const pred =
      this.incomingPred ?? predictIncomingBall(this.ball, this.simTime, side);
    const { judgment, dtHit } = evaluateTiming(
      this.simTime,
      pred.idealTime,
      false,
    );

    const distToBall = Math.hypot(
      this.ball.pos[0] - pred.idealPos[0],
      this.ball.pos[1] - pred.idealPos[1],
      this.ball.pos[2] - pred.idealPos[2],
    );

    if (judgment === 'MISS' || distToBall > 0.95) {
      racket.triggerSwing(racketSide, 'MISS');
      this.audio.playSwingWhoosh();
      if (side === this.localSide) {
        this.emitPopup('MISS', undefined, 'MISS');
        if (this.mode === 'ONLINE') {
          this.p2p.send({
            type: 'SWING_MISS',
            rallyId: this.rallyId,
            racketSide,
          });
        }
      }
      return;
    }

    const solved = solveReturnShot({
      pos: [...this.ball.pos],
      incomingOmega: [...this.ball.omega],
      strikerSide: side,
      judgment,
      rallyCount: this.rallyCount,
      racketSide,
      timingOffset: dtHit,
      seed: this.rallyId * 13.7 + this.hitSeq * 5.9,
    });

    this.applyHit(
      side,
      judgment,
      solved.shotType,
      solved.vel,
      solved.omega,
      racketSide,
      false,
    );
  }

  private applyHit(
    side: PlayerSide,
    judgment: Exclude<HitJudgment, 'MISS'>,
    shotType: ShotType,
    vel: [number, number, number],
    omega: [number, number, number],
    racketSide: 'FOREHAND' | 'BACKHAND',
    isServe: boolean,
  ): void {
    this.clearGraceTimer();
    this.hitSeq++;
    if (!isServe) {
      this.rallyCount++;
    }
    this.lastStriker = side;
    this.bouncesSinceHit = 0;
    this.serveOwnBounce = false;
    this.serveTouchedNetCord = false;
    this.phase = isServe ? 'SERVE_FLIGHT' : 'RALLY';
    this.incomingShotType = side !== this.localSide ? shotType : null;

    this.ball.vel = vel;
    this.ball.omega = omega;
    this.ball.active = true;

    const speedKmh = Math.round(Math.hypot(vel[0], vel[1], vel[2]) * 3.6);
    if (this.mode !== 'DEMO') {
      if (this.rallyCount > this.stats.maxRally) {
        this.stats.maxRally = this.rallyCount;
      }
      if (speedKmh > this.stats.maxSpeedKmh) {
        this.stats.maxSpeedKmh = speedKmh;
      }
      if (side === this.localSide) {
        this.stats.totalHits++;
        if (judgment === 'PERFECT') {
          this.stats.perfectHits++;
        }
      }
    }

    // ビジュアル＆オーディオ演出
    const racket = this.sceneMgr.getRacket(side);
    racket.setTarget(this.ball.pos, racketSide);
    racket.triggerSwing(racketSide, judgment);

    this.sceneMgr.vfx.setShotStyle(shotType);
    this.sceneMgr.vfx.spawnHitEffect(this.ball.pos, shotType);
    this.audio.playRacketHit(judgment, speedKmh / 3.6);

    if (this.mode !== 'DEMO' && side === this.localSide) {
      const badgeText = isServe
        ? shotType === 'DRIVE'
          ? 'LONG DRIVE'
          : shotType === 'CROSS_TOP'
            ? 'CROSS SERVE'
            : shotType === 'SLICE'
              ? 'SHORT SLICE'
              : 'SERVE'
        : shotType === 'DRIVE'
          ? 'DRIVE'
          : shotType === 'CROSS_TOP'
            ? 'CROSS TOP'
            : shotType === 'SLICE'
              ? 'SLICE'
              : 'GOOD';

      const variant: PopupVariant =
        shotType === 'DRIVE'
          ? 'PERFECT'
          : shotType === 'CROSS_TOP'
            ? 'EARLY'
            : shotType === 'SLICE'
              ? 'SLICE'
              : 'GOOD';

      const sub = shotType === 'DRIVE' ? `${speedKmh} km/h` : undefined;
      this.emitPopup(badgeText, sub, variant);
    }

    // 受け手側の予測・AIスケジュール
    const receiver: PlayerSide = side === 1 ? -1 : 1;
    this.incomingPred = predictIncomingBall(this.ball, this.simTime, receiver);
    if (this.incomingPred.willBounceOnCourt) {
      this.sceneMgr
        .getRacket(receiver)
        .setTarget(this.incomingPred.idealPos, this.incomingPred.racketSide);
      if (this.isCpuSide(receiver)) {
        this.cpuAi.planShot(
          `hit-${this.rallyId}-${this.hitSeq}`,
          this.incomingPred.idealTime,
          judgment,
          false,
        );
      }
    }

    // P2P 送信
    if (this.mode === 'ONLINE' && side === this.localSide) {
      this.p2p.send({
        type: 'HIT',
        rallyId: this.rallyId,
        hitSeq: this.hitSeq,
        timestamp: performance.now(),
        sentEpochMs: Date.now(),
        pos: [...this.ball.pos],
        vel: [...this.ball.vel],
        omega: [...this.ball.omega],
        judgment,
        shotType,
        racketSide,
        isServe,
      });
    }

    this.emitHud();
  }

  // --- ネットワーク受信 ---
  private handleNetworkPacket(pkt: NetworkPacket): void {
    if (pkt.type === 'READY') {
      this.remoteReadyReceived = true;
      if (this.mode === 'ONLINE' && this.localSide === 1 && !this.readyConfirmed) {
        this.confirmAndStartOnlinePlay();
      }
      return;
    }

    if (pkt.type === 'MATCH_START') {
      if (this.localSide === -1) {
        this.readyConfirmed = true;
        this.resetMatchState(pkt.gamesToWin);
        this.server = pkt.server;
        this.phase = 'SERVE_READY';
        this.emitHud();
      }
      return;
    }

    if (pkt.type === 'SERVE_TOSS') {
      if (this.mode !== 'ONLINE' || this.server === this.localSide) return;
      this.clearGraceTimer();
      this.readyConfirmed = true;
      this.rallyId = pkt.rallyId;
      this.hitSeq = 0;
      this.rallyCount = 0;
      this.phase = 'SERVE_TOSS';
      this.ball = {
        pos: [...pkt.pos],
        vel: [...pkt.vel],
        omega: [0, 0, 0],
        active: true,
      };
      this.lastStriker = this.server;
      this.incomingShotType = null;
      this.serveTossPred = predictServeToss(this.ball, this.simTime);
      this.sceneMgr.vfx.clearTrail();
      this.audio.playTossCue();
      this.sync.registerRemoteHit(this.p2p.rttMs, 0.25);
      this.emitHud();
      return;
    }

    if (pkt.type === 'HIT') {
      if (this.mode !== 'ONLINE' || pkt.rallyId < this.rallyId) return;
      this.clearGraceTimer();
      this.readyConfirmed = true;
      const remoteSide: PlayerSide = this.localSide === 1 ? -1 : 1;
      this.rallyId = pkt.rallyId;
      this.hitSeq = pkt.hitSeq - 1;
      this.ball.pos = [...pkt.pos];
      this.ball.vel = [...pkt.vel];
      this.ball.omega = [...pkt.omega];
      this.ball.active = true;

      // 自コート着弾時間を先読みし、バウンド前までに Time-Warp を 100% 消化する
      const predForWarp = predictIncomingBall(
        this.ball,
        this.simTime,
        this.localSide,
      );
      const timeUntilBounce =
        predForWarp.bounceTime !== null
          ? Math.max(predForWarp.bounceTime - this.simTime, 0.08)
          : 0.26;
      this.sync.registerRemoteHit(this.p2p.rttMs, timeUntilBounce);

      const shotType: ShotType =
        pkt.shotType ??
        (pkt.judgment === 'PERFECT'
          ? 'DRIVE'
          : pkt.judgment === 'EARLY'
            ? 'CROSS_TOP'
            : pkt.judgment === 'LATE'
              ? 'SLICE'
              : 'GOOD');

      this.applyHit(
        remoteSide,
        pkt.judgment,
        shotType,
        pkt.vel,
        pkt.omega,
        pkt.racketSide,
        pkt.isServe,
      );
      return;
    }

    if (pkt.type === 'SWING_MISS') {
      const remoteSide: PlayerSide = this.localSide === 1 ? -1 : 1;
      this.sceneMgr.getRacket(remoteSide).triggerSwing(pkt.racketSide, 'MISS');
      this.audio.playSwingWhoosh();
      return;
    }

    if (pkt.type === 'POINT_CLAIM') {
      if (
        this.mode === 'ONLINE' &&
        this.localSide === 1 &&
        pkt.rallyId === this.rallyId &&
        (this.phase === 'RALLY' ||
          this.phase === 'SERVE_FLIGHT' ||
          this.remoteGraceTimer !== null)
      ) {
        this.clearGraceTimer();
        this.resolvePoint(pkt.winner, pkt.reason);
      }
      return;
    }

    if (pkt.type === 'POINT_END') {
      if (this.mode !== 'ONLINE' || this.localSide !== -1) return;
      this.clearGraceTimer();
      this.applyAuthoritativePointEnd(pkt);
      return;
    }

    if (pkt.type === 'REMATCH') {
      if (pkt.action === 'REQUEST') {
        if (this.rematchState === 'REQUESTED_BY_ME') {
          this.rematchState = 'ACCEPTED';
          this.p2p.send({ type: 'REMATCH', action: 'ACCEPT' });
          this.startOnlineMatch(this.localSide, this.gamesToWin);
        } else {
          this.rematchState = 'REQUESTED_BY_OPPONENT';
          this.emitHud();
        }
      } else if (pkt.action === 'ACCEPT') {
        this.rematchState = 'ACCEPTED';
        this.startOnlineMatch(this.localSide, this.gamesToWin);
      }
      return;
    }

    if (pkt.type === 'LEAVE') {
      this.emitPopup('OPPONENT LEFT', '相手が退出しました', 'INFO');
      this.p2p.destroy();
      this.emitHud();
    }
  }

  private applyAuthoritativePointEnd(
    pkt: Extract<NetworkPacket, { type: 'POINT_END' }>,
  ): void {
    this.ball.active = false;
    this.score = [...pkt.score];
    this.games = [...pkt.games];
    this.server = pkt.nextServer;
    this.lastPointWinner = pkt.winner;
    this.lastPointReason = pkt.reason;
    this.matchWinner = pkt.matchWinner;

    if (pkt.winner !== null) {
      this.lastScorer = pkt.winner;
      this.scorePulseSeq++;
    }

    this.notifyPointResult(pkt.winner, pkt.reason);

    if (pkt.matchWinner !== null) {
      this.phase = 'MATCH_OVER';
    } else {
      this.phase = 'POINT_OVER';
      this.pointOverTimer = 0.85;
    }
    this.emitHud();
  }

  // --- 物理ループ & イベント処理 ---
  private startLoop(): void {
    this.lastFrameTime = performance.now();
    const tick = (now: number) => {
      this.rafId = requestAnimationFrame(tick);
      const rawDt = Math.min((now - this.lastFrameTime) / 1000, 0.05);
      this.lastFrameTime = now;
      this.updateFrame(rawDt);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private updateFrame(rawDt: number): void {
    if (this.isPaused) {
      this.sceneMgr.render();
      return;
    }

    // ヒットストップ（DRIVE時 35ms）
    const inHitStop = this.sceneMgr.vfx.consumeHitStop(rawDt);
    const dt = inHitStop ? rawDt * 0.12 : rawDt;

    if (this.swingCooldown > 0) {
      this.swingCooldown = Math.max(0, this.swingCooldown - dt);
    }

    // オンライン READY ハンドシェイクリトライ
    if (this.mode === 'ONLINE' && !this.readyConfirmed) {
      this.readyRetryTimer -= dt;
      if (this.readyRetryTimer <= 0) {
        this.readyRetryCount++;
        if (this.localSide === 1 && (this.remoteReadyReceived || this.readyRetryCount >= 6)) {
          this.confirmAndStartOnlinePlay();
        } else if (this.readyRetryCount < 8) {
          this.p2p.send({
            type: 'READY',
            role: this.localSide === 1 ? 'HOST' : 'GUEST',
          });
          this.readyRetryTimer = 0.35;
        }
      }
    }

    // レシーバー猶予タイマー消化
    if (this.remoteGraceTimer !== null) {
      this.remoteGraceTimer -= dt;
      if (this.remoteGraceTimer <= 0) {
        const w = this.pendingGraceWinner;
        const r = this.pendingGraceReason;
        this.clearGraceTimer();
        if (w !== null && r !== null) {
          this.resolvePoint(w, r);
        }
      }
    }

    // フェーズ進行
    if (this.phase === 'SERVE_READY' && this.readyConfirmed) {
      if (this.mode !== 'ONLINE' || this.server === this.localSide) {
        this.serveReadyTimer -= dt;
        if (this.serveReadyTimer <= 0) {
          this.launchServeToss();
        }
      }
    } else if (this.phase === 'POINT_OVER') {
      this.pointOverTimer -= dt;
      if (this.pointOverTimer <= 0) {
        this.startServeReady();
      }
    }

    // CPU / デモ AI の自動スイング
    if (this.phase === 'SERVE_TOSS' && this.isCpuSide(this.server)) {
      const decision = this.cpuAi.shouldSwingNow(this.simTime);
      if (decision.swing) {
        this.executeSwing(this.server, true, decision.forceMiss);
      }
    } else if (this.phase === 'RALLY') {
      const receiver: PlayerSide = this.lastStriker === 1 ? -1 : 1;
      if (this.isCpuSide(receiver)) {
        const decision = this.cpuAi.shouldSwingNow(this.simTime);
        if (decision.swing) {
          this.executeSwing(receiver, false, decision.forceMiss);
        }
      }
    }

    // 固定 480Hz 物理サブステップ（バウンド前完了 Time-Warp 適用）
    const isBallApproachingLocal =
      this.mode === 'ONLINE' &&
      this.ball.active &&
      this.lastStriker !== this.localSide;
    const effectiveDt = this.sync.advanceFrameTime(dt, isBallApproachingLocal);

    this.physicsAccumulator += effectiveDt;
    while (this.physicsAccumulator >= PHYSICS_DT) {
      if (this.ball.active) {
        const events = stepBallPhysics(this.ball, PHYSICS_DT, this.simTime);
        this.handlePhysicsEvents(events);
        this.checkOutOfBounds();
      }
      this.simTime += PHYSICS_DT;
      this.physicsAccumulator -= PHYSICS_DT;
    }

    // トレイル更新
    if (this.ball.active && (this.phase === 'RALLY' || this.phase === 'SERVE_FLIGHT')) {
      this.sceneMgr.vfx.pushTrailPoint(this.ball.pos);
    }

    // タイミングリング & タイミングバー更新（ノン・リアクト 60fps）
    this.updateTimingAssistUI();

    // 3D オブジェクト・カメラ更新
    this.sceneMgr.arena.updateBall(
      this.ball.pos,
      this.ball.omega,
      this.ball.active,
      dt,
    );
    this.sceneMgr.arena.updateNet(dt);
    this.sceneMgr.hostRacket.update(dt);
    this.sceneMgr.guestRacket.update(dt);

    const shakeOffset = this.sceneMgr.vfx.update(dt, this.sceneMgr.camera);
    const ballSpeed = Math.hypot(
      this.ball.vel[0],
      this.ball.vel[1],
      this.ball.vel[2],
    );
    this.sceneMgr.updateCamera(
      dt,
      this.ball.pos[0],
      ballSpeed,
      shakeOffset,
      this.mode === 'DEMO',
    );
    this.sceneMgr.render();
  }

  private updateTimingAssistUI(): void {
    const highPingAssist =
      this.mode === 'ONLINE' &&
      this.p2p.rttMs !== null &&
      this.p2p.rttMs >= 130;

    if (this.mode === 'DEMO' || this.isPaused) {
      this.sceneMgr.vfx.updateTimingRing(false, [0, 0, 0], 1, this.sceneMgr.camera);
      this.emitTimingMeter({
        visible: false,
        normalizedPos: 0,
        isServe: false,
        incomingShot: null,
        highPingAssist: false,
      });
      return;
    }

    if (this.phase === 'SERVE_TOSS' && this.server === this.localSide && this.serveTossPred) {
      const timeUntilIdeal = this.serveTossPred.idealTime - this.simTime;
      this.sceneMgr.vfx.updateTimingRing(
        true,
        this.serveTossPred.idealPos,
        timeUntilIdeal,
        this.sceneMgr.camera,
      );
      const norm = clamp(-timeUntilIdeal / SERVE_GOOD_WINDOW, -1.1, 1.1);
      this.emitTimingMeter({
        visible: true,
        normalizedPos: norm,
        isServe: true,
        incomingShot: null,
        highPingAssist,
      });
      return;
    }

    if (
      this.phase === 'RALLY' &&
      this.lastStriker !== this.localSide &&
      this.incomingPred &&
      this.incomingPred.willBounceOnCourt
    ) {
      const timeUntilIdeal = this.incomingPred.idealTime - this.simTime;
      this.sceneMgr.vfx.updateTimingRing(
        true,
        this.incomingPred.idealPos,
        timeUntilIdeal,
        this.sceneMgr.camera,
      );
      const visible = timeUntilIdeal <= 0.55 && timeUntilIdeal >= -0.22;
      const norm = clamp(-timeUntilIdeal / GOOD_WINDOW, -1.1, 1.1);
      this.emitTimingMeter({
        visible,
        normalizedPos: norm,
        isServe: false,
        incomingShot: this.incomingShotType,
        highPingAssist,
      });
      return;
    }

    this.sceneMgr.vfx.updateTimingRing(false, [0, 0, 0], 1, this.sceneMgr.camera);
    this.emitTimingMeter({
      visible: false,
      normalizedPos: 0,
      isServe: false,
      incomingShot: null,
      highPingAssist: false,
    });
  }

  private emitTimingMeter(state: TimingMeterState): void {
    if (!state.visible && !this.lastMeterVisible) {
      return;
    }
    this.lastMeterVisible = state.visible;
    for (const cb of this.timingMeterListeners) {
      cb(state);
    }
  }

  private handlePhysicsEvents(events: PhysicsEvent[]): void {
    for (const ev of events) {
      if (!this.ball.active) break;

      if (ev.type === 'NET_CORD') {
        this.audio.playNetHit(true);
        this.sceneMgr.arena.triggerNetRipple(ev.pos[0], 0.035);
        if (this.phase === 'SERVE_FLIGHT') {
          this.serveTouchedNetCord = true;
        } else if (this.mode !== 'DEMO') {
          this.emitPopup('NET IN!', undefined, 'NET');
        }
        continue;
      }

      if (ev.type === 'NET_MESH') {
        this.audio.playNetHit(false);
        this.sceneMgr.arena.triggerNetRipple(ev.pos[0], 0.045);
        const winner: PlayerSide = this.lastStriker === 1 ? -1 : 1;
        this.resolvePoint(
          winner,
          this.phase === 'SERVE_FLIGHT' ? 'SERVE_FAULT' : 'NET',
        );
        return;
      }

      if (ev.type === 'TABLE_BOUNCE') {
        this.audio.playTableBounce(ev.impactSpeed, ev.isEdge);
        this.sceneMgr.vfx.spawnBounceRipple(ev.pos, ev.isEdge);
        if (ev.isEdge && this.mode !== 'DEMO') {
          this.emitPopup('EDGE!', undefined, 'EDGE');
        }

        if (this.phase === 'SERVE_TOSS') {
          this.retryServeToss();
          return;
        }

        if (this.phase === 'SERVE_FLIGHT') {
          if (!this.serveOwnBounce) {
            if (ev.courtSide === this.server) {
              this.serveOwnBounce = true;
            } else {
              const winner: PlayerSide = this.server === 1 ? -1 : 1;
              this.resolvePoint(winner, 'SERVE_FAULT');
              return;
            }
          } else {
            if (ev.courtSide === this.server) {
              const winner: PlayerSide = this.server === 1 ? -1 : 1;
              this.resolvePoint(winner, 'SERVE_FAULT');
              return;
            }
            if (this.serveTouchedNetCord) {
              this.resolvePoint(null, 'LET');
              return;
            }
            // サーブ正常着弾 → ラリー移行
            this.phase = 'RALLY';
            this.bouncesSinceHit = 1;
            const receiver: PlayerSide = this.server === 1 ? -1 : 1;
            this.incomingPred = predictIncomingBall(
              this.ball,
              this.simTime,
              receiver,
            );
            if (this.incomingPred.willBounceOnCourt) {
              this.sceneMgr
                .getRacket(receiver)
                .setTarget(
                  this.incomingPred.idealPos,
                  this.incomingPred.racketSide,
                );
            }
          }
          continue;
        }

        if (this.phase === 'RALLY') {
          if (this.bouncesSinceHit === 0) {
            if (ev.courtSide === this.lastStriker) {
              const winner: PlayerSide = this.lastStriker === 1 ? -1 : 1;
              this.resolvePoint(winner, 'SELF_BOUNCE');
              return;
            }
            this.bouncesSinceHit = 1;
          } else {
            // 相手コートで 2 バウンド目
            this.handleReceiverMissOrGrace(this.lastStriker, 'DOUBLE_BOUNCE');
            return;
          }
        }
        continue;
      }

      if (ev.type === 'FLOOR_BOUNCE') {
        if (this.phase === 'SERVE_TOSS') {
          this.retryServeToss();
          return;
        }
        if (this.phase === 'SERVE_FLIGHT') {
          const winner: PlayerSide = this.server === 1 ? -1 : 1;
          this.resolvePoint(winner, 'SERVE_FAULT');
          return;
        }
        if (this.phase === 'RALLY') {
          if (this.bouncesSinceHit === 0) {
            const winner: PlayerSide = this.lastStriker === 1 ? -1 : 1;
            this.resolvePoint(winner, 'OUT');
          } else {
            this.handleReceiverMissOrGrace(this.lastStriker, 'WINNER');
          }
          return;
        }
      }
    }
  }

  private checkOutOfBounds(): void {
    const [x, , z] = this.ball.pos;
    if (Math.abs(x) > TABLE_HALF_WIDTH + 2.6 || Math.abs(z) > TABLE_HALF_LENGTH + 2.8) {
      if (this.phase === 'SERVE_FLIGHT') {
        const winner: PlayerSide = this.server === 1 ? -1 : 1;
        this.resolvePoint(winner, 'SERVE_FAULT');
      } else if (this.phase === 'RALLY') {
        if (this.bouncesSinceHit === 0) {
          const winner: PlayerSide = this.lastStriker === 1 ? -1 : 1;
          this.resolvePoint(winner, 'OUT');
        } else {
          this.handleReceiverMissOrGrace(this.lastStriker, 'WINNER');
        }
      }
    }
  }

  /**
   * オンライン時：打った側（相手がレシーバー）は即失点確定せず猶予待機して打ち返しを優先する
   */
  private handleReceiverMissOrGrace(winner: PlayerSide, reason: PointReason): void {
    if (this.mode === 'ONLINE' && this.lastStriker === this.localSide) {
      this.ball.active = false;
      this.pendingGraceWinner = winner;
      this.pendingGraceReason = reason;
      this.remoteGraceTimer = clamp(
        (this.p2p.rttMs ?? 80) / 1000 + 0.32,
        0.35,
        0.65,
      );
      return;
    }
    this.resolvePoint(winner, reason);
  }

  private retryServeToss(): void {
    this.ball.active = false;
    if (this.mode !== 'DEMO' && this.server === this.localSide) {
      this.emitPopup('RE-TOSS', 'タイミングに合わせてタップ', 'INFO');
    }
    this.phase = 'SERVE_READY';
    this.serveReadyTimer = 0.35;
  }

  private resolvePoint(winner: PlayerSide | null, reason: PointReason): void {
    this.ball.active = false;
    this.clearGraceTimer();

    // オンライン Guest 側は Host の権威判定を待つ
    if (this.mode === 'ONLINE' && this.localSide === -1) {
      if (winner !== null) {
        this.p2p.send({
          type: 'POINT_CLAIM',
          rallyId: this.rallyId,
          winner,
          reason,
        });
      }
      return;
    }

    if (this.mode === 'DEMO') {
      this.phase = 'POINT_OVER';
      this.pointOverTimer = 0.55;
      return;
    }

    // ITTF スコア・ゲーム・サーブ交代ルール適用
    if (winner !== null) {
      const idx = winner === 1 ? 0 : 1;
      this.score[idx]++;
      this.lastScorer = winner;
      this.scorePulseSeq++;

      const [sH, sG] = this.score;
      const gameWon =
        (sH >= 11 || sG >= 11) && Math.abs(sH - sG) >= 2;

      if (gameWon) {
        const gIdx = sH > sG ? 0 : 1;
        this.games[gIdx]++;
        if (this.games[gIdx] >= this.gamesToWin) {
          this.matchWinner = sH > sG ? 1 : -1;
        } else {
          this.score = [0, 0];
          this.initialServer = this.initialServer === 1 ? -1 : 1;
          this.server = this.initialServer;
        }
      } else {
        // 2ポイント交代（10-10以上デュース時は1ポイント交代）
        const totalPts = sH + sG;
        const deuce = sH >= 10 && sG >= 10;
        if (deuce) {
          this.server =
            totalPts % 2 === 0
              ? this.initialServer
              : this.initialServer === 1
                ? -1
                : 1;
        } else {
          const block = Math.floor(totalPts / 2);
          this.server =
            block % 2 === 0
              ? this.initialServer
              : this.initialServer === 1
                ? -1
                : 1;
        }
      }
    }

    this.lastPointWinner = winner;
    this.lastPointReason = reason;

    if (this.mode === 'ONLINE') {
      this.p2p.send({
        type: 'POINT_END',
        rallyId: this.rallyId,
        winner,
        reason,
        score: [...this.score],
        games: [...this.games],
        nextServer: this.server,
        matchWinner: this.matchWinner,
      });
    }

    this.notifyPointResult(winner, reason);

    if (this.matchWinner !== null) {
      this.phase = 'MATCH_OVER';
    } else {
      this.phase = 'POINT_OVER';
      this.pointOverTimer = 0.85;
    }
    this.emitHud();
  }

  /**
   * 超ミニマルなポイント決着通知：
   * 通常の 1 点決着では中央ポップアップを出さず、ルール判定（OUT/NET/LET/FAULT）のみ控えめに通知
   */
  private notifyPointResult(winner: PlayerSide | null, reason: PointReason): void {
    if (reason === 'LET' || winner === null) {
      this.emitPopup('LET', 'やり直し', 'NET');
      return;
    }

    const wonByLocal = winner === this.localSide;
    this.audio.playPointScore(wonByLocal);

    if (reason === 'OUT') {
      this.emitPopup('OUT', undefined, 'INFO');
    } else if (reason === 'NET') {
      this.emitPopup('NET', undefined, 'INFO');
    } else if (reason === 'SERVE_FAULT') {
      this.emitPopup('FAULT', undefined, 'INFO');
    }
  }

  // --- スナップショット・ポップアップ通知 ---
  public getHudSnapshot(): HudSnapshot {
    const [sH, sG] = this.score;
    const isDeuce = sH >= 10 && sG >= 10;
    const isMatchPoint =
      (sH >= 10 || sG >= 10) &&
      Math.abs(sH - sG) >= 1 &&
      (this.games[0] === this.gamesToWin - 1 ||
        this.games[1] === this.gamesToWin - 1);

    const canLocalSwing =
      !this.isPaused &&
      this.mode !== 'DEMO' &&
      ((this.phase === 'SERVE_TOSS' && this.server === this.localSide) ||
        (this.phase === 'RALLY' &&
          this.lastStriker !== this.localSide &&
          this.bouncesSinceHit >= 1));

    return {
      phase: this.phase,
      mode: this.mode,
      localSide: this.localSide,
      score: [...this.score],
      games: [...this.games],
      gamesToWin: this.gamesToWin,
      server: this.server,
      rallyCount: this.rallyCount,
      isDeuce,
      isMatchPoint,
      pingMs: this.p2p.rttMs,
      networkQuality: this.p2p.networkQuality,
      activeTransport: this.p2p.activeTransport,
      isConnected: this.p2p.state === 'CONNECTED',
      isReconnecting: this.p2p.state === 'RECONNECTING',
      isPaused: this.isPaused,
      canLocalSwing,
      hasSwungOnce: this.hasSwungOnce,
      stats: { ...this.stats },
      matchWinner: this.matchWinner,
      lastScorer: this.lastScorer,
      scorePulseSeq: this.scorePulseSeq,
      lastPointWinner: this.lastPointWinner,
      lastPointReason: this.lastPointReason,
      rematchState: this.rematchState,
    };
  }

  private emitHud(): void {
    const snap = this.getHudSnapshot();
    for (const cb of this.hudListeners) {
      cb(snap);
    }
  }

  private emitPopup(
    text: string,
    subtext: string | undefined,
    variant: PopupVariant,
  ): void {
    const ev: PopupEvent = {
      id: ++this.popupIdSeq,
      text,
      subtext,
      variant,
    };
    for (const cb of this.popupListeners) {
      cb(ev);
    }
  }

  public dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    for (const unsub of this.unsubP2P) {
      unsub();
    }
    this.p2p.destroy();
    this.audio.dispose();
    this.sceneMgr.dispose();
  }
}
