import * as THREE from 'three';
import type { CityDef } from '../../shared/sim/worldGen';
import { YARD, yardPoint, PIER_LENGTH } from '../../shared/sim/worldGen';
import { ITEMS, SHOPS, type ItemId } from '../../shared/sim/items';
import { rightOf } from '../../shared/math';
import { mats } from './materials';
import { worldBox, placed, beam, bar, tube, girder, turned, frustum, lump, barrel } from './geo';
import { railing, hanging, type Sink } from './Buildings';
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
  plant: THREE.Material;
  B: Sink;
  D: Sink;
  /** Petites pièces, dessinées seulement de près. */
  detail: (m: THREE.Material, ...g: THREE.BufferGeometry[]) => void;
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
  const { c, add, detail, pt, pbox, cg } = x;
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
    // panneautage, montants d'angle, sablière, appentis d'ardoise en pente
    for (let k = 0; k < 7; k++) { const q = L - 3.5 + k; detail(M.darkWood, pbox(6.9, 6.95, q, q + 0.1, 0, 0.98), pbox(6.9, 6.93, q + 0.22, q + 0.88, 0.25, 0.8)); }
    detail(M.darkWood, pbox(6.9, 6.97, L - 3.5, L + 3.5, 0, 0.14), pbox(6.9, 6.96, L - 3.5, L + 3.5, 0.88, 0.98));
    for (const sd of [-1, 1]) {
      add(M.darkWood, pbox(7.04, 7.2, L + sd * 3.6 - 0.08, L + sd * 3.6 + 0.08, 0, 3.3), pbox(0.86, 1.14, L + sd * 3.6 - 0.12, L + sd * 3.6 + 0.12, 0, 3.6));
      detail(M.darkWood, beam(pt(7.12, L + sd * 3.6, 2.5), pt(7.12, L + sd * 2.9, 3.2), 0.1, 0.1));
      add(M.darkWood, beam(pt(1, L + sd * 3.6, 3.45), pt(7.1, L + sd * 3.6, 3.22), 0.14, 0.34));
    }
    add(M.darkWood, pbox(7.02, 7.22, L - 3.7, L + 3.7, 3.1, 3.3));
    add(M.roofSlate, beam(pt(0.6, L, 3.78), pt(7.45, L, 3.4), 7.9, 0.1));
    add(M.copper, beam(pt(0.62, L - 3.95, 3.86), pt(0.62, L + 3.95, 3.86), 0.22, 0.08), beam(pt(7.5, L - 3.95, 3.36), pt(7.5, L + 3.95, 3.36), 0.12, 0.1));
    // store rayé : du linteau à la lisse de façade, portée par deux potelets
    {
      const A = pt(7.22, L, 3.12), E = pt(9.3, L, 2.55), mat = awningMat(st.awn[0], st.awn[1]);
      const geo = new THREE.PlaneGeometry(7.6, A.distanceTo(E), 12, 6), uv = geo.attributes.uv as THREE.BufferAttribute, p = geo.attributes.position;
      const r = rightOf(P.yaw);
      for (let i = 0; i < p.count; i++) {
        const u = p.getX(i) / 7.6, v = uv.getY(i), sag = 0.12 * Math.sin(v * Math.PI) + 0.03 * Math.abs(Math.sin(u * 6 * Math.PI)) * (1 - v), q = E.clone().lerp(A, v);
        p.setXYZ(i, q.x + r.x * u * 7.6, q.y - sag, q.z + r.z * u * 7.6); uv.setXY(i, (u + 0.5) * 5, v);
      }
      geo.computeVertexNormals(); add(mat, geo);
      // lambrequin festonné
      const val = new THREE.PlaneGeometry(7.6, 0.3, 76, 1), vp = val.attributes.position, vu = val.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < vp.count; i++) { if (vp.getY(i) < 0) vp.setY(i, -0.03 - 0.12 * Math.abs(Math.sin((vu.getX(i) * 20) * Math.PI))); vu.setXY(i, vu.getX(i) * 5, 0.5); }
      val.computeVertexNormals(); add(mat, placed(val, E.x, E.y - 0.12, E.z, P.yaw));
      add(M.blackIron, bar(pt(9.3, L - 3.8, 2.55), pt(9.3, L + 3.8, 2.55), 0.035, 6));
      for (const sd of [-1, 1]) {
        add(M.blackIron, bar(pt(9.3, L + sd * 3.72, 0), pt(9.3, L + sd * 3.72, 2.56), 0.04, 6), bar(pt(7.2, L + sd * 3.72, 3.1), pt(9.3, L + sd * 3.72, 2.55), 0.025, 5));
        const q = pt(9.3, L + sd * 3.72, 0); detail(M.blackIron, turned([[0.13, 0], [0.13, 0.05], [0.05, 0.14]], 8).translate(q.x, q.y, q.z)); detail(M.brass, new THREE.SphereGeometry(0.07, 8, 6).translate(q.x, q.y + 2.62, q.z));
      }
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
      const br = barrel(0.32, 0.9);
      add(M.darkWood, placed(br.wood, q.x, y, q.z)); detail(M.blackIron, ...br.hoops.map((g) => placed(g, q.x, y, q.z)));
    }
    // enseigne
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.0), new THREE.MeshStandardMaterial({ map: plaque2Texture(SHOPS[sh.kind].sign, SHOPS[sh.kind].name), metalness: 0.5, roughness: 0.45 }));
    // au-dessus du toit, sur son cadre arc-bouté
    sign.position.copy(pt(7.12, L, 4.15)); sign.rotation.y = faceOut; cg.add(sign);
    add(M.darkWood, pbox(7.0, 7.1, L - 2.42, L + 2.42, 3.55, 4.75, 1));
    for (const sd of [-1, 1]) { add(M.blackIron, bar(pt(6.98, L + sd * 2, 3.3), pt(6.98, L + sd * 2, 4.7), 0.04, 5)); detail(M.blackIron, bar(pt(6.98, L + sd * 2, 4.5), pt(5.6, L + sd * 2, 3.5), 0.03, 5)); }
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
    x.lamp(pt(4.5, L, 2.95), 4);
  });

  // ---------------- fontaine publique ----------------
  {
    const f = c.fountain;
    const g = new THREE.Group();
    const part = (m: THREE.Material, q: THREE.BufferGeometry) => { const o = new THREE.Mesh(q, m); o.castShadow = o.receiveShadow = true; g.add(o); };
    part(M.stone, turned([[1.5, 0], [1.5, 0.12], [1.3, 0.14], [1.2, 0.3], [1.16, 0.62], [1.3, 0.68], [1.3, 0.78], [1.08, 0.78], [1.04, 0.2]], 24));
    part(M.water, new THREE.CircleGeometry(1.07, 24).rotateX(-Math.PI / 2).translate(0, 0.6, 0));
    part(M.verdigris, turned([[0.42, 0.2], [0.4, 0.7], [0.22, 0.85], [0.18, 1.2], [0.3, 1.28], [0.3, 1.45], [0.2, 1.5], [0.24, 1.65], [0.42, 1.72], [0.42, 1.8], [0.26, 1.9], [0.12, 2.1], [0.08, 2.2], [0.14, 2.3], [0, 2.5]], 16));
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
      const o = (g: THREE.BufferGeometry) => placed(g, q.x, y, q.z, P.yaw);
      add(M.darkWood, ...[-0.17, 0, 0.17].map((e) => o(worldBox(0.13, 0.05, 2.2, 1).translate(e, 0.46, 0))));
      for (const e of [-0.85, 0.85]) detail(M.blackIron, o(tube([new THREE.Vector3(-0.24, 0, e), new THREE.Vector3(-0.15, 0.25, e), new THREE.Vector3(-0.2, 0.43, e)], 0.03, 6, 5)), o(tube([new THREE.Vector3(0.24, 0, e), new THREE.Vector3(0.15, 0.25, e), new THREE.Vector3(0.2, 0.43, e)], 0.03, 6, 5)), o(worldBox(0.44, 0.05, 0.05, 1).translate(0, 0.42, e)));
    }
  }

  // ---------------- cale sèche (chantier aéronaval) ----------------
  {
    const yp = c.piers[c.yard.pier];
    const Y = (a: number, s: number, h = 0) => { const p = yardPoint(c, a, s, h); return new THREE.Vector3(p.x, p.y, p.z); };
    const { side0: S0, side1: S1, height: HT, frames: F } = YARD, LOW = -8;
    for (const a of F) {
      // cadre fermé : montants en caisson treillissé, traverses haute et basse
      for (const sd of [S0, S1]) {
        for (const e of [-0.28, 0.28]) for (const q of [-0.28, 0.28]) add(M.rustIron, beam(Y(a + e, sd + q, LOW - 0.5), Y(a + e, sd + q, HT), 0.13, 0.13));
        for (let h = LOW; h < HT - 1; h += 1.5) {
          const k = Math.round(h) % 2 ? 1 : -1;
          for (const q of [-0.28, 0.28]) detail(M.iron, bar(Y(a - 0.28 * k, sd + q, h), Y(a + 0.28 * k, sd + q, h + 1.5), 0.035, 4), bar(Y(a + q, sd - 0.28 * k, h), Y(a + q, sd + 0.28 * k, h + 1.5), 0.035, 4));
        }
        for (const h of [LOW, 0, 7.5, 15, HT - 0.3]) { const q = Y(a, sd, h); add(M.iron, placed(worldBox(0.8, 0.35, 0.8, 2), q.x, q.y, q.z, yp.yaw)); }
      }
      for (const e of [0, 1.3]) add(M.rustIron, beam(Y(a, S0, HT - e), Y(a, S1, HT - e), 0.35, 0.3));
      const n = 12; for (let k = 0; k < n; k++) { const s0 = S0 + ((S1 - S0) * k) / n, s1 = S0 + ((S1 - S0) * (k + 1)) / n; add(M.iron, bar(Y(a, s0, HT - (k % 2) * 1.3), Y(a, s1, HT - ((k + 1) % 2) * 1.3), 0.07, 5)); }
      add(M.rustIron, ...girder(Y(a, S0, LOW), Y(a, S1, LOW), 0.5, 0.7));
      for (const [sd, d] of [[S0, 1], [S1, -1]]) add(M.rustIron, beam(Y(a, sd, HT - 4), Y(a, sd + 3 * d, HT - 1.3), 0.25, 0.25), beam(Y(a, sd, LOW + 3), Y(a, sd + 3 * d, LOW + 0.3), 0.25, 0.25));
    }
    // longerons, contreventement, attaches au quai
    for (const sd of [S0, S1]) {
      add(M.rustIron, beam(Y(F[0], sd, LOW), Y(F[2], sd, LOW), 0.4, 0.5), ...girder(Y(F[0] - 0.4, sd, HT + 0.35), Y(F[2] + 0.4, sd, HT + 0.35), 0.4, 0.5));
      for (let k = 0; k < 2; k++) add(M.iron, bar(Y(F[k], sd, LOW), Y(F[k + 1], sd, sd === S0 ? -1.2 : -0.3), 0.08, 5), bar(Y(F[k + 1], sd, LOW), Y(F[k], sd, sd === S0 ? -1.2 : -0.3), 0.08, 5));
    }
    add(M.rustIron, beam(Y(F[0], S0, LOW), Y(-5, S0, -2.4), 0.4, 0.45), beam(Y(F[0], S0, LOW), Y(-1, S0, -2.4), 0.3, 0.3));
    // le montant extérieur dépasse le bout du quai : bracon de biais jusqu'à la rive
    const quayEnd = 13.2;
    add(M.rustIron, beam(Y(F[0], S1, LOW), Y(-3, quayEnd, -2.3), 0.4, 0.45), beam(Y(F[0], S1, -0.4), Y(-3, quayEnd, -1.0), 0.3, 0.35));
    // pont roulant : poutre bipoutre sur galets, chariot, palan à crochet
    for (const e of [-0.55, 0.55]) add(M.iron, ...girder(Y(10 + e, S0, HT + 0.95), Y(10 + e, S1, HT + 0.95), 0.3, 0.6));
    for (const sd of [S0, S1]) { const q = Y(10, sd, HT + 0.72); add(M.blackIron, placed(worldBox(0.5, 0.3, 1.9, 2), q.x, q.y, q.z, yp.yaw)); }
    {
      const q = Y(10, 8.5, HT + 1.5); add(M.copper, placed(worldBox(1.5, 0.6, 1.5, 1), q.x, q.y, q.z, yp.yaw)); detail(M.brass, placed(new THREE.CylinderGeometry(0.32, 0.32, 1.2, 12).rotateZ(Math.PI / 2), q.x, q.y + 0.45, q.z, yp.yaw));
      for (const e of [-0.12, 0.12]) add(M.blackIron, bar(Y(10 + e, 8.5, HT + 1.3), Y(10 + e, 8.5, HT - 1.4), 0.03, 4));
      const k = Y(10, 8.5, HT - 1.6); add(M.brass, placed(new THREE.CylinderGeometry(0.28, 0.28, 0.22, 12).rotateX(Math.PI / 2), k.x, k.y, k.z, yp.yaw)); add(M.iron, placed(new THREE.TorusGeometry(0.2, 0.05, 6, 14, 4.6), k.x, k.y - 0.42, k.z, yp.yaw));
    }
    // passerelle de service extérieure (côté vide), reliée au quai
    for (let a = 0; a <= PIER_LENGTH; a += 4) add(M.rustIron, beam(Y(a, S1 - 1, -0.22), Y(a, S1 + 1, -0.22), 0.16, 0.24));
    for (const e of [-0.85, 0.85]) add(M.rustIron, beam(Y(0, S1 + e, -0.42), Y(PIER_LENGTH, S1 + e, -0.42), 0.18, 0.3));
    {
      const deck = (a0: number, a1: number, s0: number, s1: number) => { const m = Y((a0 + a1) / 2, (s0 + s1) / 2, 0.0); add(M.deck, placed(worldBox(s1 - s0, 0.2, a1 - a0, 2), m.x, m.y, m.z, yp.yaw)); };
      deck(0, PIER_LENGTH, S1 - 1, S1 + 1); deck(-2.2, 0, quayEnd, S1 + 1);
      for (const a of [-2.1, -0.1]) add(M.rustIron, beam(Y(a, quayEnd, -0.25), Y(a, S1 + 1, -0.25), 0.18, 0.3));
      add(M.rustIron, beam(Y(-1.1, quayEnd, -2.3), Y(-1.1, S1, -0.4), 0.2, 0.24));
      railing(x.B, x.D, Y(0, S1 + 0.95, 0.1), Y(PIER_LENGTH, S1 + 0.95, 0.1)); railing(x.B, x.D, Y(PIER_LENGTH - 0.05, S1 - 0.95, 0.1), Y(PIER_LENGTH - 0.05, S1 + 0.95, 0.1));
      railing(x.B, x.D, Y(-2.15, S1 + 0.95, 0.1), Y(0, S1 + 0.95, 0.1)); railing(x.B, x.D, Y(-2.15, 14.1, 0.1), Y(-2.15, S1 + 0.95, 0.1)); railing(x.B, x.D, Y(0, 14.1, 0.1), Y(0, S1 - 1, 0.1));
    }
    // échafaudages accrochés aux montants : plateaux sur consoles, perches et échelles
    for (const a of F) {
      for (const [e, q] of [[-1.15, 0.35], [1.15, 0.35], [-1.15, 1.45], [1.15, 1.45]]) detail(M.darkWood, bar(Y(a + e, S0 - q + 0.05, 0), Y(a + e, S0 - q + 0.05, 13.2), 0.05, 5));
      for (let h = 3; h < 13; h += 4.5) {
        const q = Y(a, S0 - 0.85, h); detail(M.deck, placed(worldBox(1.2, 0.08, 2.5, 1), q.x, q.y, q.z, yp.yaw));
        for (const e of [-1.15, 1.15]) detail(M.darkWood, bar(Y(a + e, S0 - 0.2, h - 0.08), Y(a + e, S0 - 1.5, h - 0.08), 0.05, 5), bar(Y(a + e, S0 - 1.4, h + 1), Y(a - e, S0 - 1.4, h + 1), 0.035, 5));
        const h0 = h < 4 ? 0 : h - 4.5; for (const e of [0.5, 0.9]) detail(M.darkWood, bar(Y(a + e, S0 - 1.2, h0), Y(a + e, S0 - 0.8, h + 0.7), 0.03, 4));
        for (let u = 0.35; u < h - h0 + 0.5; u += 0.35) detail(M.darkWood, bar(Y(a + 0.5, S0 - 1.2 + (0.4 * u) / (h - h0 + 0.7), h0 + u), Y(a + 0.9, S0 - 1.2 + (0.4 * u) / (h - h0 + 0.7), h0 + u), 0.02, 4));
      }
    }
    for (let k = 0; k < 5; k++) {
      const q = Y(2 + k * 0.5, -0.6, 0.15 + k * 0.1);
      add(M.deck, placed(worldBox(0.5, 0.1, 3.5, 1), q.x, q.y, q.z, yp.yaw + 0.05 * k));
    }
    for (let k = 0; k < 3; k++) { const q = Y(6 + k * 0.8, 1.2, 0.35); add(M.blackIron, placed(new THREE.CylinderGeometry(0.25, 0.22, 0.7, 10), q.x, q.y, q.z)); }
    // grande enseigne sur la traverse du premier cadre
    const sg = new THREE.Mesh(new THREE.PlaneGeometry(14, 2.2), new THREE.MeshStandardMaterial({ map: plaque2Texture('CALE SÈCHE', `Chantier aéronaval de ${c.name}`), metalness: 0.5, roughness: 0.45, side: THREE.DoubleSide }));
    const sp = Y(YARD.frames[0] - 0.42, 8.5, YARD.height - 1.6);
    { const q = Y(F[0] - 0.33, 8.5, HT - 1.6); add(M.darkWood, placed(worldBox(14.3, 2.45, 0.1, 2), q.x, q.y, q.z, yp.yaw)); for (const e of [-6, 0, 6]) add(M.blackIron, beam(Y(F[0] - 0.25, 8.5 + e, HT - 2.8), Y(F[0] - 0.25, 8.5 + e, HT), 0.12, 0.1)); }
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
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.16, 0.22, 14), M.brass); cup.position.y = 0.11; bell.add(cup);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), M.brass); knob.position.y = 0.24; bell.add(knob);
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.03, 14), M.darkWood); bell.add(stand);
    bell.position.set(c.yard.bell.x, c.yard.bell.y - 0.12, c.yard.bell.z);
    cg.add(bell);
    x.interactables.set(`yard:${c.id}`, bell);
    x.lamp(pt(23.5, dl, 3.6), 4);
// potence de la lampe, plantée derrière le pupitre
    add(M.blackIron, bar(pt(21.0, dl, 0), pt(21.0, dl, 4.3), 0.06, 7), tube([pt(21.0, dl, 3.5), pt(21.1, dl, 4.15), pt(22.2, dl, 4.32), pt(23.5, dl, 4.2)], 0.035, 16, 6));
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
const flowerMats = [0xc0303a, 0xe0c040, 0xd070a0, 0xf0f0e0].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 }));

/** Petit décor de rue : jardinières, affiches, tonneaux, linge entre les maisons, charrettes. */
export function buildClutter(x: ExtrasCtx) {
  const { c, add, detail } = x;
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
        detail(M.darkWood, placed(worldBox(0.9, 0.22, 0.25, 1), q.x, q.y, q.z, h.doorYaw));
        for (const e of [-0.35, 0.35]) detail(M.blackIron, beam(at(0, side + e, 3.1), at(0.28, side + e, 3.3), 0.03, 0.04));
        for (let k = 0; k < 5; k++) { const fq = at(0.22, side - 0.35 + k * 0.18, 3.58); detail(flowerMats[(k + h.seed) % flowerMats.length], placed(new THREE.SphereGeometry(0.07, 5, 4), fq.x, fq.y, fq.z)); }
        for (const e of [-0.28, 0, 0.28]) { const v = at(0.2, side + e, 3.5); detail(x.plant, placed(lump(0.17, h.seed + e * 10, 0.7, 0.25), v.x, v.y, v.z)); }
      }
    }
    // affiche collée près de la porte
    if (rng.chance(0.35) && !/gasometer|greenhouse|windmill|waterTower|cistern|tank|testStand|heap/.test(h.kind)) {
      const side = (rng.chance(0.5) ? 1 : -1) * Math.min(wHalf - 0.4, 1.4);
      const q = at(0.03, side, 1.6);
      const pg = new THREE.PlaneGeometry(0.6, 0.8);
      detail(posterMat(h.seed + Math.round(q.x)), placed(pg, q.x, q.y, q.z, h.doorYaw + Math.PI));
    }
    // tonneaux, caisses, sacs devant les ateliers et les entrepôts
    if (!homes.has(h.kind) || rng.chance(0.2)) {
      const n = 1 + rng.int(0, 3);
      const side0 = (rng.chance(0.5) ? 1 : -1) * Math.min(wHalf - 0.6, 1.8);
      for (let k = 0; k < n; k++) {
        const q = at(0.55, side0 + Math.sign(side0) * k * 0.62, 0);
        if (rng.chance(0.6)) {
          const br = barrel(0.29, 0.85);
          add(M.darkWood, placed(br.wood, q.x, y + 0.07, q.z)); detail(M.blackIron, ...br.hoops.map((g) => placed(g, q.x, y + 0.07, q.z)));
        } else {
          const yw = h.doorYaw + rng.range(-0.3, 0.3); add(M.deck, placed(worldBox(0.55, 0.5, 0.55, 1), q.x, y + 0.32, q.z, yw));
          for (const e of [0.09, 0.55]) detail(M.darkWood, placed(worldBox(0.6, 0.07, 0.6, 1), q.x, y + e, q.z, yw));
        }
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
    // corde qui ploie, poulies au mur, linge pincé dessus
    const P = (k: number) => { const q = ea.clone().lerp(eb, k); q.y -= Math.min(0.5, L * 0.05) * Math.sin(k * Math.PI); return q; };
    for (let k = 0; k < 8; k++) detail(M.blackIron, bar(P(k / 8), P((k + 1) / 8), 0.012, 4));
    for (const q of [ea, eb]) detail(M.iron, new THREE.SphereGeometry(0.06, 6, 5).translate(q.x, q.y, q.z));
    for (let k = 1; k < 6; k++) {
      if (!rng.chance(0.75)) continue;
      const cw = rng.range(0.4, 0.8), ch = rng.range(0.5, 0.9), q = P(k / 6);
      detail(clothMats[rng.int(0, clothMats.length - 1)], placed(hanging(cw, ch, k + i), q.x, q.y + 0.01, q.z, Math.atan2(ux, uz) + Math.PI / 2));
    }
    lines++;
  }
  // charrettes à bras sur les rues proches de la place
  const n = Math.round((c.half * 2) / c.cell), mid = n / 2;
  for (let k = 0; k < 3; k++) {
    const i = Math.round(mid + (k - 1) * 2), j = Math.round(mid + (k % 2 ? 2 : -2));
    const px = c.center.x - c.half + i * c.cell + 2.5, pz = c.center.z - c.half + j * c.cell + 2.2;
    const yaw = rng.range(0, Math.PI);
    const o = (m: THREE.Material, ...g: THREE.BufferGeometry[]) => add(m, ...g.map((q) => placed(q, px, y, pz, yaw)));
    const w = (a: number, b: number, d: number) => new THREE.Vector3(a, b, d);
    // caisse à ridelles, brancards, béquille ; roues à rais sur essieu
    o(M.deck, worldBox(1.1, 0.07, 1.8, 1).translate(0, 0.62, 0), ...[-1, 1].flatMap((s) => [0.76, 0.94].map((h) => worldBox(0.05, 0.13, 1.8, 1).translate(s * 0.55, h, 0))), ...[0.76, 0.94].map((h) => worldBox(1.1, 0.13, 0.05, 1).translate(0, h, 0.88)));
    o(M.darkWood, ...[-1, 1].flatMap((s) => [bar(w(s * 0.45, 0.56, 0.85), w(s * 0.42, 0.66, -2.0), 0.04), bar(w(s * 0.42, 0.6, -0.95), w(s * 0.42, 0, -1.0), 0.035), ...[-0.85, 0, 0.85].map((z) => worldBox(0.07, 0.45, 0.07, 1).translate(s * 0.58, 0.8, z))]), bar(w(-0.42, 0.66, -1.9), w(0.42, 0.66, -1.9), 0.03));
    for (const s of [-1, 1]) {
      o(M.blackIron, new THREE.TorusGeometry(0.44, 0.035, 5, 20).rotateY(Math.PI / 2).translate(s * 0.72, 0.47, 0.1)); o(M.darkWood, new THREE.CylinderGeometry(0.09, 0.09, 0.18, 8).rotateZ(Math.PI / 2).translate(s * 0.72, 0.47, 0.1));
      for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI, C = Math.cos(a) * 0.43, N = Math.sin(a) * 0.43; o(M.darkWood, bar(w(s * 0.72, 0.47 - N, 0.1 - C), w(s * 0.72, 0.47 + N, 0.1 + C), 0.022, 4)); }
    }
    o(M.iron, bar(w(-0.72, 0.47, 0.1), w(0.72, 0.47, 0.1), 0.035));
    for (let b = 0; b < 4; b++) o(M.cloth, lump(0.3, b + k * 4, 0.75, 0.14, 2).translate((b % 2 ? 1 : -1) * 0.25, 0.88 + (b === 3 ? 0.28 : 0), (b < 2 ? -1 : 1) * 0.38));
  }
}
