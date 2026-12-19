import * as THREE from 'three';
import { ITEMS, type ItemId } from '../../shared/sim/items';
import { mats } from './materials';

const matCache = new Map<number, THREE.MeshStandardMaterial>();
const col = (c: number, metal = 0) => {
  const k = c * 4 + (metal > 0.3 ? 1 : 0);
  let m = matCache.get(k);
  if (!m) { m = new THREE.MeshStandardMaterial({ color: c, roughness: metal ? 0.4 : 0.8, metalness: metal }); matCache.set(k, m); }
  return m;
};

/** Maquette d'un objet (environ à l'échelle 1 : un pain fait 25 cm). Origine : posé sur la table. */
export function itemMesh(id: ItemId): THREE.Group {
  const g = new THREE.Group();
  const d = ITEMS[id];
  const M = mats();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); me.rotation.set(rx, ry, rz); me.castShadow = true; g.add(me); return me;
  };
  const C = col(d.color), cyl = (r: number, h: number, n = 10) => new THREE.CylinderGeometry(r, r, h, n);
  switch (id) {
    case 'pain': { const m = add(new THREE.SphereGeometry(0.1, 10, 6), C, 0, 0.04); m.scale.set(1.3, 0.55, 0.75); break; }
    case 'saucisson': add(new THREE.CapsuleGeometry(0.025, 0.2, 4, 8), C, 0, 0.026, 0, 0, 0, Math.PI / 2); break;
    case 'pomme': add(new THREE.SphereGeometry(0.04, 10, 8), C, 0, 0.04); add(cyl(0.004, 0.03, 4), col(0x4a2a10), 0, 0.085); break;
    case 'conserve': add(cyl(0.04, 0.1, 12), col(0xa0a0a0, 0.6), 0, 0.05); add(cyl(0.041, 0.05, 12), col(0xc84a2a), 0, 0.05); break;
    case 'eau': case 'biere': {
      add(cyl(0.035, 0.18, 10), col(d.color, 0.1), 0, 0.09); add(new THREE.CylinderGeometry(0.014, 0.035, 0.05, 10), col(d.color, 0.1), 0, 0.205);
      add(cyl(0.016, 0.02, 8), M.darkWood, 0, 0.235); add(cyl(0.036, 0.06, 10), col(id === 'eau' ? 0xe8f0f0 : 0xe8d8a0), 0, 0.08); break;
    }
    case 'thermos': add(cyl(0.04, 0.24, 12), C, 0, 0.12); add(cyl(0.043, 0.06, 12), col(0x2a2a24), 0, 0.27); break;
    case 'cle': add(new THREE.BoxGeometry(0.22, 0.012, 0.025), col(d.color, 0.8), 0, 0.01); add(new THREE.TorusGeometry(0.028, 0.012, 6, 10, 4.6), col(d.color, 0.8), 0.12, 0.01, 0, Math.PI / 2, 0, 0.8); break;
    case 'marteau': add(cyl(0.012, 0.28, 6), M.darkWood, 0, 0.014, 0, 0, 0, Math.PI / 2); add(new THREE.BoxGeometry(0.035, 0.035, 0.11), col(0x6a6a70, 0.7), 0.14, 0.018); break;
    case 'aiguille': add(cyl(0.05, 0.05, 12), col(0xd8c8a0), 0, 0.025); add(cyl(0.003, 0.16, 4), col(0xc0c0c8, 0.8), 0.03, 0.06, 0, 0, 0, 0.9); break;
    case 'burette': add(new THREE.SphereGeometry(0.06, 10, 6), col(d.color, 0.6), 0, 0.05).scale.set(1, 0.7, 1); add(new THREE.CylinderGeometry(0.004, 0.01, 0.16, 6), col(d.color, 0.6), 0.06, 0.12, 0, 0, 0, -0.8); break;
    case 'joint': add(new THREE.TorusGeometry(0.04, 0.008, 6, 16), col(0x2a2a2a), 0, 0.008, 0, Math.PI / 2); break;
    case 'rustine': add(new THREE.BoxGeometry(0.16, 0.012, 0.12), C, 0, 0.006); break;
    case 'tole': add(new THREE.BoxGeometry(0.22, 0.01, 0.16), col(d.color, 0.6), 0, 0.005); add(new THREE.BoxGeometry(0.05, 0.03, 0.05), col(0x3a2a1a), 0.06, 0.02, 0.04); break;
    case 'fusible': add(cyl(0.012, 0.05, 8), col(0xf0ece0), 0, 0.012, 0, 0, 0, Math.PI / 2); add(cyl(0.013, 0.015, 8), M.brass, 0.03, 0.012, 0, 0, 0, Math.PI / 2); add(cyl(0.013, 0.015, 8), M.brass, -0.03, 0.012, 0, 0, 0, Math.PI / 2); break;
    case 'lanterne': {
      add(cyl(0.06, 0.03, 10), col(d.color, 0.6), 0, 0.015); add(cyl(0.045, 0.12, 10), M.glass, 0, 0.09);
      const flame = add(new THREE.SphereGeometry(0.016, 6, 5), new THREE.MeshBasicMaterial({ color: 0xffc060 }), 0, 0.08); flame.name = 'flame'; flame.scale.y = 1.6; flame.castShadow = false;
      add(new THREE.ConeGeometry(0.06, 0.05, 10), col(d.color, 0.6), 0, 0.175); add(new THREE.TorusGeometry(0.035, 0.004, 4, 10, Math.PI), col(d.color, 0.6), 0, 0.2);
      break;
    }
    case 'longuevue': add(cyl(0.022, 0.16, 10), col(d.color, 0.8), 0.06, 0.03, 0, 0, 0, Math.PI / 2); add(cyl(0.028, 0.14, 10), M.darkWood, -0.08, 0.03, 0, 0, 0, Math.PI / 2); break;
    case 'montre': add(cyl(0.035, 0.012, 16), col(d.color, 0.8), 0, 0.006); add(cyl(0.03, 0.013, 16), col(0xf4ecd8), 0, 0.007); break;
    case 'boussole': add(cyl(0.04, 0.018, 16), col(d.color, 0.7), 0, 0.009); add(cyl(0.034, 0.019, 16), col(0xf0e8d0), 0, 0.009); break;
    default: add(cyl(0.12, 0.006, 24), col(0x141414), 0, 0.003); add(cyl(0.04, 0.007, 16), col(id === 'disque_valse' ? 0xc0505a : id === 'disque_java' ? 0x4a7ab0 : 0xd0a040), 0, 0.004);
  }
  return g;
}
