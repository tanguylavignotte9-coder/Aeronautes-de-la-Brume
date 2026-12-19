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

interface Poi { pos: Vec3; anchor: Vec3; via?: Vec3[] }

function housePoi(c: CityDef, idx: number): Poi {
  const h = c.houses[idx];
  const dir = forwardOf(h.doorYaw);
  return { pos: { ...h.door }, anchor: v3(h.x + dir.x * c.cell / 2, c.center.y, h.z + dir.z * c.cell / 2) };
}
function nodePoi(c: CityDef, i: number, j: number, jitter: Vec3 = v3()): Poi {
  const n = streetNode(c, i, j);
  return { pos: vadd(n, jitter), anchor: n };
}
/** Poste de travail sur le quai : devant un comptoir de la halle, ou au bout d'un ponton. */
function portPoi(c: CityDef, r: number): Poi {
  const P = c.port, right = rightOf(P.yaw);
  const onPort = (along: number, lateral: number) => ({ ...vadd(vadd(P.root, vscale(P.dir, along)), vscale(right, lateral)), y: c.center.y });
  const latOf = (v: Vec3) => (v.x - P.root.x) * right.x + (v.z - P.root.z) * right.z;
  const spots = [...c.hub.office, c.hub.reception, c.hub.market];
  // passages libres entre les comptoirs de la halle
  const gapOf = (l: number) => [-18, 0, 18].reduce((a, b) => (Math.abs(b - l) < Math.abs(a - l) ? b : a));
  if (r % 3 !== 0) {
    const l = latOf(spots[r % spots.length]);
    const g = gapOf(l);
    return { pos: onPort(4.6 + (r % 3) * 0.8, l + ((r >> 4) % 5) - 2), anchor: onPort(4.6, g), via: [onPort(-1.5, g)] };
  }
  const pier = c.piers[r % c.piers.length];
  const g = gapOf(latOf(pier.root));
  const pos = vadd(vadd(pier.root, vscale(pier.dir, 4 + (r % 9))), vscale(rightOf(pier.yaw), 0.4));
  pos.y = c.center.y;
  return { pos, anchor: onPort(c.port.depth - 2, latOf(pier.root)), via: [onPort(-1.5, g), onPort(c.hub.depth + 1, g)] };
}

function nearestNode(c: CityDef, p: Vec3): [number, number] {
  const n = c.half * 2 / c.cell;
  const i = clamp(Math.round((p.x - (c.center.x - c.half)) / c.cell), 0, n);
  const j = clamp(Math.round((p.z - (c.center.z - c.half)) / c.cell), 0, n);
  return [i, j];
}

function route(c: CityDef, from: Poi, to: Poi): Vec3[] {
  const [i1, j1] = nearestNode(c, from.anchor);
  const [i2, j2] = nearestNode(c, to.anchor);
  return [from.anchor, ...(from.via ? [...from.via].reverse() : []), streetNode(c, i1, j1), streetNode(c, i2, j1), streetNode(c, i2, j2), ...(to.via ?? []), to.anchor, to.pos].map((p) => ({ ...p }));
}

interface NpcPlan { home: number; work: Poi; tavern: number; npc: NpcState; at: Poi }
const plans = new WeakMap<NpcState, NpcPlan>();

export function spawnNpcs(world: WorldState, def: WorldDef, rng: Rng) {
  for (const c of def.cities) {
    const homes = c.houses.map((h, i) => (isHome(h.kind) ? i : -1)).filter((i) => i >= 0);
    const count = Math.round(clamp(c.houses.length / 3.5, 12, 20));
    for (let k = 0; k < count; k++) {
      const role: NpcState['role'] = k < 7 ? 'docker' : k < 10 ? 'merchant' : 'citizen';
      const home = rng.pick(homes);
      const at = housePoi(c, home);
      const npc: NpcState = {
        id: `npc-${c.id}-${k}`, cityId: c.id, pos: { ...at.pos }, yaw: 0, speed: 0, visible: true,
        look: rng.int(0, 1e6), role, path: [], activity: 'home', idleUntil: 0,
      };
      world.npcs.push(npc);
    }
  }
}

function planFor(npc: NpcState, c: CityDef): NpcPlan {
  let p = plans.get(npc);
  if (!p) {
    const r = hash(npc.look);
    const homes = c.houses.map((h, i) => (isHome(h.kind) ? i : -1)).filter((i) => i >= 0);
    const home = homes[r % homes.length];
    let work: Poi;
    const mid = Math.round(c.half / c.cell);
    if (npc.role === 'docker') work = portPoi(c, r);
    else if (npc.role === 'merchant') work = r % 2 ? portPoi(c, r * 3 + 1) : nodePoi(c, mid - 1 + (r % 2) * 2, mid - 1 + ((r >> 3) % 2) * 2, v3(((r >> 5) % 5) - 2, 0, ((r >> 8) % 5) - 2));
    else {
      const others = c.houses.map((h, i) => (!isHome(h.kind) && h.kind !== 'heap' ? i : -1)).filter((i) => i >= 0);
      work = housePoi(c, others[r % others.length]);
    }
    p = { home, work, tavern: c.houses.findIndex((h) => h.kind === 'tavern'), npc, at: housePoi(c, home) };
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

export function stepNpcs(world: WorldState, def: WorldDef, rng: Rng) {
  const hour = world.hours % 24;
  for (const npc of world.npcs) {
    const c = def.cities.find((cc) => cc.id === npc.cityId)!;
    const plan = planFor(npc, c);
    if (npc.path.length) {
      const target = npc.path[0];
      const dx = target.x - npc.pos.x, dz = target.z - npc.pos.z;
      const d = Math.hypot(dx, dz);
      const speed = npc.role === 'docker' ? 1.5 : 1.25;
      if (d < 0.15) { npc.path.shift(); continue; }
      const step = Math.min(d, speed * DT);
      npc.pos.x += (dx / d) * step; npc.pos.z += (dz / d) * step; npc.pos.y = target.y;
      const yaw = yawFromDir(v3(dx, 0, dz));
      npc.yaw += wrapAngle(yaw - npc.yaw) * Math.min(1, DT * 8);
      npc.speed = speed;
      npc.visible = true;
      continue;
    }
    npc.speed = 0;
    if (world.hours < npc.idleUntil) continue;

    // choix de la prochaine activité selon l'heure
    const phase = (npc.look % 60) / 60; // chacun son rythme
    let goal: { poi: Poi; activity: string };
    if (hour < 5.5 + phase || hour >= 22 + phase * 1.5) goal = { poi: housePoi(c, plan.home), activity: 'home' };
    else if (hour >= 18 + phase * 2 && plan.tavern >= 0 && npc.look % 3 !== 0) goal = { poi: tavernPoi(c, plan.tavern, rng), activity: 'tavern' };
    else if (hour >= 18 + phase * 2) { const m = Math.round(c.half / c.cell); goal = { poi: nodePoi(c, m - 1 + rng.int(0, 2), m - 1 + rng.int(0, 2), v3(rng.range(-4, 4), 0, rng.range(-4, 4))), activity: 'stroll' }; }
    else goal = { poi: workSpot(plan.work, rng), activity: 'work' };

    if (goal.activity === npc.activity && (goal.activity === 'home' || goal.activity === 'tavern')) {
      // arrivé : il rentre (on ne le voit plus) ou traîne devant
      const door = goal.activity === 'home' ? c.houses[plan.home].door : c.houses[plan.tavern].door;
      npc.visible = Math.hypot(npc.pos.x - door.x, npc.pos.z - door.z) > 0.3;
      npc.idleUntil = world.hours + 0.25;
      continue;
    }
    npc.path = route(c, plan.at, goal.poi);
    plan.at = goal.poi;
    npc.activity = goal.activity;
    npc.visible = true;
    npc.idleUntil = world.hours + rng.range(0.15, 0.6);
  }
}

function tavernPoi(c: CityDef, idx: number, rng: Rng): Poi {
  const p = housePoi(c, idx);
  if (rng.chance(0.4)) return p; // entre
  return { pos: vadd(p.pos, v3(rng.range(-2, 2), 0, rng.range(-2, 2))), anchor: p.anchor };
}
function workSpot(w: Poi, rng: Rng): Poi {
  return { pos: vadd(w.pos, v3(rng.range(-1.2, 1.2), 0, rng.range(-1.2, 1.2))), anchor: w.anchor };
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
