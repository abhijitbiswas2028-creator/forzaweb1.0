import type { Game } from '../game/engine';
import { getTierForXp } from '../game/progression';
import type { EngineStatus, SaveDataV2, ScreenMode } from '../game/types';
import { btn, btnPrimary, fmtCr, panel } from './styles';

export function Logo({ big }: { big?: boolean }) {
  return (
    <h1 className={`font-black italic leading-none tracking-tighter ${big ? 'text-5xl md:text-6xl' : 'text-2xl'}`}>
      FORZA <span className="text-pink-500">HORIZON</span>{' '}
      <span className="bg-gradient-to-br from-amber-300 to-pink-500 bg-clip-text pr-2 text-transparent">X</span>
    </h1>
  );
}

interface MainMenuProps {
  game: Game;
  status: EngineStatus;
  save: SaveDataV2;
  onNav: (s: ScreenMode) => void;
  onCredits: () => void;
}

export function MainMenu({ game, status, save, onNav, onCredits }: MainMenuProps) {
  const tierInfo = getTierForXp(save.xp);
  const ready = status.worldReady && status.physicsReady && !status.carLoading;

  const navItems: { label: string; screen: ScreenMode; desc: string }[] = [
    { label: 'Race Events', screen: 'events', desc: 'Circuit, Street, Touge, Drag, Drift, Rally' },
    { label: 'Garage & Tuning', screen: 'garage', desc: '19 cars, Paint, Upgrades & Pro Tuning' },
    { label: 'World Map & GPS', screen: 'map', desc: 'Akagi Bay routes & Fast Travel' },
    { label: 'Campaign', screen: 'campaign', desc: 'Festival tiers, Journal & Achievements' },
    { label: 'Properties', screen: 'properties', desc: 'Garages & customizable showrooms' },
    { label: 'EventLab', screen: 'eventlab', desc: 'Create & validate custom races' },
    { label: 'Multiplayer', screen: 'multiplayer', desc: 'Live WebSocket rooms & convoys' },
    { label: 'Settings', screen: 'settings', desc: 'Graphics, Weather, Assists & Accessibility' },
  ];

  return (
    <div className="pointer-events-none fixed inset-0 flex flex-col justify-between overflow-y-auto p-6">
      <div className="pointer-events-auto flex flex-wrap items-start justify-between gap-4">
        <div>
          <Logo big />
          <p className="mt-1.5 text-xs uppercase tracking-[0.25em] text-amber-300/90">
            Akagi Bay &amp; Kuroshio Region · Japan-Inspired Open World
          </p>
        </div>
        <div className={`${panel} flex items-center gap-4 px-4 py-2.5 text-xs`}>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-zinc-400">{tierInfo.tier.name}</div>
            <div className="font-bold">{save.playerName}</div>
          </div>
          <div className="h-7 w-px bg-white/15" />
          <div>
            <div className="text-[10px] uppercase tracking-wider text-zinc-400">Credits</div>
            <div className="font-bold tabular-nums text-amber-300">{fmtCr(save.credits)}</div>
          </div>
          <div className="h-7 w-px bg-white/15" />
          <div>
            <div className="text-[10px] uppercase tracking-wider text-zinc-400">Renderer</div>
            <div className="font-mono text-[11px] uppercase text-cyan-300">
              {status.backend}{status.webgpuAvailable ? ' (WebGPU ready)' : ''}
            </div>
          </div>
        </div>
      </div>

      <div className="pointer-events-auto flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className={`${panel} w-full max-w-md space-y-3 p-5`}>
          {!ready && (
            <div>
              <div className="flex justify-between text-[11px] text-zinc-300">
                <span className="truncate">{status.loadingLabel || 'Streaming Akagi Bay...'}</span>
                <span>{Math.round(status.progress * 100)}%</span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded bg-white/10">
                <div className="h-full bg-gradient-to-r from-pink-500 to-amber-300 transition-all" style={{ width: `${Math.max(4, status.progress * 100)}%` }} />
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-2.5">
            <button className={`${btnPrimary} flex-1 !py-3 !text-sm`} disabled={!ready} onClick={() => game.startFreeRoam()}>
              Continue Free Roam
            </button>
            <button className={`${btn} !border-pink-400/60 !px-5 !py-3 !text-sm`} disabled={!ready} onClick={() => void game.startEvent('evt_festival_circuit')}>
              Quick Race ▶
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
            <span>Physics: Rapier 3D WASM · 60 Hz fixed</span>
            <button className="cursor-pointer underline hover:text-white" onClick={onCredits}>Credits &amp; Licences</button>
          </div>
          {status.failed > 0 && <div className="text-xs text-amber-400">{status.failed} asset(s) failed to load.</div>}
        </div>

        <div className="grid w-full max-w-2xl grid-cols-2 gap-2 sm:grid-cols-4">
          {navItems.map((item) => (
            <button
              key={item.screen}
              onClick={() => onNav(item.screen)}
              className={`${panel} cursor-pointer p-3 text-left transition hover:border-pink-400/70 hover:bg-white/10`}
            >
              <div className="text-xs font-bold uppercase tracking-wider text-white">{item.label}</div>
              <div className="mt-1 text-[10px] leading-snug text-zinc-400">{item.desc}</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
