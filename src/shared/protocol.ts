/**
 * Protocole client -> serveur. Le client n'envoie que des INTENTIONS ;
 * la simulation (serveur, local pour le moment) reste autoritaire.
 * Tous les messages sont des objets JSON simples, prêts à passer sur un WebSocket.
 */
export interface PlayerInput {
  /** -1..1 droite/gauche, avant/arrière. */
  moveX: number;
  moveZ: number;
  run: boolean;
  jump: boolean;
  /** Regard (le client est autoritaire sur sa caméra). */
  yaw: number;
  pitch: number;
  /** Commandes du poste de pilotage (si le joueur tient la barre). */
  pilot: PilotInput | null;
}

/** Axes -1..1 (vitesse de déplacement des commandes) et commandes maintenues. */
export interface PilotInput {
  throttle: number;
  rudder: number;
  burnerReg: number;
  blast: boolean;
  vent: boolean;
  ballast: boolean;
}

export type PilotAction = 'exit' | 'reverseUp' | 'reverseDown' | 'whistle' | 'moor' | 'lights';

export type ClientCommand =
  | { kind: 'join'; playerId: string; name: string }
  | { kind: 'input'; playerId: string; input: PlayerInput }
  /** Action ponctuelle sur l'objet visé (E / clic). dir = +1 ou -1 pour les commandes à crans. */
  | { kind: 'use'; playerId: string; dir: 1 | -1 }
  /** Molette sur une commande. */
  | { kind: 'nudge'; playerId: string; amount: number }
  /** Glisser une vanne / un levier (clic maintenu + souris). amount en fraction de la course. */
  | { kind: 'drag'; playerId: string; target: string; amount: number }
  /** Action ponctuelle au poste de pilotage. */
  | { kind: 'pilot'; playerId: string; action: PilotAction }
  /** Barre d'objets : case choisie (0..4), échange de deux cases, jeter, utiliser l'objet en main. */
  | { kind: 'select'; playerId: string; slot: number }
  | { kind: 'swap'; playerId: string; a: number; b: number }
  | { kind: 'drop'; playerId: string; slot: number }
  | { kind: 'useItem'; playerId: string };

export const emptyInput = (): PlayerInput => ({
  moveX: 0, moveZ: 0, run: false, jump: false, yaw: 0, pitch: 0, pilot: null,
});
