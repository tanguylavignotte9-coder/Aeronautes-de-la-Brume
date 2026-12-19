import { DT, FOG_TOP, GRAVITY } from '../constants';
import { clamp, forwardOf, rightOf, localToWorld, vdot, wrapAngle, type Vec3, v3 } from '../math';
import type { ShipState, WorldState, CrateState, FaultKind } from './state';
import { SHIP, SHIP_HULL_SPHERES, SHIP_CARGO_SLOTS, SHIP_PROPS, FAULT_SPOTS } from './shipLayout';
import { type WorldDef, type PierDef, obstaclesNear } from './worldGen';
import { CLOUD_BASE, CLOUD_TOP, THIN_AIR } from './altitude';
import { windAt, rainAt, turbulenceAt, weatherTempOffset } from './weather';

/**
 * Simulation systémique du dirigeable :
 *  charbon -> foyer -> chaudière (eau, température, pression de saturation) -> vapeur
 *  vapeur -> machine (régulateur, levier de marche) -> hélices -> poussée
 *  vapeur -> alternateur -> accumulateurs -> éclairage de bord
 *  vapeur -> injecteur (eau du réservoir) / sifflet / soupape de sûreté
 *  gaz des brûleurs -> veilleuse / brûleur régulateur / gros brûleur -> air chaud du ballon
 *  air chaud (moins dense que l'air ambiant) + lest + masse embarquée -> portance -> altitude
 *  brume toxique -> corrosion de la coque et de l'enveloppe
 */
export const COAL_HEAT_KJ = 26000;
const LATENT_KJ = 2100;
const SAFETY_BAR = 15;
/** Pression de consigne du régulateur à boules (bar). */
export const GOVERNOR_BAR = 12;
/** Charbon que peut contenir le foyer (kg). */
export const FIRE_CAP = 39;
/**
 * Réservoir secondaire de vapeur détendue : la chaudière (circuit primaire, haute pression,
 * qui peut varier de 6 à 15 bar) le remplit par un détendeur taré ; la machine, l'alternateur
 * et le sifflet y puisent à pression constante. C'est une réserve tampon : tant qu'elle reste
 * au-dessus de ~4,5 bar, la machine donne toute sa puissance.
 */
export const RESERVE = {
  /** Pression de tarage du détendeur (bar). */
  set: 7,
  /** Vapeur stockée par bar (kg/bar) : ~84 kg au tarage, ~4 min de pleine marche sans chauffe. */
  kgPerBar: 12,
  /** Débit maximal du détendeur (kg/s). */
  maxFlow: 1.1,
  max: 9,
};

/** Ballon : volume « effectif » (m³), capacité thermique (kJ/K), pertes (kW/K). */
/** Poussée maximale des deux hélices réunies (N) et inertie en lacet (kg·m², ramenée). */
export const PROP_THRUST = 12350;
const YAW_INERTIA = 450000;

export const BALLOON = {
  volume: 42000,
  heatCap: 1716,
  loss: 7,
  ventLoss: 40,
  pilotKW: 30,
  regKW: 900,
  mainKW: 2400,
  /** Énergie utile par kg de gaz brûlé (kJ) — rendement compris. */
  fuelKJ: 6000,
  maxSafe: 120,
};

/** Pression de vapeur saturante (bar absolus) — équation d'Antoine. */
export function saturationBar(tempC: number): number {
  if (tempC < 1) return 0.006;
  return Math.pow(10, 8.14019 - 1810.94 / (244.485 + tempC)) / 750.06;
}

/** Densité de l'air (kg/m³) selon l'altitude. */
export const airDensity = (y: number) => 1.225 * Math.exp(-(y - FOG_TOP) / 2500) * (y > THIN_AIR ? Math.exp(-(y - THIN_AIR) / 150) : 1);

/** Température ambiante (°C) : cycle jour/nuit et gradient d'altitude. */
export function ambientTemp(world: WorldState, pos: Vec3): number {
  const h = world.hours % 24;
  return 13 + 5 * Math.sin(((h - 9) / 24) * Math.PI * 2) - 0.0065 * (pos.y - FOG_TOP) + weatherTempOffset(world, pos);
}

/** Portance (kg) d'un ballon à air chaud. */
export function balloonLift(s: ShipState, world: WorldState): number {
  const ta = ambientTemp(world, s.pos) + 273.15;
  const te = s.balloon.temp + 273.15;
  return Math.max(0, BALLOON.volume * airDensity(s.pos.y) * (1 - ta / te) * (1 - s.balloon.damage * 0.5));
}

/** Navire du joueur au réveil : tout est éteint et froid, à lui de tout mettre en route. */
export function coldStart(s: ShipState, ambient: number) {
  const c = s.controls;
  c.pilotLit = false; c.burnerReg = 0; c.burnerMain = 0; c.alternator = 0; c.lights = false;
  c.damper = 0.3; c.damperShut = false; c.injector = 0; c.throttle = 0; c.reverser = 0; c.doorOpen = false;
  s.fire = { coal: 0, temp: ambient, lit: false };
  s.boiler.temp = ambient; s.boiler.pressure = 0; s.boiler.reserve = 0; s.boiler.reserveP = 0;
  s.balloon.temp = ambient;
  s.electric.lit = false;
}

export function newShip(id: string, name: string, pos: Vec3, yaw: number, isAI: boolean): ShipState {
  return {
    id, name, isAI, pos: { ...pos }, vel: v3(), yaw, yawRate: 0, pitch: 0, roll: 0,
    controls: {
      rudder: 0, throttle: 0, reverser: 0, pilotLit: true, burnerReg: 0.45, burnerMain: 0, ventValve: 0, ballastValve: 0,
      damper: 0.3, governorSet: GOVERNOR_BAR, damperShut: false, injector: 0, alternator: 0.3, doorOpen: false, lights: true, chestOpen: false, whistle: 0,
      blast: false, ventPull: false, ballastPull: false,
    },
    fire: { coal: 6, temp: 520, lit: true },
    boiler: { water: 300, temp: 170, pressure: saturationBar(170) - 1, damage: 0, safetyOpen: false, reserve: RESERVE.kgPerBar * RESERVE.set, reserveP: RESERVE.set },
    engine: { rpm: 0, crank: 0 },
    balloon: { temp: 80, fuel: 220, damage: 0, heatKW: 0, wet: 0, ice: 0 },
    electric: { charge: 0.75, gen: 0, drain: 0, lit: true },
    tanks: { coal: 320, water: 700, ballast: 900 },
    hull: 1,
    wear: { boiler: 1, engine: 1 },
    faults: [],
    comfort: { music: null, stove: false, coffee: 0 },
    moored: null,
    cargoSlots: SHIP_CARGO_SLOTS.map(() => null),
    mass: 0, lift: 0, steamFlow: 0, airspeed: 0,
  };
}

export function shipMass(s: ShipState, crates: Record<string, CrateState>, extra = 0): number {
  let m = SHIP.dryMass + s.tanks.coal + s.tanks.water + s.tanks.ballast + s.boiler.water + s.fire.coal + s.balloon.fuel + (s.balloon.wet ?? 0) + (s.balloon.ice ?? 0) + extra;
  for (const id of s.cargoSlots) if (id && crates[id]) m += crates[id].mass;
  return m;
}

export interface ShipStepCtx {
  world: WorldState;
  def: WorldDef;
  /** Masse des personnages à bord. */
  passengers: number;
  emit: (kind: import('./state').GameEvent['kind'], pos: Vec3) => void;
  /** Tirage aléatoire déterministe 0..1 (RNG de la simulation). */
  rand: () => number;
  /** Note au carnet des joueurs à bord. */
  note?: (s: ShipState, text: string) => void;
}

export function stepShipSystems(s: ShipState, ctx: ShipStepCtx) {
  const c = s.controls;
  const dt = DT;

  // ---------- Régulateur à boules ----------
  // asservit le registre d'air du foyer à la pression : il ouvre sous 12 bar, ferme au-dessus
  {
    const want = c.damperShut ? 0 : clamp(0.55 + ((c.governorSet ?? GOVERNOR_BAR) - s.boiler.pressure) * 0.3, 0.06, 1);
    c.damper += (want - c.damper) * Math.min(1, dt * 0.5);
  }

  // ---------- Foyer ----------
  const f = s.fire;
  let burn = 0;
  if (f.lit && f.coal > 0 && !c.damperShut) {
    const ignite = clamp((f.temp - 120) / 300, 0, 1);
    burn = (0.012 + 0.11 * c.damper + (c.doorOpen ? 0.03 : 0)) * Math.min(1, f.coal / 4) * Math.max(0.15, ignite);
    burn = Math.min(burn, f.coal / dt);
  }
  f.coal = Math.max(0, f.coal - burn * dt);
  const targetT = burn > 0 ? (220 + 1050 * Math.min(1, burn / 0.11)) * (c.doorOpen ? 0.75 : 1) : 20;
  f.temp += (targetT - f.temp) * dt * (targetT > f.temp ? 0.25 : 0.06);
  // sans air (tirage fermé) le feu s'étouffe : le charbon restant ne brûle plus
  if (f.lit && (f.coal <= 0.01 || c.damperShut) && f.temp < 140) f.lit = false;
  // une chaudière usée (tartre, tubes fatigués) rend moins de chaleur à l'eau
  const wear = (s.wear ??= { boiler: 1, engine: 1 });
  const faults = (s.faults ??= []);
  const heatKW = burn * COAL_HEAT_KJ * (c.doorOpen ? 0.45 : 0.62) * (0.75 + 0.25 * wear.boiler);
  wear.boiler = Math.max(0, wear.boiler - (burn / 0.11) * dt * (0.03 / 120));

  // ---------- Chaudière (circuit primaire, haute pression) ----------
  const b = s.boiler;
  if (b.reserve === undefined) { b.reserve = 0; b.reserveP = 0; }
  const pAbs = saturationBar(b.temp);
  b.pressure = pAbs - 1;
  const gauge = Math.max(0, b.pressure);
  const steamAvail = b.water > 5 && gauge > 0.2;

  // ---------- Détendeur -> réservoir secondaire ----------
  const resP = b.reserve / RESERVE.kgPerBar;
  // le détendeur s'ouvre quand le réservoir passe sous le tarage, si la chaudière a plus de pression
  const demand = clamp((RESERVE.set - resP) / 0.6, 0, 1);
  const head = clamp(Math.sqrt(Math.max(0, gauge - resP) / 3), 0, 1);
  const reducer = steamAvail ? RESERVE.maxFlow * demand * head : 0;
  const secK = clamp((resP - 1.5) / 3, 0, 1);  // 1,5 bar : la machine cale ; 4,5 bar et plus : pleine puissance
  const engineSteam = c.throttle * 0.36 * (b.reserve > 0.5 ? 0.35 + 0.65 * secK : 0);
  const altSteam = c.alternator * 0.04 * (b.reserve > 0.5 ? 1 : 0);
  const whistleSteam = c.whistle > 0 && resP > 0.5 ? 0.1 : 0;
  const leak = b.reserve * (faults.includes('leak') ? 0.012 : 0.0006); // condensation / fuites (joint soufflé : ça siffle)
  let out = engineSteam + altSteam + whistleSteam + leak;
  out = Math.min(out, b.reserve / dt + reducer);
  b.reserve = clamp(b.reserve + (reducer - out) * dt, 0, RESERVE.kgPerBar * RESERVE.max);
  b.reserveP = b.reserve / RESERVE.kgPerBar;

  // l'injecteur prend sa vapeur directement sur le primaire
  const injectorOn = c.injector > 0 && gauge > 1.2 && s.tanks.water > 0;
  const feed = injectorOn ? Math.min(c.injector * 1.96, s.tanks.water / dt) : 0;
  const injectorSteam = injectorOn ? c.injector * 0.06 : 0;
  if (b.safetyOpen) { if (gauge < SAFETY_BAR - 0.8) b.safetyOpen = false; }
  else if (gauge > SAFETY_BAR) b.safetyOpen = true;
  const safetySteam = b.safetyOpen ? 0.5 + (gauge - SAFETY_BAR + 0.8) * 0.6 : 0;
  let steam = reducer + injectorSteam + safetySteam;
  steam = Math.min(steam, Math.max(0, b.water - 1) / dt);
  s.steamFlow = engineSteam;

  const heatCap = b.water * 4.186 + 900; // kJ/K (eau + acier)
  const lossKW = 0.9 * (b.temp - 20);
  const dE = heatKW - lossKW - steam * LATENT_KJ - feed * 4.186 * (b.temp - 15);
  b.temp = clamp(b.temp + (dE / heatCap) * dt, 15, 260);
  b.water = clamp(b.water - steam * dt + feed * dt, 0, SHIP.caps.boilerWater);
  s.tanks.water = Math.max(0, s.tanks.water - feed * dt);
  // surchauffe / manque d'eau
  if (gauge > 17) b.damage += (gauge - 17) * 0.03 * dt;
  if (b.water < 50 && heatKW > 150) b.damage += 0.02 * dt;
  b.damage = clamp(b.damage, 0, 1);

  // ---------- Machine (alimentée par le réservoir détendu) ----------
  const enginePower = (engineSteam > 0 ? clamp(c.throttle * (0.35 + 0.65 * secK) * 1.1, 0, 1.15) : 0)
    * (0.8 + 0.2 * wear.engine) * (faults.includes('bearing') ? 0.6 : 1);
  wear.engine = Math.max(0, wear.engine - s.engine.rpm * dt * (faults.includes('bearing') ? 0.12 : 0.03) / 120);
  // la machine tourne toujours dans le même sens : ce sont les nacelles qui orientent la poussée
  const targetRpm = enginePower;
  s.engine.rpm += (targetRpm - s.engine.rpm) * dt * 0.6;
  s.engine.rpm = Math.max(0, s.engine.rpm);
  // nacelles orientables : la marche donne le sens (avant / arrière / neutre = nacelles en
  // travers, poussées opposées), la barre crée une poussée différentielle pour pivoter
  {
    const base = c.reverser;
    const want = [clamp(base + 2 * c.rudder, -1, 1), clamp(base - 2 * c.rudder, -1, 1)];
    const pods = (s.engine.pods ??= [0, 0]);
    for (let i = 0; i < 2; i++) {
      const target = Math.acos(want[i]);
      pods[i] += clamp(target - pods[i], -1.1 * dt, 1.1 * dt); // ~3 s pour un demi-tour
    }
  }
  s.engine.crank = (s.engine.crank + s.engine.rpm * dt * 14) % (Math.PI * 2);

  // ---------- Alternateur & éclairage ----------
  const e = s.electric;
  e.gen = altSteam > 0 && !faults.includes('fuse') ? (altSteam / 0.04) * 0.012 * Math.min(1, b.reserveP / 3) : 0;
  const drain = c.lights ? 0.0035 : 0.0003;
  e.drain = drain;
  e.charge = clamp(e.charge + (e.gen - drain) * dt, 0, 1);
  e.lit = c.lights && e.charge > 0.02;

  // ---------- Brûleurs & ballon (montgolfière) ----------
  const bl = s.balloon;
  if (bl.fuel <= 0 && c.pilotLit) { c.pilotLit = false; ctx.emit('cough', localToWorld(SHIP.burner, s.pos, s.yaw)); }
  const main = Math.max(c.burnerMain, c.blast ? 1 : 0);
  const fired = c.pilotLit && bl.fuel > 0;
  const burnerKW = fired ? BALLOON.pilotKW + BALLOON.regKW * c.burnerReg + BALLOON.mainKW * main : 0;
  bl.heatKW = burnerKW;
  bl.fuel = Math.max(0, bl.fuel - (burnerKW / BALLOON.fuelKJ) * dt);
  const ta = ambientTemp(ctx.world, s.pos);
  const vent = Math.max(c.ventValve, c.ventPull ? 1 : 0);
  // pluie : l'enveloppe se gorge d'eau (masse) et se refroidit (évaporation) ; elle sèche à la chaleur
  const rain = rainAt(ctx.world, s.pos);
  const wetMax = 250 * rain;
  if (bl.wet < wetMax) bl.wet = Math.min(wetMax, bl.wet + 5 * rain * dt);
  else bl.wet = Math.max(wetMax, bl.wet - (1.2 + Math.max(0, bl.temp - 40) * 0.04) * dt);
  // givre : dans le plafond nuageux, l'enveloppe et le gréement se chargent de glace
  {
    const y = s.pos.y;
    const inCloud = y > CLOUD_BASE - 15 && y < CLOUD_TOP + 25;
    if (inCloud) bl.ice = Math.min(600, (bl.ice ?? 0) + (1.6 + Math.max(0, y - CLOUD_BASE) * 0.02) * dt);
    else if (y > CLOUD_TOP) bl.ice = Math.min(600, (bl.ice ?? 0) + 0.4 * dt);
    else bl.ice = Math.max(0, (bl.ice ?? 0) - (0.5 + Math.max(0, ta) * 0.12 + Math.max(0, bl.temp - 60) * 0.02) * dt);
  }
  const wind = windAt(ctx.world, s.pos);
  const windSpd = Math.hypot(wind.x, wind.z);
  const lossBalloon = (BALLOON.loss * (1 + bl.damage) * (faults.includes('tear') ? 1.35 : 1) * (1 + windSpd * 0.02) + BALLOON.ventLoss * vent + rain * 10) * (bl.temp - ta);
  // gouttières de l'enveloppe : la pluie remplit le réservoir d'eau
  s.tanks.water = Math.min(SHIP.caps.water, s.tanks.water + rain * 0.9 * dt);
  // rafales : la veilleuse peut être soufflée (moins si le brûleur est ouvert)
  const turb = turbulenceAt(ctx.world, s.pos);
  if (c.pilotLit && !s.moored && windSpd > 12 && turb > 0.5) {
    const p = (windSpd - 12) * 0.0005 * (turb - 0.4) * (1 - c.burnerReg * 0.6) * (1 + rain) * dt;
    if (ctx.rand() < p) {
      c.pilotLit = false;
      ctx.emit('cough', localToWorld(SHIP.burner, s.pos, s.yaw));
      ctx.note?.(s, 'Une rafale a soufflé la veilleuse des brûleurs !');
    }
  }
  bl.temp += ((burnerKW - lossBalloon) / BALLOON.heatCap) * dt;
  bl.temp = Math.max(ta, bl.temp);
  if (bl.temp > BALLOON.maxSafe) bl.damage = clamp(bl.damage + (bl.temp - BALLOON.maxSafe) * 0.0015 * dt, 0, 1);

  // ---------- Lest ----------
  const ballast = Math.max(c.ballastValve, c.ballastPull ? 1 : 0);
  s.tanks.ballast = Math.max(0, s.tanks.ballast - ballast * 60 * dt);
  c.whistle = Math.max(0, c.whistle - dt);

  // ---------- Pannes en vol ----------
  // rares (une toutes les ~15 min de vol), plus fréquentes quand le navire est usé
  if (!s.isAI && !s.moored) {
    const roll = (k: FaultKind, rate: number, label: string) => {
      if (faults.includes(k) || ctx.rand() >= rate * dt) return;
      faults.push(k);
      ctx.emit('fault', localToWorld(FAULT_SPOTS[k].pos, s.pos, s.yaw));
      ctx.note?.(s, label);
    };
    const base = 1 / 4500;
    roll('leak', base * (gauge > 8 ? 1 : 0) * (0.4 + 2 * (1 - wear.boiler)), 'Un joint a soufflé : fuite de vapeur à la chaufferie (clé + joint).');
    roll('bearing', base * clamp(s.engine.rpm, 0, 1) * (0.4 + 2 * (1 - wear.engine)), 'Un palier de la machine chauffe et grince (burette).');
    roll('fuse', base * 0.6 * c.alternator, 'Le fusible de l\'alternateur a grillé : les accus ne chargent plus.');
    roll('tear', base * 0.5 * (0.3 + bl.damage * 3 + (windSpd > 10 ? 1 : 0)), 'Une couture de l\'enveloppe a lâché : le ballon perd sa chaleur (nécessaire + rustine).');
  }
  if (faults.includes('plank')) s.hull = Math.max(0, s.hull - 0.00003 * dt);

  // ---------- Confort de bord ----------
  const cf = (s.comfort ??= { music: null, stove: false, coffee: 0 });
  if (cf.stove) cf.coffee = Math.min(1, cf.coffee + dt / 90);

  // ---------- Brume corrosive ----------
  const gondolaDepth = FOG_TOP - (s.pos.y - 0.5);
  if (gondolaDepth > 0) s.hull = Math.max(0, s.hull - 0.006 * Math.min(3, 0.5 + gondolaDepth / 5) * dt);
  const envDepth = FOG_TOP - (s.pos.y + SHIP.envelope.y - SHIP.envelope.radius);
  if (envDepth > 0) bl.damage = clamp(bl.damage + 0.004 * Math.min(4, envDepth / 3) * dt, 0, 1);
  // une coque très abîmée laisse passer la brume jusqu'à l'enveloppe
  if (s.hull < 0.3) bl.damage = clamp(bl.damage + (0.3 - s.hull) * 0.002 * dt, 0, 1);
}

export function stepShipMotion(s: ShipState, ctx: ShipStepCtx) {
  const dt = DT;
  const mass = shipMass(s, ctx.world.crates, ctx.passengers);
  s.mass = mass;
  s.lift = balloonLift(s, ctx.world);

  if (s.moored) {
    const pier = mooringPier(ctx.def, s.moored.cityId, s.moored.pier);
    if (pier) {
      // les amarres ramènent doucement le navire à son poste
      const k = 1 - Math.exp(-dt * 0.8);
      s.pos.x += (pier.berth.pos.x - s.pos.x) * k;
      s.pos.y += (pier.berth.pos.y - s.pos.y) * k;
      s.pos.z += (pier.berth.pos.z - s.pos.z) * k;
      s.yaw = wrapAngle(s.yaw + wrapAngle(s.moored.yaw - s.yaw) * k);
      s.vel = v3(); s.yawRate = 0;
      s.pitch *= 0.95; s.roll *= 0.95;
      s.airspeed = 0;
      return;
    }
  }

  const fwd = forwardOf(s.yaw), right = rightOf(s.yaw);
  const wind = windAt(ctx.world, s.pos);
  const rel = { x: s.vel.x - wind.x, y: s.vel.y - wind.y, z: s.vel.z - wind.z };
  const vF = vdot(rel, fwd), vR = vdot(rel, right);
  s.airspeed = Math.hypot(vF, vR);

  // poussée des deux nacelles (repère local : x tribord, z arrière), +30 %
  const prop = s.engine.rpm;
  const T = (PROP_THRUST / 2) * prop * prop;
  const pods = s.engine.pods ?? [0, 0];
  let Fx = 0, Fz = 0, tau = 0;
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? -1 : 1, ph = pods[i];
    // l'hélice pivote toujours par l'extérieur : en travers, chaque nacelle pousse vers la coque
    const fx = -side * Math.sin(ph) * T, fz = -Math.cos(ph) * T;
    const px = SHIP_PROPS[i].x, pz = SHIP_PROPS[i].z;
    Fx += fx; Fz += fz;
    tau += pz * fx - px * fz;
  }
  const thrust = -Fz; // composante vers l'avant
  const dragF = -28 * vF * Math.abs(vF) * (vF < 0 ? 1.8 : 1); // poupe plus massive : on recule moins vite
  const dragR = -160 * vR * Math.abs(vR) - 120 * vR;
  const fx = fwd.x * (thrust + dragF) + right.x * (dragR + Fx);
  const fz = fwd.z * (thrust + dragF) + right.z * (dragR + Fx);
  // l'air qui monte ou descend entraîne le ballon (ascendances, rabattants)
  const fy = (s.lift - mass) * GRAVITY - 650 * rel.y * Math.abs(rel.y) - 300 * rel.y;
  const inertia = mass * 1.3; // masse ajoutée de l'air déplacé
  const inertiaY = mass * 1.7; // verticalement, le ballon entraîne bien plus d'air
  s.vel.x += (fx / inertia) * dt;
  s.vel.y += (fy / inertiaY) * dt;
  s.vel.z += (fz / inertia) * dt;

  // gouvernail : il n'agit que par le vent relatif (aucun effet à l'arrêt dans l'air)
  const rudderEff = 0.0003 * vF * Math.abs(vF);
  // effet girouette : les empennages ramènent le nez dans le vent relatif (rafales de travers)
  // en marche arrière les empennages travaillent à contre-flux : effet très atténué,
  // sinon le navire chercherait à se retourner face au vent relatif
  const vane = (0.0016 * vR * Math.abs(vR) + 0.004 * vR) * (vF >= 0 ? 1 : 0.15);
  // couple des nacelles : yaw croissant = virage à bâbord
  const yawAcc = -s.controls.rudder * rudderEff - vane + tau / YAW_INERTIA - s.yawRate * 0.5;
  s.yawRate += yawAcc * dt;
  s.yaw = wrapAngle(s.yaw + s.yawRate * dt);

  s.pos.x += s.vel.x * dt; s.pos.y += s.vel.y * dt; s.pos.z += s.vel.z * dt;

  // assiette visuelle
  const accF = (thrust + dragF) / inertia;
  s.pitch += (clamp(-accF * 0.04 + s.vel.y * 0.006, -0.08, 0.08) - s.pitch) * dt * 1.5;
  const turb = turbulenceAt(ctx.world, s.pos);
  const t = ctx.world.tick * dt;
  const shake = turb * 0.5 * (0.025 + Math.hypot(wind.x, wind.z) * 0.002);
  s.roll += (clamp(s.yawRate * vF * 0.02 - vR * 0.01, -0.1, 0.1) + shake * Math.sin(t * 1.9 + s.pos.x * 0.01) - s.roll) * dt * 1.5;
  s.pitch += shake * 0.6 * Math.sin(t * 1.3 + 2) * dt * 1.5;

  collideShip(s, ctx);
}

function collideShip(s: ShipState, ctx: ShipStepCtx) {
  for (const sp of SHIP_HULL_SPHERES) {
    const c = localToWorld(sp.c, s.pos, s.yaw);
    for (const k of obstaclesNear(ctx.def, c.x, c.z, sp.r + 2)) {
      const o = ctx.def.obstacles[k];
      if (c.x + sp.r < o.min.x || c.x - sp.r > o.max.x || c.y + sp.r < o.min.y || c.y - sp.r > o.max.y || c.z + sp.r < o.min.z || c.z - sp.r > o.max.z) continue;
      const px = clamp(c.x, o.min.x, o.max.x), py = clamp(c.y, o.min.y, o.max.y), pz = clamp(c.z, o.min.z, o.max.z);
      let nx = c.x - px, ny = c.y - py, nz = c.z - pz;
      const d = Math.hypot(nx, ny, nz);
      if (d >= sp.r || d < 1e-6) continue;
      nx /= d; ny /= d; nz /= d;
      const pen = sp.r - d;
      s.pos.x += nx * pen; s.pos.y += ny * pen; s.pos.z += nz * pen;
      const vn = s.vel.x * nx + s.vel.y * ny + s.vel.z * nz;
      if (vn < 0) {
        s.vel.x -= vn * nx * 1.3; s.vel.y -= vn * ny * 1.3; s.vel.z -= vn * nz * 1.3;
        if (-vn > 2.5) {
          s.hull = Math.max(0, s.hull - (-vn - 2.5) * 0.04);
          ctx.emit('thud', c);
          if (!s.isAI && -vn > 3.2 && !(s.faults ??= []).includes('plank')) {
            s.faults.push('plank');
            ctx.note?.(s, 'Le choc a enfoncé un bordé de la coque (marteau + tôle).');
          }
        }
        s.yawRate *= 0.7;
      }
    }
  }
  // autres dirigeables
  for (const o of Object.values(ctx.world.ships)) {
    if (o === s) continue;
    const d = Math.hypot(o.pos.x - s.pos.x, o.pos.z - s.pos.z);
    if (d < 34 && Math.abs(o.pos.y - s.pos.y) < 16) {
      // test grossier gondole/ballon : axes des deux navires
      const push = (34 - d) * 0.02;
      const nx = (s.pos.x - o.pos.x) / (d || 1), nz = (s.pos.z - o.pos.z) / (d || 1);
      if (closestShipDistance(s, o) < 12) {
        s.pos.x += nx * push; s.pos.z += nz * push;
        s.vel.x += nx * push; s.vel.z += nz * push;
      }
    }
  }
}

function closestShipDistance(a: ShipState, b: ShipState): number {
  let best = Infinity;
  for (let i = -16; i <= 16; i += 8) for (let j = -16; j <= 16; j += 8) {
    const pa = localToWorld({ x: 0, y: 6, z: i }, a.pos, a.yaw);
    const pb = localToWorld({ x: 0, y: 6, z: j }, b.pos, b.yaw);
    best = Math.min(best, Math.hypot(pa.x - pb.x, pa.y - pb.y, pa.z - pb.z));
  }
  return best;
}

export function mooringPier(def: WorldDef, cityId: string, pier: number): PierDef | undefined {
  return def.cities.find((c) => c.id === cityId)?.piers[pier];
}

/** Poste d'amarrage atteignable par ce navire (proche et lent). */
export function findBerth(def: WorldDef, s: ShipState, world: WorldState, maxD = 12, yawTol = 0.6, maxV = 3): { cityId: string; pier: number; yaw: number } | null {
  for (const c of def.cities) {
    for (let i = 0; i < c.piers.length; i++) {
      const p = c.piers[i];
      const d = Math.hypot(p.berth.pos.x - s.pos.x, p.berth.pos.z - s.pos.z);
      const dy = Math.abs(p.berth.pos.y - s.pos.y);
      // les deux sens d'accostage sont possibles (proue vers la ville ou vers le large)
      const yaws = [p.berth.yaw, wrapAngle(p.berth.yaw + Math.PI)];
      const yaw = yaws.find((y) => Math.abs(wrapAngle(y - s.yaw)) < yawTol);
      const taken = Object.values(world.ships).some((o) => o !== s && o.moored?.cityId === c.id && o.moored.pier === i);
      if (!taken && yaw !== undefined && d < maxD && dy < 5 && Math.hypot(s.vel.x, s.vel.z) < maxV) return { cityId: c.id, pier: i, yaw };
    }
  }
  return null;
}
