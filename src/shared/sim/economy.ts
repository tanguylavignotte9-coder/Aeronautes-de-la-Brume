import type { WorldDef, CityDef } from './worldGen';
import type { WorldState, CrateState } from './state';
import type { Rng } from '../rng';

export const GAS_PRICE = 0.12;   // couronnes / kg de gaz de brûleur
export const WATER_PRICE = 0.004; // couronnes / kg

export function cityById(def: WorldDef, id: string): CityDef {
  return def.cities.find((c) => c.id === id)!;
}

/** Chaque ponton propose des caisses à livrer, renouvelées au fil du temps. */
export function stepEconomy(world: WorldState, def: WorldDef, rng: Rng) {
  if (world.tick % 120 !== 0) return;
  for (const c of def.cities) {
    for (let p = 0; p < c.piers.length; p++) {
      const pier = c.piers[p];
      const occupied = new Set<number>();
      let waiting = 0;
      for (const cr of Object.values(world.crates)) {
        if (cr.loc.kind === 'city' && cr.loc.cityId === c.id && cr.loc.pier === p) {
          occupied.add(cr.loc.slot);
          if (cr.from === c.id && cr.deliveredAt === null) waiting++;
        }
      }
      if (waiting >= 3 || !rng.chance(0.12)) continue;
      const free = pier.slots.map((_, i) => i).filter((i) => !occupied.has(i));
      if (!free.length) continue;
      const slot = rng.pick(free);
      const dest = rng.pick(def.cities.filter((o) => o.id !== c.id));
      const mass = Math.round(rng.range(120, 420) / 10) * 10;
      const dist = Math.hypot(dest.center.x - c.center.x, dest.center.z - c.center.z);
      const reward = Math.round((dist / 1000) * (25 + mass * 0.11) * rng.range(0.85, 1.2));
      const id = `crate-${world.nextId++}`;
      const crate: CrateState = { id, cargo: rng.pick(c.produces), from: c.id, to: dest.id, reward, mass, loc: { kind: 'city', cityId: c.id, pier: p, slot }, deliveredAt: null };
      world.crates[id] = crate;
    }
  }
}
