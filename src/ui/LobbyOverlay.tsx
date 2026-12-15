import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Globe,
  Loader2,
  Settings,
  Swords,
  Volume2,
  VolumeX,
  Wifi,
} from 'lucide-react';
import { buildInviteUrl, normalizeRoomCode } from '../network/P2PManager';
import type { CpuDifficulty, GameSettings } from '../types/game';
import type { ConnectionState } from '../types/network';

interface LobbyOverlayProps {
  settings: GameSettings;
  connectionState: ConnectionState;
  connectionError: string | null;
  roomCode: string;
  initialJoinCode: string;
  onUpdateSettings: (partial: Partial<GameSettings>) => void;
  onStartCpu: (difficulty: CpuDifficulty, gamesToWin: number) => void;
  onCreateRoom: (gamesToWin: number) => void;
  onJoinRoom: (code: string) => void;
  onCancelOnline: () => void;
}

export const LobbyOverlay: React.FC<LobbyOverlayProps> = ({
  settings,
  connectionState,
  connectionError,
  roomCode,
  initialJoinCode,
  onUpdateSettings,
  onStartCpu,
  onCreateRoom,
  onJoinRoom,
  onCancelOnline,
}) => {
  const [difficulty, setDifficulty] = useState<CpuDifficulty>('NORMAL');
  const [gamesToWin, setGamesToWin] = useState<number>(1);
  const [joinInput, setJoinInput] = useState<string>(initialJoinCode);
  const [copied, setCopied] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [activeTab, setActiveTab] = useState<'CPU' | 'ONLINE'>(
    initialJoinCode ? 'ONLINE' : 'CPU',
  );

  useEffect(() => {
    if (initialJoinCode) {
      setJoinInput(initialJoinCode);
      setActiveTab('ONLINE');
    }
  }, [initialJoinCode]);

  const handleCopyInvite = async () => {
    if (!roomCode) return;
    try {
      await navigator.clipboard.writeText(buildInviteUrl(roomCode));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard API が制限された場合のフォールバック
      setCopied(false);
    }
  };

  const isOnlineBusy =
    connectionState === 'CREATING' ||
    connectionState === 'WAITING' ||
    connectionState === 'CONNECTING';

  const normalizedInput = normalizeRoomCode(joinInput);

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-20 flex flex-col items-center justify-between bg-gradient-to-b from-slate-950/65 via-slate-950/35 to-slate-950/80 p-4 sm:p-6"
      data-no-swing="true"
    >
      {/* ヘッダー */}
      <div className="flex w-full max-w-xl items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/20 ring-1 ring-amber-400/50">
            <span className="text-lg font-black text-amber-400">P</span>
          </div>
          <div>
            <h1 className="text-lg font-black tracking-wider text-white sm:text-xl">
              PINPON <span className="text-amber-400">3D</span>
            </h1>
            <p className="text-[11px] font-medium tracking-wide text-slate-300">
              ONE-TAP TIMING TABLE TENNIS
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              onUpdateSettings({ soundEnabled: !settings.soundEnabled })
            }
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900/75 text-slate-200 ring-1 ring-white/15 backdrop-blur-md transition hover:bg-slate-800"
            aria-label="サウンド切替"
          >
            {settings.soundEnabled ? (
              <Volume2 className="h-5 w-5 text-sky-400" />
            ) : (
              <VolumeX className="h-5 w-5 text-slate-500" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setShowSettings((prev) => !prev)}
            className={`flex h-10 w-10 items-center justify-center rounded-xl backdrop-blur-md ring-1 transition ${
              showSettings
                ? 'bg-sky-500/25 text-sky-300 ring-sky-400/50'
                : 'bg-slate-900/75 text-slate-200 ring-white/15 hover:bg-slate-800'
            }`}
            aria-label="設定"
          >
            <Settings className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* メインカード */}
      <div className="w-full max-w-md rounded-2xl bg-slate-950/80 p-5 shadow-2xl ring-1 ring-white/15 backdrop-blur-xl">
        {showSettings ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
              <h2 className="text-sm font-bold tracking-wide text-white">
                ゲーム設定
              </h2>
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="text-xs font-semibold text-sky-400 hover:text-sky-300"
              >
                閉じる
              </button>
            </div>

            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold text-slate-100">
                  効果音（Web Audio）
                </p>
                <p className="text-xs text-slate-400">
                  打球音・バウンド音・歓声
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ soundEnabled: !settings.soundEnabled })
                }
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                  settings.soundEnabled
                    ? 'bg-sky-500 text-slate-950'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                {settings.soundEnabled ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold text-slate-100">
                  3D タイミングリング表示
                </p>
                <p className="text-xs text-slate-400">
                  ボール上の収束リングを併用（下部バーは常時表示）
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    showTimingRing: !settings.showTimingRing,
                  })
                }
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                  settings.showTimingRing
                    ? 'bg-sky-500 text-slate-950'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                {settings.showTimingRing ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold text-slate-100">
                  グラフィック品質
                </p>
                <p className="text-xs text-slate-400">
                  重い場合は LOW（Bloom/影オフ）
                </p>
              </div>
              <div className="flex rounded-lg bg-slate-900 p-1 ring-1 ring-white/10">
                {(['HIGH', 'LOW'] as const).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => onUpdateSettings({ quality: q })}
                    className={`rounded-md px-3 py-1 text-xs font-bold transition ${
                      settings.quality === q
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* モード切替タブ */}
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-900/90 p-1 ring-1 ring-white/10">
              <button
                type="button"
                disabled={isOnlineBusy}
                onClick={() => setActiveTab('CPU')}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition ${
                  activeTab === 'CPU'
                    ? 'bg-amber-500 text-slate-950 shadow'
                    : 'text-slate-300 hover:text-white disabled:opacity-50'
                }`}
              >
                <Swords className="h-4 w-4" />
                ソロ対戦 (VS CPU)
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('ONLINE')}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition ${
                  activeTab === 'ONLINE'
                    ? 'bg-sky-500 text-slate-950 shadow'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Globe className="h-4 w-4" />
                オンライン P2P対戦
              </button>
            </div>

            {/* 共通：ゲーム数選択（ホストまたはソロ時） */}
            {!isOnlineBusy && (
              <div className="flex items-center justify-between rounded-xl bg-slate-900/60 px-3.5 py-2 ring-1 ring-white/10">
                <span className="text-xs font-semibold text-slate-300">
                  マッチ形式（11点制）
                </span>
                <div className="flex gap-1.5">
                  {[
                    { val: 1, label: '1ゲーム先取' },
                    { val: 3, label: '3ゲーム先取' },
                  ].map((opt) => (
                    <button
                      key={opt.val}
                      type="button"
                      onClick={() => setGamesToWin(opt.val)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                        gamesToWin === opt.val
                          ? 'bg-white/20 text-white ring-1 ring-white/30'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'CPU' ? (
              <div className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                    CPU 難易度
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'EASY', label: 'EASY', sub: '入門' },
                        { id: 'NORMAL', label: 'NORMAL', sub: '標準' },
                        { id: 'PRO', label: 'PRO', sub: '強敵' },
                      ] as const
                    ).map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => setDifficulty(d.id)}
                        className={`rounded-xl py-2.5 text-center ring-1 transition ${
                          difficulty === d.id
                            ? 'bg-amber-500/20 text-amber-300 ring-amber-400'
                            : 'bg-slate-900/70 text-slate-300 ring-white/10 hover:bg-slate-800/80'
                        }`}
                      >
                        <div className="text-xs font-black">{d.label}</div>
                        <div className="text-[10px] text-slate-400">
                          {d.sub}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onStartCpu(difficulty, gamesToWin)}
                  className="w-full rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 py-3.5 text-sm font-black tracking-wide text-slate-950 shadow-lg shadow-amber-500/25 transition hover:brightness-110 active:scale-[0.98]"
                >
                  試合開始 (VS {difficulty})
                </button>
              </div>
            ) : (
              <div className="space-y-3.5">
                {connectionState === 'WAITING' && roomCode ? (
                  <div className="space-y-3 rounded-xl bg-slate-900/90 p-4 text-center ring-1 ring-sky-400/40">
                    <div className="flex items-center justify-center gap-2 text-xs font-bold text-sky-400">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      対戦相手の参加を待っています...
                    </div>
                    <div className="py-1 font-mono text-3xl font-black tracking-widest text-white">
                      {roomCode}
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={handleCopyInvite}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-sky-500 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-sky-400"
                      >
                        {copied ? (
                          <>
                            <Check className="h-4 w-4" />
                            コピーしました！
                          </>
                        ) : (
                          <>
                            <Copy className="h-4 w-4" />
                            招待URLをコピー
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={onCancelOnline}
                        className="rounded-lg bg-slate-800 px-4 py-2.5 text-xs font-bold text-slate-300 hover:bg-slate-700"
                      >
                        中止
                      </button>
                    </div>
                  </div>
                ) : connectionState === 'CREATING' ||
                  connectionState === 'CONNECTING' ? (
                  <div className="flex flex-col items-center gap-3 rounded-xl bg-slate-900/90 p-5 ring-1 ring-white/15">
                    <Loader2 className="h-6 w-6 animate-spin text-sky-400" />
                    <p className="text-xs font-bold text-slate-200">
                      {connectionState === 'CREATING'
                        ? 'ルームを作成中...'
                        : `ルーム ${normalizedInput} に接続中...`}
                    </p>
                    <button
                      type="button"
                      onClick={onCancelOnline}
                      className="rounded-lg bg-slate-800 px-4 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-700"
                    >
                      キャンセル
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onCreateRoom(gamesToWin)}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-400 py-3 text-sm font-black text-slate-950 shadow-lg shadow-sky-500/20 transition hover:brightness-110 active:scale-[0.98]"
                    >
                      <Wifi className="h-4 w-4" />
                      部屋を作る（ホスト）
                    </button>

                    <div className="relative flex items-center py-1">
                      <div className="flex-grow border-t border-white/10" />
                      <span className="mx-3 text-[11px] font-semibold text-slate-400">
                        または 部屋に入る
                      </span>
                      <div className="flex-grow border-t border-white/10" />
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={joinInput}
                        onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
                        placeholder="TT-4K9A または 4K9A"
                        maxLength={7}
                        className="flex-1 rounded-xl bg-slate-900 px-3.5 py-2.5 font-mono text-sm font-bold tracking-wider text-white placeholder-slate-500 ring-1 ring-white/15 focus:outline-none focus:ring-sky-400"
                      />
                      <button
                        type="button"
                        disabled={!normalizedInput}
                        onClick={() => onJoinRoom(joinInput)}
                        className="rounded-xl bg-white/15 px-5 py-2.5 text-xs font-black text-white ring-1 ring-white/20 transition hover:bg-white/25 disabled:opacity-40"
                      >
                        参加
                      </button>
                    </div>
                  </>
                )}

                {connectionError && (
                  <div className="rounded-lg bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-300 ring-1 ring-rose-500/30">
                    {connectionError}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* フッター操作ガイド */}
      <div className="text-center text-xs font-medium text-slate-300/90">
        操作は <span className="font-bold text-amber-400">タップ / クリック / Space</span> のタイミングだけ
      </div>
    </div>
  );
};
