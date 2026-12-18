import { FOG_TOP, DT, DAY_LENGTH_S } from '../constants';
import { clamp, smoothstep, type Vec3, v3 } from '../math';
import type { Rng } from '../rng';
import type { WorldState } from './state';

/**
 * Météo systémique, déterministe et sérialisable (calculée par le serveur, échantillonnée
 * par le client avec les mêmes fonctions).
 *
 *  pression (baromètre) --(tendance)--> vent synoptique, nébulosité, naissance des cellules
 *  cellules (averses, orages) : naissent au vent des navires, dérivent avec le vent,
 *    grossissent puis meurent ; rafales, ascendances/rabattants, pluie, foudre
 *  vent : plus fort et tournant avec l'altitude -> le pilote choisit son niveau de vol
 *  pluie : alourdit l'enveloppe, la refroidit (évaporation), remplit les réservoirs d'eau
 */
export type CellKind = 'shower' | 'storm';
export interface StormCell {
  id: number;
  kind: CellKind;
  x: number; z: number;
  /** Rayon (m) et puissance courante 0..1. */
  r: number;
  power: number;
  peak: number;
  age: number;
  life: number;
  /** Compte à rebours avant le prochain éclair (s). */
  bolt: number;
}
export interface WeatherState {
  /** Pression au niveau de la brume (hPa). */
  pressure: number;
  /** Tendance (hPa par heure de jeu). */
  trend: number;
  /** Nébulosité générale 0..1. */
  cover: number;
  /** Vent synoptique au niveau de la brume : direction (rad, d'où il va) et force (m/s). */
  windDir: number;
  windSpeed: number;
  cells: StormCell[];
  nextCell: number;
}

export function newWeather(): WeatherState {
  return { pressure: 1019, trend: 0, cover: 0.3, windDir: 0.6, windSpeed: 4, cells: [], nextCell: 1 };
}

/* ------------------------------------------------------------------ */
/*                          échantillonnage                            */
/* ------------------------------------------------------------------ */

/** Bruit lisse déterministe (somme de sinus) en fonction du temps et de la position. */
function gustNoise(t: number, x: number, z: number): number {
  return (Math.sin(t * 0.83 + x * 0.011 + z * 0.004) + 0.7 * Math.sin(t * 0.37 - z * 0.013 + 1.7) + 0.45 * Math.sin(t * 2.3 + x * 0.031 + 4.1)) / 2.15;
}

function cellFalloff(c: StormCell, x: number, z: number): number {
  const d = Math.hypot(x - c.x, z - c.z);
  return smoothstep(c.r, c.r * 0.35, d);
}

/** Intensité de la pluie (0..1) en un point. */
export function rainAt(w: WorldState, pos: Vec3): number {
  const W = w.weather;
  let r = Math.max(0, W.cover - 0.82) * 1.2;
  for (const c of W.cells) r = Math.max(r, c.power * (c.kind === 'storm' ? 1 : 0.65) * cellFalloff(c, pos.x, pos.z));
  // la pluie tombe des nuages (base ~200 m) : rien au-dessus
  if (pos.y > FOG_TOP + 230) r *= 0.2;
  return clamp(r, 0, 1);
}

/** Ombre des nuages (0..1) : sert au ciel, à la lumière et à la température. */
export function cloudAt(w: WorldState, x: number, z: number): number {
  const W = w.weather;
  let k = W.cover * 0.6;
  for (const c of W.cells) {
    const d = Math.hypot(x - c.x, z - c.z);
    k = Math.max(k, c.power * (c.kind === 'storm' ? 1 : 0.7) * smoothstep(c.r * 1.8, c.r * 0.5, d));
  }
  return clamp(k, 0, 1);
}

/** Force des rafales/turbulence (0..1) en un point. */
export function turbulenceAt(w: WorldState, pos: Vec3): number {
  const W = w.weather;
  let k = 0.08 + W.cover * 0.15 + Math.max(0, W.windSpeed - 6) * 0.03;
  for (const c of W.cells) {
    const d = Math.hypot(pos.x - c.x, pos.z - c.z);
    k += c.power * (c.kind === 'storm' ? 0.9 : 0.35) * smoothstep(c.r * 1.3, c.r * 0.4, d);
  }
  return clamp(k, 0, 1.2);
}

/**
 * Vent (m/s) en un point : x/z horizontal, y = mouvement vertical de l'air.
 * Plus fort et tournant à droite avec l'altitude ; rafales ; front de rafales et
 * courants verticaux sous les cellules.
 */
export function windAt(w: WorldState, pos: Vec3): Vec3 {
  const W = w.weather;
  const t = w.tick * DT;
  const alt = clamp(pos.y - FOG_TOP, 0, 400);
  const speed = W.windSpeed * (0.65 + alt / 300 * 0.9);
  const dir = W.windDir + alt * 0.0026;
  const turb = turbulenceAt(w, pos);
  const g = gustNoise(t, pos.x, pos.z);
  const gs = speed * (1 + turb * 0.55 * g + turb * 0.25);
  let x = Math.cos(dir) * gs, z = Math.sin(dir) * gs;
  let y = turb * 1.4 * gustNoise(t * 1.7 + 11, pos.z, pos.x);
  for (const c of W.cells) {
    const dx = pos.x - c.x, dz = pos.z - c.z;
    const d = Math.hypot(dx, dz);
    if (d > c.r * 1.4) continue;
    const q = d / c.r;
    const storm = c.kind === 'storm' ? 1 : 0.35;
    // front de rafales : l'air froid s'étale depuis le cœur, surtout bas
    const out = c.power * storm * 9 * Math.sin(Math.min(1, q / 1.4) * Math.PI) * (1.2 - alt / 500);
    x += (dx / (d || 1)) * out; z += (dz / (d || 1)) * out;
    // ascendance au cœur, rabattants (sous l'averse) autour
    if (q < 0.35) y += c.power * storm * 4 * (1 - q / 0.35) * smoothstep(40, 160, alt);
    else if (q < 1) y -= c.power * (c.kind === 'storm' ? 2.8 : 1.2) * Math.sin(((q - 0.35) / 0.65) * Math.PI);
  }
  return v3(x, y, z);
}

/** Correction de température ambiante due aux nuages et à la pluie (°C). */
export function weatherTempOffset(w: WorldState, pos: Vec3): number {
  return -4 * cloudAt(w, pos.x, pos.z) - 3 * rainAt(w, pos);
}

/** Lecture du baromètre pour les tableaux (texte diégétique). */
export function barometerReading(w: WorldState): string {
  const W = w.weather;
  const p = Math.round(W.pressure);
  const tr = W.trend < -0.6 ? 'en baisse' : W.trend > 0.6 ? 'en hausse' : 'stable';
  const word = p < 995 ? 'Tempête' : p < 1004 ? 'Pluie et orages' : p < 1013 ? 'Variable, averses' : p < 1024 ? 'Beau temps' : 'Très sec';
  return `Baromètre : ${p} hPa, ${tr} — ${word}`;
}

/* ------------------------------------------------------------------ */
/*                              évolution                              */
/* ------------------------------------------------------------------ */

export interface WeatherCtx {
  rng: Rng;
  /** Points d'intérêt (navires des joueurs) au vent desquels naissent les cellules. */
  anchors: Vec3[];
  /** Un éclair tombe : la simulation décide de la cible (navire, tour, brume). */
  bolt: (cell: StormCell, x: number, z: number) => void;
}

export function stepWeather(w: WorldState, ctx: WeatherCtx) {
  const W = w.weather;
  const hoursPerTick = (DT * 24) / DAY_LENGTH_S;
  // ----- pression : marche aléatoire de la tendance, rappel vers 1013 -----
  // passage de dépressions et d'anticyclones (cycles de ~40 min réelles) + aléas
  if (w.tick % 600 === 0) {
    const ts = w.tick * DT;
    const target = 1010 + 15 * Math.sin((ts / 2400) * Math.PI * 2 + 1.57) + 7 * Math.sin((ts / 870) * Math.PI * 2);
    W.trend = W.trend * 0.7 + 0.3 * ((target - W.pressure) * 0.9 + ctx.rng.range(-1.5, 1.5));
    W.trend = clamp(W.trend, -6, 6);
  }
  W.pressure = clamp(W.pressure + W.trend * hoursPerTick, 975, 1040);
  // ----- conséquences synoptiques -----
  const low = clamp((1018 - W.pressure) / 25, 0, 1);
  const falling = clamp(-W.trend / 3, 0, 1);
  const wantCover = clamp(0.1 + low * 0.85 + falling * 0.2, 0, 1);
  W.cover += (wantCover - W.cover) * DT * 0.01;
  const wantSpeed = 2.5 + low * 11 + falling * 3;
  W.windSpeed += (wantSpeed - W.windSpeed) * DT * 0.01;
  // le vent tourne lentement (et vire quand la pression chute)
  W.windDir += (0.004 + falling * 0.01) * DT * Math.sin(w.tick * DT * 0.0021 + 1) + falling * 0.0008 * DT;

  // ----- cellules -----
  const windVec = v3(Math.cos(W.windDir) * W.windSpeed, 0, Math.sin(W.windDir) * W.windSpeed);
  for (const c of W.cells) {
    c.age += DT;
    const k = clamp(c.age / c.life, 0, 1);
    c.power = c.peak * Math.pow(Math.sin(k * Math.PI), 0.6);
    // les cellules dérivent avec le vent du niveau des nuages (plus fort)
    c.x += windVec.x * 1.4 * DT;
    c.z += windVec.z * 1.4 * DT;
    if (c.kind === 'storm' && c.power > 0.45) {
      c.bolt -= DT;
      if (c.bolt <= 0) {
        c.bolt = ctx.rng.range(4, 14) / c.power;
        const a = ctx.rng.range(0, Math.PI * 2), rr = Math.sqrt(ctx.rng.next()) * c.r * 0.7;
        ctx.bolt(c, c.x + Math.cos(a) * rr, c.z + Math.sin(a) * rr);
      }
    }
  }
  W.cells = W.cells.filter((c) => c.age < c.life);
  // naissance : plus fréquente par basse pression, orages seulement quand elle est basse
  if (w.tick % 300 === 0 && W.cells.length < 6) {
    const chance = 0.004 + Math.pow(low, 1.5) * 0.12 + falling * 0.03;
    if (ctx.rng.chance(chance)) {
      const storm = W.pressure < 1006 && ctx.rng.chance(0.25 + low * 0.5);
      // au vent d'un navire (ou d'un point au hasard), pour qu'on la voie arriver
      const anchor = ctx.anchors.length ? ctx.anchors[ctx.rng.int(0, ctx.anchors.length - 1)] : v3(ctx.rng.range(-1500, 1500), 0, ctx.rng.range(-1800, 600));
      const up = ctx.rng.range(500, 1300);
      const side = ctx.rng.range(-600, 600);
      const ux = -Math.cos(W.windDir), uz = -Math.sin(W.windDir);
      W.cells.push({
        id: W.nextCell++, kind: storm ? 'storm' : 'shower',
        x: anchor.x + ux * up - uz * side, z: anchor.z + uz * up + ux * side,
        r: storm ? ctx.rng.range(220, 380) : ctx.rng.range(120, 260),
        power: 0, peak: storm ? ctx.rng.range(0.75, 1) : ctx.rng.range(0.45, 0.9), age: 0,
        life: storm ? ctx.rng.range(420, 900) : ctx.rng.range(240, 600),
        bolt: ctx.rng.range(3, 10),
      });
    }
  }
  // vent de surface pour les effets simples (fumées, brume)
  w.wind = v3(windVec.x, 0, windVec.z);
}
