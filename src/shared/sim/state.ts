import type { WeatherState } from './weather';
import type { CityMarket } from './market';
import type { Vec3 } from '../math';
import type { ItemId, ItemStack } from './items';

/** Pannes localisées, à réparer à la main (outil + pièce). */
export type FaultKind = 'leak' | 'bearing' | 'tear' | 'plank' | 'fuse';

/**
 * État dynamique complet du monde. Uniquement des données simples (sérialisables),
 * pour pouvoir être répliqué en multijoueur (snapshots / deltas).
 */
export interface ShipControls {
  rudder: number;       // -1 (bâbord) .. 1 (tribord)
  throttle: number;     // régulateur vapeur 0..1
  reverser: -1 | 0 | 1; // levier de marche
  pilotLit: boolean;    // veilleuse du brûleur (flamme pilote)
  burnerReg: number;    // brûleur régulateur 0..1 (chauffe continue)
  burnerMain: number;   // gros brûleur 0..1 (coup de chauffe)
  ventValve: number;    // soupape du ballon (laisse fuir l'air chaud)
  ballastValve: number; // vidange du lest
  mooringArmed?: boolean; // levier d'amarrage enclenché : amarre seul à l'approche d'un quai
  damper: number;       // registre d'air du foyer (piloté par le régulateur à boules)
  governorSet: number; // tarage du régulateur (bar)
  damperShut: boolean; // levier de fermeture forcée du tirage
  injector: number;     // eau d'alimentation -> chaudière
  alternator: number;   // vapeur -> alternateur
  doorOpen: boolean;    // porte du foyer
  lights: boolean;      // éclairage de bord (interrupteur)
  chestOpen: boolean;
  whistle: number;      // secondes restantes de sifflet
  /** Commandes maintenues au clavier par le pilote (remises à zéro si personne ne tient). */
  blast: boolean;
  ventPull: boolean;
  ballastPull: boolean;
}

export interface ShipState {
  id: string;
  name: string;
  isAI: boolean;
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  yawRate: number;
  /** Assiette visuelle (rad), calculée par la sim pour cohérence entre clients. */
  pitch: number;
  roll: number;
  controls: ShipControls;
  fire: { coal: number; temp: number; lit: boolean };
  /** Circuit primaire (chaudière haute pression) ; reserve : vapeur stockée dans le réservoir
   *  secondaire détendu (kg), reserveP : sa pression (bar). */
  boiler: { water: number; temp: number; pressure: number; damage: number; safetyOpen: boolean; reserve: number; reserveP: number };
  /** pods : orientation des deux nacelles (bâbord, tribord), 0 = poussée vers l'avant, π = vers l'arrière. */
  engine: { rpm: number; crank: number; pods?: [number, number] };
  /** Ballon à air chaud : température intérieure (°C), réserve de gaz des brûleurs (kg), usure de l'enveloppe. */
  /** wet : eau de pluie retenue par l'enveloppe (kg) ; ice : givre pris dans le plafond nuageux (kg). */
  balloon: { temp: number; fuel: number; damage: number; heatKW: number; wet: number; ice: number };
  /** Électricité de bord (accumulateurs 0..1) produite par l'alternateur à vapeur. */
  electric: { charge: number; gen: number; drain: number; lit: boolean };
  tanks: { coal: number; water: number; ballast: number };
  hull: number;
  /** Usure (1 = neuf) : la cale sèche la remet à neuf ; la coque et l'enveloppe sont hull et balloon.damage. */
  wear: { boiler: number; engine: number };
  /** Pannes en cours (une au plus de chaque sorte). */
  faults: FaultKind[];
  /** Confort de bord : disque sur le gramophone (null = arrêté), poêle allumé, cafetière (0..1 prête). */
  comfort: { music: ItemId | 'base' | null; stove: boolean; coffee: number };
  moored: { cityId: string; pier: number; yaw: number } | null;
  cargoSlots: (string | null)[];
  /** Grandeurs dérivées (pour l'affichage des instruments). */
  mass: number;
  lift: number;
  steamFlow: number;
  airspeed: number;
  /** Données d'IA (vaisseaux PNJ). */
  ai?: { state: 'docked' | 'flying'; targetCity: string; targetPier: number; waitUntil: number; path: (Vec3 & { pass?: boolean })[]; speed: number; cargo?: string; total?: number };
}

export type CrateLoc =
  /** Posée dans la halle aux marchandises d'une ville (index dans hub.slots). */
  | { kind: 'city'; cityId: string; slot: number }
  | { kind: 'ship'; shipId: string; slot: number }
  | { kind: 'held'; playerId: string }
  | { kind: 'gone' };

export interface CrateState {
  id: string;
  cargo: string;
  /** Société expéditrice. */
  company: string;
  from: string;
  to: string;
  reward: number;
  mass: number;
  loc: CrateLoc;
  deliveredAt: number | null;
  /** Heure de jeu de publication de l'offre (les offres non prises expirent). */
  postedAt: number;
}

export type Held =
  | { kind: 'none' }
  | { kind: 'coal'; kg: number }
  | { kind: 'crate'; crateId: string };

/** Résultat d'une manœuvre d'installation de quai (voyant allumé sur son compteur). */
export type FacilityCode = 'ok' | 'full' | 'moor' | 'money';

export interface PlayerState {
  id: string;
  name: string;
  pos: Vec3;      // pieds
  velY: number;
  yaw: number;
  pitch: number;
  /** Rotation cumulée imposée par le dirigeable (le client l'ajoute à sa caméra). */
  carryYaw: number;
  grounded: boolean;
  onShip: string | null;
  shipId: string; // dirigeable du joueur
  /** Dirigeable dont le joueur tient la barre (poste de pilotage), sinon null. */
  piloting: string | null;
  held: Held;
  /** Inventaire : cases 0..4 = barre d'objets, 5..12 = sac. sel : case choisie (objet en main). */
  inv: (ItemStack | null)[];
  sel: number;
  /** Satiété et hydratation (1 = repu / désaltéré, 0 = affamé / assoiffé). */
  hunger: number;
  thirst: number;
  /** Réparation en cours (on garde l'œil sur la panne pendant dur secondes). */
  task: { target: string; t: number; dur: number } | null;
  money: number;
  lastCity: string;
  focus: string | null;
  /** 0 = conscient, 1 = noir complet (évanouissement, sommeil). */
  blackout: number;
  choke: number;
  /** Séquence scénarisée en cours (respawn, sommeil). */
  sequence: { kind: 'respawn' | 'sleep' | 'wake' | 'drydock'; t: number; reason: string } | null;
  /** Dernières lignes du carnet de bord (diégétique). */
  log: string[];
  /** Dernier retour d'une installation de quai (affiché sur son cadran). */
  note: { target: string; code: FacilityCode; text: string; kg: number; cost: number; ok: boolean; tick: number } | null;
}

export interface NpcState {
  id: string;
  cityId: string;
  pos: Vec3;
  yaw: number;
  speed: number;
  visible: boolean;
  look: number; // graine d'apparence
  role: 'docker' | 'citizen' | 'merchant' | 'child' | 'keeper' | 'worker' | 'wright' | 'crier' | 'idler';
  path: Vec3[];
  activity: string;
  idleUntil: number;
}

export type GameEventKind =
  | 'coin' | 'shovel' | 'coalIn' | 'explosion' | 'thud' | 'clank' | 'valve'
  | 'bell' | 'crateDown' | 'crateUp' | 'moor' | 'unmoor' | 'fill' | 'splash' | 'ignite' | 'cough'
  /** Éclair (pos = point d'impact) ; strike = foudre sur un dirigeable. */
  | 'lightning' | 'strike' | 'gust'
  /** Refus d'une installation (sonnette sèche, deux coups). */
  | 'deny'
  /** Faim / soif, manger / boire, réparation (cliquetis d'outil), réparation finie, panne. */
  | 'growl' | 'gulp' | 'eat' | 'tool' | 'fixed' | 'fault';

export interface GameEvent { kind: GameEventKind; pos: Vec3; tick: number }

export interface WorldState {
  tick: number;
  /** Temps de jeu en heures depuis le début (jour = floor(/24)). */
  hours: number;
  /** Vent de surface (effets simples) ; le vent local se lit avec windAt(). */
  wind: Vec3;
  weather: WeatherState;
  ships: Record<string, ShipState>;
  players: Record<string, PlayerState>;
  crates: Record<string, CrateState>;
  npcs: NpcState[];
  events: GameEvent[];
  nextId: number;
  /** Marché de chaque ville (demande par marchandise). */
  market: Record<string, CityMarket>;
}
