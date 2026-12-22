import * as THREE from 'three';
import type { WorldDef, TowerDef, SpanDef, WreckDef } from '../../shared/sim/worldGen';
import { spanPoints } from '../../shared/sim/worldGen';
import { Rng } from '../../shared/rng';
import { worldBox, placed, merge, mesh, beam, bar, facadeBox, frustum, lump, turned } from './geo';
import { ruinTexture, patinaTexture } from './textures';
import { worldMetal } from './materials';

/** Vestiges de l'ancien monde : gratte-ciel noyés, colosses à gradins, passerelles, épaves. */

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const TILE = 2000;
type Mat = 'ruin' | 'colossus' | 'dark' | 'pale' | 'iron' | 'rag' | 'moss';
type Parts = Record<Mat, THREE.BufferGeometry[]>;
interface Tile { far: Parts; near: Parts; x: number; z: number }
const parts = (): Parts => ({ ruin: [], colossus: [], dark: [], pale: [], iron: [], rag: [], moss: [] });

export class Ruins {
  private tiles: { meshes: THREE.Mesh[]; near: THREE.Mesh[]; x: number; z: number }[] = [];

  constructor(group: THREE.Group, def: WorldDef) {
    const concrete = (c: string, seed: number) => new THREE.MeshStandardMaterial({ map: patinaTexture(c, '60,58,36', seed, 0.06), roughness: 1 });
    const mat: Record<Mat, THREE.Material> = {
      ruin: new THREE.MeshStandardMaterial({ map: ruinTexture(200, '#5d584f'), roughness: 1 }),
      colossus: new THREE.MeshStandardMaterial({ map: ruinTexture(207, '#9c9382'), roughness: 1 }),
      dark: concrete('#565149', 81), pale: concrete('#9a907f', 82),
      iron: worldMetal({ map: patinaTexture('#5e4638', '140,66,28', 83), roughness: 0.75, metalness: 0.35 }),
      rag: new THREE.MeshStandardMaterial({ color: 0x9a8b70, roughness: 1, side: THREE.DoubleSide }),
      moss: new THREE.MeshStandardMaterial({ color: 0x4d5836, roughness: 1 }),
    };
    const tiles = new Map<string, Tile>();
    const at = (x: number, z: number) => {
      const i = Math.floor(x / TILE), j = Math.floor(z / TILE), k = `${i},${j}`;
      let t = tiles.get(k);
      if (!t) tiles.set(k, (t = { far: parts(), near: parts(), x: (i + 0.5) * TILE, z: (j + 0.5) * TILE }));
      return t;
    };
    for (const r of def.ruins) {
      if (r.top < -12) continue; // sous le fond opaque de la brume
      const t = at(r.x, r.z);
      if (r.colossus) colossus(t, r);
      else ruin(t, r, r === def.cities.find((c) => c.anchor)?.anchor || def.wrecks.some((w) => Math.abs(w.x - r.x) < r.w / 2 && Math.abs(w.z - r.z) < r.d / 2 && Math.abs(w.y - r.top - 2) < 0.1));
    }
    for (const sp of def.spans) span(at((sp.a.x + sp.b.x) / 2, (sp.a.z + sp.b.z) / 2), sp);
    for (const wk of def.wrecks) wreck(at(wk.x, wk.z), wk);
    for (const t of tiles.values()) {
      const make = (p: Parts) => (Object.keys(p) as Mat[]).filter((k) => p[k].length).map((k) => { const m = mesh(merge(p[k]), mat[k], false); group.add(m); return m; });
      this.tiles.push({ meshes: make(t.far), near: make(t.near), x: t.x, z: t.z });
    }
  }

  update(cam: THREE.Vector3) {
    for (const t of this.tiles) {
      const far = Math.hypot(t.x - cam.x, t.z - cam.z) < 7600;
      // distance au bord de la tuile : les détails n'apparaissent qu'à portée de regard
      const d = Math.hypot(Math.max(0, Math.abs(t.x - cam.x) - TILE / 2), Math.max(0, Math.abs(t.z - cam.z) - TILE / 2));
      for (const m of t.meshes) m.visible = far;
      for (const m of t.near) m.visible = d < 900;
    }
  }
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number, ry = 0, s = 5) => placed(worldBox(w, h, d, s), x, y, z, ry);
/** Pan de façade mince, une travée de large, étages comptés du bas. */
function shard(w: number, h: number, seed: number, storey: number): THREE.BufferGeometry {
  const g = facadeBox(w, h, 0.5, 3, storey, 8, seed), uv = g.attributes.uv;
  const ns = Math.max(1, Math.round(h / storey)), v0 = Math.floor((seed >> 3) % 8) / 8;
  for (let i = 0; i < uv.count; i++) uv.setY(i, v0 + ((uv.getY(i) - v0) / (ns / 8)) * (h / storey / 8));
  return g;
}

/** Couronne éventrée au-dessus du dernier plancher sain : pans de murs, poteaux, dalles, gravats. */
function crown(t: Tile, T: { x: number; z: number; w: number; d: number }, y: number, cut: number, seed: number, rng: Rng, f: 'ruin' | 'colossus', c: 'dark' | 'pale') {
  const storey = 3.4;
  for (let s = 0; s < 4; s++) {
    const len = s % 2 ? T.d : T.w, off = (s % 2 ? T.w : T.d) / 2 - 0.25, n = Math.max(3, Math.round(len / 3)), bw = len / n;
    let k = rng.range(0.4, 1);
    for (let i = 0; i < n; i++) {
      k = Math.max(0, Math.min(1, k + rng.range(-0.45, 0.42)));
      const hh = i === 0 || i === n - 1 ? cut * rng.range(0.7, 1) : cut * k;
      if (hh < 0.7) continue;
      const u = (i + 0.5) * bw - len / 2;
      const g = shard(bw + 0.02, hh, seed + i * 5 + s * 11, storey).translate(u, 0, -off);
      t.near[f].push(placed(g.rotateY((s * Math.PI) / 2), T.x, y, T.z));
      t.near[c].push(placed(worldBox(bw * rng.range(0.4, 1), 0.22, 0.7, 4).translate(u, hh + 0.05, -off).rotateY((s * Math.PI) / 2), T.x, y, T.z));
      if (rng.chance(0.35)) t.near.iron.push(placed(bar(v3(u, hh - 0.2, -off), v3(u + rng.range(-0.7, 0.7), hh + rng.range(0.6, 1.8), -off + rng.range(-0.4, 0.9)), 0.05, 4).rotateY((s * Math.PI) / 2), T.x, y, T.z));
    }
  }
  // trame de poteaux et dalle effondrée en pente, gravats
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) t.near[c].push(box(0.7, cut * rng.range(0.5, 0.95), 0.7, T.x + sx * T.w * 0.2, y + cut * 0.3, T.z + sz * T.d * 0.2));
  if (cut > 3) {
    const L = T.w * 0.42, g = worldBox(L, 0.35, T.d * 0.38, 4).rotateZ(Math.asin(Math.min(0.9, (cut * 0.8) / L)));
    t.near[c].push(placed(g, T.x + T.w * 0.2, y + cut * 0.4, T.z - T.d * 0.18));
  }
  for (let k = 0; k < 9; k++) t.near[c].push(placed(lump(rng.range(0.4, 1.3), k + (seed % 50), 0.6, 0.4, 0), T.x + rng.range(-T.w / 2.5, T.w / 2.5), y + 0.2, T.z + rng.range(-T.d / 2.5, T.d / 2.5)));
  for (let k = 0; k < 4; k++) t.near.moss.push(placed(lump(rng.range(0.5, 1.2), k * 3 + (seed % 70), 0.5, 0.3), T.x + rng.range(-T.w / 2.4, T.w / 2.4), y + 0.15, T.z + rng.range(-T.d / 2.4, T.d / 2.4)));
}

function ruin(t: Tile, r: TowerDef, sound: boolean) {
  const rng = new Rng(r.seed), bottom = -30;
  const cut = sound || r.top < 4 ? 0 : rng.range(3, 6), top = r.top - cut, h = top - bottom;
  t.far.ruin.push(placed(facadeBox(r.w, h, r.d, 3, 3.4, 8, r.seed), r.x, bottom, r.z));
  t.far.dark.push(box(r.w + 0.5, 0.7, r.d + 0.5, r.x, top - 0.2, r.z));
  // cage d'escalier et édicule technique, dans l'emprise
  const bw = r.w * rng.range(0.22, 0.38), bd = r.d * rng.range(0.22, 0.38), bh = rng.range(3, 5) + (cut ? 1.5 : 0);
  const bx = r.x - r.w * rng.range(0.08, 0.26), bz = r.z + r.d * rng.range(-0.2, 0.26);
  t.far.dark.push(box(bw, bh, bd, bx, top + bh / 2, bz), box(bw + 0.5, 0.3, bd + 0.5, bx, top + bh, bz));
  if (r.top < 4) { for (let k = 0; k < 5; k++) t.near.dark.push(placed(lump(rng.range(0.6, 1.6), k, 0.6, 0.4, 0), r.x + rng.range(-r.w / 2.6, r.w / 2.6), top + 0.3, r.z + rng.range(-r.d / 2.6, r.d / 2.6))); return; }
  // poteaux d'angle et trumeaux saillants
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) t.near.dark.push(box(1, h, 1, r.x + sx * (r.w / 2 - 0.35), bottom + h / 2, r.z + sz * (r.d / 2 - 0.35)));
  if (cut) crown(t, r, top + 0.15, cut, r.seed, rng, 'ruin', 'dark');
  else for (const s of [-1, 1]) t.near.dark.push(box(r.w, 1, 0.4, r.x, top + 0.6, r.z + s * (r.d / 2 - 0.2)), box(0.4, 1, r.d, r.x + s * (r.w / 2 - 0.2), top + 0.6, r.z));
  if (sound) return;
  if (rng.chance(0.3)) mast(t.near.iron, bx, top + bh + 0.1, bz, 5.5 - bh + (cut || 3), 0.45);
  else if (rng.chance(0.4)) {
    // château d'eau de toiture resté debout
    const x = r.x + r.w * 0.24, z = r.z + r.d * 0.24;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) t.near.iron.push(bar(v3(x + sx, top, z + sz), v3(x + sx * 0.8, top + 2.2, z + sz * 0.8), 0.09, 5));
    t.near.iron.push(placed(turned([[0, 0], [1.4, 0], [1.4, 2.3], [1.55, 2.35], [0, 3.1]], 12), x, top + 2.2, z));
  }
  // escalier de secours en zigzag sur une façade
  if (rng.chance(0.4)) {
    const zf = r.z - r.d / 2 - 0.55, x = r.x + r.w * rng.range(-0.25, 0.25);
    for (let y = top - 0.4, k = 0; y > Math.max(-6, top - 48); y -= 3.4, k++) {
      const s = k % 2 ? 1 : -1;
      t.near.iron.push(box(4.2, 0.1, 1.1, x, y, zf, 0, 2), bar(v3(x - 2.1, y + 1, zf - 0.5), v3(x + 2.1, y + 1, zf - 0.5), 0.035, 4));
      if (!rng.chance(0.15)) t.near.iron.push(beam(v3(x - 1.5 * s, y, zf - 0.1), v3(x + 1.5 * s, y - 3.4, zf - 0.1), 0.6, 0.09));
      for (const e of [-2.05, 2.05]) t.near.iron.push(bar(v3(x + e, y, zf - 0.5), v3(x + e, y + 1, zf - 0.5), 0.035, 4), bar(v3(x + e, y - 0.9, zf + 0.5), v3(x + e, y, zf - 0.5), 0.045, 4));
    }
  }
}

/** Pylône en treillis, trois montants. */
function mast(out: THREE.BufferGeometry[], x: number, y: number, z: number, h: number, r: number) {
  if (h < 1) return;
  const P = (k: number, u: number) => { const a = (k / 3) * Math.PI * 2, q = r * (1 - 0.8 * u); return v3(x + Math.cos(a) * q, y + h * u, z + Math.sin(a) * q); };
  const n = Math.max(3, Math.round(h / 1.6)), th = 0.035 + h * 0.004;
  for (let k = 0; k < 3; k++) { out.push(bar(P(k, 0), P(k, 1), th * 1.5, 5)); for (let i = 0; i < n; i++) out.push(bar(P(k, i / n), P(k + 1, (i + 1) / n), th, 4)); }
}

function colossus(t: Tile, r: TowerDef) {
  const rng = new Rng(r.seed), first = !r.tier, last = r.tier === 2, bottom = Math.max(r.bottom, -30);
  const cut = last ? rng.range(3, 5) : 0, top = r.top - cut, h = top - bottom;
  t.far.colossus.push(placed(facadeBox(r.w, h, r.d, 3.4, 3.6, 8, r.seed), r.x, bottom, r.z));
  // corniche à ressauts et terrasse de chaque gradin
  t.far.pale.push(box(r.w + 1.4, 1.3, r.d + 1.4, r.x, top - 0.55, r.z), box(r.w + 0.8, 0.8, r.d + 0.8, r.x, top - 1.9, r.z));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) t.far.pale.push(box(2.6, h, 2.6, r.x + sx * (r.w / 2 - 0.9), bottom + h / 2, r.z + sz * (r.d / 2 - 0.9)));
  // pilastres élancés entre les travées
  for (let s = 0; s < 4; s++) {
    const len = s % 2 ? r.d : r.w, off = (s % 2 ? r.w : r.d) / 2, nb = Math.max(1, Math.round(len / 3.4)), step = 3, L = len / nb;
    for (let i = step; i < nb; i += step) { const u = i * L - len / 2; if (Math.abs(u) > len / 2 - 3) continue; t.near.pale.push(placed(worldBox(0.7, h - 1, 0.9, 5).translate(u, 0, -off - 0.1).rotateY((s * Math.PI) / 2), r.x, bottom + h / 2 - 0.5, r.z)); }
    // merlons art déco sur le bord du gradin
    if (!last) for (let i = 0; i < 7; i++) if (!rng.chance(0.25)) t.near.pale.push(placed(worldBox(len / 11, 1.5, 0.6, 4).translate(((i + 0.5) / 7 - 0.5) * len, 0, -off + 0.1).rotateY((s * Math.PI) / 2), r.x, top + 0.7, r.z));
  }
  if (first || !last) {
    // gravats, statues d'angle, mousse sur la terrasse
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) t.near.pale.push(placed(turned([[1.4, 0], [1.4, 0.8], [0.7, 1.0], [0.9, 2.0], [0.45, 2.6], [0, 2.9]], 8), r.x + sx * (r.w / 2 - 1), top, r.z + sz * (r.d / 2 - 1)));
    for (let k = 0; k < 8; k++) { const a = rng.range(0, 6.28), g = lump(rng.range(0.5, 1.3), k, 0.6, 0.4, 0), x = Math.cos(a) * r.w * 0.45, z = Math.sin(a) * r.d * 0.45; (k % 3 ? t.near.pale : t.near.moss).push(placed(g, r.x + x, top + 0.3, r.z + z)); }
    return;
  }
  crown(t, r, top + 0.1, cut, r.seed, rng, 'colossus', 'pale');
  // couronnement en degrés et flèche d'antenne haubanée
  const base = Math.min(r.w, r.d);
  t.far.pale.push(placed(frustum(base * 0.5, base * 0.5, base * 0.42, base * 0.42, cut + 1.5, 5), r.x, top, r.z), placed(frustum(base * 0.3, base * 0.3, base * 0.22, base * 0.22, 2.5, 5), r.x, top + cut + 1.5, r.z));
  const y0 = r.top + 4, mh = 13;
  t.far.iron.push(placed(new THREE.CylinderGeometry(0.12, 0.55, mh, 5, 1, true), r.x, y0 + mh / 2, r.z));
  mast(t.near.iron, r.x, y0 - 0.1, r.z, mh - 1, 1.5);
  for (let k = 0; k < 3; k++) t.near.iron.push(placed(worldBox(3.6 - k, 0.14, 0.14, 1), r.x, y0 + 4 + k * 3, r.z, k), bar(v3(r.x + Math.cos(k * 2.09) * base * 0.2, r.top + 1.5, r.z + Math.sin(k * 2.09) * base * 0.2), v3(r.x, y0 + mh * 0.7, r.z), 0.05, 4));
}

/** Passerelle en treillis (platelage crevé, garde-corps) ou câble pendant entre deux colosses. */
function span(t: Tile, sp: SpanDef) {
  const rng = new Rng(Math.round(sp.a.x * 3 + sp.b.z));
  const P = spanPoints(sp, sp.kind === 'cable' ? 8 : 6).map((p) => v3(p.x, p.y, p.z)), F = t.far.iron, N = t.near.iron;
  if (sp.kind === 'cable') {
    for (let i = 0; i + 1 < P.length; i++) {
      F.push(bar(P[i], P[i + 1], 0.22, 6));
      if (i && rng.chance(0.3)) {
        // chaînes et débris accrochés au câble
        const ln = rng.range(3, 12), p = P[i], e = p.clone().setY(p.y - ln);
        N.push(bar(p, e, 0.07, 4), placed(new THREE.TorusGeometry(0.34, 0.09, 5, 12), p.x, p.y, p.z, Math.atan2(sp.b.x - sp.a.x, sp.b.z - sp.a.z)));
        if (rng.chance(0.5)) { const w = rng.range(1, 2.4), h = rng.range(0.8, 2); N.push(placed(frustum(w * 0.7, w * 0.6, w, w * 0.8, h), e.x, e.y - h, e.z, rng.range(0, 3))); for (const s of [-1, 1]) N.push(bar(e.clone().setY(e.y + 0.8), v3(e.x + s * w * 0.35, e.y, e.z), 0.04, 4)); }
      }
    }
    return;
  }
  const dir = P[P.length - 1].clone().sub(P[0]).setY(0).normalize(), side = v3(-dir.z, 0, dir.x), H = sp.h, hw = sp.w / 2;
  const at = (p: THREE.Vector3, s: number, y: number) => p.clone().addScaledVector(side, s * hw).setY(p.y + y);
  for (let i = 0; i + 1 < P.length; i++) {
    const p = P[i], q = P[i + 1], hole = rng.chance(0.14);
    for (const s of [-1, 1]) {
      // membrures continues : seule la dalle manque aux travées crevées
      F.push(beam(at(p, s, -H * 0.3), at(q, s, -H * 0.3), 0.45, 0.5), beam(at(p, s, H * 0.6), at(q, s, H * 0.6), 0.35, 0.4));
      F.push(beam(at(p, s, -H * 0.3), at(p, s, H * 0.6), 0.3, 0.3), beam(at(i % 2 ? p : q, s, -H * 0.3), at(i % 2 ? q : p, s, H * 0.6), 0.24, 0.24));
      N.push(bar(at(p, s * 0.96, H * 0.1), at(q, s * 0.96, H * 0.1), 0.05, 4));
    }
    N.push(beam(at(p, -1, -H * 0.3), at(p, 1, -H * 0.3), 0.3, 0.45), bar(at(p, -1, H * 0.6), at(q, 1, H * 0.6), 0.08, 4));
    if (!hole) F.push(beam(at(p, 0, -H * 0.3 + 0.35), at(q, 0, -H * 0.3 + 0.35), sp.w * 0.97, 0.18));
    else for (const s of [-0.7, 0.1, 0.6]) if (rng.chance(0.7)) N.push(beam(at(p, s, -H * 0.3 + 0.35), at(p, s + 0.1, -H * 0.3 + 0.3).addScaledVector(dir, rng.range(1.5, 4)).setY(p.y - H * 0.3 - rng.range(0, 1.2)), sp.w * 0.13, 0.1));
    if (rng.chance(0.2)) N.push(bar(at(p, 1, -H * 0.3), at(p, 1, -H * 0.3 - rng.range(2, 6)), 0.05, 4));
  }
}

/** Épave de dirigeable : membrures liées par des lisses, lambeaux de toile, nacelle plantée dans la dalle. */
function wreck(t: Tile, wk: WreckDef) {
  const rng = new Rng(wk.seed);
  const M = new THREE.Matrix4().makeRotationY(wk.yaw).multiply(new THREE.Matrix4().makeRotationZ(wk.tilt)).multiply(new THREE.Matrix4().makeRotationX(rng.range(-0.25, 0.25)));
  M.setPosition(wk.x, wk.y, wk.z);
  const add = (l: THREE.BufferGeometry[], ...g: THREE.BufferGeometry[]) => { for (const q of g) l.push(q.applyMatrix4(M)); };
  const I = t.near.iron, len = rng.range(18, 26), R = rng.range(4.5, 6), cy = 5 + R * 0.4, n = 8, L = 12;
  const rad = (z: number) => R * Math.sqrt(Math.max(0.03, 1 - (z / (len / 2)) ** 2)), Z = (k: number) => -len / 2 + (k / n) * len;
  const Q = (k: number, a: number, e = 0) => v3(Math.cos(a) * (rad(Z(k)) + e), cy + Math.sin(a) * (rad(Z(k)) + e), Z(k));
  const gone = rng.int(0, L - 1);
  // zone arrachée : les lisses et l'arc de couple y manquent ensemble
  const hit = (k: number, a: number) => k >= 2 && k <= 5 && (a - gone + L) % L < 3;
  for (let k = 0; k <= n; k++) for (let a = 0; a < L; a++) if (!hit(k, a)) add(t.far.iron, bar(Q(k, (a / L) * 6.2832), Q(k, ((a + 1) / L) * 6.2832), 0.11, 4));
  for (let k = 0; k < n; k++) for (let a = 0; a < L; a++) {
    if (hit(k, a) && hit(k + 1, a)) { if (k === 2) { const p = Q(k, (a / L) * 6.2832); add(I, bar(p, p.clone().add(v3(rng.range(-1, 1), rng.range(-0.6, 1), 1.6)), 0.06, 4)); } continue; }
    add(t.far.iron, bar(Q(k, (a / L) * 6.2832), Q(k + 1, (a / L) * 6.2832), a % 3 ? 0.055 : 0.1, 4));
    if ((k + a) % 4 === 0) add(I, bar(Q(k, (a / L) * 6.2832), Q(k + 1, ((a + 1) / L) * 6.2832), 0.03, 4));
  }
  // toile en lambeaux, tendue sur les membrures restantes, bords effrangés
  for (let k = 0; k < n; k++) for (let a = 0; a < L; a++) {
    if (hit(k, a) || hit(k + 1, a) || !(k > n - 3 || rng.chance(0.3))) continue;
    const A = (a / L) * 6.2832, B = ((a + 1) / L) * 6.2832, e = 0.13, g = new THREE.BufferGeometry(), c = [Q(k, A, e), Q(k, B, e), Q(k + 1, B, e), Q(k + 1, A, e)];
    if (k <= n - 3 && rng.chance(0.6)) { const j = rng.int(0, 3); c[j].lerp(c[(j + 2) % 4], rng.range(0.3, 0.6)); c[j].y -= 0.5; }
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 2, 0, 2, 3].flatMap((i) => c[i].toArray()), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(12), 2)); g.computeVertexNormals();
    add(t.far.rag, g);
  }
  // nacelle : coque effilée, pont défoncé, bastingage, chaudière, reliée à la quille par ses suspentes
  const ky = cy - R, gl = len * 0.42, gy = ky - 1.2;
  const hull = frustum(2.0, gl * 0.8, 3.2, gl, 1.9, 3).translate(0, gy - 1.9, 0);
  add(t.far.iron, hull);
  for (const s of [-1, 1]) {
    add(I, bar(v3(s * 1.55, gy + 0.8, -gl / 2), v3(s * 1.55, gy + 0.8, gl * 0.2), 0.05, 5));
    for (let k = 0; k < 6; k++) add(I, bar(v3(s * 1.55, gy, -gl / 2 + (k / 5) * gl * 0.7), v3(s * 1.55, gy + 0.8, -gl / 2 + (k / 5) * gl * 0.7), 0.04, 4));
    for (let k = 0; k < 4; k++) add(I, bar(v3(s * 1.5, gy, (k / 3 - 0.5) * gl * 0.85), v3(s * 0.6, ky + 0.05, (k / 3 - 0.5) * gl * 0.85), 0.05, 4));
    for (const z of [-0.3, 0.05, 0.4]) add(I, new THREE.TorusGeometry(0.28, 0.06, 5, 12).rotateY(Math.PI / 2).translate(s * 1.38, gy - 0.8, z * gl));
  }
  add(I, new THREE.CylinderGeometry(0.6, 0.6, 1.7, 12).rotateX(Math.PI / 2).translate(0, gy + 0.55, gl * 0.2), bar(v3(0, gy + 1, gl * 0.05), v3(0.25, gy + 2.1, gl * 0.02), 0.2, 8));
}
