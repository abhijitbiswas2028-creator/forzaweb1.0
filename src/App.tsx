import { useEffect, useRef, useState } from 'react';
import { Game, Hud, Status } from './game/engine';
import { credit, MANIFEST, thumbUrl, VEHICLES, WHEEL_OPTIONS } from './game/registry';

const PAINTS = ['#c8102e', '#ff6a00', '#ffcc00', '#0a8f4a', '#00a3e0', '#1d3fbf', '#6d28d9', '#ec4899', '#f4f4f5', '#8b929c', '#111114'];
const RIMS = ['#e5e7eb', '#c9a227', '#b91c1c', '#2563eb', '#27272a'];
const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;
const panel = 'rounded-2xl border border-white/10 bg-black/60 backdrop-blur-md';
const btn = 'cursor-pointer rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold uppercase tracking-wider transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40';

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [hud, setHud] = useState<Hud | null>(null);
  const [credits, setCredits] = useState(false);
  const [, bump] = useState(0);

  useEffect(() => {
    let g: Game;
    try {
      g = new Game(canvas.current!);
    } catch (e) {
      console.error(e);
      setStatus({ mode: 'garage', carLoading: false, worldReady: false, progress: 0, loadingLabel: '', interior: false, failed: 0, error: 'WebGL is not available in this browser.' });
      return;
    }
    gameRef.current = g;
    (window as unknown as { game: Game }).game = g;
    g.onStatus = setStatus;
    g.onHud = setHud;
    void g.init();
    return () => g.dispose();
  }, []);

  const game = gameRef.current;
  const driving = status?.mode === 'drive';

  return (
    <div className="fixed inset-0 select-none overflow-hidden bg-[#0b0d12] font-sans text-white">
      <canvas ref={canvas} className="absolute inset-0 h-full w-full touch-none" />
      {status?.error && <div className="absolute inset-x-0 top-1/2 text-center text-red-400">{status.error}</div>}
      {game && status && !driving && <Garage game={game} status={status} refresh={() => bump((n) => n + 1)} onCredits={() => setCredits(true)} />}
      {game && driving && hud && <DriveHud game={game} hud={hud} onCredits={() => setCredits(true)} />}
      {game && driving && <MiniMap game={game} />}
      {(!status || (status.carLoading && !game?.car)) && !status?.error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0b0d12]">
          <Logo big />
          <p className="mt-4 animate-pulse text-sm text-zinc-400">Loading your vehicle…</p>
        </div>
      )}
      {credits && <Credits onClose={() => setCredits(false)} />}
    </div>
  );
}

function Logo({ big }: { big?: boolean }) {
  return (
    <h1 className={`font-black italic leading-none tracking-tighter ${big ? 'text-5xl' : 'text-2xl'}`}>
      FORZA <span className="text-pink-500">HORIZON</span> <span className="bg-gradient-to-br from-amber-300 to-pink-500 bg-clip-text pr-2 text-transparent">X</span>
    </h1>
  );
}

function Stat({ label, value, pct }: { label: string; value: string; pct: number }) {
  return (
    <div>
      <div className="flex justify-between text-[11px] uppercase tracking-wider text-zinc-400"><span>{label}</span><span className="text-white">{value}</span></div>
      <div className="mt-1 h-1.5 rounded bg-white/10"><div className="h-full rounded bg-gradient-to-r from-pink-500 to-amber-300" style={{ width: `${Math.min(100, pct)}%` }} /></div>
    </div>
  );
}

function Garage({ game, status, refresh, onCredits }: { game: Game; status: Status; refresh: () => void; onCredits: () => void }) {
  const car = game.car;
  const id = game.save.car;
  const spec = VEHICLES.find((v) => v.id === id)!;
  const custom = game.custom();
  const info = credit(id);
  const [cat, setCat] = useState('All');
  const cats = ['All', ...new Set(VEHICLES.map((v) => v.category))];
  const set = async (p: Parameters<Game['setCustom']>[0]) => { await game.setCustom(p); refresh(); };

  return (
    <>
      <div className="pointer-events-none absolute left-5 top-4">
        <Logo />
        <p className="mt-1 text-xs text-zinc-400">Garage · drag to {status.interior ? 'look around' : 'rotate'} · scroll to zoom</p>
      </div>

      <div className={`${panel} absolute right-3 top-3 flex max-h-[calc(100%-14rem)] w-72 flex-col gap-3 overflow-y-auto p-4 max-md:top-20 max-md:max-h-[38%] max-md:w-60`}>
        <div>
          <p className="text-[11px] uppercase tracking-widest text-pink-400">{spec.category}</p>
          <h2 className="text-lg font-bold leading-tight">{spec.name}</h2>
        </div>
        <Stat label="Top speed" value={`${spec.top} km/h`} pct={spec.top / 4.1} />
        <Stat label="Acceleration" value={`${(27.8 / spec.accel + 0.3).toFixed(1)} s 0–100`} pct={spec.accel * 8.5} />
        <Stat label="Grip" value={`${spec.grip.toFixed(2)} g`} pct={spec.grip * 58} />
        <Stat label="Off-road" value={`${Math.round(spec.offroad * 10)}/10`} pct={spec.offroad * 100} />

        <div className="flex gap-2">
          <button className={`${btn} flex-1 ${!status.interior ? '!bg-pink-600' : ''}`} onClick={() => game.setInterior(false)}>Exterior</button>
          <button className={`${btn} flex-1 ${status.interior ? '!bg-pink-600' : ''}`} disabled={!spec.eye} onClick={() => game.setInterior(true)}>Interior</button>
        </div>
        {!spec.eye && <p className="-mt-1 text-[11px] text-zinc-500">This model has no usable cockpit, so there is no driver view.</p>}

        <div>
          <p className="mb-1.5 text-[11px] uppercase tracking-wider text-zinc-400">Paint {car && !car.paintMats.length && '(fixed livery)'}</p>
          <div className="flex flex-wrap gap-1.5">
            <button className={`${btn} !px-2 !py-0.5`} onClick={() => set({ paint: null })}>Stock</button>
            {PAINTS.map((c) => (
              <button key={c} aria-label={`paint ${c}`} disabled={!car?.paintMats.length} onClick={() => set({ paint: c })} className={`h-6 w-6 cursor-pointer rounded-full border-2 disabled:opacity-20 ${custom.paint === c ? 'border-white' : 'border-white/20'}`} style={{ background: c }} />
            ))}
          </div>
        </div>
        <label className="text-[11px] uppercase tracking-wider text-zinc-400">
          Wheels
          <select value={custom.wheels} onChange={(e) => set({ wheels: e.target.value })} className="mt-1 w-full rounded-lg border border-white/15 bg-zinc-900 p-1.5 text-sm normal-case text-white">
            {WHEEL_OPTIONS.filter((o) => o.id !== id).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </label>
        <div>
          <p className="mb-1.5 text-[11px] uppercase tracking-wider text-zinc-400">Rim colour</p>
          <div className="flex gap-1.5">
            <button className={`${btn} !px-2 !py-0.5`} onClick={() => set({ rim: null })}>Stock</button>
            {RIMS.map((c) => <button key={c} aria-label={`rim ${c}`} onClick={() => set({ rim: c })} className={`h-6 w-6 cursor-pointer rounded-full border-2 ${custom.rim === c ? 'border-white' : 'border-white/20'}`} style={{ background: c }} />)}
          </div>
        </div>
        {info && (
          <p className="border-t border-white/10 pt-2 text-[11px] leading-relaxed text-zinc-400">
            Model “{info.name}” by {info.creator} · <a className="underline" href={info.licenseUrl} target="_blank" rel="noreferrer">{info.license}</a> · <a className="underline" href={info.sourceUrl} target="_blank" rel="noreferrer">source</a> · modified · {info.triangles.toLocaleString()} tris
          </p>
        )}
      </div>

      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/70 to-transparent px-3 pb-3 pt-6">
        <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
          <div className={`flex flex-wrap gap-1 [@media(max-height:650px)]:hidden ${status.interior ? 'invisible' : ''}`}>
            {cats.map((c) => <button key={c} onClick={() => setCat(c)} className={`${btn} !px-2 !py-1 !text-[10px] ${cat === c ? '!bg-pink-600' : ''}`}>{c}</button>)}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!status.worldReady && (
              <div className="w-48 text-[11px] text-zinc-400">
                <div className="truncate">{status.loadingLabel}</div>
                <div className="mt-1 h-1.5 rounded bg-white/10"><div className="h-full rounded bg-pink-500 transition-all" style={{ width: `${status.progress * 100}%` }} /></div>
              </div>
            )}
            {status.failed > 0 && <span className="text-xs text-amber-400">{status.failed} asset(s) failed to load</span>}
            <button className={btn} onClick={() => { game.setSetting({ traffic: !game.save.traffic }); refresh(); }}>Traffic {game.save.traffic ? 'on' : 'off'}</button>
            <button className={btn} onClick={() => { game.setSetting({ quality: game.save.quality === 'high' ? 'low' : 'high' }); refresh(); }}>Quality {game.save.quality}</button>
            <button className={btn} onClick={() => { game.setSetting({ muted: !game.save.muted }); refresh(); }}>Sound {game.save.muted ? 'off' : 'on'}</button>
            <button className={btn} onClick={onCredits}>Credits</button>
            <button className={`${btn} !border-pink-400 !px-5 !py-2.5 !text-sm`} disabled={!status.worldReady || status.carLoading} onClick={() => game.startDrive(false)}>Free roam</button>
            <button className={`${btn} !border-0 !bg-gradient-to-r from-pink-600 to-amber-500 !px-6 !py-2.5 !text-sm`} disabled={!status.worldReady || status.carLoading} onClick={() => game.startDrive(true)}>Race ▶</button>
          </div>
        </div>
        <div className={`flex gap-2 overflow-x-auto pb-1 ${status.interior ? 'hidden' : ''}`}>
          {VEHICLES.filter((v) => cat === 'All' || v.category === cat).map((v) => (
            <button key={v.id} data-car={v.id} onClick={() => { void game.selectCar(v.id); refresh(); }} className={`w-36 [@media(max-height:650px)]:w-24 shrink-0 cursor-pointer rounded-xl border p-1.5 text-left transition ${id === v.id ? 'border-pink-500 bg-pink-500/20' : 'border-white/10 bg-white/5 hover:bg-white/10'}`}>
              <img src={thumbUrl(v.id)} alt={v.name} className="aspect-video w-full object-contain" />
              <div className="truncate text-[11px] font-semibold">{v.name}</div>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

function DriveHud({ game, hud, onCredits }: { game: Game; hud: Hud; onCredits: () => void }) {
  const r = hud.race;
  const hold = (k: keyof Game['touch']) => ({
    onPointerDown: () => (game.touch[k] = true),
    onPointerUp: () => (game.touch[k] = false),
    onPointerLeave: () => (game.touch[k] = false),
    onPointerCancel: () => (game.touch[k] = false),
  });
  const touchBtn = 'pointer-events-auto h-16 w-16 touch-none rounded-full border border-white/30 bg-black/40 text-xl';
  return (
    <div className="pointer-events-none absolute inset-0">
      {r.state !== 'free' && (
        <div className={`${panel} absolute left-1/2 top-3 flex -translate-x-1/2 gap-6 px-6 py-2 text-center`}>
          <div><div className="text-[10px] text-zinc-400">POSITION</div><div className="text-2xl font-black italic">{r.position}<span className="text-sm text-zinc-400">/5</span></div></div>
          <div><div className="text-[10px] text-zinc-400">TIME</div><div className="text-2xl font-black tabular-nums">{fmt(r.time)}</div></div>
          <div><div className="text-[10px] text-zinc-400">CHECKPOINT</div><div className="text-2xl font-black">{Math.min(r.checkpoint, 5)}<span className="text-sm text-zinc-400">/5</span></div></div>
          <div className="max-sm:hidden"><div className="text-[10px] text-zinc-400">BEST</div><div className="text-2xl font-black tabular-nums">{r.best ? fmt(r.best) : '—'}</div></div>
        </div>
      )}
      {r.state === 'countdown' && <div className="absolute inset-x-0 top-1/4 text-center text-8xl font-black italic text-amber-300 drop-shadow-lg">{Math.max(1, Math.ceil(r.count))}</div>}
      {hud.message && <div className="absolute inset-x-0 top-28 text-center text-xl font-black italic drop-shadow-[0_2px_4px_black]">{hud.message}</div>}
      {hud.drift > 0 && <div className="absolute inset-x-0 top-40 text-center text-3xl font-black italic text-cyan-300 drop-shadow-lg">DRIFT {hud.drift}</div>}

      <div className={`${panel} absolute bottom-3 right-3 w-56 p-3`}>
        <div className="flex items-end justify-between">
          <div><span className="text-5xl font-black italic tabular-nums">{hud.speed}</span><span className="ml-1 text-xs text-zinc-400">km/h</span></div>
          <div className="text-4xl font-black text-amber-300">{hud.gear}</div>
        </div>
        <div className="mt-2 h-2 rounded bg-white/10"><div className={`h-full rounded ${hud.rpm > 6800 ? 'bg-red-500' : 'bg-pink-500'}`} style={{ width: `${Math.min(100, hud.rpm / 80)}%` }} /></div>
        <div className="mt-1 flex justify-between text-[10px] text-zinc-400"><span>{hud.rpm} rpm</span><span>{hud.camera}</span></div>
        <div className="mt-2 flex items-center gap-2 text-[10px] text-zinc-400">DAMAGE <div className="h-1.5 flex-1 rounded bg-white/10"><div className="h-full rounded bg-red-500" style={{ width: `${hud.damage}%` }} /></div>{hud.damage}%</div>
        <div className="mt-1 flex justify-between text-sm"><span className={hud.indicator === -1 ? 'text-amber-400' : 'text-zinc-600'}>◀</span><span className={hud.lights ? 'text-sky-300' : 'text-zinc-600'}>☼ lights</span><span className="text-[10px] text-zinc-400">drift {hud.driftTotal}</span><span className={hud.indicator === 1 ? 'text-amber-400' : 'text-zinc-600'}>▶</span></div>
      </div>

      <div className="absolute right-3 top-3 flex gap-2 max-md:top-20 [&>button]:pointer-events-auto">
        <button className={btn} onClick={(e) => { e.currentTarget.blur(); game.cycleCamera(); }}>Camera</button>
        <button className={btn} onClick={(e) => { e.currentTarget.blur(); game.togglePause(); }}>Menu</button>
      </div>

      <div className="absolute bottom-3 left-3 flex gap-2 [@media(pointer:fine)]:hidden">
        <button className={touchBtn} {...hold('left')}>◀</button>
        <button className={touchBtn} {...hold('right')}>▶</button>
      </div>
      <div className="absolute bottom-44 right-3 flex gap-2 [@media(pointer:fine)]:hidden">
        <button className={touchBtn} {...hold('hand')}>⤿</button>
        <button className={touchBtn} {...hold('down')}>▼</button>
        <button className={touchBtn} {...hold('up')}>▲</button>
      </div>

      {hud.paused && (
        <div className="pointer-events-auto absolute inset-0 flex items-center justify-center bg-black/60">
          <div className={`${panel} w-96 max-w-[92%] space-y-3 p-6`}>
            <Logo />
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-zinc-300">
              {[['W A S D / arrows', 'drive'], ['Space', 'handbrake / drift'], ['C', 'camera'], ['Q E B', 'look left / right / back'], ['L', 'headlights'], ['Z X', 'indicators'], ['M', 'full map'], ['R', 'repair'], ['T', 'return to road'], ['Enter', 'start race'], ['Esc / P', 'pause']].map(([k, d]) => (
                <div key={k} className="contents"><kbd className="text-amber-300">{k}</kbd><span>{d}</span></div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2 pt-2">
              <button className={btn} onClick={() => game.togglePause()}>Resume</button>
              <button className={btn} onClick={() => game.toGarage()}>Garage</button>
              <button className={btn} onClick={() => { game.repair(); game.togglePause(); }}>Repair</button>
              <button className={btn} onClick={() => game.setSetting({ muted: !game.save.muted })}>Toggle sound</button>
              <button className={btn} onClick={onCredits}>Credits</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function MiniMap({ game }: { game: Game }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    game.minimap = ref.current;
    return () => { game.minimap = null; };
  }, [game]);
  return <canvas ref={ref} width={360} height={360} onClick={() => (game.bigMap = !game.bigMap)} className="absolute left-3 top-3 h-44 w-44 cursor-pointer rounded-full border-2 border-white/20 max-md:h-28 max-md:w-28" />;
}

function Credits({ onClose }: { onClose: () => void }) {
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/80 p-4">
      <div className={`${panel} flex max-h-full w-full max-w-3xl flex-col`}>
        <div className="flex items-center justify-between border-b border-white/10 p-4">
          <h2 className="text-lg font-bold">Asset credits &amp; licences</h2>
          <button className={btn} onClick={onClose}>Close</button>
        </div>
        <div className="space-y-2 overflow-y-auto p-4 text-xs text-zinc-300">
          <p className="text-zinc-400">All assets were modified (rescaled, simplified, recompressed). Sketchfab models were obtained through the Objaverse research dataset. Vehicle names and badges are trademarks of their manufacturers; no endorsement is implied. Engine audio is synthesised.</p>
          {MANIFEST.filter((a) => a.kind !== 'lod').map((a) => (
            <p key={a.id}>
              <b className="text-white">{a.name}</b> — {a.creator} — <a className="underline" href={a.licenseUrl} target="_blank" rel="noreferrer">{a.license}</a> — <a className="break-all text-pink-300 underline" href={a.sourceUrl} target="_blank" rel="noreferrer">{a.sourceUrl}</a>
            </p>
          ))}
        </div>
      </div>
    </div>
  );
}
