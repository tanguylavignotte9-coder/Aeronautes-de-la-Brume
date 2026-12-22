import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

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

export function merge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepared = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of prepared) {
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  }
  return mergeGeometries(prepared, false)!;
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
