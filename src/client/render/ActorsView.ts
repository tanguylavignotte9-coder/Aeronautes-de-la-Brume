import * as THREE from 'three';
import type { CrateState, NpcState } from '../../shared/sim/state';
import type { WorldDef } from '../../shared/sim/worldGen';
import { CRATE_SIZE } from '../../shared/sim/shipLayout';
import { mats } from './materials';
import { textCanvas } from './textures';

/** Caisses de marchandises, avec étiquette peinte (destination, poids, prime). */
export function crateMesh(c: CrateState, def: WorldDef): THREE.Object3D {
  const M = mats();
  const g = new THREE.Group();
  const s = CRATE_SIZE;
  const tc = textCanvas(256, 256);
  const ctx = tc.ctx;
  ctx.fillStyle = '#8a6438'; ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#4a3018'; ctx.lineWidth = 14; ctx.strokeRect(7, 7, 242, 242);
  ctx.beginPath(); ctx.moveTo(7, 7); ctx.lineTo(249, 249); ctx.stroke();
  ctx.fillStyle = 'rgba(230,215,180,0.92)'; ctx.fillRect(30, 70, 196, 116);
  ctx.fillStyle = '#1a0f06'; ctx.textAlign = 'center';
  const dest = def.cities.find((x) => x.id === c.to)?.name ?? c.to;
  ctx.font = 'bold 22px Georgia'; ctx.fillText('→ ' + dest.toUpperCase(), 128, 100, 186);
  ctx.font = '18px Georgia'; ctx.fillText(c.cargo, 128, 128, 186);
  ctx.font = 'bold 18px Georgia'; ctx.fillText(`${c.mass} kg — ${c.reward} c.`, 128, 160, 186);
  tc.texture.needsUpdate = true;
  const side = new THREE.MeshStandardMaterial({ map: tc.texture, roughness: 0.9 });
  const box = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), [side, side, M.deck, M.deck, side, side]);
  box.castShadow = box.receiveShadow = true;
  box.position.y = s / 2;
  g.add(box);
  return g;
}

/** Habitants : silhouettes simples mais variées. */
export function npcMesh(n: NpcState): { root: THREE.Object3D; legs: THREE.Object3D[] } {
  const rnd = (k: number) => ((Math.sin(n.look * 12.9898 + k * 78.233) * 43758.5453) % 1 + 1) % 1;
  const coats = [0x3b2f2a, 0x4a3b2a, 0x2c3440, 0x5a2e25, 0x3e4a3a, 0x6a5a40];
  const coat = new THREE.MeshStandardMaterial({ color: n.role === 'docker' ? 0x4a4038 : coats[Math.floor(rnd(1) * coats.length)], roughness: 0.9 });
  const skin = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(0.07, 0.35, 0.35 + rnd(2) * 0.35), roughness: 0.8 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1d1a18, roughness: 0.9 });
  const root = new THREE.Group();
  const h = 0.92 + rnd(3) * 0.14;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 0.75, 8), coat); body.position.y = 1.15 * h; root.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), skin); head.position.y = 1.68 * h; root.add(head);
  if (rnd(4) > 0.3) {
    const tall = n.role === 'merchant' || rnd(5) > 0.7;
    const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.13, tall ? 0.25 : 0.1, 10), dark); hat.position.y = (1.8 + (tall ? 0.1 : 0.03)) * h; root.add(hat);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 12), dark); brim.position.y = 1.78 * h; root.add(brim);
  }
  if (n.role === 'docker' || rnd(6) > 0.6) {
    const goggles = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.015, 4, 10), mats().brass); goggles.position.set(0, 1.72 * h, -0.12); root.add(goggles);
  }
  const legs: THREE.Object3D[] = [];
  for (const sx of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(sx * 0.1, 0.78 * h, 0);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.06, 0.78 * h, 6), dark); leg.position.y = -0.39 * h; pivot.add(leg);
    root.add(pivot); legs.push(pivot);
  }
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
  return { root, legs };
}
