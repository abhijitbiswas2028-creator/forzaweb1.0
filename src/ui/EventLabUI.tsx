import { useState } from 'react';
import type { Game } from '../game/engine';
import { createBlankCustomEvent, validateCustomEvent } from '../game/eventlab';
import { evaluateNewAchievements } from '../game/progression';
import type { CustomEventDef, Difficulty, EventDiscipline, SaveDataV2, ScreenMode, SeasonType, WeatherType } from '../game/types';
import { btn, btnPrimary, panel } from './styles';

interface EventLabUIProps {
  game: Game;
  save: SaveDataV2;
  onNav: (s: ScreenMode) => void;
  refresh: () => void;
}

export function EventLabUI({ game, save, onNav, refresh }: EventLabUIProps) {
  const [draft, setDraft] = useState<CustomEventDef>(() => createBlankCustomEvent());
  const [feedback, setFeedback] = useState<string>('');
  const [importText, setImportText] = useState('');

  const saveDraft = () => {
    const res = validateCustomEvent(draft);
    if (!res.ok || !res.event) {
      setFeedback(`Validation error: ${res.errors.join(' ')}`);
      return;
    }
    const existing = save.customEvents.findIndex((e) => e.id === res.event!.id);
    if (existing >= 0) save.customEvents[existing] = res.event;
    else save.customEvents.push(res.event);
    evaluateNewAchievements(save);
    game.persist();
    setFeedback(`Saved "${res.event.name}"!`);
    refresh();
  };

  const addCheckpointAtPlayer = () => {
    const pt = game.physics?.vehicles.get('player')?.telemetry;
    const x = pt ? Math.round(pt.pos.x) : Math.round((Math.random() - 0.5) * 600);
    const y = pt ? Math.round(pt.pos.y) : 0;
    const z = pt ? Math.round(pt.pos.z) : Math.round((Math.random() - 0.5) * 600);
    setDraft({ ...draft, checkpoints: [...draft.checkpoints, { x, y, z, r: 22 }] });
  };

  const importJson = () => {
    try {
      const parsed: unknown = JSON.parse(importText);
      const res = validateCustomEvent(parsed);
      if (!res.ok || !res.event) {
        setFeedback(`Rejected: ${res.errors.join(' ')}`);
        return;
      }
      setDraft(res.event);
      setFeedback(`Imported & validated "${res.event.name}"!`);
    } catch {
      setFeedback('Invalid JSON syntax.');
    }
  };

  return (
    <div className="fixed inset-0 z-20 flex flex-col gap-4 overflow-y-auto bg-[#080b12]/95 p-5 md:flex-row">
      <div className={`${panel} flex-1 space-y-3 p-5`}>
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-black italic">EVENTLAB CREATOR</h2>
          <button className={btn} onClick={() => onNav('menu')}>◀ Menu</button>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="text-[11px] uppercase tracking-wider text-zinc-400">
            Event Name
            <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="mt-1 w-full rounded-lg border border-white/15 bg-zinc-900 p-2 text-xs normal-case text-white" />
          </label>
          <label className="text-[11px] uppercase tracking-wider text-zinc-400">
            Discipline
            <select value={draft.discipline} onChange={(e) => setDraft({ ...draft, discipline: e.target.value as EventDiscipline })} className="mt-1 w-full rounded-lg border border-white/15 bg-zinc-900 p-2 text-xs text-white">
              {['circuit', 'street', 'touge', 'drag', 'drift', 'time_attack', 'rally', 'rush', 'showcase'].map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
          <label className="text-[11px] uppercase tracking-wider text-zinc-400">
            Weather
            <select value={draft.weather} onChange={(e) => setDraft({ ...draft, weather: e.target.value as WeatherType })} className="mt-1 w-full rounded-lg border border-white/15 bg-zinc-900 p-2 text-xs text-white">
              {['clear', 'cloudy', 'overcast', 'rain', 'heavy_rain', 'fog', 'snow', 'storm'].map((w) => <option key={w} value={w}>{w}</option>)}
            </select>
          </label>
          <label className="text-[11px] uppercase tracking-wider text-zinc-400">
            Season
            <select value={draft.season} onChange={(e) => setDraft({ ...draft, season: e.target.value as SeasonType })} className="mt-1 w-full rounded-lg border border-white/15 bg-zinc-900 p-2 text-xs text-white">
              {['spring', 'summer', 'autumn', 'winter'].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label className="text-[11px] uppercase tracking-wider text-zinc-400">
            Laps ({draft.laps})
            <input type="range" min={1} max={10} value={draft.laps} onChange={(e) => setDraft({ ...draft, laps: Number(e.target.value) })} className="mt-2 w-full accent-pink-500" />
          </label>
          <label className="text-[11px] uppercase tracking-wider text-zinc-400">
            AI Opponents ({draft.aiCount})
            <input type="range" min={0} max={4} value={draft.aiCount} onChange={(e) => setDraft({ ...draft, aiCount: Number(e.target.value) })} className="mt-2 w-full accent-pink-500" />
          </label>
          <label className="text-[11px] uppercase tracking-wider text-zinc-400">
            Difficulty
            <select value={draft.difficulty} onChange={(e) => setDraft({ ...draft, difficulty: e.target.value as Difficulty })} className="mt-1 w-full rounded-lg border border-white/15 bg-zinc-900 p-2 text-xs text-white">
              {['novice', 'average', 'pro', 'unbeatable'].map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
          <label className="text-[11px] uppercase tracking-wider text-zinc-400">
            Time of Day ({draft.timeOfDay.toFixed(1)}h)
            <input type="range" min={0} max={24} step={0.5} value={draft.timeOfDay} onChange={(e) => setDraft({ ...draft, timeOfDay: Number(e.target.value) })} className="mt-2 w-full accent-pink-500" />
          </label>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-zinc-400">
            <span>Checkpoints ({draft.checkpoints.length})</span>
            <button className={btn} onClick={addCheckpointAtPlayer}>+ Add Checkpoint</button>
          </div>
          <div className="max-h-36 space-y-1 overflow-y-auto text-xs">
            {draft.checkpoints.map((cp, i) => (
              <div key={i} className="flex items-center justify-between rounded bg-white/5 px-2.5 py-1.5">
                <span>#{i + 1}: ({cp.x.toFixed(0)}, {cp.y.toFixed(0)}, {cp.z.toFixed(0)}) r={cp.r}</span>
                {draft.checkpoints.length > 2 && (
                  <button className="cursor-pointer text-red-400 hover:underline" onClick={() => setDraft({ ...draft, checkpoints: draft.checkpoints.filter((_, k) => k !== i) })}>
                    remove
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button className={btnPrimary} onClick={saveDraft}>Validate &amp; Save</button>
          <button className={btn} onClick={() => { const res = validateCustomEvent(draft); if (res.ok && res.event) void game.startCustomEvent(res.event); else setFeedback(res.errors.join(' ')); }}>Test Drive ▶</button>
          <button className={btn} onClick={() => { setImportText(JSON.stringify(draft, null, 2)); setFeedback('Exported JSON into box →'); }}>Export JSON</button>
        </div>
        {feedback && <div className="rounded bg-white/10 px-3 py-2 text-xs text-amber-300">{feedback}</div>}
      </div>

      <div className={`${panel} w-full space-y-3 p-4 md:w-80`}>
        <h3 className="text-xs font-bold uppercase tracking-widest text-cyan-300">Saved Events ({save.customEvents.length})</h3>
        <div className="max-h-48 space-y-1.5 overflow-y-auto text-xs">
          {save.customEvents.map((ev) => (
            <div key={ev.id} className="flex items-center justify-between rounded-lg bg-white/5 p-2">
              <div className="truncate">
                <div className="font-bold">{ev.name}</div>
                <div className="text-[10px] text-zinc-400">{ev.discipline} · {ev.checkpoints.length} CPs</div>
              </div>
              <div className="flex gap-1">
                <button className={btn} onClick={() => setDraft(ev)}>Edit</button>
                <button className={btn} onClick={() => void game.startCustomEvent(ev)}>▶</button>
              </div>
            </div>
          ))}
        </div>
        <div className="border-t border-white/10 pt-2">
          <div className="mb-1 text-[10px] uppercase tracking-wider text-zinc-400">Import Validated JSON (no code execution)</div>
          <textarea
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            rows={6}
            placeholder='{"name":"My Touge","discipline":"touge",...}'
            className="w-full rounded-lg border border-white/15 bg-zinc-900 p-2 font-mono text-[10px] text-white"
          />
          <button className={`${btn} mt-1.5 w-full`} onClick={importJson}>Validate &amp; Import</button>
        </div>
      </div>
    </div>
  );
}
