import * as THREE from 'three';
import type { HouseDef } from '../../shared/sim/worldGen';
import { mats } from './materials';
import { worldBox, beam, bar, girder, tube, turned, frustum, gable, pediment, facadeBox, bays, lump, barrel } from './geo';
import { plaqueTexture, windowSpec } from './textures';
import type { CityStyle, RoofKind } from './cityStyles';

/** Bâtiments des villes : chaque type est modélisé dans son repère (façade vers -z, sol à y=0). */

export interface Sink { add(m: THREE.Material, ...g: THREE.BufferGeometry[]): void }
export interface BuildCtx {
  /** Gros œuvre, visible de loin. */
  B: Sink;
  /** Petites pièces, dessinées seulement de près. */
  D: Sink;
  group: THREE.Group;
  y: number;
  cityId: string;
  S: CityStyle;
  walls: THREE.MeshStandardMaterial[];
  /** Même teinte que les murs, sans fenêtres (pignons, lucarnes). */
  plain: THREE.MeshStandardMaterial[];
  roofs: Map<RoofKind, THREE.Material>;
  pane: THREE.Material;
  bulbs: THREE.Material;
  plant: THREE.Material;
  linen: THREE.Material;
  spin(obj: THREE.Object3D, speed: number): void;
}
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
type Put = (m: THREE.Material, g: THREE.BufferGeometry | THREE.BufferGeometry[], x?: number, y?: number, z?: number, ry?: number) => void;

/** Dépose des pièces décrites dans un repère local (position, lacet). */
export function local(s: Sink, x: number, y: number, z: number, yaw: number): Put {
  const M = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z), m = new THREE.Matrix4();
  return (mat, g, px = 0, py = 0, pz = 0, ry = 0) => {
    m.makeRotationY(ry).setPosition(px, py, pz).premultiply(M);
    for (const q of Array.isArray(g) ? g : [g]) s.add(mat, q.applyMatrix4(m));
  };
}

/** Garde-corps de fer : lisses, poteaux aux deux bouts, croisillons entre les poteaux. */
export function railing(B: Sink, D: Sink, a: THREE.Vector3, b: THREE.Vector3, h = 1.1, cross = true, mat: THREE.Material = mats().blackIron) {
  const L = a.distanceTo(b); if (L < 0.15) return;
  const n = Math.max(1, Math.round(L / 2.4)), up = (p: THREE.Vector3, k: number) => p.clone().setY(p.y + k);
  B.add(mat, beam(up(a, h - 0.04), up(b, h - 0.04), 0.08, 0.07, 1), beam(up(a, h * 0.5), up(b, h * 0.5), 0.045, 0.045, 1));
  D.add(mat, beam(up(a, 0.12), up(b, 0.12), 0.045, 0.045, 1));
  for (let i = 0; i <= n; i++) {
    const p = a.clone().lerp(b, i / n);
    B.add(mat, new THREE.CylinderGeometry(0.04, 0.055, h, 6, 1, true).translate(p.x, p.y + h / 2, p.z));
    D.add(mat, new THREE.SphereGeometry(0.07, 6, 5).translate(p.x, p.y + h + 0.03, p.z));
    if (!cross || i === n) continue;
    const q = a.clone().lerp(b, (i + 1) / n);
    D.add(mat, beam(up(p, 0.12), up(q, h * 0.5), 0.025, 0.025, 1), beam(up(p, h * 0.5), up(q, 0.12), 0.025, 0.025, 1));
  }
}

/** Garde-corps circulaire (galeries de moulin, de réservoir, de phare). */
export function ringRail(D: Sink, x: number, y: number, z: number, r: number, h = 1, n = 12, mat: THREE.Material = mats().blackIron) {
  for (const k of [h, h * 0.5]) D.add(mat, new THREE.TorusGeometry(r, 0.03, 4, 28).rotateX(Math.PI / 2).translate(x, y + k, z));
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; D.add(mat, new THREE.CylinderGeometry(0.025, 0.03, h, 5, 1, true).translate(x + Math.cos(a) * r, y + h / 2, z + Math.sin(a) * r)); }
}

/** Échelle à crinoline le long d'une paroi, du bas vers le haut (repère local, dos vers +z). */
function ladder(d: Put, x: number, z: number, ry: number, y0: number, y1: number) {
  const M = mats(), g: THREE.BufferGeometry[] = [];
  for (const k of [-0.25, 0.25]) g.push(new THREE.CylinderGeometry(0.03, 0.03, y1 - y0 + 0.9, 5, 1, true).translate(k, (y0 + y1 + 0.9) / 2, 0));
  for (let y = y0 + 0.3; y < y1; y += 0.36) g.push(worldBox(0.5, 0.03, 0.03, 1).translate(0, y, 0));
  for (let y = y0 + 0.8; y < y1; y += 2.4) for (const k of [-0.25, 0.25]) g.push(worldBox(0.03, 0.03, 0.34, 1).translate(k, y, 0.17));
  for (let y = y0 + 2.6; y < y1 + 0.8; y += 1.2) g.push(new THREE.TorusGeometry(0.36, 0.02, 4, 10, Math.PI).rotateX(-Math.PI / 2).translate(0, y, 0));
  d(M.blackIron, g, x, 0, z, ry);
}

/** Porte à panneaux, imposte vitrée, chambranle, perron. Face vers -z, plan du mur en z=0. */
function door(c: BuildCtx, b: Put, d: Put, z: number, opt: { w?: number; h?: number; big?: boolean; x?: number; y?: number; frame?: THREE.Material; awning?: THREE.Material | null } = {}) {
  const M = mats();
  const w = opt.w ?? 1.1, h = opt.h ?? 2.15, x = opt.x ?? 0, y = opt.y ?? 0, fr = opt.frame ?? M.stone;
  if (opt.big) {
    // vantaux coulissants sur rail, planches et écharpes
    b(fr, worldBox(w + 1, h + 0.7, 0.14, 2), x, y + (h + 0.7) / 2, z - 0.02);
    for (const s of [-1, 1]) {
      b(M.darkWood, worldBox(w / 2 - 0.03, h, 0.1, 1.5), x + s * w / 4, y + h / 2, z - 0.13);
      d(M.blackIron, [beam(v3(-w / 4 + 0.1, 0.25, 0), v3(w / 4 - 0.1, h - 0.25, 0), 0.1, 0.05, 1), worldBox(w / 2 - 0.05, 0.12, 0.05, 1).translate(0, 0.2, 0), worldBox(w / 2 - 0.05, 0.12, 0.05, 1).translate(0, h - 0.2, 0)], x + s * w / 4, y, z - 0.2);
      d(M.brass, new THREE.CylinderGeometry(0.025, 0.025, 0.35, 6), x + s * 0.12, y + h * 0.45, z - 0.23);
      d(M.blackIron, new THREE.CylinderGeometry(0.1, 0.1, 0.06, 10).rotateX(Math.PI / 2), x + s * w / 4, y + h + 0.15, z - 0.2);
    }
    b(M.blackIron, worldBox(w + 0.7, 0.1, 0.08, 1), x, y + h + 0.12, z - 0.16);
  } else {
    b(fr, [worldBox(0.2, h + 0.75, 0.2, 2).translate(-w / 2 - 0.1, (h + 0.75) / 2, 0), worldBox(0.2, h + 0.75, 0.2, 2).translate(w / 2 + 0.1, (h + 0.75) / 2, 0), worldBox(w + 0.62, 0.2, 0.3, 2).translate(0, h + 0.85, -0.03)], x, y, z - 0.06);
    b(M.darkWood, worldBox(w, h, 0.08, 1.5), x, y + h / 2, z - 0.05);
    d(c.pane, worldBox(w, 0.52, 0.04, 1), x, y + h + 0.38, z - 0.05);
    d(M.darkWood, [worldBox(w, 0.1, 0.12, 1).translate(0, h + 0.05, 0), worldBox(0.04, 0.55, 0.08, 1).translate(0, h + 0.38, 0)], x, y, z - 0.08);
    for (const s of [-1, 1]) for (const [y0, y1] of [[0.18, 0.9], [1.05, h - 0.15]]) d(M.darkWood, worldBox(w * 0.36, y1 - y0, 0.05, 0.7), x + s * w * 0.23, y + (y0 + y1) / 2, z - 0.1);
    d(M.brass, new THREE.SphereGeometry(0.045, 8, 6), x + w * 0.4, y + 1.0, z - 0.15);
    b(M.stone, [worldBox(w + 0.8, 0.12, 0.7, 2).translate(0, 0.06, -0.3), worldBox(w + 0.5, 0.12, 0.42, 2).translate(0, 0.18, -0.17)], x, y, z);
  }
  if (opt.awning === null) return;
  // marquise sur consoles
  const aw = w + (opt.big ? 1.4 : 0.9), ay = y + h + (opt.big ? 0.75 : 1.0), out = opt.big ? 1.3 : 0.95;
  b(opt.awning ?? M.copper, worldBox(aw, 0.05, out + 0.05, 3).rotateX(-0.2), x, ay, z - out / 2);
  for (const s of [-1, 1]) d(M.blackIron, [tube([v3(0, -0.55, 0), v3(0, -0.45, -0.3 * out), v3(0, -0.12, -0.8 * out)], 0.025, 8, 5), worldBox(0.05, 0.6, 0.04, 1).translate(0, -0.25, 0)], x + s * (aw / 2 - 0.15), ay, z - 0.02);
}

/** Appuis, linteaux et bandeaux en relief, posés exactement sur les fenêtres de la texture. */
function windowRelief(c: BuildCtx, d: Put, w: number, h: number, dep: number, bay: number, storey: number, trim: THREE.Material, clear = 0) {
  const sp = windowSpec(c.S.facade), ns = bays(h, storey), sh = h / ns;
  for (let f = 0; f < 4; f++) {
    const len = f % 2 ? dep : w, off = f % 2 ? w / 2 : dep / 2, ry = (f * Math.PI) / 2, n = bays(len, bay), bw = len / n;
    const g: THREE.BufferGeometry[] = [];
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) * bw - len / 2;
      for (let s = 0; s < ns; s++) {
        if (f === 0 && s === 0 && Math.abs(u) < clear + bw * 0.25) continue;
        const ww = ((sp.w + 9) / 64) * bw, y0 = (s + (64 - sp.top - sp.h) / 64) * sh, y1 = (s + (64 - sp.top) / 64) * sh;
        g.push(worldBox(ww, 0.09, 0.2, 2).translate(u, y0 - 0.05, -off - 0.08));
        if (c.S.facade !== 'brick') g.push(worldBox(ww * 0.96, 0.12, 0.14, 2).translate(u, y1 + 0.1, -off - 0.05));
        else g.push(worldBox(0.16, 0.26, 0.12, 2).translate(u, y1 + 0.02, -off - 0.05));
      }
    }
    d(trim, g, 0, 0, 0, ry);
  }
  for (let s = 1; s < ns; s++) d(trim, worldBox(w + 0.16, 0.13, dep + 0.16, 2), 0, s * sh + 0.05, 0);
}

/** Corniche à modillons ; renvoie la hauteur de l'égout du toit. */
function cornice(b: Put, d: Put, w: number, h: number, dep: number, m: THREE.Material): number {
  b(m, [worldBox(w + 0.24, 0.2, dep + 0.24, 2).translate(0, h - 0.06, 0), worldBox(w + 0.6, 0.16, dep + 0.6, 2).translate(0, h + 0.12, 0)]);
  const g: THREE.BufferGeometry[] = [];
  for (let f = 0; f < 4; f++) {
    const len = f % 2 ? dep : w, off = (f % 2 ? w : dep) / 2, n = Math.max(3, Math.round(len / 0.75));
    for (let i = 0; i <= n; i++) g.push(worldBox(0.12, 0.2, 0.3, 1).translate((i / n - 0.5) * (len - 0.15), h - 0.05, -off - 0.14).rotateY((f * Math.PI) / 2));
  }
  d(m, g);
  return h + 0.2;
}

function chimney(b: Put, d: Put, x: number, z: number, y0: number, y1: number, w = 0.75, dep = 0.75) {
  const M = mats();
  b(M.brick, [worldBox(w, y1 - y0, dep, 1.6).translate(0, (y0 + y1) / 2, 0), worldBox(w + 0.18, 0.22, dep + 0.18, 1.6).translate(0, y1 - 0.2, 0)], x, 0, z);
  b(M.stone, worldBox(w + 0.28, 0.1, dep + 0.28, 2), x, y1 + 0.02, z);
  const n = dep > 1.2 ? 3 : w > 0.7 ? 2 : 1;
  for (let k = 0; k < n; k++) d(M.copper, turned([[0.1, 0], [0.12, 0.35], [0.16, 0.38], [0.16, 0.46], [0.1, 0.46]], 8), x + (dep > 1.2 ? 0 : (k - (n - 1) / 2) * 0.34), y1 + 0.05, z + (dep > 1.2 ? (k - 1) * 0.45 : 0));
}

/** Descente de gouttière coudée, de l'égout au pavé. */
function downpipe(d: Put, x: number, z: number, h: number, sx: number) {
  const M = mats(), o = 0.14 * sx;
  d(M.copper, tube([v3(x + 0.34 * sx, h, z), v3(x + 0.34 * sx, h - 0.2, z), v3(x + o, h - 0.6, z), v3(x + o, h - 1, z)], 0.06, 10, 6));
  d(M.copper, bar(v3(x + o, h - 0.95, z), v3(x + o, 0.35, z), 0.06, 6));
  d(M.copper, tube([v3(x + o, 0.4, z), v3(x + o, 0.2, z), v3(x + 0.42 * sx, 0.1, z)], 0.06, 6, 6));
  for (let y = 1.4; y < h - 1; y += 2.2) d(M.blackIron, worldBox(0.2, 0.06, 0.17, 1), x + o * 0.6, y, z);
}

/** Lucarne plantée dans le pan avant du toit (pente rise/run, égout en z=-front). */
function dormer(c: BuildCtx, b: Put, d: Put, x: number, y0: number, front: number, rise: number, run: number, wall: THREE.Material, roof: THREE.Material, side = 1) {
  const M = mats(), k = 0.16, top = 1.35;
  if (rise * k + top > rise * 0.94) return;
  const zf = front - run * k, depth = (top / rise) * run + 0.25, y = y0 + rise * k - 0.05, r = side > 0 ? 0 : Math.PI;
  const at = (m: THREE.Material, g: THREE.BufferGeometry, gx: number, gy: number, gz: number, p: Put) => p(m, g.translate(gx, gy, gz).rotateY(r), x, 0, 0);
  at(wall, worldBox(1.15, top, depth, 2), 0, y + top / 2, -zf + depth / 2, b);
  at(wall, pediment(1.15, 0.45, 0.1), 0, y + top, -zf + 0.06, b);
  at(roof, gable(depth + 0.35, 1.45, 0.56, 0.06).rotateY(Math.PI / 2), 0, y + top - 0.04, -zf + depth / 2 - 0.17, b);
  at(c.pane, worldBox(0.62, 0.85, 0.05, 1), 0, y + 0.72, -zf - 0.01, b);
  for (const g of [worldBox(0.82, 0.09, 0.16, 1).translate(0, 0.22, 0), worldBox(0.78, 0.09, 0.12, 1).translate(0, 1.2, 0), worldBox(0.08, 0.95, 0.1, 1).translate(-0.35, 0.7, 0), worldBox(0.08, 0.95, 0.1, 1).translate(0.35, 0.7, 0), worldBox(0.04, 0.85, 0.08, 1).translate(0, 0.7, 0)]) at(M.stone, g, 0, y, -zf - 0.03, d);
}

/** Applique : console de fer et lanterne près d'une porte. */
function wallLamp(c: BuildCtx, d: Put, x: number, y: number, z: number) {
  const M = mats();
  d(M.blackIron, [tube([v3(0, 0, 0), v3(0, 0.22, -0.12), v3(0, 0.2, -0.36), v3(0, 0.12, -0.38)], 0.018, 10, 5), worldBox(0.1, 0.24, 0.03, 1)], x, y, z);
  d(c.bulbs, new THREE.CylinderGeometry(0.075, 0.055, 0.19, 6), x, y - 0.03, z - 0.38);
  d(M.copper, [new THREE.ConeGeometry(0.13, 0.12, 6).translate(0, 0.13, 0), new THREE.CylinderGeometry(0.06, 0.04, 0.04, 6).translate(0, -0.14, 0)], x, y, z - 0.38);
}

/** Pales torsadées d'hélice, en bois, bout ferré de laiton. */
export function propeller(n: number, len: number, chord: number): THREE.Group {
  const M = mats(), g = new THREE.Group();
  for (let k = 0; k < n; k++) {
    const geo = new THREE.BoxGeometry(chord, len, chord * 0.14, 2, 8, 1).translate(0, len / 2, 0), p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const t = p.getY(i) / len, w = 0.45 + 1.1 * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.72), a = 0.95 - t * 0.7, x = p.getX(i) * w * (t > 0.96 ? 0.6 : 1), z = p.getZ(i) * (1.3 - t);
      p.setX(i, x * Math.cos(a) + z * Math.sin(a)); p.setZ(i, -x * Math.sin(a) + z * Math.cos(a));
    }
    geo.computeVertexNormals();
    const arm = new THREE.Group(), blade = new THREE.Mesh(geo, M.darkWood); blade.castShadow = true;
    const tip = new THREE.Mesh(new THREE.BoxGeometry(chord * 0.75, len * 0.09, chord * 0.12), M.brass); tip.position.y = len * 0.95; tip.rotation.y = 0.28;
    arm.add(blade, tip); arm.rotation.z = (k * Math.PI * 2) / n; g.add(arm);
  }
  const hub = new THREE.Mesh(turned([[0, -chord * 0.45], [chord * 0.5, -chord * 0.4], [chord * 0.52, chord * 0.2], [chord * 0.3, chord * 0.65], [0, chord * 0.8]], 14).rotateX(Math.PI / 2), M.brass);
  g.add(hub);
  return g;
}

export function tree(b: Put, plant: THREE.Material, x: number, z: number, s: number, seed: number) {
  const M = mats();
  b(M.darkWood, [turned([[0.3 * s, 0], [0.17 * s, 0.5 * s], [0.13 * s, 2.6 * s], [0.05 * s, 3.4 * s]], 7), beam(v3(0, 1.9 * s, 0), v3(0.75 * s, 2.9 * s, 0.2 * s), 0.11 * s, 0.11 * s), beam(v3(0, 2.1 * s, 0), v3(-0.6 * s, 3 * s, -0.4 * s), 0.1 * s, 0.1 * s)], x, 0, z);
  for (const [dx, dy, dz, r] of [[0, 4.1, 0, 1.15], [0.85, 3.4, 0.25, 0.9], [-0.75, 3.5, -0.45, 0.95], [0.1, 3.3, -0.9, 0.8], [-0.2, 3.35, 0.85, 0.85]]) b(plant, lump(r * s, seed + dx * 7, 0.85), x + dx * s, dy * s, z + dz * s, seed);
}

export function signFor(kind: string, city: string): string | null {
  switch (kind) {
    case 'tavern': return city === 'rouille' ? 'ESTAMINET' : city === 'ecluse' || city === 'chancellerie' ? 'CAFÉ' : 'TAVERNE';
    case 'office': return city === 'chancellerie' ? 'MINISTÈRE' : 'COMPTOIR';
    case 'warehouse': return city === 'haubans' ? 'MAGASIN DE BORD' : 'ENTREPÔT';
    case 'chapel': return 'CHAPELLE';
    case 'factory': return city === 'helices' ? 'ATELIERS' : 'MANUFACTURE';
    case 'gasometer': return 'USINE À GAZ';
    case 'greenhouse': return 'SERRES';
    case 'testStand': return "BANC D'ESSAI";
    case 'dome': return city === 'chancellerie' ? 'CHANCELLERIE' : city === 'ecluse' ? 'OPÉRA' : 'HÔTEL DE VILLE';
    default: return null;
  }
}

export function buildHouse(c: BuildCtx, h: HouseDef) {
  const M = mats(), S = c.S, yaw = h.doorYaw;
  const b = local(c.B, h.x, c.y, h.z, yaw), d = local(c.D, h.x, c.y, h.z, yaw);
  const turnedX = Math.abs(Math.sin(yaw)) > 0.5;
  /** W : largeur de la façade ; Z : profondeur. */
  const W = turnedX ? h.d : h.w, Z = turnedX ? h.w : h.d, H = h.h, seed = h.seed;
  const wi = seed % c.walls.length, wall = c.walls[wi], plain = c.plain[wi];
  const rk = S.roofs[seed % S.roofs.length], roof = c.roofs.get(rk)!;
  const trim = S.facade === 'planks' ? M.darkWood : M.stone;
  const BAY = 2.6, FLOOR = 3.1;
  /** Enseigne posée sur une platine : hauteur, plan (z) et largeur. */
  let sign: { y: number; z: number } | null = null;
  const pavement = () => b(M.stone, worldBox(W + 1.7, 0.07, Z + 1.7, 2.5), 0, 0.035, 0);
  /** Murs, soubassement, chaînes d'angle, bandeaux et fenêtres en relief. */
  const body = (w: number, hh: number, z: number, clear: number) => {
    pavement();
    b(wall, facadeBox(w, hh, z, BAY, FLOOR, 4, seed));
    b(M.stone, worldBox(w + 0.22, 0.45, z + 0.22, 2), 0, 0.225, 0);
    windowRelief(c, d, w, hh, z, BAY, FLOOR, trim, clear);
    if (S.facade !== 'planks') { const q: THREE.BufferGeometry[] = []; for (let k = 0; k * 0.62 < hh - 0.9; k++) for (const sx of [-1, 1]) for (const sz of [-1, 1]) q.push(worldBox(k % 2 ? 0.3 : 0.5, 0.52, k % 2 ? 0.5 : 0.3, 2).translate(sx * (w / 2 + 0.05 - (k % 2 ? 0.15 : 0.25)), 0.8 + k * 0.62, sz * (z / 2 + 0.05 - (k % 2 ? 0.25 : 0.15)))); d(M.stone, q); }
    else b(M.darkWood, [-1, 1].flatMap((sx) => [-1, 1].map((sz) => worldBox(0.24, hh, 0.24, 2).translate(sx * w / 2, hh / 2, sz * z / 2))));
  };

  switch (h.kind) {
    case 'gasometer': {
      const r = Math.min(W, Z) / 2 - 0.55, lift = H * (0.62 + (seed % 5) * 0.07);
      b(M.stone, turned([[0, 0], [r + 0.55, 0], [r + 0.5, 0.5], [r + 0.2, 0.6], [0, 0.6]], 28));
      // cloche télescopique : deux levées, joint hydraulique, calotte
      b(M.rustIron, new THREE.CylinderGeometry(r, r, lift * 0.55, 28, 1, true), 0, 0.6 + lift * 0.275, 0);
      b(M.rustIron, new THREE.CylinderGeometry(r - 0.22, r - 0.22, lift * 0.45, 28, 1, true), 0, 0.6 + lift * 0.775, 0);
      b(M.iron, [turned([[r - 0.3, 0], [r + 0.1, 0], [r + 0.1, 0.3], [r - 0.3, 0.3]], 28).translate(0, 0.55 + lift * 0.55, 0), turned([[r - 0.22, 0], [r - 0.12, 0.05], [r - 0.22, 0.14], [r * 0.6, 0.75], [0, 1.0]], 28).translate(0, 0.6 + lift, 0)]);
      const rib: THREE.BufferGeometry[] = [];
      for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2; rib.push(worldBox(0.06, lift * 0.55, 0.05, 2).translate(0, 0.6 + lift * 0.275, -r - 0.02).rotateY(a), worldBox(0.06, lift * 0.44, 0.05, 2).translate(0, 0.6 + lift * 0.78, -r + 0.2).rotateY(a)); }
      d(M.rustIron, rib);
      // guidage : colonnes de fonte, ceintures et croix de Saint-André
      const R = r + 0.35, n = 8, P = (k: number, y: number) => v3(Math.cos((k / n) * Math.PI * 2) * R, y, Math.sin((k / n) * Math.PI * 2) * R), top = H + 1.7;
      for (let k = 0; k < n; k++) {
        const p = P(k, 0);
        b(M.blackIron, turned([[0.3, 0], [0.3, 0.7], [0.17, 0.85], [0.13, top - 0.4], [0.26, top - 0.2], [0.26, top]], 8), p.x, 0, p.z);
        d(M.brass, new THREE.SphereGeometry(0.2, 8, 6), p.x, top + 0.15, p.z);
        for (const [y0, y1] of [[H * 0.42, H * 0.74], [H * 0.74, top - 0.15]]) { d(M.blackIron, [bar(P(k, y0), P(k + 1, y1), 0.03, 5), bar(P(k, y1), P(k + 1, y0), 0.03, 5)]); }
        for (const y of [H * 0.42, H * 0.74, top - 0.15]) b(M.blackIron, beam(P(k, y), P(k + 1, y), 0.12, 0.2));
        d(M.iron, new THREE.CylinderGeometry(0.16, 0.16, 0.14, 10).rotateZ(Math.PI / 2).rotateY(-(k / n) * Math.PI * 2), Math.cos((k / n) * Math.PI * 2) * (r - 0.03), 0.9 + lift, Math.sin((k / n) * Math.PI * 2) * (r - 0.03));
      }
      // poste de détente accolé
      const zf = -Z / 2 + 0.15;
      b(plain, worldBox(2.5, 2.9, 1.7, 2), 0, 1.45, zf + 0.85);
      b(roof, gable(2.0, 3.0, 0.8).rotateY(0), 0, 2.88, zf + 0.85);
      b(plain, [pediment(2.5, 0.72, 0.1).rotateY(0)], 0, 2.85, zf + 0.06);
      door(c, b, d, zf, { awning: null });
      d(M.copper, tube([v3(1.5, 0, zf + 0.5), v3(1.5, 1.2, zf + 0.5), v3(1.7, 1.7, zf + 0.9), v3(1.9, 1.7, zf + 1.7)], 0.16, 14, 8));
      ladder(d, r * Math.sin(2.2) + 0.3 * Math.sin(2.2), -(r + 0.3) * Math.cos(2.2), -2.2, 0.6, lift * 0.55);
      sign = { y: 3.35, z: zf - 0.06 };
      break;
    }
    case 'greenhouse': {
      pavement();
      const rise = 2.2, base = 0.8, zf = -Z / 2;
      b(M.brick, [worldBox(W, base, 0.25, 1.6).translate(0, base / 2, -zf - 0.12), worldBox(0.25, base, Z, 1.6).translate(W / 2 - 0.12, base / 2, 0), worldBox(0.25, base, Z, 1.6).translate(-W / 2 + 0.12, base / 2, 0), ...[-1, 1].map((s) => worldBox(W / 2 - 0.75, base, 0.25, 1.6).translate(s * (W / 4 + 0.375), base / 2, zf + 0.12))]);
      b(M.stone, [worldBox(W + 0.12, 0.08, 0.36, 2).translate(0, base, -zf - 0.12), worldBox(0.36, 0.08, Z, 2).translate(W / 2 - 0.12, base, 0), worldBox(0.36, 0.08, Z, 2).translate(-W / 2 + 0.12, base, 0), ...[-1, 1].map((s) => worldBox(W / 2 - 0.75, 0.08, 0.36, 2).translate(s * (W / 4 + 0.375), base, zf + 0.12))]);
      b(M.darkWood, worldBox(W - 0.5, 0.05, Z - 0.5, 2), 0, 0.06, 0);
      // vitrage : murs, deux pans, pignons ; faîtage selon x
      const eave = H, x1 = W / 2 - 0.12, z1 = Z / 2 - 0.12;
      b(M.glass, [worldBox(W - 0.24, eave - base, 0.02, 3).translate(0, (eave + base) / 2, z1), worldBox(W - 0.24, eave - base, 0.02, 3).translate(0, (eave + base) / 2, -z1), worldBox(0.02, eave - base, Z - 0.24, 3).translate(x1, (eave + base) / 2, 0), worldBox(0.02, eave - base, Z - 0.24, 3).translate(-x1, (eave + base) / 2, 0), gable(W - 0.2, Z - 0.1, rise, 0.02).translate(0, eave, 0)]);
      for (const s of [-1, 1]) b(M.glass, pediment(Z - 0.24, rise, 0.02).rotateY(Math.PI / 2), s * x1, eave, 0);
      const f: THREE.BufferGeometry[] = [], fd: THREE.BufferGeometry[] = [], n = 7;
      for (let i = 0; i <= n; i++) {
        const x = -x1 + (i / n) * x1 * 2;
        for (const s of [-1, 1]) f.push(worldBox(0.07, eave - base, 0.07, 1).translate(x, (eave + base) / 2, s * z1), beam(v3(x, eave, s * z1), v3(x, eave + rise, 0), 0.06, 0.09));
        fd.push(bar(v3(x, eave + 0.05, -z1), v3(x, eave + 0.05, z1), 0.02, 4), bar(v3(x, eave, 0), v3(x, eave + rise, 0), 0.02, 4));
      }
      for (const s of [-1, 1]) {
        f.push(worldBox(x1 * 2, 0.12, 0.12, 1).translate(0, eave, s * z1), worldBox(0.12, 0.12, z1 * 2, 1).translate(s * x1, eave, 0));
        for (const t of [0.25, 0.5, 0.75]) fd.push(worldBox(x1 * 2, 0.035, 0.05, 1).translate(0, eave + rise * t, s * z1 * (1 - t) + s * 0.02));
        fd.push(worldBox(x1 * 2, 0.035, 0.05, 1).translate(0, (eave + base) / 2, s * z1));
        for (let i = 1; i < 6; i++) { const z = -z1 + (i / 6) * z1 * 2; f.push(worldBox(0.06, eave - base + rise * (1 - Math.abs(z) / z1), 0.06, 1).translate(s * x1, base + (eave - base + rise * (1 - Math.abs(z) / z1)) / 2, z)); }
        fd.push(worldBox(0.05, 0.035, z1 * 2, 1).translate(s * x1, (eave + base) / 2, 0));
      }
      f.push(worldBox(x1 * 2 + 0.3, 0.14, 0.18, 1).translate(0, eave + rise, 0));
      b(M.blackIron, f); d(M.blackIron, fd);
      for (let i = 0; i <= 14; i++) d(M.brass, new THREE.ConeGeometry(0.05, 0.28, 5), -x1 + (i / 14) * x1 * 2, eave + rise + 0.2, 0);
      // tablettes de semis, rangs de culture, plantes grimpantes
      for (const s of [-1, 1]) {
        const z = s * (Z / 2 - 1.15);
        b(M.darkWood, worldBox(W - 1, 0.1, 1.3, 1.5), 0, 0.85, z); d(M.darkWood, [worldBox(W - 1, 0.22, 0.06, 1).translate(0, 0.98, z - 0.65), worldBox(W - 1, 0.22, 0.06, 1).translate(0, 0.98, z + 0.65)]);
        for (let x = -W / 2 + 0.9; x < W / 2 - 0.6; x += 2.2) d(M.blackIron, [worldBox(0.06, 0.8, 0.06, 1).translate(x, 0.45, z - 0.5), worldBox(0.06, 0.8, 0.06, 1).translate(x, 0.45, z + 0.5)]);
        for (let x = -W / 2 + 0.95, k = 0; x < W / 2 - 0.7; x += 0.62, k++) b(c.plant, lump(0.3 + 0.1 * ((k * 7 + seed) % 3), k + seed % 90, 1.1, 0.3), x, 1.2, z + 0.25 * Math.sin(k * 2.4));
      }
      door(c, b, d, zf + 0.05, { awning: null, frame: M.blackIron, w: 1.2 });
      sign = { y: 3.55, z: zf - 0.02 };
      break;
    }
    case 'windmill': {
      const r0 = 2.35, r1 = 1.6, at = (y: number) => r0 + (r1 - r0) * (y / H);
      b(M.stone, turned([[r0 + 0.95, 0], [r0 + 0.95, 0.07], [r0 + 0.25, 0.07], [r0 + 0.2, 0.7], [r0 - 0.02, 0.8]], 20));
      const t = new THREE.CylinderGeometry(r1, r0, H, 20, 1, true), uv = t.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.25, uv.getY(i));
      b(wall, t, 0, H / 2, 0);
      b(trim, [turned([[r1, 0], [r1 + 0.32, 0.12], [r1 + 0.32, 0.36], [r1, 0.36]], 20).translate(0, H - 0.2, 0), turned([[at(6.1), 0], [at(6.1) + 0.12, 0.05], [at(6.1), 0.2]], 20).translate(0, 6.1, 0)]);
      // calotte orientable et son arbre
      b(roof, turned([[r1 + 0.42, 0], [r1 + 0.1, 0.75], [r1 * 0.62, 1.55], [0, 2.3]], 16), 0, H + 0.15, 0);
      d(M.brass, turned([[0.05, 0], [0.05, 0.4], [0.14, 0.5], [0, 0.95]], 8), 0, H + 2.35, 0);
      b(M.blackIron, turned([[0.38, 0], [0.32, 1.9], [0.45, 1.95], [0.45, 2.2], [0, 2.3]], 12).rotateX(-Math.PI / 2), 0, H - 0.6, -(r1 - 0.5));
      // galerie des toiles, sur jambettes
      const gy = H * 0.55, gr = at(gy) + 1.15;
      b(M.deck, turned([[at(gy) - 0.05, 0], [gr, 0], [gr, 0.12], [at(gy) - 0.05, 0.12]], 20), 0, gy, 0);
      for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2, C = Math.cos(a), N = Math.sin(a); b(M.darkWood, beam(v3(C * at(gy - 1.1), gy - 1.1, N * at(gy - 1.1)), v3(C * (gr - 0.15), gy, N * (gr - 0.15)), 0.13, 0.13)); }
      ringRail(c.D, h.x, c.y + gy + 0.12, h.z, gr - 0.06, 0.95, 16, M.darkWood);
      const sails = new THREE.Group(), geoW: THREE.BufferGeometry[] = [], geoL: THREE.BufferGeometry[] = [];
      for (let k = 0; k < 4; k++) {
        const g: THREE.BufferGeometry[] = [new THREE.BoxGeometry(0.2, 6.3, 0.16).translate(0, 3.15, 0), new THREE.BoxGeometry(0.06, 4.8, 0.06).translate(1.42, 3.9, 0.02), new THREE.BoxGeometry(0.06, 4.8, 0.06).translate(0.75, 3.9, 0.02)];
        for (let j = 0; j <= 9; j++) g.push(new THREE.BoxGeometry(1.75, 0.045, 0.05).translate(0.62, 1.5 + j * 0.533, 0.03));
        for (const q of g) geoW.push(q.rotateZ((k * Math.PI) / 2));
        const cl = new THREE.PlaneGeometry(1.3, 4.7, 4, 8), p = cl.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, 0.1 * Math.cos(p.getX(i) * 2.2) * Math.cos(p.getY(i) * 0.6)); cl.computeVertexNormals();
        geoL.push(cl.translate(0.76, 3.9, -0.1).rotateZ((k * Math.PI) / 2));
      }
      for (const q of geoW) { const o = new THREE.Mesh(q, M.darkWood); o.castShadow = true; sails.add(o); }
      for (const q of geoL) { const o = new THREE.Mesh(q, c.linen); o.castShadow = true; sails.add(o); }
      const piv = new THREE.Group(), q = v3(0, 0, -(r1 + 1.35)).applyAxisAngle(v3(0, 1, 0), yaw);
      piv.position.set(h.x + q.x, c.y + H - 0.6, h.z + q.z); piv.rotation.y = yaw; piv.add(sails); c.group.add(piv);
      c.spin(sails, 0.35 + (seed % 5) * 0.05);
      door(c, b, d, -r0 + 0.02, { frame: M.stone, awning: null });
      break;
    }
    case 'waterTower': {
      const top = 10, r = 2.75, L = (y: number) => 2.55 - (y / top) * 0.65, C = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      for (const [sx, sz] of C) {
        b(M.rustIron, girder(v3(sx * L(0.4), 0.4, sz * L(0.4)), v3(sx * L(top), top, sz * L(top)), 0.34, 0.34));
        b(M.stone, frustum(1.2, 1.2, 0.8, 0.8, 0.55, 2), sx * L(0), 0, sz * L(0));
      }
      for (let k = 0; k < 3; k++) for (let f = 0; f < 4; f++) {
        const [a, e] = [C[f], C[(f + 1) % 4]], y0 = 0.6 + k * 3.1, y1 = y0 + 3.1, P = (q: number[], y: number) => v3(q[0] * L(y), y, q[1] * L(y));
        b(M.iron, beam(P(a, y1), P(e, y1), 0.16, 0.2)); d(M.blackIron, [bar(P(a, y0), P(e, y1), 0.035, 5), bar(P(e, y0), P(a, y1), 0.035, 5)]);
      }
      b(M.rustIron, [worldBox(4.6, 0.3, 0.3, 2).translate(0, top + 0.1, 1.5), worldBox(4.6, 0.3, 0.3, 2).translate(0, top + 0.1, -1.5), worldBox(0.3, 0.3, 4.6, 2).translate(1.5, top + 0.1, 0), worldBox(0.3, 0.3, 4.6, 2).translate(-1.5, top + 0.1, 0)]);
      b(M.deck, new THREE.CylinderGeometry(r + 0.75, r + 0.75, 0.12, 20), 0, top + 0.3, 0);
      ringRail(c.D, h.x, c.y + top + 0.36, h.z, r + 0.68, 0.95, 16);
      const wood = S.facade === 'planks' || seed % 2 === 0, tank = turned([[r, 0], [r, 4.1]], 24), uv = tank.attributes.uv;
      if (wood) for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * 1.4, uv.getX(i) * 6);
      b(wood ? M.darkWood : M.verdigris, tank, 0, top + 0.36, 0);
      for (const y of [0.25, 1.2, 2.2, 3.2, 3.9]) b(M.blackIron, new THREE.TorusGeometry(r + 0.02, 0.055, 4, 28).rotateX(Math.PI / 2), 0, top + 0.36 + y, 0);
      b(roof, turned([[r + 0.3, 0], [r * 0.55, 0.75], [0, 1.25]], 20), 0, top + 4.42, 0);
      d(M.brass, turned([[0.12, 0], [0.12, 0.25], [0, 0.6]], 8), 0, top + 5.6, 0);
      b(M.copper, new THREE.CylinderGeometry(0.24, 0.24, top + 0.3, 10, 1, true), 0, top / 2 + 0.15, 0);
      d(M.brass, [0.6, 3.7, 6.8, 9.8].map((y) => new THREE.CylinderGeometry(0.33, 0.33, 0.12, 10).translate(0, y, 0)));
      d(M.brass, [new THREE.TorusGeometry(0.3, 0.035, 6, 14).translate(0, 1.3, -0.5), bar(v3(0, 1.3, -0.5), v3(0, 1.3, 0), 0.04)]);
      ladder(d, 0.9, -L(5) - 0.25, 0, 0, top + 0.3);
      break;
    }
    case 'cistern': {
      const r = 4.0;
      b(M.stone, turned([[r + 0.6, 0], [r + 0.55, 0.45], [r + 0.2, 0.6], [r, 0.6]], 28));
      b(M.rustIron, turned([[r, 0.55], [r, H], [r + 0.12, H], [r + 0.12, H + 0.12], [r - 0.1, H + 0.14], [r * 0.6, H + 0.55], [0, H + 0.8]], 28));
      for (let y = 1.4; y < H; y += 1.15) b(M.brass, new THREE.TorusGeometry(r + 0.03, 0.05, 4, 32).rotateX(Math.PI / 2), 0, y, 0);
      const rv: THREE.BufferGeometry[] = []; for (let k = 0; k < 14; k++) rv.push(worldBox(0.12, H - 0.7, 0.05, 2).translate(0, H / 2 + 0.3, -r - 0.02).rotateY((k / 14) * Math.PI * 2)); d(M.iron, rv);
      b(M.brass, turned([[0.5, 0], [0.5, 0.35], [0.2, 0.5], [0, 0.55]], 12), 0, H + 0.7, 0);
      ringRail(c.D, h.x, c.y + H + 0.14, h.z, r - 0.05, 0.9, 18);
      ladder(d, (r + 0.32) * Math.sin(1), -(r + 0.32) * Math.cos(1), -1, 0, H);
      // conduite de sortie, vanne à volant, jauge
      d(M.copper, tube([v3(1.9, 1.1, -r + 0.6), v3(1.9, 1.1, -r - 0.1), v3(1.9, 0.9, -r - 0.45), v3(1.9, 0.05, -r - 0.5)], 0.2, 14, 10));
      d(M.brass, [new THREE.TorusGeometry(0.28, 0.035, 6, 16).translate(1.9, 1.15, -r - 0.72), bar(v3(1.9, 1.15, -r - 0.72), v3(1.9, 1.0, -r - 0.25), 0.04), new THREE.CylinderGeometry(0.28, 0.28, 0.08, 12).translate(1.9, 0.3, -r - 0.5)]);
      d(M.glass, new THREE.CylinderGeometry(0.06, 0.06, H - 1.6, 8), -1.7, H / 2 + 0.4, -r + 0.16); d(M.brass, [worldBox(0.2, 0.1, 0.5, 1).translate(-1.7, 1.1, -r + 0.3), worldBox(0.2, 0.1, 0.5, 1).translate(-1.7, H - 0.35, -r + 0.3)]);
      b(M.brick, worldBox(1.9, 3.0, 0.9, 1.6), 0, 1.5, -r); b(M.stone, worldBox(2.2, 0.15, 1.2, 2), 0, 3.05, -r);
      door(c, b, d, -r - 0.45, { awning: null });
      break;
    }
    case 'tank': {
      const r = 3.1, cy = 4.4, sm = seed % 2 ? M.copper : M.verdigris;
      b(M.stone, [worldBox(W - 0.4, 0.35, Z - 0.4, 2).translate(0, 0.175, 0), worldBox(W - 1.4, 0.2, Z - 1.4, 2).translate(0, 0.42, 0)]);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2, C = Math.cos(a), N = Math.sin(a), e = ((k + 1) / 8) * Math.PI * 2;
        b(M.rustIron, turned([[0.26, 0], [0.26, 0.15], [0.15, 0.2], [0.15, cy - 0.45]], 8), C * (r + 0.1), 0.45, N * (r + 0.1));
        d(M.blackIron, [bar(v3(C * (r + 0.1), 0.8, N * (r + 0.1)), v3(Math.cos(e) * (r + 0.1), 3.6, Math.sin(e) * (r + 0.1)), 0.03, 5), bar(v3(C * (r + 0.1), 3.6, N * (r + 0.1)), v3(Math.cos(e) * (r + 0.1), 0.8, Math.sin(e) * (r + 0.1)), 0.03, 5)]);
      }
      b(sm, new THREE.SphereGeometry(r, 28, 18), 0, cy, 0);
      b(M.blackIron, turned([[r - 0.05, -0.2], [r + 0.22, -0.2], [r + 0.22, 0.12], [r - 0.05, 0.12]], 28), 0, cy, 0);
      for (let k = 0; k < 6; k++) d(M.blackIron, new THREE.TorusGeometry(r + 0.01, 0.035, 4, 32).rotateY((k / 6) * Math.PI), 0, cy, 0);
      b(M.brass, turned([[0.75, 0], [0.75, 0.12], [0.35, 0.2], [0.35, 0.6], [0.5, 0.65], [0.5, 0.75], [0, 0.8]], 14), 0, cy + r - 0.12, 0);
      // soutirage : vanne basse et collecteur jusqu'au caniveau
      b(M.copper, tube([v3(0, cy - r + 0.1, 0), v3(0, 0.95, 0), v3(0, 0.75, -0.8), v3(0, 0.75, -Z / 2 + 0.6)], 0.16, 16, 8));
      d(M.brass, [new THREE.TorusGeometry(0.26, 0.035, 6, 14).rotateX(Math.PI / 2).translate(0, 1.35, -2.4), bar(v3(0, 0.75, -2.4), v3(0, 1.35, -2.4), 0.04), new THREE.CylinderGeometry(0.26, 0.26, 0.1, 12).rotateX(Math.PI / 2).translate(0, 0.75, -Z / 2 + 0.6)]);
      ladder(d, 1.2, -r - 0.4, 0, 0.4, cy);
      break;
    }
    case 'testStand': {
      const top = 9.2, B0 = 1;
      b(M.stone, [worldBox(W, B0, Z, 2.5).translate(0, B0 / 2, 0), worldBox(W + 0.2, 0.15, Z + 0.2, 2).translate(0, B0 - 0.05, 0)]);
      const L = (y: number) => 1.75 - ((y - B0) / (top - B0)) * 1.0, C = [[-1, -1], [1, -1], [1, 1], [-1, 1]], P = (q: number[], y: number) => v3(q[0] * L(y), y, q[1] * L(y));
      for (const q of C) { b(M.rustIron, girder(P(q, B0), P(q, top - 0.5), 0.26, 0.26)); b(M.iron, worldBox(0.6, 0.12, 0.6, 1), q[0] * 1.75, B0 + 0.06, q[1] * 1.75); }
      for (let k = 0; k < 4; k++) for (let f = 0; f < 4; f++) { const y0 = B0 + 0.1 + k * 1.9, y1 = y0 + 1.9, a = C[f], e = C[(f + 1) % 4]; b(M.iron, beam(P(a, y1), P(e, y1), 0.1, 0.12)); d(M.iron, [bar(P(a, y0), P(e, y1), 0.035, 5), bar(P(e, y0), P(a, y1), 0.035, 5)]); }
      b(M.rustIron, worldBox(1.9, 0.25, 2.2, 2), 0, top - 0.55, 0);
      b(M.iron, turned([[0, -1.7], [0.5, -1.6], [0.72, -1.1], [0.75, 0.7], [0.6, 1.4], [0.3, 1.55], [0, 1.55]], 18).rotateX(-Math.PI / 2), 0, top + 0.3, 0);
      d(M.brass, [-0.9, 0, 0.9].map((z) => new THREE.TorusGeometry(0.76, 0.035, 5, 20).translate(0, top + 0.3, z)));
      for (const s of [-1, 1]) for (const z of [-0.5, 0.1, 0.7]) d(M.copper, bar(v3(s * 0.5, top + 0.75, z), v3(s * 0.95, top + 1.25, z), 0.09, 8));
      const prop = propeller(3, 2.3, 0.42), piv = new THREE.Group(), q = v3(0, 0, -1.72).applyAxisAngle(v3(0, 1, 0), yaw);
      piv.position.set(h.x + q.x, c.y + top + 0.3, h.z + q.z); piv.rotation.y = yaw + Math.PI; piv.add(prop); c.group.add(piv);
      c.spin(prop, seed % 3 === 0 ? 0 : 6 + (seed % 4) * 2);
      // cabine des mécaniciens et conduites
      const hx = W / 2 - 1.6, hz = Z / 2 - 1.5;
      b(plain, worldBox(2.6, 2.7, 2.6, 2), hx, B0 + 1.35, hz); b(roof, frustum(3.2, 3.2, 0, 0, 0.9), hx, B0 + 2.65, hz);
      d(c.pane, worldBox(0.04, 0.9, 1.3, 1), hx - 1.31, B0 + 1.6, hz + 0.1); d(M.darkWood, [worldBox(0.08, 0.08, 1.5, 1).translate(0, 1.1, 0), worldBox(0.08, 0.08, 1.5, 1).translate(0, 2.1, 0), worldBox(0.08, 1, 0.06, 1).translate(0, 1.6, 0)], hx - 1.33, B0, hz + 0.1);
      door(c, b, d, hz - 1.3, { x: hx, y: B0, w: 0.95, h: 1.9, awning: null });
      d(M.copper, tube([v3(hx - 1.3, B0 + 0.5, hz + 0.9), v3(0.6, B0 + 0.4, 1.6), v3(0.3, B0 + 1.5, 0.5), v3(0.2, top - 0.7, 0.3)], 0.07, 24, 7));
      b(M.stone, [worldBox(1.6, 0.33, 0.5, 2).translate(-W / 4, 0.17, -Z / 2 - 0.6), worldBox(1.6, 0.66, 0.4, 2).translate(-W / 4, 0.33, -Z / 2 - 0.2)]);
      const Pt = (x: number, z: number) => v3(x, B0, z).applyAxisAngle(v3(0, 1, 0), yaw).add(v3(h.x, c.y, h.z));
      const xw = W / 2 - 0.08, zw = Z / 2 - 0.08;
      railing(c.B, c.D, Pt(-xw, -zw), Pt(-xw, zw), 1, false); railing(c.B, c.D, Pt(-W / 4 + 0.9, -zw), Pt(xw, -zw), 1, false); railing(c.B, c.D, Pt(-xw, -zw), Pt(-W / 4 - 0.9, -zw), 1, false);
      sign = { y: B0 + 0.62, z: -Z / 2 - 0.16 };
      break;
    }
    case 'dome': {
      const bh = H - 3.0, r = Math.min(W, Z) * 0.34;
      body(W, bh, Z, 2.6);
      const e = cornice(b, d, W, bh, Z, M.stone);
      b(M.stone, [worldBox(W + 0.3, 0.12, Z + 0.3, 2).translate(0, e, 0), ...[-1, 1].flatMap((s) => [worldBox(W, 0.6, 0.18, 2).translate(0, e + 0.3, s * (Z / 2 - 0.1)), worldBox(0.18, 0.6, Z, 2).translate(s * (W / 2 - 0.1), e + 0.3, 0)])]);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) d(M.stone, turned([[0.28, 0], [0.28, 0.2], [0.12, 0.35], [0.3, 0.7], [0.22, 1.0], [0, 1.25]], 10), sx * (W / 2 - 0.2), e + 0.6, sz * (Z / 2 - 0.2));
      // tambour à pilastres et baies, coupole à côtes, lanternon
      b(M.stone, turned([[r + 0.45, 0], [r + 0.45, 0.3], [r + 0.05, 0.4], [r + 0.05, 2.45], [r + 0.4, 2.6], [r + 0.4, 2.8], [r + 0.2, 2.85]], 32), 0, e, 0);
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        b(c.pane, worldBox(0.72, 1.45, 0.05, 1).translate(0, 0, -r - 0.05).rotateY(a), 0, e + 1.4, 0);
        d(M.stone, [worldBox(0.9, 0.1, 0.16, 1).translate(0, 0.62, -r - 0.08), worldBox(0.9, 0.12, 0.14, 1).translate(0, 2.18, -r - 0.08), worldBox(0.05, 1.45, 0.08, 1).translate(0, 1.4, -r - 0.06)].map((g) => g.rotateY(a)), 0, e, 0);
        d(M.stone, turned([[0.13, 0], [0.13, 0.12], [0.09, 0.18], [0.09, 1.8], [0.15, 1.95], [0.15, 2.05]], 8), Math.cos(a) * (r + 0.2), e + 0.38, Math.sin(a) * (r + 0.2));
      }
      const dy = e + 2.8;
      b(c.roofs.get('verdigris')!, new THREE.SphereGeometry(r + 0.2, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), 0, dy, 0);
      for (let k = 0; k < 12; k++) d(M.brass, new THREE.TorusGeometry(r + 0.21, 0.055, 4, 14, Math.PI / 2).rotateY(((k + 0.5) / 12) * Math.PI * 2), 0, dy, 0);
      const ly = dy + r + 0.1;
      b(M.stone, turned([[0.75, 0], [0.75, 0.2], [0.55, 0.25]], 12), 0, ly - 0.15, 0); b(c.pane, new THREE.CylinderGeometry(0.42, 0.42, 1.0, 8), 0, ly + 0.55, 0);
      for (let k = 0; k < 8; k++) d(M.stone, new THREE.CylinderGeometry(0.05, 0.05, 1.0, 6), Math.cos((k / 8) * 6.283) * 0.55, ly + 0.55, Math.sin((k / 8) * 6.283) * 0.55);
      b(M.brass, turned([[0.75, 0], [0.7, 0.1], [0.4, 0.5], [0.08, 0.7], [0.08, 1.1], [0.2, 1.25], [0.08, 1.4], [0, 2.1]], 12), 0, ly + 1.05, 0);
      // portique : degrés, colonnes, entablement et fronton
      const pz = -Z / 2 - 1.0;
      b(M.stone, [worldBox(6.8, 0.15, 2.5, 2).translate(0, 0.075, pz - 0.2), worldBox(6.4, 0.15, 2.1, 2).translate(0, 0.225, pz), worldBox(6.2, 0.5, 1.7, 2).translate(0, 4.65, pz + 0.15), worldBox(6.5, 0.14, 2.0, 2).translate(0, 4.95, pz + 0.15), pediment(6.3, 1.15, 1.7).translate(0, 5.0, pz + 0.15)]);
      for (const x of [-2.6, -0.95, 0.95, 2.6]) b(M.stone, turned([[0.38, 0], [0.38, 0.15], [0.28, 0.25], [0.26, 1.6], [0.22, 3.8], [0.36, 3.98], [0.36, 4.12]], 14), x, 0.3, pz - 0.35);
      b(roof === M.roofSlate ? roof : c.roofs.get('verdigris')!, gable(2.0, 6.9, 1.28, 0.08).rotateY(Math.PI / 2), 0, 4.98, pz + 0.12);
      door(c, b, d, -Z / 2, { w: 1.6, h: 2.6, y: 0.3, awning: null });
      sign = { y: 4.65, z: pz - 0.72 };
      break;
    }
    case 'mansion': {
      body(W, H, Z, 1);
      const e = cornice(b, d, W, H, Z, M.stone);
      const x0 = W + 0.5, z0 = Z + 0.5, x1 = W - 1.7, z1 = Z - 1.7, r1 = 2.3;
      b(M.roofSlate, frustum(x0, z0, x1, z1, r1), 0, e, 0);
      b(M.stone, worldBox(x1 + 0.25, 0.14, z1 + 0.25, 2), 0, e + r1, 0);
      b(roof === M.roofSlate ? c.roofs.get('verdigris')! : roof, frustum(x1 + 0.1, z1 + 0.1, Math.max(0.6, x1 - z1 + 1), 0, 0.85), 0, e + r1 + 0.06, 0);
      const cr: THREE.BufferGeometry[] = []; for (let f = 0; f < 4; f++) { const L = f % 2 ? z1 : x1, o = (f % 2 ? x1 : z1) / 2; cr.push(worldBox(L, 0.03, 0.03, 1).translate(0, 0.32, -o).rotateY(f * Math.PI / 2)); for (let k = 0; k <= L / 0.4; k++) cr.push(new THREE.ConeGeometry(0.035, 0.5, 4).translate(-L / 2 + k * 0.4, 0.25, -o).rotateY(f * Math.PI / 2)); } d(M.blackIron, cr, 0, e + r1 + 0.05, 0);
      for (const s of [1, -1]) for (const x of [-W * 0.3, 0, W * 0.3]) {
        const zf = Z / 2 + 0.02, P: Put = (m, g, px, py, pz) => b(m, (g as THREE.BufferGeometry).rotateY(s > 0 ? 0 : Math.PI), px! * s, py, pz! * s);
        P(M.stone, worldBox(1.35, 1.65, 1.6, 2), x, e + 0.85, -zf + 0.8); P(M.roofSlate, gable(1.95, 1.75, 0.65, 0.07).rotateY(Math.PI / 2), x, e + 1.63, -zf + 0.75); P(M.stone, pediment(1.4, 0.52, 0.12), x, e + 1.65, -zf + 0.06);
        P(c.pane, worldBox(0.72, 1.05, 0.05, 1), x, e + 0.85, -zf - 0.01); d(M.stone, [worldBox(0.95, 0.1, 0.18, 1).translate(0, 0.27, 0), worldBox(0.05, 1.05, 0.08, 1).translate(0, 0.85, 0), worldBox(0.72, 0.05, 0.08, 1).translate(0, 0.95, 0)], x * s, e, -s * (zf + 0.03));
      }
      for (const s of [-1, 1]) chimney(b, d, s * (W / 2 - 0.75), 0, H, e + 3.6, 0.8, 1.7);
      // porche à colonnes portant le balcon
      const by = H / bays(H, FLOOR), bw = 3.4;
      b(M.stone, [worldBox(bw, 0.22, 1.25, 2).translate(0, by - 0.02, -Z / 2 - 0.62), worldBox(bw - 0.3, 0.14, 1.1, 2).translate(0, by - 0.2, -Z / 2 - 0.55)]);
      for (const s of [-1, 1]) b(M.stone, turned([[0.24, 0], [0.24, 0.2], [0.17, 0.3], [0.14, by - 0.6], [0.24, by - 0.42], [0.24, by - 0.26]], 12), s * (bw / 2 - 0.3), 0, -Z / 2 - 0.95);
      const Q = (x: number, z: number) => v3(x, by + 0.09, z).applyAxisAngle(v3(0, 1, 0), yaw).add(v3(h.x, c.y, h.z));
      const zb = -Z / 2 - 1.18, xb = bw / 2 - 0.06;
      railing(c.D, c.D, Q(-xb, zb), Q(xb, zb), 0.95); for (const s of [-1, 1]) railing(c.D, c.D, Q(s * xb, zb), Q(s * xb, -Z / 2), 0.95);
      door(c, b, d, -Z / 2, { w: 1.3, awning: null }); wallLamp(c, d, -1.05, 2.2, -Z / 2); wallLamp(c, d, 1.05, 2.2, -Z / 2);
      for (const s of [-1, 1]) { d(M.stone, turned([[0.2, 0], [0.3, 0.45], [0.33, 0.5], [0.26, 0.5]], 10), s * 2.3, 0.07, -Z / 2 - 0.5); d(c.plant, lump(0.42, seed % 50 + s, 1.3), s * 2.3, 0.95, -Z / 2 - 0.5); }
      break;
    }
    case 'shack': {
      b(wall, facadeBox(W, H, Z, 2.3, 3, 4, seed));
      b(M.darkWood, [...[-1, 1].flatMap((s) => [-1, 1].map((t) => worldBox(0.16, H + 0.05, 0.16, 1.5).translate(s * W / 2, H / 2, t * Z / 2))), worldBox(W + 0.1, 0.14, 0.12, 1.5).translate(0, H, -Z / 2), worldBox(W + 0.1, 0.14, 0.12, 1.5).translate(0, H, Z / 2)]);
      // appentis de tôle : haut côté rue, joues de planches jusqu'au toit
      const rise = 0.9, tin = c.roofs.get('tin')!, L = Math.hypot(Z + 0.8, rise), a = Math.atan2(rise, Z + 0.8), rz = (z: number) => H + 0.06 + rise * (0.5 - z / (Z + 0.8));
      b(tin, worldBox(W + 0.7, 0.05, L, 3).rotateX(a), 0, H + 0.06 + rise / 2, 0);
      b(M.darkWood, worldBox(W, rz(-Z / 2) - H, 0.08, 1.5), 0, (rz(-Z / 2) + H) / 2 - 0.02, -Z / 2 + 0.04);
      for (const s of [-1, 1]) { const sh = new THREE.Shape(); sh.moveTo(-Z / 2, 0); sh.lineTo(Z / 2, 0); sh.lineTo(Z / 2, rz(-Z / 2) - H - 0.02); sh.lineTo(-Z / 2, Math.max(0.01, rz(Z / 2) - H - 0.02)); sh.closePath(); const g = new THREE.ExtrudeGeometry(sh, { depth: 0.08, bevelEnabled: false }).translate(0, 0, -0.04).rotateY(Math.PI / 2); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 1.5, uv.getY(i) / 1.5); b(M.darkWood, g, s * (W / 2 - 0.05), H, 0); }
      for (let k = 0; k < 3; k++) d(M.stone, lump(0.16, k + seed % 40, 0.6), (k - 1) * W * 0.3, rz(Z * 0.2 * (k - 1)) + 0.08, Z * 0.2 * (k - 1));
      const sx = W / 2 - 0.55, sz = Z / 4, sy = rz(sz);
      d(M.blackIron, [new THREE.CylinderGeometry(0.1, 0.1, 1.7, 8).translate(0, 0.65, 0), new THREE.CylinderGeometry(0.2, 0.24, 0.1, 8).translate(0, 0.05, 0), new THREE.ConeGeometry(0.24, 0.2, 8).translate(0, 1.68, 0), new THREE.CylinderGeometry(0.02, 0.02, 0.2, 4).translate(0, 1.55, 0)], sx, sy, sz);
      door(c, b, d, -Z / 2, { w: 0.9, h: 1.95, frame: M.darkWood, awning: tin });
      // étendoir à linge derrière la bicoque, sur ses propres poteaux
      if (seed % 3) {
        const z = Z / 2 + 0.8, x0 = W / 2 - 0.2;
        for (const s of [-1, 1]) d(M.darkWood, [worldBox(0.09, 2.5, 0.09, 1).translate(0, 1.25, 0), worldBox(0.09, 0.07, 0.6, 1).translate(0, 2.4, 0)], s * x0, 0, z);
        d(M.blackIron, bar(v3(-x0, 2.4, z), v3(x0, 2.4, z), 0.012, 4));
        const n = Math.floor((x0 * 2) / 0.9); for (let k = 0; k < n; k++) if ((seed >> k) % 3) d(k % 2 ? M.cloth : c.linen, hanging(0.6, 0.75 + (k % 3) * 0.15, k), -x0 + ((k + 0.5) / n) * x0 * 2, 2.4, z);
      }
      break;
    }
    case 'heap': {
      const r = Math.min(W, Z) / 2 - 0.5;
      // tas de charbon affaissé dans son enclos de planches
      b(M.coal, coalPile(r, seed));
      const rock: THREE.BufferGeometry[] = []; for (let k = 0; k < 26; k++) { const a = k * 2.4 + seed, q = r * (0.8 + 0.25 * Math.sin(k * 5)); rock.push(lump(0.1 + 0.07 * (k % 3), k, 0.8, 0.35, 0).translate(Math.cos(a) * q, 0.08, Math.sin(a) * q)); } d(M.coal, rock);
      const wallOf = (x0: number, z0: number, x1: number, z1: number) => { const A = v3(x0, 0, z0), E = v3(x1, 0, z1), n = Math.round(A.distanceTo(E) / 2); b(M.darkWood, [0.22, 0.62, 1.02].map((y) => beam(A.clone().setY(y), E.clone().setY(y), 0.08, 0.36, 1.5))); for (let i = 0; i <= n; i++) { const p = A.clone().lerp(E, i / n); b(M.rustIron, worldBox(0.16, 1.4, 0.16, 1), p.x, 0.7, p.z); } };
      wallOf(-W / 2 + 0.1, -Z / 2 + 0.6, -W / 2 + 0.1, Z / 2 - 0.1); wallOf(W / 2 - 0.1, -Z / 2 + 0.6, W / 2 - 0.1, Z / 2 - 0.1); wallOf(-W / 2 + 0.1, Z / 2 - 0.1, W / 2 - 0.1, Z / 2 - 0.1);
      const wb = local(c.D, h.x, c.y, h.z, yaw), o = (m: THREE.Material, g: THREE.BufferGeometry[]) => wb(m, g, 1.8, 0, -Z / 2 + 0.2, 0.5);
      o(M.rustIron, [frustum(0.5, 0.6, 0.8, 1.1, 0.36, 1).translate(0, 0.38, 0), new THREE.TorusGeometry(0.2, 0.035, 5, 14).rotateY(Math.PI / 2).translate(0, 0.23, -0.72), bar(v3(0, 0.23, -0.72), v3(0, 0.42, -0.3), 0.03)]);
      o(M.darkWood, [-1, 1].flatMap((s) => [bar(v3(s * 0.12, 0.25, -0.7), v3(s * 0.32, 0.55, 1.1), 0.03), bar(v3(s * 0.25, 0.42, 0.35), v3(s * 0.3, 0, 0.45), 0.03)])); o(M.coal, [lump(0.38, 3, 0.5, 0.25).translate(0, 0.74, 0)]);
      break;
    }
    case 'factory': {
      body(W, H, Z, 2);
      const e = cornice(b, d, W, H, Z, S.facade === 'brick' ? M.brick : trim), n = 3, sw = W / n, rise = 2.2;
      for (let k = 0; k < n; k++) {
        // redents : verrière verticale à gauche, pan de couverture à droite
        const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(sw, 0); s.lineTo(0, rise); s.closePath();
        const g = new THREE.ExtrudeGeometry(s, { depth: Z - 0.1, bevelEnabled: false }), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 2, uv.getY(i) / 2);
        const x = -W / 2 + k * sw, L = Math.hypot(sw, rise);
        b(plain, g, x, e, -Z / 2 + 0.05);
        b(roof, slab(L + 0.12, Z + 0.3, 0.07).rotateZ(-Math.atan2(rise, sw)), x + sw / 2 + 0.03, e + rise / 2 + 0.05, 0);
        b(c.pane, worldBox(0.05, rise - 0.5, Z - 0.7, 1), x - 0.02, e + rise / 2, 0);
        const m: THREE.BufferGeometry[] = [worldBox(0.1, 0.1, Z - 0.5, 1).translate(0, 0.25, 0), worldBox(0.1, 0.1, Z - 0.5, 1).translate(0, rise - 0.25, 0), worldBox(0.08, 0.05, Z - 0.6, 1).translate(0, rise / 2, 0)]; for (let i = 0; i <= 8; i++) m.push(worldBox(0.08, rise - 0.5, 0.05, 1).translate(0, rise / 2, (i / 8 - 0.5) * (Z - 0.7))); d(M.blackIron, m, x - 0.04, e, 0);
      }
      door(c, b, d, -Z / 2, { big: true, w: 2.7, h: 2.7 });
      downpipe(d, -W / 2, -Z / 2 + 0.4, e, -1);
      d(M.copper, tube([v3(W / 2 + 0.2, 0.1, -1), v3(W / 2 + 0.2, 4, -1), v3(W / 2 + 0.2, 4.6, -0.4), v3(W / 2 + 0.2, 4.6, 2), v3(W / 2 + 0.2, 5.2, 2.6), v3(W / 2 + 0.2, H, 2.6)], 0.13, 30, 8));
      sign = { y: 4.25, z: -Z / 2 - 0.12 };
      break;
    }
    case 'warehouse': {
      body(W, H, Z, 2);
      const e = cornice(b, d, W, H, Z, trim), rise = 2.3;
      // toit à deux pans, pignon sur rue, lanterneau d'aération
      b(roof, gable(Z + 0.7, W + 0.7, rise).rotateY(Math.PI / 2), 0, e, 0);
      for (const s of [-1, 1]) b(plain, pediment(W, rise - 0.12, 0.2), 0, e - 0.05, s * (Z / 2 - 0.1));
      b(M.darkWood, worldBox(1.3, 0.5, Z * 0.6, 1.5), 0, e + rise - 0.05, 0); b(roof, gable(Z * 0.6 + 0.3, 1.8, 0.45, 0.06).rotateY(Math.PI / 2), 0, e + rise + 0.2, 0);
      // œil-de-bœuf, potence et palan au-dessus de la porte
      b(c.pane, new THREE.CylinderGeometry(0.5, 0.5, 0.06, 20).rotateX(Math.PI / 2), 0, e + 0.75, -Z / 2 - 0.0); d(M.stone, new THREE.TorusGeometry(0.55, 0.09, 6, 22), 0, e + 0.75, -Z / 2 - 0.03);
      b(M.darkWood, [worldBox(0.24, 0.3, 2.6, 1.5).translate(0, e + 1.65, -Z / 2 - 0.9), beam(v3(0, e + 0.0, -Z / 2 - 0.02), v3(0, e + 1.55, -Z / 2 - 1.3), 0.14, 0.14).translate(0.0, 0, 0)]);
      d(M.iron, [new THREE.CylinderGeometry(0.17, 0.17, 0.12, 12).rotateZ(Math.PI / 2).translate(0, e + 1.3, -Z / 2 - 1.95), bar(v3(0, e + 1.5, -Z / 2 - 1.95), v3(0, e + 1.3, -Z / 2 - 1.95), 0.03), new THREE.TorusGeometry(0.11, 0.03, 5, 12, 4.4).translate(0, 4.4, -Z / 2 - 1.95)]);
      d(M.darkWood, [bar(v3(0.12, e + 1.3, -Z / 2 - 1.95), v3(0.02, 4.5, -Z / 2 - 1.95), 0.015, 4), bar(v3(-0.12, e + 1.3, -Z / 2 - 1.95), v3(-0.02, 4.5, -Z / 2 - 1.95), 0.015, 4)]);
      door(c, b, d, -Z / 2, { big: true, w: 2.7, h: 2.7 });
      downpipe(d, W / 2, -Z / 2 + 0.4, e, 1);
      sign = { y: 4.25, z: -Z / 2 - 0.12 };
      break;
    }
    case 'chapel': {
      body(W, H - 2, Z, 1);
      const hh = H - 2, e = cornice(b, d, W, hh, Z, M.stone), rise = 4.2;
      b(roof, gable(Z + 0.6, W + 0.8, rise).rotateY(Math.PI / 2), 0, e, 0);
      for (const s of [-1, 1]) b(plain, pediment(W, rise - 0.15, 0.3), 0, e - 0.05, s * (Z / 2 - 0.15));
      // contreforts à ressauts
      for (const s of [-1, 1]) for (const z of [-0.36, 0, 0.36]) { b(M.stone, [worldBox(0.55, hh * 0.45, 0.5, 2).translate(0, hh * 0.225, 0), worldBox(0.35, hh * 0.4, 0.5, 2).translate(-s * 0.1, hh * 0.6, 0)], s * (W / 2 + 0.2), 0, z * Z); d(M.stone, [frustum(0.65, 0.6, 0.35, 0.5, 0.25).translate(0, hh * 0.45, 0), frustum(0.45, 0.6, 0.1, 0.5, 0.3).translate(-s * 0.1, hh * 0.8, 0)], s * (W / 2 + 0.2), 0, z * Z); }
      // rosace
      const zf = -Z / 2;
      b(c.pane, new THREE.CylinderGeometry(0.95, 0.95, 0.06, 28).rotateX(Math.PI / 2), 0, e + 1.05, zf - 0.02); b(M.stone, new THREE.TorusGeometry(1.0, 0.14, 8, 28), 0, e + 1.05, zf - 0.05);
      const ro: THREE.BufferGeometry[] = [new THREE.TorusGeometry(0.3, 0.05, 6, 16)]; for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; ro.push(bar(v3(Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0), v3(Math.cos(a), Math.sin(a), 0), 0.035, 5)); } d(M.stone, ro, 0, e + 1.05, zf - 0.06);
      // clocher à cheval sur le faîtage : abat-son, cloche, flèche
      const cy = e + 2.4, cz = zf + 1.5;
      b(plain, [worldBox(2.1, 1.6, 2.1, 2).translate(0, 0.8, 0), ...[-1, 1].flatMap((s) => [-1, 1].map((t) => worldBox(0.4, 1.9, 0.4, 2).translate(s * 0.85, 2.5, t * 0.85)))], 0, cy, cz);
      b(M.stone, [worldBox(2.35, 0.16, 2.35, 2).translate(0, 1.6, 0), worldBox(2.45, 0.2, 2.45, 2).translate(0, 3.5, 0)], 0, cy, cz);
      d(M.brass, turned([[0.45, 0], [0.38, 0.12], [0.26, 0.55], [0.12, 0.7], [0, 0.74]], 14), 0, cy + 2.05, cz); d(M.darkWood, worldBox(1.8, 0.14, 0.14, 1), 0, cy + 2.9, cz);
      b(c.roofs.get(rk === 'tile' ? 'slate' : 'verdigris')!, frustum(2.6, 2.6, 0, 0, 3.4), 0, cy + 3.58, cz);
      d(M.brass, [turned([[0.05, 0], [0.12, 0.2], [0.04, 0.35], [0.03, 1.1]], 8), worldBox(0.55, 0.06, 0.06, 1).translate(0, 0.8, 0)], 0, cy + 6.85, cz);
      door(c, b, d, zf, { w: 1.4, h: 2.4, awning: null });
      sign = { y: 3.62, z: zf - 0.1 };
      break;
    }
    default: {
      const shop = h.kind === 'tavern' || h.kind === 'office' || (seed % 6 === 0 && W > 6);
      body(W, H, Z, shop ? 9 : 0.9);
      const e = cornice(b, d, W, H, Z, S.facade === 'brick' && seed % 2 ? M.brick : trim);
      const o = 0.7, X0 = W + o, Z0 = Z + o, rise = 2.8 * S.roofPitch * (0.85 + (seed % 7) * 0.05);
      const gab = seed % 3 === 0;
      let run: number;
      if (gab) {
        // pignons latéraux
        b(roof, gable(X0, Z0, rise), 0, e, 0); for (const s of [-1, 1]) b(plain, pediment(Z, rise * (Z / Z0), 0.2).rotateY(Math.PI / 2), s * (W / 2 - 0.1), e - 0.05, 0);
        run = Z0 / 2; d(M.copper, worldBox(X0 + 0.05, 0.1, 0.24, 1), 0, e + rise + 0.02, 0);
        for (const s of [-1, 1]) { b(c.pane, new THREE.CylinderGeometry(0.32, 0.32, 0.05, 14).rotateZ(Math.PI / 2), s * (W / 2 + 0.01), e + rise * 0.38, 0); d(M.stone, new THREE.TorusGeometry(0.36, 0.06, 5, 16).rotateY(Math.PI / 2), s * (W / 2 + 0.02), e + rise * 0.38, 0); }
      } else {
        const along = X0 >= Z0, ridge = Math.abs(X0 - Z0) + Math.min(X0, Z0) * 0.3;
        b(roof, frustum(X0, Z0, along ? ridge : 0, along ? 0 : ridge, rise), 0, e, 0);
        run = along ? Z0 / 2 : (Z0 - ridge) / 2;
        const A = along ? v3(ridge / 2, e + rise, 0) : v3(0, e + rise, ridge / 2), N = A.clone().multiply(v3(-1, 1, -1));
        d(M.copper, beam(A, N, 0.2, 0.1)); for (const p of [A, N]) d(M.copper, turned([[0.1, 0], [0.05, 0.2], [0.11, 0.35], [0, 0.75]], 7), p.x, p.y, p.z);
        // arêtiers
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) d(M.copper, beam(v3(sx * X0 / 2, e + 0.02, sz * Z0 / 2), along ? v3(sx * ridge / 2, e + rise + 0.02, 0) : v3(0, e + rise + 0.02, sz * ridge / 2), 0.13, 0.07));
      }
      for (const s of seed % 2 ? [-1, 1] : [1]) chimney(b, d, s * W * 0.3, Z * 0.2, H, e + rise + 0.55 + (seed % 3) * 0.2);
      const nd = W > 6.5 ? [-W * 0.2, W * 0.2] : [0];
      if (seed % 4 !== 1 && (gab || X0 >= Z0)) for (const x of nd) dormer(c, b, d, x, e, Z0 / 2, rise, run, plain, roof);
      // gouttière de façade et descente
      d(M.copper, bar(v3(-X0 / 2, e - 0.02, -Z0 / 2 - 0.03), v3(X0 / 2, e - 0.02, -Z0 / 2 - 0.03), 0.07, 6));
      downpipe(d, (seed % 2 ? 1 : -1) * W / 2, -Z / 2 + 0.35, e, seed % 2 ? 1 : -1);
      if (shop) {
        // devanture : boiseries, vitrines, bandeau d'enseigne et store
        const zf = -Z / 2, sw = W - 0.7, g: THREE.BufferGeometry[] = [], top = 2.75;
        b(M.darkWood, [worldBox(sw, 0.6, 0.18, 1.5).translate(0, 0.45, zf - 0.06), worldBox(sw + 0.2, 0.55, 0.26, 1.5).translate(0, top + 0.27, zf - 0.09), worldBox(sw + 0.4, 0.1, 0.42, 1.5).translate(0, top + 0.58, zf - 0.15)]);
        b(c.pane, worldBox(sw - 0.1, top - 0.7, 0.05, 1), 0, (top + 0.7) / 2, zf - 0.03);
        for (const s of [-1, 1]) { const x0 = 0.85, x1 = sw / 2, n = Math.max(2, Math.round((x1 - x0) / 0.8)); for (let i = 0; i <= n; i++) g.push(worldBox(i === 0 || i === n ? 0.16 : 0.06, top, 0.16, 1.5).translate(s * (x0 + ((x1 - x0) * i) / n), top / 2, zf - 0.09)); g.push(worldBox(x1 - x0, 0.06, 0.12, 1).translate(s * (x0 + x1) / 2, 2.1, zf - 0.08)); }
        b(M.darkWood, g);
        door(c, b, d, zf - 0.08, { awning: null, frame: M.darkWood, h: 2.05 });
        for (const s of [-1, 1]) wallLamp(c, d, s * (W / 2 - 0.25), 2.5, zf - 0.08);
        if (h.kind === 'tavern') { const br = barrel(0.32, 0.85); d(M.darkWood, br.wood, W / 2 - 0.6, 0.07, zf - 0.65); d(M.blackIron, br.hoops, W / 2 - 0.6, 0.07, zf - 0.65); d(M.darkWood, [worldBox(1.5, 0.07, 0.38, 1).translate(0, 0.45, 0), worldBox(0.08, 0.42, 0.34, 1).translate(-0.6, 0.21, 0), worldBox(0.08, 0.42, 0.34, 1).translate(0.6, 0.21, 0)], -W / 2 + 1.1, 0.07, zf - 0.6); }
        sign = { y: top + 0.27, z: zf - 0.24 };
      } else {
        door(c, b, d, -Z / 2, { frame: trim, awning: seed % 3 === 1 ? null : roof });
        if (seed % 2) wallLamp(c, d, 0.95, 2.1, -Z / 2);
        // balcon de fer à l'étage
        if (seed % 5 === 0 && H > 5.5) {
          const by = H / bays(H, FLOOR) + 0.12, bw = Math.min(W - 1.2, 3.6), Q = (x: number, z: number) => v3(x, by + 0.07, z).applyAxisAngle(v3(0, 1, 0), yaw).add(v3(h.x, c.y, h.z)), z = -Z / 2 - 0.95;
          b(M.stone, worldBox(bw, 0.14, 1, 2), 0, by, -Z / 2 - 0.5); for (const s of [-1, 1]) d(M.blackIron, tube([v3(s * (bw / 2 - 0.3), by - 0.7, -Z / 2), v3(s * (bw / 2 - 0.3), by - 0.55, -Z / 2 - 0.35), v3(s * (bw / 2 - 0.3), by - 0.08, -Z / 2 - 0.85)], 0.045, 8, 5));
          railing(c.D, c.D, Q(-bw / 2 + 0.05, z), Q(bw / 2 - 0.05, z), 0.95); for (const s of [-1, 1]) railing(c.D, c.D, Q(s * (bw / 2 - 0.05), z), Q(s * (bw / 2 - 0.05), -Z / 2), 0.95, false);
        }
      }
    }
  }

  const text = signFor(h.kind, c.cityId);
  if (text && sign) {
    const g = new THREE.Group(), w = 2.5;
    g.add(new THREE.Mesh(new THREE.BoxGeometry(w + 0.12, 0.62, 0.06), M.darkWood));
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.5), signMat(text)); p.position.z = 0.035; g.add(p);
    const q = v3(0, sign.y, sign.z).applyAxisAngle(v3(0, 1, 0), yaw);
    g.position.set(h.x + q.x, c.y + q.y, h.z + q.z); g.rotation.y = yaw + Math.PI; c.group.add(g);
  }
}

/** Tas de charbon : cône d'éboulis à facettes, semé de gaillettes. */
function coalPile(r: number, seed: number): THREE.BufferGeometry[] {
  const g = new THREE.ConeGeometry(r, r * 0.72, 26, 9, true), p = g.attributes.position, h = r * 0.72;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), y = p.getY(i) + h / 2, q = Math.sin(x * 9.1 + seed) * Math.cos(z * 8.3 + seed) + Math.sin(x * 2.1 + z * 1.7 + seed);
    p.setXYZ(i, x * (1 + 0.05 * q), Math.max(0, y * (y > h * 0.8 ? 0.93 : 1) + (y > 0.05 ? 0.09 * q : 0)), z * (1 + 0.05 * q));
  }
  const f = g.toNonIndexed(); f.computeVertexNormals();
  const out = [f];
  for (let k = 0; k < 90; k++) { const a = k * 2.399 + seed, t = Math.sqrt((k + 0.5) / 90), q = lump(0.1 + 0.05 * (k % 4), k, 0.8, 0.35, 0); out.push(q.translate(Math.cos(a) * t * r * 0.97, h * (1 - t) * 0.96 + 0.05, Math.sin(a) * t * r * 0.97)); }
  return out;
}
const signMats = new Map<string, THREE.MeshStandardMaterial>();
function signMat(t: string) {
  let m = signMats.get(t);
  if (!m) signMats.set(t, (m = new THREE.MeshStandardMaterial({ map: plaqueTexture(t, '#9a6a32', '#1d1408'), roughness: 0.55, metalness: 0.3 })));
  return m;
}
/** Dalle de couverture : longueur selon x (pente), largeur selon z, motif dans le sens de la pente. */
function slab(l: number, w: number, t: number): THREE.BufferGeometry {
  const g = worldBox(l, t, w, 3), p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getZ(i) / 3, -p.getX(i) / 3);
  return g;
}
/** Linge pendu par le haut (y=0), qui ondule un peu. */
export function hanging(w: number, h: number, k: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h, 5, 4).translate(0, -h / 2, 0), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, 0.09 * (-p.getY(i) / h) * Math.sin(p.getX(i) * 9 + k * 2));
  g.computeVertexNormals();
  return g;
}
