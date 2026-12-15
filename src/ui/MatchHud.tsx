import React, { useEffect, useRef } from 'react';
import {
  Loader2,
  LogOut,
  Pause,
  Play,
  Volume2,
  VolumeX,
  Wifi,
} from 'lucide-react';
import type {
  GameSettings,
  HudSnapshot,
  PopupEvent,
  TimingMeterState,
} from '../types/game';

interface MatchHudProps {
  hud: HudSnapshot;
  popup: PopupEvent | null;
  settings: GameSettings;
  subscribeTimingMeter: (cb: (state: TimingMeterState) => void) => () => void;
  onToggleSound: () => void;
  onTogglePause: () => void;
  onExit: () => void;
}

const POPUP_COLORS: Record<PopupEvent['variant'], string> = {
  PERFECT:
    'border-amber-400/50 bg-amber-500/15 text-amber-300 shadow-[0_0_18px_rgba(251,191,36,0.35)]',
  EARLY:
    'border-cyan-400/50 bg-cyan-500/15 text-cyan-300 shadow-[0_0_14px_rgba(34,211,238,0.28)]',
  LATE: 'border-sky-400/50 bg-sky-500/15 text-sky-300',
  SLICE:
    'border-emerald-400/50 bg-emerald-500/15 text-emerald-300 shadow-[0_0_14px_rgba(52,211,153,0.28)]',
  GOOD: 'border-white/25 bg-slate-900/75 text-slate-100',
  MISS: 'border-rose-400/45 bg-rose-500/15 text-rose-300',
  EDGE: 'border-orange-400/55 bg-orange-500/20 text-orange-300',
  NET: 'border-teal-400/50 bg-teal-500/15 text-teal-300',
  INFO: 'border-white/20 bg-slate-950/75 text-slate-200',
};

const SHOT_LABEL_MAP = {
  DRIVE: 'INCOMING: DRIVE',
  CROSS_TOP: 'INCOMING: CROSS TOP',
  SLICE: 'INCOMING: SLICE',
  GOOD: 'INCOMING: CHANCE',
} as const;

export const MatchHud: React.FC<MatchHudProps> = ({
  hud,
  popup,
  settings,
  subscribeTimingMeter,
  onToggleSound,
  onTogglePause,
  onExit,
}) => {
  const meterContainerRef = useRef<HTMLDivElement | null>(null);
  const meterCursorRef = useRef<HTMLDivElement | null>(null);
  const leftZoneLabelRef = useRef<HTMLSpanElement | null>(null);
  const midZoneLabelRef = useRef<HTMLSpanElement | null>(null);
  const rightZoneLabelRef = useRef<HTMLSpanElement | null>(null);
  const incomingTagRef = useRef<HTMLSpanElement | null>(null);
  const lagAssistRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    return subscribeTimingMeter((state) => {
      const container = meterContainerRef.current;
      const cursor = meterCursorRef.current;
      if (!container || !cursor) return;

      if (!state.visible) {
        container.style.opacity = '0';
        container.style.transform = 'translateY(6px)';
        return;
      }

      container.style.opacity = '1';
      container.style.transform = 'translateY(0px)';

      // -1.0 .. +1.0 を 0% .. 100% へマッピング
      const pct = Math.max(0, Math.min(100, (state.normalizedPos + 1) * 50));
      cursor.style.left = `${pct}%`;

      if (leftZoneLabelRef.current && midZoneLabelRef.current && rightZoneLabelRef.current) {
        if (state.isServe) {
          leftZoneLabelRef.current.textContent = 'CROSS';
          midZoneLabelRef.current.textContent = 'LONG';
          rightZoneLabelRef.current.textContent = 'SHORT';
        } else {
          leftZoneLabelRef.current.textContent = 'CROSS TOP';
          midZoneLabelRef.current.textContent = 'DRIVE';
          rightZoneLabelRef.current.textContent = 'SLICE';
        }
      }

      if (incomingTagRef.current) {
        if (!state.isServe && state.incomingShot) {
          incomingTagRef.current.textContent = SHOT_LABEL_MAP[state.incomingShot];
          incomingTagRef.current.style.display = 'inline-block';
        } else {
          incomingTagRef.current.style.display = 'none';
        }
      }

      if (lagAssistRef.current) {
        lagAssistRef.current.style.display = state.highPingAssist
          ? 'inline-block'
          : 'none';
      }
    });
  }, [subscribeTimingMeter]);

  const localIdx = hud.localSide === 1 ? 0 : 1;
  const oppIdx = localIdx === 0 ? 1 : 0;

  const localScore = hud.score[localIdx];
  const oppScore = hud.score[oppIdx];
  const localGames = hud.games[localIdx];
  const oppGames = hud.games[oppIdx];
  const localServing = hud.server === hud.localSide;

  const localScoredLast = hud.lastScorer === hud.localSide;
  const oppScoredLast = hud.lastScorer !== null && hud.lastScorer !== hud.localSide;

  const pingColor =
    hud.networkQuality === 'EXCELLENT'
      ? 'text-emerald-400'
      : hud.networkQuality === 'GOOD'
        ? 'text-sky-400'
        : hud.networkQuality === 'FAIR'
          ? 'text-amber-400'
          : hud.networkQuality === 'POOR'
            ? 'text-rose-400'
            : 'text-slate-400';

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
              <span
                key={`local-${localScoredLast ? hud.scorePulseSeq : 0}`}
                className={`min-w-[26px] text-right font-mono text-xl font-black text-white sm:text-2xl ${
                  localScoredLast ? 'animate-score-pop' : ''
                }`}
              >
                {localScore}
              </span>
            </div>

            <div className="h-7 w-px bg-white/15" />

            {/* OPPONENT */}
            <div className="flex items-center gap-2 px-3 py-1.5 sm:px-4">
              <span
                key={`opp-${oppScoredLast ? hud.scorePulseSeq : 0}`}
                className={`min-w-[26px] text-left font-mono text-xl font-black text-white sm:text-2xl ${
                  oppScoredLast ? 'animate-score-pop' : ''
                }`}
              >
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

          {hud.isReconnecting && (
            <div className="flex items-center gap-1.5 rounded-full bg-amber-500/20 px-3 py-0.5 text-[10px] font-bold text-amber-300 ring-1 ring-amber-400/40">
              <Loader2 className="h-3 w-3 animate-spin" />
              再接続中...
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
              className={`flex items-center gap-1.5 rounded-lg bg-slate-950/75 px-2.5 py-1.5 text-xs font-bold ring-1 ring-white/15 backdrop-blur-md ${pingColor}`}
            >
              <Wifi className="h-3.5 w-3.5" />
              <span className="font-mono">
                {hud.pingMs !== null ? `${hud.pingMs}ms` : '--'}
              </span>
              {hud.activeTransport && (
                <span className="hidden rounded bg-white/10 px-1 text-[9px] text-slate-300 sm:inline">
                  {hud.activeTransport === 'TRYSTERO' ? 'Relay' : 'P2P'}
                </span>
              )}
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

      {/* 打球球質＆ルール判定コンパクトバッジ（1点ごとのWINNERは出さない） */}
      {popup && (
        <div
          key={popup.id}
          className="animate-shot-badge pointer-events-none fixed left-1/2 top-[21%] z-20 text-center"
        >
          <div
            className={`inline-flex items-baseline gap-2 rounded-full border px-3.5 py-1 backdrop-blur-md ${POPUP_COLORS[popup.variant]}`}
          >
            <span className="text-sm font-black italic tracking-wider sm:text-base">
              {popup.text}
            </span>
            {popup.subtext && (
              <span className="font-mono text-[11px] font-bold text-white/90">
                {popup.subtext}
              </span>
            )}
          </div>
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

      {/* 下部中央：専用タイミングバー（60fps DOM直書き・自ターンのみ表示） */}
      <div className="mb-1 flex flex-col items-center gap-1.5">
        <div
          ref={meterContainerRef}
          className="w-full max-w-[340px] transition-[opacity,transform] duration-150 sm:max-w-[380px]"
          style={{ opacity: 0, transform: 'translateY(6px)' }}
        >
          <div className="mb-1 flex items-center justify-between px-1 text-[10px] font-bold tracking-wider">
            <span
              ref={incomingTagRef}
              className="rounded bg-slate-950/80 px-1.5 py-0.5 text-slate-300 ring-1 ring-white/10"
              style={{ display: 'none' }}
            />
            <span
              ref={lagAssistRef}
              className="ml-auto rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-300 ring-1 ring-amber-400/35"
              style={{ display: 'none' }}
            >
              LAG ASSIST
            </span>
          </div>

          {/* 色分け帯：[-180ms..-115 | -115..-42 CROSS TOP | -42..+42 DRIVE | +42..+115 SLICE | +115..+180] */}
          <div className="relative h-5 w-full overflow-hidden rounded-full bg-slate-950/90 p-0.5 shadow-lg ring-1 ring-white/20 backdrop-blur-md">
            <div className="flex h-full w-full overflow-hidden rounded-full">
              <div className="h-full w-[18.06%] bg-slate-700/60" />
              <div className="flex h-full w-[20.28%] items-center justify-center bg-cyan-500/45 text-[9px] font-black tracking-tight text-cyan-100">
                <span ref={leftZoneLabelRef}>CROSS TOP</span>
              </div>
              <div className="flex h-full w-[23.32%] items-center justify-center bg-amber-400/60 text-[9px] font-black tracking-wide text-slate-950">
                <span ref={midZoneLabelRef}>DRIVE</span>
              </div>
              <div className="flex h-full w-[20.28%] items-center justify-center bg-emerald-500/45 text-[9px] font-black tracking-tight text-emerald-100">
                <span ref={rightZoneLabelRef}>SLICE</span>
              </div>
              <div className="h-full w-[18.06%] bg-slate-700/60" />
            </div>

            {/* 動くタイミングカーソル */}
            <div
              ref={meterCursorRef}
              className="absolute top-0 bottom-0 w-1.5 -translate-x-1/2 rounded-full bg-white shadow-[0_0_10px_#ffffff]"
              style={{ left: '50%' }}
            />
          </div>
        </div>

        {!hud.hasSwungOnce && !hud.isPaused && (
          <div className="rounded-full bg-slate-950/65 px-4 py-1 text-[11px] font-bold tracking-widest text-slate-200/85 ring-1 ring-white/10 backdrop-blur-sm">
            TAP / CLICK / SPACE TO SWING
          </div>
        )}
      </div>
    </div>
  );
};
