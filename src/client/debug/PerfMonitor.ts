import type * as THREE from 'three';
import type { QualitySettings } from '../Settings';

/** Un échantillon par image. */
export interface FrameSample {
  t: number;        // horodatage (ms)
  frame: number;    // durée totale entre deux images (ms)
  sim: number;      // simulation (ms)
  steps: number;    // ticks de simulation exécutés
  update: number;   // mise à jour de la scène (ms)
  render: number;   // soumission du rendu côté CPU (ms)
  gpu: number;      // temps GPU (ms, NaN si indisponible)
  calls: number;
  tris: number;
}

export interface PerfContext {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  quality: QualitySettings;
  /** Infos de jeu utiles au diagnostic (position, état…). */
  gameInfo: () => Record<string, string | number | boolean>;
  extraCounts: () => Record<string, number>;
}

/**
 * Panneau de performance (F3) et rapport (F4). Outil de développement :
 * volontairement non diégétique, invisible tant qu'on ne l'ouvre pas.
 */
export class PerfMonitor {
  private el: HTMLDivElement;
  private graph: HTMLCanvasElement;
  private text: HTMLPreElement;
  private ring: FrameSample[] = [];
  private capture: FrameSample[] | null = null;
  private captureEnd = 0;
  private lastText = 0;
  visible = false;
  status = '';
  onSetting: ((key: string) => void) | null = null;

  constructor(private ctx: PerfContext) {
    this.el = document.createElement('div');
    Object.assign(this.el.style, {
      position: 'fixed', top: '8px', left: '8px', zIndex: '50', display: 'none',
      background: 'rgba(10,8,6,0.82)', color: '#e8d8b0', font: '12px/1.35 Consolas, monospace',
      padding: '8px 10px', border: '1px solid #6b5530', borderRadius: '4px', pointerEvents: 'none', minWidth: '330px',
    } satisfies Partial<CSSStyleDeclaration>);
    this.graph = document.createElement('canvas');
    this.graph.width = 330; this.graph.height = 70;
    this.text = document.createElement('pre');
    this.text.style.margin = '6px 0 0';
    this.el.append(this.graph, this.text);
    document.body.append(this.el);

    addEventListener('keydown', (e) => {
      if (e.code === 'F3') { e.preventDefault(); this.toggle(); }
      if (e.code === 'F4') { e.preventDefault(); this.startCapture(10); }
      if (this.visible && /^Digit[1-6]$/.test(e.code)) this.onSetting?.(e.code.slice(5));
    });
  }

  toggle() { this.visible = !this.visible; this.el.style.display = this.visible ? 'block' : 'none'; }

  push(s: FrameSample) {
    this.ring.push(s);
    if (this.ring.length > 600) this.ring.shift();
    if (this.capture) {
      this.capture.push(s);
      if (s.t >= this.captureEnd) this.finishCapture();
    }
    if (this.visible && s.t - this.lastText > 250) { this.lastText = s.t; this.draw(); }
  }

  startCapture(seconds: number) {
    if (this.capture) return;
    this.capture = [];
    this.captureEnd = performance.now() + seconds * 1000;
    this.status = `Capture du rapport en cours (${seconds} s)… jouez normalement.`;
    if (!this.visible) this.toggle();
  }

  private finishCapture() {
    const samples = this.capture!;
    this.capture = null;
    const report = this.buildReport(samples);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const name = `rapport-perf-${stamp}.txt`;
    const blob = new Blob([report], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    navigator.clipboard?.writeText(report).catch(() => undefined);
    this.status = `Rapport enregistré : dossier "rapports/${name}" (et copié dans le presse-papier).`;
  }

  private stats(values: number[]) {
    const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
    if (!v.length) return { avg: NaN, p50: NaN, p95: NaN, p99: NaN, max: NaN };
    const q = (p: number) => v[Math.min(v.length - 1, Math.floor(p * v.length))];
    return { avg: v.reduce((a, b) => a + b, 0) / v.length, p50: q(0.5), p95: q(0.95), p99: q(0.99), max: v[v.length - 1] };
  }

  private sceneCounts() {
    let meshes = 0, visibleMeshes = 0, shadowCasters = 0, lights = 0, pointLights = 0, transparent = 0;
    this.ctx.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        meshes++;
        if (o.visible) { visibleMeshes++; if (o.castShadow) shadowCasters++; if (!Array.isArray(m.material) && m.material.transparent) transparent++; }
      }
      if ((o as THREE.Light).isLight && o.visible) { lights++; if ((o as THREE.PointLight).isPointLight) pointLights++; }
    });
    return { meshes, visibleMeshes, shadowCasters, lights, pointLights, transparent };
  }

  private draw() {
    const g = this.graph.getContext('2d')!;
    g.clearRect(0, 0, 330, 70);
    g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(0, 0, 330, 70);
    const yOf = (ms: number) => 70 - Math.min(70, (ms / 50) * 70);
    g.strokeStyle = '#4a7a3a'; g.beginPath(); g.moveTo(0, yOf(16.7)); g.lineTo(330, yOf(16.7)); g.stroke();
    g.strokeStyle = '#7a6a2a'; g.beginPath(); g.moveTo(0, yOf(33.3)); g.lineTo(330, yOf(33.3)); g.stroke();
    const n = Math.min(330, this.ring.length);
    for (let i = 0; i < n; i++) {
      const s = this.ring[this.ring.length - n + i];
      const x = i;
      let y = 70;
      for (const [v, c] of [[s.sim, '#c05a3a'], [s.update, '#c0a03a'], [s.render, '#3a8ac0']] as const) {
        const h = (v / 50) * 70; g.fillStyle = c; g.fillRect(x, y - h, 1, h); y -= h;
      }
      g.fillStyle = '#ffffff'; g.fillRect(x, yOf(s.frame), 1, 1);
    }
    const last = this.ring.slice(-120);
    const f = this.stats(last.map((s) => s.frame));
    const r = this.ctx.renderer;
    const c = this.sceneCounts();
    const q = this.ctx.quality;
    const avg = (k: keyof FrameSample) => this.stats(last.map((s) => s[k] as number)).avg;
    const info = this.ctx.gameInfo();
    const lines = [
      `FPS ${(1000 / f.avg).toFixed(0)}   image ${f.avg.toFixed(1)} ms  (p95 ${f.p95.toFixed(1)}, max ${f.max.toFixed(1)})`,
      `CPU  sim ${avg('sim').toFixed(2)} (${avg('steps').toFixed(1)} ticks)  scène ${avg('update').toFixed(2)}  rendu ${avg('render').toFixed(2)} ms`,
      `GPU  ${Number.isFinite(avg('gpu')) ? avg('gpu').toFixed(2) + ' ms' : 'n/d (extension absente)'}   attente GPU/vsync ≈ ${Math.max(0, f.avg - avg('sim') - avg('update') - avg('render')).toFixed(1)} ms`,
      `Draw calls ${avg('calls').toFixed(0)}   triangles ${(avg('tris') / 1000).toFixed(0)} k   programmes ${r.info.programs?.length ?? 0}`,
      `Géométries ${r.info.memory.geometries}  textures ${r.info.memory.textures}`,
      `Maillages ${c.visibleMeshes}/${c.meshes}  ombres ${c.shadowCasters}  transparents ${c.transparent}`,
      `Lumières ${c.lights} (ponctuelles ${c.pointLights})   ${Object.entries(this.ctx.extraCounts()).map(([k, v]) => `${k} ${v}`).join('  ')}`,
      `Résolution ${r.domElement.width}×${r.domElement.height} (pixelRatio ${r.getPixelRatio().toFixed(2)})`,
      `${Object.entries(info).map(([k, v]) => `${k}: ${v}`).join('  ')}`,
      '',
      `[1] Échelle de rendu : ${Math.round(q.renderScale * 100)} %`,
      `[2] Ombres : ${q.shadows}`,
      `[3] Couches de brume : ${q.fogLayers}`,
      `[4] Réverbères dynamiques : ${q.lampLights ? 'oui' : 'non'}`,
      `[5] Limite FPS : ${q.maxFps || 'aucune'}`,
      `[6] Anticrénelage : ${q.antialias ? 'oui' : 'non'} (au redémarrage)`,
      `F4 : rapport de 10 s`,
      this.status,
    ];
    this.text.textContent = lines.join('\n');
  }

  private buildReport(samples: FrameSample[]): string {
    const r = this.ctx.renderer;
    const gl = r.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const gpuName = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    const S = (k: keyof FrameSample) => this.stats(samples.map((s) => s[k] as number));
    const fmt = (o: ReturnType<PerfMonitor['stats']>) => `moy ${o.avg.toFixed(2)}  méd ${o.p50.toFixed(2)}  p95 ${o.p95.toFixed(2)}  p99 ${o.p99.toFixed(2)}  max ${o.max.toFixed(2)}`;
    const frame = S('frame');
    const dur = (samples[samples.length - 1].t - samples[0].t) / 1000;
    const low1 = this.stats(samples.map((s) => s.frame)).p99;
    const worst = [...samples].sort((a, b) => b.frame - a.frame).slice(0, 10);
    const c = this.sceneCounts();
    const nav = navigator as Navigator & { deviceMemory?: number };
    const mem = (performance as Performance & { memory?: { usedJSHeapSize: number; totalJSHeapSize: number } }).memory;
    const out = [
      '=== RAPPORT DE PERFORMANCE — Aéronautes de la Brume ===',
      `Date : ${new Date().toLocaleString()}`,
      `Durée : ${dur.toFixed(1)} s, ${samples.length} images`,
      '',
      '--- Machine ---',
      `GPU : ${gpuName}`,
      `Navigateur : ${navigator.userAgent}`,
      `Cœurs logiques : ${navigator.hardwareConcurrency}   Mémoire : ${nav.deviceMemory ?? '?'} Go`,
      `Écran : ${screen.width}×${screen.height} @ devicePixelRatio ${devicePixelRatio}`,
      `Canvas : ${r.domElement.width}×${r.domElement.height} (pixelRatio ${r.getPixelRatio().toFixed(2)})`,
      `Tas JS : ${mem ? (mem.usedJSHeapSize / 1048576).toFixed(0) + ' / ' + (mem.totalJSHeapSize / 1048576).toFixed(0) + ' Mo' : 'n/d'}`,
      '',
      '--- Réglages ---',
      JSON.stringify(this.ctx.quality),
      '',
      '--- Images ---',
      `FPS moyen : ${(1000 / frame.avg).toFixed(1)}   1 % bas : ${(1000 / low1).toFixed(1)}`,
      `Image (ms)   : ${fmt(frame)}`,
      `Simulation   : ${fmt(S('sim'))}   (ticks/image moy ${S('steps').avg.toFixed(2)})`,
      `Scène (CPU)  : ${fmt(S('update'))}`,
      `Rendu (CPU)  : ${fmt(S('render'))}`,
      `GPU          : ${Number.isFinite(S('gpu').avg) ? fmt(S('gpu')) : 'n/d'}`,
      `Attente GPU/vsync estimée (image - CPU) : ${Math.max(0, frame.avg - S('sim').avg - S('update').avg - S('render').avg).toFixed(2)} ms`,
      `Draw calls   : ${fmt(S('calls'))}`,
      `Triangles    : ${fmt(S('tris'))}`,
      '',
      '--- Scène ---',
      `Maillages visibles ${c.visibleMeshes}/${c.meshes}, projetant des ombres ${c.shadowCasters}, transparents ${c.transparent}`,
      `Lumières ${c.lights} (ponctuelles ${c.pointLights}), programmes ${r.info.programs?.length ?? 0}, géométries ${r.info.memory.geometries}, textures ${r.info.memory.textures}`,
      Object.entries(this.ctx.extraCounts()).map(([k, v]) => `${k} ${v}`).join(', '),
      '',
      '--- Jeu ---',
      ...Object.entries(this.ctx.gameInfo()).map(([k, v]) => `${k} : ${v}`),
      '',
      '--- 10 pires images (ms : total | sim/ticks | scène | rendu | gpu | calls) ---',
      ...worst.map((s) => `${s.frame.toFixed(1)} | ${s.sim.toFixed(1)}/${s.steps} | ${s.update.toFixed(1)} | ${s.render.toFixed(1)} | ${Number.isFinite(s.gpu) ? s.gpu.toFixed(1) : '-'} | ${s.calls}`),
      '',
      '--- Série (une ligne toutes les ~0,5 s : image moy | sim | scène | rendu | gpu) ---',
    ];
    for (let i = 0; i < samples.length; i += 30) {
      const chunk = samples.slice(i, i + 30);
      const a = (k: keyof FrameSample) => this.stats(chunk.map((s) => s[k] as number)).avg;
      out.push(`${a('frame').toFixed(1)} | ${a('sim').toFixed(2)} | ${a('update').toFixed(2)} | ${a('render').toFixed(2)} | ${Number.isFinite(a('gpu')) ? a('gpu').toFixed(2) : '-'}`);
    }
    return out.join('\n');
  }
}
