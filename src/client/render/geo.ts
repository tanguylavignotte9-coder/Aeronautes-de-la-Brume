import * as THREE from 'three';

/** Boîte dont les UV sont en unités monde / scale (textures répétées sans étirement). */
export function worldBox(w: number, h: number, d: number, scale = 4): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const dims: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
    const i = f * 4 + k;
    uv.setXY(i, uv.getX(i) * dims[f][0] / scale, uv.getY(i) * dims[f][1] / scale);
  }
  return g;
}

export function placed(g: THREE.BufferGeometry, x: number, y: number, z: number, ry = 0): THREE.BufferGeometry {
  const m = new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);
  g.applyMatrix4(m);
  return g;
}

/** Fusion indexée, par copie directe des tableaux (le monde compte des dizaines de milliers de pièces). */
export function merge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const names = (['position', 'normal', 'uv'] as const).filter((k) => geos[0].attributes[k]);
  let nv = 0, ni = 0;
  for (const g of geos) {
    if (names.some((k) => !g.attributes[k])) throw new Error('merge : attributs incompatibles');
    const n = g.attributes.position.count; nv += n; ni += g.index ? g.index.count : n;
  }
  const out = new THREE.BufferGeometry();
  for (const k of names) {
    const size = k === 'uv' ? 2 : 3, a = new Float32Array(nv * size);
    let o = 0;
    for (const g of geos) { const src = g.attributes[k].array; a.set(src, o); o += src.length; }
    out.setAttribute(k, new THREE.BufferAttribute(a, size));
  }
  const ix = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let o = 0, base = 0;
  for (const g of geos) {
    const n = g.attributes.position.count;
    if (g.index) { const src = g.index.array; for (let i = 0; i < src.length; i++) ix[o++] = src[i] + base; } else for (let i = 0; i < n; i++) ix[o++] = base + i;
    base += n;
  }
  out.setIndex(new THREE.BufferAttribute(ix, 1));
  return out;
}

export function mesh(g: THREE.BufferGeometry, m: THREE.Material, shadows = true): THREE.Mesh {
  const me = new THREE.Mesh(g, m);
  me.castShadow = shadows; me.receiveShadow = true;
  return me;
}

/** Fusionne toutes les pièces fixes par matériau : quelques draw calls au lieu de centaines. */
export function bakeStatic(root: THREE.Group): THREE.Object3D[] {
  root.updateMatrixWorld(true);
  const details: THREE.Object3D[] = [];
  const byMat = new Map<string, { mat: THREE.Material; small: boolean; geos: THREE.BufferGeometry[]; shadow: boolean }>();
  const victims: THREE.Mesh[] = [];
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material)) return;
    for (let a: THREE.Object3D | null = o; a && a !== root; a = a.parent) if (a.userData.dynamic) return;
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    const local = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
    const scale = new THREE.Vector3().setFromMatrixScale(local);
    const small = m.geometry.boundingSphere!.radius * Math.max(scale.x, scale.y, scale.z) < 0.7;
    const key = m.material.uuid + (small ? ':s' : '');
    const entry = byMat.get(key) ?? { mat: m.material, small, geos: [], shadow: false };
    entry.geos.push(m.geometry.clone().applyMatrix4(local));
    entry.shadow ||= m.castShadow && !small;
    byMat.set(key, entry);
    victims.push(m);
  });
  for (const e of byMat.values()) {
    let merged: THREE.BufferGeometry | null = null;
    try { merged = merge(e.geos); } catch { merged = null; }
    if (!merged) continue;
    const out = new THREE.Mesh(merged, e.mat);
    out.castShadow = e.shadow; out.receiveShadow = true;
    root.add(out);
    if (e.small) details.push(out);
  }
  for (const v of victims) v.removeFromParent();
  return details;
}

/** Oriente le fil du bois dans la longueur des pièces parallélépipédiques. */
export function regrain(root: THREE.Object3D, wood: THREE.Material) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.material !== wood || m.geometry.type !== 'BoxGeometry' || m.geometry.userData.grained) return;
    m.geometry.userData.grained = true;
    const p = m.geometry.attributes.position, uv = m.geometry.attributes.uv;
    m.geometry.computeBoundingBox();
    const s = m.geometry.boundingBox!.getSize(new THREE.Vector3()).toArray();
    const L = s.indexOf(Math.max(...s)), a = (L + 1) % 3, b = (L + 2) % 3;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getComponent(i, a) + p.getComponent(i, b)) * 1.8, p.getComponent(i, L) * 0.8);
  });
}

/* ---------------- charpente et maçonnerie du monde ---------------- */

const UP = new THREE.Vector3(0, 1, 0), SIDE = new THREE.Vector3(1, 0, 0);

/** Poutre (boîte) tendue entre deux points. */
export function beam(a: THREE.Vector3, b: THREE.Vector3, w: number, h: number, scale = 3): THREE.BufferGeometry {
  const g = worldBox(w, h, a.distanceTo(b), scale);
  return g.applyMatrix4(aim(a, b));
}
function aim(a: THREE.Vector3, b: THREE.Vector3): THREE.Matrix4 {
  const dir = b.clone().sub(a).normalize();
  const m = new THREE.Matrix4().lookAt(a, b, Math.abs(dir.y) > 0.98 ? SIDE : UP);
  return m.setPosition(a.clone().add(b).multiplyScalar(0.5));
}
/** Poutre en I : deux semelles et une âme. */
export function girder(a: THREE.Vector3, b: THREE.Vector3, w: number, h: number): THREE.BufferGeometry[] {
  const L = a.distanceTo(b), t = Math.max(0.05, h * 0.12), m = aim(a, b);
  return [worldBox(w, t, L, 3).translate(0, h / 2 - t / 2, 0), worldBox(w, t, L, 3).translate(0, t / 2 - h / 2, 0), worldBox(w * 0.28, h - t * 2, L, 3)].map((g) => g.applyMatrix4(m));
}
/** Barre ronde entre deux points. */
export function bar(a: THREE.Vector3, b: THREE.Vector3, r: number, seg = 6): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(r, r, a.distanceTo(b), seg, 1, r < 0.12).rotateX(Math.PI / 2).applyMatrix4(aim(a, b));
}
/** Tuyau coudé passant par des points. */
export function tube(pts: THREE.Vector3[], r: number, seg = pts.length * 4, sides = 8): THREE.BufferGeometry {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), seg, r, sides, false);
}
/** Pièce tournée : profil [rayon, hauteur] de bas en haut. */
export function turned(profile: [number, number][], seg = 12): THREE.BufferGeometry {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg);
}

function quads(faces: { p: THREE.Vector3[]; uv: [number, number][] }[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uvs: number[] = [];
  const n = new THREE.Vector3(), e = new THREE.Vector3();
  for (const f of faces) for (let k = 1; k + 1 < f.p.length; k++) {
    n.copy(f.p[k]).sub(f.p[0]); e.copy(f.p[k + 1]).sub(f.p[0]); n.cross(e);
    if (n.lengthSq() < 1e-8) continue;
    n.normalize();
    for (const i of [0, k, k + 1]) { pos.push(f.p[i].x, f.p[i].y, f.p[i].z); nor.push(n.x, n.y, n.z); uvs.push(...f.uv[i]); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return g;
}

/**
 * Toit à pans francs, base w0×d0 à y=0, sommet w1×d1 à y=h : croupe (d1=0), pyramide (0,0),
 * pignon (w1=w0, d1=0) ou brisis. Le motif suit la pente, en unités monde.
 */
export function frustum(w0: number, d0: number, w1: number, d1: number, h: number, scale = 3): THREE.BufferGeometry {
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const b = [v(-w0 / 2, 0, d0 / 2), v(w0 / 2, 0, d0 / 2), v(w0 / 2, 0, -d0 / 2), v(-w0 / 2, 0, -d0 / 2)];
  const t = [v(-w1 / 2, h, d1 / 2), v(w1 / 2, h, d1 / 2), v(w1 / 2, h, -d1 / 2), v(-w1 / 2, h, -d1 / 2)];
  const faces = [];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const L0 = b[i].distanceTo(b[j]) / 2 / scale, L1 = t[i].distanceTo(t[j]) / 2 / scale;
    const s = (Math.hypot(h, i % 2 ? (w0 - w1) / 2 : (d0 - d1) / 2)) / scale;
    faces.push({ p: [b[i], b[j], t[j], t[i]], uv: [[-L0, 0], [L0, 0], [L1, s], [-L1, s]] as [number, number][] });
  }
  const flat = (p: THREE.Vector3[]) => ({ p, uv: p.map((q) => [q.x / scale, q.z / scale] as [number, number]) });
  faces.push(flat([b[3], b[2], b[1], b[0]]));
  if (w1 * d1 > 0) faces.push(flat(t));
  return quads(faces);
}

/** Toit à deux pans (faîtage selon x), épaisseur visible en rive ; les pignons restent ouverts. */
export function gable(w: number, d: number, h: number, t = 0.14, scale = 3): THREE.BufferGeometry {
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const s = Math.hypot(h, d / 2) / scale, L = w / 2 / scale, faces = [];
  for (const k of [1, -1]) {
    const e0 = v(-w / 2 * k, 0, d / 2 * k), e1 = v(w / 2 * k, 0, d / 2 * k), r1 = v(w / 2 * k, h, 0), r0 = v(-w / 2 * k, h, 0);
    const dn = (p: THREE.Vector3) => p.clone().setY(p.y - t);
    const uv: [number, number][] = [[-L, 0], [L, 0], [L, s], [-L, s]], e: [number, number][] = [[-L, 0], [L, 0], [L, t / scale], [-L, t / scale]];
    faces.push({ p: [e0, e1, r1, r0], uv }, { p: [dn(e1), dn(e0), dn(r0), dn(r1)], uv }, { p: [dn(e0), dn(e1), e1, e0], uv: e }, { p: [dn(e1), dn(r1), r1, e1], uv: e }, { p: [dn(r0), dn(e0), e0, r0], uv: e });
  }
  return quads(faces);
}
/** Triangle de maçonnerie d'un pignon (plein, d'épaisseur e, face selon ±z avant rotation). */
export function pediment(w: number, h: number, e: number, scale = 2): THREE.BufferGeometry {
  const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(0, h); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: e, bevelEnabled: false }).translate(0, 0, -e / 2);
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / scale, uv.getY(i) / scale);
  return g;
}

/** Nombre de travées et d'étages d'une façade : les fenêtres tombent toujours entières. */
export const bays = (len: number, size: number) => Math.max(1, Math.round(len / size));
/** Quatre murs dont la texture (grille de cells×cells fenêtres) est calée sur des travées entières. */
export function facadeBox(w: number, h: number, d: number, bay: number, storey: number, cells = 4, seed = 0): THREE.BufferGeometry {
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const ns = bays(h, storey);
  const wall = (a: THREE.Vector3, b: THREE.Vector3, k: number) => {
    const n = bays(a.distanceTo(b), bay), u0 = ((seed + k * 3) % cells) / cells, v0 = ((seed >> 3) % cells) / cells;
    const u1 = u0 + n / cells, v1 = v0 + ns / cells;
    return { p: [a, b, b.clone().setY(h), a.clone().setY(h)], uv: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] as [number, number][] };
  };
  const [x, z] = [w / 2, d / 2];
  return quads([wall(v(-x, 0, z), v(x, 0, z), 0), wall(v(x, 0, z), v(x, 0, -z), 1), wall(v(x, 0, -z), v(-x, 0, -z), 2), wall(v(-x, 0, -z), v(-x, 0, z), 3)]);
}

/** Masse irrégulière (feuillage, tas, rocher) : sphère bosselée, normales douces. */
export function lump(r: number, seed: number, sy = 1, rough = 0.22, detail = 1): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, detail);
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / r, y = p.getY(i) / r, z = p.getZ(i) / r;
    const k = 1 + rough * (Math.sin(x * 5.1 + seed) * Math.cos(z * 4.7 + seed * 1.7) + 0.6 * Math.sin(y * 7.3 + x * 3 + seed * 0.7));
    p.setXYZ(i, x * r * k, y * r * k * sy, z * r * k);
    n.setXYZ(i, x, y / sy, z);
    uv.setXY(i, (Math.atan2(z, x) / Math.PI) * r, y * r * 0.7);
  }
  g.normalizeNormals();
  return g;
}

/** Tonneau : douelles verticales et cercles de fer. */
export function barrel(r: number, h: number): { wood: THREE.BufferGeometry; hoops: THREE.BufferGeometry[] } {
  const wood = turned([[0, 0], [r * 0.82, 0], [r * 0.97, h * 0.28], [r, h * 0.5], [r * 0.97, h * 0.72], [r * 0.82, h], [r * 0.76, h], [r * 0.76, h - 0.03], [0, h - 0.03]], 12);
  const uv = wood.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * h, uv.getX(i) * 1.5);
  const hoop = (y: number, k: number) => new THREE.CylinderGeometry(r * k, r * k, h * 0.06, 12, 1, true).translate(0, y, 0);
  return { wood, hoops: [hoop(h * 0.1, 0.93), hoop(h * 0.3, 1.0), hoop(h * 0.7, 1.0), hoop(h * 0.9, 0.93)] };
}
