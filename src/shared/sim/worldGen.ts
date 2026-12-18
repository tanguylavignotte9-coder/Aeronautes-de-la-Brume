import { Rng } from '../rng';
import { type AABB, type Vec3, forwardOf, rightOf, yawFromDir, vadd, vscale, v3 } from '../math';
import { WORLD_SEED } from '../constants';

/**
 * Monde statique, généré de façon déterministe à partir d'une graine :
 * serveur et clients obtiennent exactement la même géométrie sans la transmettre.
 */
export type HouseKind = 'house' | 'tavern' | 'office' | 'warehouse' | 'chapel' | 'factory' | 'gasometer';

export interface HouseDef { x: number; z: number; w: number; d: number; h: number; kind: HouseKind; door: Vec3; doorYaw: number; seed: number }
export interface TowerDef { x: number; z: number; w: number; d: number; top: number; bottom: number; seed: number; ruined: boolean }
export interface PierDef {
  root: Vec3;          // point d'ancrage au bord du quai (niveau du pont)
  dir: Vec3;           // direction vers l'extérieur
  yaw: number;
  length: number;
  width: number;
  /** Numéro affiché (QUAI n). */
  number: number;
  berth: { pos: Vec3; yaw: number };
  coalChute: Vec3;
  waterPipe: Vec3;
  /** Pompe à gaz des brûleurs. */
  gasPump: Vec3;
}
/** Quai : grande jetée le long d'un côté de la ville, d'où partent les pontons. */
export interface PortDef {
  /** Milieu du bord de la ville côté port (niveau des rues). */
  root: Vec3;
  dir: Vec3;
  yaw: number;
  /** Demi-longueur (latérale) et profondeur de la jetée. */
  halfLen: number;
  depth: number;
}
/** Comptoir d'une société dans la halle aux marchandises. */
export interface StallDef {
  company: string;
  trade: string;
  produces: string[];
  /** Centre du comptoir (au sol), orientation (face vers le port). */
  counter: Vec3;
  yaw: number;
  width: number;
}
/** Emplacement de caisse de la halle (stall = -1 : réception des livraisons). */
export interface HubSlot { pos: Vec3; yaw: number; stall: number }
export interface HubDef {
  /** Centre du sol de la halle. */
  center: Vec3;
  yaw: number;
  halfLen: number;
  depth: number;
  stalls: StallDef[];
  reception: Vec3;
  slots: HubSlot[];
}
export interface CityDef {
  id: string;
  name: string;
  center: Vec3;     // y = niveau des rues
  half: number;     // demi-taille de la plateforme
  cell: number;
  houses: HouseDef[];
  /** Le pied (ancien gratte-ciel) puis flèches et clocher au-dessus de la ville. */
  towers: TowerDef[];
  foot: TowerDef;
  port: PortDef;
  hub: HubDef;
  piers: PierDef[];
  lamps: Vec3[];
  /** Sommets des cheminées d'usine (fumée). */
  stacks: Vec3[];
  coalPrice: number;
  hasClock: boolean;
}

export interface WorldDef {
  seed: number;
  cities: CityDef[];
  ruins: TowerDef[];
  /** Boîtes solides (pour les collisions des dirigeables). */
  obstacles: AABB[];
}

const CITY_SPECS = [
  {
    id: 'cuivre', name: 'Haute-Cuivre', x: 0, z: 0, y: 70, coal: 0.18, clock: true,
    companies: [
      { company: 'Fonderies Vasseur & Fils', trade: 'Fonderie', produces: ['Pièces mécaniques', 'Rivets', 'Engrenages'] },
      { company: 'Tuyauteries Grandmaison', trade: 'Chaudronnerie', produces: ['Tuyauterie', 'Vannes en laiton'] },
      { company: 'Horlogerie Delorme', trade: 'Horlogerie', produces: ['Mouvements d\'horlogerie', 'Manomètres'] },
    ],
  },
  {
    id: 'vigie', name: 'La Vigie', x: 1350, z: -950, y: 95, coal: 0.26, clock: false,
    companies: [
      { company: 'Coopérative des Serres', trade: 'Vivres', produces: ['Vivres', 'Conserves', 'Semences'] },
      { company: 'Filatures du Belvédère', trade: 'Filature', produces: ['Tissus', 'Toile d\'enveloppe'] },
      { company: 'Lampisterie Aubert', trade: 'Lampisterie', produces: ['Lampes', 'Mèches et huile'] },
    ],
  },
  {
    id: 'cendres', name: 'Port-des-Cendres', x: -1150, z: -1450, y: 55, coal: 0.12, clock: false,
    companies: [
      { company: 'Houillères de la Cendre', trade: 'Houillère', produces: ['Charbon fin', 'Coke'] },
      { company: 'Ferrailleurs Réunis', trade: 'Ferraille', produces: ['Ferraille', 'Tôles'] },
      { company: 'Verrerie Mazet', trade: 'Verrerie', produces: ['Verre', 'Bonbonnes'] },
    ],
  },
] as const;

/** Dimensions communes. */
export const CITY_CELLS = 9;
export const PORT_DEPTH = 26;
export const PORT_HALF = 80;
export const HUB_DEPTH = 13;
export const PIER_LENGTH = 34;
export const PIER_SPACING = 22;
export const FOOT_HALF = 22;

export function generateWorld(seed = WORLD_SEED): WorldDef {
  const rng = new Rng(seed);
  const cities: CityDef[] = CITY_SPECS.map((s) => generateCity(rng, s));
  const ruins: TowerDef[] = [];
  let tries = 0;
  while (ruins.length < 160 && tries++ < 4000) {
    const x = rng.range(-2600, 2800), z = rng.range(-2800, 1400);
    if (cities.some((c) => Math.hypot(c.center.x - x, c.center.z - z) < c.half + 170)) continue;
    const w = rng.range(14, 34), d = rng.range(14, 34);
    const tall = rng.chance(0.35);
    ruins.push({ x, z, w, d, top: tall ? rng.range(15, 80) : rng.range(-30, 12), bottom: -260, seed: rng.int(0, 1e9), ruined: true });
  }
  const obstacles: AABB[] = [];
  const towerBox = (t: TowerDef): AABB => ({ min: v3(t.x - t.w / 2, t.bottom, t.z - t.d / 2), max: v3(t.x + t.w / 2, t.top, t.z + t.d / 2) });
  for (const r of ruins) if (r.top > -20) obstacles.push(towerBox(r));
  for (const c of cities) {
    // plateforme et sa charpente en encorbellement (on ne passe pas dessous)
    obstacles.push({ min: v3(c.center.x - c.half, c.center.y - 40, c.center.z - c.half), max: v3(c.center.x + c.half, c.center.y, c.center.z + c.half) });
    obstacles.push(towerBox(c.foot));
    for (const t of c.towers) obstacles.push(towerBox(t));
    for (const h of c.houses) obstacles.push({ min: v3(h.x - h.w / 2, c.center.y, h.z - h.d / 2), max: v3(h.x + h.w / 2, c.center.y + h.h + 3, h.z + h.d / 2) });
    for (const st of c.stacks) obstacles.push({ min: v3(st.x - 1.2, c.center.y, st.z - 1.2), max: v3(st.x + 1.2, st.y, st.z + 1.2) });
    obstacles.push(rectAABB(c.port.root, c.port.yaw, 0, c.port.depth, c.port.halfLen, c.center.y - 30, c.center.y));
    obstacles.push(rectAABB(c.port.root, c.port.yaw, 0, HUB_DEPTH, c.hub.halfLen + 1, c.center.y, c.center.y + 14));
    for (const p of c.piers) obstacles.push(pierAABB(p, c.center.y));
  }
  return { seed, cities, ruins, obstacles };
}

/** Boîte englobante d'un rectangle (along 0..depth vers l'extérieur, ±half latéral). */
export function rectAABB(root: Vec3, yaw: number, a0: number, a1: number, half: number, y0: number, y1: number): AABB {
  const f = forwardOf(yaw), r = rightOf(yaw);
  const xs: number[] = [], zs: number[] = [];
  for (const a of [a0, a1]) for (const l of [-half, half]) { xs.push(root.x + f.x * a + r.x * l); zs.push(root.z + f.z * a + r.z * l); }
  return { min: v3(Math.min(...xs), y0, Math.min(...zs)), max: v3(Math.max(...xs), y1, Math.max(...zs)) };
}

export function pierAABB(p: PierDef, y: number): AABB {
  const a = p.root, b = vadd(p.root, vscale(p.dir, p.length));
  const r = rightOf(p.yaw);
  const hw = p.width / 2;
  const xs = [a.x + r.x * hw, a.x - r.x * hw, b.x + r.x * hw, b.x - r.x * hw];
  const zs = [a.z + r.z * hw, a.z - r.z * hw, b.z + r.z * hw, b.z - r.z * hw];
  return { min: v3(Math.min(...xs), y - 1.2, Math.min(...zs)), max: v3(Math.max(...xs), y, Math.max(...zs)) };
}

function generateCity(rng: Rng, s: (typeof CITY_SPECS)[number]): CityDef {
  const cell = 12, n = CITY_CELLS, half = (cell * n) / 2;
  const center = v3(s.x, s.y, s.z);
  const mid = Math.floor(n / 2);

  // côté du port
  const sides = [v3(1, 0, 0), v3(0, 0, -1), v3(-1, 0, 0), v3(0, 0, 1)];
  const portDir = sides[rng.int(0, 3)];
  const portYaw = yawFromDir(portDir);
  const portRight = rightOf(portYaw);
  const portRoot = vadd(center, vscale(portDir, half));
  const port: PortDef = { root: portRoot, dir: portDir, yaw: portYaw, halfLen: PORT_HALF, depth: PORT_DEPTH };
  /** Point sur le quai : along (vers l'extérieur depuis le bord de la ville), lateral. */
  const onPort = (along: number, lateral: number, y = 0) => {
    const p = vadd(vadd(portRoot, vscale(portDir, along)), vscale(portRight, lateral));
    p.y = center.y + y;
    return p;
  };

  const houses: HouseDef[] = [];
  const special: HouseKind[] = ['tavern', 'office', 'warehouse', 'chapel', 'factory', 'factory', 'gasometer'];
  const stacks: Vec3[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      // place centrale dégagée
      if (Math.abs(i - mid) <= 1 && Math.abs(j - mid) <= 1) continue;
      if (rng.chance(0.14)) continue;
      const cx = center.x - half + (i + 0.5) * cell;
      const cz = center.z - half + (j + 0.5) * cell;
      const kind: HouseKind = special.length && rng.chance(0.2) ? special.shift()! : 'house';
      const big = kind === 'warehouse' || kind === 'factory' || kind === 'gasometer';
      const w = big ? 9.5 : rng.range(5.5, 8);
      const d = big ? 9.5 : rng.range(5.5, 8);
      const h = kind === 'chapel' ? 11 : kind === 'factory' ? 7.5 : kind === 'gasometer' ? 10 : kind === 'warehouse' ? 6 : rng.range(5, 10);
      // porte orientée vers la rue la plus proche du centre
      const toC = { x: center.x - cx, z: center.z - cz };
      let door: Vec3, doorYaw: number;
      if (Math.abs(toC.x) > Math.abs(toC.z)) {
        const sx = Math.sign(toC.x) || 1;
        door = v3(cx + sx * (w / 2 + 0.3), center.y, cz);
        doorYaw = yawFromDir(v3(sx, 0, 0));
      } else {
        const sz = Math.sign(toC.z) || 1;
        door = v3(cx, center.y, cz + sz * (d / 2 + 0.3));
        doorYaw = yawFromDir(v3(0, 0, sz));
      }
      houses.push({ x: cx, z: cz, w, d, h, kind, door, doorYaw, seed: rng.int(0, 1e9) });
    }
  }
  for (const k of special) {
    // garantir la présence des bâtiments clés
    const hIdx = houses.findIndex((h) => h.kind === 'house');
    if (hIdx >= 0) {
      const hh = houses[hIdx];
      hh.kind = k;
      if (k === 'factory' || k === 'gasometer' || k === 'warehouse') { hh.w = hh.d = 9.5; hh.h = k === 'factory' ? 7.5 : k === 'gasometer' ? 10 : 6; }
    }
  }
  for (const h of houses) if (h.kind === 'factory') stacks.push(v3(h.x + h.w * 0.3, center.y + 22, h.z + h.d * 0.3));

  // le pied : l'ancien gratte-ciel qui porte la ville, et les flèches au-dessus
  const foot: TowerDef = { x: center.x, z: center.z, w: FOOT_HALF * 2, d: FOOT_HALF * 2, top: center.y - 7, bottom: -300, seed: rng.int(0, 1e9), ruined: false };
  const towers: TowerDef[] = [];
  const spireCount = rng.int(1, 2);
  for (let k = 0; k < spireCount; k++) {
    let corner = rng.int(0, 3);
    let sx = corner & 1 ? 1 : -1, sz = corner & 2 ? 1 : -1;
    // pas de flèche du côté du port
    if (sx * portDir.x + sz * portDir.z > 0.5) { corner ^= 3; sx = -sx; sz = -sz; }
    towers.push({ x: center.x + sx * (half - 5), z: center.z + sz * (half - 5), w: 7, d: 7, top: center.y + rng.range(24, 40), bottom: center.y, seed: rng.int(0, 1e9), ruined: false });
    // libérer la case
    for (let i = houses.length - 1; i >= 0; i--) if (Math.abs(houses[i].x - (center.x + sx * (half - 5))) < 6 && Math.abs(houses[i].z - (center.z + sz * (half - 5))) < 6) houses.splice(i, 1);
  }
  if (s.clock) towers.push({ x: center.x, z: center.z - 3, w: 4, d: 4, top: center.y + 20, bottom: center.y, seed: 7, ruined: false });

  // halle aux marchandises : trois comptoirs de sociétés et la réception des livraisons
  const unit = 18;
  const units = [-1.5, -0.5, 0.5, 1.5].map((k) => k * unit);
  const receptionLat = units[2];
  const stalls: StallDef[] = [];
  const slots: HubSlot[] = [];
  const stallLats = [units[0], units[1], units[3]];
  s.companies.forEach((co, k) => {
    const lat = stallLats[k];
    stalls.push({ company: co.company, trade: co.trade, produces: [...co.produces], counter: onPort(2.6, lat), yaw: portYaw, width: 8 });
    for (const dl of [-4.5, -1.5, 1.5, 4.5]) slots.push({ pos: onPort(6.8, lat + dl), yaw: portYaw, stall: k });
  });
  for (const row of [6.2, 8.6]) for (const dl of [-3.6, -1.2, 1.2, 3.6]) slots.push({ pos: onPort(row, receptionLat + dl), yaw: portYaw, stall: -1 });
  const hub: HubDef = { center: onPort(HUB_DEPTH / 2, 0), yaw: portYaw, halfLen: unit * 2, depth: HUB_DEPTH, stalls, reception: onPort(2.6, receptionLat), slots };

  // pontons, perpendiculaires au quai
  const piers: PierDef[] = [];
  const lats = [-3, -2, -1, 0, 1, 2, 3].map((k) => k * PIER_SPACING);
  const order = [0, -1, 1, -2, 2, -3, 3].map((k) => k * PIER_SPACING);
  for (const lateral of order) {
    const root = onPort(PORT_DEPTH, lateral);
    const length = PIER_LENGTH, width = 4;
    const at = (along: number, side: number, y = 0) => {
      const p = vadd(vadd(root, vscale(portDir, along)), vscale(portRight, side));
      p.y = center.y + y;
      return p;
    };
    piers.push({
      root, dir: portDir, yaw: portYaw, length, width, number: lats.indexOf(lateral) + 1,
      berth: { pos: at(19, width / 2 + SHIP_HALF_WIDTH + 0.25), yaw: portYaw },
      coalChute: at(12, 1.5, 1.0),
      waterPipe: at(10, 1.5, 1.0),
      gasPump: at(8, 1.5, 1.0),
    });
  }

  const lamps: Vec3[] = [];
  for (let i = 0; i <= n; i += 3) for (let j = 0; j <= n; j += 3) {
    lamps.push(v3(center.x - half + i * cell + 0.6, center.y, center.z - half + j * cell + 0.6));
  }
  for (let l = -PORT_HALF + 11; l < PORT_HALF; l += PIER_SPACING) lamps.push(onPort(PORT_DEPTH - 0.8, l));
  for (const p of piers) for (const along of [16, 32]) {
    const q = vadd(vadd(p.root, vscale(p.dir, along)), vscale(rightOf(p.yaw), -1.85));
    q.y = center.y;
    lamps.push(q);
  }

  return { id: s.id, name: s.name, center, half, cell, houses, towers, foot, port, hub, piers, lamps, stacks, coalPrice: s.coal, hasClock: s.clock };
}

const SHIP_HALF_WIDTH = 3.3;

/** Points de la grille de rues (intersections) d'une ville. */
export function streetNode(c: CityDef, i: number, j: number): Vec3 {
  return v3(c.center.x - c.half + i * c.cell, c.center.y, c.center.z - c.half + j * c.cell);
}

export { forwardOf };
