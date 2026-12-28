import { useState } from 'react';
import type { Game } from '../game/engine';
import type { Difficulty, EngineStatus, QualityProfile, SaveDataV2, ScreenMode, SeasonType, WeatherType } from '../game/types';
import { btn, panel } from './styles';

interface SettingsUIProps {
  game: Game;
  status: EngineStatus;
  save: SaveDataV2;
  onNav: (s: ScreenMode) => void;
  refresh: () => void;
}

export function SettingsUI({ game, status, save, onNav, refresh }: SettingsUIProps) {
  const [msg, setMsg] = useState('');
  const upd = (fn: (s: SaveDataV2) => void) => {
    game.updateSave(fn);
    refresh();
  };

  return (
    <div className="fixed inset-0 z-20 flex flex-col gap-4 overflow-y-auto bg-[#080b12]/95 p-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-black italic">SETTINGS &amp; ACCESSIBILITY</h2>
          <p className="text-xs text-zinc-400">
            Active renderer: <b className="uppercase text-cyan-300">{status.backend}</b>
            {status.backendReason ? ` · ${status.backendReason}` : status.webgpuAvailable ? ' · WebGPU adapter detected' : ' · WebGPU unavailable, using WebGL2 fallback'}
          </p>
        </div>
        <button className={btn} onClick={() => onNav('menu')}>◀ Menu</button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {/* Graphics */}
        <div className={`${panel} space-y-3 p-4`}>
          <h3 className="text-xs font-bold uppercase tracking-widest text-pink-400">Graphics Profile</h3>
          <div className="grid grid-cols-2 gap-1.5">
            {(['low', 'medium', 'high', 'ultra'] as QualityProfile[]).map((q) => (
              <button key={q} onClick={() => upd((s) => { s.quality = q; })} className={`${btn} ${save.quality === q ? '!bg-pink-600' : ''}`}>
                {q}
              </button>
            ))}
          </div>
          <label className="flex items-center justify-between text-xs text-zinc-300">
            <span>Dynamic Resolution Scaling</span>
            <input type="checkbox" checked={save.dynamicRes} onChange={(e) => upd((s) => { s.dynamicRes = e.target.checked; })} />
          </label>
          <label className="flex items-center justify-between text-xs text-zinc-300">
            <span>Prefer WebGPU (WebGL2 baseline active)</span>
            <input type="checkbox" checked={save.preferWebGpu} onChange={(e) => upd((s) => { s.preferWebGpu = e.target.checked; })} />
          </label>
          <label className="flex items-center justify-between text-xs text-zinc-300">
            <span>Civilian Traffic</span>
            <input type="checkbox" checked={save.traffic} onChange={(e) => upd((s) => { s.traffic = e.target.checked; })} />
          </label>
          <label className="flex items-center justify-between text-xs text-zinc-300">
            <span>Dev Diagnostics Overlay (F3)</span>
            <input type="checkbox" checked={save.showDiagnostics} onChange={(e) => upd((s) => { s.showDiagnostics = e.target.checked; })} />
          </label>
        </div>

        {/* Environment: Day/Night, Weather, Seasons */}
        <div className={`${panel} space-y-3 p-4`}>
          <h3 className="text-xs font-bold uppercase tracking-widest text-pink-400">World Environment</h3>
          <label className="block text-xs text-zinc-300">
            Time of Day: <b>{save.env.timeOfDay.toFixed(1)}h</b>
            <input type="range" min={0} max={24} step={0.5} value={save.env.timeOfDay} onChange={(e) => upd((s) => { s.env.timeOfDay = Number(e.target.value); game.env.applySettings(s.env); })} className="mt-1 w-full accent-pink-500" />
          </label>
          <label className="block text-xs text-zinc-300">
            Time Progression Speed
            <select value={save.env.timeSpeed} onChange={(e) => upd((s) => { s.env.timeSpeed = Number(e.target.value); })} className="mt-1 w-full rounded bg-zinc-900 p-1.5 text-xs text-white">
              <option value={0}>Frozen</option>
              <option value={1}>1× (Slow)</option>
              <option value={10}>10× (Dynamic)</option>
              <option value={60}>60× (Fast Cycle)</option>
            </select>
          </label>
          <label className="block text-xs text-zinc-300">
            Weather
            <select value={save.env.weather} onChange={(e) => upd((s) => { s.env.weather = e.target.value as WeatherType; })} className="mt-1 w-full rounded bg-zinc-900 p-1.5 text-xs text-white">
              {['clear', 'cloudy', 'overcast', 'rain', 'heavy_rain', 'fog', 'snow', 'storm'].map((w) => <option key={w} value={w}>{w.replace('_', ' ')}</option>)}
            </select>
          </label>
          <label className="block text-xs text-zinc-300">
            Season
            <select value={save.env.season} onChange={(e) => upd((s) => { s.env.season = e.target.value as SeasonType; })} className="mt-1 w-full rounded bg-zinc-900 p-1.5 text-xs text-white">
              {['spring', 'summer', 'autumn', 'winter'].map((se) => <option key={se} value={se}>{se}</option>)}
            </select>
          </label>
          <label className="flex items-center justify-between text-xs text-zinc-300">
            <span>Auto Dynamic Weather</span>
            <input type="checkbox" checked={save.env.autoWeather} onChange={(e) => upd((s) => { s.env.autoWeather = e.target.checked; })} />
          </label>
        </div>

        {/* Driving Assists */}
        <div className={`${panel} space-y-2.5 p-4`}>
          <h3 className="text-xs font-bold uppercase tracking-widest text-pink-400">Driving Assists</h3>
          {[
            ['ABS (Anti-lock Braking)', 'abs'],
            ['TCS (Traction Control)', 'tcs'],
            ['ESC (Stability Control)', 'esc'],
            ['AutoDrive (Accessibility)', 'autoDrive'],
            ['Cosmetic Damage Only', 'cosmeticDamageOnly'],
          ].map(([label, key]) => (
            <label key={key} className="flex items-center justify-between text-xs text-zinc-300">
              <span>{label}</span>
              <input
                type="checkbox"
                checked={Boolean(save.assists[key as keyof typeof save.assists])}
                onChange={(e) => upd((s) => { (s.assists as unknown as Record<string, unknown>)[key] = e.target.checked; })}
              />
            </label>
          ))}
          <label className="block text-xs text-zinc-300">
            Transmission
            <select value={save.assists.transmission} onChange={(e) => upd((s) => { s.assists.transmission = e.target.value as 'auto' | 'manual'; })} className="mt-1 w-full rounded bg-zinc-900 p-1.5 text-xs text-white">
              <option value="auto">Automatic</option>
              <option value="manual">Manual (Q / E)</option>
            </select>
          </label>
          <label className="block text-xs text-zinc-300">
            AI Difficulty
            <select value={save.assists.difficulty} onChange={(e) => upd((s) => { s.assists.difficulty = e.target.value as Difficulty; })} className="mt-1 w-full rounded bg-zinc-900 p-1.5 text-xs text-white">
              {['novice', 'average', 'pro', 'unbeatable'].map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
        </div>

        {/* Audio */}
        <div className={`${panel} space-y-2.5 p-4`}>
          <h3 className="text-xs font-bold uppercase tracking-widest text-pink-400">Audio Mixer</h3>
          <label className="flex items-center justify-between text-xs text-zinc-300">
            <span>Mute All</span>
            <input type="checkbox" checked={save.audio.muted} onChange={(e) => upd((s) => { s.audio.muted = e.target.checked; })} />
          </label>
          {(['master', 'engine', 'sfx', 'ambience', 'music'] as const).map((k) => (
            <label key={k} className="block text-xs text-zinc-300">
              <div className="flex justify-between capitalize"><span>{k}</span><span>{Math.round(save.audio[k] * 100)}%</span></div>
              <input type="range" min={0} max={1} step={0.05} value={save.audio[k]} onChange={(e) => upd((s) => { s.audio[k] = Number(e.target.value); })} className="w-full accent-pink-500" />
            </label>
          ))}
          <label className="block text-xs text-zinc-300">
            Radio Playlist (Original Synth)
            <select value={save.audio.playlist} onChange={(e) => upd((s) => { s.audio.playlist = e.target.value as SaveDataV2['audio']['playlist']; })} className="mt-1 w-full rounded bg-zinc-900 p-1.5 text-xs text-white">
              <option value="off">Off</option>
              <option value="pulse">Horizon Pulse</option>
              <option value="midnight">Midnight Drift</option>
              <option value="mountain">Mountain Ambient</option>
            </select>
          </label>
        </div>

        {/* Accessibility */}
        <div className={`${panel} space-y-2.5 p-4`}>
          <h3 className="text-xs font-bold uppercase tracking-widest text-pink-400">Accessibility</h3>
          <label className="block text-xs text-zinc-300">
            Text Size
            <select value={save.accessibility.textSize} onChange={(e) => upd((s) => { s.accessibility.textSize = e.target.value as SaveDataV2['accessibility']['textSize']; })} className="mt-1 w-full rounded bg-zinc-900 p-1.5 text-xs text-white">
              <option value="normal">Normal</option>
              <option value="large">Large</option>
              <option value="xlarge">Extra Large</option>
            </select>
          </label>
          <label className="block text-xs text-zinc-300">
            Steering Sensitivity ({save.accessibility.steerSensitivity.toFixed(1)}×)
            <input type="range" min={0.5} max={1.8} step={0.1} value={save.accessibility.steerSensitivity} onChange={(e) => upd((s) => { s.accessibility.steerSensitivity = Number(e.target.value); })} className="w-full accent-pink-500" />
          </label>
          <label className="flex items-center justify-between text-xs text-zinc-300">
            <span>High-Contrast HUD</span>
            <input type="checkbox" checked={save.accessibility.highContrast} onChange={(e) => upd((s) => { s.accessibility.highContrast = e.target.checked; })} />
          </label>
          <label className="flex items-center justify-between text-xs text-zinc-300">
            <span>Colour-Safe Accents</span>
            <input type="checkbox" checked={save.accessibility.colorSafe} onChange={(e) => upd((s) => { s.accessibility.colorSafe = e.target.checked; })} />
          </label>
          <label className="flex items-center justify-between text-xs text-zinc-300">
            <span>Subtitles</span>
            <input type="checkbox" checked={save.accessibility.subtitles} onChange={(e) => upd((s) => { s.accessibility.subtitles = e.target.checked; })} />
          </label>
          <label className="flex items-center justify-between text-xs text-zinc-300">
            <span>Car Proximity Radar</span>
            <input type="checkbox" checked={save.accessibility.proximityRadar} onChange={(e) => upd((s) => { s.accessibility.proximityRadar = e.target.checked; })} />
          </label>
        </div>

        {/* Save Data Backup */}
        <div className={`${panel} space-y-2.5 p-4`}>
          <h3 className="text-xs font-bold uppercase tracking-widest text-pink-400">IndexedDB Save &amp; Backup</h3>
          <label className="block text-xs text-zinc-300">
            Driver Name
            <input value={save.playerName} onChange={(e) => upd((s) => { s.playerName = e.target.value; })} className="mt-1 w-full rounded bg-zinc-900 p-1.5 text-xs text-white" />
          </label>
          <div className="flex gap-2">
            <button
              className={`${btn} flex-1`}
              onClick={async () => {
                try {
                  if (!navigator.clipboard?.writeText) throw new Error('no clipboard');
                  await navigator.clipboard.writeText(game.exportSave());
                  setMsg('Save JSON copied to clipboard.');
                } catch {
                  setMsg('Clipboard blocked — download JSON via browser console or allow permissions.');
                }
              }}
            >
              Export Save
            </button>
            <button
              className={`${btn} flex-1`}
              onClick={() => {
                const raw = window.prompt('Paste exported FHX save JSON:');
                if (!raw) return;
                setMsg(game.importSave(raw) ? 'Save restored!' : 'Invalid save JSON.');
                refresh();
              }}
            >
              Import Save
            </button>
          </div>
          {msg && <div className="text-[11px] text-amber-300">{msg}</div>}
        </div>
      </div>
    </div>
  );
}
