import * as THREE from 'three';
import { SHIP, PORTHOLES, PORTHOLE_R, SHIP_CARGO_SLOTS, CRATE_SIZE, fullOutline } from '../../shared/sim/shipLayout';
import { shipMats } from './materials';
import { bakeStatic, mesh } from './geo';
import { goreTexture, paintedNameTexture, plaqueTexture } from './textures';

/** Extérieur du dirigeable : coque, ballon, gréement, superstructure, hélices, accastillage. */

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = v3(0, 1, 0);

/** Tige droite entre deux points. */
export function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material, seg = 6): THREE.Mesh {
  const d = b.clone().sub(a);
  const m = mesh(new THREE.CylinderGeometry(r, r, d.length(), seg), mat, r > 0.03);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(UP, d.normalize());
  return m;
}
/** Tuyau courbe passant par des points. */
export function pipe(pts: number[][], r: number, mat: THREE.Material, seg = pts.length * 8, sides = 8): THREE.Mesh {
  return mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => v3(x, y, z)), false, 'centripetal'), seg, r, sides, false), mat, r > 0.03);
}
/** Lanterne de bord : embase, verre lumineux, montants et chapeau. */
export function lantern(bulb: THREE.Material, s = 1): THREE.Group {
  const M = shipMats(), g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, y: number) => { const o = mesh(geo, m, false); o.position.y = y; g.add(o); };
  add(new THREE.CylinderGeometry(0.075, 0.09, 0.04, 10), M.brass, 0.02);
  add(new THREE.CylinderGeometry(0.055, 0.06, 0.15, 10), bulb, 0.115);
  add(new THREE.CylinderGeometry(0.03, 0.1, 0.07, 10), M.brass, 0.225);
  add(new THREE.TorusGeometry(0.03, 0.008, 5, 10), M.brass, 0.28);
  for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2; const p = mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.16, 4), M.brass, false); p.position.set(Math.cos(a) * 0.072, 0.115, Math.sin(a) * 0.072); g.add(p); }
  g.scale.setScalar(s);
  return g;
}

/* ---------------- coque ---------------- */

const LEVELS = [
  { y: 0.0, sx: 1.0, sz: 1.0 }, { y: -0.9, sx: 1.03, sz: 0.99 }, { y: -1.9, sx: 1.0, sz: 0.97 },
  { y: -2.85, sx: 0.925, sz: 0.95 }, { y: -3.15, sx: 0.76, sz: 0.91 }, { y: -3.36, sx: 0.5, sz: 0.86 }, { y: -3.5, sx: 0.16, sz: 0.8 },
];
function level(y: number) {
  for (let i = 0; i < LEVELS.length - 1; i++) {
    const a = LEVELS[i], b = LEVELS[i + 1];
    if (y <= a.y && y >= b.y) { const t = (a.y - y) / (a.y - b.y); return { sx: a.sx + (b.sx - a.sx) * t, sz: a.sz + (b.sz - a.sz) * t }; }
  }
  return LEVELS[LEVELS.length - 1];
}
export function outlineHalfWidth(z: number): number {
  const o = [...fullOutline().filter(([x]) => x >= 0)].sort((a, b) => a[1] - b[1]);
  for (let i = 0; i < o.length - 1; i++) {
    const [x1, z1] = o[i], [x2, z2] = o[i + 1];
    if (z >= z1 && z <= z2) return x1 + ((z - z1) / (z2 - z1 || 1)) * (x2 - x1);
  }
  return 0;
}
/** Demi-largeur de la coque à une hauteur donnée. */
const hullX = (y: number, z: number) => { const l = level(y); return outlineHalfWidth(z / l.sz) * l.sx; };

function hullGeometry(): THREE.BufferGeometry {
  // contour subdivisé : normales douces le long du bordé
  const ol: [number, number][] = [];
  const src = fullOutline();
  src.forEach(([x, z], i) => { const [x2, z2] = src[(i + 1) % src.length]; const n = Math.max(1, Math.ceil(Math.hypot(x2 - x, z2 - z) / 2)); for (let k = 0; k < n; k++) ol.push([x + (x2 - x) * k / n, z + (z2 - z) * k / n]); });
  const n = ol.length;
  const perim = [0];
  for (let i = 1; i <= n; i++) perim.push(perim[i - 1] + Math.hypot(ol[i % n][0] - ol[i - 1][0], ol[i % n][1] - ol[i - 1][1]));
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let girth = 0;
  LEVELS.forEach((l, k) => {
    if (k) girth += Math.hypot((l.sx - LEVELS[k - 1].sx) * 3.3, l.y - LEVELS[k - 1].y);
    for (let i = 0; i <= n; i++) { const [x, z] = ol[i % n]; pos.push(x * l.sx, l.y, z * l.sz); uv.push(perim[i] / 6, -girth / 2.4); }
  });
  for (let l = 0; l < LEVELS.length - 1; l++) for (let i = 0; i < n; i++) {
    const a = l * (n + 1) + i, b = a + 1, c = a + n + 2, d = a + n + 1;
    idx.push(a, b, c, a, c, d);
  }
  const last = (LEVELS.length - 1) * (n + 1);
  const faces = THREE.ShapeUtils.triangulateShape(ol.map(([x, z]) => new THREE.Vector2(x, z)), []);
  for (const [a, b, c] of faces) idx.push(last + a, last + b, last + c);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  // chaque triangle regarde vers l'extérieur
  const p = geo.attributes.position, ix = geo.index!;
  const A = v3(0, 0, 0), B = v3(0, 0, 0), C = v3(0, 0, 0);
  for (let i = 0; i < ix.count; i += 3) {
    A.fromBufferAttribute(p, ix.getX(i)); B.fromBufferAttribute(p, ix.getX(i + 1)); C.fromBufferAttribute(p, ix.getX(i + 2));
    const nrm = B.clone().sub(A).cross(C.clone().sub(A)), mid = A.clone().add(B).add(C).divideScalar(3);
    if (nrm.dot(v3(mid.x, mid.y + 1.5, mid.z * 0.3)) < 0) { const t = ix.getX(i + 1); ix.setX(i + 1, ix.getX(i + 2)); ix.setX(i + 2, t); }
  }
  geo.computeVertexNormals();
  return geo;
}

export function buildHull(g: THREE.Group, name: string, windowMat: THREE.Material) {
  const M = shipMats();
  g.add(mesh(hullGeometry(), M.hull));
  const ol = fullOutline();
  /** Ceinture suivant la coque à une hauteur donnée. */
  const belt = (y: number, w: number, h: number, mat: THREE.Material) => {
    const l = level(y);
    ol.forEach(([x1, z1], i) => {
      const [x2, z2] = ol[(i + 1) % ol.length];
      const ax = x1 * l.sx, az = z1 * l.sz, bx = x2 * l.sx, bz = z2 * l.sz, len = Math.hypot(bx - ax, bz - az);
      const b = mesh(new THREE.BoxGeometry(w, h, len + w * 0.4), mat, false);
      b.position.set((ax + bx) / 2, y, (az + bz) / 2); b.rotation.y = Math.atan2(bx - ax, bz - az); g.add(b);
    });
  };
  belt(-0.05, 0.16, 0.16, M.copper);
  belt(-0.42, 0.09, 0.16, M.wood);
  belt(-1.72, 0.1, 0.18, M.wood);
  belt(-2.85, 0.07, 0.07, M.copper);
  // membrures ferrées, rivetées sur le bordé (évitent hublots et passerelles)
  for (const z of [-7, -4.35, -2.2, 2.4, 4.6, 6.8]) for (const s of [1, -1]) {
    const pts = [-0.12, -0.9, -1.9, -2.85, -3.15, -3.34].map((y) => [s * (hullX(y, z) + 0.015), y, z]);
    g.add(pipe(pts, 0.045, M.blackIron, 14, 5));
    for (const y of [-0.65, -1.2, -2.15]) { const r = mesh(new THREE.SphereGeometry(0.035, 6, 4), M.brass, false); r.position.set(s * (hullX(y, z) + 0.06), y, z); g.add(r); }
  }
  // quille, étrave, étambot
  const keel = mesh(new THREE.BoxGeometry(0.26, 0.34, 16.4), M.wood); keel.position.set(0, -3.6, 0); g.add(keel);
  const shoe = mesh(new THREE.BoxGeometry(0.3, 0.05, 16.5), M.iron, false); shoe.position.set(0, -3.79, 0); g.add(shoe);
  const endZ = (y: number, sign: number) => sign * 10.5 * level(y).sz;
  g.add(pipe([[0, -3.62, -8.0], [0, -3.42, endZ(-3.3, -1)], [0, -2.7, endZ(-2.7, -1)], [0, -1.4, endZ(-1.4, -1)], [0, 0.12, -10.62]], 0.13, M.wood, 22, 7));
  for (const x of [-1.05, 1.05]) g.add(pipe([[x * 0.6, -3.42, 8.5], [x, -2.7, endZ(-2.7, 1)], [x * 1.1, -1, endZ(-1, 1) + 0.02], [x * 1.1, 0, 10.52]], 0.07, M.wood, 16, 6));
  // patins d'atterrissage
  for (const s of [1, -1]) {
    g.add(pipe([[s * 1.75, -3.6, -6.4], [s * 1.75, -3.96, -5.6], [s * 1.75, -4.02, 0], [s * 1.75, -4.02, 5.6], [s * 1.75, -3.7, 6.6]], 0.075, M.iron, 30, 7));
    for (const z of [-4.4, -1.5, 1.5, 4.4]) for (const dz of [-0.4, 0.4]) g.add(rod(v3(s * 1.55, -3.3, z + dz), v3(s * 1.75, -4.02, z), 0.035, M.iron));
  }
  // vidange du lest : tubulure visible au point d'émission
  g.add(pipe([[2.3, -3.0, 0.5], [2.42, -3.18, 0.5], [2.42, -3.36, 0.5]], 0.07, M.brass, 8, 8));
  // hublots : fourreau, cerclage boulonné dehors et dedans, vitre
  for (const h of PORTHOLES) {
    const xo = hullX(h.y, h.z), xi = 2.72, R = PORTHOLE_R;
    const liner = mesh(new THREE.CylinderGeometry(R + 0.004, R + 0.004, xo - xi + 0.06, 20, 1, true), M.webbing, false); liner.rotation.z = Math.PI / 2; liner.position.set(h.side * (xo + xi + 0.04) / 2, h.y, h.z); g.add(liner);
    for (const x of [xo + 0.02, xi]) {
      const ring = mesh(new THREE.TorusGeometry(R + 0.025, 0.035, 8, 24), M.brass, false); ring.rotation.y = Math.PI / 2; ring.position.set(h.side * x, h.y, h.z); g.add(ring);
      for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; const b = mesh(new THREE.SphereGeometry(0.014, 6, 4), M.blackIron, false); b.position.set(h.side * (x + (x > 3 ? 0.03 : -0.03)), h.y + Math.cos(a) * (R + 0.025), h.z + Math.sin(a) * (R + 0.025)); g.add(b); }
    }
    const glass = new THREE.Mesh(new THREE.CircleGeometry(R, 20), windowMat); glass.rotation.y = Math.PI / 2; glass.position.set(h.side * (xo - 0.05), h.y, h.z); g.add(glass);
  }
  // nom à la poupe
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.44), new THREE.MeshStandardMaterial({ map: plaqueTexture(name.toUpperCase()), metalness: 0.4, roughness: 0.5 }));
  plate.position.set(0, -1.08, endZ(-1.08, 1) + 0.06); g.add(plate);
  const plank = mesh(new THREE.BoxGeometry(2.0, 0.54, 0.08), M.wood, false); plank.position.set(0, -1.08, endZ(-1.08, 1) + 0.01); g.add(plank);
  // beaupré et figure de proue : un oiseau de laiton, ailes levées
  const tip = v3(0, 0.72, -12.45);
  const sprit = rod(v3(0, 0.12, -10.1), tip, 0.075, M.wood, 10); g.add(sprit);
  for (const t of [0.25, 0.6, 0.95]) { const b = mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.07, 10), M.brass, false); b.position.copy(sprit.position).lerp(tip, t * 2 - 1); b.quaternion.copy(sprit.quaternion); g.add(b); }
  g.add(rod(v3(0, -1.6, endZ(-1.6, -1) - 0.1), v3(0, 0.66, -12.2), 0.014, M.blackIron, 5));
  for (const s of [1, -1]) g.add(rod(v3(s * 1.55, 0.0, -9.6), v3(0, 0.66, -12.2), 0.012, M.blackIron, 5));
  const bird = new THREE.Group();
  const body = mesh(new THREE.SphereGeometry(0.13, 12, 8), M.brass); body.scale.set(0.85, 0.85, 2.1); bird.add(body);
  const head = mesh(new THREE.SphereGeometry(0.085, 10, 8), M.brass); head.position.set(0, 0.1, -0.3); bird.add(head);
  const beak = mesh(new THREE.ConeGeometry(0.035, 0.2, 8), M.copper, false); beak.rotation.x = -Math.PI / 2 - 0.25; beak.position.set(0, 0.07, -0.44); bird.add(beak);
  for (const s of [1, -1]) {
    const w = new THREE.Shape(); w.moveTo(0, -0.12); w.quadraticCurveTo(0.35, -0.3, 0.8, -0.02); w.quadraticCurveTo(0.45, 0.04, 0.3, 0.14); w.quadraticCurveTo(0.12, 0.2, 0, 0.16); w.closePath();
    const wing = mesh(new THREE.ExtrudeGeometry(w, { depth: 0.02, bevelEnabled: false }).rotateX(Math.PI / 2), M.brass); wing.rotation.z = 0.5; const hold = new THREE.Group(); hold.scale.x = s; hold.add(wing);
    // aile miroir : géométrie retournée proprement (une échelle négative inverserait les faces)
    if (s < 0) { hold.scale.x = 1; wing.rotation.set(0, 0, Math.PI - 0.5); }
    hold.position.set(0, 0.04, 0); bird.add(hold);
  }
  bird.position.copy(tip).add(v3(0, 0.12, 0.05)); bird.rotation.x = 0.15; g.add(bird);
}

/* ---------------- ballon ---------------- */

const E = SHIP.envelope;
const GORES = 20;
/** Jupe : ouverture circulaire sous le ballon, au-dessus des brûleurs. */
const MOUTH = { z: SHIP.burner.z, r: 1.34 };
/** Point de la surface du ballon (repère du ballon). a : angle autour de l'axe (0 = tribord). */
export function envPoint(a: number, z: number, off = 0): THREE.Vector3 {
  const r = E.radius * Math.sqrt(Math.max(0, 1 - (z / E.halfLength) ** 2));
  const puff = 1 - 0.022 * (1 - Math.pow(Math.abs(Math.sin((a * GORES) / 2)), 0.55));
  const rr = r * puff + off;
  return v3(Math.cos(a) * rr, Math.sin(a) * rr * 0.95, z);
}
/** Morceau de surface du ballon, décalé de `off` (bandes, peinture). */
function envPatch(a0: number, a1: number, z0: number, z1: number, na: number, nz: number, off: number, uvFlipA = false): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= na; i++) {
    const p = envPoint(a0 + ((a1 - a0) * i) / na, z0 + ((z1 - z0) * j) / nz, off);
    pos.push(p.x, p.y, p.z); uv.push(uvFlipA ? 1 - j / nz : j / nz, i / na);
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < na; i++) { const a = j * (na + 1) + i, b = a + 1, c = a + na + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
  return geo;
}

export function envelopeGeometry(): THREE.BufferGeometry {
  const na = GORES * 6, nz = 44, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= nz; j++) {
    const z = -Math.cos((j / nz) * Math.PI) * E.halfLength;
    for (let i = 0; i <= na; i++) { const p = envPoint((i / na) * Math.PI * 2, z); pos.push(p.x, p.y, p.z); uv.push((i / na) * (GORES / 4), (z / E.halfLength) * 1.6); }
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < na; i++) { const a = j * (na + 1) + i, b = a + 1, c = a + na + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
  return geo;
}

/** Toile du ballon : ouverte à la jupe, calottes teintes aux deux bouts. Un matériau par navire (givre). */
export function envelopeMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map: goreTexture(), roughness: 0.95, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vEnv;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvEnv = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vEnv;').replace('#include <map_fragment>', `#include <map_fragment>
      if (vEnv.y < 0.0 && length(vEnv.xz - vec2(0.0, ${MOUTH.z.toFixed(2)})) < ${MOUTH.r.toFixed(2)}) discard;
      { float e = abs(vEnv.z); float w = fwidth(e) + 0.001;
        float band = smoothstep(12.7 - w, 12.7 + w, e) + smoothstep(12.0 - w, 12.0 + w, e) * (1.0 - smoothstep(12.3 - w, 12.3 + w, e));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.24, 0.18), clamp(band, 0.0, 1.0)); }`);
  };
  m.customProgramCacheKey = () => 'ballon';
  return m;
}

/** Panneau de toile tendu sur un cadre : aileron, gouvernail. Contour en (z, y). */
function framed(pts: [number, number][], mat: THREE.Material, th: number, ribs: number): THREE.Group {
  const M = shipMats(), g = new THREE.Group();
  const sh = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  const geo = new THREE.ExtrudeGeometry(sh, { depth: th, bevelEnabled: false }); geo.translate(0, 0, -th / 2); geo.rotateY(-Math.PI / 2);
  const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 7, uv.getY(i) / 7);
  g.add(mesh(geo, mat));
  pts.forEach(([z, y], i) => { const [z2, y2] = pts[(i + 1) % pts.length]; g.add(rod(v3(0, y, z), v3(0, y2, z2), th * 0.62, M.wood, 7)); const j = mesh(new THREE.SphereGeometry(th * 0.66, 7, 5), M.wood, false); j.position.set(0, y, z); g.add(j); });
  // lattes horizontales : intersections du contour à hauteur donnée
  const ys = pts.map((p) => p[1]), y0 = Math.min(...ys), y1 = Math.max(...ys);
  for (let k = 1; k <= ribs; k++) {
    const y = y0 + ((y1 - y0) * k) / (ribs + 1), hit: number[] = [];
    pts.forEach(([za, ya], i) => { const [zb, yb] = pts[(i + 1) % pts.length]; if ((ya - y) * (yb - y) < 0) hit.push(za + ((y - ya) / (yb - ya)) * (zb - za)); });
    if (hit.length >= 2) for (const s of [1, -1]) g.add(rod(v3(s * th * 0.5, y, Math.min(...hit)), v3(s * th * 0.5, y, Math.max(...hit)), 0.03, M.wood, 5));
  }
  return g;
}

/** Tout ce qui est cousu ou fixé au ballon (le suit quand il se dégonfle). Renvoie aussi le gouvernail. */
export function buildEnvelopeGear(name: string): { gear: THREE.Group; rudder: THREE.Group } {
  const M = shipMats(), gear = new THREE.Group();
  // sangles de charge transversales, qui évitent la jupe, et ralingue où s'attachent les suspentes
  for (const z of [-10.5, -7.2, -3.6, 1.8, 5.4, 9]) gear.add(mesh(envPatch(0, Math.PI * 2, z - 0.11, z + 0.11, GORES * 6, 1, 0.03), M.webbing, false));
  for (const a of [-RIG_A, Math.PI + RIG_A]) gear.add(mesh(envPatch(a - 0.022, a + 0.022, -11, 10.4, 1, 40, 0.045), M.webbing, false));
  // nom peint, épousant la toile
  const paint = new THREE.MeshStandardMaterial({ map: paintedNameTexture(name.toUpperCase()), transparent: true, roughness: 1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  gear.add(mesh(envPatch(-0.13, 0.3, -5.6, 5.6, 14, 24, 0.05, true), paint, false));
  gear.add(mesh(envPatch(Math.PI + 0.13, Math.PI - 0.3, -5.6, 5.6, 14, 24, 0.05), paint, false));
  gear.children.slice(-1).forEach((o) => ((o as THREE.Mesh).geometry.index!.array as Uint16Array).reverse());
  (gear.children[gear.children.length - 1] as THREE.Mesh).geometry.computeVertexNormals();
  // nez ferré et pointe arrière
  for (const s of [-1, 1]) {
    const cap = mesh(new THREE.SphereGeometry(1, 20, 8, 0, Math.PI * 2, 0, 0.5), M.copper); cap.scale.set(2.65, 2.9, 2.52); cap.rotation.x = (s * Math.PI) / 2; cap.position.z = s * (E.halfLength - 2.82); gear.add(cap);
    const ring = mesh(new THREE.TorusGeometry(0.16, 0.035, 6, 16), M.brass, false); ring.position.set(0, 0, s * (E.halfLength + 0.2)); ring.rotation.y = Math.PI / 2; gear.add(ring);
  }
  // soupape de tête : siège, clapet et potence
  const top = E.radius * 0.95;
  const seat = mesh(new THREE.CylinderGeometry(0.75, 0.85, 0.14, 24), M.wood); seat.position.y = top; gear.add(seat);
  const lid = mesh(new THREE.SphereGeometry(0.62, 20, 6, 0, Math.PI * 2, 0, Math.PI / 2), M.copper); lid.scale.y = 0.32; lid.position.y = top + 0.07; gear.add(lid);
  gear.add(pipe([[-0.78, top, 0], [-0.7, top + 0.42, 0], [0, top + 0.52, 0], [0.7, top + 0.42, 0], [0.78, top, 0]], 0.03, M.blackIron, 20, 6));
  // empennage en croix
  const fin: [number, number][] = [[9.6, 5.5], [14.7, 8.3], [16.8, 8.5], [16.9, 0.5], [13, 3]];
  const parts: [number, number][] = [[0, 1], [Math.PI, 0.76], [Math.PI / 2, 0.9], [-Math.PI / 2, 0.9]];
  const tips: THREE.Vector3[] = [];
  for (const [rot, k] of parts) {
    const pts = fin.map(([z, y]) => [z, y > 5 ? 5.3 + (y - 5.3) * k : y] as [number, number]);
    const f = framed(pts, M.canvas, 0.13, 4); f.rotation.z = rot; gear.add(f);
    tips.push(v3(-Math.sin(rot) * pts[1][1], Math.cos(rot) * pts[1][1], 14.7));
  }
  for (const [i, j] of [[0, 2], [0, 3], [1, 2], [1, 3]]) gear.add(rod(tips[i], tips[j], 0.018, M.blackIron, 5));
  const rudder = new THREE.Group();
  rudder.add(framed([[0.08, 0.7], [0.08, 8.2], [1.5, 7.9], [2.35, 5.6], [2.1, 1.7]], M.redCanvas, 0.11, 4));
  rudder.add(framed([[0.08, -0.7], [0.08, -6.6], [1.3, -6.2], [2.0, -4.2], [1.8, -1.6]], M.redCanvas, 0.11, 3));
  rudder.add(rod(v3(0, -6.7, 0), v3(0, 8.4, 0), 0.07, M.iron, 8));
  bakeStatic(rudder); rudder.position.z = E.halfLength; 
  bakeStatic(gear);
  return { gear, rudder };
}

/** Angle d'attache des suspentes sous l'horizontale. */
const RIG_A = 0.62;
/** Suspentes : du bordé au ballon, en patte-d'oie ; elles suivent le ballon qui gonfle ou retombe. */
export class Rigging {
  readonly mesh: THREE.InstancedMesh;
  private lines: { from: THREE.Vector3; ends: THREE.Vector3[] }[] = [];
  private last = '';
  constructor(g: THREE.Group) {
    const M = shipMats();
    for (const z of [-8.0, -5.5, -2.9, -0.35, 2.6, 5.4, 8.1]) for (const s of [1, -1]) {
      const from = v3(s * (outlineHalfWidth(z) + 0.1), -0.02, z);
      const a = s > 0 ? -RIG_A : Math.PI + RIG_A;
      this.lines.push({ from, ends: [envPoint(a, z * 1.12 - 0.75, 0.05), envPoint(a, z * 1.12 + 0.75, 0.05)] });
      const chain = mesh(new THREE.BoxGeometry(0.05, 0.5, 0.1), M.iron, false); chain.position.set(from.x - s * 0.02, -0.24, z); g.add(chain);
      const dead = mesh(new THREE.TorusGeometry(0.05, 0.02, 6, 12), M.brass, false); dead.position.copy(from); g.add(dead);
    }
    this.mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 5), M.hemp, this.lines.length * 4);
    this.mesh.frustumCulled = false; this.mesh.userData.dynamic = true; this.mesh.castShadow = false;
    g.add(this.mesh);
  }
  update(env: THREE.Object3D) {
    const key = env.scale.x.toFixed(3) + env.scale.y.toFixed(3) + env.position.y.toFixed(2);
    if (key === this.last) return;
    this.last = key;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), d = v3(0, 0, 0);
    let n = 0;
    const seg = (a: THREE.Vector3, b: THREE.Vector3, r: number) => { d.subVectors(b, a); const l = d.length(); q.setFromUnitVectors(UP, d.divideScalar(l)); this.mesh.setMatrixAt(n++, m.compose(a.clone().add(b).multiplyScalar(0.5), q, v3(r, l, r))); };
    for (const L of this.lines) {
      const [e0, e1] = L.ends.map((e) => e.clone().multiply(env.scale).add(env.position));
      const mid = L.from.clone().lerp(e0.clone().add(e1).multiplyScalar(0.5), 0.7);
      seg(L.from, mid, 0.02); seg(mid, e0, 0.013); seg(mid, e1, 0.013);
      // palan au nœud de la patte-d'oie
      seg(mid.clone().lerp(L.from, 0.03), mid, 0.05);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Jupe de toile, cerclages et rampe des brûleurs (le groupe renvoyé est centré sur les brûleurs). */
export function buildBurner(g: THREE.Group): THREE.Group {
  const M = shipMats(), B = SHIP.burner;
  const prof: THREE.Vector2[] = [];
  for (let i = 0; i <= 8; i++) { const t = i / 8; prof.push(new THREE.Vector2(1.1 + 0.32 * t + Math.sin(t * Math.PI) * 0.05, 4.2 + t * 0.92)); }
  const sg = new THREE.LatheGeometry(prof, 40); const uv = sg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 4, uv.getY(i) * 0.3);
  const skirt = mesh(sg, M.canvas); skirt.position.set(B.x, 0, B.z); g.add(skirt);
  for (const [y, r, t, mat] of [[4.2, 1.1, 0.035, M.brass], [5.0, 1.42, 0.03, M.webbing]] as const) { const o = mesh(new THREE.TorusGeometry(r, t, 7, 40).rotateX(Math.PI / 2), mat, false); o.position.set(B.x, y, B.z); g.add(o); }
  const b = new THREE.Group();
  const fix = new THREE.Group(); b.add(fix);
  fix.add(mesh(new THREE.TorusGeometry(0.56, 0.035, 8, 28).rotateX(Math.PI / 2), M.iron, false));
  for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2 + Math.PI / 4, c = Math.cos(a), s = Math.sin(a); fix.add(rod(v3(c * 0.56, 0, s * 0.56), v3(c * 1.1, 4.2 - B.y, s * 1.1), 0.02, M.iron)); }
  fix.add(rod(v3(-0.56, -0.12, 0), v3(0.56, -0.12, 0), 0.03, M.iron), rod(v3(-0.56, -0.12, 0), v3(-0.56, 0, 0), 0.03, M.iron), rod(v3(0.56, -0.12, 0), v3(0.56, 0, 0), 0.03, M.iron));
  for (const [x, r] of [[-0.24, 0.14], [0.24, 0.19]] as const) {
    // serpentin de réchauffage, couronne de becs et injecteur
    const pts: THREE.Vector3[] = []; for (let i = 0; i <= 60; i++) { const a = (i / 60) * Math.PI * 2 * 5; pts.push(v3(x + Math.cos(a) * r, -0.1 + (i / 60) * 0.32, Math.sin(a) * r)); }
    fix.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 90, 0.022, 5, false), M.copper, false));
    const cup = mesh(new THREE.CylinderGeometry(r * 0.75, r * 0.45, 0.14, 14, 1, true), M.blackIron, false); cup.position.set(x, 0.0, 0); fix.add(cup);
    const jet = mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.16, 10), M.brass, false); jet.position.set(x, -0.1, 0); fix.add(jet);
  }
  bakeStatic(fix);
  b.position.set(B.x, B.y, B.z);
  g.add(b);
  return b;
}

/* ---------------- superstructure et pont ---------------- */

/** Toit bombé en cuivre à joints debout, arceaux de fer, lisses hautes portant tuyaux et câbles. */
export function buildSuperstructure(g: THREE.Group, bulb: THREE.Material) {
  const M = shipMats(), Y = SHIP.roofY;
  const arc = (w: number, rise: number, n = 14): [number, number][] => Array.from({ length: n + 1 }, (_, i) => { const x = -w + (2 * w * i) / n; return [x, rise * (1 - (x / w) ** 2)]; });
  const sh = new THREE.Shape([new THREE.Vector2(-3.0, -0.03), ...arc(3.0, 0.34).map(([x, y]) => new THREE.Vector2(x, y + 0.03)), new THREE.Vector2(3.0, -0.03)]);
  const vault = new THREE.ExtrudeGeometry(sh, { depth: 4.1, bevelEnabled: false }); const uv = vault.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 3, uv.getY(i) / 3);
  const roof = mesh(vault, M.copper); roof.position.set(0, Y + 0.12, -9.45); g.add(roof);
  for (let z = -9.4; z <= -5.35; z += 0.8) g.add(pipe(arc(3.0, 0.34, 8).map(([x, y]) => [x, Y + 0.16 + y, z]), 0.022, M.copper, 20, 5));
  for (const z of [-9.45, -5.35]) g.add(pipe(arc(3.02, 0.34, 8).map(([x, y]) => [x, Y + 0.16 + y, z]), 0.045, M.brass, 20, 6));
  for (const s of [1, -1]) g.add(rod(v3(s * 3.02, Y + 0.12, -9.45), v3(s * 3.02, Y + 0.12, -5.35), 0.045, M.brass, 8));
  // barrots sous le plafond
  for (const z of [-8.95, -6.55, -5.55]) { const b = mesh(new THREE.BoxGeometry(5.7, 0.1, 0.09), M.wood, false); b.position.set(0, Y - 0.05, z); g.add(b); }
  // arceaux
  for (const z of [2.25, 7.2]) {
    const f = outlineHalfWidth(z) - 0.06;
    g.add(pipe([[-f, 0, z], [-f, 1.6, z], [-2.95, 2.35, z], [-1.7, 2.88, z], [0, 3.02, z], [1.7, 2.88, z], [2.95, 2.35, z], [f, 1.6, z], [f, 0, z]], 0.038, M.blackIron, 60, 8));
    for (const s of [1, -1]) { const ft = mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.05, 10), M.brass, false); ft.position.set(s * f, 0.03, z); g.add(ft); }
  }
  for (const s of [1, -1]) {
    g.add(rod(v3(s * 2.8, 2.5, -5.4), v3(s * 2.8, 2.47, 7.2), 0.028, M.blackIron, 7));
    for (const z of [2.25, 7.2, -5.42]) { const c = mesh(new THREE.SphereGeometry(0.055, 8, 6), M.brass, false); c.position.set(s * 2.8, 2.48, z); g.add(c); }
  }
  // lampe pendue à l'arceau avant de la chaufferie
  const lamp = lantern(bulb, 1.25); lamp.position.set(0, 2.62, 2.25); g.add(lamp);
}

/** Accastillage : sacs de lest, bouées, taquets, glènes, seaux, repères d'arrimage. */
export function buildDeckGear(g: THREE.Group) {
  const M = shipMats();
  const rail = SHIP.railHeight;
  for (const s of [1, -1]) {
    for (const z of [-4.0, -3.6, 4.2, 4.6]) {
      const x = s * (outlineHalfWidth(z) + 0.16);
      const bag = mesh(new THREE.SphereGeometry(0.13, 9, 7), M.sack); bag.scale.y = 1.5; bag.position.set(x, 0.62, z); g.add(bag);
      const neck = mesh(new THREE.CylinderGeometry(0.055, 0.04, 0.09, 8), M.sack, false); neck.position.set(x, 0.84, z); g.add(neck);
      g.add(rod(v3(x, 0.86, z), v3(s * outlineHalfWidth(z), rail, z), 0.012, M.hemp, 4));
    }
    // bouée de sauvetage
    const x = s * 3.4;
    for (let k = 0; k < 8; k++) { const seg = mesh(new THREE.TorusGeometry(0.25, 0.065, 8, 5, Math.PI / 4), k % 2 ? M.red : M.white, false); seg.rotation.set(0, Math.PI / 2, 0); const h = new THREE.Group(); h.add(seg); seg.geometry.rotateZ((k * Math.PI) / 4); h.position.set(x, 0.68, 3.35); g.add(h); }
    // taquets d'amarrage
    for (const z of [-0.5, 2.7]) { const c = new THREE.Group(); const b = mesh(new THREE.BoxGeometry(0.08, 0.09, 0.14), M.iron, false); b.position.y = 0.045; const t = mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.38, 8).rotateX(Math.PI / 2), M.iron, false); t.position.y = 0.11; c.add(b, t); c.position.set(s * 3.02, 0, z); g.add(c); }
    // seuil de passerelle
    const { z0, z1 } = SHIP.gangway; const sill = mesh(new THREE.BoxGeometry(0.36, 0.02, z1 - z0 - 0.08), M.brass, false); sill.position.set(s * 3.16, 0.012, (z0 + z1) / 2); g.add(sill);
  }
  // glènes de cordage
  for (const [x, z, n] of [[-2.85, -2.3, 4], [1.2, -9.05, 3], [-2.8, 2.65, 3]] as const) for (let i = 0; i < n; i++) { const c = mesh(new THREE.TorusGeometry(0.2 - i * 0.012, 0.028, 6, 18).rotateX(Math.PI / 2), M.hemp, false); c.position.set(x + (i % 2) * 0.012, 0.03 + i * 0.048, z); g.add(c); }
  // seaux d'incendie accrochés près de la soute
  for (const z of [3.95, 4.2]) { const b = mesh(new THREE.CylinderGeometry(0.11, 0.08, 0.2, 12, 1, true), M.red, false); b.position.set(-3.05, 0.1, z); g.add(b); const h = mesh(new THREE.TorusGeometry(0.1, 0.007, 4, 12, Math.PI), M.iron, false); h.position.set(-3.05, 0.2, z); g.add(h); }
  // coins de laiton et anneaux aux emplacements de cargaison
  const H = CRATE_SIZE / 2 + 0.06;
  for (const p of SHIP_CARGO_SLOTS) for (const sx of [1, -1]) for (const sz of [1, -1]) {
    const a = mesh(new THREE.BoxGeometry(0.2, 0.012, 0.04), M.brass, false); a.position.set(p.x + sx * (H - 0.08), 0.007, p.z + sz * H); g.add(a);
    const b = mesh(new THREE.BoxGeometry(0.04, 0.012, 0.2), M.brass, false); b.position.set(p.x + sx * H, 0.008, p.z + sz * (H - 0.08)); g.add(b);
  }
}

/* ---------------- hélices et nacelles ---------------- */

/** Pale vrillée, effilée, bout ferré. */
function bladeGeometry(r0: number, r1: number): THREE.BufferGeometry {
  const N = 9, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, r = 0.12 + 1.38 * (r0 + (r1 - r0) * t), k = (r - 0.12) / 1.38;
    const chord = 0.09 + 0.13 * Math.sin(Math.min(1, k * 1.15 + 0.12) * Math.PI * 0.82), th = 0.045 * (1 - k) + 0.009, tw = 1.0 - 0.72 * k;
    for (const [c, h] of [[-chord, 0], [0, th], [chord, 0], [0, -th]]) { pos.push(c * Math.cos(tw) - h * Math.sin(tw), r, c * Math.sin(tw) + h * Math.cos(tw)); uv.push(c * 3, r); }
  }
  for (let i = 0; i < N; i++) for (let k = 0; k < 4; k++) { const a = i * 4 + k, b = i * 4 + ((k + 1) % 4), c = a + 4, d = b + 4; idx.push(a, c, b, b, c, d); }
  const e = N * 4; idx.push(e, e + 3, e + 1, e + 1, e + 3, e + 2);
  const g0 = new THREE.BufferGeometry(); g0.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g0.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g0.setIndex(idx);
  const g = g0.toNonIndexed(); g.computeVertexNormals(); return g;
}

/** Nacelle orientable et son hélice, chacune fusionnée. */
export function buildPod(): { pod: THREE.Group; prop: THREE.Group } {
  const M = shipMats(), pod = new THREE.Group(), prop = new THREE.Group();
  const prof = [[0, -0.98], [0.1, -0.93], [0.23, -0.78], [0.32, -0.52], [0.36, -0.2], [0.35, 0.2], [0.29, 0.6], [0.2, 0.88], [0.0, 0.9]].map(([r, z]) => new THREE.Vector2(r, z));
  pod.add(mesh(new THREE.LatheGeometry(prof, 22).rotateX(Math.PI / 2), M.copper));
  for (const [z, r] of [[-0.55, 0.325], [0.0, 0.365], [0.55, 0.31]]) { const b = mesh(new THREE.TorusGeometry(r, 0.022, 6, 24), M.brass, false); b.position.z = z; pod.add(b); }
  // renvoi d'angle vertical et ouïes
  const neck = mesh(new THREE.CylinderGeometry(0.15, 0.2, 0.45, 14), M.iron); neck.position.y = 0.36; pod.add(neck);
  for (const s of [1, -1]) for (let k = 0; k < 4; k++) { const v = mesh(new THREE.BoxGeometry(0.02, 0.03, 0.26), M.blackIron, false); v.position.set(s * 0.352, 0.11 - k * 0.07, 0.24); pod.add(v); }
  for (let k = 0; k < 4; k++) {
    const a = new THREE.Group(); a.rotation.z = (k * Math.PI) / 2;
    a.add(mesh(bladeGeometry(0, 0.86), M.wood), mesh(bladeGeometry(0.86, 1), M.brass, false)); prop.add(a);
  }
  const hub = mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.2, 14).rotateX(Math.PI / 2), M.brass); prop.add(hub);
  const spin = mesh(new THREE.SphereGeometry(0.15, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), M.copper); spin.scale.z = 1.7; spin.position.z = 0.1; prop.add(spin);
  bakeStatic(pod); bakeStatic(prop);
  prop.position.z = 1.0; pod.add(prop);
  return { pod, prop };
}
