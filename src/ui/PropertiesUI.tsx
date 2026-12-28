import { useState } from 'react';
import { type Game, PROPERTIES } from '../game/engine';
import type { PropertyLayout, SaveDataV2, ScreenMode } from '../game/types';
import { btn, btnPrimary, fmtCr, panel } from './styles';

interface PropertiesUIProps {
  game: Game;
  save: SaveDataV2;
  onNav: (s: ScreenMode) => void;
  refresh: () => void;
}

const PROP_ASSETS = ['tyres', 'barrel', 'cone', 'flag', 'jersey', 'hydrant'];

export function PropertiesUI({ game, save, onNav, refresh }: PropertiesUIProps) {
  const layout = game.getPropertyLayout();
  const [newProp, setNewProp] = useState('cone');
  const [gridSnap, setGridSnap] = useState(true);

  const addProp = () => {
    const rawX = (Math.random() - 0.5) * 14;
    const rawZ = -4 - Math.random() * 6;
    const x = gridSnap ? Math.round(rawX) : rawX;
    const z = gridSnap ? Math.round(rawZ) : rawZ;
    const next: PropertyLayout = {
      ...layout,
      props: [...layout.props, { id: `p_${Date.now()}`, assetId: newProp, x, z, ry: 0, scale: 1 }],
    };
    game.updatePropertyLayout(next);
    refresh();
  };

  const removeLast = () => {
    if (!layout.props.length) return;
    game.updatePropertyLayout({ ...layout, props: layout.props.slice(0, -1) });
    refresh();
  };

  return (
    <div className="pointer-events-none fixed inset-0 flex justify-between p-4">
      <div className="pointer-events-auto flex flex-col gap-3">
        <div className="flex gap-2">
          <button className={btn} onClick={() => onNav('menu')}>◀ Menu</button>
          <button className={btn} onClick={() => onNav('garage')}>Garage</button>
        </div>

        <div className={`${panel} w-80 space-y-2.5 p-4`}>
          <h2 className="text-base font-black italic">PLAYER PROPERTIES</h2>
          <div className="text-xs text-amber-300">Balance: {fmtCr(save.credits)}</div>
          {PROPERTIES.map((p) => {
            const owned = save.ownedProperties.includes(p.id);
            const active = save.activeProperty === p.id;
            return (
              <div key={p.id} className={`rounded-xl border p-3 text-xs ${active ? 'border-pink-500 bg-pink-500/15' : 'border-white/10 bg-white/5'}`}>
                <div className="font-bold">{p.name}</div>
                <div className="text-[10px] text-zinc-400">{p.district} · {p.slots} showcase slots</div>
                <p className="mt-1 text-[11px] text-zinc-300">{p.description}</p>
                <button
                  className={`${owned ? btn : btnPrimary} mt-2 w-full !py-1.5`}
                  disabled={!owned && save.credits < p.price}
                  onClick={() => { game.buyProperty(p.id); refresh(); }}
                >
                  {active ? 'Active Showroom' : owned ? 'Enter Showroom' : `Purchase · ${fmtCr(p.price)}`}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <div className={`${panel} pointer-events-auto h-fit w-72 space-y-3 p-4`}>
        <h3 className="text-sm font-black uppercase tracking-wider text-pink-400">Showroom &amp; Estate Editor</h3>
        <div>
          <div className="mb-1 text-[10px] uppercase tracking-wider text-zinc-400">Lighting Mood</div>
          <div className="grid grid-cols-2 gap-1">
            {(['showroom', 'sunset', 'neon', 'daylight'] as const).map((m) => (
              <button key={m} onClick={() => { game.updatePropertyLayout({ ...layout, lighting: m }); refresh(); }} className={`${btn} !text-[10px] ${layout.lighting === m ? '!bg-pink-600' : ''}`}>
                {m}
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="mb-1 text-[10px] uppercase tracking-wider text-zinc-400">Floor Surface</div>
          <div className="grid grid-cols-2 gap-1">
            {(['slate', 'concrete', 'wood', 'checkered'] as const).map((f) => (
              <button key={f} onClick={() => { game.updatePropertyLayout({ ...layout, floor: f }); refresh(); }} className={`${btn} !text-[10px] ${layout.floor === f ? '!bg-pink-600' : ''}`}>
                {f}
              </button>
            ))}
          </div>
        </div>
        <div className="border-t border-white/10 pt-2">
          <div className="mb-1 text-[10px] uppercase tracking-wider text-zinc-400">Place Prop ({layout.props.length} placed)</div>
          <div className="flex gap-1.5">
            <select value={newProp} onChange={(e) => setNewProp(e.target.value)} className="flex-1 rounded-lg border border-white/15 bg-zinc-900 p-1.5 text-xs text-white">
              {PROP_ASSETS.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
            <button className={btn} onClick={addProp}>+ Add</button>
          </div>
          <label className="mt-2 flex items-center gap-2 text-[11px] text-zinc-300">
            <input type="checkbox" checked={gridSnap} onChange={(e) => setGridSnap(e.target.checked)} />
            Grid snapping (1 m)
          </label>
          <div className="mt-2 flex gap-1.5">
            <button className={`${btn} flex-1`} onClick={() => { game.undoPropertyLayout(); refresh(); }}>Undo</button>
            <button className={`${btn} flex-1`} onClick={() => { game.redoPropertyLayout(); refresh(); }}>Redo</button>
            <button className={`${btn} flex-1`} onClick={removeLast}>Remove</button>
          </div>
        </div>
      </div>
    </div>
  );
}
