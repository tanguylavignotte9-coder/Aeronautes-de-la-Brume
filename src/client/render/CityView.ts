import * as THREE from 'three';
import type { WorldDef, CityDef, TowerDef } from '../../shared/sim/worldGen';
import { rightOf } from '../../shared/math';
import { mats } from './materials';
import { worldBox, placed, merge, mesh } from './geo';
import { facadeTextures, plaqueTexture, clockTexture, textCanvas, plaque2Texture } from './textures';
import { Rng } from '../../shared/rng';

/** Géométrie statique des villes et des ruines. */
export class CityView {
  readonly group = new THREE.Group();
  private windowMats: THREE.MeshStandardMaterial[] = [];
  private bulbs: THREE.MeshStandardMaterial;
  lampPositions: THREE.Vector3[] = [];
  /** Objets interactifs, par identifiant de focus. */
  interactables = new Map<string, THREE.Object3D>();
  boards: { cityId: string; pier: number; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; last: string }[] = [];
  private clocks: { hour: THREE.Object3D; minute: THREE.Object3D }[] = [];

  constructor(def: WorldDef) {
    const M = mats();
    this.bulbs = new THREE.MeshStandardMaterial({ color: 0x6b5f4a, emissive: 0xffb060, emissiveIntensity: 0 });
    const towerMats = [0, 1, 2].map((k) => {
      const t = facadeTextures(100 + k, ['#5d5449', '#4c4a46', '#5a4636'][k], 0.08);
      const m = new THREE.MeshStandardMaterial({ map: t.map, emissiveMap: t.emissive, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.9 });
      this.windowMats.push(m);
      return m;
    });
    const ruinMat = new THREE.MeshStandardMaterial({ map: facadeTextures(200, '#3f3d38', 0).map, roughness: 1 });
    const houseMats = [0, 1, 2, 3].map((k) => {
      const t = facadeTextures(300 + k, ['#7a5b45', '#6b6152', '#80634a', '#5f584f'][k], 0.35);
      const m = new THREE.MeshStandardMaterial({ map: t.map, emissiveMap: t.emissive, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.85 });
      this.windowMats.push(m);
      return m;
    });

    // ruines englouties
    const ruinGeos: THREE.BufferGeometry[] = [];
    for (const r of def.ruins) ruinGeos.push(...towerGeos(r, true));
    if (ruinGeos.length) this.group.add(mesh(merge(ruinGeos), ruinMat, false));

    for (const c of def.cities) this.buildCity(c, towerMats, houseMats);
  }

  private buildCity(c: CityDef, towerMats: THREE.Material[], houseMats: THREE.Material[]) {
    const M = mats();
    const y = c.center.y;
    const rng = new Rng(c.center.x * 7 + c.center.z);
    // tours porteuses et flèches
    const byMat: THREE.BufferGeometry[][] = [[], [], []];
    for (const t of c.towers) byMat[t.seed % 3].push(...towerGeos(t, false));
    byMat.forEach((g, i) => g.length && this.group.add(mesh(merge(g), towerMats[i])));
    // dalle de la ville
    const slab = mesh(worldBox(c.half * 2, 3, c.half * 2, 3), M.deck);
    slab.position.set(c.center.x, y - 1.5, c.center.z);
    this.group.add(slab);
    // poutrelles sous la dalle
    const girders: THREE.BufferGeometry[] = [];
    for (let k = -c.half; k <= c.half; k += 6) {
      girders.push(placed(worldBox(0.5, 1.2, c.half * 2), c.center.x + k, y - 3.6, c.center.z));
      girders.push(placed(worldBox(c.half * 2, 1.2, 0.5), c.center.x, y - 3.6, c.center.z + k));
    }
    this.group.add(mesh(merge(girders), M.iron, false));
    // pavés de la place
    const plaza = mesh(worldBox(c.cell * 3, 0.05, c.cell * 3, 2), M.stone, false);
    plaza.position.set(c.center.x, y + 0.025, c.center.z);
    this.group.add(plaza);

    // maisons
    const houseGeos: THREE.BufferGeometry[][] = [[], [], [], []];
    const roofSlate: THREE.BufferGeometry[] = [], roofCopper: THREE.BufferGeometry[] = [], doors: THREE.BufferGeometry[] = [], chimneys: THREE.BufferGeometry[] = [];
    for (const h of c.houses) {
      houseGeos[h.seed % 4].push(placed(worldBox(h.w, h.h, h.d, 13), h.x, y + h.h / 2, h.z));
      const roof = new THREE.CylinderGeometry(0, Math.max(h.w, h.d) * 0.75, h.kind === 'chapel' ? 6 : 2.6, 4, 1);
      roof.rotateY(Math.PI / 4);
      roof.scale(h.w / Math.max(h.w, h.d), 1, h.d / Math.max(h.w, h.d));
      (h.kind === 'chapel' || h.kind === 'office' ? roofCopper : roofSlate).push(placed(roof, h.x, y + h.h + (h.kind === 'chapel' ? 3 : 1.3), h.z));
      const door = worldBox(1.3, 2.3, 0.15, 1);
      doors.push(placed(door, h.door.x - (h.door.x - h.x) * 0.06, y + 1.15, h.door.z - (h.door.z - h.z) * 0.06, h.doorYaw));
      if (h.kind !== 'chapel') chimneys.push(placed(worldBox(0.7, 2.2, 0.7, 1), h.x + h.w * 0.25, y + h.h + 1.2, h.z - h.d * 0.2));
      // enseignes
      const sign = signFor(h.kind);
      if (sign) {
        const s = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.55), new THREE.MeshStandardMaterial({ map: plaqueTexture(sign, '#3b2a18', '#e0c080'), roughness: 0.7 }));
        s.position.set(h.door.x, y + 2.9, h.door.z);
        s.rotation.y = h.doorYaw + Math.PI;
        const fwd = new THREE.Vector3(-Math.sin(h.doorYaw), 0, -Math.cos(h.doorYaw));
        s.position.addScaledVector(fwd, 0.05);
        this.group.add(s);
      }
    }
    houseGeos.forEach((g, i) => g.length && this.group.add(mesh(merge(g), houseMats[i])));
    this.group.add(mesh(merge(roofSlate), M.roofSlate));
    if (roofCopper.length) this.group.add(mesh(merge(roofCopper), M.roofCopper));
    this.group.add(mesh(merge(doors), M.darkWood, false));
    this.group.add(mesh(merge(chimneys), M.brick));

    // horloge de la tour
    if (c.hasClock) {
      const tower = c.towers[c.towers.length - 1];
      for (let k = 0; k < 4; k++) {
        const face = new THREE.Group();
        const disc = new THREE.Mesh(new THREE.CircleGeometry(1.6, 32), new THREE.MeshStandardMaterial({ map: clockTexture(), emissive: 0xffd8a0, emissiveIntensity: 0 }));
        this.windowMats.push(disc.material as THREE.MeshStandardMaterial);
        face.add(disc);
        const hour = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.9, 0.04), M.blackIron); hour.geometry.translate(0, 0.45, 0.03);
        const minute = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.35, 0.04), M.blackIron); minute.geometry.translate(0, 0.67, 0.05);
        const hp = new THREE.Group(); hp.add(hour); const mp = new THREE.Group(); mp.add(minute);
        face.add(hp, mp);
        this.clocks.push({ hour: hp, minute: mp });
        face.rotation.y = (k * Math.PI) / 2;
        const off = new THREE.Vector3(0, 0, tower.w / 2 + 0.02).applyAxisAngle(new THREE.Vector3(0, 1, 0), (k * Math.PI) / 2);
        face.position.set(tower.x + off.x, tower.top - 3, tower.z + off.z);
        this.group.add(face);
      }
    }

    // pontons
    const pierGeos: THREE.BufferGeometry[] = [], rails: THREE.BufferGeometry[] = [], posts: THREE.BufferGeometry[] = [];
    c.piers.forEach((p, pi) => {
      const mid = p.root;
      const cx = mid.x + p.dir.x * p.length / 2, cz = mid.z + p.dir.z * p.length / 2;
      pierGeos.push(placed(worldBox(p.width, 0.5, p.length, 3), cx, y - 0.25, cz, p.yaw));
      const r = rightOf(p.yaw);
      rails.push(placed(worldBox(0.08, 0.08, p.length, 1), cx - r.x * (p.width / 2 - 0.05), y + 1.05, cz - r.z * (p.width / 2 - 0.05), p.yaw));
      for (let a = 0; a <= p.length; a += 4) {
        posts.push(placed(worldBox(0.1, 1.1, 0.1, 1), p.root.x + p.dir.x * a - r.x * (p.width / 2 - 0.05), y + 0.55, p.root.z + p.dir.z * a - r.z * (p.width / 2 - 0.05)));
        // bollards côté mouillage
        posts.push(placed(new THREE.CylinderGeometry(0.15, 0.18, 0.6, 8), p.root.x + p.dir.x * a + r.x * (p.width / 2 - 0.2), y + 0.3, p.root.z + p.dir.z * a + r.z * (p.width / 2 - 0.2)));
      }
      // jambes de force sous le ponton
      for (let a = 4; a <= p.length; a += 8) {
        const g = worldBox(0.3, 8, 0.3, 1);
        g.rotateX(0.6);
        pierGeos.push(placed(g, p.root.x + p.dir.x * (a - 2.4), y - 3.5, p.root.z + p.dir.z * (a - 2.4), p.yaw));
      }
      const end = { x: p.root.x + p.dir.x * (p.length - 0.05), z: p.root.z + p.dir.z * (p.length - 0.05) };
      rails.push(placed(worldBox(p.width, 0.08, 0.08, 1), end.x, y + 1.05, end.z, p.yaw));

      // installations
      this.facility(`pier:${c.id}:${pi}:coal`, chute(), p.coalChute, p.yaw, y);
      this.facility(`pier:${c.id}:${pi}:water`, pipeStand(0x3d5a63, 'EAU', 'Eau et lest (payant)'), p.waterPipe, p.yaw, y);
      this.facility(`pier:${c.id}:${pi}:gas`, pipeStand(0x8a7a30, 'GAZ', 'Bouteilles des brûleurs'), p.gasPump, p.yaw, y);
      // tableau des affrètements
      const board = new THREE.Group();
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.2, 0.08), M.darkWood);
      const tc = textCanvas(512, 384);
      const paper = new THREE.Mesh(new THREE.PlaneGeometry(1.45, 1.05), new THREE.MeshStandardMaterial({ map: tc.texture, roughness: 0.9 }));
      paper.position.z = 0.045;
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.4, 0.1), M.darkWood); leg.position.y = -1.2;
      board.add(frame, paper, leg);
      board.position.set(p.board.x, p.board.y, p.board.z);
      board.rotation.y = p.boardYaw;
      this.group.add(board);
      this.interactables.set(`pier:${c.id}:${pi}:board`, board);
      this.boards.push({ cityId: c.id, pier: pi, ctx: tc.ctx, tex: tc.texture, last: '' });
      // panneau du nom de la ville
      const sign = new THREE.Group();
      const signMat = new THREE.MeshStandardMaterial({ map: plaqueTexture(c.name.toUpperCase(), '#2e2418', '#d8b060'), roughness: 0.6 });
      for (const face of [0, Math.PI]) {
        const pl = new THREE.Mesh(new THREE.PlaneGeometry(4, 0.8), signMat);
        pl.rotation.y = face; pl.position.z = face ? -0.02 : 0.02;
        sign.add(pl);
      }
      sign.position.set(p.root.x + p.dir.x * 1, y + 3.4, p.root.z + p.dir.z * 1);
      sign.rotation.y = p.yaw;
      this.group.add(sign);
      const arch = worldBox(0.25, 3.6, 0.25, 1);
      posts.push(placed(arch.clone(), sign.position.x + r.x * 2.1, y + 1.8, sign.position.z + r.z * 2.1));
      posts.push(placed(arch, sign.position.x - r.x * 2.1, y + 1.8, sign.position.z - r.z * 2.1));
    });
    this.group.add(mesh(merge(pierGeos), M.deck));
    this.group.add(mesh(merge(rails), M.iron, false));
    this.group.add(mesh(merge(posts), M.iron, false));

    // garde-corps du pourtour
    const edge: THREE.BufferGeometry[] = [];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      for (let k = -c.half; k < c.half; k += 3) {
        const along = k + 1.5;
        const px = c.center.x + dx * c.half + (dz !== 0 ? along : 0);
        const pz = c.center.z + dz * c.half + (dx !== 0 ? along : 0);
        const nearPier = c.piers.some((p) => Math.abs(p.dir.x - dx) < 0.01 && Math.abs(p.dir.z - dz) < 0.01 && Math.hypot(p.root.x - px, p.root.z - pz) < 2.6);
        if (nearPier) continue;
        edge.push(placed(worldBox(dz !== 0 ? 3 : 0.08, 0.08, dx !== 0 ? 3 : 0.08, 1), px, y + 1.05, pz));
        edge.push(placed(worldBox(0.1, 1.1, 0.1, 1), px, y + 0.55, pz));
      }
    }
    this.group.add(mesh(merge(edge), M.iron, false));

    // réverbères
    const lampGeo: THREE.BufferGeometry[] = [];
    const bulbGeo: THREE.BufferGeometry[] = [];
    for (const l of c.lamps) {
      lampGeo.push(placed(new THREE.CylinderGeometry(0.06, 0.09, 3.2, 6), l.x, y + 1.6, l.z));
      lampGeo.push(placed(new THREE.CylinderGeometry(0.22, 0.12, 0.25, 6), l.x, y + 3.45, l.z));
      bulbGeo.push(placed(new THREE.SphereGeometry(0.16, 8, 6), l.x, y + 3.25, l.z));
      this.lampPositions.push(new THREE.Vector3(l.x, y + 3.2, l.z));
    }
    this.group.add(mesh(merge(lampGeo), M.blackIron, false));
    this.group.add(mesh(merge(bulbGeo), this.bulbs, false));

    // fontaine, bancs, caisses décoratives
    const deco: THREE.BufferGeometry[] = [];
    deco.push(placed(new THREE.CylinderGeometry(2.2, 2.4, 0.6, 16), c.center.x, y + 0.3, c.center.z + 6));
    deco.push(placed(new THREE.CylinderGeometry(0.3, 0.4, 2.2, 8), c.center.x, y + 1.1, c.center.z + 6));
    for (let k = 0; k < 6; k++) {
      const a = rng.range(0, Math.PI * 2);
      deco.push(placed(worldBox(1.8, 0.45, 0.5, 1), c.center.x + Math.cos(a) * 9, y + 0.45, c.center.z + Math.sin(a) * 9, a));
    }
    this.group.add(mesh(merge(deco), M.stone));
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
    this.bulbs.emissiveIntensity = lit * 4;
    const h = hours % 12, min = (hours % 1) * 60;
    for (const c of this.clocks) {
      c.hour.rotation.z = -(h / 12) * Math.PI * 2;
      c.minute.rotation.z = -(min / 60) * Math.PI * 2;
    }
  }
}

function signFor(kind: string): string | null {
  return kind === 'tavern' ? 'TAVERNE' : kind === 'office' ? 'COMPTOIR' : kind === 'warehouse' ? 'ENTREPÔT' : kind === 'chapel' ? 'CHAPELLE' : null;
}

function towerGeos(t: TowerDef, ruined: boolean): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const bottom = Math.max(t.bottom, -60);
  const h = t.top - bottom;
  out.push(placed(worldBox(t.w, h, t.d, 18), t.x, bottom + h / 2, t.z));
  if (ruined) {
    // silhouette déchiquetée
    const rng = new Rng(t.seed);
    for (let k = 0; k < 3; k++) {
      const bw = rng.range(2, t.w * 0.4), bd = rng.range(2, t.d * 0.4), bh = rng.range(1, 6);
      out.push(placed(worldBox(bw, bh, bd, 6), t.x + rng.range(-t.w / 3, t.w / 3), t.top + bh / 2, t.z + rng.range(-t.d / 3, t.d / 3)));
    }
  } else {
    // corniches
    for (let yy = t.top - 8; yy > bottom; yy -= 16) out.push(placed(worldBox(t.w + 0.8, 0.6, t.d + 0.8, 6), t.x, yy, t.z));
    if (t.bottom > 0) out.push(placed(new THREE.ConeGeometry(Math.max(t.w, t.d) * 0.75, 6, 4).rotateY(Math.PI / 4), t.x, t.top + 3, t.z));
  }
  return out;
}

function chute(): THREE.Object3D {
  const M = mats();
  const g = new THREE.Group();
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, 3.5, 0.5), M.iron); post.position.y = 1.75;
  const hopper = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.35, 1.2, 8), M.iron); hopper.position.y = 3.9;
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 2.2, 8), M.iron); spout.rotation.z = Math.PI / 3; spout.position.set(0.9, 2.9, 0);
  const coal = new THREE.Mesh(new THREE.SphereGeometry(0.75, 8, 6), M.coal); coal.scale.y = 0.4; coal.position.y = 4.4;
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.25), new THREE.MeshStandardMaterial({ map: plaque2Texture('CHARBON', 'Remplir la soute (payant)'), metalness: 0.6, roughness: 0.4 }));
  plate.position.set(0, 1.2, 0.26);
  g.add(post, hopper, spout, coal, plate);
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
