import * as THREE from 'three';
import type { WorldDef } from '../../shared/sim/worldGen';
import type { FacilityCode, PlayerState, ShipState } from '../../shared/sim/state';
import { SHIP } from '../../shared/sim/shipLayout';
import { GAS_PRICE, WATER_PRICE } from '../../shared/sim/economy';
import { mats } from './materials';
import { dialTexture, plaque2Texture, textCanvas } from './textures';

export type FacilityKind = 'coal' | 'water' | 'gas';

/**
 * Boîtier compteur en fonte fixé à côté de chaque installation de quai (goulotte, eau, gaz).
 * Tout est mécanique et lisible dans le monde :
 *  - un cadran « réservoir du navire » (l'aiguille ne bouge que si un navire est amarré au
 *    ponton : la manche ou la goulotte lui est raccordée) ;
 *  - deux compteurs à tambours : kilos servis et couronnes encaissées lors de la dernière
 *    manœuvre ;
 *  - cinq voyants gravés : PRÊT, SERVI, PLEIN, NON AMARRÉ, BOURSE ;
 *  - une plaque émaillée du tarif.
 * La partie fixe est fusionnée dans la géométrie de la ville ; la partie animée (aiguille,
 * voyants, tambours) n'existe qu'en un exemplaire, posé sur le boîtier le plus proche.
 */

/** Emplacement du boîtier dans le repère de l'installation (face tournée vers l’axe du ponton). */
const CAB_POS = new THREE.Vector3(-0.72, 0, -0.5);
const CAB_YAW = -Math.PI / 2;
/** Repère du boîtier : face avant à z = FACE, en hauteur. */
const FACE = 0.072;
const DIAL = { x: -0.18, y: 1.58, r: 0.13 };
const DRUMS = { x: 0.14, y: 1.66, w: 0.3, h: 0.12 };
const TARIFF = { x: 0.14, y: 1.5, w: 0.3, h: 0.1 };
const LAMP_Y = 1.3;
const LAMP_X = (i: number) => -0.26 + i * 0.13;
const LAMPS: { code: FacilityCode | 'ready'; label: string; color: number }[] = [
  { code: 'ready', label: 'PRÊT', color: 0xf0d080 },
  { code: 'ok', label: 'SERVI', color: 0x50e060 },
  { code: 'full', label: 'PLEIN', color: 0xf0a020 },
  { code: 'moor', label: 'NON AMARRÉ', color: 0xf03020 },
  { code: 'money', label: 'BOURSE', color: 0xf03020 },
];

export const facilityCap = (k: FacilityKind) => (k === 'coal' ? SHIP.caps.coal : k === 'water' ? SHIP.caps.water + SHIP.caps.ballast : SHIP.caps.fuel);
const facilityLevel = (k: FacilityKind, s: ShipState) => (k === 'coal' ? s.tanks.coal : k === 'water' ? s.tanks.water + s.tanks.ballast : s.balloon.fuel);

/** Matrice boîtier -> monde pour une installation (position au sol, orientation du ponton). */
export function cabinetMatrix(pos: { x: number; z: number }, groundY: number, yaw: number): THREE.Matrix4 {
  const fac = new THREE.Matrix4().makeRotationY(yaw).setPosition(pos.x, groundY, pos.z);
  const cab = new THREE.Matrix4().makeRotationY(CAB_YAW).setPosition(CAB_POS);
  return fac.multiply(cab);
}

let shared: ReturnType<typeof makeShared> | null = null;
function makeShared() {
  const dialMat = (k: FacilityKind) => {
    const cap = facilityCap(k);
    const label = k === 'coal' ? 'Soute du navire' : k === 'water' ? 'Eau + lest' : 'Gaz du navire';
    return new THREE.MeshStandardMaterial({ map: dialTexture(label, 0, cap, k === 'water' ? 400 : k === 'coal' ? 75 : 50, { unit: 'kg' }), roughness: 0.55 });
  };
  // bande gravée sous les voyants
  const strip = textCanvas(512, 48);
  strip.ctx.fillStyle = '#b08a42'; strip.ctx.fillRect(0, 0, 512, 48);
  strip.ctx.fillStyle = '#1d1408'; strip.ctx.textAlign = 'center'; strip.ctx.font = 'bold 19px Georgia';
  LAMPS.forEach((l, i) => strip.ctx.fillText(l.label, 256 + (LAMP_X(i) / 0.35) * 256, 31, 96));
  strip.texture.needsUpdate = true;
  // tambours au repos
  const drumsTex = drawDrums(textCanvas(256, 104), 0, 0);
  return {
    dial: { coal: dialMat('coal'), water: dialMat('water'), gas: dialMat('gas') } as Record<FacilityKind, THREE.Material>,
    strip: new THREE.MeshStandardMaterial({ map: strip.texture, metalness: 0.5, roughness: 0.45 }),
    drums: new THREE.MeshStandardMaterial({ map: drumsTex, roughness: 0.5 }),
    lampGlass: LAMPS.map((l) => new THREE.MeshStandardMaterial({ color: new THREE.Color(l.color).multiplyScalar(0.25), roughness: 0.2, metalness: 0.1 })),
    tariffs: new Map<string, THREE.Material>(),
  };
}

function drawDrums(tc: ReturnType<typeof textCanvas>, kg: number, cost: number): THREE.CanvasTexture {
  const g = tc.ctx;
  g.fillStyle = '#2a2018'; g.fillRect(0, 0, 256, 104);
  const row = (val: number, digits: number, y: number, unit: string) => {
    const str = String(Math.max(0, Math.min(10 ** digits - 1, Math.round(val)))).padStart(digits, '0');
    for (let i = 0; i < digits; i++) {
      const x = 12 + i * 34;
      const gr = g.createLinearGradient(0, y, 0, y + 40);
      gr.addColorStop(0, '#5a5550'); gr.addColorStop(0.5, '#151210'); gr.addColorStop(1, '#5a5550');
      g.fillStyle = gr; g.fillRect(x, y, 30, 40);
      g.fillStyle = '#efe6cc'; g.font = 'bold 30px Georgia'; g.textAlign = 'center';
      g.fillText(str[i], x + 15, y + 31);
    }
    g.fillStyle = '#d8c08a'; g.font = 'bold 22px Georgia'; g.textAlign = 'left';
    g.fillText(unit, 20 + digits * 34, y + 30);
  };
  row(kg, 4, 6, 'kg');
  row(cost, 4, 56, 'c.');
  tc.texture.needsUpdate = true;
  return tc.texture;
}

/**
 * Ajoute la partie fixe d'un boîtier à la géométrie fusionnée de la ville.
 * add(matériau, géométrie déjà placée dans le monde).
 */
export function addFacilityCabinet(add: (m: THREE.Material, g: THREE.BufferGeometry) => void, kind: FacilityKind, tariff: number, pos: { x: number; z: number }, groundY: number, yaw: number) {
  shared ??= makeShared();
  const M = mats();
  const mtx = cabinetMatrix(pos, groundY, yaw);
  const put = (m: THREE.Material, g: THREE.BufferGeometry, x: number, y: number, z: number) => add(m, g.translate(x, y, z).applyMatrix4(mtx));
  put(M.blackIron, new THREE.BoxGeometry(0.12, 1.12, 0.12), 0, 0.56, 0);
  put(M.blackIron, new THREE.BoxGeometry(0.76, 0.64, 0.14), 0, 1.47, 0);
  put(M.brass, new THREE.BoxGeometry(0.8, 0.04, 0.17), 0, 1.81, 0);
  put(M.brass, new THREE.BoxGeometry(0.8, 0.04, 0.17), 0, 1.13, 0);
  // cadran
  put(M.brass, new THREE.CylinderGeometry(DIAL.r * 1.12, DIAL.r * 1.12, 0.03, 20).rotateX(Math.PI / 2), DIAL.x, DIAL.y, FACE);
  put(shared.dial[kind], new THREE.CircleGeometry(DIAL.r, 24), DIAL.x, DIAL.y, FACE + 0.017);
  // tambours
  put(M.brass, new THREE.BoxGeometry(DRUMS.w + 0.03, DRUMS.h + 0.03, 0.01), DRUMS.x, DRUMS.y, FACE);
  put(shared.drums, new THREE.PlaneGeometry(DRUMS.w, DRUMS.h), DRUMS.x, DRUMS.y, FACE + 0.007);
  // tarif
  const key = kind + tariff.toFixed(3);
  let tm = shared.tariffs.get(key);
  if (!tm) {
    const txt = kind === 'coal' ? `${tariff.toFixed(2)} c. le kg` : kind === 'water' ? `${(WATER_PRICE * 1000).toFixed(0)} c. la tonne` : `${GAS_PRICE.toFixed(2)} c. le kg`;
    tm = new THREE.MeshStandardMaterial({ map: plaque2Texture('TARIF', txt, '#2f4a6a', '#efe6cc'), metalness: 0.3, roughness: 0.4 });
    shared.tariffs.set(key, tm);
  }
  put(tm, new THREE.PlaneGeometry(TARIFF.w, TARIFF.h), TARIFF.x, TARIFF.y, FACE + 0.002);
  // voyants (verres éteints) et leur bande gravée
  LAMPS.forEach((_, i) => {
    put(M.brass, new THREE.CylinderGeometry(0.04, 0.04, 0.02, 10).rotateX(Math.PI / 2), LAMP_X(i), LAMP_Y, FACE + 0.005);
    put(shared!.lampGlass[i], new THREE.SphereGeometry(0.03, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), LAMP_X(i), LAMP_Y, FACE + 0.015);
  });
  put(shared.strip, new THREE.PlaneGeometry(0.7, 0.066), 0, LAMP_Y - 0.085, FACE + 0.002);
}

/** Partie animée : un seul exemplaire, posé sur le boîtier de l'installation la plus proche. */
export class FacilityBoard {
  readonly group = new THREE.Group();
  private needle = new THREE.Group();
  private lamps: THREE.Mesh[] = [];
  private drums = textCanvas(256, 104);
  private drumKey = '';
  private current: string | null = null;
  private needleVal = 0;

  constructor(private def: WorldDef) {
    shared ??= makeShared();
    this.group.matrixAutoUpdate = false;
    const nm = new THREE.Mesh(new THREE.BoxGeometry(0.012, DIAL.r * 0.85, 0.006), new THREE.MeshStandardMaterial({ color: 0x1a0d08 }));
    nm.position.y = DIAL.r * 0.42;
    this.needle.add(nm);
    this.needle.position.set(DIAL.x, DIAL.y, FACE + 0.024);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.01, 8).rotateX(Math.PI / 2), mats().brass);
    cap.position.set(DIAL.x, DIAL.y, FACE + 0.028);
    LAMPS.forEach((l, i) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: l.color }));
      m.position.set(LAMP_X(i), LAMP_Y, FACE + 0.016);
      m.visible = false;
      this.lamps.push(m);
    });
    const drumFace = new THREE.Mesh(new THREE.PlaneGeometry(DRUMS.w, DRUMS.h), new THREE.MeshStandardMaterial({ map: this.drums.texture, roughness: 0.5 }));
    drumFace.position.set(DRUMS.x, DRUMS.y, FACE + 0.009);
    this.group.add(this.needle, cap, drumFace, ...this.lamps);
    drawDrums(this.drums, 0, 0);
    this.group.visible = false;
  }

  update(me: PlayerState, ship: ShipState | undefined, tick: number, _camPos: THREE.Vector3, _objs: Map<string, THREE.Object3D>, dt: number) {
    // l'installation la plus proche du joueur (moins de 14 m)
    let best: { id: string; city: string; pier: number; kind: FacilityKind } | null = null, bestD = 14 * 14;
    for (const c of this.def.cities) {
      if (Math.hypot(c.center.x - me.pos.x, c.center.z - me.pos.z) > c.half + 200) continue;
      c.piers.forEach((p, i) => {
        for (const [kind, pos] of [['coal', p.coalChute], ['water', p.waterPipe], ['gas', p.gasPump]] as const) {
          const d = (pos.x - me.pos.x) ** 2 + (pos.z - me.pos.z) ** 2;
          if (d < bestD) { bestD = d; best = { id: `pier:${c.id}:${i}:${kind}`, city: c.id, pier: i, kind }; }
        }
      });
    }
    this.group.visible = !!best;
    if (!best) { this.current = null; return; }
    const b = best as { id: string; city: string; pier: number; kind: FacilityKind };
    const city = this.def.cities.find((c) => c.id === b.city)!;
    const pier = city.piers[b.pier];
    if (b.id !== this.current) {
      this.current = b.id;
      const pos = b.kind === 'coal' ? pier.coalChute : b.kind === 'water' ? pier.waterPipe : pier.gasPump;
      this.group.matrix.copy(cabinetMatrix(pos, city.center.y, pier.yaw));
      this.group.matrixWorldNeedsUpdate = true;
      this.drumKey = '';
    }
    const connected = !!ship?.moored && ship.moored.cityId === b.city && ship.moored.pier === b.pier;
    const cap = facilityCap(b.kind);
    const level = connected && ship ? facilityLevel(b.kind, ship) : 0;
    // aiguille amortie, comme un vrai manomètre
    this.needleVal += (level - this.needleVal) * Math.min(1, dt * 3);
    const t = Math.max(0, Math.min(1, this.needleVal / cap));
    this.needle.rotation.z = -(Math.PI * 0.75 + Math.PI * 1.5 * t) - Math.PI / 2;
    // voyants : résultat de la dernière manœuvre (12 s), sinon « prêt » si un navire est raccordé
    const note = me.note && me.note.target === b.id && tick - me.note.tick < 60 * 12 ? me.note : null;
    const blink = Math.floor(performance.now() / 350) % 2 === 0;
    const on: Record<string, boolean> = {
      ready: connected && level < cap - 1 && !note,
      ok: !!note && note.code === 'ok',
      full: note ? note.code === 'full' : connected && level >= cap - 1,
      moor: !!note && note.code === 'moor' && blink,
      money: !!note && note.code === 'money' && blink,
    };
    LAMPS.forEach((l, i) => (this.lamps[i].visible = on[l.code]));
    const kg = note?.code === 'ok' ? note.kg : 0, cost = note?.code === 'ok' ? note.cost : 0;
    const key = `${Math.round(kg)}|${cost}`;
    if (key !== this.drumKey) { this.drumKey = key; drawDrums(this.drums, kg, cost); }
  }
}
