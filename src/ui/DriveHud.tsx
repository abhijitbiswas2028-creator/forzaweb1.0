import type { Game } from '../game/engine';
import type { HudSnapshot, RaceResultSummary, SaveDataV2, ScreenMode } from '../game/types';
import { btn, btnPrimary, fmtCr, fmtTime, panel } from './styles';

interface DriveHudProps {
  game: Game;
  hud: HudSnapshot;
  save: SaveDataV2;
  result: RaceResultSummary | null;
  onNav: (s: ScreenMode) => void;
  onCredits: () => void;
}

const DISTRICT_LABELS: Record<HudSnapshot['district'], string> = {
  festival: 'Horizon X Festival',
  metro: 'Shin-Minato Metro',
  touge: 'Kuroshio Touge',
  rural: 'Sora Rural Valley',
  coast: 'Kaigan Coast',
};

const fmtClock = (h: number) => {
  const hr = Math.floor(h) % 24;
  const mn = Math.floor((h % 1) * 60);
  return `${String(hr).padStart(2, '0')}:${String(mn).padStart(2, '0')}`;
};

export function DriveHud({ game, hud, save, result, onNav, onCredits }: DriveHudProps) {
  const r = hud.race;
  const hold = (k: keyof Game['touch']) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      game.touch[k] = true;
    },
    onPointerUp: () => { game.touch[k] = false; },
    onPointerLeave: () => { game.touch[k] = false; },
    onPointerCancel: () => { game.touch[k] = false; },
  });
  const touchBtn = 'pointer-events-auto h-14 w-14 touch-none rounded-full border border-white/30 bg-black/45 text-lg';
  const highContrast = save.accessibility.highContrast;
  const accent = save.accessibility.colorSafe ? 'text-sky-300' : 'text-pink-400';

  return (
    <div className={`pointer-events-none fixed inset-0 ${highContrast ? 'contrast-125' : ''}`}>
      {/* Race telemetry top center */}
      {r.state !== 'free' && (
        <div className={`${panel} absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-5 px-5 py-2 text-center`}>
          <div>
            <div className="text-[10px] text-zinc-400">POS</div>
            <div className="text-2xl font-black italic">{r.position}<span className="text-xs text-zinc-400">/{r.totalRacers}</span></div>
          </div>
          <div>
            <div className="text-[10px] text-zinc-400">LAP</div>
            <div className="text-2xl font-black">{r.lap}<span className="text-xs text-zinc-400">/{r.totalLaps}</span></div>
          </div>
          <div>
            <div className="text-[10px] text-zinc-400">TIME</div>
            <div className="text-2xl font-black tabular-nums">{fmtTime(r.time)}</div>
          </div>
          <div className="max-sm:hidden">
            <div className="text-[10px] text-zinc-400">CHECKPOINT</div>
            <div className="text-2xl font-black">{Math.min(r.checkpoint, r.totalCheckpoints)}<span className="text-xs text-zinc-400">/{r.totalCheckpoints}</span></div>
          </div>
          {r.sector > 1 && r.lastSectorTime !== null && (
            <div className="max-md:hidden">
              <div className="text-[10px] text-zinc-400">SECTOR {r.sector - 1}</div>
              <div className="text-lg font-bold tabular-nums text-cyan-300">{fmtTime(r.lastSectorTime)}</div>
            </div>
          )}
        </div>
      )}

      {/* Drag Christmas Tree lights */}
      {r.discipline === 'drag' && r.state === 'countdown' && (
        <div className={`${panel} absolute left-1/2 top-24 flex -translate-x-1/2 gap-3 px-5 py-3`}>
          {[1, 2, 3, 4].map((stage) => (
            <div
              key={stage}
              className={`h-7 w-7 rounded-full border border-white/20 ${
                stage === 4
                  ? r.dragLight >= 4 ? 'bg-emerald-400 shadow-[0_0_20px_#34d399]' : 'bg-zinc-800'
                  : r.dragLight >= stage ? 'bg-amber-400 shadow-[0_0_16px_#fbbf24]' : 'bg-zinc-800'
              }`}
            />
          ))}
        </div>
      )}

      {r.state === 'countdown' && r.discipline !== 'drag' && (
        <div className="absolute inset-x-0 top-1/4 text-center text-8xl font-black italic text-amber-300 drop-shadow-lg">
          {r.count <= 0 ? 'GO!' : Math.max(1, Math.ceil(r.count))}
        </div>
      )}

      {/* District / weather / GPS pill */}
      <div className={`${panel} absolute left-3 top-[12.2rem] max-w-[14rem] px-3 py-1.5 text-[11px] max-md:top-[8.4rem]`}>
        <div className={`font-bold uppercase tracking-wider ${accent}`}>{DISTRICT_LABELS[hud.district]}</div>
        <div className="mt-0.5 flex items-center gap-2 text-zinc-300">
          <span>{fmtClock(hud.timeOfDay)}</span>
          <span>·</span>
          <span className="capitalize">{hud.weather.replace('_', ' ')}</span>
          <span>·</span>
          <span className="capitalize">{hud.season}</span>
        </div>
        {hud.gpsDistance !== null && (
          <div className="mt-1 border-t border-white/10 pt-1 text-cyan-300">
            GPS {(hud.gpsDistance / 1000).toFixed(2)} km · {hud.gpsTurn}
          </div>
        )}
      </div>

      {/* Top right quick buttons */}
      <div className="absolute right-3 top-3 flex gap-2 [&>button]:pointer-events-auto">
        <button className={btn} onClick={(e) => { e.currentTarget.blur(); onNav('map'); }}>Map (M)</button>
        <button className={btn} onClick={(e) => { e.currentTarget.blur(); game.cycleCamera(); }}>Cam (C)</button>
        <button className={btn} onClick={(e) => { e.currentTarget.blur(); game.togglePause(); }}>Menu</button>
      </div>

      {/* Toast messages & proximity prompts */}
      {hud.message && (
        <div role="status" aria-live="polite" className="absolute inset-x-0 top-24 text-center text-lg font-black italic drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]">
          {hud.message}
        </div>
      )}
      {hud.drift > 0 && (
        <div className="absolute inset-x-0 top-36 text-center text-3xl font-black italic text-cyan-300 drop-shadow-lg">
          DRIFT {hud.drift.toLocaleString()} {hud.driftMult > 1 && <span className="text-amber-300">×{hud.driftMult}</span>}
        </div>
      )}
      {hud.nearPrompt && (
        <div className={`${panel} absolute bottom-8 left-1/2 -translate-x-1/2 px-5 py-2 text-xs font-bold uppercase tracking-wider text-amber-300`}>
          {hud.nearPrompt}
        </div>
      )}
      {save.accessibility.subtitles && hud.subtitle && !hud.message && (
        <div className="absolute bottom-28 left-1/2 -translate-x-1/2 rounded bg-black/55 px-3 py-1 text-xs text-zinc-200">
          {hud.subtitle}
        </div>
      )}

      {/* Car proximity radar (accessibility feature) */}
      {save.accessibility.proximityRadar && hud.radar.length > 0 && (
        <div className="absolute bottom-44 right-3 flex h-24 w-24 items-center justify-center rounded-full border border-white/20 bg-black/55">
          <div className="h-2.5 w-1.5 rounded-sm bg-emerald-400" />
          {hud.radar.map((b, i) => (
            <div
              key={i}
              className={`absolute h-2 w-2 rounded-full ${b.kind === 'rival' ? 'bg-pink-500' : b.kind === 'mp' ? 'bg-sky-400' : 'bg-amber-400'}`}
              style={{ transform: `translate(${Math.max(-40, Math.min(40, b.dx * 1.15))}px, ${Math.max(-40, Math.min(40, -b.dz * 1.15))}px)` }}
            />
          ))}
        </div>
      )}

      {/* Speedometer & telemetry cluster */}
      <div className={`${panel} absolute bottom-3 right-3 w-60 p-3.5`}>
        <div className="flex items-end justify-between">
          <div>
            <span className="text-5xl font-black italic tabular-nums">{hud.speed}</span>
            <span className="ml-1 text-xs text-zinc-400">km/h</span>
          </div>
          <div className="text-right">
            <div className="text-4xl font-black leading-none text-amber-300">{hud.gear}</div>
            {hud.boost > 0.05 && <div className="text-[10px] font-bold text-cyan-300">BOOST {(hud.boost * 100).toFixed(0)}%</div>}
          </div>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded bg-white/10">
          <div
            className={`h-full transition-all duration-75 ${hud.rpm > hud.redline * 0.9 ? (save.accessibility.colorSafe ? 'bg-amber-300' : 'bg-red-500') : save.accessibility.colorSafe ? 'bg-sky-400' : 'bg-pink-500'}`}
            style={{ width: `${Math.min(100, (hud.rpm / Math.max(1000, hud.redline)) * 100)}%` }}
          />
        </div>
        <div className="mt-1 flex justify-between text-[10px] text-zinc-400">
          <span>{hud.rpm} rpm</span>
          <span className="uppercase">{hud.surface.replace('_', ' ')} · {hud.camera}</span>
        </div>
        <div className="mt-2 flex items-center gap-1.5 text-[9px] font-bold uppercase tracking-wider">
          <span className={`rounded px-1.5 py-0.5 ${hud.absActive ? 'bg-amber-400 text-black' : 'bg-white/10 text-zinc-500'}`}>ABS</span>
          <span className={`rounded px-1.5 py-0.5 ${hud.tcsActive ? 'bg-amber-400 text-black' : 'bg-white/10 text-zinc-500'}`}>TCS</span>
          <span className={`rounded px-1.5 py-0.5 ${hud.escActive ? 'bg-amber-400 text-black' : 'bg-white/10 text-zinc-500'}`}>ESC</span>
          {hud.autoDrive && <span className="rounded bg-cyan-400 px-1.5 py-0.5 text-black">AUTO</span>}
          <span className="ml-auto text-zinc-400">DMG {hud.damage}%</span>
        </div>
        <div className="mt-1.5 flex justify-between text-xs text-zinc-400">
          <span className={hud.indicator === -1 ? 'text-amber-400' : 'text-zinc-600'}>◀</span>
          <span className={hud.lights ? 'text-sky-300' : 'text-zinc-600'}>☼ lights</span>
          <span className="text-[10px]">CR {hud.credits.toLocaleString()}</span>
          <span className={hud.indicator === 1 ? 'text-amber-400' : 'text-zinc-600'}>▶</span>
        </div>
      </div>

      {/* Touch controls (shown only on coarse pointer devices) */}
      <div className="absolute bottom-3 left-3 flex gap-2 [@media(pointer:fine)]:hidden">
        <button className={touchBtn} {...hold('left')}>◀</button>
        <button className={touchBtn} {...hold('right')}>▶</button>
      </div>
      <div className="absolute bottom-44 left-3 flex gap-2 [@media(pointer:fine)]:hidden">
        <button className={touchBtn} {...hold('hand')}>⤿</button>
        <button className={touchBtn} {...hold('down')}>▼</button>
        <button className={touchBtn} {...hold('up')}>▲</button>
      </div>

      {/* Post-race results modal */}
      {result && (
        <div role="dialog" aria-modal="true" aria-label="Race Results" className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-black/75 p-4">
          <div className={`${panel} w-full max-w-lg space-y-4 p-6`}>
            <div className="flex items-start justify-between">
              <div>
                <div className="text-[11px] uppercase tracking-widest text-pink-400">{result.discipline.replace('_', ' ')} Complete</div>
                <h2 className="text-2xl font-black italic">{result.eventName}</h2>
              </div>
              <div className="text-right">
                <div className="text-4xl font-black italic text-amber-300">P{result.position}</div>
                <div className="text-[10px] text-zinc-400">of {result.totalRacers}</div>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 rounded-xl bg-white/5 p-3 text-center text-xs">
              <div><div className="text-zinc-400">Time</div><div className="text-base font-bold tabular-nums">{fmtTime(result.time)}</div></div>
              <div><div className="text-zinc-400">Credits</div><div className="text-base font-bold text-amber-300">+{fmtCr(result.creditsEarned)}</div></div>
              <div><div className="text-zinc-400">XP</div><div className="text-base font-bold text-cyan-300">+{result.xpEarned}</div></div>
            </div>
            {result.reactionTime !== null && (
              <div className="text-xs text-zinc-300">Reaction time: <b>{(result.reactionTime * 1000).toFixed(0)} ms</b> {result.trapSpeed ? `· Trap: ${result.trapSpeed} km/h` : ''}</div>
            )}
            <div className="space-y-1 text-xs">
              {result.standings.map((s) => (
                <div key={`${s.position}_${s.name}`} className={`flex justify-between rounded px-2.5 py-1.5 ${s.isPlayer ? 'bg-pink-500/20 font-bold' : 'bg-white/5'}`}>
                  <span>P{s.position} · {s.name}</span>
                  <span className="tabular-nums">{s.time !== null ? fmtTime(s.time) : (s.status ?? 'Running')}</span>
                </div>
              ))}
            </div>
            {result.leveledUp && <div className="rounded-lg bg-amber-500/20 px-3 py-2 text-xs font-bold text-amber-300">Promoted to {result.newTierName}!</div>}
            {result.unlockedAchievements.length > 0 && (
              <div className="rounded-lg bg-cyan-500/15 px-3 py-2 text-xs text-cyan-200">
                Achievements unlocked: {result.unlockedAchievements.join(', ')}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button className={btnPrimary} onClick={() => void game.startEvent(result.eventId)}>Race Again</button>
              <button className={btn} onClick={() => game.startFreeRoam()}>Free Roam</button>
              <button className={btn} onClick={() => onNav('events')}>Events</button>
              <button className={btn} onClick={() => onNav('garage')}>Garage</button>
            </div>
          </div>
        </div>
      )}

      {/* Pause menu */}
      {hud.paused && !result && (
        <div role="dialog" aria-modal="true" aria-label="Paused" className="pointer-events-auto fixed inset-0 z-20 flex items-center justify-center bg-black/65 p-4">
          <div className={`${panel} w-full max-w-md space-y-4 p-6`}>
            <h2 className="text-2xl font-black italic">PAUSED</h2>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-zinc-300">
              {[
                [`${save.keys.throttle}/${save.keys.left}/${save.keys.brake}/${save.keys.right} · Arrows`, 'Drive / Gamepad'],
                [save.keys.handbrake, 'Handbrake / Drift'],
                [`${save.keys.shiftDown} / ${save.keys.shiftUp}`, 'Shift Down / Up (Manual)'],
                [save.keys.camera, 'Cycle 6 Cameras'],
                ['B', 'Look Back'],
                [`${save.keys.lights} / ${save.keys.indLeft} / ${save.keys.indRight}`, 'Lights / Indicators'],
                [save.keys.map, 'Interactive World Map'],
                [`${save.keys.repair} / ${save.keys.reset}`, 'Repair / Return to Road'],
                ['F3', 'Dev Diagnostics Overlay'],
                [`${save.keys.pause} / P`, 'Pause'],
              ].map(([k, d]) => (
                <div key={k} className="contents">
                  <kbd className="text-amber-300">{k}</kbd>
                  <span>{d}</span>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <button className={btnPrimary} onClick={() => game.togglePause()}>Resume</button>
              <button className={btn} onClick={() => { game.repair(); game.togglePause(); }}>Repair</button>
              <button className={btn} onClick={() => onNav('map')}>World Map</button>
              <button className={btn} onClick={() => onNav('garage')}>Garage</button>
              <button className={btn} onClick={() => onNav('settings')}>Settings</button>
              <button className={btn} onClick={() => onNav('menu')}>Main Menu</button>
              <button className={btn} onClick={onCredits}>Credits</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
