import { DT, FOG_TOP, GRAVITY, PLAYER_EYE, REACH, START_HOUR, DAY_LENGTH_S, WORLD_SEED } from '../constants';
import { type Vec3, v3, clamp, localToWorld, worldToLocal, wrapAngle, vadd, vscale, vsub, vdot, rightOf } from '../math';
import { Rng } from '../rng';
import type { ClientCommand, PlayerInput, PilotAction } from '../protocol';
import { emptyInput } from '../protocol';
import type { CrateState, FacilityCode, FaultKind, GameEvent, PlayerState, ShipState, WorldState } from './state';
import { ITEMS, HOTBAR, INV_SIZE, SHOPS, emptyInventory, invAdd, invHas, invTake, type ItemId } from './items';
import { generateWorld, type WorldDef } from './worldGen';
import { PhysicsWorld, initPhysics } from './physicsWorld';
import { SHIP, SHIP_CARGO_SLOTS, SHIP_CONTROLS, CRATE_SIZE, FAULT_SPOTS, GREASE_SPOT, controlDef, type ShipControlDef } from './shipLayout';
import { newShip, coldStart, ambientTemp, stepShipSystems, stepShipMotion, findBerth, BALLOON, FIRE_CAP } from './airship';
import { stepEconomy, cityById, freeHubSlots, initMarket, marketDeliver, GAS_PRICE, WATER_PRICE } from './economy';
import { spawnNpcs, stepNpcs, spawnAiShips, stepAiShip } from './npc';
import { newWeather, stepWeather, type StormCell } from './weather';

const SHOVEL_KG = 3;

/** Cible d'interaction résolue. */
type Target =
  | { kind: 'control'; ship: ShipState; def: ShipControlDef }
  | { kind: 'crate'; crate: CrateState }
  | { kind: 'shipSlot'; ship: ShipState; slot: number }
  | { kind: 'citySlot'; cityId: string; slot: number }
  | { kind: 'facility'; cityId: string; pier: number; what: 'coal' | 'water' | 'gas' }
  | { kind: 'fault'; ship: ShipState; fault: FaultKind | 'grease' }
  | { kind: 'shopItem'; cityId: string; shop: number; item: number }
  | { kind: 'fountain'; cityId: string }
  | { kind: 'yardBell'; cityId: string };

/** Faim et soif : vides en ~18 h et ~12 h de jeu (1 h = 120 s réelles). */
const HUNGER_RATE = 1 / (18 * 120);
const THIRST_RATE = 1 / (12 * 120);
const NEED_LOW = 0.2;

/** Devis de la cale sèche : coque, enveloppe, chaudière, machine, pannes. */
export function yardQuote(s: ShipState): number {
  const w = s.wear ?? { boiler: 1, engine: 1 };
  return Math.round((1 - s.hull) * 140 + s.balloon.damage * 160 + (1 - w.boiler) * 90 + (1 - w.engine) * 70 + (s.faults?.length ?? 0) * 12);
}

/**
 * Simulation autoritaire. Elle ne dépend d'aucun rendu : elle peut tourner
 * dans le client (solo) ou dans un processus serveur Node (multijoueur).
 */
export class Simulation {
  readonly def: WorldDef;
  readonly state: WorldState;
  private phys: PhysicsWorld;
  private rng: Rng;
  private inputs = new Map<string, PlayerInput>();
  private crateSig = new Map<string, string>();
  private focusCache = new Map<string, Target | null>();

  static async create(seed = WORLD_SEED): Promise<Simulation> {
    await initPhysics();
    return new Simulation(seed);
  }

  private constructor(seed: number) {
    this.def = generateWorld(seed);
    this.rng = new Rng(seed ^ 0x9e3779b9);
    this.phys = new PhysicsWorld(this.def);
    this.state = { tick: 0, hours: START_HOUR, wind: v3(2, 0, 1), weather: newWeather(new Rng((Date.now() ^ (seed * 2654435761)) >>> 0)), ships: {}, players: {}, crates: {}, npcs: [], events: [], nextId: 1, market: {} };
    this.state.market = initMarket(this.def, this.rng);
    // la halle n'est pas vide au lever : quelques offres déjà publiées
    for (let k = 0; k < 24; k++) stepEconomy(this.state, this.def, this.rng);
    spawnNpcs(this.state, this.def, this.rng);
    spawnAiShips(this.state, this.def);
    for (const s of Object.values(this.state.ships)) this.phys.addShip(s.id, s.pos, s.yaw);
    // marchandises initiales
    for (let i = 0; i < 40; i++) { this.state.tick = i * 120; stepEconomy(this.state, this.def, this.rng); }
    this.state.tick = 0;
  }

  /* ----------------------------- commandes ----------------------------- */

  handle(cmd: ClientCommand) {
    switch (cmd.kind) {
      case 'join': this.addPlayer(cmd.playerId, cmd.name); break;
      case 'input': this.inputs.set(cmd.playerId, cmd.input); break;
      case 'use': this.use(cmd.playerId, cmd.dir); break;
      case 'nudge': this.nudge(cmd.playerId, cmd.amount); break;
      case 'drag': this.drag(cmd.playerId, cmd.target, cmd.amount); break;
      case 'pilot': this.pilotAction(cmd.playerId, cmd.action); break;
      case 'select': { const p = this.state.players[cmd.playerId]; if (p && cmd.slot >= 0 && cmd.slot < HOTBAR) p.sel = cmd.slot | 0; break; }
      case 'swap': {
        const p = this.state.players[cmd.playerId];
        const a = cmd.a | 0, b = cmd.b | 0;
        if (!p || a === b || a < 0 || b < 0 || a >= INV_SIZE || b >= INV_SIZE) break;
        [p.inv[a], p.inv[b]] = [p.inv[b], p.inv[a]];
        break;
      }
      case 'drop': {
        const p = this.state.players[cmd.playerId];
        const st = p?.inv[cmd.slot | 0];
        if (!p || !st) break;
        p.inv[cmd.slot | 0] = null;
        this.log(p, `Jeté : ${ITEMS[st.id].name}${st.n > 1 ? ` ×${st.n}` : ''}.`);
        break;
      }
      case 'useItem': this.useItem(cmd.playerId); break;
    }
  }

  /** Point d'apparition : dans les quartiers, à côté de la couchette, tourné vers l'escalier. */
  private quartersSpawn(s: ShipState): { pos: Vec3; yaw: number } {
    return { pos: localToWorld(v3(-0.8, SHIP.lowerDeckY + 0.05, -4.6), s.pos, s.yaw), yaw: s.yaw - Math.PI / 2 };
  }

  private addPlayer(id: string, name: string) {
    if (this.state.players[id]) return;
    const city = this.def.cities[0];
    const pierIdx = 0;
    const pier = city.piers[pierIdx];
    const shipId = `ship-${id}`;
    const ship = newShip(shipId, 'L\'Albatros', pier.berth.pos, pier.berth.yaw, false);
    ship.moored = { cityId: city.id, pier: pierIdx, yaw: pier.berth.yaw };
    coldStart(ship, ambientTemp(this.state, ship.pos));
    this.state.ships[shipId] = ship;
    this.phys.addShip(shipId, ship.pos, ship.yaw);
    const spawn = this.quartersSpawn(ship);
    const feet = spawn.pos;
    const p: PlayerState = {
      id, name, pos: feet, velY: 0, yaw: spawn.yaw, pitch: 0, carryYaw: 0, grounded: true, onShip: shipId, shipId, piloting: null,
      held: { kind: 'none' }, inv: emptyInventory(), sel: 0, hunger: 0.8, thirst: 0.75, task: null, money: 60, lastCity: city.id, focus: null, blackout: 1, choke: 0,
      sequence: { kind: 'wake', t: 0, reason: '' }, log: [], note: null,
    };
    invAdd(p.inv, 'pain', 2); invAdd(p.inv, 'eau', 2); invAdd(p.inv, 'cle');
    this.state.players[id] = p;
    this.phys.addPlayer(id, feet);
    this.log(p, `Réveil à bord de l'Albatros, amarré à ${city.name}.`);
    this.log(p, `Bourse : ${p.money} couronnes.`);
  }

  /* ------------------------------- tick -------------------------------- */

  step() {
    const w = this.state;
    w.tick++;
    w.hours += (DT * 24) / DAY_LENGTH_S;
    stepWeather(w, {
      rng: this.rng,
      anchors: Object.values(w.ships).filter((s) => !s.isAI).map((s) => s.pos),
      bolt: (cell, x, z) => this.lightning(cell, x, z),
    });
    w.events = w.events.filter((e) => w.tick - e.tick < 120);

    // dirigeables : mémoriser la pose précédente pour transporter les passagers
    const prev = new Map<string, { pos: Vec3; yaw: number }>();
    for (const s of Object.values(w.ships)) prev.set(s.id, { pos: { ...s.pos }, yaw: s.yaw });

    // commandes maintenues au clavier : relâchées si personne ne tient la barre
    for (const s of Object.values(w.ships)) {
      if (!Object.values(w.players).some((p) => p.piloting === s.id)) {
        s.controls.blast = false; s.controls.ventPull = false; s.controls.ballastPull = false;
      }
    }
    for (const s of Object.values(w.ships)) {
      if (s.ai) { stepAiShip(s, w, this.def, this.rng); continue; }
      const passengers = Object.values(w.players).filter((p) => p.onShip === s.id).length * 80
        + Object.values(w.players).filter((p) => p.onShip === s.id && p.held.kind === 'crate').reduce((m, p) => m + (p.held.kind === 'crate' ? w.crates[p.held.crateId]?.mass ?? 0 : 0), 0);
      const ctx = {
        world: w, def: this.def, passengers, emit: (k: GameEvent['kind'], pos: Vec3) => this.emit(k, pos),
        rand: () => this.rng.next(),
        note: (ship: ShipState, text: string) => { for (const p of Object.values(w.players)) if (p.onShip === ship.id) this.log(p, text); },
      };
      stepShipSystems(s, ctx);
      stepShipMotion(s, ctx);
      if (s.controls.mooringArmed && !s.moored) {
        const b = findBerth(this.def, s, w, 5.5, 0.8, 3.5);
        if (b) {
          s.moored = b; s.controls.mooringArmed = false;
          this.emit('moor', s.pos);
          for (const p of Object.values(w.players)) if (p.onShip === s.id) { p.lastCity = b.cityId; this.log(p, `Amarré à ${cityById(this.def, b.cityId).name}.`); }
        }
      }
      if (s.boiler.damage >= 1) this.explode(s);
    }
    for (const s of Object.values(w.ships)) this.phys.setShipPose(s.id, s.pos, s.yaw);
    this.syncCrates();
    this.phys.step();

    for (const p of Object.values(w.players)) this.stepPlayer(p, prev);
    stepEconomy(w, this.def, this.rng);
    stepNpcs(w, this.def, this.rng);
    // caisses livrées : les dockers les emportent
    for (const c of Object.values(w.crates)) {
      if (c.deliveredAt !== null && w.tick - c.deliveredAt > 60 * 8) { c.loc = { kind: 'gone' }; delete w.crates[c.id]; }
    }
  }

  private stepPlayer(p: PlayerState, prev: Map<string, { pos: Vec3; yaw: number }>) {
    const input = this.inputs.get(p.id) ?? emptyInput();
    p.yaw = input.yaw; p.pitch = input.pitch;

    // transport par le pont du dirigeable
    if (p.onShip) {
      const s = this.state.ships[p.onShip];
      const pv = prev.get(p.onShip);
      if (s && pv) {
        const local = worldToLocal(p.pos, pv.pos, pv.yaw);
        p.pos = localToWorld(local, s.pos, s.yaw);
        const dy = wrapAngle(s.yaw - pv.yaw);
        p.yaw += dy;
        p.carryYaw += dy;
      }
    }

    if (p.sequence) { p.piloting = null; p.task = null; this.stepSequence(p); return; }

    this.stepNeeds(p, input);
    if (p.piloting) {
      this.stepPilot(p, input);
    } else this.walk(p, input);

    // focus
    const target = this.findTarget(p);
    this.focusCache.set(p.id, target);
    p.focus = target ? targetId(target) : null;
    this.stepTask(p, target);
  }

  /** Faim et soif : lentes, jamais mortelles ; en dessous de 20 % on court moins vite. */
  private stepNeeds(p: PlayerState, input: PlayerInput) {
    const running = input.run && (input.moveX || input.moveZ) && !p.piloting;
    const h0 = p.hunger, t0 = p.thirst;
    p.hunger = Math.max(0, p.hunger - HUNGER_RATE * DT);
    p.thirst = Math.max(0, p.thirst - THIRST_RATE * DT * (running ? 1.6 : 1));
    if (h0 >= 0.25 && p.hunger < 0.25) this.log(p, 'Le ventre gargouille : il faudrait manger.');
    if (t0 >= 0.25 && p.thirst < 0.25) this.log(p, 'La gorge est sèche : il faudrait boire.');
    // rappels sonores, espacés
    const low = Math.min(p.hunger, p.thirst);
    if (low < NEED_LOW && this.state.tick % (60 * 35) === (p.id.length * 97) % (60 * 35)) this.emit('growl', p.pos);
  }

  /** Réparation en cours : il faut garder l'œil sur la panne. */
  private stepTask(p: PlayerState, target: Target | null) {
    const task = p.task;
    if (!task) return;
    if (!target || targetId(target) !== task.target || target.kind !== 'fault') { p.task = null; return; }
    const prev = task.t;
    task.t += DT;
    const spot = localToWorld(target.fault === 'grease' ? GREASE_SPOT : FAULT_SPOTS[target.fault].pos, target.ship.pos, target.ship.yaw);
    if (Math.floor(prev * 2.5) !== Math.floor(task.t * 2.5)) this.emit('tool', spot);
    if (task.t < task.dur) return;
    p.task = null;
    const s = target.ship;
    if (target.fault === 'grease') {
      if (!invTake(p.inv, 'burette', true)) return;
      s.wear.engine = Math.min(0.9, Math.max(s.wear.engine, s.wear.engine + 0.12));
      this.emit('fixed', spot);
      this.log(p, 'Machine graissée : elle tourne plus rond.');
      return;
    }
    const def = FAULT_SPOTS[target.fault];
    if (!invTake(p.inv, def.part as ItemId, true)) return;
    s.faults = s.faults.filter((f) => f !== target.fault);
    if (target.fault === 'plank') s.hull = Math.min(1, s.hull + 0.12);
    if (target.fault === 'tear') s.balloon.damage = Math.max(0, s.balloon.damage - 0.08);
    this.emit('fixed', spot);
    this.log(p, `Réparé : ${def.label.toLowerCase()}.`);
  }

  /** Objet choisi dans la barre : manger, boire (les gadgets agissent côté client). */
  private useItem(playerId: string) {
    const p = this.state.players[playerId];
    if (!p || p.sequence) return;
    const st = p.inv[p.sel];
    if (!st) return;
    const d = ITEMS[st.id];
    if (d.cat !== 'vivres') return;
    if (st.uses !== undefined && st.uses <= 0) { this.log(p, `${d.name} : vide. Le remplir au poêle de bord.`); this.emit('deny', p.pos); return; }
    if ((d.food ?? 0) > 0 && p.hunger > 0.97 && !(d.drink && d.drink > 0 && p.thirst < 0.95)) { this.log(p, 'Plus faim.'); return; }
    if (!d.food && (d.drink ?? 0) > 0 && p.thirst > 0.97) { this.log(p, 'Plus soif.'); return; }
    invTake(p.inv, st.id, true);
    p.hunger = clamp(p.hunger + (d.food ?? 0), 0, 1);
    p.thirst = clamp(p.thirst + (d.drink ?? 0), 0, 1);
    this.emit((d.food ?? 0) > (d.drink ?? 0) ? 'eat' : 'gulp', p.pos);
  }

  /** Au poste : le joueur reste devant la barre, le clavier manœuvre les commandes. */
  private stepPilot(p: PlayerState, input: PlayerInput) {
    const s = this.state.ships[p.piloting!];
    if (!s) { p.piloting = null; return; }
    p.pos = localToWorld(SHIP.standPoint, s.pos, s.yaw);
    p.velY = 0; p.grounded = true; p.onShip = s.id; p.choke = 0;
    this.phys.teleportPlayer(p.id, p.pos);
    const pi = input.pilot;
    const c = s.controls;
    if (!pi) { c.blast = c.ventPull = c.ballastPull = false; return; }
    const before = [c.rudder, c.throttle, c.burnerReg];
    // cran du zéro : la barre marque un temps d'arrêt quand elle passe au milieu
    const hold = this.rudderHold.get(s.id) ?? 0;
    if (pi.rudder === 0) this.rudderHold.set(s.id, 0);
    else if (c.rudder === 0 && hold < 0.3) this.rudderHold.set(s.id, hold + DT);
    else {
      const r0 = c.rudder;
      c.rudder = clamp(c.rudder + pi.rudder * 0.7 * DT, -1, 1);
      if (r0 !== 0 && Math.sign(r0) !== Math.sign(c.rudder)) {
        c.rudder = 0; this.rudderHold.set(s.id, 0);
        this.emit('clank', localToWorld(SHIP.standPoint, s.pos, s.yaw));
      }
    }
    c.throttle = clamp(c.throttle + pi.throttle * 0.45 * DT, 0, 1);
    c.burnerReg = clamp(c.burnerReg + pi.burnerReg * 0.35 * DT, 0, 1);
    const after = [c.rudder, c.throttle, c.burnerReg];
    if (before.some((v, i) => Math.floor(v * 8) !== Math.floor(after[i] * 8))) this.emit('valve', s.pos);
    c.blast = pi.blast && c.pilotLit;
    c.ventPull = pi.vent;
    c.ballastPull = pi.ballast && s.tanks.ballast > 0;
  }

  private walk(p: PlayerState, input: PlayerInput) {
    // déplacement
    const weak = Math.min(p.hunger, p.thirst) < NEED_LOW;
    const speed = (input.run ? (weak ? 3.9 : 5.2) : 2.8) * (p.held.kind === 'crate' ? 0.6 : 1);
    const mx = clamp(input.moveX, -1, 1), mz = clamp(input.moveZ, -1, 1);
    const len = Math.hypot(mx, mz) || 1;
    const fwd = v3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    const right = rightOf(p.yaw);
    const h = vscale(vadd(vscale(right, mx / len), vscale(fwd, mz / len)), speed * DT * (mx || mz ? 1 : 0));
    p.velY -= GRAVITY * DT;
    if (p.grounded && input.jump && p.held.kind !== 'crate') p.velY = 4.2;
    const res = this.phys.movePlayer(p.id, p.pos, v3(h.x, p.velY * DT, h.z));
    p.pos = res.feet;
    p.grounded = res.grounded;
    if (p.grounded && p.velY < 0) p.velY = -0.5;
    if (res.blockedUp && p.velY > 0) p.velY = 0;

    const g = this.phys.groundOwner(p.id, p.pos);
    if (g) p.onShip = g.kind === 'ship' ? g.id : g.kind === 'crate' ? this.crateShip(g.id) : null;
    else if (p.grounded) p.onShip = null;

    // brume toxique
    const eye = p.pos.y + PLAYER_EYE;
    if (eye < FOG_TOP) {
      p.choke += DT;
      if (Math.floor((p.choke - DT) * 1.5) !== Math.floor(p.choke * 1.5)) this.emit('cough', p.pos);
      p.blackout = clamp(p.choke / 5, 0, 1);
      if (p.choke > 5 || p.pos.y < FOG_TOP - 40) this.startRespawn(p, 'La brume vous a emporté. Des aéronautes vous ont repêché.');
    } else {
      p.choke = Math.max(0, p.choke - DT * 2);
      p.blackout = clamp(p.choke / 5, 0, 1);
    }
  }

  private pilotAction(playerId: string, action: PilotAction) {
    const p = this.state.players[playerId];
    if (!p || !p.piloting || p.sequence) return;
    const s = this.state.ships[p.piloting];
    if (!s) return;
    const c = s.controls;
    switch (action) {
      case 'exit': {
        p.piloting = null;
        // un pas en arrière de la barre
        p.pos = localToWorld(v3(0, 0.35, -6.0), s.pos, s.yaw);
        this.phys.teleportPlayer(p.id, p.pos);
        c.blast = c.ventPull = c.ballastPull = false;
        this.emit('clank', s.pos);
        break;
      }
      case 'reverseUp': c.reverser = clamp(c.reverser + 1, -1, 1) as -1 | 0 | 1; this.emit('clank', s.pos); break;
      case 'reverseDown': c.reverser = clamp(c.reverser - 1, -1, 1) as -1 | 0 | 1; this.emit('clank', s.pos); break;
      case 'whistle': this.useControl(p, s, controlDef('whistle')!, 1); break;
      case 'moor': this.useControl(p, s, controlDef('mooring')!, 1); break;
      case 'lights': this.useControl(p, s, controlDef('lights')!, 1); break;
    }
  }

  /** Temps passé au cran zéro de la barre, par navire. */
  private rudderHold = new Map<string, number>();

  /** Accumulateur de glissé pour les commandes à crans (levier de marche). */
  private notchAcc = new Map<string, number>();

  private drag(playerId: string, target: string, amount: number) {
    const p = this.state.players[playerId];
    if (!p || p.sequence || !Number.isFinite(amount)) return;
    const t = this.focusCache.get(playerId);
    if (!t || t.kind !== 'control' || targetId(t) !== target || t.ship.ai) return;
    const d = t.def, c = t.ship.controls;
    amount = clamp(amount, -0.5, 0.5);
    if (d.continuous) {
      const k = d.continuous.key;
      const before = c[k];
      c[k] = clamp(before + amount * (d.continuous.max - d.continuous.min), d.continuous.min, d.continuous.max);
      if (Math.floor(before * 8) !== Math.floor(c[k] * 8)) this.emit('valve', localToWorld(d.pos, t.ship.pos, t.ship.yaw));
    } else if (d.kind === 'reverser') {
      let acc = (this.notchAcc.get(playerId) ?? 0) + amount;
      if (Math.abs(acc) > 0.3) {
        const before = c.reverser;
        c.reverser = clamp(c.reverser + Math.sign(acc), -1, 1) as -1 | 0 | 1;
        if (before !== c.reverser) this.emit('clank', localToWorld(d.pos, t.ship.pos, t.ship.yaw));
        acc = 0;
      }
      this.notchAcc.set(playerId, acc);
    }
  }

  private crateShip(crateId: string): string | null {
    const c = this.state.crates[crateId];
    return c?.loc.kind === 'ship' ? c.loc.shipId : null;
  }

  /* --------------------------- interactions ---------------------------- */

  private findTarget(p: PlayerState): Target | null {
    const eye = v3(p.pos.x, p.pos.y + PLAYER_EYE, p.pos.z);
    const cp = Math.cos(p.pitch);
    const dir = v3(-Math.sin(p.yaw) * cp, Math.sin(p.pitch), -Math.cos(p.yaw) * cp);
    let best: { t: number; target: Target; r: number } | null = null;
    const consider = (pos: Vec3, r: number, target: Target) => {
      const oc = vsub(pos, eye);
      const t = vdot(oc, dir);
      if (t < 0 || t > REACH + r) return;
      const d2 = vdot(oc, oc) - t * t;
      if (d2 > r * r) return;
      if (!best || t < best.t) best = { t, target, r };
    };
    const w = this.state;
    for (const s of Object.values(w.ships)) {
      if (Math.hypot(s.pos.x - eye.x, s.pos.z - eye.z) > 30) continue;
      for (const d of SHIP_CONTROLS) consider(localToWorld(d.pos, s.pos, s.yaw), d.radius, { kind: 'control', ship: s, def: d });
      if (!s.isAI) {
        for (const f of s.faults ?? []) consider(localToWorld(FAULT_SPOTS[f].pos, s.pos, s.yaw), FAULT_SPOTS[f].r, { kind: 'fault', ship: s, fault: f });
        const sel = p.inv[p.sel];
        if (sel?.id === 'burette' && !(s.faults ?? []).includes('bearing')) consider(localToWorld(GREASE_SPOT, s.pos, s.yaw), 0.3, { kind: 'fault', ship: s, fault: 'grease' });
      }
      if (p.held.kind === 'crate') {
        SHIP_CARGO_SLOTS.forEach((sl, i) => { if (!s.cargoSlots[i]) consider(localToWorld(v3(sl.x, 0.3, sl.z), s.pos, s.yaw), 0.6, { kind: 'shipSlot', ship: s, slot: i }); });
      }
    }
    for (const c of Object.values(w.crates)) {
      if (c.loc.kind === 'held' || c.loc.kind === 'gone' || c.deliveredAt !== null) continue;
      const pos = this.cratePos(c);
      if (pos) consider(v3(pos.x, pos.y + CRATE_SIZE / 2, pos.z), CRATE_SIZE * 0.62, { kind: 'crate', crate: c });
    }
    for (const city of this.def.cities) {
      if (Math.hypot(city.center.x - eye.x, city.center.z - eye.z) > city.half + 140) continue;
      city.piers.forEach((pier, pi) => {
        if (Math.hypot(pier.root.x - eye.x, pier.root.z - eye.z) > pier.length + 6) return;
        consider(pier.coalChute, 0.45, { kind: 'facility', cityId: city.id, pier: pi, what: 'coal' });
        consider(pier.waterPipe, 0.4, { kind: 'facility', cityId: city.id, pier: pi, what: 'water' });
        consider(pier.gasPump, 0.4, { kind: 'facility', cityId: city.id, pier: pi, what: 'gas' });
      });
      city.shops.forEach((sh, si) => {
        if (Math.hypot(sh.pos.x - eye.x, sh.pos.z - eye.z) > 12) return;
        sh.items.forEach((it, ii) => consider(it.pos, 0.2, { kind: 'shopItem', cityId: city.id, shop: si, item: ii }));
      });
      consider(v3(city.fountain.x, city.fountain.y + 0.9, city.fountain.z), 0.45, { kind: 'fountain', cityId: city.id });
      consider(city.yard.bell, 0.25, { kind: 'yardBell', cityId: city.id });
      if (p.held.kind === 'crate' && Math.hypot(city.hub.center.x - eye.x, city.hub.center.z - eye.z) < city.hub.halfLen + 12) {
        for (const si of freeHubSlots(w, city)) {
          const sl = city.hub.slots[si].pos;
          consider(v3(sl.x, sl.y + 0.3, sl.z), 0.6, { kind: 'citySlot', cityId: city.id, slot: si });
        }
      }
    }
    if (!best) return null;
    const b = best as { t: number; target: Target; r: number };
    const hit = this.phys.rayDistance(p.id, eye, dir, b.t + 0.1);
    if (hit.dist < b.t - b.r - 0.15) {
      const own = b.target.kind === 'crate' && hit.owner?.kind === 'crate' && hit.owner.id === b.target.crate.id;
      if (!own) return null;
    }
    return b.target;
  }

  cratePos(c: CrateState): Vec3 | null {
    if (c.loc.kind === 'city') {
      const loc = c.loc;
      const city = this.def.cities.find((x) => x.id === loc.cityId);
      return city ? { ...city.hub.slots[loc.slot].pos } : null;
    }
    if (c.loc.kind === 'ship') {
      const s = this.state.ships[c.loc.shipId];
      return s ? localToWorld(SHIP_CARGO_SLOTS[c.loc.slot], s.pos, s.yaw) : null;
    }
    return null;
  }

  private use(playerId: string, dir: 1 | -1) {
    const p = this.state.players[playerId];
    if (!p || p.sequence) return;
    const t = this.findTarget(p);
    if (!t) {
      // lâcher une pelletée dans le vide
      if (p.held.kind === 'coal') { p.held = { kind: 'none' }; this.emit('shovel', p.pos); }
      else this.useItem(playerId);
      return;
    }
    switch (t.kind) {
      case 'control': return this.useControl(p, t.ship, t.def, dir);
      case 'crate': {
        if (p.held.kind !== 'none') return;
        const c = t.crate;
        if (c.loc.kind === 'ship') this.state.ships[c.loc.shipId].cargoSlots[c.loc.slot] = null;
        c.loc = { kind: 'held', playerId: p.id };
        p.held = { kind: 'crate', crateId: c.id };
        this.emit('crateUp', p.pos);
        return;
      }
      case 'shipSlot': {
        if (p.held.kind !== 'crate') return;
        const c = this.state.crates[p.held.crateId];
        c.loc = { kind: 'ship', shipId: t.ship.id, slot: t.slot };
        t.ship.cargoSlots[t.slot] = c.id;
        p.held = { kind: 'none' };
        this.emit('crateDown', p.pos);
        return;
      }
      case 'citySlot': {
        if (p.held.kind !== 'crate') return;
        const c = this.state.crates[p.held.crateId];
        c.loc = { kind: 'city', cityId: t.cityId, slot: t.slot };
        p.held = { kind: 'none' };
        this.emit('crateDown', p.pos);
        const city = cityById(this.def, t.cityId);
        // livraison : déposée à la réception de la ville destinataire
        if (c.to === t.cityId && c.deliveredAt === null && city.hub.slots[t.slot].reception) {
          c.deliveredAt = this.state.tick;
          p.money += c.reward;
          marketDeliver(this.state, c.to, c.cargo, c.mass);
          this.emit('coin', p.pos);
          this.log(p, `Livré : ${c.cargo} (${c.company}) à ${city.name}, +${c.reward} c.`);
        }
        return;
      }
      case 'facility': return this.useFacility(p, t);
      case 'fault': return this.startRepair(p, t);
      case 'shopItem': return this.buy(p, t);
      case 'fountain': {
        if (p.thirst > 0.97) { this.log(p, 'Plus soif.'); return; }
        p.thirst = Math.min(1, p.thirst + 0.4);
        this.emit('gulp', p.pos);
        return;
      }
      case 'yardBell': return this.drydock(p, t.cityId);
    }
  }

  private startRepair(p: PlayerState, t: Extract<Target, { kind: 'fault' }>) {
    if (p.task) return;
    if (t.fault === 'grease') {
      if (!invHas(p.inv, 'burette')) { this.log(p, 'La burette est vide.'); this.emit('deny', p.pos); return; }
      p.task = { target: targetId(t), t: 0, dur: 2.5 };
      return;
    }
    const def = FAULT_SPOTS[t.fault];
    const miss: string[] = [];
    if (def.tool && !invHas(p.inv, def.tool as ItemId)) miss.push(ITEMS[def.tool as ItemId].name.toLowerCase());
    if (!invHas(p.inv, def.part as ItemId)) miss.push(ITEMS[def.part as ItemId].name.toLowerCase());
    if (miss.length) { this.log(p, `${def.label} : il manque ${miss.join(' et ')} (chandlerie, quincaillerie).`); this.emit('deny', p.pos); return; }
    p.task = { target: targetId(t), t: 0, dur: def.dur };
  }

  private buy(p: PlayerState, t: Extract<Target, { kind: 'shopItem' }>) {
    const city = cityById(this.def, t.cityId);
    const sh = city.shops[t.shop];
    const id = sh.items[t.item].id;
    const d = ITEMS[id];
    if (p.money < d.price) { this.log(p, `${d.name} : ${d.price} c., bourse trop légère.`); this.emit('deny', sh.items[t.item].pos); return; }
    if (!invAdd(p.inv, id)) { this.log(p, 'Sac plein.'); this.emit('deny', sh.items[t.item].pos); return; }
    p.money -= d.price;
    this.emit('coin', sh.items[t.item].pos);
    this.log(p, `Acheté : ${d.name}, -${d.price} c. (${SHOPS[sh.kind].name})`);
  }

  /** Cloche de la cale sèche : révision complète, payée, pendant ~2 h. */
  private drydock(p: PlayerState, cityId: string) {
    const s = this.state.ships[p.shipId];
    const city = cityById(this.def, cityId);
    this.emit('bell', city.yard.bell);
    if (!s || s.moored?.cityId !== cityId || s.moored.pier !== city.yard.pier) { this.log(p, 'Cale sèche : amenez d\'abord votre navire au ber de radoub.'); return; }
    const cost = yardQuote(s);
    if (cost < 3) { this.log(p, 'Le contremaître : « Rien à faire, il est comme neuf ! »'); return; }
    if (p.money < cost) { this.log(p, `Révision : ${cost} c. Bourse insuffisante — réparez vous-même avec les pièces de la chandlerie.`); this.emit('deny', city.yard.bell); return; }
    p.money -= cost;
    this.log(p, `Révision complète en cale sèche, -${cost} c.`);
    p.sequence = { kind: 'drydock', t: 0, reason: '' };
  }

  private useControl(p: PlayerState, s: ShipState, d: ShipControlDef, dir: 1 | -1) {
    const c = s.controls;
    if (s.ai) return;
    switch (d.kind) {
      case 'reverser':
        c.reverser = clamp(c.reverser + dir, -1, 1) as -1 | 0 | 1;
        this.emit('clank', s.pos);
        break;
      case 'mooring':
        if (s.moored) {
          s.moored = null; c.mooringArmed = false;
          this.emit('unmoor', s.pos);
          this.log(p, 'Amarres larguées.');
        } else {
          // enclenché, le levier attend : les amarres partent seules à ~5 m d'un poste libre
          c.mooringArmed = !c.mooringArmed;
          this.emit('clank', localToWorld(d.pos, s.pos, s.yaw));
          this.log(p, c.mooringArmed ? 'Amarrage enclenché : approchez un quai, les amarres partiront à 5 m.' : 'Amarrage désenclenché.');
        }
        break;
      case 'whistle': c.whistle = 1.4; break;
      case 'damper':
        c.damperShut = !c.damperShut;
        this.emit('clank', localToWorld(d.pos, s.pos, s.yaw));
        this.log(p, c.damperShut ? 'Tirage fermé : le feu va s\'étouffer.' : 'Tirage rendu au régulateur.');
        break;
      case 'lights': c.lights = !c.lights; this.emit('clank', localToWorld(d.pos, s.pos, s.yaw)); break;
      case 'chest': c.chestOpen = !c.chestOpen; this.emit('clank', localToWorld(d.pos, s.pos, s.yaw)); break;
      case 'helm': {
        if (Object.values(this.state.players).some((o) => o !== p && o.piloting === s.id)) break;
        if (p.held.kind === 'crate') break;
        if (p.held.kind === 'coal') p.held = { kind: 'none' };
        p.piloting = s.id;
        this.emit('clank', localToWorld(d.pos, s.pos, s.yaw));
        break;
      }
      case 'pilotLight':
        if (c.pilotLit) { c.pilotLit = false; this.emit('clank', localToWorld(SHIP.burner, s.pos, s.yaw)); }
        else if (s.balloon.fuel > 0) { c.pilotLit = true; this.emit('ignite', localToWorld(SHIP.burner, s.pos, s.yaw)); }
        else this.emit('cough', localToWorld(SHIP.burner, s.pos, s.yaw));
        break;
      case 'bunk':
        if (!s.moored) { this.log(p, 'Impossible de dormir sans être amarré.'); break; }
        p.sequence = { kind: 'sleep', t: 0, reason: '' };
        break;
      case 'furnace':
        if (p.held.kind === 'coal') {
          if (s.fire.coal + p.held.kg > FIRE_CAP + 0.5) { this.log(p, 'Le foyer est plein.'); this.emit('clank', localToWorld(d.pos, s.pos, s.yaw)); break; }
          s.fire.coal += p.held.kg;
          p.held = { kind: 'none' };
          this.emit('coalIn', localToWorld(d.pos, s.pos, s.yaw));
        } else if (!s.fire.lit && s.fire.coal > 0) {
          s.fire.lit = true;
          s.fire.temp = Math.max(s.fire.temp, 260);
          this.emit('ignite', localToWorld(d.pos, s.pos, s.yaw));
        } else {
          c.doorOpen = !c.doorOpen;
          this.emit('clank', localToWorld(d.pos, s.pos, s.yaw));
        }
        break;
      case 'coalBunker':
        if (p.held.kind === 'none' && s.tanks.coal >= 0.5) {
          const kg = Math.min(SHOVEL_KG, s.tanks.coal);
          s.tanks.coal -= kg;
          p.held = { kind: 'coal', kg };
          this.emit('shovel', localToWorld(d.pos, s.pos, s.yaw));
        }
        break;
      case 'tap': {
        if (s.tanks.water < 2) { this.log(p, 'Le réservoir d\'eau est vide.'); this.emit('deny', localToWorld(d.pos, s.pos, s.yaw)); break; }
        if (p.thirst > 0.97) { this.log(p, 'Plus soif.'); break; }
        s.tanks.water -= 2;
        p.thirst = Math.min(1, p.thirst + 0.35);
        this.emit('gulp', localToWorld(d.pos, s.pos, s.yaw));
        break;
      }
      case 'stove': {
        const cf = s.comfort;
        const at = localToWorld(d.pos, s.pos, s.yaw);
        const sel = p.inv[p.sel];
        if (!cf.stove) { cf.stove = true; this.emit('ignite', at); this.log(p, 'Poêle allumé : le café sera prêt dans un moment.'); break; }
        if (cf.coffee < 1) { cf.stove = false; this.emit('clank', at); this.log(p, 'Poêle éteint.'); break; }
        if (sel?.id === 'thermos') { sel.uses = ITEMS.thermos.uses; cf.coffee = 0; this.emit('gulp', at); this.log(p, 'Thermos rempli de café chaud.'); break; }
        cf.coffee = 0;
        p.thirst = Math.min(1, p.thirst + 0.25);
        this.emit('gulp', at);
        this.log(p, 'Une tasse de café brûlant. Ça réchauffe.');
        break;
      }
      case 'gramophone': {
        const cf = s.comfort;
        const owned = (['disque_valse', 'disque_java', 'disque_marche'] as ItemId[]).filter((k) => invHas(p.inv, k));
        const list: (ItemId | 'base' | null)[] = [null, 'base', ...owned];
        const i = list.indexOf(cf.music);
        cf.music = list[(i + 1) % list.length];
        this.emit('clank', localToWorld(d.pos, s.pos, s.yaw));
        break;
      }
      default:
        break;
    }
  }

  private useFacility(p: PlayerState, t: Extract<Target, { kind: 'facility' }>) {
    const ship = this.state.ships[p.shipId];
    const city = cityById(this.def, t.cityId);
    const pier = city.piers[t.pier];
    const at = t.what === 'coal' ? pier.coalChute : t.what === 'water' ? pier.waterPipe : pier.gasPump;
    const target = `pier:${t.cityId}:${t.pier}:${t.what}`;
    // le compteur de l'installation garde trace de la dernière manœuvre (voyants, tambours)
    const say = (code: FacilityCode, text: string, kg = 0, cost = 0) => {
      p.note = { target, code, text, kg, cost, ok: code === 'ok', tick: this.state.tick };
      if (code !== 'ok') this.emit('deny', at);
    };
    if (!ship?.moored || ship.moored.cityId !== t.cityId || ship.moored.pier !== t.pier) return say('moor', 'Navire non amarré à ce quai.');
    if (t.what === 'coal') {
      const room = SHIP.caps.coal - ship.tanks.coal;
      if (room < 1) return say('full', 'Soute déjà pleine.');
      const kg = Math.min(room, Math.floor(p.money / city.coalPrice));
      if (kg < 1) return say('money', 'Bourse insuffisante pour du charbon.');
      const cost = Math.ceil(kg * city.coalPrice);
      ship.tanks.coal += kg; p.money -= cost;
      this.emit('fill', at);
      say('ok', '', kg, cost);
      this.log(p, `Charbon : +${Math.round(kg)} kg, -${cost} c.`);
    } else if (t.what === 'water') {
      const kg = Math.max(0, SHIP.caps.water - ship.tanks.water) + Math.max(0, SHIP.caps.ballast - ship.tanks.ballast);
      const cost = Math.ceil(kg * WATER_PRICE);
      if (kg < 1) return say('full', 'Réservoirs déjà pleins.');
      if (cost > p.money) return say('money', `Bourse insuffisante pour l'eau (${cost} c.).`);
      ship.tanks.water = SHIP.caps.water; ship.tanks.ballast = SHIP.caps.ballast; p.money -= cost;
      this.emit('fill', at);
      say('ok', '', kg, cost);
      this.log(p, `Eau et lest remplis, -${cost} c.`);
    } else {
      const room = SHIP.caps.fuel - ship.balloon.fuel;
      if (room < 1) return say('full', 'Bouteilles de gaz déjà pleines.');
      const kg = Math.min(room, Math.floor(p.money / GAS_PRICE));
      if (kg < 1) return say('money', 'Bourse insuffisante pour du gaz.');
      const cost = Math.ceil(kg * GAS_PRICE);
      ship.balloon.fuel += kg; p.money -= cost;
      this.emit('fill', at);
      say('ok', '', kg, cost);
      this.log(p, `Gaz des brûleurs : +${Math.round(kg)} kg, -${cost} c.`);
    }
  }

  private nudge(playerId: string, amount: number) {
    const p = this.state.players[playerId];
    if (!p || p.sequence) return;
    const t = this.focusCache.get(playerId);
    if (t?.kind === 'control') {
      if (t.def.continuous) {
        const k = t.def.continuous.key;
        t.ship.controls[k] = clamp(t.ship.controls[k] + amount * 0.05 * (t.def.continuous.max - t.def.continuous.min) / 2, t.def.continuous.min, t.def.continuous.max);
        this.emit('valve', t.ship.pos);
      } else if (t.def.kind === 'reverser') this.useControl(p, t.ship, t.def, amount > 0 ? 1 : -1);
      else if (t.def.kind === 'helm' && !t.ship.ai) {
        const c = t.ship.controls, r0 = c.rudder;
        c.rudder = clamp(c.rudder + amount * 0.05, -1, 1);
        if (Math.abs(c.rudder) < 0.025 || (r0 !== 0 && Math.sign(r0) !== Math.sign(c.rudder))) c.rudder = 0;
        this.emit('valve', t.ship.pos);
      }
    }
  }

  /* --------------------------- séquences ------------------------------- */

  private stepSequence(p: PlayerState) {
    const seq = p.sequence!;
    seq.t += DT;
    if (seq.kind === 'wake') {
      p.blackout = clamp(1 - (seq.t - 0.5) / 2, 0, 1);
      if (seq.t > 2.5) { p.sequence = null; p.blackout = 0; }
      return;
    }
    if (seq.kind === 'drydock') {
      if (seq.t < 1.5) { p.blackout = clamp(seq.t / 1.2, 0, 1); return; }
      if (seq.t - DT < 1.5) this.overhaul(p);
      p.blackout = clamp(1 - (seq.t - 2.5) / 1.5, 0, 1);
      if (seq.t > 4) { p.sequence = null; p.blackout = 0; }
      return;
    }
    if (seq.kind === 'sleep') {
      if (seq.t < 1.5) { p.blackout = clamp(seq.t / 1.2, 0, 1); return; }
      if (seq.t - DT < 1.5) this.skipTime(p);
      p.blackout = clamp(1 - (seq.t - 2.5) / 1.5, 0, 1);
      if (seq.t > 4) { p.sequence = null; p.blackout = 0; }
      return;
    }
    // respawn
    if (seq.t < 1.5) { p.blackout = clamp(seq.t / 1.2, 0, 1); return; }
    if (seq.t - DT < 1.5) this.respawn(p, seq.reason);
    p.blackout = clamp(1 - (seq.t - 3) / 1.5, 0, 1);
    if (seq.t > 4.5) { p.sequence = null; p.blackout = 0; }
  }

  /** Les charpentiers ont travaillé deux heures : le navire est remis à neuf. */
  private overhaul(p: PlayerState) {
    const s = this.state.ships[p.shipId];
    this.state.hours += 2;
    this.passNeeds(p, 2);
    for (let i = 0; i < 30; i++) { this.state.tick += 120; stepEconomy(this.state, this.def, this.rng); }
    if (!s) return;
    s.hull = 1; s.balloon.damage = 0; s.wear = { boiler: 1, engine: 1 }; s.faults = []; s.boiler.damage = 0;
    this.log(p, 'Deux heures plus tard : coque calfatée, enveloppe recousue, chaudière détartrée, machine révisée.');
  }

  /** Faim et soif pendant un saut de temps (sommeil, cale sèche) : jamais sous 10 %. */
  private passNeeds(p: PlayerState, hours: number) {
    p.hunger = Math.max(Math.min(p.hunger, 0.1), p.hunger - hours * 120 * HUNGER_RATE * 0.5);
    p.thirst = Math.max(Math.min(p.thirst, 0.1), p.thirst - hours * 120 * THIRST_RATE * 0.5);
  }

  private skipTime(p: PlayerState) {
    const h = this.state.hours % 24;
    const add = h >= 18 || h < 5 ? (h >= 18 ? 30 - h : 6 - h) : 3;
    this.state.hours += add;
    this.passNeeds(p, add);
    const s = this.state.ships[p.shipId];
    if (s) {
      s.fire.coal = Math.max(0, s.fire.coal - add * 4);
      if (add > 2) { s.fire.lit = s.fire.coal > 0 && add < 4; s.fire.temp = s.fire.lit ? 300 : 30; }
      s.boiler.temp = Math.max(35, s.boiler.temp - add * 18);
      s.boiler.reserve *= Math.pow(0.6, add); s.boiler.reserveP = s.boiler.reserve / 12;
      s.controls.whistle = 0;
      // les brûleurs ont veillé pendant le sommeil
      s.balloon.fuel = Math.max(0, s.balloon.fuel - (s.balloon.heatKW / BALLOON.fuelKJ) * add * (DAY_LENGTH_S / 24));
      if (s.balloon.fuel <= 0) s.controls.pilotLit = false;
      s.electric.charge = clamp(s.electric.charge + (s.electric.gen - (s.controls.lights ? 0.0035 : 0.0003)) * add * (DAY_LENGTH_S / 24), 0, 1);
    }
    for (let i = 0; i < Math.min(80, add * 15); i++) { this.state.tick += 120; stepEconomy(this.state, this.def, this.rng); }
    this.log(p, add >= 5 ? 'Une nuit de sommeil.' : `Une sieste de ${Math.round(add)} h.`);
  }

  private startRespawn(p: PlayerState, reason: string) {
    if (p.sequence) return;
    p.sequence = { kind: 'respawn', t: 0, reason };
  }

  private respawn(p: PlayerState, reason: string) {
    const s = this.state.ships[p.shipId];
    const city = cityById(this.def, p.lastCity);
    if (p.held.kind === 'crate') {
      const c = this.state.crates[p.held.crateId];
      if (c) delete this.state.crates[c.id];
    }
    p.held = { kind: 'none' };
    const taken = (i: number) => Object.values(this.state.ships).some((o) => o !== s && o.moored?.cityId === city.id && o.moored.pier === i);
    let pierIdx = city.piers.findIndex((pp, i) => !taken(i) && !pp.drydock);
    if (pierIdx < 0) pierIdx = 0;
    const pier = city.piers[pierIdx];
    if (s && !(s.moored?.cityId === city.id)) {
      s.pos = { ...pier.berth.pos }; s.yaw = pier.berth.yaw; s.vel = v3(); s.yawRate = 0;
      s.moored = { cityId: city.id, pier: pierIdx, yaw: pier.berth.yaw };
      s.hull = Math.max(s.hull, 0.5);
      s.balloon.damage = Math.min(s.balloon.damage, 0.3);
      s.balloon.temp = Math.max(s.balloon.temp, 80);
      s.balloon.fuel = Math.max(s.balloon.fuel, 40);
      s.controls.pilotLit = true;
      const fee = Math.min(p.money, 25);
      p.money -= fee;
      this.log(p, `Remorqué jusqu'à ${city.name}, -${fee} c.`);
    }
    if (s) {
      s.boiler.damage = 0;
      s.controls.throttle = 0; s.controls.reverser = 0;
      this.phys.setShipPose(s.id, s.pos, s.yaw);
      const spawn = this.quartersSpawn(s);
      p.pos = spawn.pos;
      p.yaw = spawn.yaw;
      p.onShip = s.id;
    }
    p.velY = 0; p.choke = 0;
    this.phys.teleportPlayer(p.id, p.pos);
    this.log(p, reason);
  }

  private explode(s: ShipState) {
    this.emit('explosion', localToWorld(v3(0, 1.2, 8), s.pos, s.yaw));
    s.boiler.damage = 0;
    s.boiler.water = 0; s.boiler.temp = 40; s.boiler.reserve = 0; s.boiler.reserveP = 0;
    s.fire.coal = 0; s.fire.lit = false; s.fire.temp = 40;
    s.hull = Math.max(0, s.hull - 0.4);
    for (const p of Object.values(this.state.players)) {
      if (p.onShip === s.id) this.startRespawn(p, 'La chaudière a explosé. Vous vous réveillez couvert de suie.');
    }
  }

  /* ----------------------------- utilitaires ---------------------------- */

  private syncCrates() {
    const seen = new Set<string>();
    for (const c of Object.values(this.state.crates)) {
      seen.add(c.id);
      const sig = c.loc.kind === 'city' ? `c:${c.loc.cityId}:${c.loc.slot}` : c.loc.kind === 'ship' ? `s:${c.loc.shipId}:${c.loc.slot}` : c.loc.kind;
      if (this.crateSig.get(c.id) === sig) continue;
      this.crateSig.set(c.id, sig);
      if (c.loc.kind === 'city') {
        const loc = c.loc;
        const sl = cityById(this.def, loc.cityId).hub.slots[loc.slot];
        this.phys.setCrate(c.id, { world: sl.pos, yaw: sl.yaw });
      } else if (c.loc.kind === 'ship') {
        this.phys.setCrate(c.id, { shipId: c.loc.shipId, local: SHIP_CARGO_SLOTS[c.loc.slot] });
      } else this.phys.setCrate(c.id, null);
    }
    for (const id of [...this.crateSig.keys()]) if (!seen.has(id)) { this.phys.setCrate(id, null); this.crateSig.delete(id); }
  }

  private emit(kind: GameEvent['kind'], pos: Vec3) {
    this.state.events.push({ kind, pos: { ...pos }, tick: this.state.tick });
  }

  /** Un éclair tombe : sur un dirigeable haut placé, une tour, ou dans la brume. */
  private lightning(cell: StormCell, x: number, z: number) {
    const w = this.state;
    let best: ShipState | null = null, bestScore = 0;
    for (const s of Object.values(w.ships)) {
      if (s.moored) continue;
      const d = Math.hypot(s.pos.x - x, s.pos.z - z);
      const alt = s.pos.y - FOG_TOP;
      if (d > 110 || alt < 50) continue;
      const score = (1 - d / 110) * clamp((alt - 50) / 160, 0, 1);
      if (score > bestScore) { bestScore = score; best = s; }
    }
    if (best && this.rng.chance(cell.power * 0.18 * bestScore + 0.01)) {
      const top = localToWorld(v3(0, SHIP.envelope.y + SHIP.envelope.radius, 0), best.pos, best.yaw);
      this.emit('lightning', top);
      this.emit('strike', best.pos);
      best.balloon.damage = clamp(best.balloon.damage + 0.04 + this.rng.range(0, 0.05), 0, 1);
      best.electric.charge *= 0.3;
      best.hull = Math.max(0, best.hull - 0.02);
      if (!best.isAI) for (const f of ['fuse', 'tear'] as FaultKind[]) if (!best.faults.includes(f) && this.rng.chance(0.6)) best.faults.push(f);
      if (this.rng.chance(0.5)) best.controls.pilotLit = false;
      for (const p of Object.values(w.players)) {
        if (p.onShip !== best.id) continue;
        this.log(p, 'Foudre sur le navire ! Enveloppe roussie, accus grillés.');
        if (!best.controls.pilotLit) this.log(p, 'La veilleuse est éteinte : la rallumer.');
      }
      return;
    }
    // tours et ruines : la foudre cherche les points hauts
    let ty = FOG_TOP, tx = x, tz = z;
    for (const c of this.def.cities) for (const t of [...c.towers, c.foot]) {
      if (Math.hypot(t.x - x, t.z - z) < 90 && t.top > ty) { ty = t.top + (t === c.foot ? 0 : 12); tx = t.x; tz = t.z; }
    }
    for (const r of this.def.ruins) if (r.top > ty && Math.hypot(r.x - x, r.z - z) < 60) { ty = r.top; tx = r.x; tz = r.z; }
    this.emit('lightning', v3(tx, ty, tz));
  }

  private log(p: PlayerState, msg: string) {
    const h = this.state.hours % 24;
    const day = Math.floor(this.state.hours / 24) + 1;
    const hh = String(Math.floor(h)).padStart(2, '0'), mm = String(Math.floor((h % 1) * 60)).padStart(2, '0');
    p.log.push(`J${day} ${hh}h${mm} — ${msg}`);
    if (p.log.length > 14) p.log.shift();
  }
}

export function targetId(t: Target): string {
  switch (t.kind) {
    case 'control': return `ship:${t.ship.id}:${t.def.kind}`;
    case 'crate': return `crate:${t.crate.id}`;
    case 'shipSlot': return `slot:ship:${t.ship.id}:${t.slot}`;
    case 'citySlot': return `slot:city:${t.cityId}:${t.slot}`;
    case 'facility': return `pier:${t.cityId}:${t.pier}:${t.what}`;
    case 'fault': return `fault:${t.ship.id}:${t.fault}`;
    case 'shopItem': return `shop:${t.cityId}:${t.shop}:${t.item}`;
    case 'fountain': return `fountain:${t.cityId}`;
    case 'yardBell': return `yard:${t.cityId}`;
  }
}
