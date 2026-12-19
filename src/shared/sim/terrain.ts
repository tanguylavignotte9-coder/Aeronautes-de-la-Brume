import type { Vec3 } from '../math';

/**
 * Relief du monde : de vieilles chaînes de montagnes dont seules les cimes crèvent la mer
 * de brume, des aiguilles rocheuses isolées, et des vallées (« couloirs ») qui relient les
 * villes entre elles sous le plafond nuageux. Grille déterministe partagée par la
 * simulation (collisions) et le rendu (maillage), échantillonnée en bilinéaire.
 */

/** Pas de la grille (m) et demi-étendue couverte. */
export const T_RES = 50;
export const T_HALF = 10400;
export const T_N = Math.round((2 * T_HALF) / T_RES) + 1;
/** Fond de la vallée noyée (sous la brume). */
export const T_FLOOR = -170;

/** Plafond nuageux : base (m) et sommet de la couche. */
export const CLOUD_BASE = 250;
export const CLOUD_TOP = 330;
/** Au-dessus, l'air se raréfie vite (le ballon porte de moins en moins). */
export const THIN_AIR = 210;

export interface Route {
  a: string;
  b: string;
  /** Ligne médiane de la vallée, de la ville a vers la ville b (y = altitude de croisière sûre). */
  pts: Vec3[];
}

export interface Terrain {
  h: Float32Array;
  routes: Route[];
  /** Aiguilles rocheuses (pour la carte). */
  needles: { x: number; z: number; r: number; top: number }[];
}

/* ---------------- bruit déterministe ---------------- */

function hash2(i: number, j: number, seed: number): number {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const fade = (t: number) => t * t * (3 - 2 * t);
function vnoise(x: number, z: number, seed: number): number {
  const i = Math.floor(x), j = Math.floor(z);
  const fx = fade(x - i), fz = fade(z - j);
  const a = hash2(i, j, seed), b = hash2(i + 1, j, seed), c = hash2(i, j + 1, seed), d = hash2(i + 1, j + 1, seed);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}
export function fbm(x: number, z: number, oct: number, seed: number): number {
  let s = 0, amp = 0.5, n = 0, f = 1;
  for (let o = 0; o < oct; o++) { s += vnoise(x * f, z * f, seed + o * 31) * amp; n += amp; amp *= 0.5; f *= 2.03; }
  return s / n;
}
/** Bruit « en crêtes » : arêtes vives, vallées arrondies. */
function ridged(x: number, z: number, oct: number, seed: number): number {
  let s = 0, amp = 0.5, n = 0, f = 1, w = 1;
  for (let o = 0; o < oct; o++) {
    let v = 1 - Math.abs(vnoise(x * f, z * f, seed + o * 17) * 2 - 1);
    v *= v; v *= 0.35 + 0.65 * w; w = v;
    s += v * amp; n += amp; amp *= 0.5; f *= 2.1;
  }
  return s / n;
}
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/* ---------------- construction ---------------- */

export interface CitySite { id: string; x: number; z: number; y: number; r: number }

/** Distance d'un point à un segment, et paramètre le long du segment. */
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / l2));
  return { d: Math.hypot(px - ax - dx * t, pz - az - dz * t), t };
}

/** Arêtes du réseau de vallées : arbre couvrant minimal + chaque ville vers sa 2e voisine. */
function routeGraph(sites: CitySite[]): [number, number][] {
  const n = sites.length;
  const dist = (i: number, j: number) => Math.hypot(sites[i].x - sites[j].x, sites[i].z - sites[j].z);
  const edges: [number, number][] = [];
  const inTree = [0];
  while (inTree.length < n) {
    let best: [number, number] | null = null, bd = Infinity;
    for (const i of inTree) for (let j = 0; j < n; j++) if (!inTree.includes(j) && dist(i, j) < bd) { bd = dist(i, j); best = [i, j]; }
    edges.push(best!); inTree.push(best![1]);
  }
  const has = (i: number, j: number) => edges.some(([a, b]) => (a === i && b === j) || (a === j && b === i));
  for (let i = 0; i < n; i++) {
    const order = [...Array(n).keys()].filter((j) => j !== i).sort((a, b) => dist(i, a) - dist(i, b));
    for (const j of order.slice(0, 2)) if (!has(i, j) && dist(i, j) < 7500) edges.push([i, j]);
  }
  return edges;
}

export function buildTerrain(seed: number, sites: CitySite[]): Terrain {
  const N = T_N;
  const h = new Float32Array(N * N);
  const s0 = seed * 7 + 11;
  // aiguilles rocheuses isolées, en dehors des villes
  const needles: Terrain['needles'] = [];
  let k = 0;
  while (needles.length < 46 && k < 4000) {
    k++;
    const x = (hash2(k, 1, s0) * 2 - 1) * 9400, z = (hash2(k, 2, s0) * 2 - 1) * 9400;
    if (sites.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 700)) continue;
    needles.push({ x, z, r: 90 + hash2(k, 3, s0) * 140, top: 140 + hash2(k, 4, s0) * 300 });
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = -T_HALF + i * T_RES, z = -T_HALF + j * T_RES;
    // massifs : un masque à grande échelle décide où se dressent les chaînes
    const mask = smooth(0.3, 0.58, fbm(x / 6500 + 3.1, z / 6500 - 1.7, 3, s0));
    const r = ridged(x / 2400, z / 2400, 5, s0 + 101);
    const hills = fbm(x / 700, z / 700, 3, s0 + 202);
    let y = T_FLOOR + 40 + hills * 70 + mask * (Math.pow(r, 1.35) * 760);
    // contreforts : même hors des massifs, de longues échines affleurent la brume
    y += (1 - mask) * Math.max(0, r - 0.45) * 420;
    for (const nd of needles) {
      const d = Math.hypot(x - nd.x, z - nd.z);
      if (d < nd.r * 2.2) y = Math.max(y, T_FLOOR + (nd.top - T_FLOOR) * Math.pow(Math.max(0, 1 - d / (nd.r * 2.2)), 1.6));
    }
    h[j * N + i] = y;
  }
  // les villes se tiennent au-dessus d'un creux : rien ne dépasse sous leur plateforme
  for (const c of sites) clampDisc(h, c.x, c.z, c.r + 260, c.r + 1100, c.y - 120);

  // vallées entre les villes : sinueuses, sous le plafond, avec de quoi tourner
  const routes: Route[] = [];
  for (const [ia, ib] of routeGraph(sites)) {
    const A = sites[ia], B = sites[ib];
    const L = Math.hypot(B.x - A.x, B.z - A.z);
    const ux = (B.x - A.x) / L, uz = (B.z - A.z) / L;
    const nx = -uz, nz = ux;
    const amp = Math.min(600, L * 0.08), ph = hash2(ia, ib, s0) * 6.28, waves = 1 + Math.round(L / 3500);
    const pts: Vec3[] = [];
    const steps = Math.max(4, Math.round(L / 300));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const off = Math.sin(t * Math.PI) * amp * Math.sin(t * Math.PI * waves + ph);
      pts.push({ x: A.x + ux * L * t + nx * off, y: 0, z: A.z + uz * L * t + nz * off });
    }
    // fond de vallée : noyé sous la brume, entre des murailles de roche
    for (let s = 0; s + 1 < pts.length; s++) {
      const p = pts[s], q = pts[s + 1];
      const i0 = Math.max(0, Math.floor((Math.min(p.x, q.x) - 420 + T_HALF) / T_RES)), i1 = Math.min(N - 1, Math.ceil((Math.max(p.x, q.x) + 420 + T_HALF) / T_RES));
      const j0 = Math.max(0, Math.floor((Math.min(p.z, q.z) - 420 + T_HALF) / T_RES)), j1 = Math.min(N - 1, Math.ceil((Math.max(p.z, q.z) + 420 + T_HALF) / T_RES));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = -T_HALF + i * T_RES, z = -T_HALF + j * T_RES;
        const { d } = segDist(x, z, p.x, p.z, q.x, q.z);
        if (d > 420) continue;
        const floor = -75 + fbm(x / 900, z / 900, 2, s0 + 303) * 60;
        const w = smooth(420, 170, d);
        const idx = j * N + i;
        const lim = floor + (1 - w) * 500;
        if (h[idx] > lim) h[idx] = lim;
      }
    }
    routes.push({ a: A.id, b: B.id, pts });
  }
  const T: Terrain = { h, routes, needles };
  // altitude de croisière de chaque point de route : au-dessus du relief proche, sous le plafond
  for (const r of routes) for (const p of r.pts) {
    let top = 0;
    for (let a = 0; a < 8; a++) for (const rr of [0, 90, 180]) top = Math.max(top, terrainHeight(T, p.x + Math.cos(a * 0.785) * rr, p.z + Math.sin(a * 0.785) * rr));
    p.y = Math.min(CLOUD_BASE - 40, Math.max(130, top + 70));
  }
  return T;
}

function clampDisc(h: Float32Array, x: number, z: number, r0: number, r1: number, lim: number) {
  const N = T_N;
  const i0 = Math.max(0, Math.floor((x - r1 + T_HALF) / T_RES)), i1 = Math.min(N - 1, Math.ceil((x + r1 + T_HALF) / T_RES));
  const j0 = Math.max(0, Math.floor((z - r1 + T_HALF) / T_RES)), j1 = Math.min(N - 1, Math.ceil((z + r1 + T_HALF) / T_RES));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const d = Math.hypot(-T_HALF + i * T_RES - x, -T_HALF + j * T_RES - z);
    const w = smooth(r1, r0, d);
    const idx = j * N + i;
    const cap = lim + (1 - w) * 900;
    if (h[idx] > cap) h[idx] = cap;
  }
}

/** Hauteur du relief (m) en (x, z), bilinéaire. */
export function terrainHeight(t: Terrain, x: number, z: number): number {
  const fx = (x + T_HALF) / T_RES, fz = (z + T_HALF) / T_RES;
  if (fx < 0 || fz < 0 || fx >= T_N - 1 || fz >= T_N - 1) return T_FLOOR;
  const i = Math.floor(fx), j = Math.floor(fz);
  const tx = fx - i, tz = fz - j;
  const N = T_N, h = t.h;
  const a = h[j * N + i], b = h[j * N + i + 1], c = h[(j + 1) * N + i], d = h[(j + 1) * N + i + 1];
  return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
}

/** Normale du relief (non normalisée sur y) en (x, z). */
export function terrainNormal(t: Terrain, x: number, z: number): Vec3 {
  const e = T_RES * 0.5;
  const dx = terrainHeight(t, x + e, z) - terrainHeight(t, x - e, z);
  const dz = terrainHeight(t, x, z + e) - terrainHeight(t, x, z - e);
  const l = Math.hypot(dx, 2 * e, dz);
  return { x: -dx / l, y: (2 * e) / l, z: -dz / l };
}

const routeLen = (r: Route) => { let l = 0; for (let k = 1; k < r.pts.length; k++) l += Math.hypot(r.pts[k].x - r.pts[k - 1].x, r.pts[k].z - r.pts[k - 1].z); return l; };

/** Chemin le plus court le long du réseau de vallées entre deux villes. */
export function valleyPath(t: Terrain, from: string, to: string): Vec3[] | null {
  const dist = new Map<string, number>([[from, 0]]);
  const prev = new Map<string, { city: string; route: Route; fwd: boolean }>();
  const done = new Set<string>();
  for (;;) {
    let c: string | null = null, best = Infinity;
    for (const [k, d] of dist) if (!done.has(k) && d < best) { best = d; c = k; }
    if (c === null || c === to) break;
    done.add(c);
    for (const r of t.routes) {
      const nxt = r.a === c ? r.b : r.b === c ? r.a : null;
      if (!nxt || done.has(nxt)) continue;
      const nd = best + routeLen(r);
      if (nd < (dist.get(nxt) ?? Infinity)) { dist.set(nxt, nd); prev.set(nxt, { city: c, route: r, fwd: r.a === c }); }
    }
  }
  if (!dist.has(to)) return null;
  const legs: Vec3[][] = [];
  for (let c = to; prev.has(c); c = prev.get(c)!.city) {
    const p = prev.get(c)!;
    legs.unshift(p.fwd ? p.route.pts : [...p.route.pts].reverse());
  }
  const out: Vec3[] = [];
  for (const l of legs) for (const p of l) out.push({ ...p });
  return out;
}

/** Longueur (m) du trajet par les couloirs. */
export function valleyLength(t: Terrain, from: string, to: string): number {
  const p = valleyPath(t, from, to);
  if (!p) return Infinity;
  let l = 0; for (let k = 1; k < p.length; k++) l += Math.hypot(p[k].x - p[k - 1].x, p[k].z - p[k - 1].z);
  return l;
}
