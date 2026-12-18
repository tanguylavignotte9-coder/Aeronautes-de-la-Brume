import type { WorldDef, CityDef } from './worldGen';
import type { WorldState, CrateState } from './state';
import type { Rng } from '../rng';
import { CAT_VALUE, catOf, baseDemand, demandFactor, DEMAND_MIN, DEMAND_MAX, type CityMarket } from './market';

export const GAS_PRICE = 0.12;   // couronnes / kg de gaz de brûleur
export const WATER_PRICE = 0.004; // couronnes / kg

/** Offres en attente au bureau des affrètements d'une ville, au plus. */
export const OFFER_CAP = 18;
/** Durée de validité d'une offre non prise (heures de jeu ; 1 h de jeu = 1 min). */
export const OFFER_LIFE_H = 36;

export function cityById(def: WorldDef, id: string): CityDef {
  return def.cities.find((c) => c.id === id)!;
}

/** Indices des emplacements de la halle libres. reception : true = dépôt des livraisons, false = départs. */
export function freeHubSlots(world: WorldState, c: CityDef, reception?: boolean): number[] {
  const used = new Set<number>();
  for (const cr of Object.values(world.crates)) if (cr.loc.kind === 'city' && cr.loc.cityId === c.id) used.add(cr.loc.slot);
  return c.hub.slots.map((sl, i) => (reception === undefined || sl.reception === reception) && !used.has(i) ? i : -1).filter((i) => i >= 0);
}

/** Marchandises produites par une ville. */
export function producedBy(c: CityDef): Set<string> {
  return new Set(c.companies.flatMap((co) => co.produces));
}

/** Marché initial : chaque ville demande ce qu'elle ne produit pas, selon ses besoins. */
export function initMarket(def: WorldDef, rng: Rng): Record<string, CityMarket> {
  const all = new Set(def.cities.flatMap((c) => [...producedBy(c)]));
  const out: Record<string, CityMarket> = {};
  for (const c of def.cities) {
    const own = producedBy(c);
    const m: CityMarket = { demand: {}, ref: {}, shortage: {} };
    for (const g of all) {
      if (own.has(g)) continue;
      const d = clampD(baseDemand(c.needs, g) * rng.range(0.75, 1.25));
      m.demand[g] = d; m.ref[g] = d;
    }
    out[c.id] = m;
  }
  return out;
}

const clampD = (d: number) => Math.max(DEMAND_MIN, Math.min(DEMAND_MAX, d));

/** Une livraison (joueur ou marchand PNJ) rassasie la ville : la demande baisse. */
export function marketDeliver(world: WorldState, cityId: string, good: string, mass: number) {
  const m = world.market?.[cityId];
  if (!m || m.demand[good] === undefined) return;
  m.demand[good] = clampD(m.demand[good] - 0.12 - mass / 1500);
}

/** Prime d'une expédition, selon distance, masse, valeur et demande à destination. */
export function offerReward(from: CityDef, to: CityDef, good: string, mass: number, demand: number, k = 1): number {
  const dist = Math.hypot(to.center.x - from.center.x, to.center.z - from.center.z);
  return Math.round((dist / 1000) * (25 + mass * 0.11) * CAT_VALUE[catOf(good)] * demandFactor(demand) * k);
}

/**
 * Toutes les 2 s : le marché évolue (retour vers la demande de base, pénuries), les offres
 * périmées sont retirées, et chaque bureau des affrètements publie de nouvelles expéditions
 * de ses sociétés, de préférence vers les villes qui en ont besoin.
 */
export function stepEconomy(world: WorldState, def: WorldDef, rng: Rng) {
  if (world.tick % 120 !== 0) return;
  if (!world.market) world.market = initMarket(def, rng);
  const h = world.hours;

  // ----- marché -----
  for (const c of def.cities) {
    const m = world.market[c.id];
    for (const g of Object.keys(m.demand)) {
      const short = m.shortage[g] !== undefined && m.shortage[g] > h;
      if (!short && m.shortage[g] !== undefined) delete m.shortage[g];
      const base = baseDemand(c.needs, g) + (short ? 0.9 : 0);
      m.demand[g] = clampD(m.demand[g] + (base - m.demand[g]) * (short ? 0.02 : 0.003) + rng.range(-0.004, 0.004));
    }
    // pénurie : une marchandise vient à manquer (environ une fois par demi-heure et par ville)
    if (rng.chance(0.0012)) {
      const goods = Object.keys(m.demand).filter((g) => (c.needs[catOf(g)] ?? 0) > 0.3 && m.shortage[g] === undefined);
      if (goods.length) m.shortage[rng.pick(goods)] = h + rng.range(12, 30);
    }
    if (world.tick % (60 * 300) === 0) for (const g of Object.keys(m.demand)) m.ref[g] = m.demand[g];
  }

  // ----- offres -----
  const pending = new Map<string, number>(); // "dest|marchandise" -> caisses en circulation
  for (const cr of Object.values(world.crates)) {
    if (cr.deliveredAt !== null) continue;
    const k = cr.to + '|' + cr.cargo;
    pending.set(k, (pending.get(k) ?? 0) + 1);
  }
  for (const c of def.cities) {
    let waiting = 0;
    for (const cr of Object.values(world.crates)) {
      if (cr.loc.kind !== 'city' || cr.loc.cityId !== c.id || cr.deliveredAt !== null) continue;
      const sl = c.hub.slots[cr.loc.slot];
      if (sl?.reception) continue;
      // offre périmée : la société la reprend
      if (cr.from === c.id && h - (cr.postedAt ?? h) > OFFER_LIFE_H) { cr.loc = { kind: 'gone' }; delete world.crates[cr.id]; continue; }
      waiting++;
    }
    if (waiting >= OFFER_CAP || !rng.chance(waiting < 6 ? 0.6 : 0.2)) continue;
    const free = freeHubSlots(world, c, false);
    if (!free.length) continue;
    const crate = makeOffer(world, def, c, rng, pending);
    if (!crate) continue;
    crate.loc = { kind: 'city', cityId: c.id, slot: rng.pick(free) };
    world.crates[crate.id] = crate;
    const k = crate.to + '|' + crate.cargo;
    pending.set(k, (pending.get(k) ?? 0) + 1);
  }
}

/** Une société de la ville choisit quoi expédier, et où : là où la demande est forte. */
function makeOffer(world: WorldState, def: WorldDef, c: CityDef, rng: Rng, pending: Map<string, number>): CrateState | null {
  const co = rng.pick(c.companies);
  const cands: { good: string; dest: CityDef; d: number; w: number }[] = [];
  for (const good of co.produces) {
    for (const dest of def.cities) {
      if (dest === c) continue;
      const d = world.market[dest.id]?.demand[good];
      if (d === undefined) continue;
      // les caisses déjà en route vers cette ville comptent : on ne l'inonde pas
      const eff = Math.max(0.05, d - 0.12 * (pending.get(dest.id + '|' + good) ?? 0));
      const dist = Math.hypot(dest.center.x - c.center.x, dest.center.z - c.center.z);
      cands.push({ good, dest, d, w: eff ** 2.2 / Math.pow(Math.max(1500, dist), 0.7) });
    }
  }
  if (!cands.length) return null;
  let r = rng.next() * cands.reduce((a, b) => a + b.w, 0);
  let pick = cands[cands.length - 1];
  for (const x of cands) { r -= x.w; if (r <= 0) { pick = x; break; } }
  const mass = Math.round(rng.range(120, 420) / 10) * 10;
  return {
    id: `crate-${world.nextId++}`, cargo: pick.good, company: co.company, from: c.id, to: pick.dest.id,
    reward: offerReward(c, pick.dest, pick.good, mass, pick.d, rng.range(0.9, 1.1)), mass,
    loc: { kind: 'gone' }, deliveredAt: null, postedAt: world.hours,
  };
}
