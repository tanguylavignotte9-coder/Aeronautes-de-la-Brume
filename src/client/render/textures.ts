import * as THREE from 'three';
import { Rng } from '../../shared/rng';

/** Textures procédurales (aucun fichier externe). */
function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!];
}

function tex(c: HTMLCanvasElement, repeat = true, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function planksTexture(base = '#7a5a3c'): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  const rng = new Rng(11);
  g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    for (let x = (y / 32) % 2 ? -64 : 0; x < 256; x += 128) {
      const l = rng.range(-18, 18);
      g.fillStyle = `rgba(${l > 0 ? 255 : 0},${l > 0 ? 220 : 0},${l > 0 ? 180 : 0},${Math.abs(l) / 120})`;
      g.fillRect(x, y, 128, 32);
      g.strokeStyle = 'rgba(20,10,5,0.7)'; g.lineWidth = 2; g.strokeRect(x, y, 128, 32);
      for (let k = 0; k < 6; k++) {
        g.strokeStyle = `rgba(30,15,8,${rng.range(0.05, 0.2)})`; g.lineWidth = 1;
        g.beginPath(); const yy = y + rng.range(3, 29); g.moveTo(x, yy); g.bezierCurveTo(x + 40, yy + rng.range(-3, 3), x + 80, yy + rng.range(-3, 3), x + 128, yy); g.stroke();
      }
      g.fillStyle = 'rgba(20,20,20,0.8)';
      g.fillRect(x + 4, y + 14, 3, 3); g.fillRect(x + 121, y + 14, 3, 3);
    }
  }
  return tex(c);
}

export function brickTexture(base = '#6b3a2c'): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  const rng = new Rng(5);
  g.fillStyle = '#3a2b25'; g.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 16) for (let x = (y / 16) % 2 ? -16 : 0; x < 256; x += 32) {
    const l = rng.range(-20, 20);
    g.fillStyle = shade(base, l);
    g.fillRect(x + 1, y + 1, 30, 14);
  }
  grime(g, rng, 256, 256, 0.25);
  return tex(c);
}

export function metalTexture(base: string, seed = 3, rust = 0.3): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  const rng = new Rng(seed);
  g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 400; i++) {
    g.fillStyle = `rgba(${rng.chance(rust) ? '110,50,20' : '0,0,0'},${rng.range(0.03, 0.12)})`;
    const r = rng.range(2, 18);
    g.beginPath(); g.arc(rng.range(0, 256), rng.range(0, 256), r, 0, Math.PI * 2); g.fill();
  }
  // rivets
  g.fillStyle = 'rgba(0,0,0,0.35)';
  for (let x = 8; x < 256; x += 32) { g.fillRect(x, 6, 4, 4); g.fillRect(x, 246, 4, 4); }
  return tex(c);
}

export function envelopeTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 256);
  const rng = new Rng(9);
  g.fillStyle = '#a39276'; g.fillRect(0, 0, 512, 256);
  for (let x = 0; x < 512; x += 32) {
    g.fillStyle = shade('#a39276', rng.range(-14, 10)); g.fillRect(x, 0, 32, 256);
    g.fillStyle = 'rgba(60,45,30,0.5)'; g.fillRect(x, 0, 2, 256);
  }
  for (let y = 0; y < 256; y += 64) { g.fillStyle = 'rgba(60,45,30,0.4)'; g.fillRect(0, y, 512, 2); }
  for (let i = 0; i < 30; i++) {
    g.fillStyle = shade('#8b7a5e', rng.range(-15, 5));
    g.fillRect(rng.range(0, 480), rng.range(0, 230), rng.range(12, 30), rng.range(10, 24));
  }
  grime(g, rng, 512, 256, 0.35);
  return tex(c);
}

/** Façade : fenêtres (couleur) + carte émissive (fenêtres allumées la nuit). */
export function facadeTextures(seed: number, wall: string, lit = 0.45): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  const [c, g] = canvas(256, 256);
  const [ce, ge] = canvas(256, 256);
  const rng = new Rng(seed);
  g.fillStyle = wall; g.fillRect(0, 0, 256, 256);
  ge.fillStyle = '#000'; ge.fillRect(0, 0, 256, 256);
  grime(g, rng, 256, 256, 0.3);
  for (let y = 12; y < 256; y += 32) for (let x = 10; x < 256; x += 32) {
    g.fillStyle = '#1a1714'; g.fillRect(x, y, 14, 20);
    g.fillStyle = 'rgba(150,140,110,0.25)'; g.fillRect(x + 1, y + 1, 5, 18);
    g.fillStyle = '#2a2620'; g.fillRect(x - 2, y + 20, 18, 3);
    if (rng.chance(lit)) {
      const warm = rng.range(0.7, 1);
      ge.fillStyle = `rgb(${Math.round(255 * warm)},${Math.round(170 * warm)},${Math.round(80 * warm)})`;
      ge.fillRect(x, y, 14, 20);
    }
  }
  return { map: tex(c), emissive: tex(ce) };
}

/** Façade de brique noircie : fenêtres cintrées à encadrement de pierre, volets, gouttières de suie. */
export type FacadeStyle = 'brick' | 'stone' | 'plaster' | 'planks';

export function brickFacadeTextures(seed: number, base: string, lit = 0.4): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  return styledFacadeTextures(seed, base, lit, 'brick');
}

/** Façades : brique, pierre de taille, enduit ou planches goudronnées ; fenêtres assorties. */
export function styledFacadeTextures(seed: number, base: string, lit: number, style: FacadeStyle): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  const [c, g] = canvas(256, 256);
  const [ce, ge] = canvas(256, 256);
  const rng = new Rng(seed);
  ge.fillStyle = '#000'; ge.fillRect(0, 0, 256, 256);
  if (style === 'brick') {
    g.fillStyle = '#2a201b'; g.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 4) {
      const off = (y / 4) % 2 ? 4 : 0;
      for (let x = -off; x < 256; x += 8) { g.fillStyle = shade(base, rng.range(-14, 12)); g.fillRect(x + 1, y + 1, 7, 3); }
    }
    g.fillStyle = 'rgba(120,108,92,0.9)';
    for (let y = 60; y < 256; y += 64) g.fillRect(0, y, 256, 4);
  } else if (style === 'stone') {
    g.fillStyle = shade(base, -40); g.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 16) {
      const off = (y / 16) % 2 ? 16 : 0;
      for (let x = -off; x < 256; x += 32) { g.fillStyle = shade(base, rng.range(-12, 10)); g.fillRect(x + 1, y + 1, 31, 15); }
    }
    // corniches moulurées
    for (let y = 60; y < 256; y += 64) { g.fillStyle = shade(base, 22); g.fillRect(0, y - 1, 256, 5); g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, y + 4, 256, 2); }
  } else if (style === 'plaster') {
    g.fillStyle = base; g.fillRect(0, 0, 256, 256);
    for (let k = 0; k < 900; k++) { g.fillStyle = shade(base, rng.range(-16, 10)); g.fillRect(rng.range(0, 256), rng.range(0, 256), rng.range(2, 9), rng.range(2, 7)); }
    // enduit tombé : la brique apparaît
    for (let k = 0; k < 5; k++) {
      const x = rng.range(0, 230), y = rng.range(0, 230);
      g.fillStyle = '#6a3a2a';
      for (let yy = 0; yy < 18; yy += 4) for (let xx = (yy / 4) % 2 ? 0 : 4; xx < 24; xx += 8) g.fillRect(x + xx, y + yy, 7, 3);
    }
    g.fillStyle = shade(base, -30); for (let y = 62; y < 256; y += 64) g.fillRect(0, y, 256, 3);
  } else {
    // planches verticales goudronnées, tôles rapiécées
    g.fillStyle = '#1a1410'; g.fillRect(0, 0, 256, 256);
    for (let x = 0; x < 256; x += 10) { g.fillStyle = shade(base, rng.range(-18, 14)); g.fillRect(x + 1, 0, 9, 256); }
    for (let k = 0; k < 7; k++) {
      const x = rng.range(0, 220), y = rng.range(0, 220), w = rng.range(20, 50), h = rng.range(20, 40);
      g.fillStyle = shade('#6a6458', rng.range(-20, 10)); g.fillRect(x, y, w, h);
      g.fillStyle = 'rgba(120,60,30,0.5)'; g.fillRect(x, y + h - 6, w, 6);
      g.fillStyle = 'rgba(0,0,0,0.3)'; for (let xx = x; xx < x + w; xx += 4) g.fillRect(xx, y, 1, h);
    }
  }
  const stone = style === 'stone' || style === 'plaster';
  for (let y = 14; y < 256; y += 64) for (let x = 20; x < 256; x += 64) {
    const w = style === 'planks' ? 18 : stone ? 20 : 22, h = style === 'planks' ? 22 : stone ? 38 : 34;
    const arch = style === 'brick' || (style === 'stone' && (x / 64) % 2 === 0);
    // encadrement
    g.fillStyle = style === 'planks' ? '#3a2c20' : style === 'plaster' ? shade(base, 26) : '#8a7c68';
    g.fillRect(x - 3, y + 6, w + 6, h - 3);
    if (arch) { g.beginPath(); g.arc(x + w / 2, y + 9, w / 2 + 3, Math.PI, 0); g.fill(); }
    if (style === 'stone') { g.fillRect(x - 5, y + 2, w + 10, 4); }
    g.fillStyle = '#16120f';
    g.fillRect(x, y + 9, w, h - 9);
    if (arch) { g.beginPath(); g.arc(x + w / 2, y + 9, w / 2, Math.PI, 0); g.fill(); }
    g.fillStyle = '#3a2c20'; g.fillRect(x + w / 2 - 1, y + 6, 2, h - 6); g.fillRect(x, y + 20, w, 2);
    g.fillStyle = 'rgba(170,150,110,0.18)'; g.fillRect(x + 2, y + 10, 6, h - 12);
    g.fillStyle = style === 'planks' ? '#2a2018' : '#9a8c76'; g.fillRect(x - 4, y + h, w + 8, 3);
    const on = rng.chance(lit);
    if (style === 'plaster' && !on) {
      // volets ouverts de part et d'autre
      g.fillStyle = shade(rng.pick(['#4a6a5a', '#6a5a3a', '#5a6a7a']), rng.range(-10, 10));
      g.fillRect(x - 11, y + 8, 8, h - 8); g.fillRect(x + w + 3, y + 8, 8, h - 8);
    } else if (rng.chance(0.3) && !on) {
      g.fillStyle = shade('#3b4a3a', rng.range(-10, 10)); g.fillRect(x, y + 4, w, h - 4);
      g.fillStyle = 'rgba(0,0,0,0.4)'; for (let k = 0; k < 6; k++) g.fillRect(x, y + 8 + k * 5, w, 1);
    }
    if (on) {
      const warm = rng.range(0.75, 1);
      ge.fillStyle = `rgb(${Math.round(255 * warm)},${Math.round(165 * warm)},${Math.round(70 * warm)})`;
      ge.fillRect(x, y + 9, w, h - 9);
      if (arch) { ge.beginPath(); ge.arc(x + w / 2, y + 9, w / 2, Math.PI, 0); ge.fill(); }
    }
  }
  for (let k = 0; k < 14; k++) {
    const x = rng.range(0, 256), len = rng.range(30, 160);
    const grd = g.createLinearGradient(0, 0, 0, len);
    grd.addColorStop(0, 'rgba(10,8,6,0.45)'); grd.addColorStop(1, 'rgba(10,8,6,0)');
    g.fillStyle = grd; g.fillRect(x, 0, rng.range(3, 10), len);
  }
  grime(g, rng, 256, 256, 0.25);
  return { map: tex(c), emissive: tex(ce) };
}

/** Tuiles (canal) ou tôle ondulée pour les toits. */
export function roofTexture(kind: 'tile' | 'tin'): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  const rng = new Rng(kind === 'tile' ? 41 : 43);
  if (kind === 'tile') {
    g.fillStyle = '#4a2a1c'; g.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 8) for (let x = (y / 8) % 2 ? -4 : 0; x < 128; x += 8) {
      g.fillStyle = shade('#9a5636', rng.range(-26, 14)); g.beginPath(); g.arc(x + 4, y + 2, 4, 0, Math.PI); g.fill(); g.fillRect(x, y, 8, 2);
    }
  } else {
    for (let x = 0; x < 128; x += 4) { g.fillStyle = x % 8 ? '#5e5c56' : '#77746c'; g.fillRect(x, 0, 4, 128); }
    for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(${rng.int(100, 140)},${rng.int(50, 70)},30,${rng.range(0.2, 0.6)})`; g.fillRect(rng.range(0, 128), rng.range(0, 128), rng.range(4, 20), rng.range(4, 30)); }
  }
  grime(g, rng, 128, 128, 0.3);
  return tex(c);
}

/** Pavés de rue usés. */
export function cobbleTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  const rng = new Rng(77);
  g.fillStyle = '#2b2824'; g.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 16) {
    const off = (y / 16) % 2 ? 10 : 0;
    for (let x = -off; x < 256; x += 20) {
      g.fillStyle = shade('#6a6258', rng.range(-0.18, 0.12));
      g.beginPath();
      const r = 3;
      const w = 18, h = 14;
      g.moveTo(x + r + 1, y + 1); g.arcTo(x + w, y + 1, x + w, y + h, r); g.arcTo(x + w, y + h, x + 1, y + h, r);
      g.arcTo(x + 1, y + h, x + 1, y + 1, r); g.arcTo(x + 1, y + 1, x + w, y + 1, r); g.fill();
    }
  }
  grime(g, rng, 256, 256, 0.35);
  return tex(c);
}

export function smokeSprite(): THREE.CanvasTexture {
  const [c, g] = canvas(64, 64);
  const grd = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,0.9)');
  grd.addColorStop(0.5, 'rgba(255,255,255,0.35)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  return tex(c, false, false);
}

export function fogNoiseTexture(): THREE.DataTexture {
  const n = 256;
  const data = new Uint8Array(n * n * 4);
  const rng = new Rng(77);
  // bruit de valeur multi-octaves, tuilable
  const grid = (s: number) => { const a: number[] = []; for (let i = 0; i < s * s; i++) a.push(rng.next()); return a; };
  const octs = [4, 8, 16, 32].map((s) => ({ s, g: grid(s) }));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let v = 0, amp = 0.5, tot = 0;
    for (const o of octs) {
      const fx = (x / n) * o.s, fy = (y / n) * o.s;
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const tx = fx - x0, ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const at = (i: number, j: number) => o.g[((j % o.s) * o.s) + (i % o.s)];
      const a = at(x0, y0), b = at(x0 + 1, y0), c = at(x0, y0 + 1), d = at(x0 + 1, y0 + 1);
      v += amp * (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy);
      tot += amp; amp *= 0.5;
    }
    const val = Math.round((v / tot) * 255);
    const i = (y * n + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = val; data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Panneau de texte (plaques, étiquettes, tableaux). */
export function textCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; texture: THREE.CanvasTexture } {
  const [c, g] = canvas(w, h);
  const t = tex(c, false);
  return { canvas: c, ctx: g, texture: t };
}

export function plaqueTexture(text: string, bg = '#8a6a2e', fg = '#1d1408'): THREE.CanvasTexture {
  const [c, g] = canvas(256, 64);
  g.fillStyle = bg; g.fillRect(0, 0, 256, 64);
  g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 4; g.strokeRect(3, 3, 250, 58);
  g.fillStyle = 'rgba(255,230,170,0.25)'; g.fillRect(6, 6, 244, 10);
  g.fillStyle = fg; g.font = 'bold 28px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  let size = 28;
  while (g.measureText(text).width > 230 && size > 12) { size -= 2; g.font = `bold ${size}px Georgia, serif`; }
  g.fillText(text, 128, 34);
  g.fillStyle = '#2b2010';
  for (const [x, y] of [[10, 32], [246, 32]]) { g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.fill(); }
  return tex(c, false);
}

/** Cadran d'instrument. */
/** Plaque à deux lignes : nom de la commande + mode d'emploi. */
export function plaque2Texture(label: string, hint: string, bg = '#8a6a2e', fg = '#1d1408'): THREE.CanvasTexture {
  const [c, g] = canvas(320, 112);
  g.fillStyle = bg; g.fillRect(0, 0, 320, 112);
  g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 5; g.strokeRect(4, 4, 312, 104);
  g.fillStyle = 'rgba(255,230,170,0.22)'; g.fillRect(8, 8, 304, 12);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  let size = 34;
  g.font = `bold ${size}px Georgia, serif`;
  while (g.measureText(label).width > 280 && size > 14) { size -= 2; g.font = `bold ${size}px Georgia, serif`; }
  g.fillText(label, 160, 42);
  size = 22;
  g.font = `italic ${size}px Georgia, serif`;
  while (g.measureText(hint).width > 290 && size > 11) { size -= 1; g.font = `italic ${size}px Georgia, serif`; }
  g.fillText(hint, 160, 82);
  g.fillStyle = '#2b2010';
  for (const [x, y] of [[14, 14], [306, 14], [14, 98], [306, 98]]) { g.beginPath(); g.arc(x, y, 3.5, 0, Math.PI * 2); g.fill(); }
  return tex(c, false);
}

/** Plaque de texte libre (plusieurs lignes, gravure sur laiton). */
export function noticeTexture(title: string, lines: string[], w = 512, h = 400, bg = '#9a7a3a'): THREE.CanvasTexture {
  const [c, g] = canvas(w, h);
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 6; g.strokeRect(5, 5, w - 10, h - 10);
  g.fillStyle = '#1d1408'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  g.font = 'bold 30px Georgia, serif'; g.fillText(title, 22, 44, w - 44);
  const lh = Math.min(30, (h - 70) / Math.max(1, lines.length));
  g.font = `${Math.round(lh * 0.78)}px Georgia, serif`;
  lines.forEach((l, i) => g.fillText(l, 22, 78 + i * lh, w - 44));
  return tex(c, false);
}

export function dialTexture(label: string, min: number, max: number, step: number, opts: { red?: number; unit?: string; start?: number; sweep?: number } = {}): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  const start = opts.start ?? Math.PI * 0.75, sweep = opts.sweep ?? Math.PI * 1.5;
  g.fillStyle = '#e9dfc4'; g.beginPath(); g.arc(128, 128, 124, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#7a5a22'; g.lineWidth = 8; g.stroke();
  if (opts.red !== undefined) {
    g.strokeStyle = '#a3241c'; g.lineWidth = 14;
    g.beginPath(); g.arc(128, 128, 96, start + sweep * ((opts.red - min) / (max - min)), start + sweep); g.stroke();
  }
  g.fillStyle = '#1b140c'; g.strokeStyle = '#1b140c';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let v = min; v <= max + 1e-6; v += step) {
    const a = start + sweep * ((v - min) / (max - min));
    g.lineWidth = 3;
    g.beginPath(); g.moveTo(128 + Math.cos(a) * 104, 128 + Math.sin(a) * 104); g.lineTo(128 + Math.cos(a) * 88, 128 + Math.sin(a) * 88); g.stroke();
    g.font = 'bold 20px Georgia, serif';
    g.fillText(String(Math.round(v * 10) / 10), 128 + Math.cos(a) * 68, 128 + Math.sin(a) * 68);
  }
  g.font = 'italic 18px Georgia, serif';
  g.fillText(label, 128, 172);
  if (opts.unit) { g.font = '14px Georgia, serif'; g.fillText(opts.unit, 128, 196); }
  return tex(c, false);
}

/** Cadran de baromètre anéroïde : hPa et prévisions gravées. */
export function barometerTexture(): THREE.CanvasTexture {
  const t = dialTexture('Baromètre', 970, 1040, 10, { unit: 'hPa' });
  const g = (t.image as HTMLCanvasElement).getContext('2d')!;
  const start = Math.PI * 0.75, sweep = Math.PI * 1.5;
  const words: [number, string][] = [[980, 'Tempête'], [995, 'Pluie'], [1010, 'Variable'], [1025, 'Beau'], [1037, 'Sec']];
  g.fillStyle = '#5a1a0a'; g.font = 'italic bold 15px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const [v, w] of words) {
    const a = start + sweep * ((v - 970) / 70);
    g.save(); g.translate(128 + Math.cos(a) * 44, 128 + Math.sin(a) * 44); g.rotate(a + Math.PI / 2); g.fillText(w, 0, 0); g.restore();
  }
  t.needsUpdate = true;
  return t;
}

export function compassTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#e9dfc4'; g.beginPath(); g.arc(128, 128, 124, 0, Math.PI * 2); g.fill();
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
    g.fillStyle = i === 0 ? '#a3241c' : '#1b140c';
    g.font = i % 2 ? '18px Georgia' : 'bold 30px Georgia';
    g.fillText(dirs[i], 128 + Math.cos(a) * 92, 128 + Math.sin(a) * 92);
  }
  g.strokeStyle = '#1b140c';
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    g.lineWidth = i % 9 === 0 ? 3 : 1;
    g.beginPath(); g.moveTo(128 + Math.cos(a) * 122, 128 + Math.sin(a) * 122); g.lineTo(128 + Math.cos(a) * 112, 128 + Math.sin(a) * 112); g.stroke();
  }
  g.fillStyle = '#a3241c';
  g.beginPath(); g.moveTo(128, 50); g.lineTo(140, 128); g.lineTo(116, 128); g.fill();
  g.fillStyle = '#1b140c';
  g.beginPath(); g.moveTo(128, 206); g.lineTo(140, 128); g.lineTo(116, 128); g.fill();
  return tex(c, false);
}

export function clockTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#efe6cc'; g.beginPath(); g.arc(128, 128, 124, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#3b2a12'; g.lineWidth = 6; g.stroke();
  g.fillStyle = '#1b140c'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 26px Georgia';
  const rom = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    g.fillText(rom[i], 128 + Math.cos(a) * 94, 128 + Math.sin(a) * 94);
  }
  return tex(c, false);
}

function shade(hex: string, l: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, (n >> 16) + l)), gg = Math.max(0, Math.min(255, ((n >> 8) & 255) + l)), b = Math.max(0, Math.min(255, (n & 255) + l));
  return `rgb(${r},${gg},${b})`;
}

function grime(g: CanvasRenderingContext2D, rng: Rng, w: number, h: number, k: number) {
  for (let i = 0; i < 60; i++) {
    const x = rng.range(0, w), y = rng.range(0, h);
    const grd = g.createLinearGradient(x, y, x, y + rng.range(20, 80));
    grd.addColorStop(0, `rgba(20,15,10,${rng.range(0, k)})`);
    grd.addColorStop(1, 'rgba(20,15,10,0)');
    g.fillStyle = grd; g.fillRect(x, y, rng.range(3, 14), 80);
  }
}

/* ---------------- dirigeable ---------------- */

/** Bordé en longues lames : joints fins, teinte régulière (un bateau, pas un mur de briques). */
export function boardsTexture(base: string, seed: number, rows = 12, variation = 9): THREE.CanvasTexture {
  const [c, g] = canvas(1024, 512);
  const rng = new Rng(seed);
  g.fillStyle = base; g.fillRect(0, 0, 1024, 512);
  const h = 512 / rows;
  for (let r = 0; r < rows; r++) {
    const y = Math.round(r * h), cut = rng.range(100, 924);
    for (const [x0, x1] of [[0, cut], [cut, 1024]]) {
      g.fillStyle = shade(base, rng.range(-variation, variation)); g.fillRect(x0, y, x1 - x0, h);
      for (let k = 0; k < 9; k++) {
        g.strokeStyle = `rgba(${rng.chance(0.3) ? '255,220,170' : '25,12,5'},${rng.range(0.04, 0.13)})`; g.lineWidth = rng.range(0.6, 1.8);
        const yy = y + rng.range(3, h - 3);
        g.beginPath(); g.moveTo(x0, yy); g.bezierCurveTo(x0 + (x1 - x0) * 0.3, yy + rng.range(-3, 3), x0 + (x1 - x0) * 0.7, yy + rng.range(-3, 3), x1, yy); g.stroke();
      }
      g.fillStyle = 'rgba(20,14,10,0.55)';
      for (const nx of [x0 + 8, x1 - 11]) { g.fillRect(nx, y + h * 0.25, 3, 3); g.fillRect(nx, y + h * 0.7, 3, 3); }
    }
    g.fillStyle = 'rgba(18,9,4,0.75)'; g.fillRect(0, y, 1024, 2.5); g.fillRect(cut, y, 2, h);
    g.fillStyle = 'rgba(255,225,180,0.10)'; g.fillRect(0, y + 2.5, 1024, 1.5);
  }
  return tex(c);
}

/** Fil du bois seul, sans joint : petites pièces tournées ou rabotées. */
export function grainTexture(base: string, seed = 21): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  const rng = new Rng(seed);
  g.fillStyle = base; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 70; i++) {
    g.fillStyle = `rgba(${rng.chance(0.4) ? '255,215,160' : '20,10,4'},${rng.range(0.03, 0.11)})`;
    g.fillRect(rng.range(0, 128), 0, rng.range(1, 4), 128);
  }
  return tex(c);
}

/** Métal patiné : nuances douces, coulures, sans gros points de rouille. */
export function patinaTexture(base: string, stain: string, seed: number): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  const rng = new Rng(seed);
  g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 90; i++) {
    const r = rng.range(14, 60), x = rng.range(0, 256), y = rng.range(0, 256);
    const col = rng.chance(0.4) ? stain : rng.chance(0.5) ? '255,240,215' : '0,0,0';
    for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) {
      if (x + ox < -r || x + ox > 256 + r || y + oy < -r || y + oy > 256 + r) continue;
      const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      gr.addColorStop(0, `rgba(${col},0.10)`); gr.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = gr; g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
  for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(0,0,0,${rng.range(0.03, 0.1)})`; g.fillRect(rng.range(0, 256), rng.range(0, 256), rng.range(4, 26), 1); }
  return tex(c);
}

/** Toile du ballon : quatre fuseaux cousus, laizes horizontales, quelques pièces rapportées. */
export function goreTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(512, 512);
  const rng = new Rng(27);
  const base = '#b3a182';
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { g.fillStyle = shade(base, rng.range(-7, 7)); g.fillRect(i * 128, j * 128, 128, 128); }
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${rng.chance(0.5) ? '255,245,220' : '60,40,20'},0.05)`; g.fillRect(rng.range(0, 512), rng.range(0, 512), rng.range(10, 60), 1); }
  for (let i = 0; i < 5; i++) {
    const x = rng.range(20, 440), y = rng.range(20, 440), w = rng.range(26, 52), h = rng.range(22, 44);
    g.fillStyle = shade('#a48f6c', rng.range(-8, 8)); g.fillRect(x, y, w, h);
    g.setLineDash([4, 4]); g.strokeStyle = 'rgba(60,40,22,0.6)'; g.lineWidth = 1.2; g.strokeRect(x + 3, y + 3, w - 6, h - 6); g.setLineDash([]);
  }
  for (let j = 0; j < 4; j++) { g.fillStyle = 'rgba(70,48,28,0.35)'; g.fillRect(0, j * 128, 512, 2); }
  for (let i = 0; i < 4; i++) {
    const gr = g.createLinearGradient(i * 128 - 14, 0, i * 128 + 14, 0);
    gr.addColorStop(0, 'rgba(60,40,22,0)'); gr.addColorStop(0.5, 'rgba(60,40,22,0.45)'); gr.addColorStop(1, 'rgba(60,40,22,0)');
    g.fillStyle = gr; g.fillRect(i * 128 - 14, 0, 28, 512); if (i === 0) { g.save(); g.translate(512, 0); g.fillRect(-14, 0, 14, 512); g.restore(); }
  }
  return tex(c);
}

/** Nom peint au pochoir, sans cadre, fond transparent. */
export function paintedNameTexture(text: string, color = '#4a1c12'): THREE.CanvasTexture {
  const [c, g] = canvas(1024, 256);
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = color;
  let size = 150; g.font = `bold ${size}px Georgia, serif`;
  while (g.measureText(text).width > 900 && size > 40) { size -= 6; g.font = `bold ${size}px Georgia, serif`; }
  g.fillText(text, 512, 118);
  const w = Math.min(900, g.measureText(text).width);
  g.fillRect(512 - w / 2, 212, w * 0.44, 7); g.fillRect(512 + w * 0.06, 212, w * 0.44, 7);
  g.save(); g.translate(512, 215); g.rotate(Math.PI / 4); g.fillRect(-10, -10, 20, 20); g.restore();
  return tex(c, false);
}

/** Ciel sommaire (équirectangulaire) : ce que reflètent les métaux du bord. */
export function reflectionTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 128);
  const gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, '#7f97ad'); gr.addColorStop(0.38, '#c3ccd0'); gr.addColorStop(0.5, '#e6dfcd'); gr.addColorStop(0.56, '#6a6a5c'); gr.addColorStop(1, '#3a3228');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 128);
  for (const [x, y, r, a] of [[60, 34, 26, 0.9], [190, 44, 34, 0.45], [128, 20, 40, 0.3]]) {
    const s = g.createRadialGradient(x, y, 0, x, y, r); s.addColorStop(0, `rgba(255,248,228,${a})`); s.addColorStop(1, 'rgba(255,248,228,0)');
    g.fillStyle = s; g.fillRect(0, 0, 256, 128);
  }
  const t = tex(c, false); t.mapping = THREE.EquirectangularReflectionMapping; return t;
}
