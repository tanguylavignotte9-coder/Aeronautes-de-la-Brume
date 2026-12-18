import * as THREE from 'three';
import type { WorldDef, CityDef, TowerDef, HouseDef } from '../../shared/sim/worldGen';
import { rightOf } from '../../shared/math';
import { mats } from './materials';
import { worldBox, placed, merge, mesh } from './geo';
import { facadeTextures, brickFacadeTextures, plaqueTexture, clockTexture, textCanvas, plaque2Texture } from './textures';
import { Rng } from '../../shared/rng';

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

export interface CityBoard { cityId: string; stall: number; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; last: string }

/** Géométrie statique des villes (style industriel, cuivre et brique) et des ruines. */
export class CityView {
  readonly group = new THREE.Group();
  private windowMats: THREE.MeshStandardMaterial[] = [];
  private bulbs: THREE.MeshStandardMaterial;
  lampPositions: THREE.Vector3[] = [];
  /** Objets interactifs, par identifiant de focus. */
  interactables = new Map<string, THREE.Object3D>();
  /** Tableaux des comptoirs (stall = -1 : réception). */
  boards: CityBoard[] = [];
  private clocks: { hour: THREE.Object3D; minute: THREE.Object3D }[] = [];
  private houseMats: THREE.MeshStandardMaterial[];
  private towerMats: THREE.MeshStandardMaterial[];
  private footMat: THREE.MeshStandardMaterial;
  private roofCopperDS: THREE.MeshStandardMaterial;
  private paint: THREE.MeshStandardMaterial;
  private noShadow = new Set<THREE.Material>();

  constructor(def: WorldDef) {
    const M = mats();
    this.bulbs = new THREE.MeshStandardMaterial({ color: 0x8a7a50, emissive: 0xffb060, emissiveIntensity: 0, roughness: 0.4 });
    const lit = (t: { map: THREE.Texture; emissive: THREE.Texture }, rough = 0.85) => {
      const m = new THREE.MeshStandardMaterial({ map: t.map, emissiveMap: t.emissive, emissive: 0xffffff, emissiveIntensity: 0, roughness: rough });
      this.windowMats.push(m);
      return m;
    };
    this.houseMats = ['#7a3b2a', '#6b4232', '#5e3a2c', '#84502f'].map((b, k) => lit(brickFacadeTextures(300 + k, b, 0.4)));
    this.towerMats = ['#5a3628', '#4e3a30', '#683a26'].map((b, k) => lit(brickFacadeTextures(100 + k, b, 0.15)));
    // l'ancien gratte-ciel : béton et verre d'avant la Brume, noirci
    this.footMat = lit(facadeTextures(150, '#4a4640', 0.06), 0.95);
    this.roofCopperDS = new THREE.MeshStandardMaterial({ map: M.copper.map, metalness: 0.65, roughness: 0.45, side: THREE.DoubleSide });
    this.paint = new THREE.MeshStandardMaterial({ map: slotPaintTexture(), transparent: true, depthWrite: false, roughness: 0.9 });
    this.noShadow = new Set<THREE.Material>([M.brass, M.blackIron, this.bulbs, this.paint, M.glass]);

    const ruinMat = new THREE.MeshStandardMaterial({ map: facadeTextures(200, '#3f3d38', 0).map, roughness: 1 });
    const ruinGeos: THREE.BufferGeometry[] = [];
    for (const r of def.ruins) ruinGeos.push(...ruinGeosOf(r));
    if (ruinGeos.length) this.group.add(mesh(merge(ruinGeos), ruinMat, false));

    for (const c of def.cities) this.buildCity(c);
  }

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
    B.add(M.stone, placed(worldBox(c.cell * 3, 0.06, c.cell * 3, 2), c.center.x, y + 0.03, c.center.z));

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
      B.add(this.towerMats[t.seed % 3], placed(worldBox(t.w, h, t.d, 13), t.x, t.bottom + h / 2, t.z));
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
        this.group.add(face);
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
        if (a > 2) {
          const b = at(a, p.width / 2 - 0.25, 0.3);
          B.add(M.blackIron, placed(new THREE.CylinderGeometry(0.13, 0.18, 0.6, 8), b.x, b.y, b.z));
          B.add(M.blackIron, placed(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 8), b.x, b.y + 0.3, b.z));
        }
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
      this.group.add(sign);

      // installations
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
    }

    // fontaine de cuivre, bancs
    B.add(M.stone, placed(new THREE.CylinderGeometry(2.2, 2.4, 0.6, 16), c.center.x, y + 0.3, c.center.z + 6));
    B.add(M.verdigris, placed(new THREE.CylinderGeometry(0.25, 0.4, 2.4, 8), c.center.x, y + 1.2, c.center.z + 6));
    B.add(M.verdigris, placed(new THREE.CylinderGeometry(0.9, 0.2, 0.3, 10), c.center.x, y + 2.4, c.center.z + 6));
    B.add(M.water, placed(new THREE.CylinderGeometry(2.0, 2.0, 0.05, 16), c.center.x, y + 0.5, c.center.z + 6));
    for (let k = 0; k < 6; k++) {
      const a = rng.range(0, Math.PI * 2);
      B.add(M.darkWood, placed(worldBox(1.8, 0.1, 0.5, 1), c.center.x + Math.cos(a) * 9, y + 0.45, c.center.z + Math.sin(a) * 9, Math.PI / 2 - a));
      B.add(M.blackIron, placed(worldBox(1.6, 0.4, 0.4, 1), c.center.x + Math.cos(a) * 9, y + 0.2, c.center.z + Math.sin(a) * 9, Math.PI / 2 - a));
    }

    B.flush(this.group, this.noShadow);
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
      for (const l of [-62, -34, 0, 34, 62]) {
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
    const y = c.center.y;
    const mat = this.houseMats[h.seed % 4];
    const doorFwd = new THREE.Vector3(-Math.sin(h.doorYaw), 0, -Math.cos(h.doorYaw));
    if (h.kind === 'gasometer') {
      const r = Math.min(h.w, h.d) / 2 - 0.2;
      B.add(M.rustIron, placed(new THREE.CylinderGeometry(r, r, h.h - 0.5, 24), h.x, y + (h.h - 0.5) / 2 + 0.5, h.z));
      B.add(M.verdigris, placed(new THREE.SphereGeometry(r, 24, 6, 0, Math.PI * 2, 0, 0.5), h.x, y + h.h - 0.5 - r * Math.cos(0.5), h.z));
      B.add(M.stone, placed(new THREE.CylinderGeometry(r + 0.3, r + 0.4, 0.6, 24), h.x, y + 0.3, h.z));
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        B.add(M.blackIron, placed(worldBox(0.3, h.h + 2, 0.3, 1), h.x + Math.cos(a) * (r + 0.25), y + (h.h + 2) / 2, h.z + Math.sin(a) * (r + 0.25)));
      }
      for (const yy of [h.h * 0.45, h.h + 1.9]) B.add(M.blackIron, placed(new THREE.TorusGeometry(r + 0.25, 0.1, 4, 24).rotateX(Math.PI / 2), h.x, y + yy, h.z));
      // guérite de l'entrée
      const g = new THREE.Vector3(h.door.x, y, h.door.z).addScaledVector(doorFwd, -0.6);
      B.add(mat, placed(worldBox(2.2, 2.8, 1.4, 13), g.x, y + 1.4, g.z, h.doorYaw));
    } else {
      B.add(mat, placed(worldBox(h.w, h.h, h.d, 13), h.x, y + h.h / 2, h.z));
      B.add(M.stone, placed(worldBox(h.w + 0.3, 0.9, h.d + 0.3, 2), h.x, y + 0.45, h.z));
      B.add(M.copper, placed(worldBox(h.w + 0.5, 0.35, h.d + 0.5, 2), h.x, y + h.h + 0.17, h.z));
      if (h.kind === 'factory') {
        // toit en sheds, vitrages côté nord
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
        const tall = h.kind === 'chapel' ? 7 : h.kind === 'warehouse' ? 1.8 : 2.8;
        const roof = new THREE.CylinderGeometry(h.kind === 'chapel' ? 0 : Math.max(h.w, h.d) * 0.3, Math.max(h.w, h.d) * 0.74, tall, 4, 1);
        roof.rotateY(Math.PI / 4);
        roof.scale(h.w / Math.max(h.w, h.d), 1, h.d / Math.max(h.w, h.d));
        const rm = h.kind === 'chapel' || h.kind === 'office' || h.seed % 3 === 0 ? M.verdigris : h.seed % 3 === 1 ? M.roofSlate : M.copper;
        B.add(rm, placed(roof, h.x, y + h.h + 0.35 + tall / 2, h.z));
        if (h.kind !== 'chapel') {
          // cheminées de brique coiffées de cuivre
          for (const sx of h.seed % 2 ? [-1, 1] : [1]) {
            const cx = h.x + sx * h.w * 0.28, cz = h.z - h.d * 0.22;
            B.add(M.brick, placed(worldBox(0.8, 3.4, 0.8, 1), cx, y + h.h + 1.7, cz));
            B.add(M.copper, placed(new THREE.CylinderGeometry(0.12, 0.16, 0.7, 6), cx, y + h.h + 3.7, cz));
          }
        }
      }
      // conduites de cuivre sur la façade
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
    // porte et auvent
    const dp = new THREE.Vector3(h.door.x, 0, h.door.z).addScaledVector(doorFwd, -0.28);
    const big = h.kind === 'warehouse' || h.kind === 'factory';
    B.add(M.darkWood, placed(worldBox(big ? 2.6 : 1.3, big ? 3 : 2.3, 0.12, 1), dp.x, y + (big ? 1.5 : 1.15), dp.z, h.doorYaw));
    B.add(M.brass, placed(worldBox(big ? 2.9 : 1.6, 0.12, 0.2, 1), dp.x, y + (big ? 3.05 : 2.35), dp.z, h.doorYaw));
    if (h.kind !== 'gasometer') {
      const aw = dp.clone().addScaledVector(doorFwd, 0.45);
      B.add(M.copper, placed(worldBox(big ? 3.4 : 2.0, 0.08, 0.9, 1), aw.x, y + (big ? 3.4 : 2.75), aw.z, h.doorYaw));
    }
    const sign = signFor(h.kind);
    if (sign) {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.6), new THREE.MeshStandardMaterial({ map: plaqueTexture(sign, '#8a5a2a', '#1d1408'), metalness: 0.5, roughness: 0.5 }));
      s.position.set(h.door.x, y + (big ? 4.0 : 3.25), h.door.z);
      s.position.addScaledVector(doorFwd, -0.22);
      s.rotation.y = h.doorYaw + Math.PI;
      this.group.add(s);
    }
    void rng;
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
    this.group.add(mesh(placed(vault, vc.x, vc.y, vc.z, P.yaw), this.roofCopperDS));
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
      this.group.add(s);
    }
    B.add(M.rustIron, pbox(H.depth - 0.35, H.depth - 0.15, -8.4, 8.4, colH + 0.7, colH + 2.5));
    B.add(M.rustIron, pbox(0.15, 0.35, -8.4, 8.4, colH + 0.7, colH + 2.5));

    // comptoirs
    const counter = (l: number, label: string, hint: string, stall: number) => {
      B.add(M.darkWood, pbox(2.1, 3.1, l - 4, l + 4, 0, 1.0));
      B.add(M.brass, pbox(2.05, 3.15, l - 4.05, l + 4.05, 1.0, 1.1, 1));
      B.add(M.darkWood, pbox(0.9, 1.1, l - 5, l + 5, 0, 4));
      B.add(M.copper, pbox(0.85, 1.15, l - 5.1, l + 5.1, 4, 4.25));
      // enseigne de la société
      const sg = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 2.24), new THREE.MeshStandardMaterial({ map: plaque2Texture(label, hint), metalness: 0.5, roughness: 0.45 }));
      sg.position.copy(pt(1.16, l, 5.4)); sg.rotation.y = P.yaw + Math.PI;
      this.group.add(sg);
      B.add(M.blackIron, pbox(1.0, 1.1, l - 3.3, l - 3.1, 4.2, 6.6, 1), pbox(1.0, 1.1, l + 3.1, l + 3.3, 4.2, 6.6, 1));
      // tableau des offres
      const tc = textCanvas(512, 296);
      const board = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 2.43), new THREE.MeshStandardMaterial({ map: tc.texture, roughness: 0.9 }));
      board.position.copy(pt(1.17, l, 2.45)); board.rotation.y = P.yaw + Math.PI;
      this.group.add(board);
      B.add(M.brass, pbox(1.1, 1.13, l - 2.2, l + 2.2, 1.18, 3.72, 1));
      this.boards.push({ cityId: c.id, stall, ctx: tc.ctx, tex: tc.texture, last: '' });
      // suspension
      const lamp = pt(4.8, l, 5.2);
      B.add(M.blackIron, placed(new THREE.CylinderGeometry(0.02, 0.02, 2.2, 4), lamp.x, y + 6.4, lamp.z));
      B.add(M.copper, placed(new THREE.ConeGeometry(0.55, 0.4, 10, 1, true), lamp.x, y + 5.3, lamp.z));
      B.add(this.bulbs, placed(new THREE.SphereGeometry(0.16, 8, 6), lamp.x, y + 5.05, lamp.z));
      this.lampPositions.push(lamp.setY(y + 5));
    };
    H.stalls.forEach((s, k) => counter(lat(s.counter), s.company, s.trade, k));
    counter(lat(H.reception), 'RÉCEPTION', 'Livraisons — paiement comptant', -1);

    // marquage des emplacements de caisses
    const paint: THREE.BufferGeometry[] = [];
    for (const s of H.slots) {
      const g = new THREE.PlaneGeometry(1.5, 1.5).rotateX(-Math.PI / 2);
      paint.push(placed(g, s.pos.x, y + 0.02, s.pos.z, s.yaw));
    }
    if (paint.length) this.group.add(mesh(merge(paint), this.paint, false));
  }

  private facility(id: string, obj: THREE.Object3D, pos: { x: number; y: number; z: number }, yaw: number, cityY: number) {
    obj.position.set(pos.x, cityY, pos.z);
    obj.rotation.y = yaw;
    this.group.add(obj);
    this.interactables.set(id, obj);
  }

  update(hours: number, night: number) {
    const lit = night > 0.35 ? 1 : 0;
    for (const m of this.windowMats) m.emissiveIntensity = lit * 1.6;
    this.bulbs.emissiveIntensity = 0.15 + lit * 4;
    const h = hours % 12, min = (hours % 1) * 60;
    for (const c of this.clocks) {
      c.hour.rotation.z = -(h / 12) * Math.PI * 2;
      c.minute.rotation.z = -(min / 60) * Math.PI * 2;
    }
  }
}

function signFor(kind: string): string | null {
  return kind === 'tavern' ? 'TAVERNE' : kind === 'office' ? 'COMPTOIR' : kind === 'warehouse' ? 'ENTREPÔT'
    : kind === 'chapel' ? 'CHAPELLE' : kind === 'factory' ? 'MANUFACTURE' : kind === 'gasometer' ? 'USINE À GAZ' : null;
}

function ruinGeosOf(t: TowerDef): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const bottom = Math.max(t.bottom, -60);
  const h = t.top - bottom;
  out.push(placed(worldBox(t.w, h, t.d, 18), t.x, bottom + h / 2, t.z));
  const rng = new Rng(t.seed);
  for (let k = 0; k < 3; k++) {
    const bw = rng.range(2, t.w * 0.4), bd = rng.range(2, t.d * 0.4), bh = rng.range(1, 6);
    out.push(placed(worldBox(bw, bh, bd, 6), t.x + rng.range(-t.w / 3, t.w / 3), t.top + bh / 2, t.z + rng.range(-t.d / 3, t.d / 3)));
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
