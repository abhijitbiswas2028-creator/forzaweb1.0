import { useState } from 'react';
import { EVENT_CATALOG, type Game } from '../game/engine';
import type { EventDiscipline, SaveDataV2, ScreenMode } from '../game/types';
import { btn, btnPrimary, fmtCr, fmtTime, panel } from './styles';

interface EventsUIProps {
  game: Game;
  save: SaveDataV2;
  onNav: (s: ScreenMode) => void;
}

const DISCIPLINES: ('all' | EventDiscipline)[] = [
  'all', 'circuit', 'street', 'touge', 'drag', 'drift', 'time_attack', 'rally', 'rush', 'showcase',
];

export function EventsUI({ game, save, onNav }: EventsUIProps) {
  const [filter, setFilter] = useState<'all' | EventDiscipline>('all');
  const events = EVENT_CATALOG.filter((e) => filter === 'all' || e.discipline === filter);

  return (
    <div className="fixed inset-0 z-20 flex flex-col bg-[#080b12]/95 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-black italic">HORIZON X RACE EVENTS</h2>
          <p className="text-xs text-zinc-400">9 official disciplines across Akagi Bay + your EventLab creations.</p>
        </div>
        <div className="flex gap-2">
          <button className={btn} onClick={() => onNav('eventlab')}>EventLab</button>
          <button className={btn} onClick={() => onNav('menu')}>◀ Menu</button>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-1.5">
        {DISCIPLINES.map((d) => (
          <button key={d} onClick={() => setFilter(d)} className={`${btn} !px-2.5 !py-1 !text-[10px] ${filter === d ? '!bg-pink-600' : ''}`}>
            {d.replace('_', ' ')}
          </button>
        ))}
      </div>

      <div className="mt-4 grid flex-1 grid-cols-1 gap-3 overflow-y-auto pb-4 sm:grid-cols-2 lg:grid-cols-3">
        {events.map((ev) => {
          const rec = save.eventRecords[ev.id];
          return (
            <div key={ev.id} className={`${panel} flex flex-col justify-between gap-3 p-4`}>
              <div>
                <div className="flex items-center justify-between text-[10px] uppercase tracking-widest">
                  <span className="text-pink-400">{ev.discipline.replace('_', ' ')} · {ev.district}</span>
                  <span className="rounded bg-white/10 px-1.5 py-0.5 text-amber-300">Rec: {ev.recommendedClass}</span>
                </div>
                <h3 className="mt-1 text-base font-bold">{ev.name}</h3>
                <p className="mt-1 text-xs text-zinc-400">{ev.description}</p>
                <div className="mt-2 flex flex-wrap gap-2 text-[10px] text-zinc-300">
                  <span>{ev.laps} lap{ev.laps > 1 ? 's' : ''}</span>
                  <span>· {ev.aiCount} AI</span>
                  <span className="capitalize">· {ev.weather.replace('_', ' ')}</span>
                  <span className="capitalize">· {ev.season}</span>
                </div>
                {rec && (
                  <div className="mt-2 rounded bg-white/5 px-2.5 py-1 text-[10px] text-cyan-300">
                    Best: {rec.bestTime ? fmtTime(rec.bestTime) : '—'} · Wins: {rec.wins}/{rec.attempts}
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between border-t border-white/10 pt-2.5">
                <div className="text-[11px] text-amber-300">{fmtCr(ev.baseCredits)} · {ev.baseXp} XP</div>
                <button className={btnPrimary} onClick={() => void game.startEvent(ev.id)}>Start ▶</button>
              </div>
            </div>
          );
        })}

        {save.customEvents.map((ce) => (
          <div key={ce.id} className={`${panel} flex flex-col justify-between gap-3 border-cyan-500/30 p-4`}>
            <div>
              <div className="text-[10px] uppercase tracking-widest text-cyan-300">EventLab · {ce.discipline}</div>
              <h3 className="mt-1 text-base font-bold">{ce.name}</h3>
              <p className="mt-1 text-xs text-zinc-400">{ce.description}</p>
              <div className="mt-2 text-[10px] text-zinc-300">{ce.checkpoints.length} checkpoints · {ce.laps} lap(s)</div>
            </div>
            <button className={btnPrimary} onClick={() => void game.startCustomEvent(ce)}>Play Custom ▶</button>
          </div>
        ))}
      </div>
    </div>
  );
}
