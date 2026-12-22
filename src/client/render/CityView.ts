import * as THREE from 'three';
import type { WorldDef, CityDef } from '../../shared/sim/worldGen';
import { addFacilityCabinet } from './FacilityBoard';
import { rightOf } from '../../shared/math';
import { mats, worldMetal } from './materials';
import { worldBox, placed, merge, mesh, bar, beam } from './geo';
import { styledFacadeTextures, plaqueTexture, textCanvas, plaque2Texture, roofTexture, smokeSprite, ruinTexture, leafTexture, brickTexture, boardsTexture, renderTexture } from './textures';
import { styleOf, type CityStyle, type RoofKind } from './cityStyles';
import { buildHouse } from './Buildings';
import { Ruins } from './Ruins';
import { buildPlaza } from './Plazas';
import { buildPlatform, buildFoot, buildStacks, buildTowers, buildBeacon, buildQuay, buildHubFrame, buildStays, buildDrydock, streetLamp, facility, type StructCtx } from './CityStructures';
import { buildCityExtras, buildClutter } from './CityExtras';

type V = THREE.Vector3;

/** Regroupe les géométries par matériau pour un seul appel de dessin chacun. */
class Batch {
  private map = new Map<THREE.Material, THREE.BufferGeometry[]>();
  add(m: THREE.Material, ...g: THREE.BufferGeometry[]) {
    let l = this.map.get(m);
    if (!l) this.map.set(m, (l = []));
    l.push(...g);
  }
  flush(group: THREE.Group, noShadow: Set<THREE.Material> | null) {
    for (const [m, l] of this.map) if (l.length) group.add(mesh(merge(l), m, !!noShadow && !noShadow.has(m)));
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
  private plainMats: THREE.MeshStandardMaterial[] = [];
  private footMat: THREE.MeshStandardMaterial;
  private pane: THREE.MeshStandardMaterial;
  private paint: THREE.MeshStandardMaterial;
  private noShadow = new Set<THREE.Material>();
  /** Groupe de la ville en cours de construction. */
  private cg = new THREE.Group();
  private cityGroups: { group: THREE.Group; near: THREE.Group; x: number; z: number; half: number; r: number }[] = [];
  private ruins: Ruins;
  private S!: CityStyle;
  private roofMats = new Map<RoofKind, THREE.Material>();
  private plazaMat = new THREE.MeshStandardMaterial({ map: mats().cobble.map, color: 0xd6cab4, roughness: 0.9 });
  private plant = new THREE.MeshStandardMaterial({ map: leafTexture(), roughness: 0.95 });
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
    this.roofMats.set('verdigris', M.roofCopper).set('slate', M.roofSlate)
      .set('copper', worldMetal({ map: roofTexture('copper'), roughness: 0.5, metalness: 0.45 }))
      .set('tile', new THREE.MeshStandardMaterial({ map: roofTexture('tile'), roughness: 0.85 }))
      .set('tin', worldMetal({ map: roofTexture('tin'), roughness: 0.6, metalness: 0.35 }));
    this.pane = new THREE.MeshStandardMaterial({ color: 0x2c3a40, emissive: 0xffb866, emissiveIntensity: 0, roughness: 0.25, metalness: 0.1 });
    this.windowMats.push(this.pane);
    // l'ancien gratte-ciel : béton et verre d'avant la Brume, noirci
    this.footMat = new THREE.MeshStandardMaterial({ map: ruinTexture(150, '#6a645a'), roughness: 1 });
    this.paint = new THREE.MeshStandardMaterial({ map: slotPaintTexture(), transparent: true, depthWrite: false, roughness: 0.9 });
    this.noShadow = new Set<THREE.Material>([M.brass, M.blackIron, this.bulbs, this.poolMat, this.paint, M.glass]);

    this.ruins = new Ruins(this.group, def);

    const glow = new THREE.SpriteMaterial({ map: smokeSprite(), color: 0xffc070, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, sizeAttenuation: false, transparent: true });
    for (const c of def.cities) {
      this.cg = new THREE.Group();
      this.S = styleOf(c.id);
      const S = this.S;
      this.houseMats = S.walls.map((b, k) => this.lit(styledFacadeTextures(300 + k + c.id.length * 17, b, S.lit, S.facade)));
      this.towerMats = S.towerWalls.map((b, k) => this.lit(styledFacadeTextures(100 + k + c.id.length * 13, b, 0.15, S.towerFacade)));
      this.plainMats = S.walls.map((b, k) => new THREE.MeshStandardMaterial({ map: S.facade === 'brick' ? brickTexture(b) : S.facade === 'planks' ? boardsTexture(b, 40 + k) : renderTexture(b, 60 + k), roughness: 0.95 }));
      // phare : lanterne au sommet, et son éclat vu de loin
      const lampMat = new THREE.MeshStandardMaterial({ color: 0x8a7a50, emissive: c.beaconColor, emissiveIntensity: 0, roughness: 0.3 });
      const near = new THREE.Group(), b = c.beacon;
      this.buildCity(c, near, lampMat);
      this.cg.add(near);
      this.group.add(this.cg);
      this.cityGroups.push({ group: this.cg, near, x: c.center.x, z: c.center.z, half: c.half, r: c.half + 140 });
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

  private buildCity(c: CityDef, near: THREE.Group, lampMat: THREE.Material) {
    const M = mats(), B = new Batch(), D = new Batch(), y = c.center.y, P = c.port;
    const pf = P.dir, pr = rightOf(P.yaw);
    /** Point du repère du quai : along (vers l'extérieur), latéral, hauteur relative aux rues. */
    const pt = (a: number, l: number, yy = 0) => new THREE.Vector3(P.root.x + pf.x * a + pr.x * l, y + yy, P.root.z + pf.z * a + pr.z * l);
    const pbox = (a0: number, a1: number, l0: number, l1: number, y0: number, y1: number, scale = 3) => {
      const m = pt((a0 + a1) / 2, (l0 + l1) / 2, (y0 + y1) / 2);
      return placed(worldBox(l1 - l0, y1 - y0, a1 - a0, scale), m.x, m.y, m.z, P.yaw);
    };
    const cg = this.cg;
    const light = (p: V, groundY: number, r: number) => {
      // au-dessus des trottoirs, pour que la flaque ne soit pas masquée
      B.add(this.poolMat, this.pool(p.x, groundY + 0.09, p.z, r));
      this.lampPositions.push(p.clone());
    };
    const x: StructCtx = {
      c, B, D, group: cg, y, cityId: c.id, S: this.S, walls: this.houseMats, plain: this.plainMats, roofs: this.roofMats, pane: this.pane, bulbs: this.bulbs,
      plant: this.plant, linen: this.linen, footMat: this.footMat, towerWalls: this.towerMats, pt, light,
      litMat: (m) => this.windowMats.push(m),
      spin: (obj, speed) => { if (speed) this.spinners.push({ obj, speed, group: cg }); },
    };
    buildFoot(x);
    buildPlatform(x);
    for (const h of c.houses) buildHouse(x, h);
    buildStacks(x);
    buildTowers(x, this.clocks);
    buildBeacon(x, lampMat);
    buildQuay(x);
    buildHubFrame(x);
    this.buildHub(x, pbox);
    c.piers.forEach((p, pi) => {
      for (const [kind, pos] of [['coal', p.coalChute], ['water', p.waterPipe], ['gas', p.gasPump]] as const) {
        addFacilityCabinet((m, g) => B.add(m, g), kind, c.coalPrice, pos, y, p.yaw);
        const o = facility(kind); o.position.set(pos.x, y, pos.z); o.rotation.y = p.yaw; cg.add(o);
        this.interactables.set(`pier:${c.id}:${pi}:${kind}`, o);
      }
    });
    for (const l of c.lamps) streetLamp(x, l.x, l.z);
    // place centrale dallée
    buildPlaza(x, c, (Math.round((c.half * 2) / c.cell) >= 8 ? 1.5 : 0.5) * c.cell, this.plazaMat);
    if (c.anchor) buildStays(x);
    if (c.drydock) buildDrydock(x);
    const xctx: Parameters<typeof buildCityExtras>[0] = {
      c, add: (m, ...g) => B.add(m, ...g), detail: (m, ...g) => D.add(m, ...g), B, D, pt, pbox, cg, interactables: this.interactables, bulbs: this.bulbs, plant: this.plant,
      lamp: (p, r) => {
        B.add(M.blackIron, bar(p, p.clone().setY(p.y + 0.6), 0.02, 4));
        B.add(M.copper, placed(new THREE.ConeGeometry(0.4, 0.3, 12), p.x, p.y, p.z));
        B.add(this.bulbs, placed(new THREE.SphereGeometry(0.13, 8, 6), p.x, p.y - 0.15, p.z));
        light(p.clone().setY(p.y - 0.3), y, r);
      },
      board: (kind, w, h) => {
        const tc = textCanvas(w, h);
        this.boards.push({ cityId: c.id, kind, page: 0, ctx: tc.ctx, tex: tc.texture, w, h, last: '' });
        return tc;
      },
    };
    buildCityExtras(xctx);
    buildClutter(xctx);
    B.flush(cg, this.noShadow);
    D.flush(near, null);
  }

  /** Halle aux marchandises : comptoirs des sociétés et réception sous une voûte de cuivre. */
  private buildHub(x: StructCtx, pbox: (a0: number, a1: number, l0: number, l1: number, y0: number, y1: number, scale?: number) => THREE.BufferGeometry) {
    const { c, B, D, pt } = x, M = mats(), H = c.hub, P = c.port, y = c.center.y, colH = 7;
    const lat = (v: { x: number; z: number }) => (v.x - P.root.x) * rightOf(P.yaw).x + (v.z - P.root.z) * rightOf(P.yaw).z;
    // enseignes de la halle (face au port et face à la ville)
    const title = new THREE.MeshStandardMaterial({ map: plaqueTexture(`HALLE AUX MARCHANDISES — ${c.name.toUpperCase()}`, '#9a6a32', '#1d1408', 640), metalness: 0.55, roughness: 0.45 });
    for (const [a, yaw] of [[H.depth + 0.58, P.yaw + Math.PI], [-0.58, P.yaw]] as const) {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(16, 1.6), title);
      const q = pt(a, 0, colH + 1.55);
      s.position.copy(q); s.rotation.y = yaw;
      this.cg.add(s);
    }

    // comptoirs
    const counter = (l: number, label: string, hint: string, kind: CityBoard['kind'], page = 0) => {
      B.add(M.darkWood, pbox(2.1, 3.1, l - 4, l + 4, 0, 1.0));
      // panneautage du comptoir et du lambris, repose-pied de laiton, montants d'enseigne
      for (let k = 0; k < 8; k++) { const q = l - 3.95 + k; D.add(M.darkWood, pbox(3.1, 3.15, q, q + 0.12, 0, 1), pbox(3.1, 3.13, q + 0.25, q + 0.82, 0.28, 0.84)); }
      D.add(M.darkWood, pbox(3.1, 3.17, l - 4, l + 4, 0, 0.16), pbox(3.1, 3.15, l - 4, l + 4, 0.9, 1.0));
      D.add(M.brass, bar(pt(3.38, l - 3.9, 0.2), pt(3.38, l + 3.9, 0.2), 0.03, 8)); for (const q of [-3.8, -1.3, 1.3, 3.8]) D.add(M.brass, bar(pt(3.1, l + q, 0.2), pt(3.38, l + q, 0.2), 0.022, 6));
      for (let k = 0; k <= 10; k++) if (Math.abs(k - 5) > 2.3 || k === 0) D.add(M.darkWood, pbox(1.1, 1.17, l - 5 + k * 0.98, l - 4.88 + k * 0.98, 0, 4));
      D.add(M.darkWood, pbox(1.1, 1.18, l - 5, l + 5, 0, 0.3), pbox(1.1, 1.16, l - 5, l - 2.25, 1.3, 1.4), pbox(1.1, 1.16, l + 2.25, l + 5, 1.3, 1.4));
      for (const s of [-1, 1]) B.add(M.blackIron, beam(pt(0.95, l + s * 3.2, 0), pt(0.95, l + s * 3.2, 6.7), 0.14, 0.14));
      B.add(M.brass, pbox(2.05, 3.15, l - 4.05, l + 4.05, 1.0, 1.1, 1));
      B.add(M.darkWood, pbox(0.9, 1.1, l - 5, l + 5, 0, 4));
      B.add(M.copper, pbox(0.85, 1.15, l - 5.1, l + 5.1, 4, 4.25));
      // enseigne de la société
      const sg = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 2.24), new THREE.MeshStandardMaterial({ map: plaque2Texture(label, hint), metalness: 0.5, roughness: 0.45 }));
      sg.position.copy(pt(1.16, l, 5.4)); sg.rotation.y = P.yaw + Math.PI;
      this.cg.add(sg);
      B.add(M.darkWood, pbox(1.0, 1.13, l - 3.32, l + 3.32, 4.2, 6.6, 2));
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
      B.add(M.blackIron, bar(new THREE.Vector3(lamp.x, y + 5.4, lamp.z), new THREE.Vector3(lamp.x, y + 11.2, lamp.z), 0.025, 5));
      B.add(M.copper, placed(new THREE.ConeGeometry(0.55, 0.4, 14), lamp.x, y + 5.3, lamp.z));
      B.add(this.bulbs, placed(new THREE.SphereGeometry(0.16, 8, 6), lamp.x, y + 5.05, lamp.z));
      x.light(lamp.clone().setY(y + 5), y, 4.5);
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
    // sculptures, rivets et croisillons : seulement à portée de regard
    for (const g of this.cityGroups) g.near.visible = Math.hypot(Math.max(0, Math.abs(g.x - cam.x) - g.half), Math.max(0, Math.abs(g.z - cam.z) - g.half)) < 260;
    this.ruins.update(cam);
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

