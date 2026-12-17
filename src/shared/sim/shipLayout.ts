import type { Vec3 } from '../math';

/**
 * Plan du dirigeable (repère local : x = tribord, y = haut, z = arrière ; l'avant est -Z).
 * Partagé entre la simulation (collisions, interactions) et le rendu (maillages),
 * pour que ce que l'on voit soit exactement ce qui est simulé.
 */
export interface BoxDef { c: Vec3; h: Vec3 } // centre, demi-dimensions

export const SHIP = {
  halfWidth: 3.5,
  halfLength: 12,
  deckThickness: 0.3,
  railHeight: 1.1,
  /** Ouvertures dans le bastingage (z min/max), des deux côtés. */
  gangway: { z0: 1.8, z1: 3.4 },
  bridgeBackZ: -6,
  roofY: 2.6,
  envelope: { y: 11.5, z: 0, radius: 7, halfLength: 20 },
  dryMass: 9000,
  caps: { coal: 500, water: 1000, ballast: 1200, boilerWater: 400, envelope: 15000, tank: 5000 },
};

const W = SHIP.halfWidth, L = SHIP.halfLength, RH = SHIP.railHeight / 2;
const g0 = SHIP.gangway.z0, g1 = SHIP.gangway.z1;

function seg(x: number, za: number, zb: number, h = RH): BoxDef {
  return { c: { x, y: h, z: (za + zb) / 2 }, h: { x: 0.05, y: h, z: (zb - za) / 2 } };
}

/** Collisions solides du pont (pour le personnage). */
export const SHIP_COLLIDERS: BoxDef[] = [
  { c: { x: 0, y: -0.15, z: 0 }, h: { x: W, y: 0.15, z: L } }, // pont
  // bastingages bâbord / tribord, avec passerelles
  seg(-W + 0.05, -L, g0), seg(-W + 0.05, g1, L),
  seg(W - 0.05, -L, g0), seg(W - 0.05, g1, L),
  { c: { x: 0, y: RH, z: -L + 0.05 }, h: { x: W, y: RH, z: 0.05 } },
  { c: { x: 0, y: RH, z: L - 0.05 }, h: { x: W, y: RH, z: 0.05 } },
  // cloison arrière de la passerelle de commandement, avec porte
  { c: { x: -(W + 0.7) / 2, y: 1.3, z: -6 }, h: { x: (W - 0.7) / 2, y: 1.3, z: 0.06 } },
  { c: { x: (W + 0.7) / 2, y: 1.3, z: -6 }, h: { x: (W - 0.7) / 2, y: 1.3, z: 0.06 } },
  { c: { x: 0, y: 2.45, z: -6 }, h: { x: 0.7, y: 0.15, z: 0.06 } },
  // toit de la passerelle
  { c: { x: 0, y: 2.65, z: -9 }, h: { x: W, y: 0.05, z: 3.05 } },
  // pupitre
  { c: { x: 0, y: 0.5, z: -11.3 }, h: { x: 3.0, y: 0.5, z: 0.35 } },
  // couchette & bureau
  { c: { x: -2.4, y: 0.3, z: -6.55 }, h: { x: 1.0, y: 0.3, z: 0.45 } },
  { c: { x: 2.6, y: 0.4, z: -6.45 }, h: { x: 0.7, y: 0.4, z: 0.35 } },
  // salle des machines
  { c: { x: 0, y: 1.25, z: 8.2 }, h: { x: 1.15, y: 1.25, z: 2.6 } },   // chaudière
  { c: { x: -2.3, y: 0.55, z: 5.2 }, h: { x: 0.85, y: 0.55, z: 0.8 } }, // soute à charbon
  { c: { x: 2.5, y: 0.8, z: 8.5 }, h: { x: 0.7, y: 0.8, z: 1.6 } },   // réservoir d'eau
  { c: { x: -2.5, y: 0.6, z: 8.6 }, h: { x: 0.6, y: 0.6, z: 1.0 } },  // compresseur
  { c: { x: 0, y: 0.8, z: 11.3 }, h: { x: 1.6, y: 0.8, z: 0.55 } },  // machine à vapeur
];

export type ShipControlKind =
  | 'helm' | 'throttle' | 'reverser' | 'gasValve' | 'ventValve' | 'ballastValve'
  | 'mooring' | 'whistle' | 'lantern' | 'bunk' | 'ledger'
  | 'furnace' | 'coalBunker' | 'damper' | 'injector' | 'compressor';

export interface ShipControlDef {
  kind: ShipControlKind;
  pos: Vec3;
  radius: number;
  label: string;
  /** Commande continue (ajustée en maintenant un clic / molette). */
  continuous?: { key: 'rudder' | 'throttle' | 'gasValve' | 'ventValve' | 'ballastValve' | 'damper' | 'injector' | 'compressor'; min: number; max: number; rate: number };
}

export const SHIP_CONTROLS: ShipControlDef[] = [
  { kind: 'helm', pos: { x: 0, y: 1.15, z: -9.2 }, radius: 0.55, label: 'GOUVERNAIL', continuous: { key: 'rudder', min: -1, max: 1, rate: 0.6 } },
  { kind: 'throttle', pos: { x: 0.75, y: 1.15, z: -11.0 }, radius: 0.22, label: 'RÉGULATEUR', continuous: { key: 'throttle', min: 0, max: 1, rate: 0.35 } },
  { kind: 'reverser', pos: { x: -0.75, y: 1.15, z: -11.0 }, radius: 0.22, label: 'MARCHE' },
  { kind: 'gasValve', pos: { x: -1.6, y: 1.1, z: -11.05 }, radius: 0.2, label: 'GAZ → BALLON', continuous: { key: 'gasValve', min: 0, max: 1, rate: 0.5 } },
  { kind: 'ventValve', pos: { x: -2.3, y: 1.1, z: -11.05 }, radius: 0.2, label: 'PURGE BALLON', continuous: { key: 'ventValve', min: 0, max: 1, rate: 0.5 } },
  { kind: 'ballastValve', pos: { x: 1.6, y: 1.1, z: -11.05 }, radius: 0.2, label: 'LEST', continuous: { key: 'ballastValve', min: 0, max: 1, rate: 0.5 } },
  { kind: 'mooring', pos: { x: 2.35, y: 1.15, z: -11.0 }, radius: 0.22, label: 'AMARRES' },
  { kind: 'whistle', pos: { x: 0.45, y: 2.2, z: -9.9 }, radius: 0.2, label: 'SIFFLET' },
  { kind: 'lantern', pos: { x: 3.2, y: 1.5, z: -9.0 }, radius: 0.2, label: 'FANAL' },
  { kind: 'bunk', pos: { x: -2.4, y: 0.7, z: -6.55 }, radius: 0.6, label: 'COUCHETTE' },
  { kind: 'ledger', pos: { x: 2.6, y: 0.85, z: -6.45 }, radius: 0.35, label: 'LIVRE DE BORD' },
  { kind: 'furnace', pos: { x: 0, y: 0.75, z: 5.55 }, radius: 0.35, label: 'FOYER' },
  { kind: 'coalBunker', pos: { x: -2.3, y: 1.15, z: 5.2 }, radius: 0.6, label: 'CHARBON' },
  { kind: 'damper', pos: { x: -0.75, y: 0.45, z: 5.6 }, radius: 0.18, label: 'TIRAGE', continuous: { key: 'damper', min: 0, max: 1, rate: 0.5 } },
  { kind: 'injector', pos: { x: 0.9, y: 1.25, z: 5.6 }, radius: 0.18, label: 'INJECTEUR', continuous: { key: 'injector', min: 0, max: 1, rate: 0.5 } },
  { kind: 'compressor', pos: { x: -2.5, y: 1.35, z: 7.7 }, radius: 0.2, label: 'COMPRESSEUR', continuous: { key: 'compressor', min: 0, max: 1, rate: 0.5 } },
];

/** Emplacements de cargaison sur le pont (y = 0 : base de la caisse). */
export const SHIP_CARGO_SLOTS: Vec3[] = [];
for (const z of [-4.6, -3.0, -1.4, 0.2]) for (const x of [-1.4, 1.4]) SHIP_CARGO_SLOTS.push({ x, y: 0, z });

export const CRATE_SIZE = 1.1;

/** Instruments (rendu uniquement). */
export const SHIP_GAUGES = {
  altimeter: { x: -0.4, y: 1.45, z: -11.35 },
  compass: { x: 0, y: 1.05, z: -10.95 },
  airspeed: { x: 0.4, y: 1.45, z: -11.35 },
  pressureRepeater: { x: 1.2, y: 1.45, z: -11.35 },
  gasGauge: { x: -1.9, y: 1.45, z: -11.35 },
  ballastGauge: { x: 1.9, y: 1.45, z: -11.35 },
  clock: { x: 0, y: 2.2, z: -6.1 },
  boilerPressure: { x: 0.45, y: 1.6, z: 5.62 },
  waterGlass: { x: -0.45, y: 1.5, z: 5.62 },
  fireTemp: { x: 0, y: 1.95, z: 5.62 },
};

/** Sphères de collision du dirigeable contre le décor (repère local). */
export const SHIP_HULL_SPHERES: { c: Vec3; r: number }[] = [];
for (let z = -10.5; z <= 10.5; z += 3) SHIP_HULL_SPHERES.push({ c: { x: 0, y: 0.4, z }, r: 3.45 });
for (let z = -16; z <= 16; z += 4) {
  const t = z / SHIP.envelope.halfLength;
  SHIP_HULL_SPHERES.push({ c: { x: 0, y: SHIP.envelope.y, z }, r: SHIP.envelope.radius * Math.sqrt(Math.max(0.15, 1 - t * t)) });
}

/** Points d'attache des hélices (rendu + son). */
export const SHIP_PROPS: Vec3[] = [{ x: -5.2, y: 1.6, z: 11 }, { x: 5.2, y: 1.6, z: 11 }];
