import * as THREE from 'three';
import { mats } from './materials';
import { worldBox, beam, bar, tube, turned, frustum, lump } from './geo';
import { local, propeller, tree, ringRail, type BuildCtx } from './Buildings';
import type { CityDef } from '../../shared/sim/worldGen';

/** Place centrale : chaque ville la décore à sa manière. */

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export function buildPlaza(x: BuildCtx, c: CityDef, half: number, tile: THREE.Material) {
  const M = mats(), y = x.y, oz = c.hasClock ? 6 : 0, small = half < 10;
  const b = local(x.B, c.center.x, y, c.center.z + oz, 0), d = local(x.D, c.center.x, y, c.center.z + oz, 0);
  const b0 = local(x.B, c.center.x, y, c.center.z, 0);
  b0(tile, worldBox(half * 2, 0.07, half * 2, 6), 0, 0.035, 0);
  for (let f = 0; f < 4; f++) b0(M.stone, worldBox(half * 2 + 0.5, 0.1, 0.35, 2).translate(0, 0.05, -half - 0.05).rotateY((f * Math.PI) / 2));
  // rosace de pavage autour du monument
  if (!small) for (const r of [3.6, 6.2]) b(M.stone, new THREE.RingGeometry(r, r + 0.3, 48).rotateX(-Math.PI / 2), 0, 0.078, 0);
  const benches = (r: number, n: number) => {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + 0.4, s = local(x.B, c.center.x + Math.cos(a) * r, y + 0.07, c.center.z + Math.sin(a) * r, Math.PI / 2 - a), t = local(x.D, c.center.x + Math.cos(a) * r, y + 0.07, c.center.z + Math.sin(a) * r, Math.PI / 2 - a);
      s(M.darkWood, [-0.17, 0, 0.17].map((z) => worldBox(1.9, 0.05, 0.13, 1.5).translate(0, 0.46, z)));
      t(M.darkWood, [0.66, 0.84].map((h) => worldBox(1.9, 0.12, 0.04, 1.5).translate(0, h, 0.29)));
      for (const e of [-0.75, 0.75]) t(M.blackIron, [tube([v3(e, 0, -0.24), v3(e, 0.25, -0.16), v3(e, 0.43, -0.2)], 0.03, 6, 5), tube([v3(e, 0, 0.3), v3(e, 0.43, 0.22), v3(e, 0.92, 0.33)], 0.03, 8, 5), worldBox(0.05, 0.04, 0.46, 1).translate(e, 0.42, 0)]);
    }
  };
  const planted = (px: number, pz: number, s: number, k: number) => { tree(b, x.plant, px, pz, s, k); d(M.blackIron, [new THREE.RingGeometry(0.25, 0.75, 16).rotateX(-Math.PI / 2).translate(px, 0.085, pz), new THREE.TorusGeometry(0.75, 0.035, 5, 18).rotateX(Math.PI / 2).translate(px, 0.09, pz)]); };
  switch (x.S.plaza) {
    case 'fountain': {
      const g = c.id === 'ondine' ? 1.4 : 1;
      b(M.stone, turned([[2.75 * g, 0], [2.75 * g, 0.16], [2.5 * g, 0.18], [2.4 * g, 0.26], [2.3 * g, 0.62], [2.45 * g, 0.7], [2.45 * g, 0.8], [2.1 * g, 0.8], [2.05 * g, 0.2]], 32));
      b(M.water, new THREE.CircleGeometry(2.08 * g, 32).rotateX(-Math.PI / 2), 0, 0.62, 0);
      b(M.verdigris, turned([[0.7, 0.2], [0.62, 0.7], [0.3, 0.95], [0.22, 1.4 * g], [0.34, 1.7 * g], [0.2, 1.9 * g], [0.3, 2.05 * g], [1.05 * g, 2.35 * g], [1.12 * g, 2.45 * g], [0.95 * g, 2.42 * g], [0.2, 2.25 * g]], 24));
      b(M.water, new THREE.CircleGeometry(0.98 * g, 24).rotateX(-Math.PI / 2), 0, 2.41 * g, 0);
      b(M.verdigris, turned([[0.18, 2.2 * g], [0.12, 2.9 * g], [0.42 * g, 3.1 * g], [0.46 * g, 3.17 * g], [0.1, 3.12 * g], [0.14, 3.35 * g], [0.05, 3.5 * g], [0, 3.75 * g]], 16));
      const jets: THREE.BufferGeometry[] = []; for (let k = 0; k < 8; k++) { const a = (k / 8) * 6.2832, C = Math.cos(a), S = Math.sin(a); jets.push(tube([v3(C * g * 1.05, 2.42 * g, S * g * 1.05), v3(C * g * 1.35, 2.2 * g, S * g * 1.35), v3(C * g * 1.55, 0.62, S * g * 1.55)], 0.03, 10, 5)); d(M.brass, new THREE.SphereGeometry(0.09, 8, 6), C * g * 1.1, 2.42 * g, S * g * 1.1); }
      d(M.water, jets);
      if (!small) benches(9, 6);
      break;
    }
    case 'statue': {
      b(M.stone, [worldBox(4.4, 0.2, 4.4, 2).translate(0, 0.17, 0), worldBox(3.6, 0.2, 3.6, 2).translate(0, 0.37, 0), frustum(2.6, 2.6, 2.1, 2.1, 0.35, 2).translate(0, 0.47, 0), worldBox(2, 1.9, 2, 2).translate(0, 1.75, 0), frustum(2.1, 2.1, 2.5, 2.5, 0.2, 2).translate(0, 2.65, 0), worldBox(2.5, 0.15, 2.5, 2).translate(0, 2.92, 0)]);
      d(M.brass, [0, 1, 2, 3].map((k) => worldBox(1.3, 0.8, 0.05, 1).translate(0, 1.8, -1.02).rotateY((k * Math.PI) / 2)));
      // un notable en redingote, longue-vue à l'œil, la main sur le pommeau d'une canne
      const s: THREE.BufferGeometry[] = [];
      for (const e of [-1, 1]) s.push(bar(v3(e * 0.2, 3.05, 0), v3(e * 0.17, 3.95, 0), 0.15, 10), new THREE.SphereGeometry(0.17, 10, 6).scale(0.9, 0.6, 1.6).translate(e * 0.21, 3.07, -0.1));
      s.push(turned([[0.62, 3.45], [0.5, 3.9], [0.36, 4.35], [0.42, 4.75], [0.44, 5.0], [0.3, 5.18], [0.13, 5.24], [0.12, 5.35]], 16).scale(1, 1, 0.78), new THREE.SphereGeometry(0.21, 14, 10).scale(0.92, 1.12, 1).translate(0, 5.55, 0), turned([[0.36, 5.7], [0.36, 5.74], [0.23, 5.75], [0.25, 6.2], [0, 6.2]], 16));
      s.push(tube([v3(-0.42, 4.95, 0), v3(-0.75, 4.75, -0.25), v3(-0.35, 5.3, -0.55)], 0.12, 12, 8), tube([v3(0.42, 4.95, 0), v3(0.68, 4.5, 0), v3(0.72, 4.05, -0.25)], 0.12, 12, 8), bar(v3(0.72, 4.1, -0.27), v3(0.78, 3.0, -0.35), 0.035, 6), new THREE.SphereGeometry(0.1, 8, 6).translate(0.72, 4.08, -0.27));
      b(M.verdigris, s); b(M.brass, [bar(v3(-0.06, 5.55, -0.2), v3(-0.45, 5.72, -1.0), 0.07, 10), bar(v3(-0.45, 5.72, -1.0), v3(-0.68, 5.82, -1.5), 0.095, 10)]);
      const g = 2.9; for (const sx of [-1, 1]) for (const sz of [-1, 1]) { b(M.blackIron, turned([[0.12, 0], [0.09, 0.15], [0.07, 0.85], [0.13, 0.95], [0, 1.1]], 8), sx * g, 0.07, sz * g); planted(sx * 9, sz * 9, 0.95, sx * 3 + sz); }
      for (let f = 0; f < 4; f++) d(M.blackIron, tube([v3(-g, 0.95, -g), v3(-g / 2, 0.66, -g), v3(0, 0.58, -g), v3(g / 2, 0.66, -g), v3(g, 0.95, -g)], 0.03, 16, 5).rotateY((f * Math.PI) / 2));
      if (!small) benches(6, 4);
      break;
    }
    case 'garden': {
      const q = small ? 3 : 7, s = small ? 3 : 6;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const px = sx * q, pz = sz * q;
        for (let f = 0; f < 4; f++) { const r = local(x.B, c.center.x + px, y, c.center.z + oz + pz, (f * Math.PI) / 2); r(M.stone, [worldBox(s + 0.3, 0.42, 0.3, 2).translate(0, 0.21, -s / 2), worldBox(s + 0.44, 0.08, 0.42, 2).translate(0, 0.45, -s / 2)]); if (!small) r(x.plant, Array.from({ length: 6 }, (_, k) => lump(0.42, k + f * 3, 0.85, 0.12).translate(-s / 2 + 0.75 + k * 0.9, 0.62, -s / 2 + 0.55))); }
        b(x.plant, worldBox(s - 0.2, 0.36, s - 0.2, 2), px, 0.2, pz);
        if (!small) tree(b, x.plant, px, pz, 0.95, sx * 5 + sz * 2);
        const cols = flowers(); for (let k = 0; k < 40; k++) { const a = k * 2.4, r = 0.7 + (k % 9) * 0.13; d(cols[k % cols.length], new THREE.SphereGeometry(0.075, 5, 4), px + Math.cos(a) * r, 0.46, pz + Math.sin(a) * r); }
      }
      if (small) break;
      // kiosque à musique : soubassement, colonnettes, arcs, toit bulbeux
      b(M.stone, turned([[3.1, 0], [3.1, 0.2], [2.8, 0.22], [2.75, 0.6], [2.9, 0.66], [2.9, 0.74], [0, 0.74]], 8)); b(M.deck, new THREE.CylinderGeometry(2.7, 2.7, 0.04, 8), 0, 0.76, 0);
      const P = (k: number, h: number, r = 2.5) => v3(Math.sin((k / 8) * 6.2832) * r, h, Math.cos((k / 8) * 6.2832) * r);
      for (let k = 0; k < 8; k++) {
        const p = P(k, 0), n = P(k + 1, 0); b(M.blackIron, turned([[0.15, 0.74], [0.09, 0.95], [0.07, 3.3], [0.15, 3.5], [0.15, 3.6]], 8), p.x, 0, p.z); b(M.blackIron, beam(P(k, 3.62), P(k + 1, 3.62), 0.12, 0.2));
        d(M.blackIron, tube([P(k, 2.8), p.clone().lerp(n, 0.25).setY(3.35), p.clone().lerp(n, 0.5).setY(3.5), p.clone().lerp(n, 0.75).setY(3.35), P(k + 1, 2.8)], 0.035, 14, 5));
        if (k) { d(M.blackIron, [bar(P(k, 1.6), P(k + 1, 1.6), 0.03, 5), bar(P(k, 1.0), P(k + 1, 1.0), 0.025, 5)]); for (let j = 1; j < 7; j++) { const m = p.clone().lerp(n, j / 7); d(M.blackIron, bar(m.clone().setY(1.0), m.clone().setY(1.6), 0.014, 4)); } }
        d(M.brass, new THREE.SphereGeometry(0.12, 8, 6), P(k, 0, 3).x, 3.82, P(k, 0, 3).z);
      }
      const st = local(x.B, c.center.x, y, c.center.z + oz, Math.PI + Math.PI / 8); st(M.stone, [worldBox(1.8, 0.5, 0.4, 2).translate(0, 0.25, -2.95), worldBox(1.8, 0.25, 0.4, 2).translate(0, 0.125, -3.35)]);
      b(M.roofCopper, turned([[3.15, 3.65], [2.5, 4.0], [1.5, 4.7], [0.8, 5.0], [0.55, 5.1], [0.62, 5.5], [0.35, 5.95], [0.05, 6.2]], 8)); d(M.brass, turned([[0.06, 6.1], [0.16, 6.3], [0.04, 6.5], [0, 7.1]], 8));
      benches(11, 4);
      break;
    }
    case 'market': {
      const n = small ? 3 : 8;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + 0.3, r = small ? 3.6 : 9, px = Math.cos(a) * r, pz = Math.sin(a) * r, yaw = Math.PI / 2 - a;
        const s = local(x.B, c.center.x + px, y + 0.07, c.center.z + pz, yaw), t = local(x.D, c.center.x + px, y + 0.07, c.center.z + pz, yaw);
        // étal : tréteaux, plateau incliné, toile tendue sur quatre montants
        s(M.darkWood, [worldBox(2.5, 0.08, 1.1, 1.5).rotateX(0.12).translate(0, 0.88, 0), worldBox(2.5, 0.5, 0.05, 1.5).translate(0, 0.58, 0.5)]);
        for (const sx of [-1.2, 1.2]) { s(M.darkWood, [worldBox(0.08, 2.65, 0.08, 1).translate(sx, 1.32, 0.6), worldBox(0.08, 2.15, 0.08, 1).translate(sx, 1.07, -0.75), beam(v3(sx, 2.62, 0.62), v3(sx, 2.1, -0.95), 0.06, 0.06)]); t(M.darkWood, beam(v3(sx * 0.85, 0, 0.35), v3(sx * 0.85, 0.85, -0.2), 0.07, 0.07)); }
        const cl = new THREE.PlaneGeometry(2.8, 1.85, 8, 4), p = cl.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, -0.09 * Math.cos((p.getX(i) / 1.4) * Math.PI * 0.5) * Math.cos((p.getY(i) / 0.92) * Math.PI * 0.5)); cl.computeVertexNormals();
        s(k % 2 ? M.cloth : x.linen, cl.rotateX(-Math.PI / 2 - 0.32), 0, 2.4, -0.15);
        t(k % 2 ? M.cloth : x.linen, Array.from({ length: 7 }, (_, i) => new THREE.CircleGeometry(0.2, 8, Math.PI, Math.PI).translate(-1.2 + i * 0.4, 2.12, -1.02)));
        const cols = flowers(); for (let q = 0; q < 5; q++) { const cx = -1.0 + q * 0.5; t(M.deck, [worldBox(0.44, 0.14, 0.6, 1).translate(cx, 0.98, -0.05)]); for (let i = 0; i < 6; i++) t(q % 3 === 0 ? x.plant : q % 3 === 1 ? cols[(k + q) % cols.length] : M.coal, new THREE.SphereGeometry(0.085, 6, 5), cx - 0.13 + (i % 3) * 0.13, 1.1, -0.22 + Math.floor(i / 3) * 0.24); }
        t(M.deck, [worldBox(0.6, 0.4, 0.5, 1).translate(1.7, 0.2, 0.2), worldBox(0.55, 0.35, 0.45, 1).rotateY(0.3).translate(1.7, 0.57, 0.2)]);
      }
      if (!small) {
        // pompe publique sous un auvent
        b(M.stone, turned([[1.7, 0], [1.7, 0.2], [1.3, 0.22], [1.25, 0.75], [1.35, 0.85], [1.1, 0.85], [1.05, 0.3]], 16)); b(M.water, new THREE.CircleGeometry(1.08, 20).rotateX(-Math.PI / 2), 0, 0.68, 0);
        b(M.blackIron, turned([[0.32, 0.2], [0.2, 0.9], [0.17, 2.0], [0.26, 2.1], [0.2, 2.3], [0, 2.55]], 12)); d(M.brass, [tube([v3(0, 1.8, 0), v3(0.35, 1.85, 0), v3(0.5, 1.6, 0)], 0.05, 10, 7), tube([v3(0, 2.1, 0), v3(-0.5, 2.2, 0), v3(-0.75, 1.3, 0)], 0.035, 12, 6)]);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) b(M.darkWood, [bar(v3(sx * 1.6, 0.07, sz * 1.6), v3(sx * 1.6, 3.2, sz * 1.6), 0.09, 8), beam(v3(sx * 1.6, 2.5, sz * 1.6), v3(sx * 0.9, 3.2, sz * 1.6), 0.1, 0.1)]);
        b(M.darkWood, [-1, 1].flatMap((s) => [worldBox(3.6, 0.18, 0.16, 1.5).translate(0, 3.25, s * 1.6), worldBox(0.16, 0.18, 3.6, 1.5).translate(s * 1.6, 3.25, 0)])); b(M.roofSlate, frustum(4.3, 4.3, 0, 0, 1.7), 0, 3.3, 0); d(M.brass, turned([[0.1, 0], [0.05, 0.3], [0.13, 0.45], [0, 0.9]], 8), 0, 4.9, 0);
      }
      break;
    }
    case 'propeller': {
      b(M.stone, [worldBox(4.2, 0.25, 4.2, 2).translate(0, 0.2, 0), frustum(3.2, 3.2, 2.5, 2.5, 1.0, 2).translate(0, 0.32, 0), worldBox(2.7, 0.18, 2.7, 2).translate(0, 1.4, 0)]);
      b(M.rustIron, turned([[0.95, 1.48], [0.95, 1.65], [0.6, 1.8], [0.42, 2.4], [0.36, 5.2], [0.6, 5.6], [0.6, 6.0]], 16)); d(M.brass, Array.from({ length: 10 }, (_, k) => new THREE.CylinderGeometry(0.06, 0.06, 0.14, 6).translate(Math.cos(k * 0.628) * 0.8, 1.7, Math.sin(k * 0.628) * 0.8)));
      b(M.iron, turned([[0, -1.3], [0.45, -1.2], [0.72, -0.7], [0.72, 0.5], [0.55, 0.75], [0, 0.75]], 18).rotateX(Math.PI / 2), 0, 6.4, 0); d(M.brass, [-0.5, 0.3].map((z) => new THREE.TorusGeometry(0.73, 0.04, 5, 22).translate(0, 6.4, z)));
      d(M.brass, worldBox(1.4, 0.55, 0.05, 1), 0, 0.85, -1.43);
      const p = propeller(4, 3.5, 0.62); p.position.set(c.center.x, y + 6.4, c.center.z + oz + 1.0); x.group.add(p); x.spin(p, 0.12);
      benches(8, 4);
      break;
    }
    case 'retort': {
      // cornue monumentale : panse de verre, liqueur verte, col-de-cygne et serpentin de cuivre
      b(M.stone, turned([[2.6, 0], [2.6, 0.2], [2.2, 0.24], [2.1, 0.75], [2.25, 0.85], [2.25, 0.95], [0, 0.95]], 24));
      for (let k = 0; k < 3; k++) { const a = (k / 3) * 6.2832 + 0.5, C = Math.cos(a), S = Math.sin(a); b(M.brass, tube([v3(C * 1.7, 0.95, S * 1.7), v3(C * 1.35, 2.0, S * 1.35), v3(C * 1.15, 3.3, S * 1.15)], 0.09, 12, 8)); d(M.brass, turned([[0.2, 0], [0.12, 0.12]], 10), C * 1.7, 0.95, S * 1.7); }
      b(M.brass, new THREE.TorusGeometry(1.12, 0.09, 8, 28).rotateX(Math.PI / 2), 0, 3.35, 0); b(M.blackIron, turned([[0.5, 0.95], [0.5, 1.15], [0.25, 1.3], [0.2, 1.8], [0.4, 2.0], [0, 2.05]], 14));
      b(liquor(), new THREE.SphereGeometry(1.24, 24, 10, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5), 0, 4.1, 0); b(liquor(), new THREE.CircleGeometry(1.24, 24).rotateX(-Math.PI / 2), 0, 4.1, 0); b(M.glass, new THREE.SphereGeometry(1.32, 24, 16), 0, 4.1, 0);
      b(M.glass, tube([v3(0, 5.3, 0), v3(0.25, 6.1, 0), v3(1.1, 6.5, 0), v3(2.1, 6.1, 0), v3(2.7, 5.6, 0)], 0.24, 24, 12)); d(M.brass, new THREE.CylinderGeometry(0.42, 0.42, 0.14, 16), 0, 5.4, 0);
      const coil: THREE.Vector3[] = [v3(2.7, 5.65, 0)]; for (let k = 0; k <= 64; k++) { const a = (k / 16) * Math.PI * 2; coil.push(v3(3.0 + Math.cos(a + Math.PI) * 0.5, 5.3 - k * 0.042, Math.sin(a + Math.PI) * 0.5)); } coil.push(v3(2.5, 2.2, 0.0), v3(2.45, 1.75, 0));
      b(M.copper, tube(coil, 0.07, 190, 7)); b(M.blackIron, bar(v3(3.0, 0.07, 0), v3(3.0, 5.6, 0), 0.07, 8)); d(M.blackIron, [2.8, 3.9, 5.1].map((h) => bar(v3(3, h, 0), v3(3.48, h, 0), 0.03, 5)));
      b(M.copper, turned([[0.45, 0.07], [0.5, 0.2], [0.5, 1.2], [0.42, 1.3], [0.14, 1.45], [0.14, 1.75]], 16), 2.45, 0, 0); ringRail(x.D, c.center.x, y + 0.95, c.center.z + oz, 2.1, 0.7, 14, M.brass);
      benches(7, 4);
      break;
    }
    case 'anchor': {
      // ancre d'un grand courrier d'avant-guerre, sur son socle, chaîne au sol
      b(M.stone, [worldBox(5, 0.25, 3, 2).translate(0, 0.2, 0), frustum(4.2, 2.2, 3.6, 1.6, 0.8, 2).translate(0, 0.32, 0)]);
      b(M.blackIron, [frustum(0.62, 0.5, 0.36, 0.34, 5.6, 2).translate(0, 1.0, 0), new THREE.TorusGeometry(0.5, 0.12, 8, 20).translate(0, 7.0, 0), bar(v3(-2, 5.8, 0), v3(2, 5.8, 0), 0.16, 10), new THREE.SphereGeometry(0.28, 10, 8).translate(-2.05, 5.8, 0), new THREE.SphereGeometry(0.28, 10, 8).translate(2.05, 5.8, 0)]);
      const arm = new THREE.TorusGeometry(2.4, 0.26, 8, 28, Math.PI * 0.82).rotateZ(Math.PI * 1.09).translate(0, 3.65, 0); b(M.blackIron, arm);
      for (const s of [-1, 1]) b(M.blackIron, frustum(1.0, 0.18, 0, 0.1, 1.5, 1).rotateZ(-s * 0.5).translate(s * 2.05, 2.75, 0));
      const N = 16, path = new THREE.CatmullRomCurve3([v3(0, 6.55, 0.12), v3(0.5, 4.6, 0.7), v3(1.3, 1.6, 1.4), v3(2.4, 0.22, 2.4), v3(4.2, 0.2, 2.6)]);
      for (let k = 0; k < N * 2; k++) { const u = (k + 0.5) / (N * 2), p = path.getPoint(u), t = path.getTangent(u), g = new THREE.TorusGeometry(0.17, 0.045, 5, 10).scale(1.35, 0.9, 1); g.rotateX(k % 2 ? 0 : Math.PI / 2); g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(v3(1, 0, 0), t))); d(M.rustIron, g, p.x, p.y, p.z); }
      benches(8, 6);
      break;
    }
  }
}

let fl: THREE.MeshStandardMaterial[] | null = null;
const flowers = () => (fl ??= [0xc0303a, 0xe0c040, 0xd070a0, 0xf0f0e0].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 })));
let lq: THREE.MeshStandardMaterial | null = null;
const liquor = () => (lq ??= new THREE.MeshStandardMaterial({ color: 0x5a8a3a, emissive: 0x2a5a1a, emissiveIntensity: 0.6, transparent: true, opacity: 0.85, depthWrite: false }));
