/** Synthesised engine / tyre / impact audio (no sampled recordings). */
export class Audio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private osc: OscillatorNode[] = [];
  private engineGain!: GainNode;
  private filter!: BiquadFilterNode;
  private skidGain!: GainNode;
  private noise!: AudioBuffer;
  muted = false;

  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(ctx.destination);
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.filter.connect(this.engineGain).connect(this.master);
    for (const [type, g] of [['sawtooth', 0.5], ['square', 0.25], ['triangle', 0.5]] as [OscillatorType, number][]) {
      const o = ctx.createOscillator();
      const gain = ctx.createGain();
      o.type = type;
      gain.gain.value = g;
      o.connect(gain).connect(this.filter);
      o.start();
      this.osc.push(o);
    }
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1100;
    bp.Q.value = 2;
    this.skidGain = ctx.createGain();
    this.skidGain.gain.value = 0;
    src.connect(bp).connect(this.skidGain).connect(this.master);
    src.start();
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.value = m ? 0 : 0.5;
  }

  update(rpm: number, throttle: number, skid: number, active: boolean) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = 28 + rpm * 0.018;
    this.osc[0].frequency.setTargetAtTime(f, t, 0.04);
    this.osc[1].frequency.setTargetAtTime(f * 0.5, t, 0.04);
    this.osc[2].frequency.setTargetAtTime(f * 2.02, t, 0.04);
    this.filter.frequency.setTargetAtTime(300 + rpm * 0.18 + throttle * 900, t, 0.05);
    this.engineGain.gain.setTargetAtTime(active ? 0.1 + throttle * 0.12 : 0, t, 0.08);
    this.skidGain.gain.setTargetAtTime(active ? Math.min(0.25, skid) : 0, t, 0.05);
  }

  thud(power: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 600;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.min(1, power), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    src.connect(lp).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.5, 0.4);
  }
}
