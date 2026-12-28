import { useEffect, useRef, useState } from 'react';
import type { Game } from '../game/engine';
import { LAKE, WORLD_ACTIVITIES, type WorldActivity } from '../game/roadGraph';
import type { SaveDataV2, ScreenMode } from '../game/types';
import { btn, btnPrimary, panel } from './styles';

interface WorldMapProps {
  game: Game;
  save: SaveDataV2;
  onNav: (s: ScreenMode) => void;
}

const KIND_COLOR: Record<WorldActivity['kind'], string> = {
  landmark: '#38bdf8',
  speed_trap: '#f43f5e',
  drift_zone: '#22d3ee',
  danger_sign: '#f97316',
  barn_find: '#eab308',
  property: '#a855f7',
};

export function WorldMap({ game, save, onNav }: WorldMapProps) {
  const cvRef = useRef<HTMLCanvasElement>(null);
  const [selected, setSelected] = useState<WorldActivity | null>(WORLD_ACTIVITIES[0]);
  const [zoom, setZoom] = useState(1.0);
  const [filter, setFilter] = useState<'all' | WorldActivity['kind']>('all');

  useEffect(() => {
    const cv = cvRef.current;
    if (!cv) return;
    const g = cv.getContext('2d')!;
    const W = cv.width;
    const H = cv.height;
    const scale = (Math.min(W, H) / 1850) * zoom;

    g.clearRect(0, 0, W, H);
    g.fillStyle = '#090d14';
    g.fillRect(0, 0, W, H);
    g.save();
    g.translate(W / 2, H / 2);
    g.scale(scale, -scale); // +Z north up

    // Akagi Bay
    g.fillStyle = '#0c4a6e';
    g.beginPath();
    g.arc(LAKE.x, LAKE.z, LAKE.r, 0, Math.PI * 2);
    g.fill();

    // District labels tint zones
    g.fillStyle = 'rgba(236,72,153,0.08)';
    g.fillRect(360, -280, 420, 560); // Metro

    // Road graph segments
    for (const seg of game.graph.segmentList) {
      const discovered = save.discoveredRoads.includes(seg.id);
      g.strokeStyle = seg.surface === 'gravel' ? '#a16207' : discovered ? '#e2e8f0' : '#475569';
      g.lineWidth = seg.halfWidth * 2.2;
      g.lineCap = 'round';
      g.beginPath();
      seg.samples.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.z) : g.lineTo(p.x, p.z)));
      g.stroke();
    }

    // Active GPS route
    if (game.activeGps?.waypoints.length) {
      g.strokeStyle = '#22d3ee';
      g.lineWidth = 16;
      g.beginPath();
      game.activeGps.waypoints.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.z) : g.lineTo(p.x, p.z)));
      g.stroke();
    }

    // Activity pins
    for (const a of WORLD_ACTIVITIES) {
      if (filter !== 'all' && a.kind !== filter) continue;
      g.fillStyle = KIND_COLOR[a.kind];
      g.beginPath();
      g.arc(a.x, a.z, selected?.id === a.id ? 26 : 18, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#000';
      g.lineWidth = 4;
      g.stroke();
    }

    // Player marker
    const pt = game.physics?.vehicles.get('player')?.telemetry;
    if (pt) {
      g.fillStyle = '#4ade80';
      g.beginPath();
      g.arc(pt.pos.x, pt.pos.z, 22, 0, Math.PI * 2);
      g.fill();
    }

    g.restore();

    // Crisp district labels in screen space
    g.font = 'bold 13px sans-serif';
    g.fillStyle = 'rgba(255,255,255,0.68)';
    const label = (txt: string, x: number, z: number) => {
      g.fillText(txt, W / 2 + x * scale - 42, H / 2 - z * scale);
    };
    label('KUROSHIO TOUGE', -40, 740);
    label('SHIN-MINATO METRO', 560, 0);
    label('HORIZON FESTIVAL', -60, -580);
    label('SORA VALLEY', -560, 120);
    label('KAIGAN COAST', 340, -450);
  }, [game, save.discoveredRoads, selected, zoom, filter]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const cv = cvRef.current;
    if (!cv) return;
    const rect = cv.getBoundingClientRect();
    const cx = ((e.clientX - rect.left) / rect.width) * cv.width;
    const cy = ((e.clientY - rect.top) / rect.height) * cv.height;
    const scale = (Math.min(cv.width, cv.height) / 1850) * zoom;
    const wx = (cx - cv.width / 2) / scale;
    const wz = -(cy - cv.height / 2) / scale;

    const near = WORLD_ACTIVITIES.find((a) => Math.hypot(a.x - wx, a.z - wz) < 55);
    if (near) {
      setSelected(near);
    } else {
      game.setGpsDestination(wx, wz, 'Custom Pin');
    }
  };

  return (
    <div className="fixed inset-0 z-20 flex flex-col bg-[#06090f]/95 p-4 md:flex-row md:gap-4">
      <div className="relative flex-1 overflow-hidden rounded-2xl border border-white/15 bg-[#090d14]">
        <canvas ref={cvRef} width={1100} height={820} onClick={handleCanvasClick} className="h-full w-full cursor-crosshair object-contain" />
        <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
          <button className={btn} onClick={() => onNav('drive')}>◀ Back to Drive</button>
          <button className={btn} onClick={() => setZoom((z) => Math.min(2.2, z + 0.25))}>+</button>
          <button className={btn} onClick={() => setZoom((z) => Math.max(0.75, z - 0.25))}>−</button>
          {game.activeGps && <button className={btn} onClick={() => game.clearGps()}>Clear GPS</button>}
        </div>
        <div className="absolute bottom-3 left-3 flex flex-wrap gap-1">
          {(['all', 'landmark', 'speed_trap', 'drift_zone', 'danger_sign', 'barn_find', 'property'] as const).map((k) => (
            <button key={k} onClick={() => setFilter(k)} className={`${btn} !px-2 !py-1 !text-[10px] ${filter === k ? '!bg-pink-600' : ''}`}>
              {k.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

      <div className={`${panel} mt-3 flex w-full flex-col gap-3 overflow-y-auto p-4 md:mt-0 md:w-80`}>
        <div>
          <h2 className="text-lg font-black italic">Akagi Bay GPS Map</h2>
          <p className="text-[11px] text-zinc-400">
            Roads discovered: <b className="text-white">{save.discoveredRoads.length}/{game.graph.segmentList.length}</b> ·
            Landmarks: <b className="text-white">{save.discoveredLandmarks.length}/6</b>
          </p>
          <p className="mt-1 text-[10px] text-zinc-500">Click any pin to inspect or click anywhere on the road network to plot an A* GPS route.</p>
        </div>

        {selected && (
          <div className="space-y-2 rounded-xl border border-white/10 bg-white/5 p-3">
            <div className="text-[10px] uppercase tracking-widest" style={{ color: KIND_COLOR[selected.kind] }}>
              {selected.kind.replace('_', ' ')} · {selected.district}
            </div>
            <div className="text-base font-bold">{selected.name}</div>
            <p className="text-xs text-zinc-400">{selected.description}</p>
            <div className="flex gap-2 pt-1">
              <button className={btnPrimary} onClick={() => { game.setGpsDestination(selected.x, selected.z, selected.name); onNav('drive'); }}>Set GPS</button>
              <button className={btn} onClick={() => game.fastTravel(selected.x, selected.z, `Fast traveled to ${selected.name}`)}>Fast Travel</button>
            </div>
          </div>
        )}

        <div className="space-y-1.5 text-xs">
          <div className="text-[10px] uppercase tracking-wider text-zinc-400">Locations</div>
          {WORLD_ACTIVITIES.filter((a) => filter === 'all' || a.kind === filter).map((a) => (
            <button
              key={a.id}
              onClick={() => setSelected(a)}
              className={`flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-left transition ${selected?.id === a.id ? 'bg-white/15' : 'bg-white/5 hover:bg-white/10'}`}
            >
              <span className="truncate font-semibold">{a.name}</span>
              <span className="ml-2 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: KIND_COLOR[a.kind] }} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
