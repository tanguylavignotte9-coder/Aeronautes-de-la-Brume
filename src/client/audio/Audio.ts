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
    this.loops.leak = this.noiseLoop('highpass', 3200, 0.8);
    this.loops.squeal = this.toneLoop([1870, 1874]);
    this.loops.stove = this.noiseLoop('lowpass', 900, 0.6);
    this.loops.purr = this.noiseLoop('lowpass', 110, 1.2);
    this.loops.crowd = this.noiseLoop('bandpass', 520, 0.9);
    this.loops.crowd2 = this.noiseLoop('bandpass', 1300, 1.6);
    this.loops.crackle = this.noiseLoop('highpass', 2600, 0.5);
    // sortie du gramophone : pavillon nasillard (passe-bande) et léger écho de la cabine
    this.musicBus = ctx.createGain(); this.musicBus.gain.value = 0;
    const horn = ctx.createBiquadFilter(); horn.type = 'bandpass'; horn.frequency.value = 1100; horn.Q.value = 0.5;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
    this.musicBus.connect(horn).connect(lp).connect(this.master);
  }

  private musicBus!: GainNode;
  private music: { name: string; idx: number; next: number } | null = null;
  private purrPhase = 0;
  private crowdT = 0;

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
  update(dt: number, o: { airspeed: number; altitudeWind: number; fireK: number; doorOpen: boolean; distFurnace: number; safety: boolean; distBoiler: number; whistle: boolean; rpm: number; distEngine: number; governor: number; distGovernor: number; inFog: boolean; walking: boolean; running: boolean; shipMotion: number; burner: number; distBurner: number; rain: number; shelter: number; gust: number;
    leak?: number; distLeak?: number; bearing?: number; distBearing?: number; stove?: number; distStove?: number;
    music?: string | null; distMusic?: number; purr?: number; crowd?: number; night?: number }) {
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
    // pannes : sifflement du joint, grincement du palier
    this.set('leak', (o.leak ?? 0) * 0.3 * att((o.distLeak ?? 99) * 0.5));
    this.set('squeal', (o.bearing ?? 0) * 0.05 * att((o.distBearing ?? 99) * 0.6) * (0.6 + 0.4 * Math.sin(this.ctx.currentTime * 7)));
    // confort de bord : le poêle crépite, le chat ronronne quand on s'approche
    this.set('stove', (o.stove ?? 0) * 0.05 * att((o.distStove ?? 99) * 1.2));
    if ((o.stove ?? 0) > 0 && Math.random() < dt * 3) this.tone(1800 + Math.random() * 2000, 0.01, 0.03 * att((o.distStove ?? 99) * 1.2), 'square');
    {
      const near = Math.max(0, 1 - (o.purr ?? 99) / 1.4);
      this.purrPhase += dt * 2 * Math.PI * 0.45;
      this.set('purr', near * near * 0.35 * (0.55 + 0.45 * Math.sin(this.purrPhase)));
    }
    // foule : murmure et éclats de voix, selon le nombre d'habitants proches
    {
      const c = o.crowd ?? 0;
      this.set('crowd', c * 0.05);
      this.set('crowd2', c * 0.018 * (0.6 + 0.4 * Math.sin(this.ctx.currentTime * 1.7)));
      this.crowdT -= dt;
      if (c > 0.05 && this.crowdT <= 0) {
        this.crowdT = 0.4 + Math.random() * 2.5 / (0.3 + c);
        const r = Math.random();
        if (r < 0.45) this.voice(0.06 * c);
        else if (r < 0.65) this.tone(380 + Math.random() * 60, 0.08, 0.03 * c, 'triangle');            // marteau lointain
        else if (r < 0.8) { this.tone(500, 0.3, 0.02 * c, 'sine'); setTimeout(() => this.tone(420, 0.4, 0.02 * c, 'sine'), 300); } // pigeons
        else this.burst(0.15, 'lowpass', 300, 0.06 * c, 1);                                           // roues de charrette
      }
    }
    this.stepMusic(o.music ?? null, o.distMusic ?? 99);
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
      case 'growl': this.tone(70 + Math.random() * 20, 0.9, 0.18, 'sawtooth', 160); setTimeout(() => this.tone(55, 0.6, 0.12, 'sawtooth', 140), 350); break;
      case 'gulp': for (let i = 0; i < 3; i++) setTimeout(() => { this.burst(0.12, 'lowpass', 400, 0.25 * a, 2); this.tone(180 + i * 15, 0.08, 0.06 * a, 'sine'); }, i * 330); break;
      case 'eat': for (let i = 0; i < 4; i++) setTimeout(() => this.burst(0.09, 'bandpass', 2400, 0.18 * a, 1.5), i * 260 + Math.random() * 80); break;
      case 'tool': this.tone(1800 + Math.random() * 900, 0.12, 0.12 * a, 'triangle'); this.burst(0.06, 'highpass', 3000, 0.1 * a, 1); break;
      case 'fixed': this.tone(660, 0.3, 0.12 * a, 'sine'); setTimeout(() => this.tone(990, 0.5, 0.12 * a, 'sine'), 120); break;
      case 'fault': this.burst(1.2, 'highpass', 2000, 0.5 * a, 0.8); this.tone(140, 0.3, 0.3 * a, 'square', 500); break;
      case 'bell': for (const [f, v] of [[880, 0.25], [1320, 0.12], [1760, 0.06]]) this.tone(f, 2.2, v * a, 'sine'); break;
      case 'strike': this.burst(0.25, 'highpass', 3000, 0.8 * a, 2); this.tone(60, 0.8, 0.3 * a, 'sawtooth', 400); break;
    }
  }

  /** Une voix au loin : voyelle formantique brève (on ne comprend pas les mots). */
  private voice(vol: number) {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    const f0 = 110 + Math.random() * 140;
    o.frequency.setValueAtTime(f0, t); o.frequency.linearRampToValueAtTime(f0 * (0.85 + Math.random() * 0.3), t + 0.35);
    const vowels = [[700, 1200], [400, 2000], [300, 900], [600, 1700]];
    const [f1, f2] = vowels[Math.floor(Math.random() * vowels.length)];
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3 + Math.random() * 0.3);
    for (const f of [f1, f2]) { const b = ctx.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = 6; o.connect(b).connect(g); }
    g.connect(this.master);
    o.start(t); o.stop(t + 0.8);
  }

  /** Le gramophone : un séquenceur de notes, programmé un peu en avance. */
  private stepMusic(name: string | null, dist: number) {
    const ctx = this.ctx!;
    const v = name ? 0.5 / (1 + dist * dist * 0.08) : 0;
    this.musicBus.gain.setTargetAtTime(v, ctx.currentTime, 0.1);
    this.set('crackle', name ? v * 0.05 : 0);
    if (!name) { this.music = null; return; }
    const tune = TUNES[name] ?? TUNES.base;
    if (!this.music || this.music.name !== name) this.music = { name, idx: 0, next: ctx.currentTime + 0.3 };
    const m = this.music;
    const beat = 60 / tune.bpm;
    while (m.next < ctx.currentTime + 0.25) {
      const [mel, len, bass] = tune.notes[m.idx % tune.notes.length];
      const dur = len * beat;
      if (mel > 0) this.note(mel, m.next, dur * 0.95, tune.lead, 0.11);
      if (bass > 0) this.note(bass, m.next, Math.min(dur, beat) * 0.9, 'triangle', 0.16);
      // accompagnement (valse/java : « boum-tchac-tchac »)
      if (tune.chords && bass < 0) this.note(-bass, m.next, beat * 0.4, 'square', 0.035);
      m.next += dur;
      m.idx++;
    }
  }

  private note(midi: number, t: number, dur: number, type: OscillatorType, vol: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = 440 * Math.pow(2, (midi - 69) / 12);
    // léger pleurage du disque
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.55; const lg = ctx.createGain(); lg.gain.value = o.frequency.value * 0.004; lfo.connect(lg).connect(o.frequency);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(vol * 0.4, t + dur * 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.musicBus);
    o.start(t); o.stop(t + dur + 0.05); lfo.start(t); lfo.stop(t + dur + 0.05);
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

type Step = [number, number, number];
/** Airs originaux, notés en MIDI : [mélodie, durée en temps, basse (négatif = accord seul)]. */
const TUNES: Record<string, { bpm: number; lead: OscillatorType; chords: boolean; notes: Step[] }> = {
  // « Le vieux disque de bord » : une romance lente
  base: { bpm: 84, lead: 'triangle', chords: false, notes: [
    [67, 1, 48], [72, 1, 0], [74, 1, 55], [76, 2, 0], [74, 1, 53], [72, 1, 0], [69, 2, 50], [0, 1, 0],
    [67, 1, 53], [69, 1, 0], [72, 1, 55], [74, 2, 0], [72, 1, 55], [71, 1, 0], [72, 3, 48], [0, 1, 0],
  ] },
  // « Valse des brumes » (3/4)
  disque_valse: { bpm: 150, lead: 'square', chords: true, notes: [
    [76, 1, 45], [0, 1, -64], [79, 1, -64], [77, 1, 45], [76, 1, -64], [74, 1, -64], [72, 2, 41], [0, 1, -65],
    [74, 1, 43], [76, 1, -62], [77, 1, -62], [79, 2, 43], [0, 1, -62], [76, 3, 48],
    [72, 1, 45], [0, 1, -64], [76, 1, -64], [81, 2, 41], [79, 1, -65], [77, 1, 43], [76, 1, -62], [74, 1, -62], [72, 3, 48],
  ] },
  // « Java du quai » (accordéon, 3/4 plus vif)
  disque_java: { bpm: 176, lead: 'sawtooth', chords: true, notes: [
    [69, 1, 45], [72, 1, -64], [76, 1, -64], [75, 1, 40], [76, 1, -64], [77, 1, -64], [76, 2, 45], [72, 1, -64],
    [71, 1, 40], [72, 1, -62], [74, 1, -62], [72, 1, 40], [71, 1, -62], [69, 1, -62], [68, 2, 40], [71, 1, -62],
    [69, 1, 45], [72, 1, -64], [76, 1, -64], [81, 2, 41], [79, 1, -65], [77, 1, 40], [76, 1, -62], [71, 1, -62], [69, 3, 45],
  ] },
  // « Marche des aéronautes » (2/4, cuivres)
  disque_marche: { bpm: 112, lead: 'sawtooth', chords: false, notes: [
    [67, 0.5, 43], [67, 0.5, 0], [72, 1, 36], [72, 0.5, 43], [74, 0.5, 0], [76, 1, 36], [72, 1, 43],
    [74, 0.5, 43], [76, 0.5, 0], [77, 1, 38], [76, 0.5, 43], [74, 0.5, 0], [76, 2, 36],
    [79, 1, 43], [77, 0.5, 0], [76, 0.5, 0], [74, 1, 43], [71, 1, 0], [72, 2, 36], [0, 1, 43],
  ] },
};
