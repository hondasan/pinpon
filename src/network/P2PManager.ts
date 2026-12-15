import Peer, { type DataConnection } from 'peerjs';
import { joinRoom as joinTrysteroRoom, type MessageAction, type Room } from 'trystero';
import type { NetworkQuality } from '../types/game';
import type { ConnectionState, NetworkPacket } from '../types/network';

export interface NetworkTransport {
  readonly state: ConnectionState;
  readonly roomCode: string;
  readonly rttMs: number | null;
  readonly clockOffsetMs: number;
  readonly networkQuality: NetworkQuality | null;
  readonly activeTransport: 'PEERJS' | 'TRYSTERO' | null;
  createRoom(): Promise<string>;
  joinRoom(code: string): Promise<void>;
  send(packet: NetworkPacket): void;
  onPacket(cb: (packet: NetworkPacket) => void): () => void;
  onStateChange(cb: (state: ConnectionState, message?: string) => void): () => void;
  onPingUpdate(cb: (rttMs: number | null, quality: NetworkQuality | null) => void): () => void;
  destroy(): void;
}

const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PEER_PREFIX = 'pinpon3d-tt-';
const TRYSTERO_APP_ID = 'pinpon3d-v2';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.relay.metered.ca:80' },
  {
    urls: 'turn:global.relay.metered.ca:80',
    username: 'e8dd65b92f6dde54a428b67b',
    credential: '8J+k3p9M+wR2uB6p',
  },
  {
    urls: 'turn:global.relay.metered.ca:443?transport=tcp',
    username: 'e8dd65b92f6dde54a428b67b',
    credential: '8J+k3p9M+wR2uB6p',
  },
];

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)];
  }
  return `TT-${code}`;
}

export function normalizeRoomCode(input: string): string {
  const cleaned = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const core = cleaned.startsWith('TT') ? cleaned.slice(2, 6) : cleaned.slice(0, 4);
  if (core.length !== 4) return '';
  return `TT-${core}`;
}

export function roomCodeToPeerId(roomCode: string): string {
  const norm = normalizeRoomCode(roomCode);
  return `${PEER_PREFIX}${norm.replace('TT-', '').toLowerCase()}`;
}

export function roomCodeToTrysteroId(roomCode: string): string {
  const norm = normalizeRoomCode(roomCode);
  return `pinpon3d-room-${norm.replace('TT-', '').toLowerCase()}`;
}

export function buildInviteUrl(roomCode: string): string {
  const url = new URL(window.location.href);
  url.searchParams.set('room', roomCode);
  return url.toString();
}

export function getRoomCodeFromUrl(): string | null {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('room');
  if (!raw) return null;
  const norm = normalizeRoomCode(raw);
  return norm || null;
}

export function computeNetworkQuality(rttMs: number | null): NetworkQuality | null {
  if (rttMs === null) return null;
  if (rttMs < 50) return 'EXCELLENT';
  if (rttMs < 100) return 'GOOD';
  if (rttMs < 160) return 'FAIR';
  return 'POOR';
}

/**
 * デュアルシグナリング（PeerJS + Trystero 分散リレーフォールバック）対応
 * サーバーレス P2P トランスポート
 */
export class P2PManager implements NetworkTransport {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;

  private trysteroRoom: Room | null = null;
  private trysteroAction: MessageAction<string> | null = null;
  private trysteroPeerId: string | null = null;

  private pingTimer: number | null = null;
  private connectTimeoutTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private pingSeq = 0;
  private pingBurstCount = 0;

  private _state: ConnectionState = 'IDLE';
  private _roomCode = '';
  private _rttMs: number | null = null;
  private _clockOffsetMs = 0;
  private _activeTransport: 'PEERJS' | 'TRYSTERO' | null = null;
  private _isHost = false;
  private remoteLeftGracefully = false;
  private reconnectAttempts = 0;

  private readonly packetListeners = new Set<(packet: NetworkPacket) => void>();
  private readonly stateListeners = new Set<
    (state: ConnectionState, message?: string) => void
  >();
  private readonly pingListeners = new Set<
    (rttMs: number | null, quality: NetworkQuality | null) => void
  >();

  public get state(): ConnectionState {
    return this._state;
  }

  public get roomCode(): string {
    return this._roomCode;
  }

  public get rttMs(): number | null {
    return this._rttMs;
  }

  public get clockOffsetMs(): number {
    return this._clockOffsetMs;
  }

  public get networkQuality(): NetworkQuality | null {
    return computeNetworkQuality(this._rttMs);
  }

  public get activeTransport(): 'PEERJS' | 'TRYSTERO' | null {
    return this._activeTransport;
  }

  private setState(state: ConnectionState, message?: string): void {
    this._state = state;
    for (const cb of this.stateListeners) {
      cb(state, message);
    }
  }

  public onPacket(cb: (packet: NetworkPacket) => void): () => void {
    this.packetListeners.add(cb);
    return () => this.packetListeners.delete(cb);
  }

  public onStateChange(
    cb: (state: ConnectionState, message?: string) => void,
  ): () => void {
    this.stateListeners.add(cb);
    return () => this.stateListeners.delete(cb);
  }

  public onPingUpdate(
    cb: (rttMs: number | null, quality: NetworkQuality | null) => void,
  ): () => void {
    this.pingListeners.add(cb);
    return () => this.pingListeners.delete(cb);
  }

  public async createRoom(): Promise<string> {
    this.destroy();
    this._isHost = true;
    this.remoteLeftGracefully = false;
    this.reconnectAttempts = 0;
    this.setState('CREATING');

    const code = generateRoomCode();
    this._roomCode = code;

    // Trystero バックアップ待受を同時起動
    this.startTrysteroHost(code);

    return new Promise<string>((resolve) => {
      let attempts = 0;
      let resolved = false;

      const markWaiting = (finalCode: string) => {
        if (resolved) return;
        resolved = true;
        this._roomCode = finalCode;
        this.setState('WAITING');
        resolve(finalCode);
      };

      const tryPeerJs = (candidateCode: string) => {
        attempts++;
        const peerId = roomCodeToPeerId(candidateCode);
        const peer = new Peer(peerId, {
          config: { iceServers: ICE_SERVERS },
        });
        this.peer = peer;

        peer.on('open', () => {
          markWaiting(candidateCode);
        });

        peer.on('connection', (conn) => {
          if (this._activeTransport === 'TRYSTERO' || (this.conn && this.conn.open)) {
            conn.close();
            return;
          }
          this.attachPeerJsConnection(conn, () => {
            this.closeTrysteroOnly();
          });
        });

        peer.on('error', (err) => {
          if (err.type === 'unavailable-id' && attempts < 4 && !resolved) {
            peer.destroy();
            const nextCode = generateRoomCode();
            this._roomCode = nextCode;
            this.closeTrysteroOnly();
            this.startTrysteroHost(nextCode);
            tryPeerJs(nextCode);
            return;
          }
          // PeerJS シグナリングが落ちても Trystero 側で待受を継続
          if (!resolved) {
            markWaiting(candidateCode);
          }
        });

        peer.on('disconnected', () => {
          if (this._state === 'WAITING') {
            peer.reconnect();
          }
        });
      };

      tryPeerJs(code);

      // PeerJS が遅い場合でも 2.5秒で WAITING に遷移してルームコードを提示
      window.setTimeout(() => {
        if (!resolved && this._state === 'CREATING') {
          markWaiting(this._roomCode);
        }
      }, 2500);
    });
  }

  private startTrysteroHost(roomCode: string): void {
    try {
      const room = joinTrysteroRoom(
        {
          appId: TRYSTERO_APP_ID,
          rtcConfig: { iceServers: ICE_SERVERS },
        },
        roomCodeToTrysteroId(roomCode),
      );
      this.trysteroRoom = room;
      const action = room.makeAction<string>('pkt');
      this.trysteroAction = action;

      room.onPeerJoin(({ peerId }) => {
        if (this._activeTransport === 'PEERJS' || this.trysteroPeerId) return;
        this.trysteroPeerId = peerId;
        this._activeTransport = 'TRYSTERO';
        this.closePeerJsOnly();
        this.reconnectAttempts = 0;
        this.setState('CONNECTED');
        this.startPingLoop();
      });

      action.onMessage((rawJson) => {
        if (this._activeTransport !== 'TRYSTERO') return;
        this.handleIncomingRaw(rawJson);
      });

      room.onPeerLeave(({ peerId }) => {
        if (this._activeTransport === 'TRYSTERO' && this.trysteroPeerId === peerId) {
          this.trysteroPeerId = null;
          this.handleUnexpectedDrop();
        }
      });
    } catch {
      // Trystero 初期化に失敗した場合は PeerJS のみで継続
    }
  }

  public async joinRoom(rawCode: string): Promise<void> {
    const norm = normalizeRoomCode(rawCode);
    if (!norm) {
      const msg = 'ルームコードは4文字の英数字で入力してください';
      this.setState('ERROR', msg);
      throw new Error(msg);
    }

    this.destroy();
    this._isHost = false;
    this.remoteLeftGracefully = false;
    this.reconnectAttempts = 0;
    this._roomCode = norm;
    this.setState('CONNECTING');

    return new Promise<void>((resolve, reject) => {
      let settled = false;
      let fallbackStarted = false;

      this.connectTimeoutTimer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          const msg = '接続がタイムアウトしました。コードを確認してください。';
          this.setState('ERROR', msg);
          this.cleanupInternal();
          reject(new Error(msg));
        }
      }, 14000);

      const succeed = () => {
        if (settled) return;
        settled = true;
        if (this.connectTimeoutTimer !== null) {
          clearTimeout(this.connectTimeoutTimer);
          this.connectTimeoutTimer = null;
        }
        resolve();
      };

      const startTrysteroFallback = () => {
        if (settled || fallbackStarted) return;
        fallbackStarted = true;
        this.closePeerJsOnly();

        try {
          const room = joinTrysteroRoom(
            {
              appId: TRYSTERO_APP_ID,
              rtcConfig: { iceServers: ICE_SERVERS },
            },
            roomCodeToTrysteroId(norm),
          );
          this.trysteroRoom = room;
          const action = room.makeAction<string>('pkt');
          this.trysteroAction = action;

          room.onPeerJoin(({ peerId }) => {
            if (this.trysteroPeerId) return;
            this.trysteroPeerId = peerId;
            this._activeTransport = 'TRYSTERO';
            this.reconnectAttempts = 0;
            this.setState('CONNECTED');
            this.startPingLoop();
            succeed();
          });

          action.onMessage((rawJson) => {
            if (this._activeTransport !== 'TRYSTERO') return;
            this.handleIncomingRaw(rawJson);
          });

          room.onPeerLeave(({ peerId }) => {
            if (
              this._activeTransport === 'TRYSTERO' &&
              this.trysteroPeerId === peerId
            ) {
              this.trysteroPeerId = null;
              this.handleUnexpectedDrop();
            }
          });
        } catch (err) {
          if (!settled) {
            settled = true;
            if (this.connectTimeoutTimer !== null) {
              clearTimeout(this.connectTimeoutTimer);
              this.connectTimeoutTimer = null;
            }
            const msg =
              err instanceof Error ? err.message : 'リレー接続に失敗しました';
            this.setState('ERROR', msg);
            reject(new Error(msg));
          }
        }
      };

      // PeerJS 優先試行（3.5秒またはエラーで即 Trystero フォールバック）
      const peer = new Peer({
        config: { iceServers: ICE_SERVERS },
      });
      this.peer = peer;

      const fallbackTimer = window.setTimeout(() => {
        if (!settled && this._activeTransport === null) {
          startTrysteroFallback();
        }
      }, 3500);

      peer.on('open', () => {
        if (fallbackStarted || settled) return;
        const targetId = roomCodeToPeerId(norm);
        const conn = peer.connect(targetId, { reliable: true });
        this.attachPeerJsConnection(conn, () => {
          clearTimeout(fallbackTimer);
          this.closeTrysteroOnly();
          succeed();
        });
      });

      peer.on('error', () => {
        clearTimeout(fallbackTimer);
        if (!settled && this._activeTransport !== 'PEERJS') {
          startTrysteroFallback();
        }
      });
    });
  }

  private attachPeerJsConnection(conn: DataConnection, onOpen?: () => void): void {
    this.conn = conn;

    conn.on('open', () => {
      this._activeTransport = 'PEERJS';
      this.reconnectAttempts = 0;
      this.setState('CONNECTED');
      this.startPingLoop();
      onOpen?.();
    });

    conn.on('data', (raw) => {
      this.handleIncomingRaw(raw);
    });

    conn.on('close', () => {
      this.stopPingLoop();
      if (this._activeTransport === 'PEERJS') {
        this.handleUnexpectedDrop();
      }
    });

    conn.on('error', () => {
      this.stopPingLoop();
      if (this._activeTransport === 'PEERJS') {
        this.handleUnexpectedDrop();
      }
    });
  }

  private handleUnexpectedDrop(): void {
    this.stopPingLoop();
    if (this.remoteLeftGracefully) {
      this.setState('DISCONNECTED', '相手が退出しました。');
      return;
    }
    if (
      (this._state === 'CONNECTED' || this._state === 'RECONNECTING') &&
      this.reconnectAttempts < 2 &&
      this._roomCode
    ) {
      this.reconnectAttempts++;
      this.setState('RECONNECTING', '再接続を試行しています...');
      if (this.reconnectTimer !== null) {
        clearTimeout(this.reconnectTimer);
      }
      this.reconnectTimer = window.setTimeout(() => {
        if (this._state !== 'RECONNECTING') return;
        if (this._isHost) {
          if (this.peer && this.peer.disconnected) {
            this.peer.reconnect();
          }
          if (!this.trysteroRoom) {
            this.startTrysteroHost(this._roomCode);
          }
        } else {
          void this.joinRoom(this._roomCode).catch(() => {
            if (this.reconnectAttempts >= 2) {
              this.setState('DISCONNECTED', '相手との接続が切断されました。');
            }
          });
        }
      }, 2800);
      return;
    }

    if (this._state === 'CONNECTED' || this._state === 'RECONNECTING') {
      this.setState('DISCONNECTED', '相手との接続が切断されました。');
    }
  }

  private handleIncomingRaw(raw: unknown): void {
    let parsed: unknown = raw;
    if (typeof raw === 'string') {
      try {
        parsed = JSON.parse(raw);
      } catch {
        return;
      }
    }
    if (!parsed || typeof parsed !== 'object') return;
    const packet = parsed as NetworkPacket;

    if (packet.type === 'PING') {
      this.send({
        type: 'PONG',
        seq: packet.seq,
        sentAt: packet.sentAt,
        responderTime: performance.now(),
      });
      return;
    }

    if (packet.type === 'PONG') {
      const now = performance.now();
      const sampleRtt = Math.max(0, now - packet.sentAt);
      this._rttMs =
        this._rttMs === null
          ? Math.round(sampleRtt)
          : Math.round(this._rttMs * 0.65 + sampleRtt * 0.35);
      this._clockOffsetMs =
        packet.responderTime - (packet.sentAt + sampleRtt * 0.5);

      const q = this.networkQuality;
      for (const cb of this.pingListeners) {
        cb(this._rttMs, q);
      }
      return;
    }

    if (packet.type === 'LEAVE') {
      this.remoteLeftGracefully = true;
    }

    for (const cb of this.packetListeners) {
      cb(packet);
    }
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.pingBurstCount = 0;

    const sendPing = () => {
      if (this._state !== 'CONNECTED') return;
      this.pingSeq++;
      this.send({
        type: 'PING',
        seq: this.pingSeq,
        sentAt: performance.now(),
      });
    };

    // 初期 3 回は 250ms 間隔で素早く RTT を収束させ、以降は 1000ms 周期
    const scheduleNext = () => {
      const delay = this.pingBurstCount < 3 ? 250 : 1000;
      this.pingBurstCount++;
      this.pingTimer = window.setTimeout(() => {
        sendPing();
        if (this._state === 'CONNECTED') {
          scheduleNext();
        }
      }, delay);
    };

    sendPing();
    scheduleNext();
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      clearTimeout(this.pingTimer);
      this.pingTimer = null;
    }
  }

  public send(packet: NetworkPacket): void {
    if (this._activeTransport === 'PEERJS') {
      if (this.conn && this.conn.open) {
        this.conn.send(packet);
      }
    } else if (this._activeTransport === 'TRYSTERO') {
      if (this.trysteroAction && this.trysteroPeerId) {
        void this.trysteroAction.send(JSON.stringify(packet), {
          target: this.trysteroPeerId,
        });
      }
    }
  }

  private closePeerJsOnly(): void {
    if (this.conn) {
      this.conn.close();
      this.conn = null;
    }
    if (this.peer) {
      this.peer.destroy();
      this.peer = null;
    }
  }

  private closeTrysteroOnly(): void {
    this.trysteroPeerId = null;
    this.trysteroAction = null;
    if (this.trysteroRoom) {
      void this.trysteroRoom.leave();
      this.trysteroRoom = null;
    }
  }

  private cleanupInternal(): void {
    this.stopPingLoop();
    if (this.connectTimeoutTimer !== null) {
      clearTimeout(this.connectTimeoutTimer);
      this.connectTimeoutTimer = null;
    }
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.closePeerJsOnly();
    this.closeTrysteroOnly();
    this._activeTransport = null;
    this._rttMs = null;
    for (const cb of this.pingListeners) {
      cb(null, null);
    }
  }

  public destroy(): void {
    this.remoteLeftGracefully = true;
    this.cleanupInternal();
    this._roomCode = '';
    this.setState('IDLE');
  }
}
