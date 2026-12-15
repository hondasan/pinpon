import Peer, { type DataConnection } from 'peerjs';
import type { ConnectionState, NetworkPacket } from '../types/network';

export interface NetworkTransport {
  readonly state: ConnectionState;
  readonly roomCode: string;
  readonly rttMs: number | null;
  readonly clockOffsetMs: number;
  createRoom(): Promise<string>;
  joinRoom(code: string): Promise<void>;
  send(packet: NetworkPacket): void;
  onPacket(cb: (packet: NetworkPacket) => void): () => void;
  onStateChange(cb: (state: ConnectionState, message?: string) => void): () => void;
  onPingUpdate(cb: (rttMs: number | null) => void): () => void;
  destroy(): void;
}

const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PEER_PREFIX = 'pinpon3d-tt-';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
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

/**
 * PeerJS DataChannel ベースのサーバーレス P2P トランスポート
 */
export class P2PManager implements NetworkTransport {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private pingTimer: number | null = null;
  private connectTimeoutTimer: number | null = null;
  private pingSeq = 0;

  private _state: ConnectionState = 'IDLE';
  private _roomCode = '';
  private _rttMs: number | null = null;
  private _clockOffsetMs = 0;

  private readonly packetListeners = new Set<(packet: NetworkPacket) => void>();
  private readonly stateListeners = new Set<
    (state: ConnectionState, message?: string) => void
  >();
  private readonly pingListeners = new Set<(rttMs: number | null) => void>();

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

  public onPingUpdate(cb: (rttMs: number | null) => void): () => void {
    this.pingListeners.add(cb);
    return () => this.pingListeners.delete(cb);
  }

  public async createRoom(): Promise<string> {
    this.destroy();
    this.setState('CREATING');

    return new Promise<string>((resolve, reject) => {
      let attempts = 0;

      const tryCreate = () => {
        attempts++;
        const code = generateRoomCode();
        const peerId = roomCodeToPeerId(code);
        this._roomCode = code;

        const peer = new Peer(peerId, {
          config: { iceServers: ICE_SERVERS },
        });
        this.peer = peer;

        peer.on('open', () => {
          this.setState('WAITING');
          resolve(code);
        });

        peer.on('connection', (conn) => {
          if (this.conn && this.conn.open) {
            conn.close();
            return;
          }
          this.attachConnection(conn);
        });

        peer.on('error', (err) => {
          if (err.type === 'unavailable-id' && attempts < 5) {
            peer.destroy();
            tryCreate();
            return;
          }
          const msg = `通信エラー: ${err.message || err.type}`;
          this.setState('ERROR', msg);
          reject(new Error(msg));
        });

        peer.on('disconnected', () => {
          if (this._state === 'WAITING') {
            peer.reconnect();
          }
        });
      };

      tryCreate();
    });
  }

  public async joinRoom(rawCode: string): Promise<void> {
    const norm = normalizeRoomCode(rawCode);
    if (!norm) {
      const msg = 'ルームコードは4文字の英数字で入力してください';
      this.setState('ERROR', msg);
      throw new Error(msg);
    }

    this.destroy();
    this._roomCode = norm;
    this.setState('CONNECTING');

    return new Promise<void>((resolve, reject) => {
      const peer = new Peer({
        config: { iceServers: ICE_SERVERS },
      });
      this.peer = peer;

      let settled = false;

      this.connectTimeoutTimer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          const msg = '接続がタイムアウトしました。コードを確認してください。';
          this.setState('ERROR', msg);
          this.cleanupInternal();
          reject(new Error(msg));
        }
      }, 12000);

      peer.on('open', () => {
        const targetId = roomCodeToPeerId(norm);
        const conn = peer.connect(targetId, { reliable: true });
        this.attachConnection(conn, () => {
          if (!settled) {
            settled = true;
            if (this.connectTimeoutTimer !== null) {
              clearTimeout(this.connectTimeoutTimer);
              this.connectTimeoutTimer = null;
            }
            resolve();
          }
        });
      });

      peer.on('error', (err) => {
        if (!settled) {
          settled = true;
          if (this.connectTimeoutTimer !== null) {
            clearTimeout(this.connectTimeoutTimer);
            this.connectTimeoutTimer = null;
          }
          const msg =
            err.type === 'peer-unavailable'
              ? '指定されたルームが見つかりませんでした。'
              : `接続エラー: ${err.message || err.type}`;
          this.setState('ERROR', msg);
          reject(new Error(msg));
        }
      });
    });
  }

  private attachConnection(conn: DataConnection, onOpen?: () => void): void {
    this.conn = conn;

    conn.on('open', () => {
      this.setState('CONNECTED');
      this.startPingLoop();
      onOpen?.();
    });

    conn.on('data', (raw) => {
      if (!raw || typeof raw !== 'object') return;
      const packet = raw as NetworkPacket;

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
            ? sampleRtt
            : Math.round(this._rttMs * 0.7 + sampleRtt * 0.3);
        this._clockOffsetMs = packet.responderTime - (packet.sentAt + sampleRtt * 0.5);

        for (const cb of this.pingListeners) {
          cb(this._rttMs);
        }
        return;
      }

      for (const cb of this.packetListeners) {
        cb(packet);
      }
    });

    conn.on('close', () => {
      this.stopPingLoop();
      if (this._state === 'CONNECTED') {
        this.setState('DISCONNECTED', '相手との接続が切断されました。');
      }
    });

    conn.on('error', (err) => {
      this.stopPingLoop();
      this.setState('ERROR', `接続エラー: ${err.message}`);
    });
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    const sendPing = () => {
      if (this.conn && this.conn.open) {
        this.pingSeq++;
        this.send({
          type: 'PING',
          seq: this.pingSeq,
          sentAt: performance.now(),
        });
      }
    };
    sendPing();
    this.pingTimer = window.setInterval(sendPing, 1000);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  public send(packet: NetworkPacket): void {
    if (this.conn && this.conn.open) {
      this.conn.send(packet);
    }
  }

  private cleanupInternal(): void {
    this.stopPingLoop();
    if (this.connectTimeoutTimer !== null) {
      clearTimeout(this.connectTimeoutTimer);
      this.connectTimeoutTimer = null;
    }
    if (this.conn) {
      this.conn.close();
      this.conn = null;
    }
    if (this.peer) {
      this.peer.destroy();
      this.peer = null;
    }
    this._rttMs = null;
    for (const cb of this.pingListeners) {
      cb(null);
    }
  }

  public destroy(): void {
    this.cleanupInternal();
    this._roomCode = '';
    this.setState('IDLE');
  }
}
