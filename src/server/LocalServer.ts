import { Simulation } from '../shared/sim/Simulation';
import type { ClientCommand } from '../shared/protocol';
import type { GameConnection, PrevPoses } from '../shared/net/connection';
import { DT } from '../shared/constants';

/**
 * Serveur exécuté dans le même processus que le client (mode solo).
 * La boucle à pas fixe est la même que celle qu'utilisera un serveur dédié Node.
 */
export class LocalServer {
  private acc = 0;
  paused = false;
  readonly simStats = { ms: 0, steps: 0 };
  readonly prev: PrevPoses = { ships: {}, players: {}, npcs: [] };
  private constructor(readonly sim: Simulation) {}

  static async start(): Promise<LocalServer> {
    return new LocalServer(await Simulation.create());
  }

  receive(cmd: ClientCommand) { this.sim.handle(cmd); }

  /** Fait avancer la simulation ; retourne la fraction de tick restante. */
  advance(realDt: number): number {
    if (this.paused) { this.simStats.ms = 0; this.simStats.steps = 0; return 1; }
    const t0 = performance.now();
    this.acc += Math.min(realDt, 0.25);
    let n = 0;
    // au plus 4 ticks par image : si la machine décroche, le temps de jeu ralentit
    // au lieu de s'emballer (spirale de la mort)
    while (this.acc >= DT && n < 4) { this.snapshotPrev(); this.sim.step(); this.acc -= DT; n++; }
    if (this.acc > DT * 2) this.acc = DT * 2;
    this.simStats.ms = performance.now() - t0;
    this.simStats.steps = n;
    return this.acc / DT;
  }

  private snapshotPrev() {
    const st = this.sim.state;
    for (const s of Object.values(st.ships)) this.prev.ships[s.id] = { x: s.pos.x, y: s.pos.y, z: s.pos.z, yaw: s.yaw, pitch: s.pitch, roll: s.roll };
    for (const p of Object.values(st.players)) this.prev.players[p.id] = { x: p.pos.x, y: p.pos.y, z: p.pos.z };
    st.npcs.forEach((n, i) => { this.prev.npcs[i] = { x: n.pos.x, y: n.pos.y, z: n.pos.z, yaw: n.yaw }; });
  }

  connect(playerId: string, name: string): GameConnection {
    const server = this;
    server.receive({ kind: 'join', playerId, name });
    return {
      playerId,
      def: server.sim.def,
      prev: server.prev,
      simStats: server.simStats,
      get state() { return server.sim.state; },
      send: (cmd) => server.receive(cmd),
      pump: (dt) => server.advance(dt),
    };
  }
}
