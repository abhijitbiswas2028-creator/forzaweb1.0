import { ACHIEVEMENTS, CAMPAIGN_TIERS, getTierForXp } from '../game/progression';
import { VEHICLES } from '../game/registry';
import { WORLD_ACTIVITIES } from '../game/roadGraph';
import type { SaveDataV2, ScreenMode } from '../game/types';
import { btn, fmtCr, panel } from './styles';

interface CampaignUIProps {
  save: SaveDataV2;
  onNav: (s: ScreenMode) => void;
  totalRoads: number;
}

export function CampaignUI({ save, onNav, totalRoads }: CampaignUIProps) {
  const cur = getTierForXp(save.xp);

  return (
    <div className="fixed inset-0 z-20 flex flex-col gap-4 overflow-y-auto bg-[#080b12]/95 p-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-black italic">FESTIVAL CAMPAIGN &amp; JOURNAL</h2>
          <p className="text-xs text-zinc-400">
            {cur.tier.name} · {save.xp.toLocaleString()} XP · {save.totalWins} wins / {save.totalRaces} races · {save.totalDistanceKm.toFixed(1)} km driven
          </p>
        </div>
        <button className={btn} onClick={() => onNav('menu')}>◀ Menu</button>
      </div>

      {/* Progression tier bar */}
      <div className={`${panel} space-y-2 p-4`}>
        <div className="flex justify-between text-xs">
          <span className="font-bold text-amber-300">{cur.tier.name}</span>
          <span className="text-zinc-400">
            {cur.next ? `Next: ${cur.next.name} (${cur.next.xpRequired.toLocaleString()} XP)` : 'Max Horizon X Legend Tier!'}
          </span>
        </div>
        <div className="h-2.5 overflow-hidden rounded bg-white/10">
          <div className="h-full bg-gradient-to-r from-pink-500 to-amber-300" style={{ width: `${Math.round(cur.progress * 100)}%` }} />
        </div>
        <div className="grid grid-cols-3 gap-2 pt-2 sm:grid-cols-9">
          {CAMPAIGN_TIERS.map((t, i) => (
            <div key={t.id} className={`rounded-lg border p-2 text-[9px] ${i <= cur.index ? 'border-pink-400/60 bg-pink-500/15 text-white' : 'border-white/10 bg-white/5 text-zinc-500'}`}>
              <div className="font-bold">{t.name.split(' ').slice(-1)}</div>
              <div>{t.xpRequired.toLocaleString()} XP</div>
            </div>
          ))}
        </div>
      </div>

      {/* Collection Journal stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          ['Vehicles Owned', `${save.ownedCars.length} / ${VEHICLES.length}`],
          ['Roads Discovered', `${save.discoveredRoads.length} / ${totalRoads}`],
          ['Landmarks', `${save.discoveredLandmarks.length} / ${WORLD_ACTIVITIES.filter((a) => a.kind === 'landmark').length}`],
          ['Barn Finds', `${save.discoveredBarnFinds.length} / ${WORLD_ACTIVITIES.filter((a) => a.kind === 'barn_find').length}`],
          ['Best Drift', `${save.bestDrift.toLocaleString()} pts`],
        ].map(([label, val]) => (
          <div key={label} className={`${panel} p-3 text-center`}>
            <div className="text-[10px] uppercase tracking-wider text-zinc-400">{label}</div>
            <div className="mt-1 text-lg font-black text-white">{val}</div>
          </div>
        ))}
      </div>

      {/* Achievements */}
      <div className={`${panel} p-4`}>
        <h3 className="mb-3 text-xs font-bold uppercase tracking-widest text-pink-400">
          Achievements ({save.achievements.length}/{ACHIEVEMENTS.length})
        </h3>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {ACHIEVEMENTS.map((a) => {
            const done = save.achievements.includes(a.id);
            return (
              <div key={a.id} className={`rounded-xl border p-3 text-xs ${done ? 'border-emerald-400/50 bg-emerald-500/10' : 'border-white/10 bg-white/5 opacity-70'}`}>
                <div className="font-bold text-white">{done ? '✓ ' : ''}{a.name}</div>
                <p className="mt-0.5 text-[11px] text-zinc-400">{a.description}</p>
                <div className="mt-1.5 text-[10px] text-amber-300">{fmtCr(a.credits)} · {a.xp} XP</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
