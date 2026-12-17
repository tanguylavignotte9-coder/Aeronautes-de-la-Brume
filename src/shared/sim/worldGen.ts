import { Rng } from '../rng';
import { type AABB, type Vec3, forwardOf, rightOf, yawFromDir, vadd, vscale, v3 } from '../math';
import { WORLD_SEED } from '../constants';

/**
 * Monde statique, généré de façon déterministe à partir d'une graine :
 * serveur et clients obtiennent exactement la même géométrie sans la transmettre.
 */
export type HouseKind = 'house' | 'tavern' | 'office' | 'warehouse' | 'chapel';

export interface HouseDef { x: number; z: number; w: number; d: number; h: number; kind: HouseKind; door: Vec3; doorYaw: number; seed: number }
export interface TowerDef { x: number; z: number; w: number; d: number; top: number; bottom: number; seed: number; ruined: boolean }
export interface PierDef {
  root: Vec3;          // point d'ancrage au bord de la plateforme (niveau du pont)
  dir: Vec3;           // direction vers l'extérieur
  yaw: number;
  length: number;
  width: number;
  berth: { pos: Vec3; yaw: number };
  slots: Vec3[];
  coalChute: Vec3;
  waterPipe: Vec3;
  /** Pompe à gaz des brûleurs. */
  gasPump: Vec3;
  board: Vec3;
  boardYaw: number;
}
export interface CityDef {
  id: string;
  name: string;
  center: Vec3;     // y = niveau des rues
  half: number;     // demi-taille de la plateforme
  cell: number;
  houses: HouseDef[];
  towers: TowerDef[];  // tours porteuses (sous la plateforme) et clochers (au-dessus)
  piers: PierDef[];
  lamps: Vec3[];
  coalPrice: number;
  produces: string[];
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
  { id: 'cuivre', name: 'Haute-Cuivre', x: 0, z: 0, y: 70, coal: 0.18, produces: ['Pièces mécaniques', 'Tuyauterie', 'Rivets'], clock: true },
  { id: 'vigie', name: 'La Vigie', x: 1350, z: -950, y: 95, coal: 0.26, produces: ['Vivres', 'Tissus', 'Lampes'], clock: false },
  { id: 'cendres', name: 'Port-des-Cendres', x: -1150, z: -1450, y: 55, coal: 0.12, produces: ['Charbon fin', 'Ferraille', 'Verre'], clock: false },
] as const;

export function generateWorld(seed = WORLD_SEED): WorldDef {
  const rng = new Rng(seed);
  const cities: CityDef[] = CITY_SPECS.map((s) => generateCity(rng, s));
  const ruins: TowerDef[] = [];
  let tries = 0;
  while (ruins.length < 160 && tries++ < 4000) {
    const x = rng.range(-2600, 2800), z = rng.range(-2800, 1400);
    if (cities.some((c) => Math.hypot(c.center.x - x, c.center.z - z) < c.half + 110)) continue;
    const w = rng.range(14, 34), d = rng.range(14, 34);
    const tall = rng.chance(0.35);
    ruins.push({ x, z, w, d, top: tall ? rng.range(15, 80) : rng.range(-30, 12), bottom: -260, seed: rng.int(0, 1e9), ruined: true });
  }
  const obstacles: AABB[] = [];
  const towerBox = (t: TowerDef): AABB => ({ min: v3(t.x - t.w / 2, t.bottom, t.z - t.d / 2), max: v3(t.x + t.w / 2, t.top, t.z + t.d / 2) });
  for (const r of ruins) if (r.top > -20) obstacles.push(towerBox(r));
  for (const c of cities) {
    obstacles.push({ min: v3(c.center.x - c.half, c.center.y - 3, c.center.z - c.half), max: v3(c.center.x + c.half, c.center.y, c.center.z + c.half) });
    for (const t of c.towers) obstacles.push(towerBox(t));
    for (const h of c.houses) obstacles.push({ min: v3(h.x - h.w / 2, c.center.y, h.z - h.d / 2), max: v3(h.x + h.w / 2, c.center.y + h.h + 2, h.z + h.d / 2) });
    for (const p of c.piers) obstacles.push(pierAABB(p, c.center.y));
  }
  return { seed, cities, ruins, obstacles };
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
  const cell = 12, n = 7, half = (cell * n) / 2;
  const center = v3(s.x, s.y, s.z);
  const houses: HouseDef[] = [];
  const kinds: HouseKind[] = ['tavern', 'office', 'warehouse', 'chapel'];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      // place centrale dégagée
      if (Math.abs(i - 3) <= 1 && Math.abs(j - 3) <= 1) continue;
      if (rng.chance(0.18)) continue;
      const cx = center.x - half + (i + 0.5) * cell;
      const cz = center.z - half + (j + 0.5) * cell;
      const kind: HouseKind = kinds.length && rng.chance(0.25) ? kinds.shift()! : 'house';
      const w = kind === 'warehouse' ? 8.5 : rng.range(5.5, 8);
      const d = kind === 'warehouse' ? 8.5 : rng.range(5.5, 8);
      const h = kind === 'chapel' ? 11 : kind === 'warehouse' ? 6 : rng.range(4.5, 9);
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
  for (const k of kinds) {
    // garantir la présence des bâtiments clés
    const hIdx = houses.findIndex((h) => h.kind === 'house');
    if (hIdx >= 0) houses[hIdx].kind = k;
  }

  // tours porteuses sous la plateforme
  const towers: TowerDef[] = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const w = rng.range(18, 26), d = rng.range(18, 26);
    towers.push({ x: center.x - half + 14 + i * (half - 14), z: center.z - half + 14 + j * (half - 14), w, d, top: center.y - 3, bottom: -300, seed: rng.int(0, 1e9), ruined: false });
  }
  // flèches au-dessus de la ville
  const spireCount = rng.int(1, 2);
  for (let k = 0; k < spireCount; k++) {
    const corner = rng.int(0, 3);
    const sx = corner & 1 ? 1 : -1, sz = corner & 2 ? 1 : -1;
    towers.push({ x: center.x + sx * (half - 5), z: center.z + sz * (half - 5), w: 7, d: 7, top: center.y + rng.range(22, 38), bottom: center.y, seed: rng.int(0, 1e9), ruined: false });
  }
  if (s.clock) towers.push({ x: center.x, z: center.z - 3, w: 4, d: 4, top: center.y + 20, bottom: center.y, seed: 7, ruined: false });

  // pontons d'amarrage, sur deux côtés
  const piers: PierDef[] = [];
  const sides = [v3(1, 0, 0), v3(0, 0, -1), v3(-1, 0, 0), v3(0, 0, 1)];
  const chosen = [sides[rng.int(0, 3)]];
  chosen.push(sides[(sides.indexOf(chosen[0]) + 2) % 4]);
  for (const dir of chosen) {
    const yaw = yawFromDir(dir);
    const r = rightOf(yaw);
    const lateral = rng.range(-half * 0.4, half * 0.4);
    const root = vadd(vadd(center, vscale(dir, half)), vscale(r, lateral));
    const length = 34, width = 4;
    const at = (along: number, side: number, y = 0) => {
      const p = vadd(vadd(root, vscale(dir, along)), vscale(r, side));
      p.y = center.y + y;
      return p;
    };
    const berthPos = at(19, width / 2 + SHIP_HALF_WIDTH + 0.25);
    const slots: Vec3[] = [];
    for (const along of [21, 23, 25, 27, 29, 31]) slots.push(at(along, -1.0));
    piers.push({
      root, dir, yaw, length, width,
      berth: { pos: berthPos, yaw },
      slots,
      coalChute: at(14, 1.5, 1.0),
      waterPipe: at(12, 1.5, 1.0),
      gasPump: at(10, 1.5, 1.0),
      board: at(5, -1.7, 1.4),
      boardYaw: yaw + Math.PI / 2,
    });
  }

  const lamps: Vec3[] = [];
  for (let i = 0; i <= n; i += 2) for (let j = 0; j <= n; j += 2) {
    lamps.push(v3(center.x - half + i * cell + 0.6, center.y, center.z - half + j * cell + 0.6));
  }
  for (const p of piers) for (const along of [6, 18, 32]) {
    const q = vadd(vadd(p.root, vscale(p.dir, along)), vscale(rightOf(p.yaw), -1.85));
    q.y = center.y;
    lamps.push(q);
  }

  return { id: s.id, name: s.name, center, half, cell, houses, towers, piers, lamps, coalPrice: s.coal, produces: [...s.produces], hasClock: s.clock };
}

const SHIP_HALF_WIDTH = 3.3;

/** Points de la grille de rues (intersections) d'une ville. */
export function streetNode(c: CityDef, i: number, j: number): Vec3 {
  return v3(c.center.x - c.half + i * c.cell, c.center.y, c.center.z - c.half + j * c.cell);
}

export { forwardOf };
