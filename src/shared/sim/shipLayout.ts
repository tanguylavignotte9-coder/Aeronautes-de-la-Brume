import type { Vec3 } from '../math';

/**
 * Plan du dirigeable (repère local : x = tribord, y = haut, z = arrière ; l'avant est -Z).
 * Partagé entre la simulation (collisions, interactions) et le rendu (maillages) :
 * ce que l'on voit est exactement ce qui est simulé.
 *
 *  z -10.5 .. -5.4  poste de pilotage (barre + pupitres en arc)
 *  z  -5.4 ..  2.4  pont de chargement, écoutille vers les quartiers (sous le pont)
 *  z   2.4 .. 10.5  chaufferie : soute, foyer/chaudière, alternateur, machine
 *  au-dessus        ballon chauffé par les brûleurs (montgolfière)
 */
export interface BoxDef { c: Vec3; h: Vec3; yaw?: number } // centre, demi-dimensions, rotation (rad)

export const SHIP = {
  halfWidth: 3.3,
  halfLength: 10.5,
  deckThickness: 0.3,
  railHeight: 1.1,
  /** Passerelles d'embarquement (z min/max), des deux côtés. */
  gangway: { z0: 0.3, z1: 1.9 },
  lowerDeckY: -2.5,
  roofY: 2.6,
  envelope: { y: 12.5, z: 0, radius: 8, halfLength: 17 },
  burner: { x: 0, y: 3.9, z: -1.0 },
  standPoint: { x: 0, y: 0.3, z: -6.45 },
  dryMass: 6900,
  caps: { coal: 450, water: 700, ballast: 900, boilerWater: 400, fuel: 300 },
};

/** Contour du pont vu de dessus (demi-coque tribord, de la proue à la poupe). */
export const DECK_OUTLINE: [number, number][] = [
  [0, -10.5], [1.4, -9.7], [2.5, -8.3], [3.1, -6.6], [3.3, -4.8], [3.3, 7.2], [3.0, 8.9], [2.3, 10.0], [1.2, 10.5],
];
/** Contour complet (sens horaire vu de dessus). */
export function fullOutline(): [number, number][] {
  const right = DECK_OUTLINE;
  const left = [...DECK_OUTLINE].reverse().map(([x, z]) => [-x, z] as [number, number]).filter(([x]) => x !== 0);
  return [...right, ...left];
}

/** Hublots des quartiers (side : -1 bâbord, +1 tribord). Percés dans la coque et la cloison. */
export const PORTHOLE_R = 0.2;
export const PORTHOLES: { side: 1 | -1; y: number; z: number }[] = [
  { side: -1, y: -1.05, z: -5.2 }, { side: -1, y: -1.05, z: -3.5 }, { side: -1, y: -1.05, z: -0.5 },
  { side: 1, y: -1.05, z: -5.5 }, { side: 1, y: -1.0, z: 0.35 },
];

/** Écoutille et escalier vers les quartiers. */
/** zOpen : bord avant de l'ouverture, en avant du pied de l'escalier pour laisser passer la tête. */
export const HATCH = { x0: 1.95, x1: 2.8, zTop: -1.8, zBottom: -4.7, zOpen: -5.2, steps: 10 };

const RH = SHIP.railHeight / 2;
const box = (cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, yaw = 0): BoxDef => ({ c: { x: cx, y: cy, z: cz }, h: { x: hx, y: hy, z: hz }, yaw });
const span = (a: number, b: number) => [(a + b) / 2, (b - a) / 2] as const;

/** Bastingage le long d'un segment (x1,z1)-(x2,z2). */
function railSeg(x1: number, z1: number, x2: number, z2: number): BoxDef {
  const len = Math.hypot(x2 - x1, z2 - z1);
  const yaw = Math.atan2(x2 - x1, z2 - z1); // axe local z le long du segment
  return box((x1 + x2) / 2, RH, (z1 + z2) / 2, 0.05, RH, len / 2, yaw);
}

function buildColliders(): BoxDef[] {
  const out: BoxDef[] = [];
  const T = 0.15;
  const H = HATCH;
  // --- pont (troué par l'écoutille) ---
  const [zA, hzA] = span(H.zOpen, 7.2);
  const [xA, hxA] = span(-3.3, H.x0);
  out.push(box(xA, -T, zA, hxA, T, hzA));
  const [zB, hzB] = span(H.zTop, 7.2);
  const [xB, hxB] = span(H.x0, 3.3);
  out.push(box(xB, -T, zB, hxB, T, hzB));
  out.push(box((H.x1 + 3.3) / 2, -T, (H.zOpen + H.zTop) / 2, (3.3 - H.x1) / 2, T, (H.zTop - H.zOpen) / 2));
  out.push(box(0, -T, (-6.6 + H.zOpen) / 2, 3.05, T, (H.zOpen + 6.6) / 2));
  out.push(box(0, -T, (-8.3 - 6.6) / 2, 2.4, T, 0.85));
  out.push(box(0, -T, (-9.7 - 8.3) / 2, 1.3, T, 0.7));
  out.push(box(0, -T, (7.2 + 8.9) / 2, 2.9, T, 0.85));
  out.push(box(0, -T, (8.9 + 10.3) / 2, 2.1, T, 0.7));
  // --- bastingages le long du contour, avec passerelles ---
  for (const side of [1, -1]) {
    for (let i = 0; i < DECK_OUTLINE.length - 1; i++) {
      const [x1, z1] = DECK_OUTLINE[i], [x2, z2] = DECK_OUTLINE[i + 1];
      if (x1 === 3.3 && x2 === 3.3) {
        out.push(railSeg(side * x1, z1, side * x2, SHIP.gangway.z0));
        out.push(railSeg(side * x1, SHIP.gangway.z1, side * x2, z2));
      } else out.push(railSeg(side * x1, z1, side * x2, z2));
    }
  }
  out.push(railSeg(-1.2, 10.5, 1.2, 10.5));
  // garde-corps de l'écoutille
  out.push(railSeg(H.x0, H.zOpen, H.x0, H.zTop + 0.05));
  out.push(railSeg(H.x0, H.zOpen, 3.3, H.zOpen));
  // --- escalier ---
  const tread = (H.zTop - H.zBottom) / H.steps;
  const rise = -SHIP.lowerDeckY / H.steps;
  for (let i = 1; i <= H.steps; i++) {
    const top = -rise * i;
    const z1 = H.zTop - tread * (i - 1), z0 = H.zTop - tread * i;
    out.push(box((H.x0 + 2.8) / 2, (top + SHIP.lowerDeckY - 0.2) / 2, (z0 + z1) / 2, (2.8 - H.x0) / 2, (top - SHIP.lowerDeckY + 0.2) / 2, (z1 - z0) / 2));
  }
  // --- quartiers sous le pont ---
  const LY = SHIP.lowerDeckY;
  out.push(box(0, LY - 0.15, -2.2, 2.8, 0.15, 4.05));          // plancher
  out.push(box(-2.8, LY + 1.2, -2.2, 0.06, 1.2, 4.05));        // cloisons
  out.push(box(2.8, LY + 1.2, -2.2, 0.06, 1.2, 4.05));
  out.push(box(0, LY + 1.2, -6.25, 2.8, 1.2, 0.06));
  out.push(box(0, LY + 1.2, 1.85, 2.8, 1.2, 0.06));
  out.push(box(-2.15, LY + 0.25, -5.2, 0.55, 0.25, 0.95));     // lit
  out.push(box(-2.2, LY + 0.25, -3.75, 0.5, 0.25, 0.3));       // coffre
  out.push(box(0.6, LY + 0.4, -5.9, 0.65, 0.4, 0.3));          // bureau
  out.push(box(-2.3, LY + 0.45, 0.9, 0.36, 0.45, 0.36));       // poêle
  out.push(box(2.25, LY + 0.38, 0.95, 0.34, 0.38, 0.34));      // guéridon du gramophone
  // --- poste de pilotage ---
  out.push(box(0, 0.5, -8.15, 1.15, 0.5, 0.25));               // pupitre central
  out.push(box(-1.85, 0.5, -7.45, 0.8, 0.5, 0.25, 0.75));      // pupitre bâbord (ballon)
  out.push(box(1.85, 0.5, -7.45, 0.8, 0.5, 0.25, -0.75));      // pupitre tribord (propulsion)
  out.push(box(0, 1.25, -8.37, 1.15, 0.25, 0.03));             // tableau des instruments
  out.push(box(0, 0.6, -7.3, 0.1, 0.6, 0.1));                  // fût de la barre (sur l'estrade)
  out.push(box(0, 0.15, -6.65, 0.9, 0.15, 0.9));               // estrade du timonier
  out.push(box(0, SHIP.roofY + 0.05, -7.4, 2.9, 0.05, 1.95));   // toit
  // --- chaufferie ---
  out.push(box(0, 1.15, 6.6, 1.1, 1.15, 1.95));                // foyer + chaudière
  out.push(box(1.78, 1.0, 6.3, 0.42, 1.0, 0.42));               // réservoir de vapeur détendue
  out.push(box(-2.3, 0.55, 3.2, 0.8, 0.55, 0.6));              // soute à charbon
  out.push(box(2.35, 0.45, 3.2, 0.55, 0.45, 0.5));             // alternateur
  out.push(box(0, 0.7, 9.4, 1.5, 0.7, 0.6));                   // machine
  out.push(box(-2.45, 0.75, 8.0, 0.35, 0.75, 0.35));           // bouteilles de gaz
  out.push(box(2.45, 0.75, 8.0, 0.35, 0.75, 0.35));
  return out;
}
export const SHIP_COLLIDERS: BoxDef[] = buildColliders();

/* ------------------------------------------------------------------ */
/* Commandes et objets interactifs                                     */
/* ------------------------------------------------------------------ */

export type ShipControlKind =
  | 'helm' | 'throttle' | 'reverser' | 'mooring' | 'lights' | 'whistle'
  | 'pilotLight' | 'burnerReg' | 'burnerMain' | 'ventValve' | 'ballastValve'
  | 'furnace' | 'coalBunker' | 'damper' | 'governorSet' | 'injector' | 'alternator'
  | 'bunk' | 'chest' | 'ledger' | 'tap' | 'stove' | 'gramophone';

export type ContinuousKey = 'rudder' | 'throttle' | 'burnerReg' | 'burnerMain' | 'ventValve' | 'ballastValve' | 'damper' | 'injector' | 'alternator' | 'governorSet';

export interface ShipControlDef {
  kind: ShipControlKind;
  pos: Vec3;
  /** Orientation de la face avant (rad, autour de Y) : vers où regarde la commande. */
  facing: number;
  radius: number;
  label: string;
  hint: string;
  /** 'drag' : maintenir le clic et déplacer la souris ; 'click' : action ponctuelle. */
  interaction: 'drag' | 'click';
  /** Axe de la souris pour le glissé : 'x' (gauche/droite) ou 'y' (haut/bas). */
  axis?: 'x' | 'y';
  continuous?: { key: ContinuousKey; min: number; max: number };
  model: 'wheel' | 'lever' | 'switch' | 'cord' | 'helm' | 'none';
  /** Plaque : décalages (vers le bas, vers l'avant) depuis la commande. */
  plaque?: { down: number; out: number; w?: number };
}

/** Position sur le dessus d'un pupitre incliné (u : le long du pupitre). */
function onConsole(cx: number, cz: number, yaw: number, u: number, y = 1.12): Vec3 {
  return { x: cx + Math.cos(yaw) * u + Math.sin(yaw) * 0.05, y, z: cz - Math.sin(yaw) * u + Math.cos(yaw) * 0.05 };
}
const LEFT = { x: -1.85, z: -7.45, yaw: 0.75 }, RIGHT = { x: 1.85, z: -7.45, yaw: -0.75 };
const CONSOLE_PLAQUE = { down: 0.3, out: 0.21, w: 0.28 };

export const SHIP_CONTROLS: ShipControlDef[] = [
  { kind: 'helm', pos: { x: 0, y: 1.35, z: -7.3 }, facing: 0, radius: 0.34, label: 'BARRE', hint: 'E : prendre le poste', interaction: 'drag', axis: 'x', continuous: { key: 'rudder', min: -1, max: 1 }, model: 'helm', plaque: { down: 0.55, out: 0.11, w: 0.3 } },
  // pupitre bâbord : ballon
  { kind: 'pilotLight', pos: onConsole(LEFT.x, LEFT.z, LEFT.yaw, -0.6), facing: LEFT.yaw, radius: 0.12, label: 'VEILLEUSE', hint: 'Flamme pilote · gaz', interaction: 'click', model: 'switch', plaque: CONSOLE_PLAQUE },
  { kind: 'burnerReg', pos: onConsole(LEFT.x, LEFT.z, LEFT.yaw, -0.3, 1.15), facing: LEFT.yaw, radius: 0.14, label: 'BRÛLEUR RÉGUL.', hint: 'Chauffe douce · gaz', interaction: 'drag', axis: 'x', continuous: { key: 'burnerReg', min: 0, max: 1 }, model: 'wheel', plaque: CONSOLE_PLAQUE },
  { kind: 'burnerMain', pos: onConsole(LEFT.x, LEFT.z, LEFT.yaw, 0.0), facing: LEFT.yaw, radius: 0.13, label: 'GROS BRÛLEUR', hint: 'Chauffe forte · 3× le gaz', interaction: 'drag', axis: 'y', continuous: { key: 'burnerMain', min: 0, max: 1 }, model: 'lever', plaque: CONSOLE_PLAQUE },
  { kind: 'ventValve', pos: onConsole(LEFT.x, LEFT.z, LEFT.yaw, 0.3), facing: LEFT.yaw, radius: 0.13, label: 'SOUPAPE BALLON', hint: 'Air chaud : descendre', interaction: 'drag', axis: 'y', continuous: { key: 'ventValve', min: 0, max: 1 }, model: 'lever', plaque: CONSOLE_PLAQUE },
  { kind: 'ballastValve', pos: onConsole(LEFT.x, LEFT.z, LEFT.yaw, 0.6, 1.15), facing: LEFT.yaw, radius: 0.14, label: 'LEST', hint: 'Vidange : monter', interaction: 'drag', axis: 'x', continuous: { key: 'ballastValve', min: 0, max: 1 }, model: 'wheel', plaque: CONSOLE_PLAQUE },
  // pupitre tribord : propulsion
  { kind: 'throttle', pos: onConsole(RIGHT.x, RIGHT.z, RIGHT.yaw, -0.6), facing: RIGHT.yaw, radius: 0.13, label: 'RÉGULATEUR', hint: 'Vapeur aux hélices', interaction: 'drag', axis: 'y', continuous: { key: 'throttle', min: 0, max: 1 }, model: 'lever', plaque: CONSOLE_PLAQUE },
  { kind: 'reverser', pos: onConsole(RIGHT.x, RIGHT.z, RIGHT.yaw, -0.3), facing: RIGHT.yaw, radius: 0.13, label: 'MARCHE', hint: 'Avant · Neutre · Arrière', interaction: 'drag', axis: 'y', model: 'lever', plaque: CONSOLE_PLAQUE },
  { kind: 'mooring', pos: onConsole(RIGHT.x, RIGHT.z, RIGHT.yaw, 0.0), facing: RIGHT.yaw, radius: 0.13, label: 'AMARRES', hint: 'Enclencher : amarre seul à 5 m d\'un quai', interaction: 'click', model: 'lever', plaque: CONSOLE_PLAQUE },
  { kind: 'lights', pos: onConsole(RIGHT.x, RIGHT.z, RIGHT.yaw, 0.3), facing: RIGHT.yaw, radius: 0.12, label: 'ÉCLAIRAGE', hint: 'Lumières de bord', interaction: 'click', model: 'switch', plaque: CONSOLE_PLAQUE },
  { kind: 'whistle', pos: { x: 0.55, y: 2.05, z: -6.9 }, facing: 0, radius: 0.13, label: 'SIFFLET', hint: 'Tirer', interaction: 'click', model: 'cord', plaque: { down: -0.33, out: 0.03 } },
  // chaufferie (faces tournées vers l'avant du navire)
  { kind: 'furnace', pos: { x: 0, y: 0.75, z: 4.6 }, facing: Math.PI, radius: 0.32, label: 'FOYER', hint: 'Charbon · porte · allumer', interaction: 'click', model: 'none', plaque: { down: -0.48, out: 0.02 } },
  { kind: 'governorSet', pos: { x: -0.95, y: 0.86, z: 4.3 }, facing: Math.PI, radius: 0.11, label: 'TARAGE', hint: 'Pression tenue : 6 à 15 bar', interaction: 'drag', axis: 'x', continuous: { key: 'governorSet', min: 6, max: 15 }, model: 'wheel', plaque: { down: 0.3, out: 0.06, w: 0.26 } },
  { kind: 'damper', pos: { x: -1.4, y: 0.95, z: 4.45 }, facing: Math.PI, radius: 0.13, label: 'TIRAGE FERMÉ', hint: 'Étouffer le foyer', interaction: 'click', model: 'lever', plaque: { down: 0.32, out: 0.06, w: 0.28 } },
  { kind: 'injector', pos: { x: 0.8, y: 0.95, z: 4.5 }, facing: Math.PI, radius: 0.15, label: 'INJECTEUR', hint: 'Eau → chaudière', interaction: 'drag', axis: 'x', continuous: { key: 'injector', min: 0, max: 1 }, model: 'wheel', plaque: { down: 0.27, out: 0.14 } },
  { kind: 'coalBunker', pos: { x: -2.3, y: 1.2, z: 3.2 }, facing: Math.PI / 2, radius: 0.55, label: 'SOUTE À CHARBON', hint: 'Prendre une pelletée', interaction: 'click', model: 'none', plaque: { down: 0.55, out: 0.86 } },
  { kind: 'alternator', pos: { x: 2.35, y: 1.07, z: 3.2 }, facing: -Math.PI / 2, radius: 0.15, label: 'ALTERNATEUR', hint: 'Vapeur → électricité', interaction: 'drag', axis: 'x', continuous: { key: 'alternator', min: 0, max: 1 }, model: 'wheel', plaque: { down: 0.6, out: 0.57 } },
  // quartiers
  { kind: 'bunk', pos: { x: -2.15, y: -1.95, z: -5.2 }, facing: Math.PI / 2, radius: 0.55, label: 'COUCHETTE', hint: 'Dormir (amarré)', interaction: 'click', model: 'none', plaque: { down: -0.55, out: -0.6 } },
  { kind: 'chest', pos: { x: -2.2, y: -1.95, z: -3.75 }, facing: Math.PI / 2, radius: 0.4, label: 'COFFRE', hint: 'Ouvrir · fermer', interaction: 'click', model: 'none', plaque: { down: 0.3, out: 0.52 } },
  { kind: 'tap', pos: { x: -2.66, y: -1.45, z: -1.5 }, facing: Math.PI / 2, radius: 0.16, label: 'ROBINET', hint: 'Boire · eau de bord', interaction: 'click', model: 'none', plaque: { down: 0.3, out: 0.12 } },
  { kind: 'stove', pos: { x: -2.3, y: -1.5, z: 0.9 }, facing: Math.PI / 2, radius: 0.36, label: 'POÊLE & CAFETIÈRE', hint: 'Allumer · une tasse · remplir le thermos', interaction: 'click', model: 'none', plaque: { down: 0.62, out: 0.4 } },
  { kind: 'gramophone', pos: { x: 2.25, y: -1.6, z: 0.95 }, facing: -Math.PI / 2, radius: 0.3, label: 'GRAMOPHONE', hint: 'Disque suivant · arrêter', interaction: 'click', model: 'none', plaque: { down: 0.55, out: 0.38 } },
  { kind: 'ledger', pos: { x: 0.6, y: -1.66, z: -5.85 }, facing: 0, radius: 0.32, label: 'LIVRE DE BORD', hint: 'Comptes et journal', interaction: 'click', model: 'none', plaque: { down: 0.5, out: 0.36 } },
];

export const controlDef = (kind: string) => SHIP_CONTROLS.find((c) => c.kind === kind);

/** Emplacements de cargaison sur le pont (y = 0 : base de la caisse). */
export const SHIP_CARGO_SLOTS: Vec3[] = [];
for (const z of [-4.1, -2.6, -1.1]) for (const x of [-1.4, 1.2]) SHIP_CARGO_SLOTS.push({ x, y: 0, z });

export const CRATE_SIZE = 1.1;

/** Instruments (rendu uniquement). */
const GX = (i: number) => -0.96 + i * 0.24;
/** Tableaux latéraux, debout derrière les pupitres (dégagés de la barre). */
export const SIDE_BOARDS = [LEFT, RIGHT].map((k) => {
  const n = { x: Math.sin(k.yaw), z: Math.cos(k.yaw) }, a = { x: Math.cos(k.yaw), z: -Math.sin(k.yaw) };
  return { x: k.x - n.x * 0.3, y: 1.52, z: k.z - n.z * 0.3, yaw: k.yaw, n, a };
});
const SB = (side: 0 | 1, u: number) => {
  const b = SIDE_BOARDS[side];
  return { x: b.x + b.a.x * u + b.n.x * 0.03, y: b.y, z: b.z + b.a.z * u + b.n.z * 0.03 };
};
export const SHIP_GAUGES = {
  altimeter: { x: GX(0), y: 1.25, z: -8.33 },
  variometer: { x: GX(1), y: 1.25, z: -8.33 },
  // tableau bâbord : ballon ; tableau tribord : route
  envelopeTemp: SB(0, -0.27),
  fuel: SB(0, 0),
  ballast: SB(0, 0.27),
  airspeed: SB(1, -0.14),
  heading: SB(1, 0.14),
  pressureRepeater: { x: GX(7), y: 1.25, z: -8.33 },
  battery: { x: GX(8), y: 1.25, z: -8.33 },
  barometer: { x: -1.38, y: 1.25, z: -8.33 },
  windGauge: { x: 1.38, y: 1.25, z: -8.33 },
  boilerPressure: { x: 0.55, y: 1.65, z: 4.63 },
  waterGlass: { x: -0.55, y: 1.55, z: 4.6 },
  fireTemp: { x: 0, y: 1.9, z: 4.63 },
  /** Température de l'eau de la chaudière. */
  waterTemp: { x: 0.62, y: 2.12, z: 4.63 },
  /** Pression du réservoir secondaire (vapeur détendue), sur sa virole. */
  reservePressure: { x: 1.78, y: 1.5, z: 5.86 },
  /** Charge de charbon dans le foyer (kg). */
  furnaceLoad: { x: -0.6, y: 2.02, z: 4.63 },
  /** Niveau de la soute, sur une platine au-dessus de son rebord. */
  bunkerLevel: { x: -1.47, y: 1.12, z: 3.2 },
  /** Ampèremètre (charge/décharge) et répétiteur des accus, au-dessus de l'alternateur. */
  ammeter: { x: 2.86, y: 1.62, z: 2.78 },
  batteryEng: { x: 2.86, y: 1.62, z: 3.62 },
  clock: { x: 0.6, y: -0.85, z: -6.17 },
  // état du navire (usure) : coque, enveloppe, chaudière, machine
  stHull: { x: -3.1, y: 1.5, z: 5.15 },
  stEnvelope: { x: -3.1, y: 1.5, z: 5.65 },
  stBoiler: { x: -3.1, y: 1.5, z: 6.15 },
  stEngine: { x: -3.1, y: 1.5, z: 6.65 },
};

/** Sphères de collision du dirigeable contre le décor (repère local). */
export const SHIP_HULL_SPHERES: { c: Vec3; r: number }[] = [];
for (const [z, r] of [[-8, 2.4], [-5, 3.3], [-1.5, 3.3], [2, 3.3], [5.5, 3.3], [8.5, 2.8]] as const) SHIP_HULL_SPHERES.push({ c: { x: 0, y: -0.7, z }, r });
for (let z = -14; z <= 14; z += 4) {
  const t = z / SHIP.envelope.halfLength;
  SHIP_HULL_SPHERES.push({ c: { x: 0, y: SHIP.envelope.y, z }, r: SHIP.envelope.radius * Math.sqrt(Math.max(0.15, 1 - t * t)) });
}

/** Emplacements des pannes (repère local) : on les répare en les visant, outil et pièce dans le sac. */
import type { FaultKind } from './state';
export const FAULT_SPOTS: Record<FaultKind, { pos: Vec3; r: number; label: string; tool: string | null; part: string; dur: number }> = {
  leak: { pos: { x: 1.3, y: 1.45, z: 7.4 }, r: 0.3, label: 'Fuite de vapeur', tool: 'cle', part: 'joint', dur: 3 },
  bearing: { pos: { x: -1.58, y: 1.15, z: 9.4 }, r: 0.3, label: 'Palier qui chauffe', tool: null, part: 'burette', dur: 2.5 },
  tear: { pos: { x: 0, y: 4.45, z: 0.2 }, r: 0.6, label: 'Accroc à l\'enveloppe', tool: 'aiguille', part: 'rustine', dur: 3.5 },
  plank: { pos: { x: -3.02, y: 0.12, z: -1.5 }, r: 0.4, label: 'Bordé enfoncé', tool: 'marteau', part: 'tole', dur: 3.5 },
  fuse: { pos: { x: 2.95, y: 1.3, z: 2.45 }, r: 0.22, label: 'Fusible grillé', tool: null, part: 'fusible', dur: 1.5 },
};
/** Graissage de la machine (toujours possible, burette en main) : rattrape un peu d'usure. */
export const GREASE_SPOT: Vec3 = { x: -1.58, y: 1.15, z: 9.4 };

/** Tableau « ÉTAT DU NAVIRE » sur le pavois bâbord de la chaufferie (4 cadrans, voir SHIP_GAUGES.st*). */
export const STATE_BOARD = { x: -3.14, y: 1.45, z: 5.9 };

/** Hélices (rendu + son). */
export const SHIP_PROPS: Vec3[] = [{ x: -5.4, y: 0.6, z: 9.0 }, { x: 5.4, y: 0.6, z: 9.0 }];
