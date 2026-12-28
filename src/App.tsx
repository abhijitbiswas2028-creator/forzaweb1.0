import { useEffect, useRef, useState } from 'react';
import { Game } from './game/engine';
import type { MpSnapshot } from './game/multiplayer';
import type { DiagnosticsSnapshot, EngineStatus, HudSnapshot, RaceResultSummary, SaveDataV2, ScreenMode } from './game/types';
import { CampaignUI } from './ui/CampaignUI';
import { CreditsModal } from './ui/CreditsModal';
import { DiagnosticsOverlay } from './ui/DiagnosticsOverlay';
import { DriveHud } from './ui/DriveHud';
import { EventLabUI } from './ui/EventLabUI';
import { EventsUI } from './ui/EventsUI';
import { GarageUI } from './ui/GarageUI';
import { Logo, MainMenu } from './ui/MainMenu';
import { MultiplayerUI } from './ui/MultiplayerUI';
import { PropertiesUI } from './ui/PropertiesUI';
import { SettingsUI } from './ui/SettingsUI';
import { WorldMap } from './ui/WorldMap';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);

  const [status, setStatus] = useState<EngineStatus | null>(null);
  const [save, setSave] = useState<SaveDataV2 | null>(null);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [result, setResult] = useState<RaceResultSummary | null>(null);
  const [diag, setDiag] = useState<DiagnosticsSnapshot | null>(null);
  const [mp, setMp] = useState<MpSnapshot>({
    status: 'disconnected',
    serverUrl: 'ws://localhost:8787',
    room: 'akagi-main',
    playerId: null,
    pingMs: null,
    error: null,
    players: [],
    messages: [],
  });
  const [credits, setCredits] = useState(false);
  const [, bump] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let g: Game;
    try {
      g = new Game(canvas);
    } catch (e) {
      console.error(e);
      setStatus({
        screen: 'menu',
        carLoading: false,
        worldReady: false,
        physicsReady: false,
        progress: 0,
        loadingLabel: '',
        interior: false,
        failed: 0,
        error: 'WebGL2 is not available in this browser.',
        backend: 'webgl2',
        webgpuAvailable: false,
      });
      return;
    }

    gameRef.current = g;
    if (import.meta.env.DEV) {
      (window as unknown as { game?: Game }).game = g;
    }
    g.onStatus = setStatus;
    g.onSaveChange = setSave;
    g.onHud = setHud;
    g.onResult = setResult;
    g.onDiagnostics = setDiag;
    g.onMpChange = setMp;
    setStatus(g.status);
    setSave(g.save);
    void g.init();

    return () => {
      g.dispose();
      gameRef.current = null;
      if (import.meta.env.DEV) {
        delete (window as unknown as { game?: Game }).game;
      }
    };
  }, []);

  const game = gameRef.current;
  const refresh = () => bump((n) => n + 1);
  const onNav = (screen: ScreenMode) => {
    if (!game) return;
    game.setScreen(screen);
    refresh();
  };

  const textSizeClass =
    save?.accessibility.textSize === 'xlarge' ? 'text-lg' :
    save?.accessibility.textSize === 'large' ? 'text-base' : '';

  return (
    <div className={`fixed inset-0 select-none overflow-hidden bg-[#0b0d12] font-sans text-white ${textSizeClass}`}>
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full touch-none" />

      {status?.error && (
        <div className="fixed inset-x-0 top-1/2 z-50 -translate-y-1/2 text-center text-red-400">
          {status.error}
        </div>
      )}

      {game && status && save && status.screen === 'menu' && (
        <MainMenu game={game} status={status} save={save} onNav={onNav} onCredits={() => setCredits(true)} />
      )}

      {game && status && save && status.screen === 'garage' && (
        <GarageUI game={game} status={status} save={save} onNav={onNav} refresh={refresh} />
      )}

      {game && status && save && status.screen === 'drive' && (
        <>
          <MiniMap game={game} />
          {hud && (
            <DriveHud game={game} hud={hud} save={save} result={result} onNav={onNav} onCredits={() => setCredits(true)} />
          )}
        </>
      )}

      {game && save && status?.screen === 'map' && <WorldMap game={game} save={save} onNav={onNav} />}
      {game && save && status?.screen === 'events' && <EventsUI game={game} save={save} onNav={onNav} />}
      {game && save && status?.screen === 'campaign' && <CampaignUI save={save} onNav={onNav} totalRoads={game.graph.segmentList.length} />}
      {game && save && status?.screen === 'properties' && <PropertiesUI game={game} save={save} onNav={onNav} refresh={refresh} />}
      {game && save && status?.screen === 'eventlab' && <EventLabUI game={game} save={save} onNav={onNav} refresh={refresh} />}
      {game && save && status?.screen === 'multiplayer' && <MultiplayerUI game={game} save={save} mp={mp} onNav={onNav} />}
      {game && status && save && status.screen === 'settings' && <SettingsUI game={game} status={status} save={save} onNav={onNav} refresh={refresh} />}

      {(!status || (status.carLoading && !game?.car)) && !status?.error && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0b0d12]">
          <Logo big />
          <p className="mt-4 animate-pulse text-sm text-zinc-400">Initializing Forza Horizon X...</p>
        </div>
      )}

      {save?.showDiagnostics && diag && <DiagnosticsOverlay data={diag} />}
      {credits && <CreditsModal onClose={() => setCredits(false)} />}
    </div>
  );
}

function MiniMap({ game }: { game: Game }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    game.minimap = ref.current;
    return () => {
      game.minimap = null;
    };
  }, [game]);
  return (
    <canvas
      ref={ref}
      width={360}
      height={360}
      role="button"
      tabIndex={0}
      aria-label="Open interactive GPS World Map"
      onClick={() => game.setScreen('map')}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          game.setScreen('map');
        }
      }}
      title="Click to open interactive GPS World Map"
      className="pointer-events-auto absolute left-3 top-3 h-44 w-44 cursor-pointer rounded-full border-2 border-white/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400 max-md:h-28 max-md:w-28"
    />
  );
}
