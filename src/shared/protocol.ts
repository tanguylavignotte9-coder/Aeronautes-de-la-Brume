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
  /** Ajustement continu de la commande visée : +1 (clic gauche maintenu), -1 (clic droit), 0. */
  adjust: number;
}

export type ClientCommand =
  | { kind: 'join'; playerId: string; name: string }
  | { kind: 'input'; playerId: string; input: PlayerInput }
  /** Action ponctuelle sur l'objet visé (E / clic). dir = +1 ou -1 pour les commandes à crans. */
  | { kind: 'use'; playerId: string; dir: 1 | -1 }
  /** Molette sur une commande. */
  | { kind: 'nudge'; playerId: string; amount: number };

export const emptyInput = (): PlayerInput => ({
  moveX: 0, moveZ: 0, run: false, jump: false, yaw: 0, pitch: 0, adjust: 0,
});
