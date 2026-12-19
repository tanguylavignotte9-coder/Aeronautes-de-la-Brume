import * as THREE from 'three';
import type { NpcState } from '../../shared/sim/state';

const COATS = [0x3b2f2a, 0x4a3b2a, 0x2c3440, 0x5a2e25, 0x3e4a3a, 0x6a5a40, 0x55453a, 0x2e2a36];
const KIDS = [0x8a3a2a, 0x3a5a8a, 0x7a6a2a, 0x5a3a6a, 0x2a6a5a];
const ROLE_COAT: Partial<Record<NpcState['role'], number[]>> = {
  docker: [0x4a4038, 0x3a3630, 0x5a4a3a],
  keeper: [0xd8d0bc, 0xc8bca0],          // tablier clair
  wright: [0x2a3a5a, 0x34405a],          // bleu de chauffe
  worker: [0x4a4a4e, 0x3a3e44],
  crier: [0x7a1e18],
  child: KIDS,
};

interface Inst { mesh: THREE.InstancedMesh; n: number }
const tmpM = new THREE.Matrix4(), tmpR = new THREE.Matrix4(), tmpA = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpV = new THREE.Vector3(), tmpS = new THREE.Vector3(), UPV = new THREE.Vector3(0, 1, 0);

/**
 * La foule des villes en rendu instancié : un appel de dessin par pièce (corps, tête,
 * chapeau, bras, jambes, caisse, marteau) pour toutes les silhouettes visibles.
 * Gestes selon l'activité : porter, crier, marteler, bavarder, jouer.
 */
export class CrowdView {
  readonly group = new THREE.Group();
  private parts: Record<string, Inst> = {};
  private phase: Float32Array;
  private scale: Float32Array;
  private hatKind: Uint8Array;
  private lookYaw: Float32Array;
  visibleCount = 0;
  private colored = false;

  constructor(private npcs: NpcState[]) {
    const N = npcs.length;
    this.phase = new Float32Array(N); this.scale = new Float32Array(N); this.hatKind = new Uint8Array(N); this.lookYaw = new Float32Array(N);
    const mat = (c: number, r = 0.85) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
    const make = (name: string, geo: THREE.BufferGeometry, m: THREE.Material, count: number, shadow = false) => {
      const mesh = new THREE.InstancedMesh(geo, m, count);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.castShadow = shadow; mesh.receiveShadow = false; mesh.frustumCulled = false;
      mesh.count = 0;
      this.group.add(mesh);
      this.parts[name] = { mesh, n: 0 };
    };
    make('body', new THREE.CylinderGeometry(0.2, 0.26, 0.75, 8).translate(0, 1.15, 0), mat(0xffffff), N, true);
    make('skirt', new THREE.CylinderGeometry(0.26, 0.3, 0.3, 8).translate(0, 0.72, 0), mat(0xffffff), N);
    make('head', new THREE.SphereGeometry(0.13, 10, 8).translate(0, 1.68, 0), mat(0xffffff), N);
    make('cap', new THREE.CylinderGeometry(0.13, 0.14, 0.1, 10).translate(0, 1.82, 0), mat(0xffffff), N);
    make('top', new THREE.CylinderGeometry(0.12, 0.13, 0.26, 10).translate(0, 1.92, 0), mat(0x1a1816), N);
    make('brim', new THREE.CylinderGeometry(0.21, 0.21, 0.02, 12).translate(0, 1.78, 0), mat(0x1a1816), N);
    make('arm', new THREE.CylinderGeometry(0.055, 0.05, 0.62, 6).translate(0, -0.31, 0), mat(0xffffff), N * 2);
    make('leg', new THREE.CylinderGeometry(0.07, 0.06, 0.78, 6).translate(0, -0.39, 0), mat(0x1d1a18, 0.9), N * 2);
    make('crate', new THREE.BoxGeometry(0.55, 0.42, 0.42), mat(0x7a5a3a, 0.9), N);
    make('hammer', new THREE.BoxGeometry(0.05, 0.05, 0.16).translate(0, -0.62, 0.06), mat(0x5a5a60, 0.4), N);
    npcs.forEach((n, i) => {
      const rnd = (k: number) => ((Math.sin(n.look * 12.9898 + k * 78.233) * 43758.5453) % 1 + 1) % 1;
      this.phase[i] = rnd(9) * 6;
      this.scale[i] = n.role === 'child' ? 0.6 + rnd(3) * 0.08 : 0.92 + rnd(3) * 0.14;
      const r4 = rnd(4);
      this.hatKind[i] = n.role === 'child' ? (r4 > 0.6 ? 1 : 0) : n.role === 'merchant' || n.role === 'crier' ? 2 : r4 > 0.75 ? 0 : r4 > 0.25 ? 1 : 2;
    });
  }

  private colorize() {
    const P = this.parts;
    const c = new THREE.Color();
    this.npcs.forEach((n, i) => {
      const rnd = (k: number) => ((Math.sin(n.look * 12.9898 + k * 78.233) * 43758.5453) % 1 + 1) % 1;
      const pal = ROLE_COAT[n.role] ?? COATS;
      c.setHex(pal[Math.floor(rnd(1) * pal.length)]);
      P.body.mesh.setColorAt(i, c); P.skirt.mesh.setColorAt(i, c);
      P.arm.mesh.setColorAt(i * 2, c); P.arm.mesh.setColorAt(i * 2 + 1, c);
      c.setHSL(0.07, 0.35, 0.35 + rnd(2) * 0.35);
      P.head.mesh.setColorAt(i, c);
      c.setHex([0x1d1a18, 0x3a2a1a, 0x4a4a3a][Math.floor(rnd(7) * 3)]);
      P.cap.mesh.setColorAt(i, c);
    });
  }

  /** Nombre d'habitants visibles à moins de r mètres (ambiance sonore). */
  countNear(cam: THREE.Vector3, r: number) {
    let k = 0;
    const r2 = r * r;
    for (const n of this.npcs) if (n.visible && (n.pos.x - cam.x) ** 2 + (n.pos.z - cam.z) ** 2 < r2) k++;
    return k;
  }

  update(npcs: NpcState[], prev: { x: number; y: number; z: number; yaw: number }[], alpha: number, cam: THREE.Vector3, dt: number, t: number) {
    this.npcs = npcs;
    if (!this.colored) { this.colorize(); this.colored = true; }
    const P = this.parts;
    for (const k in P) P[k].n = 0;
    const put = (name: string, m: THREE.Matrix4) => { const p = P[name]; p.mesh.setMatrixAt(p.n++, m); };
    let vis = 0;
    for (let i = 0; i < npcs.length; i++) {
      const n = npcs[i];
      if (!n.visible) continue;
      const pv = prev[i] ?? n.pos;
      const x = pv.x + (n.pos.x - pv.x) * alpha, y = pv.y + (n.pos.y - pv.y) * alpha, z = pv.z + (n.pos.z - pv.z) * alpha;
      const d2 = (x - cam.x) ** 2 + (z - cam.z) ** 2;
      if (d2 > 320 * 320) continue;
      vis++;
      const s = this.scale[i];
      const moving = n.speed > 0;
      this.phase[i] += dt * (moving ? n.speed * 4.2 / Math.max(0.6, s) : 1);
      const ph = this.phase[i];
      let hop = 0;
      if (n.role === 'child' && !moving && n.activity === 'play') hop = Math.abs(Math.sin(t * 7 + ph)) * 0.12;
      // il tourne la tête vers le joueur quand on passe tout près
      let look = 0;
      if (d2 < 16 && !moving) {
        const want = Math.atan2(-(cam.x - x), -(cam.z - z)) - n.yaw;
        look = Math.max(-1.1, Math.min(1.1, Math.atan2(Math.sin(want), Math.cos(want))));
      }
      this.lookYaw[i] += (look - this.lookYaw[i]) * Math.min(1, dt * 3);
      tmpQ.setFromAxisAngle(UPV, n.yaw);
      tmpR.compose(tmpV.set(x, y + hop, z), tmpQ, tmpS.set(s, s, s));
      // les instances sont tassées : la couleur suit le slot
      this.copyColor(i, P.body.n);
      put('body', tmpR);
      if (this.npcs[i].look % 5 === 0 && n.role !== 'docker' && n.role !== 'child' && n.role !== 'wright') put('skirt', tmpR);
      tmpA.makeRotationY(this.lookYaw[i]);
      tmpM.multiplyMatrices(tmpR, tmpA);
      put('head', tmpM);
      const hk = this.hatKind[i];
      if (hk === 1) put('cap', tmpM); else if (hk === 2) { put('top', tmpM); put('brim', tmpM); }
      // jambes
      const sw = moving ? Math.sin(ph) * (n.role === 'child' ? 0.7 : 0.5) : 0;
      for (const sx of [-1, 1]) {
        tmpA.makeRotationX(sx * sw).setPosition(sx * 0.1, 0.78, 0);
        tmpM.multiplyMatrices(tmpR, tmpA);
        put('leg', tmpM);
      }
      // bras : selon l'activité
      let ra = moving ? -Math.sin(ph) * 0.4 : 0, la = moving ? Math.sin(ph) * 0.4 : 0, rz = 0.12, lz = 0.12;
      const act = n.activity;
      let hammer = false, crate = false;
      if (act === 'carry' && moving) { ra = la = -2.7; rz = lz = 0.25; crate = true; }
      else if (!moving) {
        const g = Math.sin(t * 0.9 + ph * 3);
        if (act === 'cry') { ra = -2.6 + Math.sin(t * 5 + ph) * 0.35; la = -0.3; }
        else if (act === 'hammer') { ra = -1.3 + Math.sin(t * 6 + ph) * 0.75; la = -0.6; hammer = true; }
        else if (act === 'talk') { ra = g > 0.3 ? -0.9 - Math.sin(t * 3 + ph) * 0.3 : -0.1; la = g < -0.6 ? -0.7 : -0.05; }
        else if (act === 'sell') { ra = g > 0.6 ? -1.1 : -0.35; la = -0.35; rz = lz = 0.05; }
        else if (act === 'play') { ra = -0.8 - Math.abs(Math.sin(t * 7 + ph)) * 1.5; la = ra; }
      }
      for (const [sx, ax, az] of [[1, ra, rz], [-1, la, lz]] as const) {
        tmpQ.setFromEuler(new THREE.Euler(ax, 0, sx * az));
        tmpA.compose(tmpV.set(sx * 0.27, 1.48, 0), tmpQ, tmpS.set(1, 1, 1));
        tmpM.multiplyMatrices(tmpR, tmpA);
        put('arm', tmpM);
        if (sx === 1 && hammer) put('hammer', tmpM);
      }
      if (crate) { tmpA.makeTranslation(0, 2.05, 0); tmpM.multiplyMatrices(tmpR, tmpA); put('crate', tmpM); }
    }
    for (const k in P) {
      const p = P[k];
      p.mesh.count = p.n;
      p.mesh.instanceMatrix.needsUpdate = true;
      if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
    }
    this.visibleCount = vis;
  }

  /** Les couleurs sont rangées par slot tassé : on recopie celles de l'habitant i. */
  private palette: Float32Array | null = null;
  private copyColor(i: number, slot: number) {
    const P = this.parts;
    if (!this.palette) {
      // mémorise les couleurs d'origine (indice = habitant) : corps, tête, chapeau
      const N = this.npcs.length;
      this.palette = new Float32Array(N * 9);
      const b = P.body.mesh.instanceColor!.array, h = P.head.mesh.instanceColor!.array, c = P.cap.mesh.instanceColor!.array;
      for (let k = 0; k < N; k++) for (let j = 0; j < 3; j++) { this.palette[k * 9 + j] = b[k * 3 + j]; this.palette[k * 9 + 3 + j] = h[k * 3 + j]; this.palette[k * 9 + 6 + j] = c[k * 3 + j]; }
    }
    const pal = this.palette;
    const set = (name: string, idx: number, off: number) => { const a = P[name].mesh.instanceColor!.array as Float32Array; a[idx * 3] = pal[i * 9 + off]; a[idx * 3 + 1] = pal[i * 9 + off + 1]; a[idx * 3 + 2] = pal[i * 9 + off + 2]; };
    set('body', slot, 0);
    set('head', P.head.n, 3);
    set('cap', P.cap.n, 6);
    set('arm', P.arm.n, 0); set('arm', P.arm.n + 1, 0);
    set('skirt', P.skirt.n, 0);
  }
}

/** Pigeons des places : picorent, s'envolent quand on approche, se reposent plus loin. */
export class Pigeons {
  readonly mesh: THREE.InstancedMesh;
  private birds: { home: THREE.Vector3; pos: THREE.Vector3; vel: THREE.Vector3; yaw: number; fly: number; peck: number }[] = [];
  private wing: THREE.InstancedMesh;

  constructor(spots: { x: number; y: number; z: number }[]) {
    const body = new THREE.SphereGeometry(0.09, 6, 5).scale(0.8, 0.75, 1.4).translate(0, 0.1, 0);
    const mat = new THREE.MeshStandardMaterial({ color: 0x6a6e78, roughness: 0.9 });
    const N = spots.length * 9;
    this.mesh = new THREE.InstancedMesh(body, mat, N);
    this.wing = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.42, 0.1).translate(0, 0.12, 0), new THREE.MeshStandardMaterial({ color: 0x5a5e68, roughness: 0.9, side: THREE.DoubleSide }), N);
    this.mesh.frustumCulled = this.wing.frustumCulled = false;
    let k = 0;
    for (const s of spots) for (let i = 0; i < 9; i++, k++) {
      const a = (k * 2.39) % (Math.PI * 2), r = 1 + ((k * 7) % 5);
      const home = new THREE.Vector3(s.x + Math.cos(a) * r, s.y, s.z + Math.sin(a) * r);
      this.birds.push({ home, pos: home.clone(), vel: new THREE.Vector3(), yaw: a, fly: 0, peck: k });
    }
  }

  update(cam: THREE.Vector3, dt: number, t: number) {
    let n = 0;
    const q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), e = new THREE.Euler();
    for (const b of this.birds) {
      const d2 = b.pos.distanceToSquared(cam);
      if (d2 > 140 * 140) continue;
      if (b.fly <= 0 && d2 < 3.2 * 3.2) {
        // envol : on s'écarte du promeneur
        b.fly = 2.5 + Math.random() * 2;
        b.vel.set(b.pos.x - cam.x, 0, b.pos.z - cam.z).normalize().multiplyScalar(4).setY(3.5);
      }
      if (b.fly > 0) {
        b.fly -= dt;
        b.pos.addScaledVector(b.vel, dt);
        b.vel.y -= dt * 1.2;
        b.yaw = Math.atan2(-b.vel.x, -b.vel.z);
        if (b.fly <= 0) { const a = Math.random() * 6.28, r = 1 + Math.random() * 6; b.pos.set(b.home.x + Math.cos(a) * r, b.home.y, b.home.z + Math.sin(a) * r); }
      } else {
        // marche à petits pas et picore
        b.peck += dt;
        if (Math.sin(b.peck * 0.7) > 0.97) b.yaw += (Math.random() - 0.5) * 2;
      }
      const peck = b.fly > 0 ? 0 : Math.max(0, Math.sin(t * 5 + b.peck * 3)) * 0.5;
      e.set(peck, b.yaw, 0, 'YXZ'); q.setFromEuler(e);
      tmpM.compose(b.pos, q, s);
      this.mesh.setMatrixAt(n, tmpM);
      // ailes : battent en vol, repliées au sol
      const flap = b.fly > 0 ? Math.sin(t * 30 + b.peck) * 0.9 : 0;
      e.set(0, b.yaw + Math.PI / 2, flap, 'YXZ'); q.setFromEuler(e);
      tmpS.set(b.fly > 0 ? 1 : 0.5, 1, 1);
      tmpM.compose(b.pos, q, tmpS);
      this.wing.setMatrixAt(n, tmpM);
      n++;
    }
    this.mesh.count = this.wing.count = n;
    this.mesh.instanceMatrix.needsUpdate = this.wing.instanceMatrix.needsUpdate = true;
  }

  get objects() { return [this.mesh, this.wing]; }
}
