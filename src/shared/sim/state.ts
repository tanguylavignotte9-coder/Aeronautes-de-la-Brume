import type { Vec3 } from '../math';

/**
 * État dynamique complet du monde. Uniquement des données simples (sérialisables),
 * pour pouvoir être répliqué en multijoueur (snapshots / deltas).
 */
export interface ShipControls {
  rudder: number;       // -1 (bâbord) .. 1 (tribord)
  throttle: number;     // régulateur vapeur 0..1
  reverser: -1 | 0 | 1; // levier de marche
  gasValve: number;     // réservoir -> enveloppe
  ventValve: number;    // enveloppe -> atmosphère
  ballastValve: number; // vidange du lest
  damper: number;       // registre d'air du foyer
  injector: number;     // eau d'alimentation -> chaudière
  compressor: number;   // vapeur -> compresseur (enveloppe -> réservoir)
  doorOpen: boolean;    // porte du foyer
  lantern: boolean;
  whistle: number;      // secondes restantes de sifflet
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
  boiler: { water: number; temp: number; pressure: number; damage: number; safetyOpen: boolean };
  engine: { rpm: number; crank: number };
  gas: { envelope: number; tank: number };
  tanks: { coal: number; water: number; ballast: number };
  hull: number;
  moored: { cityId: string; pier: number; yaw: number } | null;
  cargoSlots: (string | null)[];
  /** Grandeurs dérivées (pour l'affichage des instruments). */
  mass: number;
  lift: number;
  steamFlow: number;
  airspeed: number;
  /** Données d'IA (vaisseaux PNJ). */
  ai?: { state: 'docked' | 'flying'; targetCity: string; targetPier: number; waitUntil: number; path: Vec3[]; speed: number };
}

export type CrateLoc =
  | { kind: 'city'; cityId: string; pier: number; slot: number }
  | { kind: 'ship'; shipId: string; slot: number }
  | { kind: 'held'; playerId: string }
  | { kind: 'gone' };

export interface CrateState {
  id: string;
  cargo: string;
  from: string;
  to: string;
  reward: number;
  mass: number;
  loc: CrateLoc;
  deliveredAt: number | null;
}

export type Held =
  | { kind: 'none' }
  | { kind: 'coal'; kg: number }
  | { kind: 'crate'; crateId: string };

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
  held: Held;
  money: number;
  lastCity: string;
  focus: string | null;
  /** 0 = conscient, 1 = noir complet (évanouissement, sommeil). */
  blackout: number;
  choke: number;
  /** Séquence scénarisée en cours (respawn, sommeil). */
  sequence: { kind: 'respawn' | 'sleep' | 'wake'; t: number; reason: string } | null;
  /** Dernières lignes du carnet de bord (diégétique). */
  log: string[];
}

export interface NpcState {
  id: string;
  cityId: string;
  pos: Vec3;
  yaw: number;
  speed: number;
  visible: boolean;
  look: number; // graine d'apparence
  role: 'docker' | 'citizen' | 'merchant';
  path: Vec3[];
  activity: string;
  idleUntil: number;
}

export type GameEventKind =
  | 'coin' | 'shovel' | 'coalIn' | 'explosion' | 'thud' | 'clank' | 'valve'
  | 'bell' | 'crateDown' | 'crateUp' | 'moor' | 'unmoor' | 'fill' | 'splash' | 'ignite' | 'cough';

export interface GameEvent { kind: GameEventKind; pos: Vec3; tick: number }

export interface WorldState {
  tick: number;
  /** Temps de jeu en heures depuis le début (jour = floor(/24)). */
  hours: number;
  wind: Vec3;
  ships: Record<string, ShipState>;
  players: Record<string, PlayerState>;
  crates: Record<string, CrateState>;
  npcs: NpcState[];
  events: GameEvent[];
  nextId: number;
}
