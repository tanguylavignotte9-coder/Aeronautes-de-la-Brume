import * as THREE from 'three';
import type { ShipState, FaultKind } from '../../shared/sim/state';
import { SHIP, FAULT_SPOTS, GREASE_SPOT, type ShipControlKind } from '../../shared/sim/shipLayout';
import { shipMats } from './materials';
import { mesh } from './geo';
import { pipe as tube } from './ShipExterior';
import { itemMesh } from './ItemModels';

const LY = SHIP.lowerDeckY;
const V = (p: { x: number; y: number; z: number }) => new THREE.Vector3(p.x, p.y, p.z);

/** Petit tableau peint (paysage de brume, phare, dirigeable). */
function paintingTexture(seed: number): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 128; c.height = 96;
  const g = c.getContext('2d')!;
  const r = (k: number) => { const x = Math.sin(seed * 91.7 + k * 12.9898) * 43758.5453; return x - Math.floor(x); };
  const sky = g.createLinearGradient(0, 0, 0, 96);
  const hues = [['#d8a868', '#6a7a8a'], ['#8aa0b8', '#d8c8a8'], ['#c87850', '#40485a']][seed % 3];
  sky.addColorStop(0, hues[1]); sky.addColorStop(1, hues[0]);
  g.fillStyle = sky; g.fillRect(0, 0, 128, 96);
  g.fillStyle = 'rgba(240,235,220,0.55)';
  for (let i = 0; i < 4; i++) { g.beginPath(); g.ellipse(r(i) * 128, 60 + r(i + 9) * 30, 50, 8, 0, 0, 7); g.fill(); }
  g.fillStyle = '#2a2a30';
  for (let i = 0; i < 3; i++) { const x = 15 + r(i + 3) * 100, w = 6 + r(i + 5) * 10, h = 25 + r(i + 7) * 40; g.fillRect(x, 80 - h, w, h + 16); }
  if (seed % 2) { g.fillStyle = '#5a3a2a'; g.beginPath(); g.ellipse(80, 28, 18, 7, 0, 0, 7); g.fill(); g.fillRect(76, 34, 8, 4); }
  else { g.fillStyle = '#ffe0a0'; g.beginPath(); g.arc(30, 30, 4, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/**
 * Confort de bord (quartiers) et signes visibles des pannes. Tout ce qui bouge est mis à jour
 * dans update(). Les objets interactifs sont accrochés aux groupes des commandes (surbrillance).
 */
export class ShipComfort {
  readonly faultObjs = new Map<FaultKind | 'grease', THREE.Object3D>();
  private stoveGlow: THREE.MeshStandardMaterial;
  private kettleSteam = new THREE.Vector3(-2.3, LY + 1.25, 0.9);
  private disc: THREE.Object3D;
  private lantern = new THREE.Group();
  private bearingMat: THREE.MeshStandardMaterial;
  private fuseMat: THREE.MeshStandardMaterial;
  private cat = new THREE.Group();
  private catTail = new THREE.Object3D();
  private catHead = new THREE.Object3D();
  private catState = { from: new THREE.Vector3(-0.4, LY, -2.6), to: new THREE.Vector3(-0.4, LY, -2.6), t: 1, dur: 1, wait: 6, curled: true };
  private stoveLight = new THREE.PointLight(0xff8a40, 0, 4, 1.6);
  private swing = 0;
  private swingV = 0;
  /** Le chat ronronne (distance caméra, m). */
  catDist = 99;
  catPos = new THREE.Vector3();

  constructor(g: THREE.Group, controls: Map<ShipControlKind, THREE.Object3D>, isPlayer: boolean) {
    const M = shipMats();
    const at = (kind: ShipControlKind) => controls.get(kind)!;
    // ---------- pannes (tous les navires du joueur) ----------
    // raccord de vapeur au-dessus du réservoir détendu : un joint qui fuit
    const union = new THREE.Group();
    const pipe = mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.6, 8), M.copper, false); pipe.rotation.z = Math.PI / 2; union.add(pipe);
    const flange = mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 10), M.brass, false); flange.rotation.z = Math.PI / 2; union.add(flange);
    union.position.copy(V(FAULT_SPOTS.leak.pos)); g.add(union);
    // de la chaudière au réservoir détendu : le raccord ne finit plus dans le vide
    g.add(tube([[1.56, 1.45, 7.4], [1.72, 1.45, 7.36], [1.78, 1.45, 7.2], [1.78, 1.45, 6.62]], 0.05, M.copper));
    const leakMark = new THREE.Group();
    const crack = mesh(new THREE.TorusGeometry(0.095, 0.012, 4, 12), new THREE.MeshStandardMaterial({ color: 0x1a1410, roughness: 1 }), false); crack.rotation.y = Math.PI / 2;
    leakMark.add(crack); leakMark.position.copy(V(FAULT_SPOTS.leak.pos)); g.add(leakMark);
    this.faultObjs.set('leak', leakMark);
    // palier de la machine : chauffe au rouge ; graisseur toujours là
    this.bearingMat = new THREE.MeshStandardMaterial({ color: 0x3a3633, metalness: 0.7, roughness: 0.5, emissive: 0xc02408, emissiveIntensity: 0 });
    const bearing = new THREE.Group();
    const bh = mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.14, 12), this.bearingMat, false); bh.rotation.z = Math.PI / 2; bearing.add(bh);
    const seat = mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.04, 14), M.iron, false); seat.rotation.z = Math.PI / 2; seat.position.x = 0.04; bearing.add(seat);
    const axle = mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.2, 10), M.iron, false); axle.rotation.z = Math.PI / 2; axle.position.x = -0.02; bearing.add(axle);
    const nipple = mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.1, 6), M.brass, false); nipple.position.y = 0.16; bearing.add(nipple);
    const cup = mesh(new THREE.SphereGeometry(0.03, 8, 6), M.brass, false); cup.position.y = 0.22; bearing.add(cup);
    bearing.position.copy(V(GREASE_SPOT)); g.add(bearing);
    this.faultObjs.set('bearing', bearing); this.faultObjs.set('grease', bearing);
    // accroc dans la jupe de l'enveloppe, au-dessus des brûleurs
    const tear = new THREE.Group();
    const flapGeo = new THREE.PlaneGeometry(0.5, 0.42);
    const flap = new THREE.Mesh(flapGeo, new THREE.MeshStandardMaterial({ color: 0x9a8763, side: THREE.DoubleSide, roughness: 1 }));
    flap.rotation.set(-0.75, 0.15, 0.25); flap.position.set(0.12, -0.2, 0.24); tear.add(flap);
    const rip = new THREE.Shape(); [[-0.3, 0.08], [-0.12, 0.2], [0.02, 0.13], [0.2, 0.24], [0.31, 0.02], [0.16, -0.16], [0, -0.1], [-0.2, -0.2]].forEach(([x, y], k) => (k ? rip.lineTo(x, y) : rip.moveTo(x, y)));
    const hole = new THREE.Mesh(new THREE.ShapeGeometry(rip), new THREE.MeshBasicMaterial({ color: 0x0c0a08, side: THREE.DoubleSide }));
    hole.rotation.x = 0.3; hole.position.z = 0.07; tear.add(hole);
    tear.position.copy(V(FAULT_SPOTS.tear.pos)); g.add(tear);
    this.faultObjs.set('tear', tear);
    // bordé enfoncé, en abord bâbord : trou noir, planche soulevée, éclisses
    const plank = new THREE.Group();
    const gap = mesh(new THREE.BoxGeometry(0.3, 0.012, 0.95), new THREE.MeshStandardMaterial({ color: 0x0d0906, roughness: 1 }), false); gap.position.y = -0.112; plank.add(gap);
    for (const [z, a, l] of [[-0.3, 0.3, 0.5], [0.32, -0.42, 0.42]]) {
      const half = mesh(new THREE.BoxGeometry(0.2, 0.035, l), M.wood, false); half.position.set(0, -0.112 + Math.abs(Math.sin(a)) * l / 2, z); half.rotation.set(a, 0, a * 0.2); plank.add(half);
    }
    for (let i = 0; i < 6; i++) { const sp = mesh(new THREE.BoxGeometry(0.018, 0.012, 0.16), M.deck, false); sp.position.set(-0.09 + i * 0.035, -0.04 + (i % 3) * 0.025, (i % 2 ? 0.05 : -0.04)); sp.rotation.set(i % 2 ? 0.7 : -0.6, 0.3 * (i - 2.5), 0.2); plank.add(sp); }
    plank.position.copy(V(FAULT_SPOTS.plank.pos)); g.add(plank);
    this.faultObjs.set('plank', plank);
    // boîte à fusibles près du tableau électrique
    this.fuseMat = new THREE.MeshStandardMaterial({ color: 0xf0ece0, roughness: 0.5, emissive: 0x000000 });
    const fuse = new THREE.Group();
    const box = mesh(new THREE.BoxGeometry(0.08, 0.3, 0.22), M.wood, false); fuse.add(box);
    // cartouche verticale entre deux mâchoires, côté pont
    const plug = mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.13, 10), this.fuseMat, false); plug.position.x = -0.07; fuse.add(plug);
    for (const y of [-0.075, 0.075]) { const jaw = mesh(new THREE.BoxGeometry(0.07, 0.03, 0.08), M.brass, false); jaw.position.set(-0.06, y, 0); fuse.add(jaw); }
    fuse.position.set(FAULT_SPOTS.fuse.pos.x + 0.05, FAULT_SPOTS.fuse.pos.y, FAULT_SPOTS.fuse.pos.z); g.add(fuse);
    this.faultObjs.set('fuse', fuse);
    for (const k of ['leak', 'tear', 'plank'] as const) this.faultObjs.get(k)!.userData.dynamic = true;
    bearing.userData.dynamic = true; fuse.userData.dynamic = true;

    this.stoveGlow = new THREE.MeshStandardMaterial({ color: 0x2a1a10, emissive: 0xff6020, emissiveIntensity: 0 });
    this.disc = new THREE.Group();
    if (!isPlayer) return;

    // ---------- poêle et cafetière ----------
    const stove = at('stove');
    const sp = stove.position;
    const body = mesh(new THREE.CylinderGeometry(0.3, 0.33, 0.8, 14), M.blackIron); body.position.set(0, LY + 0.42 - sp.y, 0); stove.add(body);
    const top = mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.05, 14), M.iron); top.position.set(0, LY + 0.84 - sp.y, 0); stove.add(top);
    const window_ = new THREE.Mesh(new THREE.CircleGeometry(0.09, 12), this.stoveGlow); window_.position.set(0.31, LY + 0.35 - sp.y, 0); window_.rotation.y = Math.PI / 2; stove.add(window_);
    const fy = -0.52 - sp.y;
    stove.add(tube([[-0.12, LY + 0.85 - sp.y, -0.05], [-0.12, fy - 0.25, -0.05], [-0.16, fy - 0.05, -0.05], [-0.36, fy, -0.05], [-1.25, fy, -0.05]], 0.07, M.blackIron, 40, 10));
    const cowl = mesh(new THREE.CylinderGeometry(0.11, 0.08, 0.16, 12, 1, true), M.copper, false); cowl.rotation.z = Math.PI / 2; cowl.position.set(-1.28, fy, -0.05); stove.add(cowl);
    const collar = mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.03, 14).rotateZ(Math.PI / 2), M.brass, false); collar.position.set(-0.43, fy, -0.05); stove.add(collar);
    const kettle = new THREE.Group();
    const kb = mesh(new THREE.SphereGeometry(0.13, 12, 8), M.copper); kb.scale.y = 0.8; kettle.add(kb);
    const spout = mesh(new THREE.CylinderGeometry(0.015, 0.03, 0.16, 6), M.copper); spout.position.set(0.13, 0.04, 0); spout.rotation.z = -0.9; kettle.add(spout);
    const handle = mesh(new THREE.TorusGeometry(0.08, 0.012, 4, 10, Math.PI), M.blackIron); handle.position.y = 0.09; kettle.add(handle);
    kettle.position.set(0.05, LY + 0.97 - sp.y, 0.05); stove.add(kettle);
    this.kettleSteam.set(-2.3 + 0.2, LY + 1.1, 0.95);
    this.stoveLight.position.set(-1.9, LY + 0.4, 0.9); g.add(this.stoveLight);
    // panier à bûchettes
    const basket = mesh(new THREE.CylinderGeometry(0.16, 0.13, 0.22, 10, 1, true), M.cloth); basket.position.set(-2.4, LY + 0.11, 1.5); g.add(basket);
    for (let i = 0; i < 5; i++) { const log = mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.34, 6), M.wood); log.position.set(-2.4 + (i - 2) * 0.05, LY + 0.25, 1.5); log.rotation.set(0.2 * (i - 2), 0, 1.3); g.add(log); }

    // ---------- gramophone ----------
    const gram = at('gramophone');
    const gp = gram.position;
    const table = mesh(new THREE.CylinderGeometry(0.34, 0.3, 0.04, 14), M.wood); table.position.set(0, LY + 0.74 - gp.y, 0); gram.add(table);
    const leg = mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.72, 8), M.wood); leg.position.set(0, LY + 0.36 - gp.y, 0); gram.add(leg);
    const caseB = mesh(new THREE.BoxGeometry(0.34, 0.12, 0.34), M.wood); caseB.position.set(0, LY + 0.82 - gp.y, 0); gram.add(caseB);
    const platter = mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.012, 20), new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.3 }));
    this.disc.add(platter);
    const label = mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.014, 12), new THREE.MeshStandardMaterial({ color: 0xc0505a })); this.disc.add(label);
    const mark = mesh(new THREE.BoxGeometry(0.06, 0.016, 0.01), new THREE.MeshStandardMaterial({ color: 0xe8d8b0 })); mark.position.x = 0.03; this.disc.add(mark);
    this.disc.position.set(0, LY + 0.885 - gp.y, 0); gram.add(this.disc);
    const arm = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.2, 6), M.brass); arm.position.set(0.1, LY + 0.93 - gp.y, 0.08); arm.rotation.set(Math.PI / 2, 0, 0.4); gram.add(arm);
    const neck = mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.3, 8), M.brass); neck.position.set(0.12, LY + 1.02 - gp.y, 0.12); neck.rotation.x = -0.5; gram.add(neck);
    const horn = mesh(new THREE.CylinderGeometry(0.22, 0.025, 0.42, 16, 1, true), M.brass); horn.position.set(0.12, LY + 1.27 - gp.y, -0.05); horn.rotation.x = -0.9; gram.add(horn);
    // disques rangés au pied
    for (let i = 0; i < 3; i++) { const sleeve = mesh(new THREE.BoxGeometry(0.02, 0.26, 0.26), new THREE.MeshStandardMaterial({ color: [0x8a5a3a, 0x3a5a7a, 0x7a3a3a][i], roughness: 0.9 })); sleeve.position.set(gp.x - 0.42 + i * 0.03, LY + 0.13, gp.z + 0.05); sleeve.rotation.z = 0.15; g.add(sleeve); }

    // ---------- robinet et cuvette ----------
    const tap = at('tap');
    const tp = tap.position;
    const vpipe = mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.1, 6), M.copper); vpipe.position.set(-0.05, 0.4, 0); tap.add(vpipe);
    const spigot = mesh(new THREE.CylinderGeometry(0.018, 0.012, 0.16, 6), M.brass); spigot.position.set(0.06, -0.05, 0); spigot.rotation.z = Math.PI / 2 - 0.3; tap.add(spigot);
    const knob = mesh(new THREE.TorusGeometry(0.035, 0.008, 4, 8), M.brass); knob.position.set(0.0, 0.05, 0); knob.rotation.y = Math.PI / 2; tap.add(knob);
    const basin = mesh(new THREE.CylinderGeometry(0.17, 0.12, 0.1, 14, 1, true), M.iron); basin.position.set(0.13, LY + 0.82 - tp.y, 0); tap.add(basin);
    const stand = mesh(new THREE.BoxGeometry(0.34, 0.78, 0.34), M.wood); stand.position.set(0.13, LY + 0.39 - tp.y, 0); tap.add(stand);
    const mug = itemMesh('thermos'); mug.scale.setScalar(0.5); mug.position.set(0.2, LY + 0.78 - tp.y, 0.22); tap.add(mug);

    // ---------- tapis, plantes, cadres, bibliothèque, lanterne ----------
    const rug = mesh(new THREE.PlaneGeometry(1.6, 2.4), new THREE.MeshStandardMaterial({ map: rugTexture(), roughness: 1 }), false);
    rug.rotation.x = -Math.PI / 2; rug.position.set(-0.3, LY + 0.005, -2.4); g.add(rug);
    const pot = (x: number, y: number, z: number, s = 1) => {
      const p = new THREE.Group();
      const potM = mesh(new THREE.CylinderGeometry(0.1, 0.075, 0.16, 10), new THREE.MeshStandardMaterial({ color: 0x9a5a3a, roughness: 0.9 })); potM.position.y = 0.08; p.add(potM);
      const leafM = new THREE.MeshStandardMaterial({ color: 0x3a6a2a, roughness: 0.9, side: THREE.DoubleSide });
      for (let i = 0; i < 7; i++) { const leaf = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.24), leafM); leaf.position.set(Math.cos(i * 2.4) * 0.04, 0.26, Math.sin(i * 2.4) * 0.04); leaf.rotation.set(0.5 * Math.cos(i), i * 2.4, 0.5 * Math.sin(i)); p.add(leaf); }
      p.position.set(x, y, z); p.scale.setScalar(s); g.add(p);
    };
    pot(1.1, LY + 0.8, -5.95); pot(-2.55, LY, -0.3, 1.5); pot(2.55, LY, 1.6, 1.3);
    [[-2.74, LY + 1.5, -2.4, Math.PI / 2, 0], [1.0, LY + 1.5, 1.78, Math.PI, 1], [-1.2, LY + 1.55, -6.18, 0, 2], [-2.74, LY + 1.45, 1.3, Math.PI / 2, 3]].forEach(([x, y, z, ry, k]) => {
      const fr = new THREE.Group();
      const pic = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.32), new THREE.MeshStandardMaterial({ map: paintingTexture(k), roughness: 0.8 })); pic.position.z = 0.012; fr.add(pic);
      const frame = mesh(new THREE.BoxGeometry(0.5, 0.4, 0.02), M.brass, false); fr.add(frame);
      fr.position.set(x, y, z); fr.rotation.y = ry; g.add(fr);
    });
    // bibliothèque contre la cloison tribord
    const shelf = new THREE.Group();
    const part = (w: number, h: number, d: number, x: number, y: number, z: number) => { const o = mesh(new THREE.BoxGeometry(w, h, d), M.wood, h > 1); o.position.set(x, y, z); shelf.add(o); };
    part(0.03, 1.5, 0.9, 0.1, 0.75, 0); part(0.28, 1.5, 0.035, -0.02, 0.75, -0.45); part(0.28, 1.5, 0.035, -0.02, 0.75, 0.45);
    for (const y of [0.05, 0.55, 1.02, 1.49]) part(0.28, 0.035, 0.9, -0.02, y, 0);
    const bookCols = [0x6a2a1a, 0x2a4a3a, 0x3a3a6a, 0x8a6a2a, 0x5a1a2a, 0x2a2a2a];
    for (let row = 0; row < 3; row++) {
      let z = -0.42;
      while (z < 0.36) {
        const w = 0.04 + ((row * 7 + Math.round(z * 100)) % 5) * 0.01, h = 0.26 + (Math.abs(Math.round(z * 37) + row) % 4) * 0.03;
        const b = mesh(new THREE.BoxGeometry(0.22, h, w), new THREE.MeshStandardMaterial({ color: bookCols[Math.abs(Math.round(z * 50) + row) % 6], roughness: 0.85 }), false);
        b.position.set(-0.03, [0.068, 0.568, 1.038][row] + h / 2, z + w / 2); shelf.add(b);
        z += w + 0.004;
      }
    }
    shelf.position.set(2.62, LY, -0.6); g.add(shelf);
    // lanterne suspendue (se balance avec le roulis)
    const chain = mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.35, 4), M.blackIron, false); chain.position.y = -0.17; this.lantern.add(chain);
    const lan = itemMesh('lanterne'); lan.scale.setScalar(1.4); lan.position.y = -0.62; this.lantern.add(lan);
    this.lantern.position.set(-0.8, -0.32, -2.4); g.add(this.lantern);
    this.lantern.userData.dynamic = true;

    // ---------- le chat de bord ----------
    const fur = new THREE.MeshStandardMaterial({ color: 0x3a2e26, roughness: 1 });
    const bodyC = mesh(new THREE.SphereGeometry(0.13, 10, 8), fur); bodyC.scale.set(0.8, 0.75, 1.5); bodyC.position.y = 0.14; this.cat.add(bodyC);
    this.catHead.position.set(0, 0.25, -0.2);
    const head = mesh(new THREE.SphereGeometry(0.075, 10, 8), fur); this.catHead.add(head);
    for (const sx of [-1, 1]) { const ear = mesh(new THREE.ConeGeometry(0.025, 0.06, 4), fur); ear.position.set(sx * 0.04, 0.07, 0); this.catHead.add(ear); const eye = new THREE.Mesh(new THREE.SphereGeometry(0.01, 6, 4), new THREE.MeshBasicMaterial({ color: 0xc8d040 })); eye.position.set(sx * 0.028, 0.015, -0.065); this.catHead.add(eye); }
    this.cat.add(this.catHead);
    this.catTail.position.set(0, 0.17, 0.18);
    const tail = mesh(new THREE.CylinderGeometry(0.012, 0.02, 0.28, 6), fur); tail.position.y = 0.13; tail.rotation.x = 0; this.catTail.add(tail);
    this.catTail.rotation.x = 0.9; this.cat.add(this.catTail);
    for (const [x, z] of [[-0.06, -0.12], [0.06, -0.12], [-0.06, 0.12], [0.06, 0.12]]) { const lg = mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.1, 5), fur); lg.position.set(x, 0.05, z); this.cat.add(lg); }
    this.cat.position.copy(this.catState.from); g.add(this.cat);
    this.cat.userData.dynamic = true;
  }

  /** Coins où le chat aime aller (repère du navire, y = sol sous lui). */
  private static SPOTS = [
    new THREE.Vector3(-0.4, LY, -2.6),           // tapis
    new THREE.Vector3(-2.15, LY + 0.64, -5.4),   // couchette
    new THREE.Vector3(-1.7, LY, 0.9),            // devant le poêle
    new THREE.Vector3(-2.2, LY + 0.5, -3.75),    // sur le coffre
    new THREE.Vector3(1.0, LY, 0.6),             // près du gramophone
    new THREE.Vector3(0.2, LY, -4.6),            // sous le bureau
  ];

  update(s: ShipState, dt: number, camLocal: THREE.Vector3 | null, t: number) {
    const faults = s.faults ?? [];
    for (const k of ['leak', 'tear', 'plank'] as const) this.faultObjs.get(k)!.visible = faults.includes(k);
    this.bearingMat.emissiveIntensity = faults.includes('bearing') ? 0.42 + Math.sin(t * 6) * 0.14 : 0;
    this.fuseMat.color.setHex(faults.includes('fuse') ? 0x2a2622 : 0xf0ece0);
    const cf = s.comfort ?? { music: null, stove: false, coffee: 0 };
    const flick = 0.85 + Math.random() * 0.3;
    this.stoveGlow.emissiveIntensity = cf.stove ? 1.6 * flick : 0;
    this.stoveLight.intensity = cf.stove ? 1.4 * flick : 0;
    if (cf.music) this.disc.rotation.y -= dt * 8.2;
    // lanterne : pendule excité par le roulis et le lacet
    const force = -s.roll * 2 + (s.yawRate ?? 0) * 0.6;
    this.swingV += (-this.swing * 9 + force * 4) * dt;
    this.swingV *= Math.exp(-dt * 0.6);
    this.swing += this.swingV * dt;
    this.lantern.rotation.z = this.swing;
    this.lantern.rotation.x = Math.sin(t * 0.7) * 0.02 + s.pitch * -1.5;
    this.stepCat(dt, camLocal, cf.stove, t);
  }

  get steamFromKettle(): THREE.Vector3 | null { return this.kettleSteam; }

  private stepCat(dt: number, camLocal: THREE.Vector3 | null, stove: boolean, t: number) {
    if (!this.cat.parent) return;
    const c = this.catState;
    const near = camLocal ? camLocal.distanceTo(this.cat.position) : 99;
    this.catDist = near;
    this.catPos.copy(this.cat.position);
    if (c.t < 1) {
      c.t = Math.min(1, c.t + dt / c.dur);
      const p = new THREE.Vector3().lerpVectors(c.from, c.to, c.t);
      p.y += Math.sin(c.t * Math.PI) * Math.min(0.5, Math.abs(c.to.y - c.from.y) + 0.05) * (Math.abs(c.to.y - c.from.y) > 0.1 ? 1 : 0.1);
      this.cat.position.copy(p);
      this.cat.rotation.y = Math.atan2(-(c.to.x - c.from.x), -(c.to.z - c.from.z));
      this.cat.scale.set(1, 1, 1);
      this.catTail.rotation.x = 0.5 + Math.sin(t * 6) * 0.15;
      return;
    }
    // au repos : roulé en boule, la queue bat doucement ; il lève la tête quand on approche
    this.cat.scale.set(1.1, c.curled ? 0.75 : 1, c.curled ? 0.8 : 1);
    this.catTail.rotation.x = 1.3 + Math.sin(t * 1.3) * 0.2;
    this.catHead.rotation.x = near < 1.6 ? -0.3 : c.curled ? 0.5 : 0;
    c.wait -= dt;
    if (c.wait > 0 || near < 1.2) return;
    const spots = ShipComfort.SPOTS;
    let next = spots[Math.floor(Math.random() * spots.length)];
    if (stove && Math.random() < 0.5) next = spots[2];
    if (next.distanceTo(c.to) < 0.1) { c.wait = 5; return; }
    c.from = c.to.clone(); c.to = next.clone(); c.t = 0;
    c.dur = c.from.distanceTo(c.to) / 0.45 + 0.4;
    c.wait = 20 + Math.random() * 40;
    c.curled = Math.random() < 0.7;
  }
}

function rugTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 128; c.height = 192;
  const g = c.getContext('2d')!;
  g.fillStyle = '#6a1e1a'; g.fillRect(0, 0, 128, 192);
  g.strokeStyle = '#c89a4a'; g.lineWidth = 6; g.strokeRect(8, 8, 112, 176);
  g.strokeStyle = '#1e2a4a'; g.lineWidth = 4; g.strokeRect(18, 18, 92, 156);
  g.fillStyle = '#c89a4a';
  for (let i = 0; i < 5; i++) { g.save(); g.translate(64, 40 + i * 28); g.rotate(Math.PI / 4); g.fillRect(-8, -8, 16, 16); g.restore(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
