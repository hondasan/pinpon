import React, { useEffect, useRef, useState } from 'react';
import { GameController } from './engine/GameController';
import { getRoomCodeFromUrl } from './network/P2PManager';
import type {
  CpuDifficulty,
  GameSettings,
  HudSnapshot,
  PlayerSide,
  PopupEvent,
  TimingMeterState,
} from './types/game';
import type { ConnectionState } from './types/network';
import { LobbyOverlay } from './ui/LobbyOverlay';
import { MatchHud } from './ui/MatchHud';
import { ResultOverlay } from './ui/ResultOverlay';

export const App: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<GameController | null>(null);
  const pendingOnlineRef = useRef<{
    side: PlayerSide;
    gamesToWin: number;
  } | null>(null);

  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [popup, setPopup] = useState<PopupEvent | null>(null);
  const [settings, setSettings] = useState<GameSettings>({
    soundEnabled: true,
    showTimingRing: true,
    quality: 'HIGH',
  });
  const [connState, setConnState] = useState<ConnectionState>('IDLE');
  const [connError, setConnError] = useState<string | null>(null);
  const [roomCode, setRoomCode] = useState('');
  const [initialJoinCode] = useState<string>(() => getRoomCodeFromUrl() ?? '');

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const ctrl = new GameController(el);
    controllerRef.current = ctrl;
    setSettings(ctrl.getSettings());

    const unsubHud = ctrl.onHudUpdate((nextHud) => setHud(nextHud));
    const unsubPopup = ctrl.onPopup((ev) => setPopup(ev));
    const unsubConn = ctrl.onConnectionUpdate((state, msg) => {
      setConnState(state);
      if (state === 'ERROR' || state === 'DISCONNECTED') {
        setConnError(msg ?? '接続が切断されました');
      } else {
        setConnError(null);
      }

      if (state === 'CONNECTED' && pendingOnlineRef.current) {
        const { side, gamesToWin } = pendingOnlineRef.current;
        pendingOnlineRef.current = null;
        ctrl.startOnlineMatch(side, gamesToWin);
      }
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        e.preventDefault();
        ctrl.triggerSwing();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    // 招待 URL (?room=TT-XXXX) アクセス時は自動で入室試行
    let autoJoinTimer: number | null = null;
    if (initialJoinCode) {
      autoJoinTimer = window.setTimeout(() => {
        pendingOnlineRef.current = { side: -1, gamesToWin: 1 };
        void ctrl.joinOnlineRoom(initialJoinCode).catch((err: unknown) => {
          pendingOnlineRef.current = null;
          setConnError(
            err instanceof Error ? err.message : '参加に失敗しました',
          );
        });
      }, 120);
    }

    return () => {
      if (autoJoinTimer !== null) {
        clearTimeout(autoJoinTimer);
      }
      window.removeEventListener('keydown', onKeyDown);
      unsubHud();
      unsubPopup();
      unsubConn();
      ctrl.dispose();
      controllerRef.current = null;
    };
  }, [initialJoinCode]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-no-swing="true"]')) return;
    controllerRef.current?.triggerSwing();
  };

  const handleUpdateSettings = (partial: Partial<GameSettings>) => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    ctrl.updateSettings(partial);
    setSettings(ctrl.getSettings());
  };

  const handleStartCpu = (difficulty: CpuDifficulty, gamesToWin: number) => {
    controllerRef.current?.startCpuMatch(difficulty, gamesToWin);
  };

  const handleCreateRoom = async (gamesToWin: number) => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    setConnError(null);
    pendingOnlineRef.current = { side: 1, gamesToWin };
    try {
      const code = await ctrl.hostOnlineRoom();
      setRoomCode(code);
    } catch (err) {
      pendingOnlineRef.current = null;
      setConnError(
        err instanceof Error ? err.message : 'ルーム作成に失敗しました',
      );
    }
  };

  const handleJoinRoom = async (code: string) => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    setConnError(null);
    pendingOnlineRef.current = { side: -1, gamesToWin: 1 };
    try {
      await ctrl.joinOnlineRoom(code);
    } catch (err) {
      pendingOnlineRef.current = null;
      setConnError(err instanceof Error ? err.message : '参加に失敗しました');
    }
  };

  const handleCancelOnline = () => {
    pendingOnlineRef.current = null;
    setRoomCode('');
    setConnError(null);
    controllerRef.current?.p2p.destroy();
  };

  const subscribeTimingMeter = (cb: (state: TimingMeterState) => void) => {
    if (!controllerRef.current) return () => {};
    return controllerRef.current.onTimingMeter(cb);
  };

  const isLobby = !hud || hud.mode === 'DEMO' || hud.phase === 'LOBBY';
  const isMatchOver = hud && hud.mode !== 'DEMO' && hud.phase === 'MATCH_OVER';

  return (
    <div
      className="relative h-[100dvh] w-screen overflow-hidden bg-[#070b14]"
      onPointerDown={handlePointerDown}
    >
      {/* Three.js 3D ビューポート */}
      <div ref={containerRef} className="h-full w-full" />

      {isLobby && (
        <LobbyOverlay
          settings={settings}
          connectionState={connState}
          connectionError={connError}
          roomCode={roomCode}
          initialJoinCode={initialJoinCode}
          onUpdateSettings={handleUpdateSettings}
          onStartCpu={handleStartCpu}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          onCancelOnline={handleCancelOnline}
        />
      )}

      {hud && !isLobby && (
        <MatchHud
          hud={hud}
          popup={popup}
          settings={settings}
          subscribeTimingMeter={subscribeTimingMeter}
          onToggleSound={() =>
            handleUpdateSettings({ soundEnabled: !settings.soundEnabled })
          }
          onTogglePause={() => controllerRef.current?.setPaused(!hud.isPaused)}
          onExit={() => controllerRef.current?.returnToLobby()}
        />
      )}

      {isMatchOver && hud && (
        <ResultOverlay
          hud={hud}
          onRematch={() => controllerRef.current?.requestRematch()}
          onReturnLobby={() => controllerRef.current?.returnToLobby()}
        />
      )}
    </div>
  );
};

export default App;
