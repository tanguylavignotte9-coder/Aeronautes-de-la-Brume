import * as THREE from 'three';
import type { CityDef } from '../../shared/sim/worldGen';
import { YARD, yardPoint, PIER_LENGTH } from '../../shared/sim/worldGen';
import { ITEMS, SHOPS, type ItemId } from '../../shared/sim/items';
import { rightOf } from '../../shared/math';
import { mats } from './materials';
import { worldBox, placed } from './geo';
import { plaque2Texture } from './textures';
import { itemMesh } from './ItemModels';
import { Rng } from '../../shared/rng';

type V = THREE.Vector3;
export interface ExtrasCtx {
  c: CityDef;
  add: (m: THREE.Material, ...g: THREE.BufferGeometry[]) => void;
  pt: (a: number, l: number, yy?: number) => V;
  pbox: (a0: number, a1: number, l0: number, l1: number, y0: number, y1: number, scale?: number) => THREE.BufferGeometry;
  cg: THREE.Group;
  interactables: Map<string, THREE.Object3D>;
  bulbs: THREE.Material;
  lamp: (p: V, poolR: number) => void;
  board: (kind: 'drydock', w: number, h: number) => { ctx: CanvasRenderingContext2D; texture: THREE.CanvasTexture };
}

const awningMats = new Map<string, THREE.MeshStandardMaterial>();
function awningMat(a: string, b: string) {
  const k = a + b;
  let m = awningMats.get(k);
  if (!m) {
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 8;
    const g = cv.getContext('2d')!;
    for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? a : b; g.fillRect(i * 8, 0, 8, 8); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    m = new THREE.MeshStandardMaterial({ map: t, roughness: 1, side: THREE.DoubleSide });
    awningMats.set(k, m);
  }
  return m;
}

const tagCache = new Map<string, THREE.MeshStandardMaterial>();
function priceTag(id: ItemId): THREE.MeshStandardMaterial {
  let m = tagCache.get(id);
  if (!m) {
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 64;
    const g = cv.getContext('2d')!;
    g.fillStyle = '#efe4c8'; g.fillRect(0, 0, 128, 64);
    g.strokeStyle = '#5a3a1a'; g.lineWidth = 3; g.strokeRect(2, 2, 124, 60);
    g.fillStyle = '#24160a'; g.textAlign = 'center';
    g.font = 'bold 30px Georgia'; g.fillText(`${ITEMS[id].price} c.`, 64, 30);
    g.font = 'italic 13px Georgia'; g.fillText(ITEMS[id].name.slice(0, 18), 64, 52);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 });
    tagCache.set(id, m);
  }
  return m;
}

const STYLE: Record<string, { awn: [string, string]; goods: number[] }> = {
  epicerie: { awn: ['#8a2a20', '#e8dcc0'], goods: [0xc08a48, 0x7aa6b8, 0xb83a2a, 0x8a8a7a, 0x5a7a3a] },
  chandlerie: { awn: ['#2a4a6a', '#e0d8c0'], goods: [0x2a2a2a, 0xe0d4b0, 0x7a6a5a, 0xb08a30, 0x4a3a2a] },
  quincaillerie: { awn: ['#2a5a3a', '#e8d8b0'], goods: [0x8a8a90, 0xc89040, 0x1a1a1a, 0xb58a3c, 0x6a4a30] },
};

/** Échoppes du quai, fontaine publique, chantier de la cale sèche. */
export function buildCityExtras(x: ExtrasCtx) {
  const { c, add, pt, pbox, cg } = x;
  const M = mats();
  const y = c.center.y;
  const P = c.port;
  const rng = new Rng(Math.round(c.center.x * 3 + c.center.z * 5));
  const faceOut = P.yaw + Math.PI;

  // ---------------- échoppes ----------------
  c.shops.forEach((sh, si) => {
    const L = sh.l, st = STYLE[sh.kind];
    // fond, côtés, toit en appentis, comptoir
    add(M.darkWood, pbox(0.9, 1.1, L - 3.6, L + 3.6, 0, 3.2));
    for (const sd of [-1, 1]) { add(M.darkWood, pbox(1, 5.2, L + sd * 3.6 - 0.08, L + sd * 3.6 + 0.08, 0, 3.2)); add(M.darkWood, pbox(5.2, 7.2, L + sd * 3.6 - 0.08, L + sd * 3.6 + 0.08, 2.4, 3.2)); }
    add(M.darkWood, pbox(6.2, 6.9, L - 3.5, L + 3.5, 0, 0.98));
    add(M.brass, pbox(6.15, 6.95, L - 3.55, L + 3.55, 0.98, 1.05, 1));
    add(M.roofSlate, pbox(0.8, 7.2, L - 3.8, L + 3.8, 3.2, 3.35));
    // auvent rayé qui déborde au-dessus des clients
    {
      const geo = new THREE.PlaneGeometry(7.6, 2.4, 1, 1);
      const uv = geo.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 5, uv.getY(i));
      geo.rotateX(-Math.PI / 2 + 0.35);
      const m = pt(8.2, L, 2.85);
      add(awningMat(st.awn[0], st.awn[1]), placed(geo, m.x, m.y, m.z, P.yaw));
      for (const sd of [-1, 1]) { const q = pt(9.3, L + sd * 3.7, 1.2); add(M.blackIron, placed(new THREE.CylinderGeometry(0.04, 0.04, 2.4, 5), q.x, q.y, q.z)); }
    }
    // étagères du fond garnies de marchandises
    for (const yy of [0.9, 1.6, 2.3]) {
      add(M.darkWood, pbox(1.1, 1.6, L - 3.4, L + 3.4, yy - 0.04, yy));
      for (let l = L - 3.2; l < L + 3.2; l += 0.3 + rng.next() * 0.25) {
        const col = st.goods[Math.floor(rng.next() * st.goods.length)];
        const h = 0.15 + rng.next() * 0.3;
        const q = pt(1.35, l, yy + h / 2);
        add(goodsMat(col), placed(rng.next() < 0.5 ? new THREE.CylinderGeometry(0.08, 0.08, h, 8) : worldBox(0.2, h, 0.25, 1), q.x, q.y, q.z, P.yaw));
      }
    }
    // tonneaux, sacs et caisses au pied de l'échoppe
    for (let k = 0; k < 4; k++) {
      const q = pt(7.4 + rng.next() * 0.6, L + (k < 2 ? -1 : 1) * (3.9 + rng.next() * 0.4), 0.45);
      add(M.darkWood, placed(new THREE.CylinderGeometry(0.32, 0.28, 0.9, 10), q.x, q.y, q.z));
      add(M.blackIron, placed(new THREE.CylinderGeometry(0.33, 0.33, 0.05, 10), q.x, q.y + 0.25, q.z), placed(new THREE.CylinderGeometry(0.33, 0.33, 0.05, 10), q.x, q.y - 0.25, q.z));
    }
    // enseigne
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.0), new THREE.MeshStandardMaterial({ map: plaque2Texture(SHOPS[sh.kind].sign, SHOPS[sh.kind].name), metalness: 0.5, roughness: 0.45 }));
    sign.position.copy(pt(7.25, L, 2.65)); sign.rotation.y = faceOut; cg.add(sign);
    add(M.blackIron, pbox(7.15, 7.22, L - 2.4, L + 2.4, 2.1, 3.2, 1));
    // marchandise exposée (achetable) et étiquettes de prix
    sh.items.forEach((it, ii) => {
      const obj = itemMesh(it.id);
      const s = it.id.startsWith('disque') ? 0.9 : it.id === 'pain' || it.id === 'conserve' ? 1.1 : 1.25;
      obj.scale.setScalar(s);
      obj.position.set(it.pos.x, it.pos.y - 0.07, it.pos.z);
      obj.rotation.y = P.yaw + (ii % 2 ? 0.4 : -0.3);
      if (it.id.startsWith('disque')) obj.rotation.set(-1.1, P.yaw + Math.PI, 0, 'YXZ');
      cg.add(obj);
      x.interactables.set(`shop:${c.id}:${si}:${ii}`, obj);
      const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.17), priceTag(it.id));
      const r = rightOf(P.yaw);
      // l'étiquette pend sur le chant du comptoir, au droit de l'objet
      const lat = (it.pos.x - P.root.x) * r.x + (it.pos.z - P.root.z) * r.z;
      tag.position.copy(pt(6.96, lat, 0.85)); tag.rotation.y = faceOut;
      cg.add(tag);
    });
    // lampe de l'échoppe
    x.lamp(pt(4.5, L, 2.9), 4);
  });

  // ---------------- fontaine publique ----------------
  {
    const f = c.fountain;
    const g = new THREE.Group();
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.3, 0.7, 20, 1, true), M.stone);
    basin.position.y = 0.35; (basin.material as THREE.Material).side = THREE.DoubleSide; g.add(basin);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.09, 6, 24), M.stone); rim.rotation.x = Math.PI / 2; rim.position.y = 0.7; g.add(rim);
    const water = new THREE.Mesh(new THREE.CircleGeometry(1.15, 24), M.water); water.rotation.x = -Math.PI / 2; water.position.y = 0.55; g.add(water);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.25, 1.6, 10), M.verdigris); col.position.y = 0.8; g.add(col);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), M.verdigris); head.position.y = 1.7; g.add(head);
    for (let k = 0; k < 4; k++) {
      const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.4, 6), M.brass);
      sp.rotation.z = Math.PI / 2; sp.position.set(Math.cos(k * Math.PI / 2) * 0.35, 1.35, Math.sin(k * Math.PI / 2) * 0.35); sp.rotation.y = -k * Math.PI / 2;
      g.add(sp);
      const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.03, 0.8, 5), new THREE.MeshStandardMaterial({ color: 0xc8dce0, transparent: true, opacity: 0.55 }));
      jet.position.set(Math.cos(k * Math.PI / 2) * 0.6, 0.95, Math.sin(k * Math.PI / 2) * 0.6); jet.rotation.set(Math.sin(k * Math.PI / 2) * 0.5, 0, -Math.cos(k * Math.PI / 2) * 0.5);
      g.add(jet);
    }
    g.position.set(f.x, y, f.z); g.rotation.y = P.yaw;
    cg.add(g);
    x.interactables.set(`fountain:${c.id}`, g);
    // bancs autour
    for (const [da, dl] of [[0, -3.2], [0, 3.2]]) {
      const r = rightOf(P.yaw);
      const q = new THREE.Vector3(f.x + r.x * dl + P.dir.x * da, y, f.z + r.z * dl + P.dir.z * da);
      add(M.darkWood, placed(worldBox(0.5, 0.08, 2.2, 1), q.x, y + 0.45, q.z, P.yaw));
      add(M.blackIron, placed(worldBox(0.45, 0.45, 0.08, 1), q.x, y + 0.22, q.z, P.yaw));
    }
  }

  // ---------------- cale sèche (chantier aéronaval) ----------------
  {
    const yp = c.piers[c.yard.pier];
    const Y = (a: number, s: number, h = 0) => { const p = yardPoint(c, a, s, h); return new THREE.Vector3(p.x, p.y, p.z); };
    const beam = (a: V, b: V, w: number, m: THREE.Material = M.rustIron) => {
      const len = a.distanceTo(b);
      const g = worldBox(w, w, len, 2);
      const mm = new THREE.Matrix4().lookAt(a, b, Math.abs(b.y - a.y) > len * 0.98 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0));
      mm.setPosition(a.clone().add(b).multiplyScalar(0.5));
      g.applyMatrix4(mm);
      add(m, g);
    };
    for (const a of YARD.frames) {
      for (const sd of [YARD.side0, YARD.side1]) {
        beam(Y(a, sd, -12), Y(a, sd, YARD.height), 0.6);
        // échelons du treillis
        for (let h = -10; h < YARD.height; h += 3) beam(Y(a - 0.3, sd, h), Y(a + 0.3, sd, h + 3), 0.12, M.iron);
      }
      beam(Y(a, YARD.side0, YARD.height), Y(a, YARD.side1, YARD.height), 0.7);
      beam(Y(a, YARD.side0, YARD.height - 3), Y(a, YARD.side0 + 3, YARD.height), 0.25);
      beam(Y(a, YARD.side1, YARD.height - 3), Y(a, YARD.side1 - 3, YARD.height), 0.25);
    }
    // longerons et pont roulant avec son palan
    for (const sd of [YARD.side0, YARD.side1]) beam(Y(YARD.frames[0], sd, YARD.height + 0.6), Y(YARD.frames[2], sd, YARD.height + 0.6), 0.4, M.iron);
    const crane = Y(17, 8.5, YARD.height - 0.4);
    add(M.copper, placed(worldBox(1.6, 0.8, 1.6, 1), crane.x, crane.y, crane.z, yp.yaw));
    beam(Y(17, 8.5, YARD.height - 0.8), Y(17, 8.5, YARD.height - 1.6), 0.05, M.blackIron);
    beam(Y(10, YARD.side0, YARD.height + 0.6), Y(10, YARD.side1, YARD.height + 0.6), 0.5, M.iron);
    // passerelle de service extérieure (côté vide)
    for (let a = 0; a <= PIER_LENGTH; a += 4) beam(Y(a, YARD.side1 - 1, 0), Y(a, YARD.side1 + 1, 0), 0.25);
    beam(Y(0, YARD.side1, -0.1), Y(PIER_LENGTH, YARD.side1, -0.1), 0.2, M.rustIron);
    {
      const m = Y(PIER_LENGTH / 2, YARD.side1, 0.05);
      add(M.deck, placed(worldBox(2, 0.1, PIER_LENGTH, 2), m.x, m.y, m.z, yp.yaw));
      for (let a = 0; a <= PIER_LENGTH; a += 2.5) { const q = Y(a, YARD.side1 + 1, 0.55); add(M.blackIron, placed(new THREE.CylinderGeometry(0.04, 0.05, 1.1, 5), q.x, q.y, q.z)); }
      beam(Y(0, YARD.side1 + 1, 1.1), Y(PIER_LENGTH, YARD.side1 + 1, 1.1), 0.06, M.blackIron);
    }
    // échafaudages adossés aux poteaux, planches et seaux de goudron
    for (const a of YARD.frames) for (let h = 3; h < 16; h += 4.5) {
      const q = Y(a, YARD.side0 + 0.9, h);
      add(M.deck, placed(worldBox(1.2, 0.08, 2.4, 1), q.x, q.y, q.z, yp.yaw));
    }
    for (let k = 0; k < 5; k++) {
      const q = Y(2 + k * 0.5, -0.6, 0.15 + k * 0.1);
      add(M.deck, placed(worldBox(0.5, 0.1, 3.5, 1), q.x, q.y, q.z, yp.yaw + 0.05 * k));
    }
    for (let k = 0; k < 3; k++) { const q = Y(6 + k * 0.8, 1.2, 0.35); add(M.blackIron, placed(new THREE.CylinderGeometry(0.25, 0.22, 0.7, 10), q.x, q.y, q.z)); }
    // grande enseigne sur la traverse du premier cadre
    const sg = new THREE.Mesh(new THREE.PlaneGeometry(14, 2.2), new THREE.MeshStandardMaterial({ map: plaque2Texture('CALE SÈCHE', `Chantier aéronaval de ${c.name}`), metalness: 0.5, roughness: 0.45, side: THREE.DoubleSide }));
    const sp = Y(YARD.frames[0] - 0.5, 8.5, YARD.height - 1.6);
    sg.position.copy(sp); sg.rotation.y = yp.yaw + Math.PI; cg.add(sg);
    // bureau du contremaître : pupitre, tableau du devis, cloche
    const d = c.yard.desk;
    const r = rightOf(P.yaw);
    const dl = (d.x - P.root.x) * r.x + (d.z - P.root.z) * r.z;
    add(M.darkWood, pbox(21.4, 22.6, dl - 1.6, dl + 1.6, 0, 0.98));
    add(M.brass, pbox(21.35, 22.65, dl - 1.65, dl + 1.65, 0.98, 1.05, 1));
    add(M.darkWood, pbox(21.3, 21.45, dl - 1.3, dl - 1.2, 0, 3.2), pbox(21.3, 21.45, dl + 1.2, dl + 1.3, 0, 3.2));
    const tc = x.board('drydock', 512, 384);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 1.72), new THREE.MeshStandardMaterial({ map: tc.texture, roughness: 0.9 }));
    board.position.copy(pt(21.48, dl, 2.15)); board.rotation.y = faceOut; cg.add(board);
    add(M.brass, pbox(21.4, 21.46, dl - 1.2, dl + 1.2, 1.25, 3.05, 1));
    const bell = new THREE.Group();
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.16, 0.22, 14, 1, true), M.brass); (cup.material as THREE.Material).side = THREE.DoubleSide; cup.position.y = 0.11; bell.add(cup);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), M.brass); knob.position.y = 0.24; bell.add(knob);
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.03, 14), M.darkWood); bell.add(stand);
    bell.position.set(c.yard.bell.x, c.yard.bell.y - 0.12, c.yard.bell.z);
    cg.add(bell);
    x.interactables.set(`yard:${c.id}`, bell);
    x.lamp(pt(23.5, dl, 3.6), 4);
    add(M.blackIron, placed(new THREE.CylinderGeometry(0.06, 0.1, 3.6, 6), pt(23.5, dl + 1.9, 1.8).x, y + 1.8, pt(23.5, dl + 1.9, 1.8).z));
  }
}

const goodsMats = new Map<number, THREE.MeshStandardMaterial>();
function goodsMat(c: number) {
  let m = goodsMats.get(c);
  if (!m) { m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.75 }); goodsMats.set(c, m); }
  return m;
}

const posterMats: THREE.MeshStandardMaterial[] = [];
function posterMat(k: number): THREE.MeshStandardMaterial {
  if (!posterMats.length) {
    const designs: [string, string, string, string][] = [
      ['GRANDE FOIRE', 'aux aéronautes', 'Place centrale · dimanche', '#c8a060'],
      ['AVIS', 'Brume montante', 'Ne pas descendre sous 30 m', '#d8d0b8'],
      ['ON RECRUTE', 'Chauffeurs & gabiers', 'S\'adresser au chantier', '#b8c8b0'],
      ['BIÈRE DE LA TOUR', 'La meilleure des cimes', '3 couronnes la chope', '#e0c080'],
      ['DIRIGEABLE À VENDRE', 'Coque saine, ballon neuf', 'Voir le contremaître', '#c8b8a0'],
      ['CIRQUE VOLANT', 'Acrobates & automates', 'Ce soir, 21 h', '#d8a8a0'],
    ];
    for (const [t, a, b, bg] of designs) {
      const cv = document.createElement('canvas'); cv.width = 96; cv.height = 128;
      const g = cv.getContext('2d')!;
      g.fillStyle = bg; g.fillRect(0, 0, 96, 128);
      g.strokeStyle = '#3a2a1a'; g.lineWidth = 3; g.strokeRect(4, 4, 88, 120);
      g.fillStyle = '#2a1608'; g.textAlign = 'center';
      g.font = 'bold 15px Georgia'; t.split(' ').reduce((y, w) => { g.fillText(w, 48, y); return y + 17; }, 28);
      g.font = 'italic 10px Georgia'; g.fillText(a, 48, 92, 84); g.fillText(b, 48, 108, 84);
      // salissures
      for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(60,40,20,${Math.random() * 0.12})`; g.fillRect(Math.random() * 96, Math.random() * 128, 4, 4); }
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
      posterMats.push(new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }));
    }
  }
  return posterMats[k % posterMats.length];
}
const clothMats = [0xd8d0c0, 0x8a3a2a, 0x3a5a8a, 0xc8b878, 0xe8e4dc, 0x5a7a4a].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 1, side: THREE.DoubleSide }));
const leafMat = new THREE.MeshStandardMaterial({ color: 0x4a6634, roughness: 0.9 });
const flowerMats = [0xc0303a, 0xe0c040, 0xd070a0, 0xf0f0e0].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 }));

/** Petit décor de rue : jardinières, affiches, tonneaux, linge entre les maisons, charrettes. */
export function buildClutter(x: ExtrasCtx) {
  const { c, add } = x;
  const M = mats();
  const y = c.center.y;
  const rng = new Rng(Math.round(c.center.x * 11 + c.center.z * 7) + 3);
  const homes = new Set(['house', 'shack', 'mansion']);
  for (const h of c.houses) {
    const f = { x: -Math.sin(h.doorYaw), z: -Math.cos(h.doorYaw) }, r = { x: Math.cos(h.doorYaw), z: -Math.sin(h.doorYaw) };
    const at = (out: number, side: number, yy: number) => new THREE.Vector3(h.door.x + f.x * out + r.x * side, y + yy, h.door.z + f.z * out + r.z * side);
    const wHalf = (Math.abs(r.x) > 0.5 ? h.w : h.d) / 2;
    if (homes.has(h.kind) && h.kind !== 'shack') {
      // jardinières sous les fenêtres de l'étage
      for (const side of [-wHalf * 0.55, wHalf * 0.55]) {
        if (!rng.chance(0.55) || h.h < 5) continue;
        const q = at(0.2, side, 3.4);
        add(M.darkWood, placed(worldBox(0.9, 0.22, 0.25, 1), q.x, q.y, q.z, h.doorYaw));
        for (let k = 0; k < 5; k++) { const fq = at(0.22, side - 0.35 + k * 0.18, 3.58); add(flowerMats[(k + h.seed) % flowerMats.length], placed(new THREE.SphereGeometry(0.07, 5, 4), fq.x, fq.y, fq.z)); }
        add(leafMat, placed(worldBox(0.85, 0.08, 0.2, 1), q.x, q.y + 0.13, q.z, h.doorYaw));
      }
    }
    // affiche collée près de la porte
    if (rng.chance(0.35)) {
      const side = (rng.chance(0.5) ? 1 : -1) * Math.min(wHalf - 0.4, 1.4);
      const q = at(0.03, side, 1.6);
      const pg = new THREE.PlaneGeometry(0.6, 0.8);
      add(posterMat(h.seed + Math.round(q.x)), placed(pg, q.x, q.y, q.z, h.doorYaw + Math.PI));
    }
    // tonneaux, caisses, sacs devant les ateliers et les entrepôts
    if (!homes.has(h.kind) || rng.chance(0.2)) {
      const n = 1 + rng.int(0, 3);
      const side0 = (rng.chance(0.5) ? 1 : -1) * Math.min(wHalf - 0.6, 1.8);
      for (let k = 0; k < n; k++) {
        const q = at(0.45, side0 + Math.sign(side0) * k * 0.62, 0);
        if (rng.chance(0.6)) {
          add(M.darkWood, placed(new THREE.CylinderGeometry(0.28, 0.25, 0.8, 9), q.x, y + 0.4, q.z));
          add(M.blackIron, placed(new THREE.CylinderGeometry(0.29, 0.29, 0.04, 9), q.x, y + 0.62, q.z), placed(new THREE.CylinderGeometry(0.29, 0.29, 0.04, 9), q.x, y + 0.18, q.z));
        } else add(M.deck, placed(worldBox(0.55, 0.5, 0.55, 1), q.x, y + 0.25, q.z, h.doorYaw + rng.range(-0.3, 0.3)));
      }
    }
  }
  // linge tendu au-dessus des rues, entre deux logements voisins
  const hs = c.houses.filter((h) => homes.has(h.kind));
  let lines = 0;
  for (let i = 0; i < hs.length && lines < 10; i++) for (let j = i + 1; j < hs.length; j++) {
    const a = hs[i], b = hs[j];
    const dx = b.x - a.x, dz = b.z - a.z;
    const d = Math.hypot(dx, dz);
    if (Math.abs(d - c.cell) > 0.5 || !rng.chance(0.35)) continue;
    const ux = dx / d, uz = dz / d;
    const ea = new THREE.Vector3(a.x + ux * (Math.abs(ux) > 0.5 ? a.w : a.d) / 2, y + Math.min(a.h, b.h) * 0.62, a.z + uz * (Math.abs(ux) > 0.5 ? a.w : a.d) / 2);
    const eb = new THREE.Vector3(b.x - ux * (Math.abs(ux) > 0.5 ? b.w : b.d) / 2, ea.y, b.z - uz * (Math.abs(ux) > 0.5 ? b.w : b.d) / 2);
    if (ea.y < y + 3.2 || ea.distanceTo(eb) < 2) continue;
    const off = rng.range(-1.5, 1.5);
    ea.x += -uz * off; ea.z += ux * off; eb.x += -uz * off; eb.z += ux * off;
    const L = ea.distanceTo(eb);
    const mid = ea.clone().lerp(eb, 0.5); mid.y -= 0.25;
    const ln = new THREE.CylinderGeometry(0.008, 0.008, L, 3).rotateZ(Math.PI / 2);
    add(M.blackIron, placed(ln, mid.x, mid.y + 0.1, mid.z, Math.atan2(ux, uz) - Math.PI / 2));
    for (let k = 1; k < 6; k++) {
      if (!rng.chance(0.75)) continue;
      const q = ea.clone().lerp(eb, k / 6);
      q.y -= 0.25 * Math.sin((k / 6) * Math.PI) + 0.35;
      const cw = rng.range(0.4, 0.8), ch = rng.range(0.5, 0.9);
      add(clothMats[rng.int(0, clothMats.length - 1)], placed(new THREE.PlaneGeometry(cw, ch), q.x, q.y + 0.35 - ch / 2, q.z, Math.atan2(ux, uz) + Math.PI / 2));
    }
    lines++;
  }
  // charrettes à bras sur les rues proches de la place
  const n = Math.round((c.half * 2) / c.cell), mid = n / 2;
  for (let k = 0; k < 3; k++) {
    const i = Math.round(mid + (k - 1) * 2), j = Math.round(mid + (k % 2 ? 2 : -2));
    const px = c.center.x - c.half + i * c.cell + 2.5, pz = c.center.z - c.half + j * c.cell + 2.2;
    const yaw = rng.range(0, Math.PI);
    add(M.deck, placed(worldBox(1.1, 0.35, 1.8, 1), px, y + 0.7, pz, yaw));
    for (const s of [-1, 1]) {
      const wx = px + Math.cos(yaw) * s * 0.65, wz = pz - Math.sin(yaw) * s * 0.65;
      add(M.darkWood, placed(new THREE.CylinderGeometry(0.42, 0.42, 0.07, 12).rotateZ(Math.PI / 2), wx, y + 0.42, wz, yaw));
    }
    const hx = px - Math.sin(yaw) * 1.5, hz = pz - Math.cos(yaw) * 1.5;
    add(M.darkWood, placed(worldBox(0.9, 0.06, 1.2, 1), hx, y + 0.55, hz, yaw));
    for (let b = 0; b < 3; b++) add(M.cloth, placed(new THREE.SphereGeometry(0.25, 6, 5), px + rng.range(-0.3, 0.3), y + 1.05, pz + rng.range(-0.5, 0.5)));
  }
}
