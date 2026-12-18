import { Rng } from '../rng';
import { type AABB, type Vec3, forwardOf, rightOf, yawFromDir, vadd, vscale, v3 } from '../math';
import { WORLD_SEED } from '../constants';

/**
 * Monde statique, généré de façon déterministe à partir d'une graine :
 * serveur et clients obtiennent exactement la même géométrie sans la transmettre.
 */
export type HouseKind =
  | 'house' | 'tavern' | 'office' | 'warehouse' | 'chapel' | 'factory' | 'gasometer'
  | 'greenhouse' | 'windmill' | 'waterTower' | 'cistern' | 'tank' | 'testStand' | 'dome' | 'mansion' | 'shack' | 'heap';
/** Logements (les habitants y dorment). */
export const isHome = (k: HouseKind) => k === 'house' || k === 'shack' || k === 'mansion';
/** Dimensions fixes de certains bâtiments (w, d, h) et hauteur de ce qui dépasse du toit. */
const KIND_DIMS: Partial<Record<HouseKind, { w: number; d: number; h: number; over?: number }>> = {
  warehouse: { w: 9.5, d: 9.5, h: 6 }, factory: { w: 9.5, d: 9.5, h: 7.5, over: 3 }, gasometer: { w: 9.5, d: 9.5, h: 10, over: 2 },
  greenhouse: { w: 9, d: 7, h: 3.6, over: 2.5 }, windmill: { w: 5, d: 5, h: 13, over: 7 }, waterTower: { w: 6, d: 6, h: 15, over: 2 },
  cistern: { w: 9, d: 9, h: 6, over: 1 }, tank: { w: 8, d: 8, h: 8, over: 1 }, testStand: { w: 9, d: 7, h: 11, over: 1 },
  dome: { w: 10, d: 10, h: 9, over: 7 }, mansion: { w: 10, d: 9, h: 11, over: 3 }, chapel: { w: 7, d: 9, h: 11, over: 7 }, heap: { w: 9, d: 9, h: 3.5 },
};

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
  /** Feu de signalisation (phare) au sommet du point le plus haut, et son rythme (nombre d'éclats). */
  beacon: Vec3;
  beaconFlashes: number;
  /** Tour d'ancrage des haubans (Les Haubans) : ruine voisine reliée à la plateforme. */
  anchor?: TowerDef;
  /** Cale sèche suspendue sous un bord de la plateforme (chantier aéronaval). */
  drydock?: { pos: Vec3; yaw: number; length: number };
}

export interface WorldDef {
  seed: number;
  cities: CityDef[];
  ruins: TowerDef[];
  /** Boîtes solides (pour les collisions des dirigeables). */
  obstacles: AABB[];
  /** Index spatial des obstacles (cases de GRID_SIZE m) : clé "i,j" -> indices dans obstacles. */
  grid: Record<string, number[]>;
}

export const GRID_SIZE = 250;
/** Indices des obstacles dont la case touche le disque (x, z, r). */
export function obstaclesNear(def: WorldDef, x: number, z: number, r: number): number[] {
  const out: number[] = [];
  const i0 = Math.floor((x - r) / GRID_SIZE), i1 = Math.floor((x + r) / GRID_SIZE);
  const j0 = Math.floor((z - r) / GRID_SIZE), j1 = Math.floor((z + r) / GRID_SIZE);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const l = def.grid[`${i},${j}`];
    if (l) for (const k of l) if (!out.includes(k)) out.push(k);
  }
  return out;
}

interface Company { company: string; trade: string; produces: string[] }
interface CitySpec {
  id: string; name: string; x: number; z: number; y: number; coal: number; clock?: boolean;
  /** Taille de la grille (cases de 12 m), nombre de pontons, probabilité qu'une case soit vide. */
  cells: number; piers: number; empty: number;
  /** Maisons : largeur et hauteur min/max. */
  size: [number, number]; height: [number, number];
  specials: HouseKind[];
  spires: [number, number];
  beacon: number;
  companies: Company[];
  haubans?: boolean;
}

/** Les dix villes : chacune son altitude, son tissu urbain, ses bâtiments et ses sociétés. */
const CITY_SPECS: CitySpec[] = [
  {
    id: 'cuivre', name: 'Haute-Cuivre', x: 0, z: 0, y: 70, coal: 0.18, clock: true, cells: 9, piers: 7, empty: 0.14,
    size: [5.5, 8], height: [5, 10], spires: [1, 2], beacon: 2,
    specials: ['tavern', 'office', 'warehouse', 'chapel', 'factory', 'factory', 'gasometer'],
    companies: [
      { company: 'Fonderies Vasseur & Fils', trade: 'Fonderie', produces: ['Pièces mécaniques', 'Rivets', 'Engrenages'] },
      { company: 'Tuyauteries Grandmaison', trade: 'Chaudronnerie', produces: ['Tuyauterie', 'Vannes en laiton'] },
      { company: 'Horlogerie Delorme', trade: 'Horlogerie', produces: ['Mouvements d\'horlogerie', 'Manomètres'] },
    ],
  },
  {
    id: 'vigie', name: 'La Vigie', x: 3200, z: -2600, y: 105, coal: 0.26, cells: 8, piers: 5, empty: 0.22,
    size: [5, 7.5], height: [4, 7], spires: [1, 1], beacon: 1,
    specials: ['tavern', 'office', 'chapel', 'warehouse', 'greenhouse', 'greenhouse', 'greenhouse', 'greenhouse', 'windmill', 'windmill', 'windmill'],
    companies: [
      { company: 'Coopérative des Serres', trade: 'Vivres', produces: ['Vivres', 'Conserves', 'Semences'] },
      { company: 'Filatures du Belvédère', trade: 'Filature', produces: ['Tissus', 'Laine cardée'] },
      { company: 'Lampisterie Aubert', trade: 'Lampisterie', produces: ['Lampes', 'Mèches et huile'] },
    ],
  },
  {
    id: 'cendres', name: 'Port-des-Cendres', x: -3100, z: -3400, y: 50, coal: 0.12, cells: 9, piers: 8, empty: 0.1,
    size: [5.5, 8], height: [4, 8], spires: [0, 1], beacon: 3,
    specials: ['tavern', 'office', 'factory', 'factory', 'factory', 'gasometer', 'warehouse', 'warehouse', 'heap', 'heap'],
    companies: [
      { company: 'Houillères de la Cendre', trade: 'Houillère', produces: ['Charbon fin', 'Coke'] },
      { company: 'Ferrailleurs Réunis', trade: 'Ferraille', produces: ['Ferraille', 'Tôles'] },
      { company: 'Verrerie Mazet', trade: 'Verrerie', produces: ['Verre', 'Bonbonnes'] },
    ],
  },
  {
    id: 'ondine', name: 'Sainte-Ondine', x: -6200, z: 1800, y: 60, coal: 0.2, cells: 8, piers: 6, empty: 0.16,
    size: [5.5, 8], height: [5, 9], spires: [1, 1], beacon: 4,
    specials: ['tavern', 'office', 'chapel', 'waterTower', 'waterTower', 'waterTower', 'cistern', 'cistern', 'warehouse'],
    companies: [
      { company: 'Distillerie des Brumes', trade: 'Eau', produces: ['Eau potable', 'Eau distillée'] },
      { company: 'Pompes Lefèvre', trade: 'Robinetterie', produces: ['Pompes', 'Robinets'] },
      { company: 'Blanchisserie de l\'Ondine', trade: 'Blanchisserie', produces: ['Linge', 'Savon'] },
    ],
  },
  {
    id: 'haubans', name: 'Les Haubans', x: 5400, z: 3600, y: 80, coal: 0.21, cells: 8, piers: 7, empty: 0.14,
    size: [5, 7.5], height: [4, 8], spires: [0, 1], beacon: 5, haubans: true,
    specials: ['tavern', 'office', 'warehouse', 'warehouse', 'warehouse', 'factory', 'chapel'],
    companies: [
      { company: 'Chantiers Aéronavals Morel', trade: 'Chantier', produces: ['Membrures', 'Nacelles'] },
      { company: 'Corderie du Pont', trade: 'Corderie', produces: ['Cordages', 'Haubans'] },
      { company: 'Voilerie Lemaître', trade: 'Voilerie', produces: ['Toile d\'enveloppe', 'Bâches'] },
    ],
  },
  {
    id: 'vitriol', name: 'Saint-Vitriol', x: -1500, z: 6200, y: 65, coal: 0.19, cells: 8, piers: 6, empty: 0.14,
    size: [5.5, 8], height: [5, 9], spires: [1, 1], beacon: 1,
    specials: ['tavern', 'office', 'chapel', 'tank', 'tank', 'tank', 'tank', 'factory', 'factory'],
    companies: [
      { company: 'Laboratoires Vitriol & Cie', trade: 'Chimie', produces: ['Acides', 'Sels'] },
      { company: 'Pharmacie Centrale Arnaud', trade: 'Pharmacie', produces: ['Remèdes', 'Masques filtrants'] },
      { company: 'Teintureries Roux', trade: 'Teinturerie', produces: ['Teintures', 'Pigments'] },
    ],
  },
  {
    id: 'chancellerie', name: 'La Chancellerie', x: 8200, z: -6400, y: 90, coal: 0.24, cells: 10, piers: 6, empty: 0.1,
    size: [6.5, 9], height: [8, 13], spires: [2, 2], beacon: 2,
    specials: ['tavern', 'office', 'office', 'office', 'chapel', 'dome', 'dome', 'factory', 'mansion', 'mansion', 'mansion'],
    companies: [
      { company: 'Imprimerie Darcel', trade: 'Imprimerie', produces: ['Cartes de navigation', 'Journaux'] },
      { company: 'Papeteries de la Chancellerie', trade: 'Papeterie', produces: ['Papier', 'Encre'] },
      { company: 'Banque Hautmont', trade: 'Banque', produces: ['Valeurs scellées', 'Monnaie'] },
    ],
  },
  {
    id: 'helices', name: 'Gué-des-Hélices', x: -8000, z: -6800, y: 75, coal: 0.15, cells: 9, piers: 8, empty: 0.12,
    size: [6, 8.5], height: [5, 9], spires: [0, 1], beacon: 3,
    specials: ['tavern', 'office', 'testStand', 'testStand', 'testStand', 'factory', 'factory', 'factory', 'warehouse'],
    companies: [
      { company: 'Ateliers Cazenave', trade: 'Machines', produces: ['Machines à vapeur', 'Pistons'] },
      { company: 'Hélices Fontaine', trade: 'Hélices', produces: ['Hélices', 'Moyeux'] },
      { company: 'Accumulateurs Lacroix', trade: 'Électricité', produces: ['Accumulateurs', 'Fil de cuivre'] },
    ],
  },
  {
    id: 'rouille', name: 'Basse-Rouille', x: 2400, z: 8400, y: 40, coal: 0.14, cells: 7, piers: 5, empty: 0.04,
    size: [3.5, 6], height: [3, 6.5], spires: [0, 0], beacon: 4,
    specials: ['tavern', 'chapel', 'warehouse', 'heap'],
    companies: [
      { company: 'Champignonnières Duval', trade: 'Vivres', produces: ['Champignons', 'Vivres séchés'] },
      { company: 'Récupération de Basse-Rouille', trade: 'Récupération', produces: ['Chiffons', 'Ferraille triée'] },
      { company: 'Tannerie Vidal', trade: 'Tannerie', produces: ['Cuir', 'Courroies'] },
    ],
  },
  {
    id: 'ecluse', name: 'Belle-Écluse', x: -500, z: -8600, y: 125, coal: 0.3, cells: 10, piers: 7, empty: 0.18,
    size: [6.5, 9], height: [7, 12], spires: [1, 2], beacon: 5,
    specials: ['tavern', 'office', 'chapel', 'dome', 'mansion', 'mansion', 'mansion', 'mansion'],
    companies: [
      { company: 'Maison Valmont', trade: 'Soieries', produces: ['Soieries', 'Dentelles'] },
      { company: 'Parfumerie Delisle', trade: 'Parfumerie', produces: ['Parfums', 'Savons fins'] },
      { company: 'Confiserie Albaret', trade: 'Confiserie', produces: ['Confiseries', 'Thé'] },
    ],
  },
];

/** Dimensions communes. */
export const PORT_DEPTH = 26;
export const HUB_DEPTH = 13;
export const PIER_LENGTH = 34;
export const PIER_SPACING = 22;
/** Écart latéral du poste d'amarrage : les hélices (±5,9 m) restent au large du ponton. */
export const PIER_BERTH_SIDE = 2 + 6.5;
/** Passerelle ponton → navire (le long du ponton, et en travers depuis son bord). */
export const PIER_GANGWAY = { a0: 16.8, a1: 21.2, s0: 1.9, s1: PIER_BERTH_SIDE - 3.3 - 0.06 };
export const FOOT_HALF = 22;
/** Étendue du monde (m, demi-côté). */
export const WORLD_HALF = 10000;

export function generateWorld(seed = WORLD_SEED): WorldDef {
  const rng = new Rng(seed);
  const cities: CityDef[] = CITY_SPECS.map((s) => generateCity(rng, s));
  const ruins: TowerDef[] = [];
  const free = (x: number, z: number, w: number) =>
    !cities.some((c) => Math.hypot(c.center.x - x, c.center.z - z) < c.half + PORT_DEPTH + PIER_LENGTH + 120 + w);
  // anciens quartiers : amas de gratte-ciel noyés, plus quelques tours isolées
  const clusters: { x: number; z: number; r: number; n: number; tall: number }[] = [];
  for (let k = 0; k < 34; k++) clusters.push({ x: rng.range(-WORLD_HALF + 600, WORLD_HALF - 600), z: rng.range(-WORLD_HALF + 600, WORLD_HALF - 600), r: rng.range(250, 700), n: rng.int(25, 60), tall: rng.range(0.2, 0.55) });
  // autour de chaque ville aussi (la ville est le dernier gratte-ciel debout de son quartier)
  for (const c of cities) clusters.push({ x: c.center.x, z: c.center.z, r: 520, n: 30, tall: 0.35 });
  const place = (x: number, z: number, tall: number) => {
    const w = rng.range(14, 34), d = rng.range(14, 34);
    if (!free(x, z, Math.max(w, d))) return;
    if (ruins.some((r) => Math.abs(r.x - x) < (r.w + w) / 2 + 4 && Math.abs(r.z - z) < (r.d + d) / 2 + 4)) return;
    const high = rng.chance(tall);
    ruins.push({ x, z, w, d, top: high ? rng.range(15, 85) : rng.range(-30, 12), bottom: -260, seed: rng.int(0, 1e9), ruined: true });
  };
  for (const cl of clusters) for (let i = 0; i < cl.n; i++) {
    const a = rng.range(0, Math.PI * 2), rr = cl.r * Math.sqrt(rng.next());
    place(cl.x + Math.cos(a) * rr, cl.z + Math.sin(a) * rr, cl.tall);
  }
  for (let i = 0; i < 400; i++) place(rng.range(-WORLD_HALF, WORLD_HALF), rng.range(-WORLD_HALF, WORLD_HALF), 0.3);
  // la tour d'ancrage des Haubans : une ruine haute à côté de la ville
  for (const c of cities) {
    const spec = CITY_SPECS.find((s) => s.id === c.id)!;
    if (!spec.haubans) continue;
    const side = v3(-c.port.dir.x, 0, -c.port.dir.z);
    const r = rightOf(c.port.yaw);
    const ax = c.center.x + side.x * (c.half + 60) + r.x * 30, az = c.center.z + side.z * (c.half + 60) + r.z * 30;
    c.anchor = { x: ax, z: az, w: 20, d: 20, top: c.center.y + 45, bottom: -260, seed: rng.int(0, 1e9), ruined: true };
    ruins.push(c.anchor);
    // cale sèche suspendue sous le bord latéral
    const lat = v3(r.x, 0, r.z);
    const pos = v3(c.center.x + lat.x * (c.half + 9), c.center.y - 16, c.center.z + lat.z * (c.half + 9));
    c.drydock = { pos, yaw: c.port.yaw, length: 40 };
  }

  const obstacles: AABB[] = [];
  /** Les ruines déchiquetées dépassent un peu de leur sommet. */
  const towerBox = (t: TowerDef, over = 0): AABB => ({ min: v3(t.x - t.w / 2, t.bottom, t.z - t.d / 2), max: v3(t.x + t.w / 2, t.top + over, t.z + t.d / 2) });
  for (const r of ruins) if (r.top > -20) obstacles.push(towerBox(r, 6));
  for (const c of cities) {
    // plateforme et sa charpente en encorbellement (on ne passe pas dessous)
    obstacles.push({ min: v3(c.center.x - c.half, c.center.y - 40, c.center.z - c.half), max: v3(c.center.x + c.half, c.center.y, c.center.z + c.half) });
    obstacles.push(towerBox(c.foot));
    for (const t of c.towers) obstacles.push(towerBox(t, 14));
    for (const h of c.houses) {
      const over = (KIND_DIMS[h.kind]?.over ?? 3.5) + 0.5;
      obstacles.push({ min: v3(h.x - h.w / 2, c.center.y, h.z - h.d / 2), max: v3(h.x + h.w / 2, c.center.y + h.h + over, h.z + h.d / 2) });
    }
    for (const st of c.stacks) obstacles.push({ min: v3(st.x - 1.3, c.center.y, st.z - 1.3), max: v3(st.x + 1.3, st.y, st.z + 1.3) });
    obstacles.push(rectAABB(c.port.root, c.port.yaw, 0, c.port.depth, c.port.halfLen, c.center.y - 30, c.center.y));
    obstacles.push(rectAABB(c.port.root, c.port.yaw, 0, HUB_DEPTH, c.hub.halfLen + 5, c.center.y, c.center.y + 15));
    for (const p of c.piers) obstacles.push(pierAABB(p, c.center.y));
    if (c.drydock) {
      const d = c.drydock;
      obstacles.push({ min: v3(d.pos.x - 24, d.pos.y - 10, d.pos.z - 24), max: v3(d.pos.x + 24, c.center.y - 2, d.pos.z + 24) });
    }
  }
  const grid: Record<string, number[]> = {};
  obstacles.forEach((o, k) => {
    for (let i = Math.floor(o.min.x / GRID_SIZE); i <= Math.floor(o.max.x / GRID_SIZE); i++)
      for (let j = Math.floor(o.min.z / GRID_SIZE); j <= Math.floor(o.max.z / GRID_SIZE); j++) (grid[`${i},${j}`] ??= []).push(k);
  });
  return { seed, cities, ruins, obstacles, grid };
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
  return { min: v3(Math.min(...xs), y - 1.2, Math.min(...zs)), max: v3(Math.max(...xs), y + 4.5, Math.max(...zs)) };
}

function generateCity(rng: Rng, s: CitySpec): CityDef {
  const cell = 12, n = s.cells, half = (cell * n) / 2;
  const center = v3(s.x, s.y, s.z);
  const mid = Math.floor(n / 2);

  // côté du port
  const sides = [v3(1, 0, 0), v3(0, 0, -1), v3(-1, 0, 0), v3(0, 0, 1)];
  const portDir = sides[rng.int(0, 3)];
  const portYaw = yawFromDir(portDir);
  const portRight = rightOf(portYaw);
  const portRoot = vadd(center, vscale(portDir, half));
  const halfLen = ((s.piers - 1) / 2) * PIER_SPACING + 14;
  const port: PortDef = { root: portRoot, dir: portDir, yaw: portYaw, halfLen, depth: PORT_DEPTH };
  /** Point sur le quai : along (vers l'extérieur depuis le bord de la ville), lateral. */
  const onPort = (along: number, lateral: number, y = 0) => {
    const p = vadd(vadd(portRoot, vscale(portDir, along)), vscale(portRight, lateral));
    p.y = center.y + y;
    return p;
  };

  // le pied : l'ancien gratte-ciel qui porte la ville, et les flèches au-dessus
  const foot: TowerDef = { x: center.x, z: center.z, w: FOOT_HALF * 2, d: FOOT_HALF * 2, top: center.y - 7, bottom: -300, seed: rng.int(0, 1e9), ruined: false };
  const towers: TowerDef[] = [];
  const spireCount = rng.int(s.spires[0], s.spires[1]);
  const usedCorners = new Set<number>();
  for (let k = 0; k < spireCount; k++) {
    let corner = rng.int(0, 3);
    for (let t = 0; t < 4; t++) {
      const sx = corner & 1 ? 1 : -1, sz = corner & 2 ? 1 : -1;
      if (!usedCorners.has(corner) && sx * portDir.x + sz * portDir.z <= 0.5) break;
      corner = (corner + 1) % 4;
    }
    if (usedCorners.has(corner)) break;
    usedCorners.add(corner);
    const sx = corner & 1 ? 1 : -1, sz = corner & 2 ? 1 : -1;
    const tx = center.x + sx * (half - 5), tz = center.z + sz * (half - 5);
    towers.push({ x: tx, z: tz, w: 7, d: 7, top: center.y + rng.range(24, 40), bottom: center.y, seed: rng.int(0, 1e9), ruined: false });
  }
  if (s.clock) towers.push({ x: center.x, z: center.z - 3, w: 4, d: 4, top: center.y + 20, bottom: center.y, seed: 7, ruined: false });

  const houses: HouseDef[] = [];
  const special = [...s.specials];
  const plaza = n >= 8 ? 1 : 0; // petite ville : place d'une seule case
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (Math.abs(i - mid) <= plaza && Math.abs(j - mid) <= plaza) continue;
      if (rng.chance(s.empty)) continue;
      const cx = center.x - half + (i + 0.5) * cell;
      const cz = center.z - half + (j + 0.5) * cell;
      if (towers.some((t) => Math.abs(t.x - cx) < 7 && Math.abs(t.z - cz) < 7)) continue;
      const kind: HouseKind = special.length && rng.chance(0.25) ? special.shift()! : 'house';
      houses.push(makeHouse(rng, s, kind, cx, cz, center));
    }
  }
  // garantir la présence des bâtiments clés
  for (const k of special) {
    const idx = houses.findIndex((h) => h.kind === 'house');
    if (idx >= 0) houses[idx] = makeHouse(rng, s, k, houses[idx].x, houses[idx].z, center);
  }
  // quartier pauvre : bicoques à la place des maisons
  if (s.id === 'rouille') for (let i = 0; i < houses.length; i++) if (houses[i].kind === 'house' && rng.chance(0.6)) houses[i] = makeHouse(rng, s, 'shack', houses[i].x, houses[i].z, center);
  const stacks: Vec3[] = [];
  for (const h of houses) if (h.kind === 'factory') stacks.push(v3(h.x + h.w * 0.3, center.y + (s.id === 'cendres' ? 28 : 22), h.z + h.d * 0.3));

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

  // pontons, perpendiculaires au quai (numérotés de gauche à droite)
  const piers: PierDef[] = [];
  const lats = Array.from({ length: s.piers }, (_, k) => (k - (s.piers - 1) / 2) * PIER_SPACING);
  const order = [...lats].sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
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
      berth: { pos: at(19, PIER_BERTH_SIDE), yaw: portYaw },
      coalChute: at(12, 1.5, 1.0),
      waterPipe: at(10, 1.5, 1.0),
      gasPump: at(8, 1.5, 1.0),
    });
  }

  const lamps: Vec3[] = [];
  for (let i = 0; i <= n; i += 3) for (let j = 0; j <= n; j += 3) {
    lamps.push(v3(center.x - half + i * cell + 0.6, center.y, center.z - half + j * cell + 0.6));
  }
  for (let l = -halfLen + 11; l < halfLen; l += PIER_SPACING) lamps.push(onPort(PORT_DEPTH - 0.8, l));
  for (const p of piers) for (const along of [16, 32]) {
    const q = vadd(vadd(p.root, vscale(p.dir, along)), vscale(rightOf(p.yaw), -1.85));
    q.y = center.y;
    lamps.push(q);
  }

  // phare : au sommet de la flèche la plus haute (sinon sur la halle)
  const highest = towers.reduce<TowerDef | null>((b, t) => (!b || t.top > b.top ? t : b), null);
  const beacon = highest ? v3(highest.x, highest.top + 13, highest.z) : onPort(HUB_DEPTH / 2, 0, 13);

  return { id: s.id, name: s.name, center, half, cell, houses, towers, foot, port, hub, piers, lamps, stacks, coalPrice: s.coal, hasClock: !!s.clock, beacon, beaconFlashes: s.beacon };
}

function makeHouse(rng: Rng, s: CitySpec, kind: HouseKind, cx: number, cz: number, center: Vec3): HouseDef {
  const fixed = KIND_DIMS[kind];
  let w: number, d: number, h: number;
  if (fixed) { w = fixed.w; d = fixed.d; h = fixed.h; }
  else if (kind === 'shack') { w = rng.range(3.5, 5.5); d = rng.range(3.5, 5.5); h = rng.range(2.8, 4.5); }
  else { w = rng.range(s.size[0], s.size[1]); d = rng.range(s.size[0], s.size[1]); h = rng.range(s.height[0], s.height[1]); }
  // bicoques et maisons modestes : un peu de travers dans leur case
  const jitter = kind === 'shack' ? 2.2 : 0;
  const x = cx + rng.range(-jitter, jitter), z = cz + rng.range(-jitter, jitter);
  // porte orientée vers la rue la plus proche du centre
  const toC = { x: center.x - x, z: center.z - z };
  let door: Vec3, doorYaw: number;
  if (Math.abs(toC.x) > Math.abs(toC.z)) {
    const sx = Math.sign(toC.x) || 1;
    door = v3(x + sx * (w / 2 + 0.3), center.y, z);
    doorYaw = yawFromDir(v3(sx, 0, 0));
  } else {
    const sz = Math.sign(toC.z) || 1;
    door = v3(x, center.y, z + sz * (d / 2 + 0.3));
    doorYaw = yawFromDir(v3(0, 0, sz));
  }
  return { x, z, w, d, h, kind, door, doorYaw, seed: rng.int(0, 1e9) };
}

const SHIP_HALF_WIDTH = 3.3;

/** Points de la grille de rues (intersections) d'une ville. */
export function streetNode(c: CityDef, i: number, j: number): Vec3 {
  return v3(c.center.x - c.half + i * c.cell, c.center.y, c.center.z - c.half + j * c.cell);
}

export { forwardOf };
