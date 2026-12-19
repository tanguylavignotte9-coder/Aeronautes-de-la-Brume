import * as THREE from 'three';
import { type Terrain, T_N, T_RES, T_HALF, fbm } from '../../shared/sim/terrain';
import { Rng } from '../../shared/rng';

/**
 * Montagnes qui crèvent la mer de brume : un seul maillage tiré de la grille de relief
 * partagée (seules les mailles émergées sont construites), teinté par sommet selon
 * l'altitude et la pente — mousses sombres au ras de la brume, roche brun-gris, éboulis
 * clairs, neige sur les replats au-dessus du plafond nuageux.
 */
export class TerrainView {
  readonly mesh: THREE.Mesh;

  constructor(t: Terrain) {
    const N = T_N, h = t.h;
    const pos = new Float32Array(N * N * 3);
    const col = new Float32Array(N * N * 3);
    const nor = new Float32Array(N * N * 3);
    const uv = new Float32Array(N * N * 2);
    const moss = new THREE.Color(0x34432c), mossWet = new THREE.Color(0x26342a);
    const rock = new THREE.Color(0x6a655c), rockDark = new THREE.Color(0x433d3b), scree = new THREE.Color(0x8d8478);
    const snow = new THREE.Color(0xe6ecf2), rust = new THREE.Color(0x7a4a32);
    const c = new THREE.Color();
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i;
      const x = -T_HALF + i * T_RES, z = -T_HALF + j * T_RES, y = h[k];
      pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
      const hl = h[j * N + Math.max(0, i - 1)], hr = h[j * N + Math.min(N - 1, i + 1)];
      const hd = h[Math.max(0, j - 1) * N + i], hu = h[Math.min(N - 1, j + 1) * N + i];
      const nx = hl - hr, nz = hd - hu, ny = 2 * T_RES;
      const l = Math.hypot(nx, ny, nz);
      nor[k * 3] = nx / l; nor[k * 3 + 1] = ny / l; nor[k * 3 + 2] = nz / l;
      const flat = ny / l; // 1 = replat, 0 = falaise
      const n1 = fbm(x / 180, z / 180, 3, 9);
      const n2 = fbm(x / 40, z / 40, 2, 19);
      // au ras de la brume : mousse et lichens ; plus haut : roche, falaises sombres
      c.copy(moss).lerp(mossWet, n2);
      const rockC = rock.clone().lerp(rockDark, Math.min(1, (1 - flat) * 1.6 + n2 * 0.3)).lerp(rust, Math.max(0, n1 - 0.6) * 1.2);
      c.lerp(rockC, THREE.MathUtils.smoothstep(y, 20 + n1 * 60, 110 + n1 * 80));
      c.lerp(scree, THREE.MathUtils.smoothstep(y, 220, 320) * flat * 0.6);
      // neige sur les replats au-dessus du plafond
      const sn = THREE.MathUtils.smoothstep(y, 300 + n1 * 70, 360 + n1 * 70) * THREE.MathUtils.smoothstep(flat, 0.55, 0.8);
      c.lerp(snow, sn);
      const v = 0.85 + n2 * 0.3;
      col[k * 3] = c.r * v; col[k * 3 + 1] = c.g * v; col[k * 3 + 2] = c.b * v;
      uv[k * 2] = x / 37 + z / 91; uv[k * 2 + 1] = y / 37 + z / 53;
    }
    const idx: number[] = [];
    for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) {
      const a = j * N + i, b = a + 1, cc = a + N, d = cc + 1;
      if (Math.max(h[a], h[b], h[cc], h[d]) < -25) continue; // sous la brume opaque
      idx.push(a, cc, b, b, cc, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeBoundingSphere();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: rockTexture(), roughness: 0.95, metalness: 0 });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
  }
}

/** Grain de roche (gris neutre, module la teinte des sommets). */
function rockTexture(): THREE.CanvasTexture {
  const n = 256;
  const c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c8c8c8'; g.fillRect(0, 0, n, n);
  const rng = new Rng(4242);
  // strates et fissures
  for (let k = 0; k < 90; k++) {
    const y = rng.range(0, n), a = rng.range(0.05, 0.22);
    g.strokeStyle = `rgba(40,36,32,${a * 0.35})`; g.lineWidth = rng.range(0.6, 3);
    g.beginPath(); g.moveTo(0, y);
    for (let x = 0; x <= n; x += 16) g.lineTo(x, y + rng.range(-5, 5));
    g.stroke();
  }
  for (let k = 0; k < 2200; k++) {
    const v = Math.round(rng.range(120, 255));
    g.fillStyle = `rgba(${v},${v},${v},${rng.range(0.15, 0.45)})`;
    g.fillRect(rng.range(0, n), rng.range(0, n), rng.range(1, 5), rng.range(1, 4));
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
