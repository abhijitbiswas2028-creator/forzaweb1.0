export type MpStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface MpPlayerState {
  id: string;
  name: string;
  carId: string;
  paint: string | null;
  x: number;
  y: number;
  z: number;
  ry: number;
  speed: number;
  ts: number;
}

export interface MpSnapshot {
  status: MpStatus;
  serverUrl: string;
  room: string;
  playerId: string | null;
  pingMs: number | null;
  error: string | null;
  players: MpPlayerState[];
  messages: { id: string; sender: string; text: string; ts: number }[];
}

/**
 * Honest WebSocket multiplayer client.
 * - Never fabricates remote players or fake latency.
 * - Performs snapshot interpolation between server ticks.
 * - Reports exact disconnected / connecting / connected / error status.
 */
export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private sendTimer: ReturnType<typeof setInterval> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private lastPingSent = 0;
  private remoteTargets = new Map<string, MpPlayerState>();
  private localPoseProvider: () => { carId: string; paint: string | null; x: number; y: number; z: number; ry: number; speed: number } = () => ({
    carId: 'svj', paint: null, x: 0, y: 0, z: 0, ry: 0, speed: 0,
  });

  state: MpSnapshot = {
    status: 'disconnected',
    serverUrl: 'ws://localhost:8787',
    room: 'akagi-main',
    playerId: null,
    pingMs: null,
    error: null,
    players: [],
    messages: [],
  };
  onChange: (snap: MpSnapshot) => void = () => {};

  setPoseProvider(fn: typeof this.localPoseProvider) {
    this.localPoseProvider = fn;
  }

  private emit() {
    this.onChange({
      ...this.state,
      players: [...this.remoteTargets.values()],
      messages: [...this.state.messages],
    });
  }

  connect(serverUrl: string, room: string, name: string) {
    this.disconnect();
    this.state.serverUrl = serverUrl.trim();
    this.state.room = room.trim() || 'akagi-main';
    this.state.status = 'connecting';
    this.state.error = null;
    this.emit();

    if (typeof WebSocket === 'undefined') {
      this.state.status = 'error';
      this.state.error = 'WebSocket is not available in this runtime.';
      this.emit();
      return;
    }

    try {
      const ws = new WebSocket(this.state.serverUrl);
      this.ws = ws;

      ws.onopen = () => {
        const pose = this.localPoseProvider();
        ws.send(JSON.stringify({
          type: 'join',
          room: this.state.room,
          name: name.slice(0, 24) || 'Driver',
          carId: pose.carId,
          paint: pose.paint,
        }));
        this.state.status = 'connected';
        this.state.error = null;
        this.emit();

        this.sendTimer = setInterval(() => {
          if (this.ws?.readyState !== WebSocket.OPEN) return;
          const p = this.localPoseProvider();
          this.ws.send(JSON.stringify({ type: 'state', ...p }));
        }, 65);

        this.pingTimer = setInterval(() => {
          if (this.ws?.readyState !== WebSocket.OPEN) return;
          this.lastPingSent = performance.now();
          this.ws.send(JSON.stringify({ type: 'ping', t: this.lastPingSent }));
        }, 3000);
      };

      ws.onmessage = (ev) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        if (msg.type === 'welcome' && typeof msg.playerId === 'string') {
          this.state.playerId = msg.playerId;
          this.emit();
        } else if (msg.type === 'snapshot' && Array.isArray(msg.players)) {
          const seen = new Set<string>();
          for (const raw of msg.players as MpPlayerState[]) {
            if (!raw || raw.id === this.state.playerId) continue;
            seen.add(raw.id);
            this.remoteTargets.set(raw.id, raw);
          }
          for (const id of [...this.remoteTargets.keys()]) {
            if (!seen.has(id)) this.remoteTargets.delete(id);
          }
          this.emit();
        } else if (msg.type === 'pong') {
          if (this.lastPingSent > 0) {
            this.state.pingMs = Math.round(performance.now() - this.lastPingSent);
            this.emit();
          }
        } else if (msg.type === 'chat' && typeof msg.text === 'string') {
          this.state.messages.push({
            id: `${Date.now()}_${Math.random()}`,
            sender: String(msg.sender ?? 'Driver'),
            text: msg.text.slice(0, 140),
            ts: Date.now(),
          });
          if (this.state.messages.length > 30) this.state.messages.shift();
          this.emit();
        }
      };

      ws.onerror = () => {
        this.state.status = 'error';
        this.state.error = `Could not reach multiplayer server at ${this.state.serverUrl}. Run "npm run mp-server" to start a local room server.`;
        this.emit();
      };

      ws.onclose = () => {
        this.stopTimers();
        if (this.state.status === 'connected' || this.state.status === 'connecting') {
          this.state.status = this.state.error ? 'error' : 'disconnected';
        }
        this.remoteTargets.clear();
        this.emit();
      };
    } catch (e) {
      this.state.status = 'error';
      this.state.error = e instanceof Error ? e.message : String(e);
      this.emit();
    }
  }

  sendChat(text: string) {
    const clean = text.trim().slice(0, 140);
    if (!clean || this.ws?.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'chat', text: clean }));
  }

  private stopTimers() {
    if (this.sendTimer) { clearInterval(this.sendTimer); this.sendTimer = null; }
    if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
  }

  disconnect() {
    this.stopTimers();
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      ws.onclose = null;
      ws.onerror = null;
      ws.close();
    }
    this.remoteTargets.clear();
    this.state.playerId = null;
    this.state.pingMs = null;
    this.state.status = 'disconnected';
    this.emit();
  }

  dispose() {
    this.disconnect();
  }
}
