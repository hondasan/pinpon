import React from 'react';
import { Home, RotateCcw, Trophy } from 'lucide-react';
import type { HudSnapshot } from '../types/game';

interface ResultOverlayProps {
  hud: HudSnapshot;
  onRematch: () => void;
  onReturnLobby: () => void;
}

export const ResultOverlay: React.FC<ResultOverlayProps> = ({
  hud,
  onRematch,
  onReturnLobby,
}) => {
  const localIdx = hud.localSide === 1 ? 0 : 1;
  const oppIdx = localIdx === 0 ? 1 : 0;
  const didWin = hud.matchWinner === hud.localSide;

  const perfectRate =
    hud.stats.totalHits > 0
      ? Math.round((hud.stats.perfectHits / hud.stats.totalHits) * 100)
      : 0;

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-md"
      data-no-swing="true"
    >
      <div className="w-full max-w-md space-y-5 rounded-2xl bg-slate-900/95 p-6 text-center shadow-2xl ring-1 ring-white/15">
        <div className="flex flex-col items-center gap-2">
          <div
            className={`flex h-14 w-14 items-center justify-center rounded-2xl ring-1 ${
              didWin
                ? 'bg-amber-500/20 text-amber-400 ring-amber-400/50'
                : 'bg-slate-800 text-slate-400 ring-white/10'
            }`}
          >
            <Trophy className="h-7 w-7" />
          </div>
          <h2
            className={`text-3xl font-black italic tracking-wider ${
              didWin ? 'text-amber-400' : 'text-slate-200'
            }`}
          >
            {didWin ? 'VICTORY!' : 'DEFEAT'}
          </h2>
          <p className="font-mono text-lg font-bold text-slate-300">
            YOU {hud.score[localIdx]} - {hud.score[oppIdx]}{' '}
            {hud.mode === 'CPU' ? 'CPU' : 'OPP'}
            {hud.gamesToWin > 1 &&
              ` (${hud.games[localIdx]} - ${hud.games[oppIdx]} GAMES)`}
          </p>
        </div>

        {/* スタッツカード */}
        <div className="grid grid-cols-3 gap-2.5">
          <div className="rounded-xl bg-slate-950/70 p-3 ring-1 ring-white/10">
            <div className="text-[10px] font-bold text-slate-400">
              MAX RALLY
            </div>
            <div className="mt-1 font-mono text-xl font-black text-white">
              {hud.stats.maxRally}
            </div>
          </div>
          <div className="rounded-xl bg-slate-950/70 p-3 ring-1 ring-white/10">
            <div className="text-[10px] font-bold text-slate-400">
              TOP SPEED
            </div>
            <div className="mt-1 font-mono text-xl font-black text-sky-400">
              {hud.stats.maxSpeedKmh}
              <span className="ml-0.5 text-[10px] font-bold">km/h</span>
            </div>
          </div>
          <div className="rounded-xl bg-slate-950/70 p-3 ring-1 ring-white/10">
            <div className="text-[10px] font-bold text-slate-400">
              PERFECT率
            </div>
            <div className="mt-1 font-mono text-xl font-black text-amber-400">
              {perfectRate}%
            </div>
          </div>
        </div>

        {/* アクションボタン */}
        <div className="space-y-2.5">
          {hud.mode === 'ONLINE' &&
          hud.rematchState === 'REQUESTED_BY_OPPONENT' ? (
            <div className="rounded-lg bg-sky-500/15 py-1.5 text-xs font-bold text-sky-300 ring-1 ring-sky-400/30">
              相手が再戦を希望しています！
            </div>
          ) : null}

          <button
            type="button"
            disabled={
              hud.mode === 'ONLINE' &&
              (hud.rematchState === 'REQUESTED_BY_ME' || !hud.isConnected)
            }
            onClick={onRematch}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 py-3.5 text-sm font-black text-slate-950 shadow-lg transition hover:brightness-110 disabled:opacity-50"
          >
            <RotateCcw className="h-4 w-4" />
            {hud.mode === 'ONLINE' && hud.rematchState === 'REQUESTED_BY_ME'
              ? '相手の承認を待っています...'
              : hud.mode === 'ONLINE' &&
                  hud.rematchState === 'REQUESTED_BY_OPPONENT'
                ? '再戦を承認してスタート'
                : 'もう一度対戦 (Rematch)'}
          </button>

          <button
            type="button"
            onClick={onReturnLobby}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-800 py-3 text-sm font-bold text-slate-200 ring-1 ring-white/10 transition hover:bg-slate-700"
          >
            <Home className="h-4 w-4" />
            ロビーへ戻る
          </button>
        </div>
      </div>
    </div>
  );
};
