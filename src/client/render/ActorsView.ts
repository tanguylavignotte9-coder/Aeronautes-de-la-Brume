import * as THREE from 'three';
import type { CrateState } from '../../shared/sim/state';
import type { WorldDef } from '../../shared/sim/worldGen';
import { CRATE_SIZE } from '../../shared/sim/shipLayout';
import { textCanvas } from './textures';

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

