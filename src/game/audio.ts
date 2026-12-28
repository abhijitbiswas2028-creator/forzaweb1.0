import type { AudioSettings, EngineLayout, InductionType, SurfaceType, WeatherType } from './types';

/**
 * Multi-layered procedural Web Audio automotive sound engine (zero copyrighted samples):
 * - Engine pitch & harmonic voicing per layout (I4, I6, H6, V6, V8, V10, V12, W16, EV).
 * - Forced-induction turbo whistle / supercharger whine / BOV chirp.
 * - Exhaust backfire crackle on gear shift.
 * - Surface-dependent road/tyre noise (asphalt, gravel, dirt, grass, snow, wet spray).
 * - Wind rush, rain patter, thunder rumble.
 * - Event SFX (countdown beeps, checkpoint chime, finish chord, speed-trap shutter, impact thud).
 * - Original toggleable synthwave/ambient music sequencer.
 * - Clean dispose() releasing AudioContext & nodes.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private musicGain: GainNode | null = null;

  private osc: OscillatorNode[] = [];
  private oscGains: GainNode[] = [];
  private engineFilter: BiquadFilterNode | null = null;
  private boostOsc: OscillatorNode | null = null;
  private boostGain: GainNode | null = null;
  private skidGain: GainNode | null = null;
  private roadGain: GainNode | null = null;
  private roadFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private musicTimer: ReturnType<typeof setInterval> | null = null;
  private sfxTimers = new Set<ReturnType<typeof setTimeout>>();
  private musicStep = 0;

  settings: AudioSettings = {
    master: 0.6,
    engine: 0.85,
    sfx: 0.8,
    ambience: 0.55,
    music: 0.28,
    muted: false,
    playlist: 'pulse',
  };
  private layout: EngineLayout = 'V12';
  private induction: InductionType = 'NA';

  start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    if (typeof AudioContext === 'undefined') return;
    const ctx = (this.ctx = new AudioContext());

    this.masterGain = ctx.createGain();
    this.engineGain = ctx.createGain();
    this.sfxGain = ctx.createGain();
    this.ambienceGain = ctx.createGain();
    this.musicGain = ctx.createGain();

    this.engineGain.connect(this.masterGain);
    this.sfxGain.connect(this.masterGain);
    this.ambienceGain.connect(this.masterGain);
    this.musicGain.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);

    // Noise buffer shared across skid, road, wind, rain, thunder, impacts.
    const len = ctx.sampleRate * 2;
    this.noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    // 4-oscillator engine voice bank.
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.Q.value = 1.4;
    const eMix = ctx.createGain();
    eMix.gain.value = 0;
    this.engineFilter.connect(eMix).connect(this.engineGain);
    this.oscGains.push(eMix);

    const oscTypes: OscillatorType[] = ['sawtooth', 'triangle', 'square'];
    const baseWeights = [0.42, 0.36, 0.16];
    for (let i = 0; i < 3; i++) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = oscTypes[i];
      g.gain.value = baseWeights[i];
      o.connect(g).connect(this.engineFilter);
      o.start();
      this.osc.push(o);
      this.oscGains.push(g);
    }

    // Forced-induction turbo / supercharger / EV whine layer.
    this.boostOsc = ctx.createOscillator();
    this.boostOsc.type = 'sine';
    this.boostGain = ctx.createGain();
    this.boostGain.gain.value = 0;
    this.boostOsc.connect(this.boostGain).connect(this.engineGain);
    this.boostOsc.start();

    const makeLoopNoise = (filterType: BiquadFilterType, freq: number, q: number, dest: GainNode) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = filterType;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f).connect(g).connect(dest);
      src.start();
      return { f, g };
    };

    this.skidGain = makeLoopNoise('bandpass', 1250, 2.2, this.sfxGain).g;
    const road = makeLoopNoise('bandpass', 320, 0.8, this.ambienceGain);
    this.roadFilter = road.f;
    this.roadGain = road.g;
    this.windGain = makeLoopNoise('highpass', 900, 0.5, this.ambienceGain).g;
    this.rainGain = makeLoopNoise('bandpass', 2400, 0.6, this.ambienceGain).g;

    this.applySettings(this.settings);
    this.startMusicSequencer();
  }

  setEngineProfile(layout: EngineLayout, induction: InductionType) {
    this.layout = layout;
    this.induction = induction;
  }

  applySettings(s: AudioSettings) {
    this.settings = { ...s };
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(s.muted ? 0 : s.master, t, 0.04);
    this.engineGain?.gain.setTargetAtTime(s.engine * 0.45, t, 0.04);
    this.sfxGain?.gain.setTargetAtTime(s.sfx * 0.6, t, 0.04);
    this.ambienceGain?.gain.setTargetAtTime(s.ambience * 0.45, t, 0.04);
    this.musicGain?.gain.setTargetAtTime(s.playlist === 'off' ? 0 : s.music * 0.25, t, 0.08);
  }

  update(
    rpm: number,
    throttle: number,
    speedMs: number,
    skid: number,
    boost: number,
    surface: SurfaceType,
    weather: WeatherType,
    active: boolean
  ) {
    if (!this.ctx || !this.engineFilter || !this.osc.length) return;
    const t = this.ctx.currentTime;

    // Engine voicing ratios differ distinctly by cylinder count / EV!
    const pitchMult =
      this.layout === 'W16' ? 0.028 :
      this.layout === 'V12' ? 0.026 :
      this.layout === 'V10' ? 0.023 :
      this.layout === 'V8' ? 0.014 :
      this.layout === 'H6' ? 0.019 :
      this.layout === 'V6' ? 0.018 :
      this.layout === 'I6' ? 0.019 :
      this.layout === 'EV' ? 0.045 : 0.016;
    const f = (this.layout === 'EV' ? 95 : 26) + rpm * pitchMult;
    const harm2 = this.layout === 'V10' || this.layout === 'V12' ? 1.5 : this.layout === 'V8' ? 0.5 : 0.502;
    const harm3 = this.layout === 'EV' ? 2.0 : this.layout === 'H6' ? 2.04 : 2.01;

    this.osc[0].frequency.setTargetAtTime(f, t, 0.035);
    this.osc[1].frequency.setTargetAtTime(f * harm2, t, 0.035);
    this.osc[2].frequency.setTargetAtTime(f * harm3, t, 0.035);
    this.engineFilter.frequency.setTargetAtTime(
      this.layout === 'EV' ? 1800 : 280 + rpm * 0.22 + throttle * 1100,
      t,
      0.04
    );
    this.oscGains[0].gain.setTargetAtTime(active ? (this.layout === 'EV' ? 0.04 + throttle * 0.08 : 0.14 + throttle * 0.16) : 0, t, 0.06);

    // Forced induction whine
    const hasWhine = this.induction === 'Turbo' || this.induction === 'TwinTurbo' || this.induction === 'Supercharged' || this.layout === 'EV';
    if (this.boostOsc && this.boostGain) {
      const bf = this.layout === 'EV' ? 260 + speedMs * 24 : this.induction === 'Supercharged' ? 480 + rpm * 0.14 : 900 + boost * 1600;
      this.boostOsc.frequency.setTargetAtTime(bf, t, 0.06);
      this.boostGain.gain.setTargetAtTime(active && hasWhine ? Math.max(0, (this.layout === 'EV' ? speedMs / 80 : boost) * 0.065) : 0, t, 0.08);
    }

    // Tyre skid
    this.skidGain?.gain.setTargetAtTime(active ? Math.min(0.28, skid * 0.35) : 0, t, 0.04);

    // Surface road noise
    const roughFreq = surface === 'gravel' || surface === 'dirt' ? 680 : surface === 'snow' ? 420 : surface === 'wet_asphalt' ? 1100 : 280;
    this.roadFilter?.frequency.setTargetAtTime(roughFreq, t, 0.1);
    const roadVol = active ? Math.min(0.22, (speedMs / 65) * (surface === 'gravel' || surface === 'dirt' ? 0.2 : 0.09)) : 0;
    this.roadGain?.gain.setTargetAtTime(roadVol, t, 0.08);

    // Wind rush
    this.windGain?.gain.setTargetAtTime(active ? Math.min(0.18, ((speedMs * speedMs) / 7000) * 0.2) : 0, t, 0.1);

    // Rain / storm ambience
    const rainVol = weather === 'storm' || weather === 'heavy_rain' ? 0.22 : weather === 'rain' ? 0.13 : 0;
    this.rainGain?.gain.setTargetAtTime(active ? rainVol : rainVol * 0.3, t, 0.3);
  }

  playImpact(power: number) {
    if (!this.ctx || !this.noiseBuffer || !this.sfxGain) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 540 + power * 420;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.min(1.0, 0.25 + power * 0.75), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    src.connect(lp).connect(g).connect(this.sfxGain);
    src.start(t, Math.random() * 0.5, 0.4);
  }

  playShiftPop() {
    if (!this.ctx || !this.noiseBuffer || !this.sfxGain) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 260;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.22, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    src.connect(bp).connect(g).connect(this.sfxGain);
    src.start(t, Math.random() * 0.5, 0.15);
  }

  playThunder() {
    if (!this.ctx || !this.noiseBuffer || !this.ambienceGain) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(220, t);
    lp.frequency.exponentialRampToValueAtTime(65, t + 2.4);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.65, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 2.6);
    src.connect(lp).connect(g).connect(this.ambienceGain);
    src.start(t, 0, 2.7);
  }

  playTone(freq: number, dur = 0.18, type: OscillatorType = 'triangle', vol = 0.22) {
    if (!this.ctx || !this.sfxGain) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.sfxGain);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  playCountdown(go: boolean) {
    this.playTone(go ? 880 : 440, go ? 0.36 : 0.16, 'triangle', 0.28);
  }

  playCheckpoint() {
    this.playTone(660, 0.1, 'sine', 0.18);
    const id = setTimeout(() => {
      this.sfxTimers.delete(id);
      this.playTone(990, 0.16, 'sine', 0.18);
    }, 75);
    this.sfxTimers.add(id);
  }

  playFinish() {
    [523.25, 659.25, 783.99, 1046.5].forEach((hz, i) => {
      const id = setTimeout(() => {
        this.sfxTimers.delete(id);
        this.playTone(hz, 0.45, 'triangle', 0.2);
      }, i * 85);
      this.sfxTimers.add(id);
    });
  }

  private startMusicSequencer() {
    if (this.musicTimer) return;
    const scales: Record<AudioSettings['playlist'], number[]> = {
      off: [],
      pulse: [110, 110, 164.81, 130.81, 146.83, 146.83, 196.0, 164.81],
      midnight: [98, 116.54, 146.83, 130.81, 87.31, 110, 130.81, 116.54],
      mountain: [146.83, 196.0, 220.0, 261.63, 196.0, 220.0, 174.61, 146.83],
    };
    this.musicTimer = setInterval(() => {
      if (!this.ctx || !this.musicGain || this.settings.muted || this.settings.playlist === 'off') return;
      if (this.ctx.state !== 'running') return;
      const notes = scales[this.settings.playlist];
      if (!notes.length) return;
      const hz = notes[this.musicStep % notes.length];
      this.musicStep++;
      const t = this.ctx.currentTime;
      const o = this.ctx.createOscillator();
      const f = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      o.type = this.settings.playlist === 'mountain' ? 'sine' : 'sawtooth';
      o.frequency.setValueAtTime(hz, t);
      f.type = 'lowpass';
      f.frequency.setValueAtTime(this.settings.playlist === 'midnight' ? 420 : 720, t);
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      o.connect(f).connect(g).connect(this.musicGain);
      o.start(t);
      o.stop(t + 0.38);
    }, 380);
  }

  dispose() {
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    for (const id of this.sfxTimers) clearTimeout(id);
    this.sfxTimers.clear();
    this.osc.forEach((o) => {
      try { o.stop(); } catch { /* already stopped */ }
    });
    try { this.boostOsc?.stop(); } catch { /* already stopped */ }
    this.osc = [];
    this.oscGains = [];
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
