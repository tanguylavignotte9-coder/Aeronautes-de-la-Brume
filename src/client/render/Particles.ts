import * as THREE from 'three';
import { smokeSprite } from './textures';

interface P { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; grow: number; r: number; g: number; b: number; a: number }

/** Fumées et vapeurs (CPU, un seul draw call). */
export class Particles {
  private max = 1500;
  private list: P[] = [];
  private geo = new THREE.BufferGeometry();
  private pos = new Float32Array(this.max * 3);
  private col = new Float32Array(this.max * 4);
  private size = new Float32Array(this.max);
  readonly points: THREE.Points;
  get count() { return this.list.length; }

  constructor() {
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    this.geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { map: { value: smokeSprite() }, scale: { value: 600 }, light: { value: 1 } },
      vertexShader: `attribute float size; attribute vec4 color; varying vec4 vC; uniform float scale;
        void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; uniform float light; varying vec4 vC;
        void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vC.rgb * light, vC.a * t.a);
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
  }

  emit(p: THREE.Vector3, v: THREE.Vector3, o: { life: number; size: number; grow: number; color: number; alpha: number; spread?: number }) {
    if (this.list.length >= this.max) this.list.shift();
    const c = new THREE.Color(o.color);
    const s = o.spread ?? 0.2;
    this.list.push({ x: p.x, y: p.y, z: p.z, vx: v.x + (Math.random() - 0.5) * s, vy: v.y + (Math.random() - 0.5) * s, vz: v.z + (Math.random() - 0.5) * s, life: 0, max: o.life * (0.8 + Math.random() * 0.4), size: o.size, grow: o.grow, r: c.r, g: c.g, b: c.b, a: o.alpha });
  }

  update(dt: number, wind: { x: number; z: number }, light: number) {
    (this.points.material as THREE.ShaderMaterial).uniforms.light.value = light;
    let n = 0;
    this.list = this.list.filter((p) => (p.life += dt) < p.max);
    for (const p of this.list) {
      p.vx += (wind.x - p.vx) * dt * 0.5; p.vz += (wind.z - p.vz) * dt * 0.5; p.vy *= 1 - dt * 0.3;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const t = p.life / p.max;
      this.pos[n * 3] = p.x; this.pos[n * 3 + 1] = p.y; this.pos[n * 3 + 2] = p.z;
      this.col[n * 4] = p.r; this.col[n * 4 + 1] = p.g; this.col[n * 4 + 2] = p.b; this.col[n * 4 + 3] = p.a * (1 - t) * Math.min(1, t * 8);
      this.size[n] = p.size + p.grow * p.life;
      n++;
    }
    this.geo.setDrawRange(0, n);
    for (const k of ['position', 'color', 'size']) (this.geo.attributes[k] as THREE.BufferAttribute).needsUpdate = true;
  }
}
