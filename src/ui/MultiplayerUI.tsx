import { useState } from 'react';
import type { Game } from '../game/engine';
import type { MpSnapshot } from '../game/multiplayer';
import type { SaveDataV2, ScreenMode } from '../game/types';
import { btn, btnPrimary, panel } from './styles';

interface MultiplayerUIProps {
  game: Game;
  save: SaveDataV2;
  mp: MpSnapshot;
  onNav: (s: ScreenMode) => void;
}

export function MultiplayerUI({ game, save, mp, onNav }: MultiplayerUIProps) {
  const [url, setUrl] = useState(save.mpServerUrl);
  const [room, setRoom] = useState(mp.room || 'akagi-main');
  const [chat, setChat] = useState('');

  const statusColor =
    mp.status === 'connected' ? 'text-emerald-400' :
    mp.status === 'connecting' ? 'text-amber-300' :
    mp.status === 'error' ? 'text-red-400' : 'text-zinc-400';

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center overflow-y-auto bg-[#080b12]/95 p-5">
      <div className={`${panel} flex w-full max-w-2xl flex-col gap-4 p-6`}>
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-2xl font-black italic">MULTIPLAYER &amp; CONVOY LOBBY</h2>
            <p className="text-xs text-zinc-400">
              Real WebSocket room networking with anti-cheat bounds/speed validation. Start a server with <code className="text-cyan-300">npm run mp-server</code>.
            </p>
          </div>
          <button className={btn} onClick={() => onNav('menu')}>◀ Menu</button>
        </div>

        <div className="flex items-center justify-between rounded-xl bg-white/5 px-4 py-2.5 text-xs">
          <span>Status: <b className={`uppercase ${statusColor}`}>{mp.status}</b></span>
          <span>Room: <b>{mp.room}</b></span>
          <span>Ping: <b>{mp.pingMs !== null ? `${mp.pingMs} ms` : '—'}</b></span>
          <span>Remote Players: <b>{mp.players.length}</b></span>
        </div>

        {mp.error && <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">{mp.error}</div>}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="text-[11px] uppercase tracking-wider text-zinc-400">
            WebSocket Server URL
            <input value={url} onChange={(e) => setUrl(e.target.value)} className="mt-1 w-full rounded-lg border border-white/15 bg-zinc-900 p-2 text-xs normal-case text-white" />
          </label>
          <label className="text-[11px] uppercase tracking-wider text-zinc-400">
            Convoy Room Code
            <input value={room} onChange={(e) => setRoom(e.target.value)} className="mt-1 w-full rounded-lg border border-white/15 bg-zinc-900 p-2 text-xs normal-case text-white" />
          </label>
        </div>

        <div className="flex gap-2">
          {mp.status !== 'connected' ? (
            <button
              className={btnPrimary}
              disabled={mp.status === 'connecting'}
              onClick={() => {
                game.updateSave((s) => { s.mpServerUrl = url; });
                game.mp.connect(url, room, save.playerName);
              }}
            >
              {mp.status === 'connecting' ? 'Connecting...' : 'Connect to Room'}
            </button>
          ) : (
            <button className={btn} onClick={() => game.mp.disconnect()}>Disconnect</button>
          )}
          <button className={btn} onClick={() => game.startFreeRoam()}>Enter Free Roam</button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <div className="mb-2 text-[10px] uppercase tracking-wider text-zinc-400">Connected Drivers</div>
            {mp.players.length === 0 ? (
              <p className="text-xs text-zinc-500">No remote clients connected right now.</p>
            ) : (
              <div className="space-y-1 text-xs">
                {mp.players.map((p) => (
                  <div key={p.id} className="flex justify-between rounded bg-black/40 px-2 py-1">
                    <span>{p.name} ({p.carId})</span>
                    <span className="tabular-nums text-cyan-300">{Math.round(p.speed)} km/h</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="flex flex-col rounded-xl border border-white/10 bg-white/5 p-3">
            <div className="mb-2 text-[10px] uppercase tracking-wider text-zinc-400">Room Chat</div>
            <div className="h-24 flex-1 space-y-1 overflow-y-auto text-xs">
              {mp.messages.map((m) => (
                <div key={m.id}><b className="text-pink-400">{m.sender}:</b> {m.text}</div>
              ))}
            </div>
            <div className="mt-2 flex gap-1.5">
              <input value={chat} onChange={(e) => setChat(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { game.mp.sendChat(chat); setChat(''); } }} placeholder="Send message..." className="flex-1 rounded bg-zinc-900 px-2 py-1 text-xs text-white" />
              <button className={btn} onClick={() => { game.mp.sendChat(chat); setChat(''); }}>Send</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
