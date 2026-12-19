import * as THREE from 'three';
import type { WorldDef, CityDef, TowerDef, HouseDef, SpanDef, WreckDef } from '../../shared/sim/worldGen';
import { PIER_GANGWAY, spanPoints } from '../../shared/sim/worldGen';
import { addFacilityCabinet } from './FacilityBoard';
import { rightOf, forwardOf } from '../../shared/math';
import { mats } from './materials';
import { worldBox, placed, merge, mesh } from './geo';
import { facadeTextures, styledFacadeTextures, plaqueTexture, clockTexture, textCanvas, plaque2Texture, roofTexture, smokeSprite } from './textures';
import { styleOf, type CityStyle, type RoofKind } from './cityStyles';
import { Rng } from '../../shared/rng';
import { buildCityExtras, buildClutter } from './CityExtras';

type V = THREE.Vector3;
const UP = new THREE.Vector3(0, 1, 0);

/** Poutre (boîte) tendue entre deux points. */
function beam(a: V, b: V, w: number, h: number): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const g = worldBox(w, h, len, 3);
  const dir = b.clone().sub(a).normalize();
  const up = Math.abs(dir.y) > 0.98 ? new THREE.Vector3(1, 0, 0) : UP;
  const m = new THREE.Matrix4().lookAt(a, b, up);
  m.setPosition(a.clone().add(b).multiplyScalar(0.5));
  g.applyMatrix4(m);
  return g;
}

/** Regroupe les géométries par matériau pour un seul appel de dessin chacun. */
class Batch {
  private map = new Map<THREE.Material, THREE.BufferGeometry[]>();
  add(m: THREE.Material, ...g: THREE.BufferGeometry[]) {
    let l = this.map.get(m);
    if (!l) this.map.set(m, (l = []));
    l.push(...g);
  }
  flush(group: THREE.Group, noShadow: Set<THREE.Material>) {
    for (const [m, l] of this.map) if (l.length) group.add(mesh(merge(l), m, !noShadow.has(m)));
    this.map.clear();
  }
}

export interface CityBoard { cityId: string; kind: 'offers' | 'reception' | 'market' | 'drydock'; page: number; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; w: number; h: number; last: string }

/** Géométrie statique des villes (style industriel, cuivre et brique) et des ruines. */
export class CityView {
  readonly group = new THREE.Group();
  private windowMats: THREE.MeshStandardMaterial[] = [];
  private bulbs: THREE.MeshStandardMaterial;
  /** Flaques de lumière au sol sous les lampes : visibles de loin, sans lumière dynamique. */
  private poolMat: THREE.MeshBasicMaterial;
  lampPositions: THREE.Vector3[] = [];
  /** Objets interactifs, par identifiant de focus. */
  interactables = new Map<string, THREE.Object3D>();
  /** Tableaux de la halle : affrètements (2 pages), réception, bourse des marchandises. */
  boards: CityBoard[] = [];
  private clocks: { hour: THREE.Object3D; minute: THREE.Object3D }[] = [];
  private houseMats: THREE.MeshStandardMaterial[];
  private towerMats: THREE.MeshStandardMaterial[];
  private footMat: THREE.MeshStandardMaterial;
  private roofCopperDS: THREE.MeshStandardMaterial;
  private paint: THREE.MeshStandardMaterial;
  private noShadow = new Set<THREE.Material>();
  /** Groupe de la ville en cours de construction. */
  private cg = new THREE.Group();
  private cityGroups: { group: THREE.Group; x: number; z: number; r: number }[] = [];
  private ruinTiles: { mesh: THREE.Mesh; x: number; z: number }[] = [];
  private S!: CityStyle;
  private roofMats = new Map<RoofKind, THREE.Material>();
  private plazaMat = new THREE.MeshStandardMaterial({ map: mats().cobble.map, color: 0xb0a490, roughness: 0.9 });
  private plant = new THREE.MeshStandardMaterial({ color: 0x4a6634, roughness: 0.9 });
  private linen = new THREE.MeshStandardMaterial({ color: 0xc8bca0, roughness: 1, side: THREE.DoubleSide });
  private spinners: { obj: THREE.Object3D; speed: number; group: THREE.Group }[] = [];
  private beacons: { sprite: THREE.Sprite; lamp: THREE.MeshStandardMaterial; pos: THREE.Vector3; on: [number, number][]; cycle: number; phase: number }[] = [];

  constructor(def: WorldDef) {
    const M = mats();
    this.bulbs = new THREE.MeshStandardMaterial({ color: 0x8a7a50, emissive: 0xffb060, emissiveIntensity: 0, roughness: 0.4 });
    {
      const cv = document.createElement('canvas'); cv.width = cv.height = 64;
      const g = cv.getContext('2d')!;
      const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      this.poolMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), color: 0xffb46a, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    }
    const lit = (t: { map: THREE.Texture; emissive: THREE.Texture }, rough = 0.85) => {
      const m = new THREE.MeshStandardMaterial({ map: t.map, emissiveMap: t.emissive, emissive: 0xffffff, emissiveIntensity: 0, roughness: rough });
      this.windowMats.push(m);
      return m;
    };
    this.lit = lit;
    this.houseMats = []; this.towerMats = [];
    this.roofMats.set('verdigris', M.verdigris).set('slate', M.roofSlate).set('copper', M.copper)
      .set('tile', new THREE.MeshStandardMaterial({ map: roofTexture('tile'), roughness: 0.85 }))
      .set('tin', new THREE.MeshStandardMaterial({ map: roofTexture('tin'), roughness: 0.6, metalness: 0.4 }));
    // l'ancien gratte-ciel : béton et verre d'avant la Brume, noirci
    this.footMat = lit(facadeTextures(150, '#4a4640', 0.06), 0.95);
    this.roofCopperDS = new THREE.MeshStandardMaterial({ map: M.copper.map, metalness: 0.65, roughness: 0.45, side: THREE.DoubleSide });
    this.paint = new THREE.MeshStandardMaterial({ map: slotPaintTexture(), transparent: true, depthWrite: false, roughness: 0.9 });
    this.noShadow = new Set<THREE.Material>([M.brass, M.blackIron, this.bulbs, this.poolMat, this.paint, M.glass]);

    const ruinMat = new THREE.MeshStandardMaterial({ map: facadeTextures(200, '#3f3d38', 0).map, roughness: 1 });
    // colosses : béton clair taché de suie, bandeaux de fenêtres béantes
    const colMat = new THREE.MeshStandardMaterial({ map: facadeTextures(207, '#8c8679', 0).map, color: 0xdad2c4, roughness: 1 });
    const spanMat = new THREE.MeshStandardMaterial({ color: 0x4a3a30, roughness: 0.8, metalness: 0.4 });
    // ruines regroupées par tuiles de 2 km (masquées au-delà de la brume)
    const rag = new THREE.MeshStandardMaterial({ color: 0x8a7c62, roughness: 1, side: THREE.DoubleSide });
    type Tile = { geos: THREE.BufferGeometry[]; cgeos: THREE.BufferGeometry[]; sgeos: THREE.BufferGeometry[]; fgeos: THREE.BufferGeometry[]; x: number; z: number };
    const tiles = new Map<string, Tile>();
    const tileAt = (x: number, z: number) => {
      const k = `${Math.floor(x / 2000)},${Math.floor(z / 2000)}`;
      let t = tiles.get(k);
      if (!t) tiles.set(k, (t = { geos: [], cgeos: [], sgeos: [], fgeos: [], x: (Math.floor(x / 2000) + 0.5) * 2000, z: (Math.floor(z / 2000) + 0.5) * 2000 }));
      return t;
    };
    for (const r of def.ruins) {
      if (r.top < -12) continue; // sous le fond opaque de la brume
      const t = tileAt(r.x, r.z);
      (r.colossus ? t.cgeos : t.geos).push(...ruinGeosOf(r));
    }
    for (const sp of def.spans) tileAt((sp.a.x + sp.b.x) / 2, (sp.a.z + sp.b.z) / 2).sgeos.push(...spanGeosOf(sp));
    for (const wk of def.wrecks) { const t = tileAt(wk.x, wk.z); const g = wreckGeosOf(wk); t.sgeos.push(...g.iron); t.fgeos.push(...g.cloth); }
    for (const t of tiles.values()) {
      for (const [geos, m] of [[t.geos, ruinMat], [t.cgeos, colMat], [t.sgeos, spanMat], [t.fgeos, rag]] as const) {
        if (!geos.length) continue;
        const me = mesh(merge(geos), m, false);
        this.group.add(me);
        this.ruinTiles.push({ mesh: me, x: t.x, z: t.z });
      }
    }

    const glow = new THREE.SpriteMaterial({ map: smokeSprite(), color: 0xffc070, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, sizeAttenuation: false, transparent: true });
    for (const c of def.cities) {
      this.cg = new THREE.Group();
      this.S = styleOf(c.id);
      const S = this.S;
      this.houseMats = S.walls.map((b, k) => this.lit(styledFacadeTextures(300 + k + c.id.length * 17, b, S.lit, S.facade)));
      this.towerMats = S.towerWalls.map((b, k) => this.lit(styledFacadeTextures(100 + k + c.id.length * 13, b, 0.15, S.towerFacade)));
      this.buildCity(c);
      this.group.add(this.cg);
      this.cityGroups.push({ group: this.cg, x: c.center.x, z: c.center.z, r: c.half + 140 });
      // phare : lanterne au sommet, et son éclat vu de loin
      const lampMat = new THREE.MeshStandardMaterial({ color: 0x8a7a50, emissive: c.beaconColor, emissiveIntensity: 0, roughness: 0.3 });
      const b = c.beacon;
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.75, 12, 8), lampMat); lamp.position.set(b.x, b.y, b.z);
      const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 1.6, 8, 1, true), mats().blackIron); cage.position.copy(lamp.position);
      (cage.material as THREE.Material).side = THREE.DoubleSide;
      const hat = new THREE.Mesh(new THREE.ConeGeometry(1.1, 0.8, 8), mats().copper); hat.position.set(b.x, b.y + 1.2, b.z);
      this.cg.add(lamp, cage, hat);
      if (!c.towers.length) {
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 1.6, 6), mats().blackIron);
        mast.position.set(b.x, b.y - 1.4, b.z);
        this.cg.add(mast);
      }
      const sm = glow.clone(); sm.color.set(c.beaconColor);
      const sprite = new THREE.Sprite(sm);
      sprite.renderOrder = 8;
      this.group.add(sprite);
      // signature du phare : éclats brefs (·) et longs (—), puis la nuit
      const on: [number, number][] = [];
      let tt = 0;
      for (const ch of c.beaconCode) { const len = ch === '—' ? 1.2 : 0.35; on.push([tt, tt + len]); tt += len + 0.55; }
      this.beacons.push({ sprite, lamp: lampMat, pos: new THREE.Vector3(b.x, b.y, b.z), on, cycle: tt + 3.2, phase: (c.center.x * 0.37 + c.center.z * 0.11) % 3 });
    }
  }
  private lit!: (t: { map: THREE.Texture; emissive: THREE.Texture }, rough?: number) => THREE.MeshStandardMaterial;

  private buildCity(c: CityDef) {
    const M = mats();
    const B = new Batch();
    const y = c.center.y;
    const rng = new Rng(Math.round(c.center.x * 7 + c.center.z));
    const P = c.port;
    const pf = P.dir, pr = rightOf(P.yaw);
    /** Point du repère du quai : along (vers l'extérieur), latéral, hauteur relative aux rues. */
    const pt = (a: number, l: number, yy = 0) => new THREE.Vector3(P.root.x + pf.x * a + pr.x * l, y + yy, P.root.z + pf.z * a + pr.z * l);
    const pbox = (a0: number, a1: number, l0: number, l1: number, y0: number, y1: number, scale = 3) => {
      const m = pt((a0 + a1) / 2, (l0 + l1) / 2, (y0 + y1) / 2);
      return placed(worldBox(l1 - l0, y1 - y0, a1 - a0, scale), m.x, m.y, m.z, P.yaw);
    };

    this.buildFoot(c, B, pt);

    // ----- plateforme -----
    B.add(M.rustIron, placed(worldBox(c.half * 2, 3, c.half * 2, 4), c.center.x, y - 1.55, c.center.z));
    B.add(M.cobble, placed(worldBox(c.half * 2, 0.1, c.half * 2, 4), c.center.x, y - 0.05, c.center.z));
    // bandeau de cuivre riveté et consoles sous le rebord
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const isPort = Math.abs(dx - pf.x) < 0.01 && Math.abs(dz - pf.z) < 0.01;
      const ex = c.center.x + dx * (c.half + 0.15), ez = c.center.z + dz * (c.half + 0.15);
      B.add(M.copper, placed(worldBox(dz ? c.half * 2 + 0.6 : 0.3, 1.2, dx ? c.half * 2 + 0.6 : 0.3, 2), ex, y - 0.9, ez));
      for (let k = -c.half + 3; k < c.half; k += 6) {
        const cx = ex + (dz ? k : 0) - dx * 0.8, cz = ez + (dx ? k : 0) - dz * 0.8;
        B.add(M.rustIron, placed(worldBox(dz ? 0.7 : 1.6, 1.4, dx ? 0.7 : 1.6, 2), cx, y - 3.6, cz));
        B.add(M.rustIron, placed(worldBox(dz ? 0.7 : 0.8, 1.6, dx ? 0.7 : 0.8, 2), cx - dx * 0.4, y - 5.1, cz - dz * 0.4));
      }
      // conduites de vapeur courant sous le rebord
      const pipe = new THREE.CylinderGeometry(0.35, 0.35, c.half * 2, 10);
      if (dz) pipe.rotateZ(Math.PI / 2); else pipe.rotateX(Math.PI / 2);
      B.add(M.copper, placed(pipe, ex - dx * 2.2, y - 4.4, ez - dz * 2.2));
      // garde-corps (le côté du port s'ouvre sur le quai)
      if (isPort) continue;
      for (let k = -c.half; k < c.half; k += 2.5) {
        const along = k + 1.25;
        const px = c.center.x + dx * c.half + (dz !== 0 ? along : 0);
        const pz = c.center.z + dz * c.half + (dx !== 0 ? along : 0);
        B.add(M.blackIron, placed(worldBox(dz !== 0 ? 2.5 : 0.08, 0.08, dx !== 0 ? 2.5 : 0.08, 1), px, y + 1.05, pz));
        B.add(M.blackIron, placed(worldBox(dz !== 0 ? 2.5 : 0.05, 0.05, dx !== 0 ? 2.5 : 0.05, 1), px, y + 0.55, pz));
        B.add(M.blackIron, placed(new THREE.CylinderGeometry(0.05, 0.07, 1.1, 6), px - (dz ? 1.25 : 0), y + 0.55, pz - (dx ? 1.25 : 0)));
      }
    }
    // poutrelles sous la dalle
    for (let k = -c.half; k <= c.half; k += 6) {
      B.add(M.iron, placed(worldBox(0.5, 1.2, c.half * 2), c.center.x + k, y - 3.6, c.center.z));
      B.add(M.iron, placed(worldBox(c.half * 2, 1.2, 0.5), c.center.x, y - 3.6, c.center.z + k));
    }
    // place centrale dallée
    const n = Math.round((c.half * 2) / c.cell);
    const plazaHalf = (n >= 8 ? 1.5 : 0.5) * c.cell;
    B.add(this.plazaMat, placed(worldBox(plazaHalf * 2, 0.06, plazaHalf * 2, 6), c.center.x, y + 0.03, c.center.z));

    // ----- maisons, ateliers, usines -----
    for (const h of c.houses) this.buildHouse(c, h, B, rng);
    for (const st of c.stacks) {
      const hgt = st.y - y;
      B.add(M.brick, placed(new THREE.CylinderGeometry(0.85, 1.25, hgt, 12), st.x, y + hgt / 2, st.z));
      for (let yy = 6; yy < hgt; yy += 5) B.add(M.blackIron, placed(new THREE.CylinderGeometry(1.32 - yy * 0.017, 1.32 - yy * 0.017, 0.25, 12), st.x, y + yy, st.z));
      B.add(M.rustIron, placed(new THREE.CylinderGeometry(1.05, 0.9, 0.8, 12), st.x, st.y - 0.4, st.z));
    }

    // ----- flèches et clocher -----
    c.towers.forEach((t, i) => {
      const h = t.top - t.bottom;
      B.add(this.towerMats[t.seed % this.towerMats.length], placed(worldBox(t.w, h, t.d, 13), t.x, t.bottom + h / 2, t.z));
      for (let yy = t.bottom + 6; yy < t.top - 1; yy += 9) B.add(M.copper, placed(worldBox(t.w + 0.5, 0.4, t.d + 0.5, 2), t.x, yy, t.z));
      B.add(M.copper, placed(worldBox(t.w + 0.8, 0.7, t.d + 0.8, 2), t.x, t.top + 0.35, t.z));
      const spire = new THREE.ConeGeometry(Math.max(t.w, t.d) * 0.72, i === c.towers.length - 1 && c.hasClock ? 7 : 11, 4).rotateY(Math.PI / 4);
      B.add(M.verdigris, placed(spire, t.x, t.top + 0.7 + (c.hasClock && i === c.towers.length - 1 ? 3.5 : 5.5), t.z));
      B.add(M.brass, placed(new THREE.CylinderGeometry(0.05, 0.05, 3, 6), t.x, t.top + 13, t.z));
    });
    if (c.hasClock) {
      const tower = c.towers[c.towers.length - 1];
      for (let k = 0; k < 4; k++) {
        const face = new THREE.Group();
        const disc = new THREE.Mesh(new THREE.CircleGeometry(1.6, 32), new THREE.MeshStandardMaterial({ map: clockTexture(), emissive: 0xffd8a0, emissiveIntensity: 0 }));
        this.windowMats.push(disc.material as THREE.MeshStandardMaterial);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(1.65, 0.12, 6, 32), M.brass);
        face.add(disc, rim);
        const hour = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.9, 0.04), M.blackIron); hour.geometry.translate(0, 0.45, 0.03);
        const minute = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.35, 0.04), M.blackIron); minute.geometry.translate(0, 0.67, 0.05);
        const hp = new THREE.Group(); hp.add(hour); const mp = new THREE.Group(); mp.add(minute);
        face.add(hp, mp);
        this.clocks.push({ hour: hp, minute: mp });
        face.rotation.y = (k * Math.PI) / 2;
        const off = new THREE.Vector3(0, 0, tower.w / 2 + 0.03).applyAxisAngle(UP, (k * Math.PI) / 2);
        face.position.set(tower.x + off.x, tower.top - 3, tower.z + off.z);
        this.cg.add(face);
      }
    }

    // ----- quai -----
    B.add(M.deck, pbox(0, P.depth, -P.halfLen, P.halfLen, -0.5, 0));
    B.add(M.rustIron, pbox(0, P.depth, -P.halfLen, P.halfLen, -1.4, -0.5));
    B.add(M.copper, pbox(P.depth - 0.1, P.depth + 0.2, -P.halfLen - 0.3, P.halfLen + 0.3, -1.6, -0.3));
    for (let l = -P.halfLen; l <= P.halfLen; l += 8) B.add(M.iron, pbox(0, P.depth, l - 0.25, l + 0.25, -2.6, -1.4));
    for (let a = 4; a < P.depth; a += 7) B.add(M.iron, pbox(a - 0.25, a + 0.25, -P.halfLen, P.halfLen, -2.4, -1.4));
    // bittes d'amarrage sur le front du quai
    const pierLats = c.piers.map((p) => (p.root.x - P.root.x) * pr.x + (p.root.z - P.root.z) * pr.z).sort((a, b) => a - b);
    // garde-corps avec ouvertures vers les pontons (mêmes segments que les collisions)
    const railRun = (a: number, l0: number, l1: number) => {
      if (l1 - l0 < 0.2) return;
      B.add(M.blackIron, pbox(a - 0.04, a + 0.04, l0, l1, 1.0, 1.1, 1));
      B.add(M.blackIron, pbox(a - 0.03, a + 0.03, l0, l1, 0.52, 0.58, 1));
      for (let l = l0; l <= l1 + 0.01; l += Math.max(0.5, (l1 - l0) / Math.max(1, Math.round((l1 - l0) / 2.5)))) {
        const q = pt(a, l, 0.55);
        B.add(M.blackIron, placed(new THREE.CylinderGeometry(0.05, 0.07, 1.1, 6), q.x, q.y, q.z));
      }
    };
    let from = -P.halfLen;
    for (const g of pierLats) { railRun(P.depth - 0.06, from, g - 2.2); from = g + 2.2; }
    railRun(P.depth - 0.06, from, P.halfLen);
    for (const sgn of [-1, 1]) {
      const l = sgn * P.halfLen;
      const q = pt(P.depth / 2, l, 1.05);
      B.add(M.blackIron, placed(worldBox(0.08, 0.08, P.depth, 1), q.x, q.y, q.z, P.yaw));
      for (let a = 0; a <= P.depth; a += 2.6) { const s = pt(a, l, 0.55); B.add(M.blackIron, placed(new THREE.CylinderGeometry(0.05, 0.07, 1.1, 6), s.x, s.y, s.z)); }
      const l0 = Math.min(sgn * c.half, l), l1 = Math.max(sgn * c.half, l);
      railRun(0.06, l0, l1);
    }

    this.buildHub(c, B, pt, pbox);

    // ----- pontons -----
    c.piers.forEach((p, pi) => {
      const r = rightOf(p.yaw);
      const at = (a: number, s: number, yy = 0) => new THREE.Vector3(p.root.x + p.dir.x * a + r.x * s, y + yy, p.root.z + p.dir.z * a + r.z * s);
      const mid = at(p.length / 2, 0, -0.25);
      B.add(M.deck, placed(worldBox(p.width, 0.5, p.length, 3), mid.x, mid.y, mid.z, p.yaw));
      for (const s of [-1, 1]) {
        const e = at(p.length / 2, s * (p.width / 2 + 0.1), -0.35);
        B.add(M.rustIron, placed(worldBox(0.2, 0.5, p.length, 2), e.x, e.y, e.z, p.yaw));
      }
      // garde-corps côté opposé au mouillage + bout
      const far = at(p.length / 2, -(p.width / 2 - 0.05), 1.05);
      B.add(M.blackIron, placed(worldBox(0.08, 0.08, p.length, 1), far.x, far.y, far.z, p.yaw));
      const end = at(p.length - 0.05, 0, 1.05);
      B.add(M.blackIron, placed(worldBox(p.width, 0.08, 0.08, 1), end.x, end.y, end.z, p.yaw));
      for (let a = 0; a <= p.length; a += 3) {
        const q = at(a, -(p.width / 2 - 0.05), 0.55);
        B.add(M.blackIron, placed(new THREE.CylinderGeometry(0.05, 0.07, 1.1, 6), q.x, q.y, q.z));
        if (a > 2 && (a < PIER_GANGWAY.a0 - 0.6 || a > PIER_GANGWAY.a1 + 0.6)) {
          const b = at(a, p.width / 2 - 0.25, 0.3);
          B.add(M.blackIron, placed(new THREE.CylinderGeometry(0.13, 0.18, 0.6, 8), b.x, b.y, b.z));
          B.add(M.blackIron, placed(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 8), b.x, b.y + 0.3, b.z));
        }
      }
      // passerelle vers le flanc du navire amarré (tablier, mains courantes, haubans)
      {
        const G = PIER_GANGWAY, gs = (G.s0 + G.s1) / 2, gl = G.s1 - G.s0, ga = (G.a0 + G.a1) / 2;
        const gm = at(ga, gs, -0.1);
        B.add(M.deck, placed(worldBox(gl, 0.2, G.a1 - G.a0, 2), gm.x, gm.y, gm.z, p.yaw));
        for (const a of [G.a0, G.a1]) {
          const rl = at(a, gs, 1.05);
          B.add(M.brass, placed(worldBox(gl, 0.07, 0.07, 1), rl.x, rl.y, rl.z, p.yaw));
          const rm = at(a, gs, 0.55);
          B.add(M.blackIron, placed(worldBox(gl, 0.04, 0.04, 1), rm.x, rm.y, rm.z, p.yaw));
          for (const sd of [G.s0 + 0.08, G.s1 - 0.08, gs]) {
            const q = at(a, sd, 0.52);
            B.add(M.blackIron, placed(new THREE.CylinderGeometry(0.04, 0.05, 1.05, 6), q.x, q.y, q.z));
          }
        }
        // longerons sous le tablier
        for (const a of [G.a0 + 0.3, ga, G.a1 - 0.3]) B.add(M.rustIron, beam(at(a, G.s0, -0.3), at(a, G.s1, -0.3), 0.14, 0.18));
      }
      // jambes de force en treillis sous le ponton
      for (let a = 6; a <= p.length; a += 9) {
        for (const s of [-1, 1]) {
          B.add(M.rustIron, beam(at(a, s * 1.6, -0.5), at(Math.max(0, a - 9), s * 1.6, -8.5), 0.35, 0.35));
        }
        B.add(M.rustIron, beam(at(a, -1.6, -0.6), at(a, 1.6, -0.6), 0.25, 0.25));
      }
      // portique « QUAI n »
      const gate = at(1.2, 0);
      for (const s of [-1, 1]) {
        const q = at(1.2, s * 2.25, 2.1);
        B.add(M.blackIron, placed(new THREE.CylinderGeometry(0.12, 0.16, 4.2, 8), q.x, q.y, q.z));
        B.add(M.brass, placed(new THREE.SphereGeometry(0.2, 8, 6), q.x, y + 4.3, q.z));
      }
      const arch = new THREE.TorusGeometry(2.25, 0.08, 6, 20, Math.PI);
      B.add(M.blackIron, placed(arch, gate.x, y + 3.6, gate.z, p.yaw));
      const sign = new THREE.Group();
      const signMat = new THREE.MeshStandardMaterial({ map: plaqueTexture(`QUAI ${p.number}`, '#9a6a32', '#1d1408'), metalness: 0.5, roughness: 0.45 });
      for (const face of [0, Math.PI]) {
        const pl = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65), signMat);
        pl.rotation.y = face; pl.position.z = face ? -0.03 : 0.03;
        sign.add(pl);
      }
      sign.add(new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.75, 0.04), M.blackIron));
      sign.position.set(gate.x, y + 3.6, gate.z);
      sign.rotation.y = p.yaw;
      this.cg.add(sign);

      // installations
      for (const [kind, pos] of [['coal', p.coalChute], ['water', p.waterPipe], ['gas', p.gasPump]] as const) addFacilityCabinet((m, g) => B.add(m, g), kind, c.coalPrice, pos, y, p.yaw);
      this.facility(`pier:${c.id}:${pi}:coal`, chute(), p.coalChute, p.yaw, y);
      this.facility(`pier:${c.id}:${pi}:water`, pipeStand(0x3d5a63, 'EAU', 'Eau et lest (payant)'), p.waterPipe, p.yaw, y);
      this.facility(`pier:${c.id}:${pi}:gas`, pipeStand(0x8a7a30, 'GAZ', 'Bouteilles des brûleurs'), p.gasPump, p.yaw, y);
    });

    // ----- réverbères à gaz -----
    for (const l of c.lamps) {
      B.add(M.blackIron, placed(new THREE.CylinderGeometry(0.06, 0.12, 3.3, 6), l.x, y + 1.65, l.z));
      B.add(M.blackIron, placed(new THREE.CylinderGeometry(0.16, 0.2, 0.4, 6), l.x, y + 0.2, l.z));
      B.add(M.brass, placed(new THREE.CylinderGeometry(0.2, 0.14, 0.12, 6), l.x, y + 3.32, l.z));
      B.add(this.bulbs, placed(new THREE.CylinderGeometry(0.16, 0.12, 0.42, 6), l.x, y + 3.6, l.z));
      B.add(M.copper, placed(new THREE.ConeGeometry(0.28, 0.3, 6), l.x, y + 3.96, l.z));
      this.lampPositions.push(new THREE.Vector3(l.x, y + 3.5, l.z));
      B.add(this.poolMat, this.pool(l.x, y + 0.03, l.z, 5.5));
    }

    this.buildPlaza(c, B, plazaHalf, rng);
    if (c.anchor) this.buildStays(c, B);
    if (c.drydock) this.buildDrydock(c, B);
    const xctx: Parameters<typeof buildCityExtras>[0] = {
      c, add: (m, ...g) => B.add(m, ...g), pt, pbox, cg: this.cg, interactables: this.interactables, bulbs: this.bulbs,
      lamp: (p, r) => {
        B.add(M.blackIron, placed(new THREE.CylinderGeometry(0.02, 0.02, 0.6, 4), p.x, p.y + 0.3, p.z));
        B.add(M.copper, placed(new THREE.ConeGeometry(0.4, 0.3, 10, 1, true), p.x, p.y, p.z));
        B.add(this.bulbs, placed(new THREE.SphereGeometry(0.13, 8, 6), p.x, p.y - 0.15, p.z));
        B.add(this.poolMat, this.pool(p.x, y + 0.03, p.z, r));
        this.lampPositions.push(p.clone().setY(p.y - 0.3));
      },
      board: (kind, w, h) => {
        const tc = textCanvas(w, h);
        this.boards.push({ cityId: c.id, kind, page: 0, ctx: tc.ctx, tex: tc.texture, w, h, last: '' });
        return tc;
      },
    };
    buildCityExtras(xctx);
    buildClutter(xctx);

    B.flush(this.cg, this.noShadow);
  }

  /** L'ancien gratte-ciel qui porte la ville, ceinturé d'acier, et les contreforts. */
  private buildFoot(c: CityDef, B: Batch, pt: (a: number, l: number, yy?: number) => V) {
    const M = mats();
    const f = c.foot, y = c.center.y;
    const bottom = -60;
    const h = f.top - bottom;
    const hw = f.w / 2;
    B.add(this.footMat, placed(worldBox(f.w, h, f.d, 13), f.x, bottom + h / 2, f.z));
    // corsets d'acier rivetés et pilastres
    for (let yy = f.top - 4; yy > bottom; yy -= 18) B.add(M.rustIron, placed(worldBox(f.w + 1.2, 1.4, f.d + 1.2, 2), f.x, yy, f.z));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.add(M.rustIron, placed(worldBox(2.2, h, 2.2, 3), f.x + sx * hw, bottom + h / 2, f.z + sz * hw));
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const k of [-0.34, 0.34]) {
      B.add(M.rustIron, placed(worldBox(dz ? 1.2 : 0.9, h, dx ? 1.2 : 0.9, 3), f.x + dx * (hw + 0.4) + dz * k * f.w, bottom + h / 2, f.z + dz * (hw + 0.4) + dx * k * f.d));
    }
    // chapiteau en gradins jusque sous la dalle
    B.add(M.rustIron, placed(worldBox(f.w + 3, 2, f.d + 3, 3), f.x, f.top + 1, f.z));
    B.add(M.copper, placed(worldBox(f.w + 6, 0.6, f.d + 6, 2), f.x, f.top + 2.3, f.z));
    B.add(M.rustIron, placed(worldBox(f.w + 8, 1.6, f.d + 8, 3), f.x, f.top + 3.4, f.z));

    // contreforts : poutres d'acier du gratte-ciel jusqu'au rebord de la plateforme
    const center = new THREE.Vector3(f.x, 0, f.z);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const out = new THREE.Vector3(dx, 0, dz), side = new THREE.Vector3(-dz, 0, dx);
      const isPort = Math.abs(dx - c.port.dir.x) < 0.01 && Math.abs(dz - c.port.dir.z) < 0.01;
      for (const k of [-17, -6, 6, 17]) {
        const base = center.clone().addScaledVector(out, hw + 1.2).addScaledVector(side, k).setY(y - 38);
        const tip = center.clone().addScaledVector(out, c.half - 2).addScaledVector(side, k * 1.9).setY(y - 4.2);
        B.add(M.rustIron, beam(base, tip, 1.3, 1.7));
        // jambe secondaire et entretoise
        const knee = base.clone().lerp(tip, 0.5);
        const low = center.clone().addScaledVector(out, hw + 1.2).addScaledVector(side, k).setY(y - 58);
        B.add(M.rustIron, beam(low, knee, 0.8, 0.8));
        const hz = center.clone().addScaledVector(out, hw + 1.2).addScaledVector(side, k).setY(knee.y);
        B.add(M.iron, beam(hz, knee, 0.5, 0.5));
      }
      if (!isPort) continue;
      // grandes béquilles du quai, plus longues, croisées
      const reach = c.port.halfLen - 8, count = Math.max(2, Math.round(reach / 28));
      for (let i = -count; i <= count; i++) {
        const l = (i / count) * reach;
        const base = center.clone().addScaledVector(out, hw + 1.2).addScaledVector(side, Math.max(-18, Math.min(18, l * 0.3))).setY(y - 60);
        const tip = pt(c.port.depth - 3, l, -2.6);
        B.add(M.rustIron, beam(base, tip, 1.5, 1.9));
        const knee = base.clone().lerp(tip, 0.55);
        B.add(M.iron, beam(knee, pt(0, l * 0.75, -4.2), 0.6, 0.6));
      }
    }
  }

  private buildHouse(c: CityDef, h: HouseDef, B: Batch, rng: Rng) {
    const M = mats();
    const S = this.S;
    const y = c.center.y;
    const mat = this.houseMats[h.seed % this.houseMats.length];
    const roofMat = this.roofMats.get(S.roofs[h.seed % S.roofs.length])!;
    const trim = S.facade === 'brick' ? M.copper : S.facade === 'planks' ? M.darkWood : M.stone;
    const doorFwd = new THREE.Vector3(-Math.sin(h.doorYaw), 0, -Math.cos(h.doorYaw));
    const side = new THREE.Vector3(doorFwd.z, 0, -doorFwd.x);
    /** Profondeur (vers la porte) et largeur (latérale) dans le repère de la porte. */
    const FD = Math.abs(doorFwd.x) > 0.5 ? h.w : h.d, SW = Math.abs(doorFwd.x) > 0.5 ? h.d : h.w;
    /** Point local : f vers la porte, s latéral. */
    const at = (f: number, sd: number, yy: number) => new THREE.Vector3(h.x + doorFwd.x * f + side.x * sd, y + yy, h.z + doorFwd.z * f + side.z * sd);
    let door = true;
    /** Porte posée contre un mur courbe ou une guérite (rayon depuis le centre). */
    const doorAt = (r: number) => {
      const dp = at(r + 0.06, 0, 0);
      B.add(M.darkWood, placed(worldBox(1.2, 2.2, 0.12, 1), dp.x, y + 1.1, dp.z, h.doorYaw));
      B.add(M.brass, placed(worldBox(1.4, 0.12, 0.2, 1), dp.x, y + 2.25, dp.z, h.doorYaw));
      door = false;
    };
    const ladder = (r: number, top: number, ang = 0.9) => {
      const d = doorFwd.clone().applyAxisAngle(UP, ang);
      const s2 = new THREE.Vector3(d.z, 0, -d.x);
      for (const k of [-0.3, 0.3]) {
        const q = new THREE.Vector3(h.x + d.x * (r + 0.25) + s2.x * k, y + top / 2, h.z + d.z * (r + 0.25) + s2.z * k);
        B.add(M.blackIron, placed(new THREE.CylinderGeometry(0.04, 0.04, top, 4), q.x, q.y, q.z));
      }
      for (let yy = 0.4; yy < top; yy += 0.45) {
        const q = new THREE.Vector3(h.x + d.x * (r + 0.25), y + yy, h.z + d.z * (r + 0.25));
        B.add(M.blackIron, placed(worldBox(0.6, 0.04, 0.04, 1), q.x, q.y, q.z, Math.atan2(d.x, d.z)));
      }
    };
    const plinth = () => B.add(M.stone, placed(worldBox(h.w + 0.3, 0.9, h.d + 0.3, 2), h.x, y + 0.45, h.z));

    switch (h.kind) {
      case 'gasometer': {
        const r = Math.min(h.w, h.d) / 2 - 0.2;
        B.add(M.rustIron, placed(new THREE.CylinderGeometry(r, r, h.h - 0.5, 24), h.x, y + (h.h - 0.5) / 2 + 0.5, h.z));
        B.add(M.verdigris, placed(new THREE.SphereGeometry(r, 24, 6, 0, Math.PI * 2, 0, 0.5), h.x, y + h.h - 0.5 - r * Math.cos(0.5), h.z));
        B.add(M.stone, placed(new THREE.CylinderGeometry(r + 0.3, r + 0.4, 0.6, 24), h.x, y + 0.3, h.z));
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          B.add(M.blackIron, placed(worldBox(0.3, h.h + 2, 0.3, 1), h.x + Math.cos(a) * (r + 0.25), y + (h.h + 2) / 2, h.z + Math.sin(a) * (r + 0.25)));
        }
        for (const yy of [h.h * 0.45, h.h + 1.9]) B.add(M.blackIron, placed(new THREE.TorusGeometry(r + 0.25, 0.1, 4, 24).rotateX(Math.PI / 2), h.x, y + yy, h.z));
        const g = at(FD / 2 - 0.6, 0, 0);
        B.add(mat, placed(worldBox(2.2, 2.8, 1.4, 13), g.x, y + 1.4, g.z, h.doorYaw));
        break;
      }
      case 'greenhouse': {
        // muret de brique, verrière à deux pans sur ossature de fonte, tablettes de semis
        B.add(M.brick, placed(worldBox(h.w, 0.8, h.d, 2), h.x, y + 0.4, h.z));
        B.add(M.glass, placed(worldBox(h.w - 0.1, h.h - 0.8, h.d - 0.1, 4), h.x, y + 0.8 + (h.h - 0.8) / 2, h.z));
        const ridgeLong = h.w >= h.d;
        const span = ridgeLong ? h.d : h.w, len = ridgeLong ? h.w : h.d;
        const rise = 2.2;
        const pitch = Math.atan2(rise, span / 2), slope = Math.hypot(rise, span / 2);
        for (const sg of [-1, 1]) {
          const pane = worldBox(len, 0.05, slope, 4);
          pane.rotateX(sg * pitch);
          if (!ridgeLong) pane.rotateY(Math.PI / 2);
          const off = sg * span / 4;
          B.add(M.glass, placed(pane, h.x + (ridgeLong ? 0 : off), y + h.h + rise / 2, h.z + (ridgeLong ? off : 0)));
        }
        // pignons vitrés
        for (const sg of [-1, 1]) {
          const tri = new THREE.Shape(); tri.moveTo(-span / 2, 0); tri.lineTo(span / 2, 0); tri.lineTo(0, rise); tri.closePath();
          const gg = new THREE.ShapeGeometry(tri);
          if (ridgeLong) gg.rotateY(Math.PI / 2);
          B.add(M.glass, placed(gg, h.x + (ridgeLong ? sg * len / 2 : 0), y + h.h, h.z + (ridgeLong ? 0 : sg * len / 2)));
        }
        // ossature
        for (let k = -len / 2; k <= len / 2 + 0.01; k += len / 6) for (const sg of [-1, 1]) {
          const px = h.x + (ridgeLong ? k : sg * span / 2), pz = h.z + (ridgeLong ? sg * span / 2 : k);
          B.add(M.blackIron, placed(worldBox(0.1, h.h - 0.8, 0.1, 1), px, y + 0.8 + (h.h - 0.8) / 2, pz));
          const a = new THREE.Vector3(px, y + h.h, pz), b = new THREE.Vector3(h.x + (ridgeLong ? k : 0), y + h.h + rise, h.z + (ridgeLong ? 0 : k));
          B.add(M.blackIron, beam(a, b, 0.08, 0.08));
        }
        B.add(M.blackIron, placed(worldBox(ridgeLong ? len : 0.14, 0.14, ridgeLong ? 0.14 : len, 1), h.x, y + h.h + rise, h.z));
        B.add(M.blackIron, placed(worldBox(h.w, 0.12, h.d, 1).translate(0, 0, 0), h.x, y + h.h, h.z));
        for (const sg of [-1, 1]) {
          const q = new THREE.Vector3(h.x + (ridgeLong ? 0 : sg * span * 0.22), y + 0.9, h.z + (ridgeLong ? sg * span * 0.22 : 0));
          B.add(M.darkWood, placed(worldBox(ridgeLong ? len - 2 : 1.2, 0.1, ridgeLong ? 1.2 : len - 2, 1), q.x, q.y, q.z));
          for (let k = -len / 2 + 1.5; k < len / 2 - 1; k += 1.1) {
            const px = q.x + (ridgeLong ? k : 0), pz = q.z + (ridgeLong ? 0 : k);
            B.add(this.plant, placed(new THREE.SphereGeometry(0.42, 6, 5), px, y + 1.25, pz));
          }
        }
        break;
      }
      case 'windmill': {
        const r0 = 2.4, r1 = 1.6;
        B.add(mat, placed(new THREE.CylinderGeometry(r1, r0, h.h, 12), h.x, y + h.h / 2, h.z));
        B.add(M.stone, placed(new THREE.CylinderGeometry(r0 + 0.2, r0 + 0.3, 0.8, 12), h.x, y + 0.4, h.z));
        B.add(trim, placed(new THREE.CylinderGeometry(r1 + 0.25, r1 + 0.25, 0.3, 12), h.x, y + h.h, h.z));
        B.add(roofMat, placed(new THREE.ConeGeometry(r1 + 0.4, 2.4, 12), h.x, y + h.h + 1.35, h.z));
        // galerie
        B.add(M.darkWood, placed(new THREE.CylinderGeometry(r1 + 1.1, r1 + 1.1, 0.15, 12), h.x, y + h.h * 0.55, h.z));
        doorAt(r0 - 0.15);
        const hub = at(r1 + 0.9, 0, h.h - 0.6);
        const nose = new THREE.CylinderGeometry(0.35, 0.45, 1.6, 8).rotateX(Math.PI / 2);
        B.add(M.blackIron, placed(nose, at(r1 + 0.2, 0, 0).x, hub.y, at(r1 + 0.2, 0, 0).z, h.doorYaw));
        const sails = new THREE.Group();
        for (let k = 0; k < 4; k++) {
          const arm = new THREE.Group();
          const spar = new THREE.Mesh(new THREE.BoxGeometry(0.22, 6.2, 0.14), M.darkWood); spar.position.y = 3.2;
          const sail = new THREE.Mesh(new THREE.BoxGeometry(1.3, 4.6, 0.03), this.linen); sail.position.set(0.75, 3.9, 0);
          for (let j = 0; j < 5; j++) { const lath = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.05, 0.06), M.darkWood); lath.position.set(0.75, 1.8 + j * 1.05, 0.03); arm.add(lath); }
          arm.add(spar, sail);
          arm.rotation.z = (k * Math.PI) / 2;
          sails.add(arm);
        }
        const piv = new THREE.Group();
        piv.position.copy(hub); piv.rotation.y = h.doorYaw;
        piv.add(sails);
        this.cg.add(piv);
        this.spinners.push({ obj: sails, speed: 0.35 + (h.seed % 5) * 0.05, group: this.cg });
        break;
      }
      case 'waterTower': {
        const top = 10, r = 2.9;
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          B.add(M.rustIron, beam(new THREE.Vector3(h.x + sx * 2.6, y, h.z + sz * 2.6), new THREE.Vector3(h.x + sx * 1.9, y + top, h.z + sz * 1.9), 0.35, 0.35));
          B.add(M.stone, placed(worldBox(1, 0.5, 1, 1), h.x + sx * 2.6, y + 0.25, h.z + sz * 2.6));
        }
        for (const yy of [3.5, 7]) {
          const k = 2.6 - (yy / top) * 0.7;
          for (const [ax, az, bx, bz] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) {
            B.add(M.iron, beam(new THREE.Vector3(h.x + ax * k, y + yy, h.z + az * k), new THREE.Vector3(h.x + bx * k, y + yy, h.z + bz * k), 0.18, 0.18));
          }
        }
        B.add(M.rustIron, placed(worldBox(5, 0.4, 5, 2), h.x, y + top - 0.2, h.z));
        B.add(S.facade === 'planks' ? M.darkWood : M.verdigris, placed(new THREE.CylinderGeometry(r, r, 4.2, 18), h.x, y + top + 2.1, h.z));
        for (const yy of [0.6, 2.1, 3.6]) B.add(M.blackIron, placed(new THREE.TorusGeometry(r + 0.03, 0.07, 4, 24).rotateX(Math.PI / 2), h.x, y + top + yy, h.z));
        B.add(roofMat, placed(new THREE.ConeGeometry(r + 0.25, 1.0, 18), h.x, y + top + 4.7, h.z));
        B.add(M.copper, placed(new THREE.CylinderGeometry(0.28, 0.28, top, 8), h.x, y + top / 2, h.z));
        ladder(2.0, top + 4.2, 0.4);
        door = false;
        break;
      }
      case 'cistern': {
        const r = 4.2;
        B.add(M.stone, placed(new THREE.CylinderGeometry(r + 0.3, r + 0.4, 0.6, 24), h.x, y + 0.3, h.z));
        B.add(M.rustIron, placed(new THREE.CylinderGeometry(r, r, h.h - 0.6, 24), h.x, y + 0.6 + (h.h - 0.6) / 2, h.z));
        for (let yy = 1.4; yy < h.h; yy += 1.3) B.add(M.brass, placed(new THREE.TorusGeometry(r + 0.03, 0.06, 4, 28).rotateX(Math.PI / 2), h.x, y + yy, h.z));
        B.add(M.verdigris, placed(new THREE.SphereGeometry(r, 24, 5, 0, Math.PI * 2, 0, 0.35), h.x, y + h.h - r * Math.cos(0.35), h.z));
        ladder(r, h.h);
        // vannes et départ de conduite
        const v = at(r + 0.2, 1.6, 1.2);
        B.add(M.copper, placed(new THREE.CylinderGeometry(0.22, 0.22, 2.4, 8), v.x, v.y, v.z));
        B.add(M.brass, placed(new THREE.TorusGeometry(0.3, 0.05, 6, 14), v.x, v.y + 0.4, v.z, h.doorYaw));
        doorAt(r);
        break;
      }
      case 'tank': {
        const r = 3.3, cy = 4.5;
        B.add(M.stone, placed(worldBox(h.w - 0.6, 0.4, h.d - 0.6, 2), h.x, y + 0.2, h.z));
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          B.add(M.rustIron, beam(new THREE.Vector3(h.x + Math.cos(a) * 3.4, y + 0.4, h.z + Math.sin(a) * 3.4), new THREE.Vector3(h.x + Math.cos(a) * r * 0.98, y + cy, h.z + Math.sin(a) * r * 0.98), 0.28, 0.28));
        }
        B.add((h.seed % 2 ? M.copper : M.verdigris), placed(new THREE.SphereGeometry(r, 20, 14), h.x, y + cy, h.z));
        B.add(M.blackIron, placed(new THREE.TorusGeometry(r + 0.04, 0.09, 4, 28).rotateX(Math.PI / 2), h.x, y + cy, h.z));
        B.add(M.brass, placed(new THREE.CylinderGeometry(0.4, 0.4, 0.6, 10), h.x, y + cy + r + 0.1, h.z));
        const p0 = at(2.4, 0, 0.4), p1 = at(r * 0.7, 0, cy - r * 0.7);
        B.add(M.copper, beam(p0, p1, 0.3, 0.3));
        door = false;
        break;
      }
      case 'testStand': {
        // dalle d'essai, pylône d'acier, nacelle et hélice qui tourne
        B.add(M.stone, placed(worldBox(h.w, 1, h.d, 3), h.x, y + 0.5, h.z));
        const top = 9.2;
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          const base = at(sz * 1.7, sx * 1.7, 1), tip = at(sz * 0.7, sx * 0.7, top - 0.4);
          B.add(M.rustIron, beam(base, tip, 0.3, 0.3));
        }
        for (let yy = 2.5; yy < top; yy += 2.2) {
          const k = 1.7 - ((yy - 1) / (top - 1.4)) * 1.0;
          B.add(M.iron, beam(at(-k, -k, yy), at(k, k, yy + 1.1), 0.12, 0.12), beam(at(-k, k, yy), at(k, -k, yy + 1.1), 0.12, 0.12));
        }
        const nac = new THREE.CylinderGeometry(0.75, 0.6, 3.2, 12).rotateX(Math.PI / 2);
        const nc = at(0, 0, top);
        B.add(M.blackIron, placed(nac, nc.x, nc.y, nc.z, h.doorYaw));
        B.add(M.brass, placed(new THREE.SphereGeometry(0.45, 8, 6), at(1.75, 0, top).x, y + top, at(1.75, 0, top).z));
        const prop = new THREE.Group();
        for (let k = 0; k < 3; k++) {
          const blade = new THREE.Mesh(new THREE.BoxGeometry(0.4, 2.2, 0.08), M.darkWood);
          blade.position.y = 1.2; blade.rotation.y = 0.35;
          const arm = new THREE.Group(); arm.add(blade); arm.rotation.z = (k * Math.PI * 2) / 3;
          prop.add(arm);
        }
        const piv = new THREE.Group();
        piv.position.copy(at(1.85, 0, top)); piv.rotation.y = h.doorYaw;
        piv.add(prop);
        this.cg.add(piv);
        this.spinners.push({ obj: prop, speed: h.seed % 3 === 0 ? 0 : 6 + (h.seed % 4) * 2, group: this.cg });
        // cabine des mécaniciens
        const hut = at(-FD / 2 + 1.5, SW / 2 - 1.7, 0);
        B.add(mat, placed(worldBox(2.6, 2.6, 2.6, 13), hut.x, y + 1 + 1.3, hut.z, h.doorYaw));
        B.add(M.rustIron, placed(worldBox(3, 0.2, 3, 2), hut.x, y + 3.7, hut.z, h.doorYaw));
        const hd = at(-FD / 2 + 2.85, SW / 2 - 1.7, 0);
        B.add(M.darkWood, placed(worldBox(1, 1.9, 0.1, 1), hd.x, y + 1.95, hd.z, h.doorYaw));
        door = false;
        break;
      }
      case 'dome': {
        const bh = h.h - 3.2;
        plinth();
        B.add(mat, placed(worldBox(h.w, bh, h.d, 13), h.x, y + bh / 2, h.z));
        B.add(trim, placed(worldBox(h.w + 0.5, 0.4, h.d + 0.5, 2), h.x, y + bh + 0.2, h.z));
        const r = Math.min(h.w, h.d) * 0.34;
        B.add(M.stone, placed(new THREE.CylinderGeometry(r + 0.1, r + 0.1, 2.6, 20), h.x, y + bh + 1.7, h.z));
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2;
          B.add(this.bulbs, placed(worldBox(0.5, 1.3, 0.05, 1), h.x + Math.cos(a) * (r + 0.12), y + bh + 1.8, h.z + Math.sin(a) * (r + 0.12), Math.PI / 2 - a));
        }
        B.add(M.verdigris, placed(new THREE.SphereGeometry(r + 0.3, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), h.x, y + bh + 3, h.z));
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          const rib = new THREE.TorusGeometry(r + 0.33, 0.07, 4, 12, Math.PI / 2).rotateY(-a);
          B.add(M.brass, placed(rib, h.x, y + bh + 3, h.z));
        }
        B.add(M.brass, placed(new THREE.CylinderGeometry(0.5, 0.6, 1.4, 8), h.x, y + bh + 3 + r + 0.9, h.z));
        B.add(M.brass, placed(new THREE.ConeGeometry(0.5, 1.6, 8), h.x, y + bh + 3 + r + 2.4, h.z));
        // portique à colonnes
        for (const k of [-1.5, -0.5, 0.5, 1.5]) {
          const q = at(FD / 2 + 1.3, k * 1.6, 0);
          B.add(M.stone, placed(new THREE.CylinderGeometry(0.28, 0.32, 4.4, 10), q.x, y + 2.2, q.z));
        }
        const pd = at(FD / 2 + 0.75, 0, 0);
        B.add(M.stone, placed(worldBox(6.4, 0.5, 1.7, 2), pd.x, y + 4.6, pd.z, h.doorYaw));
        const ped = new THREE.CylinderGeometry(0, 3.6, 1.2, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.3);
        B.add(trim, placed(ped, pd.x, y + 5.45, pd.z, h.doorYaw));
        B.add(M.stone, placed(worldBox(6.4, 0.3, 2.6, 2), pd.x, y + 0.15, pd.z, h.doorYaw));
        break;
      }
      case 'mansion': {
        plinth();
        B.add(mat, placed(worldBox(h.w, h.h, h.d, 13), h.x, y + h.h / 2, h.z));
        B.add(trim, placed(worldBox(h.w + 0.5, 0.45, h.d + 0.5, 2), h.x, y + h.h + 0.22, h.z));
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.add(M.stone, placed(worldBox(0.6, h.h, 0.6, 3), h.x + sx * SW / 2, y + h.h / 2, h.z + sz * FD / 2));
        // comble à la Mansart : brisis raide puis terrasson
        const m1 = new THREE.CylinderGeometry(Math.max(h.w, h.d) * 0.6, Math.max(h.w, h.d) * 0.72, 2.4, 4, 1).rotateY(Math.PI / 4);
        m1.scale(h.w / Math.max(h.w, h.d), 1, h.d / Math.max(h.w, h.d));
        B.add(M.roofSlate, placed(m1, h.x, y + h.h + 0.45 + 1.2, h.z));
        const m2 = new THREE.CylinderGeometry(Math.max(h.w, h.d) * 0.25, Math.max(h.w, h.d) * 0.6, 0.9, 4, 1).rotateY(Math.PI / 4);
        m2.scale(h.w / Math.max(h.w, h.d), 1, h.d / Math.max(h.w, h.d));
        B.add(roofMat === M.roofSlate ? M.verdigris : roofMat, placed(m2, h.x, y + h.h + 2.85 + 0.45, h.z));
        // lucarnes
        for (const sg of [-1, 1]) for (const k of [-1, 0, 1]) {
          const q = at(sg * (FD / 2 - 0.15), k * SW * 0.28, h.h + 1.5);
          B.add(mat, placed(worldBox(1.1, 1.3, 0.9, 13), q.x, q.y, q.z, h.doorYaw));
          B.add(M.roofSlate, placed(new THREE.ConeGeometry(0.85, 0.6, 4).rotateY(Math.PI / 4).scale(1, 1, 0.8), q.x, q.y + 0.95, q.z, h.doorYaw));
          const gl = at(sg * (FD / 2 + 0.31), k * SW * 0.28, h.h + 1.45);
          B.add(this.bulbs, placed(worldBox(0.6, 0.75, 0.03, 1), gl.x, gl.y, gl.z, h.doorYaw));
        }
        for (const sx of [-1, 1]) {
          const q = at(0, sx * (SW / 2 - 0.7), 0);
          B.add(M.brick, placed(worldBox(0.9, 3.2, 1.6, 1), q.x, y + h.h + 1.6, q.z, h.doorYaw));
          B.add(M.copper, placed(worldBox(1.1, 0.2, 1.8, 1), q.x, y + h.h + 3.25, q.z, h.doorYaw));
        }
        // balcon de fer forgé au premier
        const bc = at(FD / 2 + 0.45, 0, 4.2);
        B.add(M.stone, placed(worldBox(3.2, 0.2, 0.9, 1), bc.x, bc.y, bc.z, h.doorYaw));
        const br = at(FD / 2 + 0.85, 0, 4.75);
        B.add(M.blackIron, placed(worldBox(3.2, 0.9, 0.05, 1), br.x, br.y, br.z, h.doorYaw));
        break;
      }
      case 'shack': {
        B.add(mat, placed(worldBox(h.w, h.h, h.d, 13), h.x, y + h.h / 2, h.z, 0));
        // appentis de tôle, en pente vers l'arrière
        const tilt = Math.atan2(0.9, FD);
        const roof = worldBox(SW + 0.7, 0.06, Math.hypot(FD + 0.7, 0.9), 2);
        roof.rotateX(tilt);
        const rq = at(0, 0, h.h + 0.45);
        B.add(this.roofMats.get('tin')!, placed(roof, rq.x, rq.y, rq.z, h.doorYaw));
        B.add(M.darkWood, placed(worldBox(SW + 0.1, 0.9, 0.12, 1), at(FD / 2, 0, 0).x, y + h.h + 0.45, at(FD / 2, 0, 0).z, h.doorYaw));
        // tuyau de poêle
        const sp = at(-h.d / 4, SW / 2 - 0.5, 0);
        B.add(M.blackIron, placed(new THREE.CylinderGeometry(0.1, 0.1, 2.2, 6), sp.x, y + h.h + 0.6, sp.z));
        B.add(M.blackIron, placed(new THREE.ConeGeometry(0.25, 0.25, 6), sp.x, y + h.h + 1.8, sp.z));
        // étendoir à linge derrière la bicoque, sur ses propres poteaux
        if (h.seed % 3 !== 0) {
          const a = at(-FD / 2 - 0.8, -SW / 2 + 0.2, 0), b = at(-FD / 2 - 0.8, SW / 2 - 0.2, 0);
          for (const q of [a, b]) B.add(M.darkWood, placed(worldBox(0.1, 2.5, 0.1, 1), q.x, y + 1.25, q.z));
          B.add(M.blackIron, beam(a.clone().setY(y + 2.4), b.clone().setY(y + 2.4), 0.02, 0.02));
          const nCl = Math.floor(a.distanceTo(b) / 0.9);
          for (let k = 0; k < nCl; k++) {
            if ((h.seed >> k) % 3 === 0) continue;
            const q = a.clone().lerp(b, (k + 0.5) / nCl);
            B.add(k % 2 ? M.cloth : this.linen, placed(worldBox(0.6, 0.7 + (k % 3) * 0.15, 0.02, 1), q.x, y + 2.0 - (k % 3) * 0.07, q.z, h.doorYaw));
          }
        }
        break;
      }
      case 'heap': {
        // tas de charbon dans son enclos de planches
        B.add(M.coal, placed(new THREE.ConeGeometry(Math.min(h.w, h.d) / 2 - 0.4, h.h, 10), h.x, y + h.h / 2, h.z));
        for (const sg of [-1, 1]) {
          const q = at(0, sg * (SW / 2 - 0.1), 0.45);
          B.add(M.darkWood, placed(worldBox(0.15, 0.9, FD - 0.4, 1), q.x, q.y, q.z, h.doorYaw));
        }
        const bk = at(-FD / 2 + 0.1, 0, 0.45);
        B.add(M.darkWood, placed(worldBox(SW, 0.9, 0.15, 1), bk.x, bk.y, bk.z, h.doorYaw));
        // brouette
        const wb = at(FD / 2 - 0.4, 1.2, 0);
        B.add(M.rustIron, placed(worldBox(0.7, 0.35, 1.1, 1), wb.x, y + 0.5, wb.z, h.doorYaw + 0.4));
        door = false;
        break;
      }
      default: {
        plinth();
        B.add(mat, placed(worldBox(h.w, h.h, h.d, 13), h.x, y + h.h / 2, h.z));
        B.add(trim, placed(worldBox(h.w + 0.5, 0.35, h.d + 0.5, 2), h.x, y + h.h + 0.17, h.z));
        if (h.kind === 'factory') {
          const n = 3, sw = h.w / n;
          for (let k = 0; k < n; k++) {
            const s = new THREE.Shape();
            s.moveTo(0, 0); s.lineTo(sw, 0); s.lineTo(0, 2.2); s.closePath();
            const g = new THREE.ExtrudeGeometry(s, { depth: h.d, bevelEnabled: false });
            g.deleteAttribute('uv'); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
            B.add(M.rustIron, placed(g, h.x - h.w / 2 + k * sw, y + h.h + 0.35, h.z - h.d / 2));
            B.add(this.bulbs, placed(worldBox(0.05, 1.9, h.d - 0.4, 1), h.x - h.w / 2 + k * sw + 0.06, y + h.h + 1.3, h.z));
          }
        } else {
          const tall = (h.kind === 'chapel' ? 7 : h.kind === 'warehouse' ? 1.8 : 2.8) * (h.kind === 'chapel' ? 1 : S.roofPitch);
          const roof = new THREE.CylinderGeometry(h.kind === 'chapel' ? 0 : Math.max(h.w, h.d) * 0.3, Math.max(h.w, h.d) * 0.74, tall, 4, 1);
          roof.rotateY(Math.PI / 4);
          roof.scale(h.w / Math.max(h.w, h.d), 1, h.d / Math.max(h.w, h.d));
          const rm = h.kind === 'chapel' || h.kind === 'office' ? M.verdigris : roofMat;
          B.add(rm, placed(roof, h.x, y + h.h + 0.35 + tall / 2, h.z));
          if (h.kind !== 'chapel') {
            for (const sx of h.seed % 2 ? [-1, 1] : [1]) {
              const cx = h.x + sx * h.w * 0.28, cz = h.z - h.d * 0.22;
              B.add(M.brick, placed(worldBox(0.8, 3.4, 0.8, 1), cx, y + h.h + 1.7, cz));
              B.add(M.copper, placed(new THREE.CylinderGeometry(0.12, 0.16, 0.7, 6), cx, y + h.h + 3.7, cz));
            }
          }
        }
        if (h.seed % 5 < 3) {
          const sx = h.seed % 2 ? 1 : -1, sz = h.seed % 3 ? 1 : -1;
          const px = h.x + sx * (h.w / 2 + 0.15), pz = h.z + sz * (h.d / 2 - 0.6);
          B.add(M.copper, placed(new THREE.CylinderGeometry(0.11, 0.11, h.h + 0.4, 8), px, y + h.h / 2, pz));
          for (let yy = 1.5; yy < h.h; yy += 2.5) B.add(M.brass, placed(new THREE.CylinderGeometry(0.15, 0.15, 0.12, 8), px, y + yy, pz));
          if (h.seed % 7 < 3) {
            const hp = new THREE.CylinderGeometry(0.09, 0.09, h.d * 0.7, 8).rotateX(Math.PI / 2);
            B.add(M.copper, placed(hp, px, y + h.h * 0.62, h.z));
          }
        }
      }
    }
    if (door) {
      const dp = new THREE.Vector3(h.door.x, 0, h.door.z).addScaledVector(doorFwd, -0.28);
      const big = h.kind === 'warehouse' || h.kind === 'factory';
      B.add(M.darkWood, placed(worldBox(big ? 2.6 : 1.3, big ? 3 : 2.3, 0.12, 1), dp.x, y + (big ? 1.5 : 1.15), dp.z, h.doorYaw));
      B.add(M.brass, placed(worldBox(big ? 2.9 : 1.6, 0.12, 0.2, 1), dp.x, y + (big ? 3.05 : 2.35), dp.z, h.doorYaw));
      if (h.kind !== 'gasometer' && h.kind !== 'greenhouse' && h.kind !== 'dome') {
        const aw = dp.clone().addScaledVector(doorFwd, 0.45);
        B.add(h.kind === 'shack' ? this.roofMats.get('tin')! : M.copper, placed(worldBox(big ? 3.4 : 2.0, 0.08, 0.9, 1), aw.x, y + (big ? 3.4 : 2.75), aw.z, h.doorYaw));
      }
    }
    const sign = signFor(h.kind, c.id);
    if (sign) {
      const big = h.kind === 'warehouse' || h.kind === 'factory';
      const sy = h.kind === 'dome' ? 4.6 : h.kind === 'testStand' ? 3.0 : big ? 4.0 : 3.25;
      const sf = h.kind === 'dome' ? FD / 2 + 1.62 : FD / 2 + 0.08;
      const s = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.6), new THREE.MeshStandardMaterial({ map: plaqueTexture(sign, '#8a5a2a', '#1d1408'), metalness: 0.5, roughness: 0.5 }));
      const sp = h.kind === 'dome' || h.kind === 'testStand' ? at(sf, 0, sy) : new THREE.Vector3(h.door.x, y + sy, h.door.z).addScaledVector(doorFwd, -0.22);
      if (h.kind === 'testStand') { s.position.copy(at(FD / 2 + 0.06, -1.2, 0)); s.position.y = y + 0.5; } else s.position.copy(sp);
      s.rotation.y = h.doorYaw + Math.PI;
      this.cg.add(s);
    }
    void rng;
  }

  /** Place centrale : chaque ville la décore à sa manière. */
  private buildPlaza(c: CityDef, B: Batch, half: number, rng: Rng) {
    const M = mats();
    const y = c.center.y, cx = c.center.x, cz = c.center.z + (c.hasClock ? 6 : 0);
    const benches = (r: number, n: number) => {
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + 0.4;
        B.add(M.darkWood, placed(worldBox(1.8, 0.1, 0.5, 1), c.center.x + Math.cos(a) * r, y + 0.45, c.center.z + Math.sin(a) * r, Math.PI / 2 - a));
        B.add(M.blackIron, placed(worldBox(1.6, 0.4, 0.4, 1), c.center.x + Math.cos(a) * r, y + 0.2, c.center.z + Math.sin(a) * r, Math.PI / 2 - a));
      }
    };
    const tree = (x: number, z: number, s = 1) => {
      B.add(M.darkWood, placed(new THREE.CylinderGeometry(0.15 * s, 0.25 * s, 3 * s, 6), x, y + 1.5 * s, z));
      B.add(this.plant, placed(new THREE.SphereGeometry(1.5 * s, 8, 6), x, y + 3.6 * s, z));
      B.add(M.blackIron, placed(new THREE.TorusGeometry(0.7, 0.04, 4, 12).rotateX(Math.PI / 2), x, y + 0.05, z));
    };
    const small = half < 10;
    switch (this.S.plaza) {
      case 'fountain': {
        const big = c.id === 'ondine' ? 1.4 : 1;
        B.add(M.stone, placed(new THREE.CylinderGeometry(2.2 * big, 2.4 * big, 0.6, 16), cx, y + 0.3, cz));
        B.add(M.verdigris, placed(new THREE.CylinderGeometry(0.25, 0.4, 2.4 * big, 8), cx, y + 1.2 * big, cz));
        B.add(M.verdigris, placed(new THREE.CylinderGeometry(0.9 * big, 0.2, 0.3, 10), cx, y + 2.4 * big, cz));
        if (big > 1) B.add(M.verdigris, placed(new THREE.CylinderGeometry(0.5, 0.15, 0.25, 10), cx, y + 4.2, cz), placed(new THREE.CylinderGeometry(0.12, 0.2, 1.6, 6), cx, y + 3.4, cz));
        B.add(M.water, placed(new THREE.CylinderGeometry(2.0 * big, 2.0 * big, 0.05, 16), cx, y + 0.5, cz));
        if (!small) benches(9, 6);
        break;
      }
      case 'statue': {
        B.add(M.stone, placed(worldBox(3, 0.5, 3, 2), cx, y + 0.25, cz), placed(worldBox(2, 2.4, 2, 2), cx, y + 1.7, cz));
        B.add(M.brass, placed(worldBox(2.2, 0.15, 2.2, 1), cx, y + 2.95, cz));
        // un notable en redingote, la main sur une longue-vue
        B.add(M.verdigris, placed(new THREE.CylinderGeometry(0.42, 0.62, 2.0, 10), cx, y + 4.0, cz));
        B.add(M.verdigris, placed(new THREE.SphereGeometry(0.3, 10, 8), cx, y + 5.3, cz));
        B.add(M.verdigris, placed(new THREE.CylinderGeometry(0.33, 0.33, 0.35, 10), cx, y + 5.7, cz));
        B.add(M.verdigris, beam(new THREE.Vector3(cx + 0.4, y + 4.7, cz), new THREE.Vector3(cx + 1.3, y + 5.2, cz - 0.4), 0.16, 0.16));
        B.add(M.brass, beam(new THREE.Vector3(cx + 1.0, y + 5.1, cz - 0.3), new THREE.Vector3(cx + 2.0, y + 5.5, cz - 0.9), 0.14, 0.14));
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) tree(cx + sx * 9, cz + sz * 9, 0.9);
        if (!small) benches(6, 4);
        break;
      }
      case 'garden': {
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          const px = cx + sx * (small ? 3 : 7), pz = cz + sz * (small ? 3 : 7);
          B.add(M.stone, placed(worldBox(small ? 3 : 6, 0.5, small ? 3 : 6, 2), px, y + 0.25, pz));
          B.add(this.plant, placed(worldBox(small ? 2.6 : 5.6, 0.7, small ? 2.6 : 5.6, 2), px, y + 0.6, pz));
          if (!small) tree(px, pz, 0.8);
        }
        // kiosque à musique
        if (!small) {
          B.add(M.stone, placed(new THREE.CylinderGeometry(2.6, 2.8, 0.6, 8), cx, y + 0.3, cz));
          for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; B.add(M.blackIron, placed(new THREE.CylinderGeometry(0.08, 0.08, 3, 6), cx + Math.cos(a) * 2.3, y + 2.1, cz + Math.sin(a) * 2.3)); }
          B.add(M.verdigris, placed(new THREE.ConeGeometry(3.1, 1.6, 8), cx, y + 4.4, cz));
          B.add(M.brass, placed(new THREE.SphereGeometry(0.2, 8, 6), cx, y + 5.3, cz));
        }
        break;
      }
      case 'market': {
        const n = small ? 3 : 6;
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2 + 0.3, r = small ? 3.6 : 8;
          const px = c.center.x + Math.cos(a) * r, pz = c.center.z + Math.sin(a) * r, yaw = Math.PI / 2 - a;
          B.add(M.darkWood, placed(worldBox(2.4, 0.9, 1, 1), px, y + 0.45, pz, yaw));
          for (const sx of [-1.1, 1.1]) {
            const q = new THREE.Vector3(sx, 0, 0).applyAxisAngle(UP, yaw);
            B.add(M.darkWood, placed(worldBox(0.08, 2.4, 0.08, 1), px + q.x, y + 1.2, pz + q.z));
          }
          const canopy = worldBox(2.7, 0.04, 1.8, 1).rotateX(0.25);
          B.add(k % 2 ? M.cloth : this.linen, placed(canopy, px, y + 2.35, pz, yaw));
          B.add(M.deck, placed(worldBox(0.5, 0.4, 0.5, 1), px + Math.cos(a) * 0.9, y + 1.1, pz + Math.sin(a) * 0.9, rng.range(0, 3)));
          if (k % 2) B.add(M.coal, placed(new THREE.SphereGeometry(0.3, 6, 4), px, y + 1.0, pz));
          else B.add(this.plant, placed(new THREE.SphereGeometry(0.25, 6, 4), px, y + 1.0, pz));
        }
        if (!small) { B.add(M.stone, placed(new THREE.CylinderGeometry(1.2, 1.4, 0.8, 10), cx, y + 0.4, cz)); B.add(M.blackIron, placed(new THREE.CylinderGeometry(0.15, 0.2, 3, 6), cx, y + 2.3, cz)); }
        break;
      }
      case 'propeller': {
        B.add(M.stone, placed(worldBox(3, 1.2, 3, 2), cx, y + 0.6, cz));
        B.add(M.rustIron, placed(new THREE.CylinderGeometry(0.4, 0.55, 5, 10), cx, y + 3.7, cz));
        const nose = new THREE.CylinderGeometry(0.5, 0.7, 1.6, 10).rotateX(Math.PI / 2);
        B.add(M.brass, placed(nose, cx, y + 6.4, cz));
        const prop = new THREE.Group();
        for (let k = 0; k < 4; k++) {
          const blade = new THREE.Mesh(new THREE.BoxGeometry(0.7, 3.6, 0.1), M.darkWood); blade.position.y = 1.9; blade.rotation.y = 0.3;
          const tip = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.5, 0.12), M.brass); tip.position.y = 3.5;
          const arm = new THREE.Group(); arm.add(blade, tip); arm.rotation.z = (k * Math.PI) / 2;
          prop.add(arm);
        }
        prop.position.set(cx, y + 6.4, cz + 0.9);
        this.cg.add(prop);
        this.spinners.push({ obj: prop, speed: 0.12, group: this.cg });
        benches(8, 4);
        break;
      }
      case 'retort': {
        // cornue monumentale : sphère de verre, liqueur verte et serpentin de cuivre
        B.add(M.stone, placed(new THREE.CylinderGeometry(2, 2.2, 0.8, 12), cx, y + 0.4, cz));
        for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2; B.add(M.brass, beam(new THREE.Vector3(cx + Math.cos(a) * 1.6, y + 0.8, cz + Math.sin(a) * 1.6), new THREE.Vector3(cx + Math.cos(a) * 0.9, y + 3.2, cz + Math.sin(a) * 0.9), 0.12, 0.12)); }
        B.add(new THREE.MeshStandardMaterial({ color: 0x5a8a3a, emissive: 0x2a5a1a, emissiveIntensity: 0.6, transparent: true, opacity: 0.85 }) as THREE.Material, placed(new THREE.SphereGeometry(1.15, 14, 8, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55), cx, y + 4.1, cz));
        B.add(M.glass, placed(new THREE.SphereGeometry(1.3, 16, 10), cx, y + 4.1, cz));
        B.add(M.glass, beam(new THREE.Vector3(cx, y + 5.2, cz), new THREE.Vector3(cx + 2.2, y + 6.4, cz), 0.35, 0.35));
        for (let k = 0; k < 4; k++) B.add(M.copper, placed(new THREE.TorusGeometry(0.5, 0.07, 6, 14).rotateX(Math.PI / 2), cx + 2.6, y + 5.6 - k * 0.45, cz));
        B.add(M.copper, placed(new THREE.CylinderGeometry(0.07, 0.07, 5.6, 6), cx + 2.6, y + 2.8, cz));
        benches(7, 4);
        break;
      }
      case 'anchor': {
        // ancre d'un grand courrier d'avant-guerre
        B.add(M.stone, placed(worldBox(3.4, 0.8, 2, 2), cx, y + 0.4, cz));
        B.add(M.blackIron, placed(worldBox(0.4, 5.6, 0.4, 1), cx, y + 3.6, cz));
        B.add(M.blackIron, placed(worldBox(3.2, 0.35, 0.35, 1), cx, y + 5.6, cz));
        B.add(M.blackIron, placed(new THREE.TorusGeometry(0.5, 0.12, 6, 14), cx, y + 6.8, cz));
        const arms = new THREE.TorusGeometry(2.1, 0.22, 6, 18, Math.PI).rotateZ(Math.PI);
        B.add(M.blackIron, placed(arms, cx, y + 3.2, cz));
        for (const sx of [-1, 1]) B.add(M.blackIron, placed(new THREE.ConeGeometry(0.45, 1, 4).rotateZ(sx * 0.6), cx + sx * 2.1, y + 3.5, cz));
        B.add(M.rustIron, beam(new THREE.Vector3(cx, y + 6.8, cz), new THREE.Vector3(cx + 1.6, y + 0.8, cz + 1.2), 0.18, 0.18));
        benches(8, 6);
        break;
      }
    }
  }

  /** Les Haubans : la ville est tenue par des câbles à une vieille tour voisine. */
  private buildStays(c: CityDef, B: Batch) {
    const M = mats();
    const a = c.anchor!, y = c.center.y;
    const toA = new THREE.Vector3(a.x - c.center.x, 0, a.z - c.center.z);
    // côté de la plateforme qui fait face à la tour
    const out = Math.abs(toA.x) > Math.abs(toA.z) ? new THREE.Vector3(Math.sign(toA.x), 0, 0) : new THREE.Vector3(0, 0, Math.sign(toA.z));
    const lat = new THREE.Vector3(-out.z, 0, out.x);
    B.add(M.rustIron, placed(worldBox(a.w + 1.4, 2.2, a.d + 1.4, 2), a.x, a.top - 1.6, a.z));
    for (const k of [-1, -0.33, 0.33, 1]) {
      const p0 = new THREE.Vector3(c.center.x, y - 1, c.center.z).addScaledVector(out, c.half + 0.4).addScaledVector(lat, k * (c.half - 6));
      const towardCity = new THREE.Vector3(c.center.x - a.x, 0, c.center.z - a.z).normalize();
      const p1 = new THREE.Vector3(a.x, a.top - 1.6, a.z).addScaledVector(towardCity, a.w / 2 + 0.6).addScaledVector(lat, k * 7);
      B.add(M.blackIron, beam(p0, p1, 0.22, 0.22));
      // tendeur au rebord
      B.add(M.brass, placed(worldBox(1.2, 1.2, 1.2, 1), p0.x, p0.y, p0.z));
    }
  }

  /** Cale sèche suspendue sous le rebord : carcasse d'un dirigeable en construction. */
  private buildDrydock(c: CityDef, B: Batch) {
    const M = mats();
    const d = c.drydock!, y = c.center.y;
    const f = forwardOf(d.yaw), fv = new THREE.Vector3(f.x, 0, f.z);
    const out = new THREE.Vector3(d.pos.x - c.center.x, 0, d.pos.z - c.center.z);
    out.addScaledVector(fv, -out.dot(fv)).normalize();
    const edge = new THREE.Vector3(c.center.x, 0, c.center.z).addScaledVector(out, c.half);
    const along = (d.pos.x - c.center.x) * fv.x + (d.pos.z - c.center.z) * fv.z;
    const P = (a: number, o: number, yy: number) => edge.clone().addScaledVector(fv, along + a).addScaledVector(out, o).setY(yy);
    // portiques en porte-à-faux, haubanés à des mâts sur le rebord
    for (const a of [-16, 0, 16]) {
      B.add(M.rustIron, beam(P(a, -5, y - 2.2), P(a, 17, y - 2.2), 0.8, 1.0));
      B.add(M.rustIron, placed(worldBox(0.5, 9, 0.5, 2), P(a, -0.6, 0).x, y + 4.5, P(a, -0.6, 0).z));
      B.add(M.blackIron, beam(P(a, -0.6, y + 8.8), P(a, 16.5, y - 1.8), 0.08, 0.08));
      B.add(M.blackIron, beam(P(a, -0.6, y + 8.8), P(a, 8, y - 1.8), 0.08, 0.08));
      for (const o of [6, 12]) B.add(M.blackIron, beam(P(a, o, y - 2.7), P(a, o, d.pos.y + 3.3), 0.1, 0.1));
    }
    // quille, couples et lisses
    const half = d.length / 2, keel = d.pos.y - 3.6;
    const o0 = 9;
    B.add(M.darkWood, beam(P(-half, o0, keel), P(half, o0, keel), 0.8, 0.9));
    const ribs: number[] = [];
    for (let a = -half + 2; a <= half - 2; a += 4) ribs.push(a);
    for (const a of ribs) {
      const t = 1 - Math.pow(a / half, 2);
      const r = 0.8 + 3.0 * Math.sqrt(Math.max(0, t));
      const rib = new THREE.TorusGeometry(r, 0.24, 4, 20, Math.PI * 1.25).rotateZ(-Math.PI * 0.125 + Math.PI);
      rib.rotateY(Math.atan2(fv.x, fv.z));
      const q = P(a, o0, d.pos.y);
      B.add(M.darkWood, placed(rib, q.x, q.y, q.z));
    }
    const ring = (a: number) => { const t = 1 - Math.pow(a / half, 2); return 0.8 + 3.0 * Math.sqrt(Math.max(0, t)); };
    // bordage déjà posé sur la moitié avant, en bas de coque
    const planked = ribs.filter((a) => a > -half * 0.2);
    for (let ang = 0.75; ang < Math.PI - 0.7; ang += 0.21) {
      const pts = planked.map((a) => P(a, o0 + Math.cos(ang) * (ring(a) + 0.15), d.pos.y - Math.sin(ang) * (ring(a) + 0.15)));
      for (let i = 0; i + 1 < pts.length; i++) B.add(M.deck, beam(pts[i], pts[i + 1], 0.75, 0.07));
    }
    for (const ang of [0.4, 1.3, Math.PI - 1.3, Math.PI - 0.4]) {
      const pts = ribs.map((a) => {
        const t = 1 - Math.pow(a / half, 2);
        const r = 0.8 + 3.0 * Math.sqrt(Math.max(0, t));
        return P(a, o0 + Math.cos(ang) * r, d.pos.y - Math.sin(ang) * r);
      });
      for (let i = 0; i + 1 < pts.length; i++) B.add(M.darkWood, beam(pts[i], pts[i + 1], 0.3, 0.3));
    }
    // passerelle des charpentiers
    B.add(M.deck, beam(P(-half, o0 - 4.6, d.pos.y + 3.2), P(half, o0 - 4.6, d.pos.y + 3.2), 1.2, 0.12));
    for (const a of [-half + 1, 0, half - 1]) B.add(M.blackIron, beam(P(a, o0 - 4.6, d.pos.y + 3.2), P(a, o0 - 4.6, y - 2.7), 0.06, 0.06));
    for (const a of [-12, 12]) { const q = P(a, o0 - 4.6, d.pos.y + 4.4); this.lampPositions.push(new THREE.Vector3(q.x, q.y, q.z)); B.add(this.poolMat, this.pool(q.x, d.pos.y + 3.29, q.z, 2.2)); B.add(this.bulbs, placed(new THREE.SphereGeometry(0.15, 6, 4), q.x, q.y, q.z)); B.add(M.blackIron, placed(new THREE.CylinderGeometry(0.03, 0.03, 1.2, 4), q.x, q.y - 0.6, q.z)); }
  }

  /** Halle aux marchandises : comptoirs des sociétés et réception sous une voûte de cuivre. */
  private buildHub(
    c: CityDef, B: Batch,
    pt: (a: number, l: number, yy?: number) => V,
    pbox: (a0: number, a1: number, l0: number, l1: number, y0: number, y1: number, scale?: number) => THREE.BufferGeometry,
  ) {
    const M = mats();
    const H = c.hub, P = c.port, y = c.center.y;
    const lat = (v: { x: number; z: number }) => (v.x - P.root.x) * rightOf(P.yaw).x + (v.z - P.root.z) * rightOf(P.yaw).z;
    const span = H.halfLen + 4.5;
    const colH = 7;
    // colonnes de fonte
    for (let l = -span; l <= span + 0.01; l += 9) for (const a of [0.5, H.depth - 0.4]) {
      const q = pt(a, l);
      B.add(M.blackIron, placed(new THREE.CylinderGeometry(0.16, 0.2, colH, 10), q.x, y + colH / 2, q.z));
      B.add(M.blackIron, placed(new THREE.CylinderGeometry(0.32, 0.32, 0.5, 10), q.x, y + 0.25, q.z));
      B.add(M.brass, placed(new THREE.CylinderGeometry(0.34, 0.18, 0.4, 10), q.x, y + colH - 0.2, q.z));
    }
    // sablières
    for (const a of [0.5, H.depth - 0.4]) B.add(M.rustIron, pbox(a - 0.25, a + 0.25, -span - 0.4, span + 0.4, colH, colH + 0.7));
    // voûte de cuivre et arcs de fer
    const rad = H.depth / 2 + 0.3;
    const vault = new THREE.CylinderGeometry(rad, rad, span * 2 + 1.2, 24, 1, true, 0, Math.PI);
    vault.rotateZ(Math.PI / 2);
    vault.scale(1, 0.55, 1);
    const vc = pt(H.depth / 2, 0, colH + 0.6);
    this.cg.add(mesh(placed(vault, vc.x, vc.y, vc.z, P.yaw), this.roofCopperDS));
    for (let l = -span; l <= span + 0.01; l += 9) {
      const rib = new THREE.TorusGeometry(rad - 0.1, 0.14, 6, 18, Math.PI).rotateY(Math.PI / 2);
      rib.scale(1, 0.55, 1);
      const q = pt(H.depth / 2, l, colH + 0.6);
      B.add(M.blackIron, placed(rib, q.x, q.y, q.z, P.yaw));
    }
    // lanterneau vitré au faîte
    B.add(M.brass, pbox(H.depth / 2 - 0.9, H.depth / 2 + 0.9, -span, span, colH + 0.6 + rad * 0.55 - 0.1, colH + 0.6 + rad * 0.55 + 0.6));
    // pignons vitrés
    for (const sgn of [-1, 1]) {
      const gable = new THREE.CircleGeometry(rad, 18, 0, Math.PI).rotateY(Math.PI / 2);
      gable.scale(1, 0.55, 1);
      const q = pt(H.depth / 2, sgn * (span + 0.6), colH + 0.6);
      B.add(M.glass, placed(gable, q.x, q.y, q.z, P.yaw));
    }
    // enseignes de la halle (face au port et face à la ville)
    const title = new THREE.MeshStandardMaterial({ map: plaqueTexture(`HALLE AUX MARCHANDISES — ${c.name.toUpperCase()}`, '#9a6a32', '#1d1408'), metalness: 0.55, roughness: 0.45 });
    for (const [a, yaw] of [[H.depth - 0.1, P.yaw + Math.PI], [0.2, P.yaw]] as const) {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(16, 1.6), title);
      const q = pt(a, 0, colH + 1.6);
      s.position.copy(q); s.rotation.y = yaw;
      this.cg.add(s);
    }
    B.add(M.rustIron, pbox(H.depth - 0.35, H.depth - 0.15, -8.4, 8.4, colH + 0.7, colH + 2.5));
    B.add(M.rustIron, pbox(0.15, 0.35, -8.4, 8.4, colH + 0.7, colH + 2.5));

    // comptoirs
    const counter = (l: number, label: string, hint: string, kind: CityBoard['kind'], page = 0) => {
      B.add(M.darkWood, pbox(2.1, 3.1, l - 4, l + 4, 0, 1.0));
      B.add(M.brass, pbox(2.05, 3.15, l - 4.05, l + 4.05, 1.0, 1.1, 1));
      B.add(M.darkWood, pbox(0.9, 1.1, l - 5, l + 5, 0, 4));
      B.add(M.copper, pbox(0.85, 1.15, l - 5.1, l + 5.1, 4, 4.25));
      // enseigne de la société
      const sg = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 2.24), new THREE.MeshStandardMaterial({ map: plaque2Texture(label, hint), metalness: 0.5, roughness: 0.45 }));
      sg.position.copy(pt(1.16, l, 5.4)); sg.rotation.y = P.yaw + Math.PI;
      this.cg.add(sg);
      B.add(M.blackIron, pbox(1.0, 1.1, l - 3.3, l - 3.1, 4.2, 6.6, 1), pbox(1.0, 1.1, l + 3.1, l + 3.3, 4.2, 6.6, 1));
      // tableau des offres
      const big = kind !== 'reception';
      const tc = textCanvas(big ? 1024 : 512, big ? 592 : 296);
      const board = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 2.43), new THREE.MeshStandardMaterial({ map: tc.texture, roughness: 0.9 }));
      board.position.copy(pt(1.17, l, 2.45)); board.rotation.y = P.yaw + Math.PI;
      this.cg.add(board);
      B.add(M.brass, pbox(1.1, 1.13, l - 2.2, l + 2.2, 1.18, 3.72, 1));
      this.boards.push({ cityId: c.id, kind, page, ctx: tc.ctx, tex: tc.texture, w: big ? 1024 : 512, h: big ? 592 : 296, last: '' });
      // suspension
      const lamp = pt(4.8, l, 5.2);
      B.add(M.blackIron, placed(new THREE.CylinderGeometry(0.02, 0.02, 2.2, 4), lamp.x, y + 6.4, lamp.z));
      B.add(M.copper, placed(new THREE.ConeGeometry(0.55, 0.4, 10, 1, true), lamp.x, y + 5.3, lamp.z));
      B.add(this.bulbs, placed(new THREE.SphereGeometry(0.16, 8, 6), lamp.x, y + 5.05, lamp.z));
      B.add(this.poolMat, this.pool(lamp.x, y + 0.03, lamp.z, 4.5));
      this.lampPositions.push(lamp.setY(y + 5));
    };
    counter(lat(H.office[0]), 'BUREAU DES AFFRÈTEMENTS', `Toutes les sociétés de ${c.name}`, 'offers', 0);
    counter(lat(H.office[1]), 'AFFRÈTEMENTS (SUITE)', 'Caisses en partance dans la halle', 'offers', 1);
    counter(lat(H.reception), 'RÉCEPTION', 'Livraisons — paiement comptant', 'reception');
    counter(lat(H.market), 'BOURSE DES MARCHANDISES', 'Ce que la ville achète', 'market');

    // marquage des emplacements de caisses
    const paint: THREE.BufferGeometry[] = [];
    for (const s of H.slots) {
      const g = new THREE.PlaneGeometry(1.5, 1.5).rotateX(-Math.PI / 2);
      paint.push(placed(g, s.pos.x, y + 0.02, s.pos.z, s.yaw));
    }
    if (paint.length) this.cg.add(mesh(merge(paint), this.paint, false));
  }

  private facility(id: string, obj: THREE.Object3D, pos: { x: number; y: number; z: number }, yaw: number, cityY: number) {
    obj.position.set(pos.x, cityY, pos.z);
    obj.rotation.y = yaw;
    this.cg.add(obj);
    this.interactables.set(id, obj);
  }

  update(hours: number, night: number, cam: THREE.Vector3, t: number) {
    const lit = night > 0.35 ? 1 : 0;
    for (const m of this.windowMats) m.emissiveIntensity = lit * 1.6;
    this.bulbs.emissiveIntensity = 0.15 + lit * 4;
    this.poolMat.opacity = 0.55 * Math.min(1, Math.max(0, (night - 0.3) * 4));
    this.poolMat.visible = this.poolMat.opacity > 0.001;
    const h = hours % 12, min = (hours % 1) * 60;
    for (const c of this.clocks) {
      c.hour.rotation.z = -(h / 12) * Math.PI * 2;
      c.minute.rotation.z = -(min / 60) * Math.PI * 2;
    }
    // au-delà de la brume, rien n'est visible : on ne dessine pas
    const VIS = 4200;
    for (const g of this.cityGroups) g.group.visible = Math.hypot(g.x - cam.x, g.z - cam.z) < VIS + g.r;
    for (const r of this.ruinTiles) r.mesh.visible = Math.hypot(r.x - cam.x, r.z - cam.z) < 7600;
    for (const s of this.spinners) if (s.group.visible) s.obj.rotation.z = t * s.speed;
    // phares : chacun sa signature ; la lueur perce la brume mais pas les murs
    const tmp = new THREE.Vector3();
    // de jour les phares restent éteints : ils s'allument au crépuscule
    const dusk = Math.min(1, Math.max(0, (night - 0.2) / 0.3));
    for (const b of this.beacons) {
      const tt = (t + b.phase) % b.cycle;
      const on = b.on.some(([a, e]) => tt >= a && tt < e);
      b.lamp.emissiveIntensity = on ? 4 * dusk : 0.05 * dusk;
      tmp.copy(b.pos).sub(cam);
      const d = tmp.length();
      const m = b.sprite.material as THREE.SpriteMaterial;
      b.sprite.visible = on && d > 80 && dusk > 0;
      // un peu en avant de la cage, pour qu'elle ne masque pas sa propre lueur
      b.sprite.position.copy(cam).addScaledVector(tmp, Math.min(d - 1.6, 11000) / Math.max(d, 1));
      m.depthTest = true;
      // l'éclat décroît avec la distance : un phare lointain n'est plus qu'une pointe pâle
      const atten = 1 / (1 + d / 1800);
      m.opacity = (0.45 + 0.55 * night) * dusk * Math.min(1, (d - 80) / 400) * (0.15 + 0.85 * atten);
      const sc = (0.05 + 0.03 * night) * (0.45 + 0.55 * atten);
      b.sprite.scale.set(sc, sc, 1);
    }
  }

  /** Lampes proches seulement (tri bon marché). */
  private pool(x: number, y: number, z: number, r: number) {
    const geo = new THREE.PlaneGeometry(r * 2, r * 2);
    geo.rotateX(-Math.PI / 2); geo.translate(x, y, z);
    return geo;
  }

  lampsNear(cam: THREE.Vector3, r: number): THREE.Vector3[] {
    const r2 = r * r;
    return this.lampPositions.filter((p) => (p.x - cam.x) ** 2 + (p.z - cam.z) ** 2 < r2);
  }
}

function signFor(kind: string, city: string): string | null {
  switch (kind) {
    case 'tavern': return city === 'rouille' ? 'ESTAMINET' : city === 'ecluse' || city === 'chancellerie' ? 'CAFÉ' : 'TAVERNE';
    case 'office': return city === 'chancellerie' ? 'MINISTÈRE' : 'COMPTOIR';
    case 'warehouse': return city === 'haubans' ? 'MAGASIN DE BORD' : 'ENTREPÔT';
    case 'chapel': return 'CHAPELLE';
    case 'factory': return city === 'helices' ? 'ATELIERS' : 'MANUFACTURE';
    case 'gasometer': return 'USINE À GAZ';
    case 'greenhouse': return 'SERRES';
    case 'testStand': return "BANC D'ESSAI";
    case 'dome': return city === 'chancellerie' ? 'CHANCELLERIE' : city === 'ecluse' ? 'OPÉRA' : 'HÔTEL DE VILLE';
    default: return null;
  }
}

function ruinGeosOf(t: TowerDef): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const bottom = Math.max(t.bottom, -30);
  const h = t.top - bottom;
  out.push(placed(worldBox(t.w, h, t.d, 18), t.x, bottom + h / 2, t.z));
  const rng = new Rng(t.seed);
  // couronne effondrée
  for (let k = 0; k < 3; k++) {
    const bw = rng.range(2, t.w * 0.4), bd = rng.range(2, t.d * 0.4), bh = rng.range(1, 5);
    out.push(placed(worldBox(bw, bh, bd, 6), t.x + rng.range(-t.w / 3, t.w / 3), t.top + bh / 2, t.z + rng.range(-t.d / 3, t.d / 3)));
  }
  if (t.top > 10) {
    // poutrelles tordues et vieux mât d'antenne (dans l'emprise, sous la marge de collision)
    for (let k = 0; k < 4; k++) {
      const x = t.x + rng.range(-t.w / 2.4, t.w / 2.4), z = t.z + rng.range(-t.d / 2.4, t.d / 2.4);
      const g = worldBox(0.25, rng.range(1.5, 4.5), 0.25, 2);
      g.rotateZ(rng.range(-0.5, 0.5)); g.rotateX(rng.range(-0.4, 0.4));
      out.push(placed(g, x, t.top + 1.2, z));
    }
    if (t.colossus && t.tier === 2) {
      // flèche d'antenne de l'ancien monde, haubanée
      out.push(placed(new THREE.CylinderGeometry(0.35, 1.6, 17, 6), t.x, t.top + 8.5, t.z));
      for (let k = 0; k < 3; k++) out.push(placed(worldBox(4 - k, 0.25, 0.25, 1), t.x, t.top + 4 + k * 4, t.z, k));
    } else if (rng.chance(0.25)) {
      const x = t.x + rng.range(-t.w / 4, t.w / 4), z = t.z + rng.range(-t.d / 4, t.d / 4);
      out.push(placed(new THREE.CylinderGeometry(0.12, 0.3, 5.5, 5), x, t.top + 2.75, z));
      out.push(placed(worldBox(2.2, 0.12, 0.12, 1), x, t.top + 4.6, z, rng.range(0, 3)));
    }
    // dalle d'étage arrachée, plus sombre : la tour est creuse
    out.push(placed(worldBox(t.w + 0.3, 0.6, t.d + 0.3, 6), t.x, t.top - rng.range(4, 12), t.z));
  }
  return out;
}

/** Épave de dirigeable : membrures de l'enveloppe, lambeaux de toile, gondole éventrée. */
function wreckGeosOf(wk: WreckDef): { iron: THREE.BufferGeometry[]; cloth: THREE.BufferGeometry[] } {
  const iron: THREE.BufferGeometry[] = [], cloth: THREE.BufferGeometry[] = [];
  const rng = new Rng(wk.seed);
  const m = new THREE.Matrix4().makeRotationY(wk.yaw).multiply(new THREE.Matrix4().makeRotationZ(wk.tilt)).multiply(new THREE.Matrix4().makeRotationX(rng.range(-0.25, 0.25)));
  m.setPosition(wk.x, wk.y, wk.z);
  const add = (list: THREE.BufferGeometry[], g: THREE.BufferGeometry) => { g.applyMatrix4(m); list.push(g); };
  const len = rng.range(18, 26), R = rng.range(4.5, 6);
  // membrures : couples circulaires le long de la quille, certains brisés
  for (let k = 0; k <= 6; k++) {
    const z = -len / 2 + (k / 6) * len;
    const r = R * Math.sqrt(Math.max(0.05, 1 - (z / (len / 2)) ** 2));
    const arc = rng.chance(0.4) ? rng.range(Math.PI * 0.8, Math.PI * 1.5) : Math.PI * 2;
    const g = new THREE.TorusGeometry(r, 0.14, 4, 14, arc);
    g.rotateZ(rng.range(0, Math.PI * 2)); g.translate(0, 5 + R * 0.4, z);
    add(iron, g);
  }
  const keel = worldBox(0.3, 0.3, len, 2); keel.translate(0, 5 + R * 0.4 - R, 0); add(iron, keel);
  // lambeaux d'enveloppe sur une partie de la carcasse
  const skin = new THREE.SphereGeometry(R, 12, 8, rng.range(0, 3), rng.range(1.5, 3), rng.range(0.2, 0.8), rng.range(0.8, 1.6));
  skin.scale(1, 1, len / 2 / R); skin.translate(0, 5 + R * 0.4, 0); add(cloth, skin);
  // gondole éventrée, posée de travers sur la ruine
  const gon = worldBox(3.2, 2.4, len * 0.45, 3); gon.translate(0, 1.2, rng.range(-2, 2)); add(iron, gon);
  // haubans qui pendent
  for (let k = 0; k < 4; k++) {
    const ln = rng.range(4, 10);
    const c = new THREE.CylinderGeometry(0.05, 0.05, ln, 4); c.translate(rng.range(-R, R), 5 - ln / 2, rng.range(-len / 3, len / 3)); add(iron, c);
  }
  return { iron, cloth };
}

/** Passerelle suspendue (tablier, garde-corps, trous) ou câble pendant entre deux colosses. */
function spanGeosOf(sp: SpanDef): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const pts = spanPoints(sp, sp.kind === 'cable' ? 6 : 12);
  const rng = new Rng(Math.round(sp.a.x * 3 + sp.b.z));
  for (let i = 0; i + 1 < pts.length; i++) {
    const p = pts[i], q = pts[i + 1];
    const dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z;
    const L = Math.hypot(dx, dy, dz);
    if (sp.kind === 'bridge' && rng.chance(0.12)) continue; // travée effondrée
    const g = sp.kind === 'cable' ? new THREE.CylinderGeometry(0.22, 0.22, L, 5) : worldBox(sp.w, sp.h * 0.35, L, 6);
    if (sp.kind === 'cable') g.rotateX(Math.PI / 2);
    const m = new THREE.Matrix4().lookAt(new THREE.Vector3(0, 0, 0), new THREE.Vector3(dx, dy, dz), new THREE.Vector3(0, 1, 0));
    g.applyMatrix4(m);
    g.translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2);
    out.push(g);
    if (sp.kind === 'bridge') {
      // poutres latérales en treillis
      for (const s of [-1, 1]) {
        const b = worldBox(0.4, sp.h, L, 4);
        b.translate(s * sp.w / 2, sp.h * 0.3, 0);
        b.applyMatrix4(m); b.translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2);
        out.push(b);
      }
    } else if (rng.chance(0.3)) {
      // débris et chaînes accrochés au câble
      const ln = rng.range(3, 12);
      out.push(placed(new THREE.CylinderGeometry(0.1, 0.1, ln, 4), p.x, p.y - ln / 2, p.z));
      if (rng.chance(0.5)) out.push(placed(worldBox(rng.range(1, 3), rng.range(1, 2.5), rng.range(1, 3), 2), p.x, p.y - ln, p.z, rng.range(0, 3)));
    }
  }
  return out;
}

/** Cadre de peinture ocre au sol (emplacement de caisse). */
function slotPaintTexture(): THREE.CanvasTexture {
  const tc = textCanvas(64, 64);
  const g = tc.ctx;
  g.clearRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(210,160,70,0.75)'; g.lineWidth = 5;
  g.strokeRect(4, 4, 56, 56);
  g.beginPath(); g.moveTo(4, 4); g.lineTo(18, 18); g.moveTo(60, 4); g.lineTo(46, 18); g.moveTo(4, 60); g.lineTo(18, 46); g.moveTo(60, 60); g.lineTo(46, 46); g.stroke();
  tc.texture.needsUpdate = true;
  return tc.texture;
}

function chute(): THREE.Object3D {
  const M = mats();
  const g = new THREE.Group();
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, 3.5, 0.5), M.rustIron); post.position.y = 1.75;
  const hopper = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.35, 1.2, 8), M.rustIron); hopper.position.y = 3.9;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.93, 0.93, 0.12, 8), M.brass); band.position.y = 4.45;
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 2.2, 8), M.iron); spout.rotation.z = Math.PI / 3; spout.position.set(0.9, 2.9, 0);
  const coal = new THREE.Mesh(new THREE.SphereGeometry(0.75, 8, 6), M.coal); coal.scale.y = 0.4; coal.position.y = 4.4;
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.25), new THREE.MeshStandardMaterial({ map: plaque2Texture('CHARBON', 'Remplir la soute (payant)'), metalness: 0.6, roughness: 0.4 }));
  plate.position.set(0, 1.2, 0.26);
  g.add(post, hopper, band, spout, coal, plate);
  return g;
}

function pipeStand(color: number, label: string, hint: string): THREE.Object3D {
  const M = mats();
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, metalness: 0.6, roughness: 0.4 });
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1.4, 10), mat); pipe.position.y = 0.7;
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.3, 10), M.brass); head.position.y = 1.35;
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.03, 6, 16), M.brass); wheel.position.y = 1.6; wheel.rotation.x = Math.PI / 2;
  const hose = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.06, 6, 16, Math.PI * 1.5), M.blackIron); hose.position.set(0.3, 0.8, 0);
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.175), new THREE.MeshStandardMaterial({ map: plaque2Texture(label, hint), metalness: 0.6, roughness: 0.4 }));
  plate.position.set(0, 0.95, 0.15);
  g.add(pipe, head, wheel, hose, plate);
  return g;
}
