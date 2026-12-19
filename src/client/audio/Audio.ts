import type { GameEventKind } from '../../shared/sim/state';

/** Sons entièrement synthétisés (WebAudio) : aucun fichier audio requis. */
export class Audio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private loops: Record<string, { gain: GainNode; filter?: BiquadFilterNode; osc?: OscillatorNode[] }> = {};
  private chuffAcc = 0;
  private chuffN = 0;
  private govPhase = 0;
  private stepAcc = 0;

  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain(); this.master.gain.value = 0.7; this.master.connect(ctx.destination);
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = 0.97 * b + 0.03 * w; d[i] = w * 0.5 + b * 2; }
    this.loops.wind = this.noiseLoop('bandpass', 400, 0.6);
    this.loops.fire = this.noiseLoop('lowpass', 220, 1);
    this.loops.hiss = this.noiseLoop('highpass', 2500, 1);
    this.loops.fog = this.noiseLoop('lowpass', 120, 1);
    // sifflet de locomotive : accord grave à trois cloches + souffle de vapeur
    this.loops.whistle = this.toneLoop([277, 330, 415, 554]);
    this.loops.whistleAir = this.noiseLoop('bandpass', 1100, 1.5);
    this.loops.creak = this.noiseLoop('bandpass', 900, 8);
    this.loops.burner = this.noiseLoop('lowpass', 380, 0.8);
    this.loops.rain = this.noiseLoop('highpass', 1600, 0.4);
    this.loops.roof = this.noiseLoop('bandpass', 700, 0.7);
    this.loops.governor = this.noiseLoop('bandpass', 4200, 2.5);
  }

  private noiseLoop(type: BiquadFilterType, freq: number, q: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    src.playbackRate.value = 0.7 + Math.random() * 0.6;
    const filter = ctx.createBiquadFilter(); filter.type = type; filter.frequency.value = freq; filter.Q.value = q;
    const gain = ctx.createGain(); gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(this.master);
    src.start();
    return { gain, filter };
  }

  private toneLoop(freqs: number[]) {
    const ctx = this.ctx!;
    const gain = ctx.createGain(); gain.gain.value = 0;
    const osc = freqs.map((f) => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; const g = ctx.createGain(); g.gain.value = 0.15; o.connect(g).connect(gain); o.start(); return o; });
    const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 2200;
    gain.disconnect(); gain.connect(filter).connect(this.master);
    return { gain, filter, osc };
  }

  private set(name: string, v: number) {
    const l = this.loops[name];
    if (l && this.ctx) l.gain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.08);
  }

  /** Mise à jour des ambiances continues. Les distances sont en mètres. */
  update(dt: number, o: { airspeed: number; altitudeWind: number; fireK: number; doorOpen: boolean; distFurnace: number; safety: boolean; distBoiler: number; whistle: boolean; rpm: number; distEngine: number; governor: number; distGovernor: number; inFog: boolean; walking: boolean; running: boolean; shipMotion: number; burner: number; distBurner: number; rain: number; shelter: number; gust: number }) {
    if (!this.ctx) return;
    const att = (d: number) => 1 / (1 + d * d * 0.02);
    this.set('wind', Math.min(0.22, 0.015 + o.altitudeWind * 0.007 + o.airspeed * 0.007 + o.gust * 0.09));
    // pluie : ruissellement dehors, crépitement sur le toit à l'abri
    this.set('rain', o.rain * (0.3 - o.shelter * 0.2));
    this.set('roof', o.rain * o.shelter * 0.25);
    this.loops.wind.filter!.frequency.setTargetAtTime(240 + o.airspeed * 22, this.ctx.currentTime, 0.2);
    this.set('fire', o.fireK * (o.doorOpen ? 0.7 : 0.25) * att(o.distFurnace));
    this.set('hiss', o.safety ? 0.35 * att(o.distBoiler * 0.3) : 0);
    this.set('whistle', o.whistle ? 0.75 : 0);
    this.set('whistleAir', o.whistle ? 0.35 : 0);
    this.set('fog', o.inFog ? 0.5 : 0);
    this.set('creak', Math.min(0.05, o.shipMotion * 0.01));
    this.set('burner', Math.min(0.9, o.burner * 0.9) * att(o.distBurner * 0.5));
    this.loops.burner.filter!.frequency.setTargetAtTime(260 + o.burner * 500, this.ctx.currentTime, 0.1);
    // machine à vapeur double effet, deux cylindres : quatre coups d'échappement par tour de vilebrequin,
    // le premier de chaque paire un peu plus appuyé, comme une locomotive. Le régime règle la cadence.
    const rate = Math.abs(o.rpm) * 8.9;
    this.chuffAcc += rate * dt;
    if (this.chuffAcc >= 1) {
      this.chuffAcc = Math.min(this.chuffAcc - 1, 1);
      const k = this.chuffN++ % 4;
      const load = Math.min(1, Math.abs(o.rpm) * 0.8 + 0.25);
      const v = (k % 2 === 0 ? 1 : 0.7) * load * att(o.distEngine * 0.45);
      const dur = Math.max(0.07, Math.min(0.32, 1.1 / Math.max(rate, 1)));
      this.chuff(dur, v);
      // coup sourd de la bielle et du piston en bout de course
      if (k % 2 === 0) this.tone(58 + Math.random() * 8, 0.12, 0.22 * v, 'sine');
      if (k === 0) this.tone(160, 0.05, 0.06 * v, 'square', 500);
    }
    // régulateur à boules : léger chuintement de vapeur au presse-étoupe, qui pulse avec la
    // rotation, et un petit cliquetis de la tringlerie ; ne s'entend que tout près
    {
      const near = Math.max(0, 1 - o.distGovernor / 3.5);
      const spin = Math.sqrt(o.governor) * 2.2 / (Math.PI * 2); // tours par seconde
      this.govPhase += spin * dt * Math.PI * 2;
      const puls = 0.75 + 0.25 * Math.sin(this.govPhase * 2);
      this.set('governor', o.governor > 0.5 ? near * near * 0.07 * puls * Math.min(1, o.governor / 6) : 0);
      if (near > 0 && o.governor > 0.5 && this.govPhase > Math.PI * 2) {
        this.govPhase -= Math.PI * 2;
        this.tone(2400 + Math.random() * 300, 0.025, 0.02 * near * near, 'triangle');
      }
      if (this.govPhase > Math.PI * 2) this.govPhase -= Math.PI * 2;
    }
    // pas
    if (o.walking) {
      this.stepAcc += dt * (o.running ? 3.2 : 2.0);
      if (this.stepAcc >= 1) { this.stepAcc -= 1; this.burst(0.05, 'lowpass', 700, 0.12, 1); this.tone(110 + Math.random() * 30, 0.06, 0.05, 'triangle'); }
    }
  }

  event(kind: GameEventKind, dist: number) {
    if (!this.ctx) return;
    const a = 1 / (1 + dist * dist * 0.01);
    switch (kind) {
      case 'coin': this.tone(1320, 0.4, 0.2 * a, 'sine'); setTimeout(() => this.tone(1760, 0.5, 0.18 * a, 'sine'), 90); break;
      case 'shovel': this.burst(0.35, 'bandpass', 2000, 0.3 * a, 1.5); break;
      case 'coalIn': this.burst(0.25, 'lowpass', 600, 0.5 * a, 1); this.burst(0.6, 'lowpass', 200, 0.3 * a, 1); break;
      case 'clank': this.tone(220, 0.15, 0.25 * a, 'square', 900); this.tone(331, 0.1, 0.15 * a, 'square', 1200); break;
      case 'valve': this.tone(700 + Math.random() * 200, 0.04, 0.04 * a, 'triangle'); break;
      case 'thud': this.burst(0.6, 'lowpass', 140, 0.9 * a, 1); this.tone(55, 0.6, 0.5 * a, 'sine'); break;
      case 'explosion': this.burst(2.5, 'lowpass', 300, 1.5 * a, 1); this.tone(40, 2, 0.9 * a, 'sine'); break;
      case 'crateUp': this.burst(0.2, 'lowpass', 500, 0.3 * a, 1); break;
      case 'crateDown': this.burst(0.25, 'lowpass', 300, 0.5 * a, 1); this.tone(90, 0.2, 0.3 * a, 'sine'); break;
      case 'moor': this.burst(0.8, 'bandpass', 700, 0.3 * a, 4); this.tone(180, 0.3, 0.2 * a, 'square', 600); break;
      case 'unmoor': this.burst(0.6, 'bandpass', 900, 0.3 * a, 4); break;
      case 'fill': this.burst(2.5, 'lowpass', 350, 0.4 * a, 1); this.tone(880, 0.6, 0.2 * a, 'sine'); setTimeout(() => this.tone(1175, 0.8, 0.18 * a, 'sine'), 140); break;
      case 'deny': this.tone(180, 0.18, 0.3 * a, 'square', 700); setTimeout(() => this.tone(150, 0.25, 0.3 * a, 'square', 600), 200); break;
      case 'ignite': this.burst(1.0, 'lowpass', 400, 0.6 * a, 1); break;
      case 'cough': this.burst(0.25, 'bandpass', 350, 0.6, 3); break;
      case 'splash': this.burst(0.5, 'highpass', 1500, 0.3 * a, 1); break;
      case 'lightning': {
        // la lumière arrive tout de suite, le son à 340 m/s
        const v = 1 / (1 + (dist / 900) ** 2);
        setTimeout(() => {
          if (dist < 500) this.burst(0.4, 'highpass', 1200, 0.9 * v, 0.7);
          this.burst(3.5 + Math.random() * 2, 'lowpass', 90 + Math.random() * 80, 1.4 * v, 0.8);
          setTimeout(() => this.burst(2.5, 'lowpass', 70, 0.9 * v, 0.8), 300 + Math.random() * 500);
        }, (dist / 340) * 1000);
        break;
      }
      case 'strike': this.burst(0.25, 'highpass', 3000, 0.8 * a, 2); this.tone(60, 0.8, 0.3 * a, 'sawtooth', 400); break;
    }
  }

  /** Coup d'échappement : attaque franche, souffle grave puis sifflement de vapeur. */
  private chuff(dur: number, vol: number) {
    const ctx = this.ctx!;
    if (vol < 0.002) return;
    const t = ctx.currentTime;
    for (const [type, freq, q, k] of [['lowpass', 520, 0.8, 0.75], ['bandpass', 1500, 0.9, 0.35]] as [BiquadFilterType, number, number, number][]) {
      const src = ctx.createBufferSource(); src.buffer = this.noise;
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq * 1.4, t); f.frequency.exponentialRampToValueAtTime(freq * 0.7, t + dur);
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol * k, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f).connect(g).connect(this.master);
      src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
    }
  }

  private burst(dur: number, type: BiquadFilterType, freq: number, vol: number, q: number) {
    const ctx = this.ctx!;
    if (vol < 0.002) return;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
  }

  private tone(freq: number, dur: number, vol: number, type: OscillatorType, filterFreq?: number) {
    const ctx = this.ctx!;
    if (vol < 0.002) return;
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node: AudioNode = o;
    if (filterFreq) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filterFreq; o.connect(f); node = f; }
    node.connect(g).connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  }
}
