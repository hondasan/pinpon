import React from 'react';
import {
  LogOut,
  Pause,
  Play,
  Volume2,
  VolumeX,
  Wifi,
} from 'lucide-react';
import type { GameSettings, HudSnapshot, PopupEvent } from '../types/game';

interface MatchHudProps {
  hud: HudSnapshot;
  popup: PopupEvent | null;
  settings: GameSettings;
  onToggleSound: () => void;
  onTogglePause: () => void;
  onExit: () => void;
}

const POPUP_COLORS: Record<PopupEvent['variant'], string> = {
  PERFECT: 'text-amber-300 drop-shadow-[0_0_16px_rgba(251,191,36,0.9)]',
  EARLY: 'text-cyan-300 drop-shadow-[0_0_12px_rgba(34,211,238,0.7)]',
  LATE: 'text-sky-300 drop-shadow-[0_0_12px_rgba(56,189,248,0.7)]',
  GOOD: 'text-slate-100 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]',
  MISS: 'text-rose-400 drop-shadow-[0_0_10px_rgba(244,63,94,0.7)]',
  EDGE: 'text-orange-400 drop-shadow-[0_0_14px_rgba(251,146,60,0.85)]',
  NET: 'text-teal-300 drop-shadow-[0_0_12px_rgba(45,212,191,0.75)]',
  INFO: 'text-indigo-200 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]',
};

export const MatchHud: React.FC<MatchHudProps> = ({
  hud,
  popup,
  settings,
  onToggleSound,
  onTogglePause,
  onExit,
}) => {
  const localIdx = hud.localSide === 1 ? 0 : 1;
  const oppIdx = localIdx === 0 ? 1 : 0;

  const localScore = hud.score[localIdx];
  const oppScore = hud.score[oppIdx];
  const localGames = hud.games[localIdx];
  const oppGames = hud.games[oppIdx];
  const localServing = hud.server === hud.localSide;

  const pingColor =
    hud.pingMs === null
      ? 'text-slate-400'
      : hud.pingMs < 60
        ? 'text-emerald-400'
        : hud.pingMs < 120
          ? 'text-amber-400'
          : 'text-rose-400';

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-3 sm:p-5">
      {/* 上部バー */}
      <div className="relative flex w-full items-start justify-between">
        {/* 左上：ラリー数バッジ */}
        <div className="flex min-w-[76px] items-center">
          {hud.rallyCount > 0 && (
            <div className="rounded-lg bg-slate-950/70 px-2.5 py-1 text-xs font-bold text-slate-200 ring-1 ring-white/15 backdrop-blur-md">
              RALLY <span className="text-amber-400">{hud.rallyCount}</span>
            </div>
          )}
        </div>

        {/* 上部中央：ブロードキャスト風スコアボード */}
        <div className="flex flex-col items-center gap-1">
          <div className="flex items-center overflow-hidden rounded-xl bg-slate-950/85 shadow-xl ring-1 ring-white/15 backdrop-blur-md">
            {/* YOU */}
            <div className="flex items-center gap-2 px-3 py-1.5 sm:px-4">
              <span
                className={`h-2 w-2 rounded-full ${
                  localServing
                    ? 'bg-amber-400 shadow-[0_0_8px_#fbbf24]'
                    : 'bg-transparent'
                }`}
                title="サーブ権"
              />
              <span className="text-[11px] font-black tracking-wider text-sky-300 sm:text-xs">
                YOU
              </span>
              {hud.gamesToWin > 1 && (
                <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-slate-300">
                  {localGames}
                </span>
              )}
              <span className="min-w-[26px] text-right font-mono text-xl font-black text-white sm:text-2xl">
                {localScore}
              </span>
            </div>

            <div className="h-7 w-px bg-white/15" />

            {/* OPPONENT */}
            <div className="flex items-center gap-2 px-3 py-1.5 sm:px-4">
              <span className="min-w-[26px] text-left font-mono text-xl font-black text-white sm:text-2xl">
                {oppScore}
              </span>
              {hud.gamesToWin > 1 && (
                <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-slate-300">
                  {oppGames}
                </span>
              )}
              <span className="text-[11px] font-black tracking-wider text-rose-300 sm:text-xs">
                {hud.mode === 'CPU' ? 'CPU' : 'OPP'}
              </span>
              <span
                className={`h-2 w-2 rounded-full ${
                  !localServing
                    ? 'bg-amber-400 shadow-[0_0_8px_#fbbf24]'
                    : 'bg-transparent'
                }`}
              />
            </div>
          </div>

          {(hud.isDeuce || hud.isMatchPoint) && (
            <div className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-black tracking-widest text-amber-300 ring-1 ring-amber-400/40">
              {hud.isMatchPoint ? 'MATCH POINT' : 'DEUCE'}
            </div>
          )}
        </div>

        {/* 右上：Ping + ミュート + ポーズ/退出 */}
        <div
          className="pointer-events-auto flex items-center gap-1.5"
          data-no-swing="true"
        >
          {hud.mode === 'ONLINE' && (
            <div
              className={`flex items-center gap-1 rounded-lg bg-slate-950/75 px-2.5 py-1.5 text-xs font-bold ring-1 ring-white/15 backdrop-blur-md ${pingColor}`}
            >
              <Wifi className="h-3.5 w-3.5" />
              <span className="font-mono">
                {hud.pingMs !== null ? `${hud.pingMs}ms` : '--'}
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={onToggleSound}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-950/75 text-slate-200 ring-1 ring-white/15 backdrop-blur-md hover:bg-slate-800"
            aria-label="ミュート切替"
          >
            {settings.soundEnabled ? (
              <Volume2 className="h-4 w-4 text-sky-400" />
            ) : (
              <VolumeX className="h-4 w-4 text-slate-500" />
            )}
          </button>

          {hud.mode === 'CPU' ? (
            <button
              type="button"
              onClick={onTogglePause}
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-950/75 text-slate-200 ring-1 ring-white/15 backdrop-blur-md hover:bg-slate-800"
              aria-label="一時停止"
            >
              {hud.isPaused ? (
                <Play className="h-4 w-4 text-amber-400" />
              ) : (
                <Pause className="h-4 w-4" />
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={onExit}
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-950/75 text-slate-200 ring-1 ring-white/15 backdrop-blur-md hover:bg-rose-900/60"
              aria-label="退出"
            >
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* 打球判定ポップアップ */}
      {popup && (
        <div
          key={popup.id}
          className="animate-popup-burst pointer-events-none fixed left-1/2 top-[30%] z-20 text-center"
        >
          <div
            className={`text-3xl font-black italic tracking-wider sm:text-5xl ${POPUP_COLORS[popup.variant]}`}
          >
            {popup.text}
          </div>
          {popup.subtext && (
            <div className="mt-1 text-xs font-bold tracking-wide text-white/90 sm:text-sm">
              {popup.subtext}
            </div>
          )}
        </div>
      )}

      {/* ポーズオーバーレイ（CPU戦） */}
      {hud.isPaused && (
        <div
          className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm"
          data-no-swing="true"
        >
          <div className="w-72 space-y-3 rounded-2xl bg-slate-900 p-5 text-center ring-1 ring-white/15">
            <h3 className="text-lg font-black text-white">PAUSED</h3>
            <button
              type="button"
              onClick={onTogglePause}
              className="w-full rounded-xl bg-amber-500 py-2.5 text-sm font-black text-slate-950 hover:bg-amber-400"
            >
              試合を再開
            </button>
            <button
              type="button"
              onClick={onExit}
              className="w-full rounded-xl bg-slate-800 py-2.5 text-sm font-bold text-slate-200 hover:bg-slate-700"
            >
              ロビーへ戻る
            </button>
          </div>
        </div>
      )}

      {/* 下部ガイド（初回操作前のみ薄く表示） */}
      <div className="mb-2 flex justify-center">
        {!hud.hasSwungOnce && !hud.isPaused && (
          <div className="rounded-full bg-slate-950/65 px-4 py-1.5 text-[11px] font-bold tracking-widest text-slate-200/85 ring-1 ring-white/10 backdrop-blur-sm">
            TAP / CLICK / SPACE TO SWING
          </div>
        )}
      </div>
    </div>
  );
};
