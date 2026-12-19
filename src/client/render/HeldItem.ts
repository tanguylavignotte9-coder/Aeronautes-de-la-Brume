import * as THREE from 'three';
import type { ItemId } from '../../shared/sim/items';
import { itemMesh } from './ItemModels';
import { clockTexture, compassTexture } from './textures';

/**
 * Objet tenu en main (case choisie de la barre). La lanterne éclaire vraiment (une lumière
 * toujours présente, éteinte sinon : pas de recompilation des shaders), la montre donne
 * l'heure, la boussole le nord.
 */
export class HeldItem {
  readonly root = new THREE.Group();
  private id: ItemId | null = null;
  private model: THREE.Object3D | null = null;
  readonly light = new THREE.PointLight(0xffb060, 0, 10, 1.4);
  private hands: { h: THREE.Object3D; m: THREE.Object3D } | null = null;
  private needle: THREE.Object3D | null = null;
  private flame: THREE.Object3D | null = null;
  private raise = 0;

  constructor(camera: THREE.Camera) {
    camera.add(this.root);
    this.light.position.set(0.25, -0.2, -0.45);
    camera.add(this.light);
  }

  set(id: ItemId | null) {
    if (id === this.id) return;
    this.id = id;
    if (this.model) { this.model.removeFromParent(); this.model = null; }
    this.hands = null; this.needle = null; this.flame = null; this.raise = 0;
    if (!id) return;
    let m: THREE.Object3D;
    if (id === 'montre' || id === 'boussole') {
      // cadran lisible, tenu face à soi
      m = new THREE.Group();
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.014, 24), new THREE.MeshStandardMaterial({ color: id === 'montre' ? 0xd8b060 : 0x9a7a40, metalness: 0.8, roughness: 0.35 }));
      rim.rotation.x = Math.PI / 2; m.add(rim);
      const face = new THREE.Mesh(new THREE.CircleGeometry(0.044, 32), new THREE.MeshBasicMaterial({ map: id === 'montre' ? clockTexture() : compassTexture() }));
      face.position.z = 0.0075; m.add(face);
      if (id === 'montre') {
        const mk = (w: number, l: number, z: number) => { const g = new THREE.Group(); const b = new THREE.Mesh(new THREE.BoxGeometry(w, l, 0.001), new THREE.MeshBasicMaterial({ color: 0x1a120a })); b.position.y = l / 2; g.add(b); g.position.z = z; m.add(g); return g; };
        this.hands = { h: mk(0.004, 0.024, 0.009), m: mk(0.003, 0.036, 0.01) };
        const bow = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.003, 4, 10), new THREE.MeshStandardMaterial({ color: 0xd8b060, metalness: 0.8 })); bow.position.y = 0.06; m.add(bow);
      } else {
        const n = new THREE.Group();
        const red = new THREE.Mesh(new THREE.ConeGeometry(0.006, 0.035, 4), new THREE.MeshBasicMaterial({ color: 0xb02a1a })); red.position.y = 0.0175; n.add(red);
        const blk = new THREE.Mesh(new THREE.ConeGeometry(0.006, 0.035, 4), new THREE.MeshBasicMaterial({ color: 0x2a2a2a })); blk.position.y = -0.0175; blk.rotation.z = Math.PI; n.add(blk);
        n.position.z = 0.01; m.add(n); this.needle = n;
      }
      m.position.set(0.14, -0.2, -0.36); m.rotation.x = 0.35;
    } else {
      m = itemMesh(id);
      const big = id === 'longuevue' || id === 'marteau' || id === 'cle';
      m.scale.setScalar(0.5);
      m.position.set(0.3, -0.29 - (id === 'lanterne' ? 0.03 : 0), -0.55);
      m.rotation.set(0.25, -0.5, 0);
      if (big) m.rotation.set(0.1, -1.2, -0.2);
      this.flame = m.getObjectByName('flame') ?? null;
    }
    m.traverse((o) => { o.castShadow = false; const mm = (o as THREE.Mesh).material as THREE.Material | undefined; if (mm) mm.depthTest = true; });
    this.root.add(m);
    this.model = m;
  }

  /** zoom : 0..1 (clic droit) ; heading : lacet de la caméra (rad). */
  update(dt: number, hours: number, camYaw: number, night: number, bob: number, zoom: number) {
    this.light.intensity = this.id === 'lanterne' ? (1.2 + night * 2.2) * (0.92 + Math.random() * 0.12) : 0;
    if (!this.model) return;
    // la longue-vue se porte à l'œil quand on vise
    this.raise += ((this.id === 'longuevue' ? zoom : 0) - this.raise) * Math.min(1, dt * 8);
    this.model.visible = this.raise < 0.9;
    this.model.position.y += (Math.sin(bob * 0.5) * 0.008 - (this.model.userData.bob ?? 0));
    this.model.userData.bob = Math.sin(bob * 0.5) * 0.008;
    if (this.hands) {
      const h = hours % 12, m = (hours % 1) * 60;
      this.hands.h.rotation.z = -(h / 12) * Math.PI * 2;
      this.hands.m.rotation.z = -(m / 60) * Math.PI * 2;
    }
    if (this.needle) {
      // le nord (−z du monde) : la rose tourne à l'opposé du regard, avec un peu d'inertie
      let d = -camYaw - this.needle.rotation.z;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.needle.rotation.z += d * Math.min(1, dt * 3);
    }
    if (this.flame) this.flame.scale.set(1, 1.4 + Math.random() * 0.4, 1);
  }

  get current() { return this.id; }
}
