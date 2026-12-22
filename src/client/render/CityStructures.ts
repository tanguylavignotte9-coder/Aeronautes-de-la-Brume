import * as THREE from 'three';
import type { CityDef } from '../../shared/sim/worldGen';
import { PIER_GANGWAY } from '../../shared/sim/worldGen';
import { rightOf, forwardOf } from '../../shared/math';
import { mats } from './materials';
import { worldBox, placed, beam, girder, bar, tube, turned, frustum, facadeBox, lump, mesh, bakeStatic } from './geo';
import { local, railing, ringRail, type BuildCtx } from './Buildings';
import { plaqueTexture, plaque2Texture, clockTexture } from './textures';

/** Ossature des villes : dalle et contreforts, tours, quai, pontons, halle, cale sèche suspendue. */

type V = THREE.Vector3;
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = v3(0, 1, 0);

export interface StructCtx extends BuildCtx {
  c: CityDef;
  /** Point du repère du quai : along (vers l'extérieur), latéral, hauteur relative aux rues. */
  pt: (a: number, l: number, yy?: number) => V;
  footMat: THREE.Material;
  towerWalls: THREE.MeshStandardMaterial[];
  /** Déclare un matériau éclairé la nuit. */
  litMat(m: THREE.MeshStandardMaterial): void;
  /** Lampe : position de lumière dynamique et flaque au sol. */
  light(p: V, groundY: number, r: number): void;
}

/** Dalle : chaussée, rive de cuivre, corbeaux, poutrelles, conduites et garde-corps. */
export function buildPlatform(x: StructCtx) {
  const { c, B, D, y } = x, M = mats(), H = c.half, cx = c.center.x, cz = c.center.z;
  B.add(M.rustIron, placed(worldBox(H * 2, 3, H * 2, 4), cx, y - 1.55, cz));
  B.add(M.cobble, placed(worldBox(H * 2, 0.1, H * 2, 4), cx, y - 0.05, cz));
  for (let k = -H; k <= H + 0.1; k += 6) {
    const q = Math.max(-H + 0.3, Math.min(H - 0.3, k));
    B.add(M.iron, placed(worldBox(0.24, 1.2, H * 2 - 0.4), cx + q, y - 3.62, cz), placed(worldBox(0.7, 0.12, H * 2 - 0.4), cx + q, y - 4.22, cz));
    B.add(M.iron, placed(worldBox(H * 2 - 0.4, 1.2, 0.24), cx, y - 3.62, cz + q), placed(worldBox(H * 2 - 0.4, 0.12, 0.7), cx, y - 4.24, cz + q));
  }
  // corbeau : console pleine, chanfreinée, sous la rive
  const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(0, -1.3); sh.lineTo(0.35, -1.5); sh.quadraticCurveTo(1.3, -1.7, 2.6, -3.0); sh.lineTo(3.2, -3.0); sh.lineTo(3.2, 0); sh.closePath();
  const corbel = new THREE.ExtrudeGeometry(sh, { depth: 0.5, bevelEnabled: false, curveSegments: 5 }).translate(0, 0, -0.25);
  { const uv = corbel.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 3, uv.getY(i) / 3); }
  for (let f = 0; f < 4; f++) {
    const yaw = (f * Math.PI) / 2, b = local(B, cx, y, cz, yaw), d = local(D, cx, y, cz, yaw);
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), port = fx * c.port.dir.x + fz * c.port.dir.z > 0.9;
    // rive : larmier, bandeau de cuivre riveté, tore de laiton
    b(M.copper, [worldBox(H * 2 + 0.5, 1.15, 0.25, 3).translate(0, -0.85, -H - 0.1), worldBox(H * 2 + 0.8, 0.16, 0.42, 3).translate(0, -0.22, -H - 0.16)]);
    b(M.brass, worldBox(H * 2 + 0.7, 0.1, 0.36, 2), 0, -1.48, -H - 0.14);
    b(M.rustIron, worldBox(H * 2 + 0.5, 0.35, 0.4, 3), 0, -2.95, -H - 0.05);
    const rv: THREE.BufferGeometry[] = [];
    for (let k = -H + 0.6; k < H; k += 1.2) for (const yy of [-0.5, -1.25]) rv.push(new THREE.CylinderGeometry(0.05, 0.07, 0.05, 6).rotateX(-Math.PI / 2).translate(k, yy, -H - 0.24));
    d(M.brass, rv);
    for (let k = -H + 3; k < H; k += 6) { b(M.rustIron, worldBox(0.4, 1.5, 0.3, 3), k, -2.15, -H - 0.12); b(M.rustIron, corbel.clone().rotateY(-Math.PI / 2), k, -3.0, -H + 0.1); }
    // conduites de vapeur pendues aux poutrelles, brides et suspentes
    for (const [off, yy, r] of [[4.6, -4.85, 0.32], [5.6, -4.7, 0.18]]) {
      b(M.copper, new THREE.CylinderGeometry(r, r, H * 2 - 8, 10, 1, true).rotateZ(Math.PI / 2), 0, yy, -H + off);
      const g: THREE.BufferGeometry[] = []; for (let k = -H + 9; k < H - 5; k += 6) g.push(new THREE.CylinderGeometry(r + 0.06, r + 0.06, 0.14, 10).rotateZ(Math.PI / 2).translate(k, yy, -H + off), bar(v3(k, yy + r, -H + off), v3(k, -4.2, -H + off), 0.03, 4));
      d(M.brass, g);
    }
    if (port) continue;
    const P = (k: number) => v3(k, 0, -H + 0.02).applyAxisAngle(UP, yaw).add(v3(cx, y, cz));
    railing(B, D, P(-H + 0.02), P(H - 0.02));
    b(M.stone, worldBox(H * 2, 0.1, 0.5, 2), 0, 0.05, -H + 0.25);
  }
  // regards et grilles d'égout aux carrefours
  const n = Math.round((H * 2) / c.cell);
  for (let i = 1; i < n; i++) for (let j = 1; j < n; j++) if ((i * 7 + j * 3) % 4 === 0) D.add(M.blackIron, new THREE.CylinderGeometry(0.42, 0.42, 0.03, 14).translate(cx - H + i * c.cell + 0.9, y + 0.015, cz - H + j * c.cell - 0.8));
}

/** L'ancien gratte-ciel qui porte la ville, ceinturé d'acier, et ses contreforts. */
export function buildFoot(x: StructCtx) {
  const { c, B, D, y, pt } = x, M = mats(), f = c.foot, bottom = -40, h = f.top - bottom, hw = f.w / 2;
  B.add(x.footMat, placed(facadeBox(f.w, h, f.d, 3.4, 3.6, 8, f.seed), f.x, bottom, f.z));
  for (let yy = f.top - 4; yy > -12; yy -= 14) B.add(M.rustIron, placed(worldBox(f.w + 1.1, 1.0, f.d + 1.1, 3), f.x, yy, f.z), placed(worldBox(f.w + 1.5, 0.16, f.d + 1.5, 3), f.x, yy + 0.55, f.z), placed(worldBox(f.w + 1.5, 0.16, f.d + 1.5, 3), f.x, yy - 0.55, f.z));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.add(M.rustIron, placed(worldBox(2, h, 2, 3), f.x + sx * hw, bottom + h / 2, f.z + sz * hw));
  // chapiteau en gradins jusque sous la dalle
  B.add(M.rustIron, placed(frustum(f.w + 9, f.d + 9, f.w + 9, f.d + 9, 0.6), f.x, y - 4.9, f.z));
  const cap = frustum(f.w + 8.6, f.d + 8.6, f.w + 1, f.d + 1, f.top - y + 4.9 + 1.6, 3); cap.scale(1, 1, 1); B.add(M.rustIron, placed(cap, f.x, y - 4.9, f.z));
  B.add(M.copper, placed(worldBox(f.w + 2, 0.5, f.d + 2, 3), f.x, f.top - 0.9, f.z));
  // fenêtres rallumées : passerelles d'entretien autour du pied
  for (const yy of [y - 18, y - 31]) if (yy > 4) {
    B.add(M.rustIron, placed(worldBox(f.w + 4, 0.16, 1.4, 3), f.x, yy, f.z + hw + 1.2), placed(worldBox(f.w + 4, 0.16, 1.4, 3), f.x, yy, f.z - hw - 1.2), placed(worldBox(1.4, 0.16, f.d + 4, 3), f.x + hw + 1.2, yy, f.z), placed(worldBox(1.4, 0.16, f.d + 4, 3), f.x - hw - 1.2, yy, f.z));
    const o = hw + 1.85, C = [v3(-o, 0, -o), v3(o, 0, -o), v3(o, 0, o), v3(-o, 0, o)].map((p) => p.add(v3(f.x, yy + 0.08, f.z)));
    for (let k = 0; k < 4; k++) railing(D, D, C[k], C[(k + 1) % 4], 1, false, M.blackIron);
  }
  const center = v3(f.x, 0, f.z);
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const out = v3(dx, 0, dz), side = v3(-dz, 0, dx), isPort = dx * c.port.dir.x + dz * c.port.dir.z > 0.9;
    const at = (o: number, s: number, yy: number) => center.clone().addScaledVector(out, o).addScaledVector(side, s).setY(yy);
    const knees: V[] = [], tips: V[] = [];
    for (const k of [-17, -6, 6, 17]) {
      const base = at(hw + 0.4, k, y - 38), tip = at(c.half - 4, k * 1.9, y - 4.6), knee = base.clone().lerp(tip, 0.5);
      B.add(M.rustIron, ...girder(base, tip, 1.2, 1.7), ...girder(at(hw + 0.4, k, y - 58), knee, 0.7, 0.9), beam(at(hw + 0.4, k, knee.y), knee, 0.5, 0.5));
      // sabots et goussets rivetés
      B.add(M.iron, placed(worldBox(dx ? 1.2 : 2.4, 3.2, dx ? 2.4 : 1.2, 3), base.x, base.y, base.z), placed(worldBox(2.2, 0.5, 2.2, 3), tip.x, y - 4.4, tip.z), placed(worldBox(1.9, 1.9, 1.9, 3), knee.x, knee.y, knee.z));
      knees.push(knee); tips.push(tip);
    }
    for (let i = 0; i < 3; i++) {
      B.add(M.iron, beam(knees[i], knees[i + 1], 0.45, 0.6));
      D.add(M.iron, beam(knees[i], tips[i + 1], 0.22, 0.22), beam(knees[i + 1], tips[i], 0.22, 0.22));
    }
    if (!isPort) continue;
    // grandes béquilles du quai, reliées par une lierne
    const reach = c.port.halfLen - 8, count = Math.max(2, Math.round(reach / 28)), kn: V[] = [];
    for (let i = -count; i <= count; i++) {
      const l = (i / count) * reach, base = at(hw + 0.4, Math.max(-18, Math.min(18, l * 0.3)), y - 60), tip = pt(c.port.depth - 4, l, -2.7);
      const knee = base.clone().lerp(tip, 0.6);
      B.add(M.rustIron, ...girder(base, tip, 1.4, 1.9), ...girder(knee, pt(2, l * 0.8, Math.abs(l * 0.8) < c.half ? -4.3 : -2.6), 0.7, 0.8));
      B.add(M.iron, placed(worldBox(2, 2, 2, 3), knee.x, knee.y, knee.z), placed(worldBox(2.2, 0.5, 2.2, 3), tip.x, y - 2.6, tip.z));
      kn.push(knee);
    }
    for (let i = 0; i + 1 < kn.length; i++) B.add(M.iron, beam(kn[i], kn[i + 1], 0.45, 0.6));
  }
}

/** Cheminées d'usine : fût de brique fruité, couronne, cerclages, échelons. */
export function buildStacks(x: StructCtx) {
  const M = mats();
  for (const st of x.c.stacks) {
    const h = st.y - x.y, r = (yy: number) => 1.22 - 0.42 * (yy / h), b = local(x.B, st.x, x.y, st.z, 0), d = local(x.D, st.x, x.y, st.z, 0);
    const g = turned([[1.22, 0], [r(h), h - 1.2], [r(h) + 0.12, h - 1], [r(h) + 0.12, h - 0.6], [r(h) + 0.24, h - 0.5], [r(h) + 0.24, h - 0.1], [r(h) + 0.1, h], [r(h) - 0.2, h], [r(h) - 0.2, h - 1.5]], 16), uv = g.attributes.uv, p = g.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 4, p.getY(i) / 1.6);
    b(M.brick, g);
    for (let yy = 9; yy < h - 2; yy += 3.6) b(M.blackIron, turned([[r(yy), 0], [r(yy) + 0.06, 0.02], [r(yy) + 0.06, 0.18], [r(yy), 0.2]], 16), 0, yy, 0);
    b(M.copper, turned([[r(h) - 0.2, 0], [r(h) + 0.13, 0], [r(h) + 0.05, 0.25], [r(h) - 0.2, 0.25]], 16), 0, h, 0);
    const e: THREE.BufferGeometry[] = []; for (let yy = 9; yy < h - 0.4; yy += 0.45) e.push(worldBox(0.36, 0.035, 0.16, 1).translate(0, yy, -r(yy) - 0.07)); d(M.blackIron, e);
    d(M.brass, bar(v3(r(h) + 0.1, h - 0.4, 0), v3(r(h) + 0.1, h + 1.6, 0), 0.025, 5));
  }
}

/** Flèches et clocher. */
export function buildTowers(x: StructCtx, clocks: { hour: THREE.Object3D; minute: THREE.Object3D }[]) {
  const { c } = x, M = mats();
  c.towers.forEach((t, i) => {
    const clock = c.hasClock && i === c.towers.length - 1, h = t.top - t.bottom, w = t.w, b = local(x.B, t.x, t.bottom, t.z, 0), d = local(x.D, t.x, t.bottom, t.z, 0);
    const wall = x.towerWalls[t.seed % x.towerWalls.length], plain = M.stone, sp = clock ? 7 : 11;
    b(wall, facadeBox(w, h, w, clock ? 2 : 2.33, 3.2, 4, t.seed));
    b(plain, [worldBox(w + 0.9, 0.5, w + 0.9, 2).translate(0, 0.25, 0), frustum(w + 0.7, w + 0.7, w + 0.1, w + 0.1, 1.1, 2).translate(0, 0.5, 0)]);
    // contreforts d'angle à ressauts, bandeaux, corniche à corbeaux
    const cw = clock ? 0.5 : 0.95;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      b(plain, [worldBox(cw + 0.3, h * 0.45, cw + 0.3, 2).translate(0, h * 0.225, 0), frustum(cw + 0.3, cw + 0.3, cw, cw, 0.4, 2).translate(0, h * 0.45, 0), worldBox(cw, h * 0.55, cw, 2).translate(0, h * 0.725, 0)], sx * w / 2, 0, sz * w / 2);
      // pinacles
      b(plain, [worldBox(cw + 0.15, 1.5, cw + 0.15, 2).translate(0, 0.75, 0), frustum(cw + 0.35, cw + 0.35, 0, 0, clock ? 1 : 1.9, 2).translate(0, 1.5, 0)], sx * (w / 2 + 0.1), h + 0.5, sz * (w / 2 + 0.1));
      d(M.brass, new THREE.SphereGeometry(0.12, 8, 6), sx * (w / 2 + 0.1), h + (clock ? 3.05 : 3.95), sz * (w / 2 + 0.1));
    }
    for (let yy = 6.4; yy < h - 4; yy += 6.4) b(M.copper, [worldBox(w + 0.4, 0.28, w + 0.4, 3), worldBox(w + 0.6, 0.08, w + 0.6, 3).translate(0, 0.18, 0)], 0, yy, 0);
    b(M.copper, [worldBox(w + 0.5, 0.3, w + 0.5, 3).translate(0, h + 0.05, 0), worldBox(w + 1.0, 0.3, w + 1.0, 3).translate(0, h + 0.35, 0)]);
    const cb: THREE.BufferGeometry[] = []; for (let f = 0; f < 4; f++) for (let k = -3; k <= 3; k++) cb.push(worldBox(0.22, 0.5, 0.45, 2).translate((k / 3.6) * (w / 2), h - 0.3, -w / 2 - 0.2).rotateY((f * Math.PI) / 2)); d(plain, cb);
    b(x.roofs.get('verdigris')!, frustum(w + 0.5, w + 0.5, 0, 0, sp), 0, h + 0.5, 0);
    for (let f = 0; f < 4; f++) {
      const r = (f * Math.PI) / 2, zz = -(w / 2) * 0.82, yy = h + 0.5 + sp * 0.18, s = clock ? 0.6 : 1;
      // lucarnes de flèche
      b(plain, [worldBox(0.9 * s, 1.2 * s, 1.0, 2).translate(0, yy + 0.6 * s, zz + 0.45).rotateY(r)]);
      b(x.roofs.get('verdigris')!, frustum(1.25 * s, 1.3, 0, 0.9, 0.9 * s).translate(0, yy + 1.2 * s, zz + 0.4).rotateY(r));
      d(x.pane, worldBox(0.5 * s, 0.85 * s, 0.05, 1).translate(0, yy + 0.6 * s, zz - 0.06).rotateY(r));
    }
    if (clock) d(M.brass, turned([[0.14, -0.6], [0.1, 0], [0.22, 0.25], [0.06, 0.5], [0.04, 1.6], [0, 2]], 8), 0, h + 0.5 + sp, 0);
    // porte de service
    d(M.darkWood, worldBox(1.1, 2.2, 0.14, 1.5), 0, 1.4, -w / 2 - 0.12); b(plain, [worldBox(1.7, 0.25, 0.5, 2).translate(0, 2.65, 0), worldBox(0.25, 2.5, 0.5, 2).translate(-0.7, 1.3, 0), worldBox(0.25, 2.5, 0.5, 2).translate(0.7, 1.3, 0)], 0, 0, -w / 2);
    if (!clock) return;
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2, face = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({ map: clockTexture(), emissive: 0xffd8a0, emissiveIntensity: 0, roughness: 0.7 }); x.litMat(mat);
      face.add(new THREE.Mesh(new THREE.CircleGeometry(1.45, 40), mat), new THREE.Mesh(turned([[1.42, 0], [1.42, 0.12], [1.55, 0.2], [1.72, 0.12], [1.75, 0], [1.75, -0.2]], 40).rotateX(Math.PI / 2), M.brass));
      const hand = (w0: number, l: number, z: number) => { const g = new THREE.Group(), s = new THREE.Shape(); s.moveTo(-w0 / 2, -l * 0.18); s.lineTo(w0 / 2, -l * 0.18); s.lineTo(w0 * 0.35, l * 0.6); s.lineTo(w0 * 0.9, l * 0.72); s.lineTo(0, l); s.lineTo(-w0 * 0.9, l * 0.72); s.lineTo(-w0 * 0.35, l * 0.6); s.closePath(); g.add(new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: false }).translate(0, 0, z), M.blackIron)); face.add(g); return g; };
      clocks.push({ hour: hand(0.13, 0.85, 0.04), minute: hand(0.09, 1.25, 0.09) });
      const boss = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), M.brass); boss.position.z = 0.13; face.add(boss);
      const off = v3(0, 0, w / 2 + 0.06).applyAxisAngle(UP, a); face.rotation.y = a; face.position.set(t.x + off.x, t.top - 2.6, t.z + off.z); x.group.add(face);
      b(plain, worldBox(3.75, 3.75, 0.1, 2).translate(0, h - 2.6, w / 2 - 0.01).rotateY(a));
    }
  });
}

/** Lanterne du phare : galerie, montants, vitrage, coupole ; le feu reste visible de partout. */
export function buildBeacon(x: StructCtx, lampMat: THREE.Material) {
  const { c } = x, M = mats(), p = c.beacon, b = local(x.B, p.x, p.y, p.z, 0), d = local(x.D, p.x, p.y, p.z, 0), foot = c.towers.length ? 2.4 : 1.4;
  b(M.blackIron, turned([[0.32, -foot], [0.16, -foot + 0.5], [0.16, -1.35], [0.6, -1.05], [1.25, -0.95], [1.25, -0.82], [0, -0.82]], 12));
  ringRail(x.D, p.x, p.y - 0.82, p.z, 1.18, 0.7, 10);
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; b(M.blackIron, bar(v3(Math.cos(a) * 0.85, -0.85, Math.sin(a) * 0.85), v3(Math.cos(a) * 0.85, 0.85, Math.sin(a) * 0.85), 0.04, 5)); }
  b(M.blackIron, [-0.8, 0, 0.8].map((yy) => new THREE.TorusGeometry(0.85, 0.03, 4, 16).rotateX(Math.PI / 2).translate(0, yy, 0)));
  b(M.copper, turned([[1.08, 0.82], [1.0, 0.92], [0.7, 1.35], [0.25, 1.6], [0.2, 1.75], [0.3, 1.85], [0, 2.1]], 12)); d(M.brass, bar(v3(0, 2, 0), v3(0, 3.1, 0), 0.025, 5));
  b(M.brass, turned([[0.35, -0.85], [0.2, -0.75], [0.2, -0.6], [0.35, -0.55]], 10));
  const lamp = new THREE.Mesh(turned([[0, -0.55], [0.35, -0.5], [0.52, -0.2], [0.55, 0.05], [0.45, 0.35], [0.2, 0.55], [0, 0.6]], 14), lampMat); lamp.position.set(p.x, p.y, p.z); x.group.add(lamp);
}

/** Réverbère à gaz : fût cannelé, crosse d'allumeur, lanterne à quatre pans. */
export function streetLamp(x: StructCtx, px: number, pz: number) {
  const M = mats(), b = local(x.B, px, x.y, pz, 0), d = local(x.D, px, x.y, pz, 0);
  b(M.blackIron, turned([[0.24, 0], [0.24, 0.14], [0.15, 0.24], [0.17, 0.75], [0.08, 0.9], [0.065, 2.9], [0.11, 3.0], [0.05, 3.1], [0.05, 3.25]], 8));
  d(M.blackIron, [bar(v3(-0.36, 2.86, 0), v3(0.36, 2.86, 0), 0.02, 5), new THREE.SphereGeometry(0.04, 6, 5).translate(-0.37, 2.86, 0), new THREE.SphereGeometry(0.04, 6, 5).translate(0.37, 2.86, 0)]);
  b(M.brass, frustum(0.18, 0.18, 0.3, 0.3, 0.07, 1), 0, 3.24, 0);
  b(x.bulbs, frustum(0.24, 0.24, 0.36, 0.36, 0.46, 1), 0, 3.31, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) d(M.blackIron, bar(v3(sx * 0.13, 3.3, sz * 0.13), v3(sx * 0.19, 3.78, sz * 0.19), 0.014, 4));
  b(M.copper, [frustum(0.5, 0.5, 0.16, 0.16, 0.22, 1).translate(0, 3.77, 0), frustum(0.2, 0.2, 0.0, 0.0, 0.16, 1).translate(0, 3.99, 0)]);
  x.light(v3(px, x.y + 3.5, pz), x.y, 5.5);
}

/** Dalle du quai et ses garde-corps, puis les pontons. */
export function buildQuay(x: StructCtx) {
  const { c, B, D, y, pt } = x, M = mats(), P = c.port, pr = rightOf(P.yaw), o = pt(0, 0), b = local(B, o.x, y, o.z, P.yaw), d = local(D, o.x, y, o.z, P.yaw), L = P.halfLen, Z = P.depth;
  b(M.deck, worldBox(L * 2, 0.3, Z, 3), 0, -0.15, -Z / 2);
  b(M.rustIron, worldBox(L * 2 - 0.1, 1.1, Z - 0.1, 3), 0, -0.85, -Z / 2);
  // rive de cuivre, tore de laiton, chasse-roue
  b(M.copper, [worldBox(L * 2 + 0.5, 0.95, 0.25, 3).translate(0, -0.75, -Z - 0.08), worldBox(0.25, 0.95, Z, 3).translate(L + 0.08, -0.75, -Z / 2), worldBox(0.25, 0.95, Z, 3).translate(-L - 0.08, -0.75, -Z / 2)]);
  b(M.brass, [worldBox(L * 2 + 0.7, 0.1, 0.36, 2).translate(0, -1.27, -Z - 0.1), worldBox(0.36, 0.1, Z, 2).translate(L + 0.1, -1.27, -Z / 2), worldBox(0.36, 0.1, Z, 2).translate(-L - 0.1, -1.27, -Z / 2)]);
  for (let l = -L + 0.3; l <= L; l += Math.max(1, (L * 2 - 0.6) / Math.round((L * 2) / 8))) b(M.iron, [worldBox(0.24, 1.0, Z, 3).translate(l, -1.9, -Z / 2), worldBox(0.7, 0.12, Z, 3).translate(l, -2.42, -Z / 2)]);
  for (let a = 1; a < Z; a += 6) b(M.iron, [worldBox(L * 2, 0.8, 0.24, 3).translate(0, -1.8, -a), worldBox(L * 2, 0.1, 0.6, 3).translate(0, -2.24, -a)]);
  const lats = c.piers.map((p) => (p.root.x - P.root.x) * pr.x + (p.root.z - P.root.z) * pr.z).sort((p, q) => p - q);
  let from = -L + 0.05;
  for (const g of lats) { railing(B, D, pt(Z - 0.06, from), pt(Z - 0.06, g - 2.2)); from = g + 2.2; }
  railing(B, D, pt(Z - 0.06, from), pt(Z - 0.06, L - 0.05));
  for (const s of [-1, 1]) {
    railing(B, D, pt(0.06, s * (L - 0.05)), pt(Z - 0.06, s * (L - 0.05)));
    const l0 = Math.min(s * c.half, s * L), l1 = Math.max(s * c.half, s * L);
    if (l1 - l0 > 0.3) railing(B, D, pt(0.06, l0), pt(0.06, l1));
  }
  // caniveau et rail de grue le long du quai
  for (const a of [Z - 1.4, Z - 2.8]) d(M.iron, worldBox(L * 2 - 1, 0.05, 0.09, 2), 0, 0.025, -a);
  buildPiers(x);
}

let protos: Record<string, THREE.Group> | null = null;
function facilityProto(kind: 'coal' | 'water' | 'gas'): THREE.Object3D {
  if (!protos) { protos = { coal: chute(), water: pipeStand(0x3d6a7a, 'EAU', 'Eau et lest (payant)'), gas: pipeStand(0x9a8430, 'GAZ', 'Bouteilles des brûleurs') }; for (const g of Object.values(protos)) bakeStatic(g); }
  return protos[kind].clone();
}

function buildPiers(x: StructCtx) {
  const { c, B, D, y } = x, M = mats();
  c.piers.forEach((p) => {
    const r = rightOf(p.yaw), b = local(B, p.root.x, y, p.root.z, p.yaw), d = local(D, p.root.x, y, p.root.z, p.yaw), L = p.length, w = p.width / 2;
    const at = (a: number, s: number, yy = 0) => v3(p.root.x + p.dir.x * a + r.x * s, y + yy, p.root.z + p.dir.z * a + r.z * s);
    b(M.deck, worldBox(p.width, 0.14, L, 3), 0, -0.07, -L / 2);
    for (const s of [-1, 1]) { b(M.rustIron, [worldBox(0.24, 0.62, L, 3).translate(s * (w + 0.02), -0.36, -L / 2), worldBox(0.46, 0.1, L, 3).translate(s * (w - 0.02), -0.68, -L / 2)]); }
    b(M.rustIron, worldBox(p.width + 0.28, 0.62, 0.2, 3), 0, -0.36, -L);
    // poutre-console en treillis, contrebutée sous le quai
    const n = 8, low = (a: number) => -4.6 + 3.3 * (a / L), S = 1.6, A = (k: number) => (k / n) * (L - 0.6);
    for (const s of [-S, S]) {
      b(M.rustIron, [beam(v3(s, low(0), 0.3), v3(s, low(L), -L + 0.4), 0.28, 0.34), beam(v3(s, low(0), 0.3), v3(s, -2.3, 7), 0.3, 0.36), beam(v3(s, low(0) - 0.15, 0.2), v3(s, -1.2, 0.2), 0.36, 0.36)]);
      for (let k = 0; k < n; k++) {
        b(M.rustIron, beam(v3(s, -0.65, -A(k)), v3(s, low(A(k + 1)), -A(k + 1)), 0.16, 0.18));
        b(M.iron, beam(v3(s, -0.65, -A(k + 1)), v3(s, low(A(k + 1)), -A(k + 1)), 0.18, 0.18));
        d(M.iron, worldBox(0.08, 0.5, 0.5, 1), s, low(A(k + 1)) + 0.1, -A(k + 1));
      }
    }
    for (let k = 0; k <= n; k++) { b(M.iron, [worldBox(p.width, 0.3, 0.16, 2).translate(0, -0.5, -A(k)), beam(v3(-S, low(A(k)), -A(k)), v3(S, low(A(k)), -A(k)), 0.16, 0.16)]); if (k < n) d(M.iron, bar(v3(-S, low(A(k)), -A(k)), v3(S, low(A(k + 1)), -A(k + 1)), 0.04, 5)); }
    // garde-corps côté opposé au mouillage + bout
    railing(B, D, at(0, -w + 0.05), at(L - 0.05, -w + 0.05)); railing(B, D, at(L - 0.05, -w + 0.05), at(L - 0.05, w - 0.05));
    const G = PIER_GANGWAY;
    for (let a = 3; a <= L - 1; a += 3) {
      if (a > G.a0 - 0.6 && a < G.a1 + 0.6) continue;
      // bittes d'amarrage à double tête, filin lové, défenses de cordage sur la rive
      b(M.blackIron, turned([[0.24, 0], [0.24, 0.06], [0.13, 0.12], [0.11, 0.42], [0.21, 0.5], [0.21, 0.58], [0, 0.63]], 10), w - 0.28, 0, -a);
      d(M.darkWood, new THREE.CapsuleGeometry(0.15, 0.6, 3, 8), w + 0.27, -0.5, -a - 0.9); d(M.blackIron, bar(v3(w + 0.27, -0.1, -a - 0.9), v3(w + 0.02, 0.0, -a - 0.9), 0.02, 4));
      if ((a / 3) % 3 === 1) d(x.linen, [0.3, 0.24, 0.18].map((q, i) => new THREE.TorusGeometry(q, 0.035, 5, 16).rotateX(Math.PI / 2).translate(0, 0.035 + (i === 1 ? 0.05 : 0), 0)), w - 0.8, 0, -a - 0.6);
    }
    // passerelle vers le flanc du navire amarré
    const gs = (G.s0 + G.s1) / 2, gl = G.s1 - G.s0, ga = (G.a0 + G.a1) / 2;
    b(M.deck, worldBox(gl, 0.12, G.a1 - G.a0, 2), gs, -0.06, -ga);
    for (const a of [G.a0, G.a1]) {
      railing(B, D, at(a, G.s0 + 0.08), at(a, G.s1 - 0.06), 1.05, true, M.brass);
      b(M.rustIron, worldBox(gl, 0.24, 0.12, 2), gs, -0.2, -a);
      d(M.rustIron, beam(v3(G.s0 - 0.1, -1.5, -a), v3(G.s1 - 0.3, -0.3, -a), 0.12, 0.14)); d(M.iron, worldBox(0.3, 1.1, 0.12, 1), G.s0 - 0.1, -1.0, -a);
    }
    for (const a of [G.a0 + 1, ga, G.a1 - 1]) b(M.rustIron, worldBox(gl, 0.18, 0.12, 2), gs, -0.2, -a);
    // portique « QUAI n »
    for (const s of [-1, 1]) {
      b(M.blackIron, turned([[0.3, 0], [0.3, 0.16], [0.18, 0.28], [0.2, 0.8], [0.12, 0.95], [0.1, 3.4], [0.2, 3.55], [0.2, 3.66]], 10), s * 2.25, 0, -1.2);
      d(M.brass, new THREE.SphereGeometry(0.17, 10, 8), s * 2.25, 3.8, -1.2);
      d(M.blackIron, new THREE.TorusGeometry(0.42, 0.03, 5, 14, Math.PI / 2).rotateZ(s > 0 ? Math.PI / 2 : 0).translate(s * (s > 0 ? 1.73 : 1.73), 2.95, 0), 0, 0, -1.2);
    }
    b(M.blackIron, [new THREE.TorusGeometry(2.25, 0.07, 6, 28, Math.PI).translate(0, 3.6, 0), new THREE.TorusGeometry(1.95, 0.045, 5, 24, Math.PI).translate(0, 3.6, 0), bar(v3(-2.25, 3.55, 0), v3(2.25, 3.55, 0), 0.06, 6)], 0, 0, -1.2);
    for (let k = 1; k < 10; k++) { const a = (k / 10) * Math.PI; d(M.blackIron, bar(v3(Math.cos(a) * 1.95, 3.6 + Math.sin(a) * 1.95, 0), v3(Math.cos(a + 0.12) * 2.25, 3.6 + Math.sin(a + 0.12) * 2.25, 0), 0.025, 4), 0, 0, -1.2); }
    d(M.brass, turned([[0.1, 0], [0.18, 0.15], [0.05, 0.35], [0, 0.7]], 8), 0, 5.88, -1.2);
    const sign = new THREE.Group(), sm = new THREE.MeshStandardMaterial({ map: plaqueTexture(`QUAI ${p.number}`, '#9a6a32', '#1d1408'), metalness: 0.3, roughness: 0.55 });
    for (const face of [0, Math.PI]) { const pl = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65), sm); pl.rotation.y = face; pl.position.z = face ? -0.05 : 0.05; sign.add(pl); }
    b(M.blackIron, worldBox(2.75, 0.8, 0.07, 1), 0, 3.0, -1.2); d(M.blackIron, [-1, 1].map((s) => bar(v3(s * 1.1, 3.38, 0), v3(s * 1.1, 3.55, 0), 0.03, 5)), 0, 0, -1.2);
    const gate = at(1.2, 0, 3.0); sign.position.copy(gate); sign.rotation.y = p.yaw; x.group.add(sign);
  });
}

export const facility = (kind: 'coal' | 'water' | 'gas') => facilityProto(kind);

/** Trémie à charbon : pylône, cône de tôle, couloir articulé vers le navire (côté +x). */
function chute(): THREE.Group {
  const M = mats(), g = new THREE.Group(), add = (m: THREE.Material, ...q: THREE.BufferGeometry[]) => { for (const k of q) g.add(mesh(k, m)); };
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(M.rustIron, beam(v3(sx * 0.32, 0, sz * 0.32), v3(sx * 0.42, 3.3, sz * 0.42), 0.09, 0.09, 1));
  for (let k = 0; k < 3; k++) for (const s of [-1, 1]) { const y0 = 0.3 + k, y1 = y0 + 0.95; add(M.iron, bar(v3(-0.34, y0, s * 0.35), v3(0.36, y1, s * 0.37), 0.025, 5), bar(v3(s * 0.35, y1, -0.36), v3(s * 0.35, y0, 0.36), 0.025, 5)); }
  add(M.rustIron, worldBox(0.95, 0.12, 0.95, 1).translate(0, 3.3, 0), frustum(0.6, 0.6, 1.8, 1.8, 1.1, 2).translate(0, 3.35, 0), worldBox(1.86, 0.1, 1.86, 1).translate(0, 4.35, 0), worldBox(0.5, 0.5, 0.5, 1).translate(0, 3.1, 0));
  add(M.brass, ...[-1, 1].flatMap((s) => [worldBox(1.95, 0.1, 0.06, 1).translate(0, 4.45, s * 0.93), worldBox(0.06, 0.1, 1.95, 1).translate(s * 0.93, 4.45, 0)]));
  add(M.coal, lump(0.82, 4, 0.42, 0.2, 2).translate(0, 4.4, 0), lump(0.3, 9, 0.8, 0.3).translate(0.3, 4.65, 0.2));
  // couloir : fond et deux joues, tenu par deux chaînes
  const a = v3(0.2, 3.05, 0), e = v3(2.0, 2.25, 0);
  add(M.iron, beam(a, e, 0.5, 0.05, 1), ...[-1, 1].map((s) => beam(a.clone().add(v3(0.02, 0.13, s * 0.25)), e.clone().add(v3(0.02, 0.13, s * 0.25)), 0.04, 0.26, 1)));
  add(M.blackIron, ...[-1, 1].map((s) => bar(v3(0.85, 4.35, s * 0.25), v3(1.75, 2.62, s * 0.25), 0.018, 4)), bar(v3(-0.42, 2.4, 0.42), v3(-0.75, 1.5, 0.42), 0.025, 6)); add(M.brass, new THREE.SphereGeometry(0.06, 8, 6).translate(-0.76, 1.46, 0.42));
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.25), new THREE.MeshStandardMaterial({ map: plaque2Texture('CHARBON', 'Remplir la soute (payant)'), metalness: 0.4, roughness: 0.5 }));
  add(M.blackIron, worldBox(0.78, 0.31, 0.03, 1).translate(0, 1.2, 0.4)); plate.position.set(0, 1.2, 0.42); g.add(plate);
  return g;
}

/** Borne : colonne bridée, vanne à volant, tuyau lové sur son crochet et raccordé. */
function pipeStand(color: number, label: string, hint: string): THREE.Group {
  const M = mats(), g = new THREE.Group(), paint = new THREE.MeshStandardMaterial({ color, metalness: 0.25, roughness: 0.5 });
  const add = (m: THREE.Material, ...q: THREE.BufferGeometry[]) => { for (const k of q) g.add(mesh(k, m)); };
  add(paint, turned([[0.27, 0], [0.27, 0.07], [0.15, 0.12], [0.14, 1.15], [0.22, 1.2], [0.22, 1.28], [0.16, 1.32], [0.12, 1.42], [0, 1.45]], 14));
  add(M.brass, new THREE.TorusGeometry(0.2, 0.025, 6, 18).rotateX(Math.PI / 2).translate(0, 1.6, 0), bar(v3(0, 1.4, 0), v3(0, 1.63, 0), 0.03), bar(v3(-0.2, 1.6, 0), v3(0.2, 1.6, 0), 0.014, 5), bar(v3(0, 1.6, -0.2), v3(0, 1.6, 0.2), 0.014, 5), new THREE.CylinderGeometry(0.075, 0.075, 0.22, 10).rotateZ(Math.PI / 2).translate(0.2, 0.95, 0));
  add(M.brass, ...[0, 1, 2, 3, 4, 5].map((k) => new THREE.CylinderGeometry(0.02, 0.02, 0.05, 6).translate(Math.cos(k * 1.047) * 0.22, 0.09, Math.sin(k * 1.047) * 0.22)));
  add(M.blackIron, bar(v3(-0.1, 1.1, 0), v3(-0.36, 1.12, 0), 0.025, 5), bar(v3(-0.36, 1.12, 0), v3(-0.38, 1.22, 0), 0.025, 5));
  add(M.blackIron, ...[0, 1, 2].map((k) => new THREE.TorusGeometry(0.26 + k * 0.012, 0.035, 6, 20).rotateY(Math.PI / 2).translate(-0.24 - k * 0.06, 0.84, 0)), tube([v3(0.3, 0.95, 0), v3(0.42, 0.7, 0.05), v3(0.3, 0.2, 0.22), v3(-0.05, 0.12, 0.3), v3(-0.3, 0.35, 0.2), v3(-0.36, 0.6, 0.08)], 0.035, 26, 7));
  add(M.brass, tube([v3(-0.36, 0.62, -0.1), v3(-0.38, 0.4, -0.16), v3(-0.38, 0.28, -0.18)], 0.045, 8, 8));
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.175), new THREE.MeshStandardMaterial({ map: plaque2Texture(label, hint), metalness: 0.4, roughness: 0.5 }));
  add(M.blackIron, worldBox(0.55, 0.22, 0.04, 1).translate(0, 0.78, 0.15)); plate.position.set(0, 0.78, 0.175); g.add(plate);
  return g;
}

/** Halle : colonnes de fonte, fermes en arc, voûte de cuivre à joints debout, lanterneau et pignons vitrés. */
export function buildHubFrame(x: StructCtx) {
  const { c, y, pt } = x, M = mats(), H = c.hub, o = pt(0, 0), b = local(x.B, o.x, y, o.z, c.port.yaw), d = local(x.D, o.x, y, o.z, c.port.yaw);
  const span = H.halfLen + 4.5, colH = 7, mid = -H.depth / 2, rad = H.depth / 2 + 0.3, K = 0.55, base = colH + 0.6;
  const arc = (r: number, a: number) => v3(0, base + Math.sin(a) * r * K, mid + Math.cos(a) * r);
  for (let l = -span; l <= span + 0.01; l += 9) {
    for (const [a, s] of [[0.5, -1], [H.depth - 0.4, 1]]) {
      b(M.blackIron, turned([[0.36, 0], [0.36, 0.2], [0.24, 0.35], [0.26, 1.0], [0.18, 1.15], [0.15, colH - 0.6], [0.24, colH - 0.5], [0.18, colH - 0.4], [0.36, colH - 0.05], [0.36, colH]], 12), l, 0, -a);
      d(M.brass, [new THREE.TorusGeometry(0.2, 0.035, 6, 16).rotateX(Math.PI / 2).translate(0, 1.15, 0), new THREE.TorusGeometry(0.22, 0.04, 6, 16).rotateX(Math.PI / 2).translate(0, colH - 0.55, 0)], l, 0, -a);
      // goussets ajourés sous la sablière et vers la ferme
      for (const q of [-1, 1]) if (Math.abs(l + q) < span) d(M.blackIron, [tube([v3(0, colH - 1.7, 0), v3(q * 0.35, colH - 0.75, 0), v3(q * 1.5, colH - 0.08, 0)], 0.05, 10, 5), new THREE.TorusGeometry(0.22, 0.03, 5, 14).translate(q * 0.42, colH - 0.36, 0)], l, 0, -a);
      d(M.blackIron, tube([v3(0, colH - 1.7, 0), v3(0, colH - 0.7, s * 0.4), v3(0, colH + 0.2, s * 1.6)], 0.05, 10, 5), l, 0, -a);
    }
    // ferme : deux membrures en arc et treillis, tirant et poinçon
    const n = 16, r1 = rad - 0.2, r0 = rad - 0.75, g: THREE.BufferGeometry[] = [], w: THREE.BufferGeometry[] = [];
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI, e = ((i + 1) / n) * Math.PI; g.push(beam(arc(r1, a), arc(r1, e), 0.18, 0.12), beam(arc(r0, a), arc(r0, e), 0.14, 0.1)); w.push(bar(arc(r1, a), arc(r0, e), 0.03, 4), bar(arc(r0, a), arc(r1, a), 0.03, 4)); }
    b(M.blackIron, g, l, 0, 0); d(M.blackIron, w, l, 0, 0);
    d(M.blackIron, [bar(v3(0, base + 0.1, mid - r0), v3(0, base + 0.1, mid + r0), 0.03, 5), bar(v3(0, base + 0.1, mid), arc(r0, Math.PI / 2), 0.03, 5)], l, 0, 0);
  }
  for (const a of [0.5, H.depth - 0.4]) {
    b(M.rustIron, [worldBox(span * 2 + 0.8, 0.6, 0.2, 3).translate(0, colH + 0.3, -a), worldBox(span * 2 + 0.8, 0.12, 0.5, 3).translate(0, colH + 0.05, -a), worldBox(span * 2 + 0.8, 0.12, 0.5, 3).translate(0, colH + 0.6, -a)]);
    // lambrequin découpé
    const e = a < 1 ? 0.24 : -0.24, s = new THREE.Shape(); s.moveTo(-0.26, 0); s.lineTo(0.26, 0); s.lineTo(0.26, -0.28); s.lineTo(0, -0.5); s.lineTo(-0.26, -0.28); s.closePath();
    const g0 = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: false }), g: THREE.BufferGeometry[] = []; for (let l = -span; l < span; l += 0.56) g.push(g0.clone().translate(l + 0.28, colH, -a + e)); d(M.copper, g);
  }
  for (const a of [0.12, 0.26, 0.4, 0.6, 0.74, 0.88]) { const p = arc(rad - 0.12, a * Math.PI); d(M.blackIron, worldBox(span * 2, 0.12, 0.12, 2), 0, p.y, p.z); }
  // couverture : le motif suit l'arc, joints debout dans la pente
  const len = span * 2 + 1.6;
  const shell = (r: number, a0: number, a1: number, down: boolean) => {
    const g = new THREE.PlaneGeometry(len, 1, 1, 14), p = g.attributes.position, uv = g.attributes.uv, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) { const a = a0 + (a1 - a0) * (p.getY(i) + 0.5), q = arc(r, a), X = p.getX(i); p.setXYZ(i, X, q.y, q.z); const s = v3(0, Math.sin(a) / K, Math.cos(a)).normalize().multiplyScalar(down ? -1 : 1); n.setXYZ(i, s.x, s.y, s.z); uv.setXY(i, X / 3, (a * rad * 0.8) / 3); }
    const ix = g.index!; const A = v3(0, 0, 0).fromBufferAttribute(p, ix.getX(0)), E = v3(0, 0, 0).fromBufferAttribute(p, ix.getX(1)), F = v3(0, 0, 0).fromBufferAttribute(p, ix.getX(2));
    const out = E.sub(A).cross(F.sub(A)).dot(v3(0, n.getY(ix.getX(0)), n.getZ(ix.getX(0)))) > 0;
    if (!out) for (let i = 0; i < ix.count; i += 3) { const t = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, t); }
    return g;
  };
  const cu = x.roofs.get('copper')!;
  b(cu, [shell(rad, -0.03, 1.35, false), shell(rad, Math.PI - 1.35, Math.PI + 0.03, false)]);
  b(M.darkWood, [shell(rad - 0.08, -0.03, 1.35, true), shell(rad - 0.08, Math.PI - 1.35, Math.PI + 0.03, true)]);
  // lanterneau : deux versants vitrés sur costières
  const e0 = arc(rad, 1.35), hw = e0.z - mid, ty = e0.y;
  b(M.blackIron, [-1, 1].map((s) => worldBox(len, 0.5, 0.1, 2).translate(0, ty + 0.18, mid + s * hw)));
  const gl = new THREE.PlaneGeometry(len, Math.hypot(hw + 0.1, 0.8)), pit = Math.atan2(0.8, hw + 0.1);
  for (const s of [-1, 1]) b(M.glass, gl.clone().rotateX(-Math.PI / 2 + 0).rotateX(s * pit), 0, ty + 0.83, mid + (s * hw) / 2);
  const bars: THREE.BufferGeometry[] = []; for (let l = -len / 2; l <= len / 2 + 0.01; l += len / 44) for (const s of [-1, 1]) bars.push(bar(v3(l, ty + 0.43, mid + s * hw), v3(l, ty + 1.24, mid), 0.03, 4));
  d(M.blackIron, bars); b(M.copper, worldBox(len + 0.1, 0.1, 0.35, 2), 0, ty + 1.26, mid);
  // pignons vitrés rayonnants
  for (const s of [-1, 1]) {
    const X = s * (len / 2 - 0.12), g = new THREE.CircleGeometry(rad - 0.1, 28, 0, Math.PI).scale(1, K, 1).rotateY(Math.PI / 2); b(M.glass, g, X, base, mid);
    const f: THREE.BufferGeometry[] = []; for (let i = 0; i < 20; i++) f.push(beam(arc(rad - 0.05, (i / 20) * Math.PI), arc(rad - 0.05, ((i + 1) / 20) * Math.PI), 0.2, 0.22)); b(M.blackIron, f, X, 0, 0);
    const m: THREE.BufferGeometry[] = []; for (let i = 1; i < 9; i++) m.push(bar(arc(1.4, (i / 9) * Math.PI), arc(rad - 0.1, (i / 9) * Math.PI), 0.035, 4)); for (const q of [1.4, 4]) for (let i = 0; i < 12; i++) m.push(bar(arc(q, (i / 12) * Math.PI), arc(q, ((i + 1) / 12) * Math.PI), 0.035, 4)); d(M.blackIron, m, X, 0, 0);
    b(M.rustIron, worldBox(0.24, 0.5, rad * 2, 3), X, base - 0.3, mid);
  }
  for (const [a, s] of [[H.depth + 0.5, -1], [-0.5, 1]]) {
    b(M.rustIron, worldBox(16.6, 2.0, 0.14, 3), 0, colH + 1.55, -a); const f: THREE.BufferGeometry[] = [];
    for (const q of [-1, 1]) f.push(worldBox(16.9, 0.14, 0.28, 2).translate(0, colH + 1.55 + q, -a), worldBox(0.14, 2.1, 0.28, 2).translate(q * 8.35, colH + 1.55, -a), turned([[0.16, 0], [0.1, 0.15], [0.22, 0.4], [0, 0.75]], 10).translate(q * 8.35, colH + 2.6, -a), bar(v3(q * 6, colH + 2.4, -a - s * -0.05), v3(q * 6, arc(rad, s < 0 ? Math.PI - 0.6 : 0.6).y, arc(rad, s < 0 ? Math.PI - 0.6 : 0.6).z), 0.05, 5));
    b(M.brass, f);
  }
}

/** Les Haubans : la ville est tenue par des câbles à une vieille tour voisine. */
export function buildStays(x: StructCtx) {
  const { c, B, D, y } = x, M = mats(), a = c.anchor!, toA = v3(a.x - c.center.x, 0, a.z - c.center.z);
  const out = Math.abs(toA.x) > Math.abs(toA.z) ? v3(Math.sign(toA.x), 0, 0) : v3(0, 0, Math.sign(toA.z)), lat = v3(-out.z, 0, out.x);
  for (const yy of [a.top - 1.6, a.top - 6]) B.add(M.rustIron, placed(worldBox(a.w + 1.4, 1.8, a.d + 1.4, 3), a.x, yy, a.z), placed(worldBox(a.w + 1.8, 0.2, a.d + 1.8, 3), a.x, yy + 0.95, a.z), placed(worldBox(a.w + 1.8, 0.2, a.d + 1.8, 3), a.x, yy - 0.95, a.z));
  const off = (out.x ? a.w : a.d) / 2 + 0.7;
  for (const k of [-1, -0.33, 0.33, 1]) for (const [yy, dl] of [[a.top - 1.6, 0], [a.top - 6, 0.9]]) {
    const p0 = v3(c.center.x, y - 0.6, c.center.z).addScaledVector(out, c.half + 0.5).addScaledVector(lat, k * (c.half - 6) + dl);
    const p1 = v3(a.x, yy, a.z).addScaledVector(out, -off).addScaledVector(lat, k * 7 + dl * 0.6);
    const u = p1.clone().sub(p0).normalize(), q = p0.clone().addScaledVector(u, 2.2);
    B.add(M.blackIron, bar(p0, p1, 0.12, 6));
    // chape et ridoir au rebord, œillet à la tour
    B.add(M.iron, placed(worldBox(out.x ? 0.9 : 0.5, 1.3, out.x ? 0.5 : 0.9, 1), p0.x - out.x * 0.2, p0.y - 0.2, p0.z - out.z * 0.2)); B.add(M.brass, bar(p0.clone().addScaledVector(u, 0.8), q, 0.24, 8)); D.add(M.iron, new THREE.SphereGeometry(0.42, 10, 8).translate(p1.x, p1.y, p1.z));
  }
}

/** Cale sèche suspendue sous le rebord : carcasse d'un dirigeable en construction. */
export function buildDrydock(x: StructCtx) {
  const { c, B, D, y } = x, M = mats(), d = c.drydock!, f = forwardOf(d.yaw), fv = v3(f.x, 0, f.z);
  const out = v3(d.pos.x - c.center.x, 0, d.pos.z - c.center.z); out.addScaledVector(fv, -out.dot(fv)).normalize();
  const edge = v3(c.center.x, 0, c.center.z).addScaledVector(out, c.half), along = (d.pos.x - c.center.x) * fv.x + (d.pos.z - c.center.z) * fv.z;
  const P = (a: number, o: number, yy: number) => edge.clone().addScaledVector(fv, along + a).addScaledVector(out, o).setY(yy);
  const top = y - 3.3, half = d.length / 2, o0 = 9, cy = d.pos.y, keel = cy - 3.7;
  const ring = (a: number) => 0.8 + 3.0 * Math.sqrt(Math.max(0, 1 - (a / half) ** 2)), at = (a: number, ang: number, e = 0) => P(a, o0 + Math.cos(ang) * (ring(a) + e), cy - Math.sin(ang) * (ring(a) + e));
  // portiques en porte-à-faux ancrés sous la dalle, haubanés à des mâts sur le rebord
  for (const a of [-16, 0, 16]) {
    B.add(M.rustIron, ...girder(P(a, -6, top), P(a, 17, top), 0.7, 0.95), beam(P(a, 0.2, top - 4.5), P(a, 6, top - 0.4), 0.35, 0.35), beam(P(a, -1, top - 0.4), P(a, 0.2, top - 4.7), 0.35, 0.35), beam(P(a, -0.7, y), P(a, -0.7, y + 9), 0.4, 0.4));
    B.add(M.blackIron, bar(P(a, -0.7, y + 8.8), P(a, 16.5, top + 0.45), 0.05, 5), bar(P(a, -0.7, y + 8.8), P(a, 8, top + 0.45), 0.05, 5), bar(P(a, -0.7, y + 8.8), P(a, -7, y), 0.05, 5));
    D.add(M.brass, new THREE.SphereGeometry(0.3, 10, 8).translate(P(a, -0.7, 0).x, y + 9.1, P(a, -0.7, 0).z));
    // palans tenant la carcasse sous la quille
    for (const s of [-1, 1]) { const hang = P(a, o0 + s * (ring(a) + 0.6), top - 0.4), low = P(a, o0 + s * (ring(a) + 0.6), keel - 0.2); B.add(M.blackIron, bar(hang, low, 0.06, 5)); D.add(M.iron, bar(hang.clone().setY(top - 1), hang.clone().setY(top - 1.7), 0.2, 8)); }
    B.add(M.rustIron, beam(P(a, o0 - ring(a) - 0.9, keel - 0.35), P(a, o0 + ring(a) + 0.9, keel - 0.35), 0.4, 0.4));
  }
  for (const o of [1.5, 9, 16.6]) B.add(M.rustIron, beam(P(-17, o, top + 0.55), P(17, o, top + 0.55), 0.3, 0.35));
  // quille, étrave, étambot, couples et lisses
  B.add(M.darkWood, beam(P(-half, o0, keel), P(half, o0, keel), 0.5, 0.7), beam(P(half - 0.2, o0, keel), P(half + 1.2, o0, cy + 1.3), 0.4, 0.5), beam(P(-half + 0.2, o0, keel), P(-half - 0.5, o0, cy + 1.3), 0.4, 0.5));
  const ribs: number[] = []; for (let a = -half + 2; a <= half - 1.9; a += 2.4) ribs.push(a);
  for (const a of ribs) {
    const n = 12, A0 = -0.35, A1 = Math.PI + 0.35;
    for (let i = 0; i < n; i++) B.add(M.darkWood, beam(at(a, A0 + ((A1 - A0) * i) / n), at(a, A0 + ((A1 - A0) * (i + 1)) / n), 0.2, 0.32, 2));
    B.add(M.darkWood, beam(P(a, o0, keel), at(a, Math.PI / 2, -0.1), 0.3, 0.3, 2), beam(at(a, 0), at(a, Math.PI), 0.16, 0.2, 2));
  }
  for (const ang of [-0.3, 0.35, 0.8, Math.PI - 0.8, Math.PI - 0.35, Math.PI + 0.3]) for (let i = 0; i + 1 < ribs.length; i++) B.add(M.darkWood, beam(at(ribs[i], ang, -0.12), at(ribs[i + 1], ang, -0.12), 0.14, 0.2, 2));
  // bordage déjà posé sur la moitié avant, virures décalées
  const pl = ribs.filter((a) => a > -half * 0.25); let row = 0;
  for (let ang = 0.62; ang < Math.PI - 0.55; ang += 0.155, row++) for (let i = (row * 5) % 3; i + 1 < pl.length; i++) B.add(M.deck, beam(at(pl[i], ang, 0.2), at(pl[i + 1], ang, 0.2), Math.max(0.2, ring(pl[i]) * 0.15), 0.06, 2).applyMatrix4(new THREE.Matrix4()));
  // passerelle des charpentiers, garde-corps, établi, lampes
  const w0 = o0 - 5, wy = cy + 2.4;
  B.add(M.deck, beam(P(-half, w0, wy), P(half, w0, wy), 1.4, 0.12)); railing(B, D, P(-half, w0 - 0.65, wy + 0.06), P(half, w0 - 0.65, wy + 0.06));
  for (const a of [-half + 0.5, -10, 0, 10, half - 0.5]) { for (const s of [-0.62, 0.62]) B.add(M.blackIron, bar(P(a, w0 + s, wy), P(a, w0 + s, top + 0.4), 0.035, 5)); B.add(M.rustIron, beam(P(a, w0 - 0.7, wy - 0.12), P(a, w0 + 0.7, wy - 0.12), 0.14, 0.16)); }
  for (const o of [w0 - 0.62, w0 + 0.62]) B.add(M.rustIron, beam(P(-half, o, top + 0.45), P(half, o, top + 0.45), 0.14, 0.18));
  D.add(M.darkWood, beam(P(3, w0 - 0.35, wy + 0.9), P(5, w0 - 0.35, wy + 0.9), 0.5, 0.07, 1), ...[3.1, 4.9].map((a) => beam(P(a, w0 - 0.35, wy), P(a, w0 - 0.35, wy + 0.88), 0.4, 0.07, 1)));
  for (let k = 0; k < 6; k++) D.add(M.deck, beam(P(-9 + k * 0.1, w0 - 0.3 + (k % 2) * 0.24, wy + 0.1 + Math.floor(k / 2) * 0.07), P(-5 + k * 0.1, w0 - 0.3 + (k % 2) * 0.24, wy + 0.1 + Math.floor(k / 2) * 0.07), 0.2, 0.06, 1));
  // échelle de la dalle à la passerelle
  for (const s of [-0.25, 0.25]) D.add(M.blackIron, bar(P(-half + 2 + s, 0.45, y + 1), P(-half + 2 + s, 0.45, wy + 0.06), 0.03, 5));
  for (let yy = wy + 0.4; yy < y + 0.9; yy += 0.4) D.add(M.blackIron, bar(P(-half + 1.75, 0.45, yy), P(-half + 2.25, 0.45, yy), 0.02, 4));
  B.add(M.deck, beam(P(-half + 2, 0.2, wy), P(-half + 2, w0, wy), 1.2, 0.12)); railing(D, D, P(-half + 2.55, 0.2, wy + 0.06), P(-half + 2.55, w0 - 0.7, wy + 0.06), 1, false); B.add(M.blackIron, bar(P(-half + 2.5, 0.3, wy), P(-half + 2.5, 0.3, top), 0.035, 5), bar(P(-half + 1.5, 0.3, wy), P(-half + 1.5, 0.3, top), 0.035, 5));
  for (const a of [-12, 12]) { const q = P(a, w0 - 0.5, wy + 2.2); B.add(x.bulbs, new THREE.SphereGeometry(0.13, 8, 6).translate(q.x, q.y, q.z)); D.add(M.blackIron, bar(q.clone().setY(wy), q, 0.03, 5), placed(new THREE.ConeGeometry(0.3, 0.2, 10, 1, true), q.x, q.y + 0.12, q.z)); x.light(q, wy, 2.2); }
}
