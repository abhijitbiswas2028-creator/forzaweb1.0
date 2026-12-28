import { useState } from 'react';
import type { Game } from '../game/engine';
import { credit, thumbUrl, VEHICLES, WHEEL_OPTIONS } from '../game/registry';
import type { EngineStatus, GarageTab, PaintFinish, SaveDataV2, ScreenMode } from '../game/types';
import { computeEffectiveSpecs, PAINT_FINISHES, UPGRADE_CATALOG, VEHICLE_PROFILES } from '../game/vehicles';
import { btn, btnPrimary, fmtCr, panel } from './styles';

const PAINTS = ['#c8102e', '#ff6a00', '#ffcc00', '#0a8f4a', '#00a3e0', '#1d3fbf', '#6d28d9', '#ec4899', '#f4f4f5', '#8b929c', '#111114'];
const RIMS = ['#e5e7eb', '#c9a227', '#b91c1c', '#2563eb', '#27272a'];
const CALIPERS = ['#dc2626', '#f59e0b', '#22c55e', '#38bdf8', '#ec4899', '#18181b'];

interface GarageUIProps {
  game: Game;
  status: EngineStatus;
  save: SaveDataV2;
  onNav: (s: ScreenMode) => void;
  refresh: () => void;
}

function StatBar({ label, value, pct }: { label: string; value: string; pct: number }) {
  return (
    <div>
      <div className="flex justify-between text-[10px] uppercase tracking-wider text-zinc-400">
        <span>{label}</span>
        <span className="text-white">{value}</span>
      </div>
      <div className="mt-1 h-1.5 rounded bg-white/10">
        <div className="h-full rounded bg-gradient-to-r from-pink-500 to-amber-300" style={{ width: `${Math.min(100, Math.max(4, pct))}%` }} />
      </div>
    </div>
  );
}

export function GarageUI({ game, status, save, onNav, refresh }: GarageUIProps) {
  const [tab, setTab] = useState<GarageTab>('collection');
  const [cat, setCat] = useState('All');
  const [sort, setSort] = useState<'name' | 'pi' | 'price'>('pi');
  const [compareId, setCompareId] = useState('r34');

  const id = save.car;
  const spec = VEHICLES.find((v) => v.id === id) ?? VEHICLES[0];
  const prof = VEHICLE_PROFILES[id];
  const custom = game.custom(id);
  const eff = computeEffectiveSpecs(id, spec.top, spec.offroad, custom);
  const owned = save.ownedCars.includes(id);
  const isFav = save.favouriteCars.includes(id);
  const info = credit(id);
  const cats = ['All', 'Owned', 'Favourites', ...new Set(VEHICLES.map((v) => v.category))];

  const filtered = VEHICLES.filter((v) => {
    if (cat === 'All') return true;
    if (cat === 'Owned') return save.ownedCars.includes(v.id);
    if (cat === 'Favourites') return save.favouriteCars.includes(v.id);
    return v.category === cat;
  }).sort((a, b) => {
    if (sort === 'name') return a.name.localeCompare(b.name);
    if (sort === 'price') return (VEHICLE_PROFILES[a.id]?.price ?? 0) - (VEHICLE_PROFILES[b.id]?.price ?? 0);
    const pa = computeEffectiveSpecs(a.id, a.top, a.offroad, game.custom(a.id)).pi;
    const pb = computeEffectiveSpecs(b.id, b.top, b.offroad, game.custom(b.id)).pi;
    return pb - pa;
  });

  const cmpSpec = VEHICLES.find((v) => v.id === (compareId === id ? (VEHICLES[0].id === id ? VEHICLES[1].id : VEHICLES[0].id) : compareId)) ?? VEHICLES[1];
  const cmpEff = computeEffectiveSpecs(cmpSpec.id, cmpSpec.top, cmpSpec.offroad, game.custom(cmpSpec.id));

  const tabs: { id: GarageTab; label: string }[] = [
    { id: 'collection', label: 'Specs' },
    { id: 'paint', label: 'Paint' },
    { id: 'wheels', label: 'Wheels' },
    { id: 'upgrades', label: 'Upgrades' },
    { id: 'tuning', label: 'Tuning' },
    { id: 'compare', label: 'Compare' },
  ];

  const tuningSlider = (
    label: string,
    key: keyof typeof custom.tuning,
    min: number,
    max: number,
    step: number,
    fmt: (n: number) => string
  ) => (
    <label className="block text-[10px] uppercase tracking-wider text-zinc-400">
      <div className="flex justify-between">
        <span>{label}</span>
        <span className="text-white">{fmt(custom.tuning[key])}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={custom.tuning[key]}
        onChange={(e) => {
          void game.setCustom({ tuning: { ...custom.tuning, [key]: Number(e.target.value) } });
          refresh();
        }}
        className="mt-1 w-full accent-pink-500"
      />
    </label>
  );

  return (
    <>
      <div className="pointer-events-auto absolute left-4 top-4 flex items-center gap-3">
        <button className={btn} onClick={() => onNav('menu')}>◀ Menu</button>
        <div className={`${panel} px-3.5 py-1.5 text-xs font-bold tabular-nums text-amber-300`}>{fmtCr(save.credits)}</div>
        <div className={`${panel} px-3 py-1.5 text-[11px] text-zinc-300`}>Drag to {status.interior ? 'look around' : 'rotate'} · Scroll to zoom</div>
      </div>

      {/* Right customization panel */}
      <div className={`${panel} pointer-events-auto absolute right-3 top-3 flex max-h-[calc(100%-12.5rem)] w-80 flex-col gap-3 overflow-y-auto p-4 max-md:w-72`}>
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-[10px] uppercase tracking-widest text-pink-400">
              <span>{prof?.manufacturer ?? spec.category}</span>
              <span className="rounded bg-amber-400 px-1.5 py-0.5 font-black text-black">{eff.piClass} {eff.pi}</span>
            </div>
            <h2 className="mt-0.5 text-base font-bold leading-tight">{spec.name}</h2>
            <p className="text-[10px] text-zinc-400">{prof?.engine} · {prof?.induction} · {prof?.drivetrain} · {eff.powerHp} HP · {eff.massKg} kg</p>
          </div>
          <button
            className={`cursor-pointer text-lg ${isFav ? 'text-amber-300' : 'text-zinc-600 hover:text-zinc-300'}`}
            onClick={() => { game.toggleFavourite(id); refresh(); }}
            title="Favourite"
          >
            ★
          </button>
        </div>

        {!owned && (
          <button
            className={btnPrimary}
            disabled={save.credits < (prof?.price ?? 0)}
            onClick={() => { if (game.buyCar(id)) refresh(); }}
          >
            Buy Vehicle · {fmtCr(prof?.price ?? 0)}
          </button>
        )}

        <div className="grid grid-cols-3 gap-1">
          {tabs.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)} className={`${btn} !px-1 !py-1 !text-[10px] ${tab === t.id ? '!bg-pink-600' : ''}`}>
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'collection' && (
          <div className="space-y-2.5">
            <StatBar label="Top speed" value={`${eff.topSpeedKmh} km/h`} pct={eff.topSpeedKmh / 4.6} />
            <StatBar label="0–100 km/h" value={`${eff.zeroToHundredS.toFixed(1)} s`} pct={(12 - eff.zeroToHundredS) * 10} />
            <StatBar label="Grip" value={`${eff.gripMu.toFixed(2)} g`} pct={eff.gripMu * 52} />
            <StatBar label="Braking" value={`${Math.round(eff.brakingPower * 100)}%`} pct={eff.brakingPower * 72} />
            <StatBar label="Off-road" value={`${Math.round(eff.offroadRating * 10)}/10`} pct={eff.offroadRating * 100} />
            <div className="flex gap-2 pt-1">
              <button className={`${btn} flex-1 ${!status.interior ? '!bg-pink-600' : ''}`} onClick={() => game.setInterior(false)}>Exterior</button>
              <button className={`${btn} flex-1 ${status.interior ? '!bg-pink-600' : ''}`} disabled={!spec.eye} onClick={() => game.setInterior(true)}>Cockpit</button>
            </div>
            {info && (
              <p className="border-t border-white/10 pt-2 text-[10px] leading-relaxed text-zinc-400">
                “{info.name}” by {info.creator} · <a className="underline" href={info.licenseUrl} target="_blank" rel="noreferrer">{info.license}</a> · {info.triangles.toLocaleString()} tris
              </p>
            )}
          </div>
        )}

        {tab === 'paint' && (
          <div className="space-y-3">
            <div className="text-[10px] uppercase tracking-wider text-zinc-400">Finish (PBR)</div>
            <div className="flex flex-wrap gap-1">
              {PAINT_FINISHES.map((f) => (
                <button
                  key={f.id}
                  onClick={() => { void game.setCustom({ finish: f.id as PaintFinish }); refresh(); }}
                  className={`${btn} !px-2 !py-1 !text-[10px] ${custom.finish === f.id ? '!bg-pink-600' : ''}`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="text-[10px] uppercase tracking-wider text-zinc-400">
              Primary Paint {!game.car?.paintMats.length && '(fixed livery)'}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button className={`${btn} !px-2 !py-0.5`} onClick={() => { void game.setCustom({ paint: null }); refresh(); }}>Stock</button>
              {PAINTS.map((c) => (
                <button
                  key={c}
                  aria-label={`paint ${c}`}
                  disabled={!game.car?.paintMats.length}
                  onClick={() => { void game.setCustom({ paint: c }); refresh(); }}
                  className={`h-6 w-6 cursor-pointer rounded-full border-2 disabled:opacity-20 ${custom.paint === c ? 'border-white' : 'border-white/20'}`}
                  style={{ background: c }}
                />
              ))}
            </div>
            <div className="text-[10px] uppercase tracking-wider text-zinc-400">Brake Caliper Colour</div>
            <div className="flex flex-wrap gap-1.5">
              <button className={`${btn} !px-2 !py-0.5`} onClick={() => { void game.setCustom({ caliper: null }); refresh(); }}>Stock</button>
              {CALIPERS.map((c) => (
                <button
                  key={c}
                  aria-label={`caliper ${c}`}
                  onClick={() => { void game.setCustom({ caliper: c }); refresh(); }}
                  className={`h-6 w-6 cursor-pointer rounded-full border-2 ${custom.caliper === c ? 'border-white' : 'border-white/20'}`}
                  style={{ background: c }}
                />
              ))}
            </div>
          </div>
        )}

        {tab === 'wheels' && (
          <div className="space-y-3">
            <label className="block text-[10px] uppercase tracking-wider text-zinc-400">
              Wheel Set
              <select
                value={custom.wheels}
                onChange={(e) => { void game.setCustom({ wheels: e.target.value }); refresh(); }}
                className="mt-1 w-full rounded-lg border border-white/15 bg-zinc-900 p-2 text-xs normal-case text-white"
              >
                {WHEEL_OPTIONS.filter((o) => o.id !== id).map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>
            </label>
            <div className="text-[10px] uppercase tracking-wider text-zinc-400">Rim Colour</div>
            <div className="flex flex-wrap gap-1.5">
              <button className={`${btn} !px-2 !py-0.5`} onClick={() => { void game.setCustom({ rim: null }); refresh(); }}>Stock</button>
              {RIMS.map((c) => (
                <button
                  key={c}
                  onClick={() => { void game.setCustom({ rim: c }); refresh(); }}
                  className={`h-6 w-6 cursor-pointer rounded-full border-2 ${custom.rim === c ? 'border-white' : 'border-white/20'}`}
                  style={{ background: c }}
                />
              ))}
            </div>
          </div>
        )}

        {tab === 'upgrades' && (
          <div className="space-y-2">
            {UPGRADE_CATALOG.map((item) => {
              const cur = custom.upgrades[item.key];
              const next = cur < 3 ? cur + 1 : null;
              const cost = next ? item.costs[next - 1] : 0;
              return (
                <div key={item.key} className="rounded-xl border border-white/10 bg-white/5 p-2.5 text-[11px]">
                  <div className="flex items-center justify-between font-bold">
                    <span>{item.label}</span>
                    <span className="text-pink-400">{item.labels[cur]}</span>
                  </div>
                  <p className="mt-0.5 text-[10px] text-zinc-400">{item.description}</p>
                  {next && (
                    <button
                      className={`${btn} mt-2 w-full !py-1 !text-[10px]`}
                      disabled={!owned || save.credits < cost}
                      onClick={() => { if (game.buyUpgrade(id, item.key, cost, next)) refresh(); }}
                    >
                      Upgrade to {item.labels[next]} · {fmtCr(cost)}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {tab === 'tuning' && (
          <div className="space-y-2.5">
            {tuningSlider('Front Tyre Pressure', 'tyrePressureFront', 22, 44, 0.5, (v) => `${v.toFixed(1)} psi`)}
            {tuningSlider('Rear Tyre Pressure', 'tyrePressureRear', 22, 44, 0.5, (v) => `${v.toFixed(1)} psi`)}
            {tuningSlider('Final Drive Ratio', 'finalDrive', 2.5, 5.0, 0.05, (v) => v.toFixed(2))}
            {tuningSlider('Front Camber', 'camberFront', -4, 0, 0.1, (v) => `${v.toFixed(1)}°`)}
            {tuningSlider('Rear Camber', 'camberRear', -4, 0, 0.1, (v) => `${v.toFixed(1)}°`)}
            {tuningSlider('Front Toe', 'toeFront', -1, 1, 0.05, (v) => `${v.toFixed(2)}°`)}
            {tuningSlider('Spring Stiffness', 'springStiffness', 0.6, 1.6, 0.05, (v) => `${Math.round(v * 100)}%`)}
            {tuningSlider('Damper Rate', 'damping', 0.6, 1.6, 0.05, (v) => `${Math.round(v * 100)}%`)}
            {tuningSlider('Ride Height', 'rideHeight', -0.06, 0.08, 0.005, (v) => `${(v * 100).toFixed(1)} cm`)}
            {tuningSlider('Front Anti-Roll Bar', 'antiRollFront', 0.5, 1.5, 0.05, (v) => `${Math.round(v * 100)}%`)}
            {tuningSlider('Rear Anti-Roll Bar', 'antiRollRear', 0.5, 1.5, 0.05, (v) => `${Math.round(v * 100)}%`)}
            {tuningSlider('Brake Balance (Front)', 'brakeBalance', 0.35, 0.75, 0.01, (v) => `${Math.round(v * 100)}%`)}
            {tuningSlider('Differential Lock', 'diffLock', 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`)}
            {tuningSlider('Aero Downforce', 'downforce', 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`)}
          </div>
        )}

        {tab === 'compare' && (
          <div className="space-y-2.5 text-xs">
            <select
              value={compareId}
              onChange={(e) => setCompareId(e.target.value)}
              className="w-full rounded-lg border border-white/15 bg-zinc-900 p-2 text-xs text-white"
            >
              {VEHICLES.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
            {[
              ['PI Rating', eff.pi, cmpEff.pi, ''],
              ['Power (HP)', eff.powerHp, cmpEff.powerHp, ' hp'],
              ['Torque (Nm)', eff.torqueNm, cmpEff.torqueNm, ' Nm'],
              ['Mass (kg)', eff.massKg, cmpEff.massKg, ' kg'],
              ['Top Speed', eff.topSpeedKmh, cmpEff.topSpeedKmh, ' km/h'],
              ['0–100 s', eff.zeroToHundredS, cmpEff.zeroToHundredS, ' s'],
              ['Grip (g)', Number(eff.gripMu.toFixed(2)), Number(cmpEff.gripMu.toFixed(2)), ' g'],
            ].map(([label, a, b, unit]) => (
              <div key={String(label)} className="flex justify-between rounded bg-white/5 px-2.5 py-1.5">
                <span className="text-zinc-400">{label}</span>
                <span><b className="text-pink-400">{a}{unit}</b> <span className="text-zinc-500">vs</span> <b className="text-cyan-300">{b}{unit}</b></span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bottom car carousel */}
      <div className="pointer-events-auto absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/80 to-transparent px-3 pb-3 pt-5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {cats.map((c) => (
              <button key={c} onClick={() => setCat(c)} className={`${btn} !px-2 !py-1 !text-[10px] ${cat === c ? '!bg-pink-600' : ''}`}>
                {c}
              </button>
            ))}
            <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="ml-1 rounded-lg border border-white/15 bg-zinc-900 px-2 py-1 text-[10px] text-white">
              <option value="pi">Sort: PI</option>
              <option value="name">Sort: Name</option>
              <option value="price">Sort: Price</option>
            </select>
          </div>
          <div className="flex gap-2">
            <button className={btn} disabled={!status.worldReady || !owned} onClick={() => game.startFreeRoam()}>Free Roam</button>
            <button className={btnPrimary} disabled={!status.worldReady || !owned} onClick={() => onNav('events')}>Race Events ▶</button>
          </div>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {filtered.map((v) => {
            const vOwned = save.ownedCars.includes(v.id);
            const vEff = computeEffectiveSpecs(v.id, v.top, v.offroad, game.custom(v.id));
            return (
              <button
                key={v.id}
                onClick={() => { void game.selectCar(v.id); refresh(); }}
                className={`relative w-36 shrink-0 cursor-pointer rounded-xl border p-1.5 text-left transition ${id === v.id ? 'border-pink-500 bg-pink-500/20' : 'border-white/10 bg-white/5 hover:bg-white/10'}`}
              >
                <span className="absolute right-1.5 top-1.5 rounded bg-black/75 px-1 text-[9px] font-bold text-amber-300">{vEff.piClass} {vEff.pi}</span>
                {!vOwned && <span className="absolute left-1.5 top-1.5 rounded bg-black/80 px-1 text-[9px] text-zinc-300">🔒</span>}
                <img src={thumbUrl(v.id)} alt={v.name} className="aspect-video w-full object-contain" />
                <div className="truncate text-[10px] font-semibold">{v.name}</div>
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}
