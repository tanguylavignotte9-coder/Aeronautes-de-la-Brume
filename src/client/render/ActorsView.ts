import * as THREE from 'three';
import type { CrateState, NpcState } from '../../shared/sim/state';
import type { WorldDef } from '../../shared/sim/worldGen';
import { CRATE_SIZE } from '../../shared/sim/shipLayout';
import { textCanvas } from './textures';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Caisses de marchandises, avec étiquette peinte (destination, poids, prime). */
export function crateMesh(c: CrateState, def: WorldDef): THREE.Object3D {
  const g = new THREE.Group();
  const s = CRATE_SIZE;
  const tc = textCanvas(256, 256);
  const ctx = tc.ctx;
  ctx.fillStyle = '#8a6438'; ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#4a3018'; ctx.lineWidth = 14; ctx.strokeRect(7, 7, 242, 242);
  ctx.beginPath(); ctx.moveTo(7, 7); ctx.lineTo(249, 249); ctx.stroke();
  ctx.fillStyle = 'rgba(230,215,180,0.92)'; ctx.fillRect(30, 50, 196, 150);
  ctx.fillStyle = '#5a1a0a'; ctx.textAlign = 'center';
  ctx.font = 'italic 15px Georgia'; ctx.fillText(c.company ?? '', 128, 72, 186);
  ctx.fillStyle = '#1a0f06'; ctx.textAlign = 'center';
  const dest = def.cities.find((x) => x.id === c.to)?.name ?? c.to;
  ctx.font = 'bold 22px Georgia'; ctx.fillText('→ ' + dest.toUpperCase(), 128, 104, 186);
  ctx.font = '18px Georgia'; ctx.fillText(c.cargo, 128, 134, 186);
  ctx.font = 'bold 18px Georgia'; ctx.fillText(`${c.mass} kg — ${c.reward} c.`, 128, 168, 186);
  tc.texture.needsUpdate = true;
  const side = new THREE.MeshStandardMaterial({ map: tc.texture, roughness: 0.9 });
  const box = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), side);
  box.castShadow = box.receiveShadow = true;
  box.position.y = s / 2;
  g.add(box);
  return g;
}

/** Habitants : silhouettes simples mais variées (1 maillage + 2 jambes animées). */
const npcMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
const legGeo = new THREE.CylinderGeometry(0.07, 0.06, 1, 6).translate(0, -0.5, 0);
const legMat = new THREE.MeshStandardMaterial({ color: 0x1d1a18, roughness: 0.9 });

export function npcMesh(n: NpcState): { root: THREE.Object3D; legs: THREE.Object3D[] } {
  const rnd = (k: number) => ((Math.sin(n.look * 12.9898 + k * 78.233) * 43758.5453) % 1 + 1) % 1;
  const coats = [0x3b2f2a, 0x4a3b2a, 0x2c3440, 0x5a2e25, 0x3e4a3a, 0x6a5a40];
  const coat = new THREE.Color(n.role === 'docker' ? 0x4a4038 : coats[Math.floor(rnd(1) * coats.length)]);
  const skin = new THREE.Color().setHSL(0.07, 0.35, 0.35 + rnd(2) * 0.35);
  const dark = new THREE.Color(0x1d1a18);
  const brass = new THREE.Color(0xb58a3c);
  const h = 0.92 + rnd(3) * 0.14;
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, c: THREE.Color, x: number, y: number, z: number) => {
    g.translate(x, y, z);
    const nv = g.attributes.position.count;
    const col = new Float32Array(nv * 3);
    for (let i = 0; i < nv; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(g.index ? g.toNonIndexed() : g);
  };
  add(new THREE.CylinderGeometry(0.2, 0.26, 0.75, 8), coat, 0, 1.15 * h, 0);
  add(new THREE.SphereGeometry(0.13, 10, 8), skin, 0, 1.68 * h, 0);
  if (rnd(4) > 0.3) {
    const tall = n.role === 'merchant' || rnd(5) > 0.7;
    add(new THREE.CylinderGeometry(0.12, 0.13, tall ? 0.25 : 0.1, 10), dark, 0, (1.8 + (tall ? 0.1 : 0.03)) * h, 0);
    add(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 12), dark, 0, 1.78 * h, 0);
  }
  if (n.role === 'docker' || rnd(6) > 0.6) add(new THREE.TorusGeometry(0.05, 0.015, 4, 10), brass, 0, 1.72 * h, -0.12);
  for (const g of parts) for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k);
  const root = new THREE.Group();
  const body = new THREE.Mesh(mergeGeometries(parts, false)!, npcMat);
  body.castShadow = true;
  root.add(body);
  const legs: THREE.Object3D[] = [];
  for (const sx of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(sx * 0.1, 0.78 * h, 0);
    const leg = new THREE.Mesh(legGeo, legMat); leg.scale.y = 0.78 * h; pivot.add(leg);
    root.add(pivot); legs.push(pivot);
  }
  return { root, legs };
}
