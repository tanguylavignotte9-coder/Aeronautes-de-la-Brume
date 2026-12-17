import type { ClientCommand } from '../protocol';
import type { WorldState } from '../sim/state';
import type { WorldDef } from '../sim/worldGen';

/**
 * Ce que le client voit du serveur. En solo, c'est un serveur local dans le même
 * processus ; en multijoueur, ce sera une connexion WebSocket recevant des snapshots.
 * Le client ne doit JAMAIS modifier `state` : il n'envoie que des commandes.
 */
export interface GameConnection {
  readonly playerId: string;
  readonly def: WorldDef;
  readonly state: Readonly<WorldState>;
  /** Poses au tick précédent, pour interpoler le rendu entre deux ticks. */
  readonly prev: PrevPoses;
  send(cmd: ClientCommand): void;
  /** Avance le temps (solo : fait tourner la simulation à pas fixe). Retourne l'alpha d'interpolation. */
  pump(realDt: number): number;
  /** Mesures de la dernière avancée de la simulation (diagnostic). */
  readonly simStats: { ms: number; steps: number };
}

export interface PrevPoses {
  ships: Record<string, { x: number; y: number; z: number; yaw: number; pitch: number; roll: number }>;
  players: Record<string, { x: number; y: number; z: number }>;
  npcs: { x: number; y: number; z: number; yaw: number }[];
}
