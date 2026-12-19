import { windAt, turbulenceAt } from './weather';
import { marketDeliver } from './economy';
import { DT } from '../constants';
import { type Vec3, v3, vadd, vscale, yawFromDir, forwardOf, wrapAngle, clamp, rightOf } from '../math';
import type { Rng } from '../rng';
import type { NpcState, ShipState, WorldState } from './state';
import { type CityDef, type WorldDef, streetNode, isHome } from './worldGen';
import { newShip } from './airship';

/* ------------------------------------------------------------------ */
/* Habitants : routines quotidiennes le long des rues de la ville      */
/* ------------------------------------------------------------------ */

interface Poi { pos: Vec3; anchor: Vec3; via?: Vec3[]; face?: Vec3 }

const onPortOf = (c: CityDef) => {
  const P = c.port, right = rightOf(P.yaw);
  return (along: number, lateral: number) => ({ ...vadd(vadd(P.root, vscale(P.dir, along)), vscale(right, lateral)), y: c.center.y });
};
const latOfPort = (c: CityDef, v: Vec3) => { const r = rightOf(c.port.yaw); return (v.x - c.port.root.x) * r.x + (v.z - c.port.root.z) * r.z; };

function housePoi(c: CityDef, idx: number): Poi {
  const h = c.houses[idx];
  const dir = forwardOf(h.doorYaw);
  return { pos: { ...h.door }, anchor: v3(h.x + dir.x * c.cell / 2, c.center.y, h.z + dir.z * c.cell / 2) };
}
function nodePoi(c: CityDef, i: number, j: number, jitter: Vec3 = v3()): Poi {
  const n = streetNode(c, i, j);
  return { pos: vadd(n, jitter), anchor: n };
}
/** Passages libres entre les comptoirs de la halle. */
const gapOf = (l: number) => [-18, 0, 18].reduce((a, b) => (Math.abs(b - l) < Math.abs(a - l) ? b : a));
/** Un point du quai hors de la halle : on sort de la ville par un passage, on longe l'arrière de la halle. */
function portSpot(c: CityDef, a: number, l: number, pre: [number, number][] = [], face?: Vec3): Poi {
  const on = onPortOf(c);
  const g = gapOf(l);
  const via = [on(-1.5, g), on(13.9, g), on(13.9, l), ...pre.map(([pa, pl]) => on(pa, pl))];
  return { pos: on(a, l), anchor: via[via.length - 1], via: via.slice(0, -1), face };
}
/** Poste de travail sur le quai : devant un comptoir de la halle, ou au bout d'un ponton. */
function portPoi(c: CityDef, r: number): Poi {
  const on = onPortOf(c);
  const spots = [...c.hub.office, c.hub.reception, c.hub.market];
  if (r % 3 !== 0) {
    const l = latOfPort(c, spots[r % spots.length]);
    const g = gapOf(l);
    return { pos: on(4.6 + (r % 3) * 0.8, l + ((r >>> 4) % 5) - 2), anchor: on(4.6, g), via: [on(-1.5, g)] };
  }
  return pierPoi(c, r % c.piers.length, 4 + (r % 9), 0.4);
}
function pierPoi(c: CityDef, pi: number, along: number, side: number, face?: Vec3): Poi {
  const on = onPortOf(c);
  const pier = c.piers[pi];
  const pl = latOfPort(c, pier.root);
  const g = gapOf(pl);
  const pos = vadd(vadd(pier.root, vscale(pier.dir, along)), vscale(rightOf(pier.yaw), side));
  pos.y = c.center.y;
  return { pos, anchor: on(c.port.depth - 2, pl), via: [on(-1.5, g), on(c.hub.depth + 1, g)], face };
}

function nearestNode(c: CityDef, p: Vec3): [number, number] {
  const n = c.half * 2 / c.cell;
  const i = clamp(Math.round((p.x - (c.center.x - c.half)) / c.cell), 0, n);
  const j = clamp(Math.round((p.z - (c.center.z - c.half)) / c.cell), 0, n);
  return [i, j];
}

function route(c: CityDef, from: Poi, to: Poi): Vec3[] {
  const [i1, j1] = nearestNode(c, from.via?.[0] ?? from.anchor);
  const [i2, j2] = nearestNode(c, to.via?.[0] ?? to.anchor);
  return [from.anchor, ...(from.via ? [...from.via].reverse() : []), streetNode(c, i1, j1), streetNode(c, i2, j1), streetNode(c, i2, j2), ...(to.via ?? []), to.anchor, to.pos].map((p) => ({ ...p }));
}

interface NpcPlan { home: number; work: Poi; alt?: Poi; tavern: number; npc: NpcState; at: Poi; face?: Vec3; flip: boolean }
const plans = new WeakMap<NpcState, NpcPlan>();
const cityMaps = new WeakMap<WorldDef, Map<string, CityDef>>();
const cityOf = (def: WorldDef, id: string) => {
  let m = cityMaps.get(def);
  if (!m) { m = new Map(def.cities.map((c) => [c.id, c])); cityMaps.set(def, m); }
  return m.get(id)!;
};

/** Composition de la foule d'une ville (le reste : bourgeois qui vont et viennent). */
const CROWD: [NpcState['role'], number][] = [['docker', 12], ['keeper', 3], ['wright', 4], ['merchant', 6], ['worker', 12], ['child', 12], ['crier', 2], ['idler', 12]];

export function spawnNpcs(world: WorldState, def: WorldDef, rng: Rng) {
  for (const c of def.cities) {
    const homes = c.houses.map((h, i) => (isHome(h.kind) ? i : -1)).filter((i) => i >= 0);
    const count = Math.round(clamp(c.houses.length * 0.9 + 40, 75, 110));
    const roles: NpcState['role'][] = [];
    for (const [r, n] of CROWD) for (let k = 0; k < n; k++) roles.push(r);
    while (roles.length < count) roles.push('citizen');
    roles.forEach((role, k) => {
      const home = rng.pick(homes);
      const at = housePoi(c, home);
      world.npcs.push({
        id: `npc-${c.id}-${k}`, cityId: c.id, pos: { ...at.pos }, yaw: 0, speed: 0, visible: true,
        look: rng.int(0, 1e6) * 16 + k % 16, role, path: [], activity: 'home', idleUntil: 0,
      });
    });
  }
}

/** Rang de l'habitant dans son rôle (pour répartir les postes : 1er vendeur, 2e…). */
const rankOf = (npc: NpcState) => Number(npc.id.slice(npc.id.lastIndexOf('-') + 1));

function planFor(npc: NpcState, c: CityDef): NpcPlan {
  let p = plans.get(npc);
  if (!p) {
    const r = hash(npc.look);
    const homes = c.houses.map((h, i) => (isHome(h.kind) ? i : -1)).filter((i) => i >= 0);
    const home = homes[r % homes.length];
    const on = onPortOf(c);
    const mid = Math.round(c.half / c.cell);
    const k = rankOf(npc);
    let work: Poi, alt: Poi | undefined;
    const others = c.houses.map((h, i) => (!isHome(h.kind) && h.kind !== 'heap' ? i : -1)).filter((i) => i >= 0);
    switch (npc.role) {
      case 'docker': {
        // va-et-vient entre un ponton et la halle, une caisse sur l'épaule à l'aller
        work = pierPoi(c, r % c.piers.length, 6 + (r % 7), 0.6);
        alt = portPoi(c, (r >>> 3) * 3 + 1);
        break;
      }
      case 'keeper': {
        const sh = c.shops[(k - 12) % c.shops.length];
        const L = sh.l, side = L > 0 ? 1 : -1;
        work = portSpot(c, 5.0, L, [[5.7, L + side * 4.4]], vadd(sh.keeper, vscale(c.port.dir, 3)));
        work.pos = { ...sh.keeper };
        break;
      }
      case 'wright': {
        const yp = c.yard.pier, yl = latOfPort(c, c.piers[yp].root);
        if (k % 4 === 3) {
          // le contremaître, derrière son pupitre
          const dl = latOfPort(c, c.yard.desk);
          work = portSpot(c, 20.6, dl, [], vadd(c.yard.desk, vscale(c.port.dir, 4)));
        } else {
          const pp = pierPoi(c, yp, 4 + ((r >>> 2) % 26), (r % 2 ? -1 : 1) * 0.9);
          pp.via = [on(-1.5, gapOf(yl)), on(13.9, gapOf(yl)), on(13.9, yl)];
          pp.anchor = on(24.5, yl);
          work = pp;
          alt = pierPoi(c, yp, 4 + ((r >>> 6) % 26), (r % 3 ? -1 : 1) * 0.9);
          alt.via = pp.via; alt.anchor = pp.anchor;
        }
        break;
      }
      case 'worker': work = housePoi(c, others[r % others.length] ?? home); break;
      case 'child': work = nodePoi(c, mid, mid); break;
      case 'crier': {
        work = k % 2 ? nodePoi(c, mid, mid, v3(2.5, 0, -2.5)) : portSpot(c, 15.5, c.shops[0].l * 0.82);
        break;
      }
      case 'idler': {
        // petits groupes de bavards aux angles de la place
        const gi = k % 4, mi = k % 3;
        const ctr = streetNode(c, mid + (gi & 1 ? 1 : -1), mid + (gi & 2 ? 1 : -1));
        const ang = mi * 2.1 + gi;
        work = { pos: v3(ctr.x + Math.cos(ang) * 0.85 + 1.5, ctr.y, ctr.z + Math.sin(ang) * 0.85 + 1.5), anchor: ctr, face: v3(ctr.x + 1.5, ctr.y, ctr.z + 1.5) };
        break;
      }
      case 'merchant':
        work = r % 2 ? portPoi(c, r * 3 + 1) : nodePoi(c, mid - 1 + (r % 2) * 2, mid - 1 + ((r >>> 3) % 2) * 2, v3(((r >>> 5) % 5) - 2, 0, ((r >>> 8) % 5) - 2));
        break;
      default:
        work = housePoi(c, others[r % others.length] ?? home);
    }
    p = { home, work, alt, tavern: c.houses.findIndex((h) => h.kind === 'tavern'), npc, at: housePoi(c, home), flip: false };
    plans.set(npc, p);
  }
  return p;
}

const hash = (n: number) => {
  let x = n | 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  return (x ^ (x >>> 16)) >>> 0;
};

const SPEED: Partial<Record<NpcState['role'], number>> = { docker: 1.5, child: 2.3, keeper: 1.2, wright: 1.35, worker: 1.4 };

/** Habitants proches d'un joueur : à chaque pas ; les autres villes vivent au ralenti (1 pas sur 6). */
export function stepNpcs(world: WorldState, def: WorldDef, rng: Rng) {
  const hour = world.hours % 24;
  const players = Object.values(world.players);
  const active = new Set(def.cities.filter((c) => players.some((p) => Math.hypot(p.pos.x - c.center.x, p.pos.z - c.center.z) < c.half + 700)).map((c) => c.id));
  def.cities.forEach((c, ci) => { if (!active.has(c.id) && (world.tick + ci) % 6 === 0) active.add(c.id + '#slow'); });
  for (const npc of world.npcs) {
    let mult = 1;
    if (!active.has(npc.cityId)) { if (!active.has(npc.cityId + '#slow')) continue; mult = 6; }
    const c = cityOf(def, npc.cityId);
    const plan = planFor(npc, c);
    const dt = DT * mult;
    if (npc.path.length) {
      const target = npc.path[0];
      const dx = target.x - npc.pos.x, dz = target.z - npc.pos.z;
      const d = Math.hypot(dx, dz);
      const speed = (SPEED[npc.role] ?? 1.25) * (npc.activity === 'carry' ? 0.8 : 1);
      if (d < 0.15) { npc.path.shift(); if (!npc.path.length) npc.speed = 0; continue; }
      const step = Math.min(d, speed * dt);
      npc.pos.x += (dx / d) * step; npc.pos.z += (dz / d) * step; npc.pos.y = target.y;
      const yaw = yawFromDir(v3(dx, 0, dz));
      npc.yaw += wrapAngle(yaw - npc.yaw) * Math.min(1, dt * 8);
      npc.speed = speed;
      npc.visible = true;
      continue;
    }
    npc.speed = 0;
    // arrivé : on se tourne vers ce qu'on regarde (le client, le groupe, le navire)
    const face = plan.at.face;
    if (face) npc.yaw += wrapAngle(yawFromDir(v3(face.x - npc.pos.x, 0, face.z - npc.pos.z)) - npc.yaw) * Math.min(1, dt * 4);
    if (world.hours < npc.idleUntil) continue;

    const phase = (npc.look % 60) / 60; // chacun son rythme
    const night = hour < 5.5 + phase || hour >= 22 + phase * 1.5;
    let goal: { poi: Poi; activity: string; idle: [number, number] };
    const role = npc.role;
    const dayJob = (from: number, to: number) => hour >= from + phase && hour < to + phase;
    if (night) goal = { poi: housePoi(c, plan.home), activity: 'home', idle: [0.25, 0.25] };
    else if (role === 'keeper' && dayJob(6.5, 20)) goal = { poi: plan.work, activity: 'sell', idle: [0.5, 1] };
    else if (role === 'wright' && dayJob(6, 19)) {
      plan.flip = !plan.flip;
      goal = { poi: plan.alt && plan.flip ? plan.alt : plan.work, activity: plan.alt ? 'hammer' : 'sell', idle: [0.15, 0.5] };
    } else if (role === 'docker' && dayJob(6, 20)) {
      plan.flip = !plan.flip;
      // vers la halle : chargé ; vers le ponton : à vide
      goal = { poi: workSpot(plan.flip ? plan.alt! : plan.work, rng), activity: plan.flip ? 'carry' : 'work', idle: [0.03, 0.12] };
    } else if (role === 'child' && dayJob(8, 19.5)) {
      const m = Math.round(c.half / c.cell);
      goal = { poi: nodePoi(c, m - 1 + rng.int(0, 2), m - 1 + rng.int(0, 2), v3(rng.range(-5, 5), 0, rng.range(-5, 5))), activity: 'play', idle: [0.01, 0.06] };
    } else if (role === 'crier' && dayJob(7, 19)) goal = { poi: workSpot(plan.work, rng), activity: 'cry', idle: [0.2, 0.5] };
    else if (role === 'idler' && dayJob(9, 21)) goal = { poi: plan.work, activity: 'talk', idle: [0.4, 1.2] };
    else if (hour >= 18 + phase * 2 && plan.tavern >= 0 && npc.look % 3 !== 0) goal = { poi: tavernPoi(c, plan.tavern, rng), activity: 'tavern', idle: [0.15, 0.6] };
    else if (hour >= 18 + phase * 2 || role === 'child') { const m = Math.round(c.half / c.cell); goal = { poi: nodePoi(c, m - 1 + rng.int(0, 2), m - 1 + rng.int(0, 2), v3(rng.range(-4, 4), 0, rng.range(-4, 4))), activity: 'stroll', idle: [0.15, 0.6] }; }
    else goal = { poi: workSpot(plan.work, rng), activity: role === 'worker' ? 'hammer' : 'work', idle: [0.15, 0.6] };

    if (goal.activity === npc.activity && (goal.activity === 'home' || goal.activity === 'tavern')) {
      // arrivé : il rentre (on ne le voit plus) ou traîne devant
      const door = goal.activity === 'home' ? c.houses[plan.home].door : c.houses[plan.tavern].door;
      npc.visible = Math.hypot(npc.pos.x - door.x, npc.pos.z - door.z) > 0.3;
      npc.idleUntil = world.hours + 0.25;
      continue;
    }
    // déjà sur place (vendeur, bavard) : on reste
    if (goal.activity === npc.activity && (goal.activity === 'sell' || goal.activity === 'talk') && goal.poi === plan.at) {
      npc.idleUntil = world.hours + rng.range(goal.idle[0], goal.idle[1]);
      continue;
    }
    npc.path = route(c, plan.at, goal.poi);
    plan.at = goal.poi;
    npc.activity = goal.activity;
    npc.visible = true;
    npc.idleUntil = world.hours + rng.range(goal.idle[0], goal.idle[1]);
  }
}

function tavernPoi(c: CityDef, idx: number, rng: Rng): Poi {
  const p = housePoi(c, idx);
  if (rng.chance(0.4)) return p; // entre
  return { pos: vadd(p.pos, v3(rng.range(-2, 2), 0, rng.range(-2, 2))), anchor: p.anchor };
}
function workSpot(w: Poi, rng: Rng): Poi {
  return { ...w, pos: vadd(w.pos, v3(rng.range(-1.2, 1.2), 0, rng.range(-1.2, 1.2))) };
}

/* ------------------------------------------------------------------ */
/* Dirigeables marchands PNJ                                           */
/* ------------------------------------------------------------------ */

/** Altitude de croisière : au-dessus des ruines ordinaires (< 170 m), sous l'air rare. */
const CRUISE_ALT = 185;

/**
 * Route au cap, détournée autour des cités mortes et des flèches (trop hautes pour être
 * survolées) : on insère un point de passage sur le côté de chaque obstacle rencontré.
 */
export function planRoute(def: WorldDef, a: Vec3, b: Vec3, depth = 0): Vec3[] {
  if (depth > 6) return [];
  const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz || 1;
  let hit: { x: number; z: number; r: number } | null = null, ht = 2;
  for (const t of def.tall) {
    const u = ((t.x - a.x) * dx + (t.z - a.z) * dz) / L2;
    if (u <= 0 || u >= 1) continue;
    if (Math.hypot(a.x - t.x, a.z - t.z) < t.r + 60 || Math.hypot(b.x - t.x, b.z - t.z) < t.r + 60) continue; // ville de départ ou d'arrivée
    const d = Math.hypot(a.x + dx * u - t.x, a.z + dz * u - t.z);
    if (d < t.r + 90 && u < ht) { hit = t; ht = u; }
  }
  if (!hit) return [];
  const L = Math.sqrt(L2), nx = -dz / L, nz = dx / L;
  const side = (hit.x - a.x) * nx + (hit.z - a.z) * nz > 0 ? -1 : 1;
  const w = v3(hit.x + nx * side * (hit.r + 220), CRUISE_ALT, hit.z + nz * side * (hit.r + 220));
  return [...planRoute(def, a, w, depth + 1), w, ...planRoute(def, w, b, depth + 1)];
}

/** Premier ponton libre d'une ville (le ponton 0 de Haute-Cuivre est celui du joueur). */
function freePier(world: WorldState, c: CityDef, self?: ShipState): number {
  for (let i = 0; i < c.piers.length; i++) {
    if (c.id === 'cuivre' && i === 0) continue;
    if (c.piers[i].drydock) continue;
    const taken = Object.values(world.ships).some((o) => o !== self && ((o.moored?.cityId === c.id && o.moored.pier === i) || (o.ai?.state === 'flying' && o.ai.targetCity === c.id && o.ai.targetPier === i)));
    if (!taken) return i;
  }
  return -1;
}

/** Destination tirée au sort, les villes proches plus souvent que les lointaines. */
export function pickDestination(def: WorldDef, from: CityDef, rng: Rng): CityDef {
  const opts = def.cities.filter((c) => c !== from);
  const w = opts.map((c) => 1 / Math.max(1500, Math.hypot(c.center.x - from.center.x, c.center.z - from.center.z)));
  let r = rng.next() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < opts.length; i++) { r -= w[i]; if (r <= 0) return opts[i]; }
  return opts[opts.length - 1];
}

export function spawnAiShips(world: WorldState, def: WorldDef) {
  const names = [['Le Goéland', 'vigie'], ['La Bastide', 'cendres'], ['Le Héron', 'cuivre'], ['La Mouette Grise', 'ondine'], ['Le Cormoran', 'haubans'],
    ['Le Fou de Bassan', 'vitriol'], ['Le Martinet', 'chancellerie'], ['La Pie-Grièche', 'helices'], ['Le Vanneau', 'rouille'], ['La Sterne', 'ecluse'],
    ['Le Grand-Duc', 'cendres'], ['La Bergeronnette', 'haubans'], ['Le Pétrel', 'cuivre'], ['La Chouette', 'vigie'], ['Le Courlis', 'ondine'],
    ['La Grive', 'vitriol'], ['Le Milan', 'chancellerie'], ['La Huppe', 'helices'], ['Le Pluvier', 'rouille'], ['La Linotte', 'ecluse'],
    ['Le Balbuzard', 'cendres'], ['La Fauvette', 'haubans'], ['Le Busard', 'cuivre'], ['La Tourterelle', 'ecluse']] as const;
  names.forEach(([name, home], k) => {
    const c = def.cities.find((cc) => cc.id === home)!;
    const pi = freePier(world, c);
    const pier = c.piers[pi];
    const yaw = wrapAngle(pier.berth.yaw + Math.PI);
    const s = newShip(`ai-${k}`, name, pier.berth.pos, yaw, true);
    s.moored = { cityId: c.id, pier: pi, yaw };
    s.controls.lights = true; s.electric.lit = true;
    s.ai = { state: 'docked', targetCity: home, targetPier: pi, waitUntil: world.hours + 0.3 + k * 0.35, path: [], speed: 0 };
    world.ships[s.id] = s;
  });
}

export function stepAiShip(s: ShipState, world: WorldState, def: WorldDef, rng: Rng) {
  const ai = s.ai!;
  s.engine.crank = (s.engine.crank + s.engine.rpm * DT * 14) % (Math.PI * 2);
  if (ai.state === 'docked') {
    s.engine.rpm *= 0.98;
    if (world.hours < ai.waitUntil) return;
    const here = def.cities.find((c) => c.id === s.moored?.cityId)!;
    const dest = pickDestination(def, here, rng);
    const pi = freePier(world, dest, s);
    if (pi < 0) { ai.waitUntil = world.hours + 0.3; return; }
    const from = def.cities.find((c) => c.id === s.moored!.cityId)!.piers[s.moored!.pier];
    const to = dest.piers[pi];
    ai.targetPier = pi;
    const outward = vadd(s.pos, vscale(from.dir, 70));
    const approach = vadd(to.berth.pos, vscale(to.dir, 90));
    const leave = { ...outward, y: CRUISE_ALT }, reach = { ...approach, y: CRUISE_ALT };
    const detour = planRoute(def, leave, reach);
    ai.path = [
      { ...outward, y: s.pos.y + 10 },
      leave,
      ...detour.map((p) => ({ ...p, pass: true })),
      reach,
      { ...approach, y: to.berth.pos.y + 2 },
      { ...to.berth.pos },
    ];
    ai.total = ai.path.length;
    ai.targetCity = dest.id;
    // le marchand emporte ce que la ville d'arrivée réclame le plus parmi les produits d'ici
    const dm = world.market?.[dest.id]?.demand ?? {};
    const goods = here.companies.flatMap((co) => co.produces).filter((g) => dm[g] !== undefined);
    ai.cargo = goods.sort((a, b) => dm[b] - dm[a])[0];
    ai.state = 'flying';
    s.moored = null;
    return;
  }
  // vol : suivre les points de passage
  const target = ai.path[0];
  if (!target) return;
  const dx = target.x - s.pos.x, dz = target.z - s.pos.z, dy = target.y - s.pos.y;
  const dh = Math.hypot(dx, dz);
  const last = ai.path.length === 1;
  const desiredYaw = dh > 3 ? yawFromDir(v3(dx, 0, dz)) : s.yaw;
  const firstLeg = ai.path.length === (ai.total ?? 5);
  const close = dh < 60 && !target.pass;
  const err = wrapAngle(desiredYaw - s.yaw);
  // à l'appareillage on recule, à l'accostage on s'aligne sur le ponton
  if (!firstLeg) {
    s.yawRate = close && !last ? s.yawRate * 0.95 : clamp(err * 0.4, -0.09, 0.09);
    if (last && dh < 30) {
      const pierYaw = wrapAngle(def.cities.find((c) => c.id === ai.targetCity)!.piers[ai.targetPier].berth.yaw + Math.PI);
      s.yawRate = clamp(wrapAngle(pierYaw - s.yaw) * 0.5, -0.09, 0.09);
    }
    s.yaw = wrapAngle(s.yaw + s.yawRate * DT);
  }
  // près du point (montée, descente, accostage) : on s'y laisse glisser, sans tourner autour
  const wantSpeed = firstLeg ? 3 : last ? Math.min(9, 0.25 * dh + 0.5) : close ? Math.min(5, 0.3 * dh + 0.5) : Math.abs(err) > 1.2 ? 4 : Math.abs(err) > 0.6 ? 7 : 14;
  ai.speed += clamp(wantSpeed - ai.speed, -0.3 * DT * 10, 0.3 * DT * 10);
  const direct = firstLeg || last || close || Math.abs(err) > 1.2;
  const dirX = direct ? dx / (dh || 1) : forwardOf(s.yaw).x;
  const dirZ = direct ? dz / (dh || 1) : forwardOf(s.yaw).z;
  const hspeed = Math.min(ai.speed, dh / DT);
  s.vel = v3(dirX * hspeed, clamp(dy * 0.3, -2.5, 2.5), dirZ * hspeed);
  s.pos.x += s.vel.x * DT; s.pos.y += s.vel.y * DT; s.pos.z += s.vel.z * DT;
  // le temps les bouscule aussi (sauf à l'accostage, où l'équipage compense)
  if (!last) {
    const wnd = windAt(world, s.pos);
    s.pos.x += wnd.x * 0.15 * DT; s.pos.z += wnd.z * 0.15 * DT; s.pos.y += wnd.y * 0.25 * DT;
    s.roll += turbulenceAt(world, s.pos) * 0.03 * Math.sin(world.tick * DT * 1.7 + s.pos.z) * DT;
  }
  // la machine tourne toujours dans le même sens ; au départ les nacelles pivotent vers l'arrière
  s.engine.rpm += ((firstLeg ? 0.4 : ai.speed / 14) - s.engine.rpm) * DT;
  const podT = firstLeg ? Math.PI : 0, pods = (s.engine.pods ??= [0, 0]);
  for (let i = 0; i < 2; i++) pods[i] += clamp(podT - pods[i], -1.1 * DT, 1.1 * DT);
  s.airspeed = ai.speed;
  s.roll += (clamp(-s.yawRate * 1.5, -0.08, 0.08) - s.roll) * DT;
  const reached = target.pass ? dh < 45 : dh < (last ? 0.6 : 8) && Math.abs(dy) < (last ? 0.6 : 4);
  if (reached) {
    ai.path.shift();
    if (!ai.path.length) {
      const pier = def.cities.find((c) => c.id === ai.targetCity)!.piers[ai.targetPier];
      s.moored = { cityId: ai.targetCity, pier: ai.targetPier, yaw: wrapAngle(pier.berth.yaw + Math.PI) };
      ai.state = 'docked';
      ai.speed = 0;
      if (ai.cargo) { marketDeliver(world, ai.targetCity, ai.cargo, 600); ai.cargo = undefined; }
      ai.waitUntil = world.hours + rng.range(1.5, 4);
    }
  }
}
