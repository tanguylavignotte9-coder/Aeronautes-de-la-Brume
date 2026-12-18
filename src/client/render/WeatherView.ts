import * as THREE from 'three';
import { FOG_TOP } from '../../shared/constants';
import type { WorldState } from '../../shared/sim/state';
import type { StormCell } from '../../shared/sim/weather';
import { Rng } from '../../shared/rng';

const RAIN_N = 5000;
const BOX = { x: 34, y: 26, z: 34 };
const CLOUD_BASE = FOG_TOP + 210;

/** Texture de nuage : amas de taches douces. */
function cloudTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const rng = new Rng(4242);
  for (let i = 0; i < 34; i++) {
    const x = 64 + rng.range(-28, 28), y = 64 + rng.range(-18, 20), r = rng.range(16, 36);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    // dessous plus sombre que le sommet
    const v = Math.round(rng.range(170, 235) * (1 - (y - 46) / 160));
    gr.addColorStop(0, `rgba(${v},${v},${v},0.85)`); gr.addColorStop(0.6, `rgba(${v},${v},${v},0.45)`); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Disque radial aux bords très fondus (dessous du plafond nuageux). */
function deckTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.75)'); gr.addColorStop(0.8, 'rgba(255,255,255,0.25)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Stries de pluie (canal alpha), répétables dans les deux sens. */
function shaftTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 64; c.height = 128;
  const g = c.getContext('2d')!;
  const rng = new Rng(77);
  for (let x = 0; x < 64; x++) {
    const a = rng.range(0.3, 1);
    g.fillStyle = `rgba(255,255,255,${a})`; g.fillRect(x, 0, 1, 128);
    // quelques trous verticaux pour que les stries « défilent »
    for (let k = 0; k < 3; k++) { const y = rng.range(0, 128), hh = rng.range(10, 40); g.clearRect(x, y, 1, hh); if (y + hh > 128) g.clearRect(x, 0, 1, y + hh - 128); }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping;
  return t;
}

interface CellView { group: THREE.Group; mat: THREE.SpriteMaterial; deck: THREE.Mesh; deckMat: THREE.MeshBasicMaterial; shaft: THREE.Group; shaftMat: THREE.ShaderMaterial; kind: StormCell['kind'] }
interface Bolt { mesh: THREE.Mesh; t: number; frames: number }

/** Pluie autour de la caméra, nuages des cellules, rideaux de pluie et éclairs. */
export class WeatherView {
  readonly group = new THREE.Group();
  private rain: THREE.LineSegments;
  private rainPos = new Float32Array(RAIN_N * 6);
  private drops = new Float32Array(RAIN_N * 3);
  private rainMat: THREE.LineBasicMaterial;
  private cells = new Map<number, CellView>();
  private cloudTex = cloudTexture();
  private shaftTex = shaftTexture();
  private deckTex = deckTexture();
  private bolts: Bolt[] = [];
  private boltMat = new THREE.MeshBasicMaterial({ color: 0xeef2ff, fog: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  /** Éclair en cours (0..1) : illumine la scène. */
  flash = 0;

  constructor() {
    for (let i = 0; i < RAIN_N; i++) {
      this.drops[i * 3] = (Math.random() - 0.5) * BOX.x;
      this.drops[i * 3 + 1] = (Math.random() - 0.5) * BOX.y;
      this.drops[i * 3 + 2] = (Math.random() - 0.5) * BOX.z;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.rainMat = new THREE.LineBasicMaterial({ color: 0xb8c2c8, transparent: true, opacity: 0.45, depthWrite: false });
    this.rain = new THREE.LineSegments(geo, this.rainMat);
    this.rain.frustumCulled = false;
    this.group.add(this.rain);
  }

  /**
   * rain : intensité locale (0..1), shelter : 0 dehors .. 1 à l'abri,
   * wind : vent local (m/s), day : 0 nuit .. 1 jour.
   */
  update(dt: number, w: WorldState, cam: THREE.Vector3, rain: number, shelter: number, wind: { x: number; z: number }, day: number, clearR = 0) {
    // ----- pluie ----- (à l'abri : on la voit tomber au-delà de l'auvent, pas dessous)
    const k = rain * (shelter >= 1 ? 1 : 1 - shelter * 0.5);
    const clear2 = clearR * clearR;
    const n = Math.round(RAIN_N * Math.min(1, k * 1.1));
    const fall = 9 + rain * 3;
    const sx = wind.x * 0.05, sy = -fall * 0.05, sz = wind.z * 0.05;
    const hx = BOX.x / 2, hy = BOX.y / 2, hz = BOX.z / 2;
    for (let i = 0; i < n; i++) {
      let x = this.drops[i * 3] + wind.x * dt, y = this.drops[i * 3 + 1] - fall * dt, z = this.drops[i * 3 + 2] + wind.z * dt;
      if (y < -hy) y += BOX.y; if (x < -hx) x += BOX.x; else if (x > hx) x -= BOX.x;
      if (z < -hz) z += BOX.z; else if (z > hz) z -= BOX.z;
      this.drops[i * 3] = x; this.drops[i * 3 + 1] = y; this.drops[i * 3 + 2] = z;
      // gouttes fixes dans le monde, répétées en damier : on dessine l'exemplaire le plus proche de la caméra
      const wx = cam.x + wrap(x - cam.x, hx), wy = cam.y + wrap(y - cam.y, hy), wz = cam.z + wrap(z - cam.z, hz);
      const o = i * 6;
      if (clear2 > 0 && (wx - cam.x) ** 2 + (wz - cam.z) ** 2 < clear2 && wy > cam.y - 3) {
        this.rainPos.fill(0, o, o + 6);
        continue;
      }
      this.rainPos[o] = wx; this.rainPos[o + 1] = wy; this.rainPos[o + 2] = wz;
      this.rainPos[o + 3] = wx + sx; this.rainPos[o + 4] = wy + sy; this.rainPos[o + 5] = wz + sz;
    }
    this.rain.geometry.setDrawRange(0, n * 2);
    (this.rain.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.rain.visible = n > 0 && cam.y > FOG_TOP;
    this.rainMat.color.setScalar(0.25 + 0.55 * day + this.flash * 0.6);

    // ----- nuages des cellules -----
    const alive = new Set<number>();
    for (const c of w.weather.cells) {
      alive.add(c.id);
      let v = this.cells.get(c.id);
      if (!v) { v = this.makeCell(c); this.cells.set(c.id, v); this.group.add(v.group); }
      v.group.position.set(c.x, 0, c.z);
      const fade = THREE.MathUtils.smoothstep(6000, 3500, Math.hypot(c.x - cam.x, c.z - cam.z));
      const dark = c.kind === 'storm' ? 0.32 : 0.55;
      const lum = (dark + (1 - dark) * (1 - c.power) * 0.4) * (0.18 + 0.82 * day) + this.flash * 0.7;
      v.mat.color.setScalar(lum);
      v.mat.opacity = Math.min(1, c.power * 1.6) * fade;
      v.deckMat.opacity = Math.min(1, c.power * 1.3) * fade * 0.8;
      v.deckMat.color.setScalar(lum * 0.85);
      v.shaftMat.uniforms.opacity.value = c.power * (c.kind === 'storm' ? 0.75 : 0.5) * fade;
      v.shaftMat.uniforms.color.value.setScalar(0.35 + 0.45 * day + this.flash * 0.4);
      v.shaftMat.uniforms.time.value += dt;
      v.shaft.visible = c.power > 0.12;
      v.group.scale.setScalar(1);
    }
    for (const [id, v] of this.cells) if (!alive.has(id)) { v.group.removeFromParent(); v.mat.dispose(); v.shaftMat.dispose(); v.deckMat.dispose(); this.cells.delete(id); }

    // ----- éclairs -----
    this.flash = Math.max(0, this.flash - Math.min(dt, 0.05) * 4);
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.t += dt; b.frames++;
      b.mesh.visible = b.frames <= 2 || b.t < 0.07 || (b.t > 0.12 && b.t < 0.2) || (b.t > 0.26 && b.t < 0.34);
      if (b.t > 0.4) { b.mesh.removeFromParent(); b.mesh.geometry.dispose(); this.bolts.splice(i, 1); }
    }
  }

  private makeCell(c: StormCell): CellView {
    const group = new THREE.Group();
    const storm = c.kind === 'storm';
    // couche nuageuse étalée : beaucoup de nuages plats et translucides qui se fondent en un plafond continu
    const mat = new THREE.SpriteMaterial({ map: this.cloudTex, transparent: true, depthWrite: false, opacity: 0, fog: false });
    const rng = new Rng(c.id * 9973);
    const count = storm ? 70 : 46;
    for (let i = 0; i < count; i++) {
      const s = new THREE.Sprite(mat);
      const a = rng.range(0, Math.PI * 2), r = Math.sqrt(rng.next()) * c.r * 1.3;
      // orages : quelques tours bourgeonnantes au cœur ; ailleurs, une nappe plate
      const tower = storm && r < c.r * 0.3 && rng.chance(0.5);
      const y = CLOUD_BASE + (tower ? rng.range(60, 300) : rng.range(-10, storm ? 70 : 45));
      s.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
      const edge = 1 - 0.45 * (r / (c.r * 1.3));
      const sz = rng.range(0.4, 0.6) * c.r * edge * (tower ? 0.7 : 1);
      s.scale.set(sz * 2.2, sz * (tower ? 1 : 0.6), 1);
      group.add(s);
    }
    if (storm) {
      for (let i = 0; i < 10; i++) {
        const s = new THREE.Sprite(mat);
        const a = rng.range(0, Math.PI * 2), r = rng.range(0, c.r * 0.8);
        s.position.set(Math.cos(a) * r, CLOUD_BASE + 360 + rng.range(-20, 20), Math.sin(a) * r);
        s.scale.set(c.r * 1.3, c.r * 0.28, 1);
        group.add(s);
      }
    }
    // dessous du plafond : un disque sombre aux bords fondus (vu d'en dessous, ciel bouché homogène)
    const deckMat = new THREE.MeshBasicMaterial({ map: this.deckTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0, fog: false });
    const deck = new THREE.Mesh(new THREE.CircleGeometry(c.r * 1.6, 40).rotateX(Math.PI / 2), deckMat);
    deck.position.y = CLOUD_BASE - 12;
    group.add(deck);
    // rideau de pluie : deux cylindres emboîtés, bords fondus selon l'angle de vue
    const h = CLOUD_BASE - FOG_TOP;
    const shaftMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
      uniforms: { map: { value: this.shaftTex }, color: { value: new THREE.Color(0.6, 0.6, 0.6) }, opacity: { value: 0 }, time: { value: 0 } },
      vertexShader: `varying vec2 vUv; varying float vFacing;
        void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0);
          vec3 n = normalize(normalMatrix * normal); vFacing = abs(dot(n, normalize(-mv.xyz)));
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; uniform vec3 color; uniform float opacity, time; varying vec2 vUv; varying float vFacing;
        void main(){
          float streak = texture2D(map, vec2(vUv.x * 6.0, vUv.y * 0.5 + time * 0.25)).a;
          float vert = smoothstep(0.0, 0.45, vUv.y) * (0.75 + 0.25 * vUv.y);
          float a = opacity * pow(vFacing, 1.6) * vert * (0.55 + 0.45 * streak);
          gl_FragColor = vec4(color, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const shaft = new THREE.Group();
    for (const [r0, r1] of [[0.55, 0.85], [0.95, 1.2]] as const) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(c.r * r0, c.r * r1, h, 36, 1, true), shaftMat);
      shaft.add(m);
    }
    shaft.position.y = FOG_TOP + h / 2;
    group.add(shaft);
    return { group, mat, deck, deckMat, shaft, shaftMat, kind: c.kind };
  }

  /** Éclair jusqu'au point d'impact ; renvoie la distance à la caméra. */
  bolt(pos: { x: number; y: number; z: number }, cam: THREE.Vector3): number {
    const top = new THREE.Vector3(pos.x + (Math.random() - 0.5) * 60, Math.max(pos.y + 120, CLOUD_BASE + 20), pos.z + (Math.random() - 0.5) * 60);
    const end = new THREE.Vector3(pos.x, pos.y, pos.z);
    const geos: THREE.BufferGeometry[] = [];
    const path = (a: THREE.Vector3, b: THREE.Vector3, segs: number, jag: number, w: number) => {
      let prev = a.clone();
      for (let i = 1; i <= segs; i++) {
        const p = a.clone().lerp(b, i / segs);
        if (i < segs) p.add(new THREE.Vector3((Math.random() - 0.5) * jag, (Math.random() - 0.5) * jag * 0.3, (Math.random() - 0.5) * jag));
        geos.push(segment(prev, p, w));
        if (i > 2 && i < segs - 1 && Math.random() < 0.18 && w > 1) {
          const br = p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 50, -rngr(20, 60), (Math.random() - 0.5) * 50));
          path(p, br, 5, jag * 0.6, w * 0.5);
        }
        prev = p;
      }
    };
    path(top, end, 18, 14, 2.4);
    const merged = mergeSimple(geos);
    const mesh = new THREE.Mesh(merged, this.boltMat);
    mesh.frustumCulled = false;
    this.group.add(mesh);
    this.bolts.push({ mesh, t: 0, frames: 0 });
    const d = cam.distanceTo(end);
    this.flash = Math.max(this.flash, 1 / (1 + (d / 700) ** 2));
    return d;
  }
}

function wrap(v: number, h: number): number {
  const span = h * 2;
  return ((((v + h) % span) + span) % span) - h;
}
function rngr(a: number, b: number) { return a + Math.random() * (b - a); }

function segment(a: THREE.Vector3, b: THREE.Vector3, w: number): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const g = new THREE.BoxGeometry(w, w, len);
  const m = new THREE.Matrix4().lookAt(a, b, Math.abs(b.y - a.y) > len * 0.98 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0));
  m.setPosition(a.clone().add(b).multiplyScalar(0.5));
  g.applyMatrix4(m);
  return g.toNonIndexed();
}

function mergeSimple(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let n = 0;
  for (const g of geos) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3);
  let o = 0;
  for (const g of geos) { pos.set(g.attributes.position.array as Float32Array, o); o += g.attributes.position.array.length; g.dispose(); }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  return out;
}
