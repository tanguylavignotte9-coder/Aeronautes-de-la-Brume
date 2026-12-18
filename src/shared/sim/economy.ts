import type { WorldDef, CityDef } from './worldGen';
import { pickDestination } from './npc';
import type { WorldState, CrateState } from './state';
import type { Rng } from '../rng';

export const GAS_PRICE = 0.12;   // couronnes / kg de gaz de brûleur
export const WATER_PRICE = 0.004; // couronnes / kg

export function cityById(def: WorldDef, id: string): CityDef {
  return def.cities.find((c) => c.id === id)!;
}

/** Indices des emplacements de la halle libres (sans caisse). */
export function freeHubSlots(world: WorldState, c: CityDef, stall?: number): number[] {
  const used = new Set<number>();
  for (const cr of Object.values(world.crates)) if (cr.loc.kind === 'city' && cr.loc.cityId === c.id) used.add(cr.loc.slot);
  return c.hub.slots.map((sl, i) => (stall === undefined || sl.stall === stall) && !used.has(i) ? i : -1).filter((i) => i >= 0);
}

/** Chaque société de la halle met à disposition des caisses à livrer, renouvelées au fil du temps. */
export function stepEconomy(world: WorldState, def: WorldDef, rng: Rng) {
  if (world.tick % 120 !== 0) return;
  for (const c of def.cities) {
    c.hub.stalls.forEach((stall, k) => {
      let waiting = 0;
      for (const cr of Object.values(world.crates)) {
        if (cr.loc.kind === 'city' && cr.loc.cityId === c.id && c.hub.slots[cr.loc.slot]?.stall === k && cr.deliveredAt === null) waiting++;
      }
      if (waiting >= 3 || !rng.chance(0.1)) return;
      const free = freeHubSlots(world, c, k);
      if (!free.length) return;
      const slot = rng.pick(free);
      const dest = pickDestination(def, c, rng);
      const mass = Math.round(rng.range(120, 420) / 10) * 10;
      const dist = Math.hypot(dest.center.x - c.center.x, dest.center.z - c.center.z);
      const reward = Math.round((dist / 1000) * (25 + mass * 0.11) * rng.range(0.85, 1.2));
      const id = `crate-${world.nextId++}`;
      const crate: CrateState = { id, cargo: rng.pick(stall.produces), company: stall.company, from: c.id, to: dest.id, reward, mass, loc: { kind: 'city', cityId: c.id, slot }, deliveredAt: null };
      world.crates[id] = crate;
    });
  }
}
