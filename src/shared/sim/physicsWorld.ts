import RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3 } from '../math';
import { rightOf, vadd, vscale, localToWorld } from '../math';
import type { WorldDef } from './worldGen';
import { SHIP_COLLIDERS, CRATE_SIZE } from './shipLayout';
import { PLAYER_HALF_HEIGHT, PLAYER_RADIUS } from '../constants';

let ready: Promise<void> | null = null;
export function initPhysics(): Promise<void> {
  if (!ready) ready = RAPIER.init();
  return ready;
}

const yawQuat = (yaw: number) => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });

/** Enveloppe Rapier : collisions du décor, des ponts de dirigeables et des personnages. */
export class PhysicsWorld {
  readonly world: RAPIER.World;
  private controller: RAPIER.KinematicCharacterController;
  /** Colliders des dirigeables : sans corps rigide (le contrôleur de personnage de Rapier
   *  se bloque sur les corps cinématiques) ; on les replace nous-mêmes à chaque tick. */
  private shipParts = new Map<string, { col: RAPIER.Collider; local: Vec3; yaw: number }[]>();
  private shipPose = new Map<string, { pos: Vec3; yaw: number }>();
  private colliderOwner = new Map<number, { kind: 'ship' | 'crate' | 'player' | 'static'; id: string }>();
  private playerColliders = new Map<string, RAPIER.Collider>();
  private crateColliders = new Map<string, RAPIER.Collider>();

  constructor(def: WorldDef) {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.controller = this.world.createCharacterController(0.02);
    this.controller.enableSnapToGround(0.35);
    this.controller.enableAutostep(0.35, 0.2, false);
    this.controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
    this.controller.setApplyImpulsesToDynamicBodies(false);
    this.buildStatic(def);
  }

  private box(c: Vec3, h: Vec3, yaw = 0): RAPIER.Collider {
    const desc = RAPIER.ColliderDesc.cuboid(h.x, h.y, h.z).setTranslation(c.x, c.y, c.z).setRotation(yawQuat(yaw));
    return this.world.createCollider(desc);
  }

  private buildStatic(def: WorldDef) {
    for (const c of def.cities) {
      const y = c.center.y;
      this.box({ x: c.center.x, y: y - 1.5, z: c.center.z }, { x: c.half, y: 1.5, z: c.half });
      for (const h of c.houses) this.box({ x: h.x, y: y + h.h / 2, z: h.z }, { x: h.w / 2, y: h.h / 2, z: h.d / 2 });
      for (const t of c.towers) if (t.bottom >= y - 1) this.box({ x: t.x, y: (t.top + t.bottom) / 2, z: t.z }, { x: t.w / 2, y: (t.top - t.bottom) / 2, z: t.d / 2 });
      // garde-corps du pourtour, avec ouvertures pour les pontons
      const edges: { mid: Vec3; along: Vec3; out: Vec3 }[] = [
        { mid: { x: c.center.x + c.half, y, z: c.center.z }, along: { x: 0, y: 0, z: 1 }, out: { x: 1, y: 0, z: 0 } },
        { mid: { x: c.center.x - c.half, y, z: c.center.z }, along: { x: 0, y: 0, z: 1 }, out: { x: -1, y: 0, z: 0 } },
        { mid: { x: c.center.x, y, z: c.center.z + c.half }, along: { x: 1, y: 0, z: 0 }, out: { x: 0, y: 0, z: 1 } },
        { mid: { x: c.center.x, y, z: c.center.z - c.half }, along: { x: 1, y: 0, z: 0 }, out: { x: 0, y: 0, z: -1 } },
      ];
      for (const e of edges) {
        const gaps: number[] = [];
        for (const p of c.piers) {
          if (Math.abs(p.dir.x - e.out.x) < 0.01 && Math.abs(p.dir.z - e.out.z) < 0.01) {
            gaps.push((p.root.x - e.mid.x) * e.along.x + (p.root.z - e.mid.z) * e.along.z);
          }
        }
        let start = -c.half;
        const cuts = gaps.sort((a, b) => a - b).flatMap((g) => [g - 2.2, g + 2.2]);
        cuts.push(c.half);
        for (let i = 0; i < cuts.length; i += 2) {
          const a = start, b = cuts[i];
          if (b - a > 0.2) {
            const m = vadd(e.mid, vscale(e.along, (a + b) / 2));
            const yaw = e.along.x !== 0 ? 0 : Math.PI / 2;
            this.box({ x: m.x, y: y + 0.55, z: m.z }, { x: (b - a) / 2, y: 0.55, z: 0.06 }, yaw);
          }
          start = cuts[i + 1];
        }
      }
      for (const p of c.piers) {
        const mid = vadd(p.root, vscale(p.dir, p.length / 2));
        this.box({ x: mid.x, y: y - 0.25, z: mid.z }, { x: p.width / 2, y: 0.25, z: p.length / 2 }, p.yaw);
        // garde-corps côté opposé au mouillage + bout du ponton
        const far = vadd(mid, vscale(rightOf(p.yaw), -p.width / 2 + 0.05));
        this.box({ x: far.x, y: y + 0.55, z: far.z }, { x: 0.05, y: 0.55, z: p.length / 2 }, p.yaw);
        const end = vadd(p.root, vscale(p.dir, p.length - 0.05));
        this.box({ x: end.x, y: y + 0.55, z: end.z }, { x: p.width / 2, y: 0.55, z: 0.05 }, p.yaw);
      }
    }
    for (const r of def.ruins) {
      if (r.top < -40) continue;
      const bottom = Math.max(r.bottom, r.top - 60);
      this.box({ x: r.x, y: (r.top + bottom) / 2, z: r.z }, { x: r.w / 2, y: (r.top - bottom) / 2, z: r.d / 2 });
    }
  }

  addShip(id: string, pos: Vec3, yaw: number) {
    const parts: { col: RAPIER.Collider; local: Vec3; yaw: number }[] = [];
    for (const b of SHIP_COLLIDERS) {
      const col = this.box(localToWorld(b.c, pos, yaw), b.h, yaw + (b.yaw ?? 0));
      this.colliderOwner.set(col.handle, { kind: 'ship', id });
      parts.push({ col, local: b.c, yaw: b.yaw ?? 0 });
    }
    this.shipParts.set(id, parts);
    this.shipPose.set(id, { pos: { ...pos }, yaw });
  }

  setShipPose(id: string, pos: Vec3, yaw: number) {
    const parts = this.shipParts.get(id);
    if (!parts) return;
    this.shipPose.set(id, { pos: { ...pos }, yaw });
    const q = yawQuat(yaw);
    for (const p of parts) {
      p.col.setTranslation(localToWorld(p.local, pos, yaw));
      p.col.setRotation(p.yaw ? yawQuat(yaw + p.yaw) : q);
    }
  }

  /** Caisse posée : collider fixe, éventuellement rattaché au dirigeable. */
  setCrate(id: string, place: { shipId: string; local: Vec3 } | { world: Vec3; yaw: number } | null) {
    const old = this.crateColliders.get(id);
    if (old) {
      for (const parts of this.shipParts.values()) {
        const i = parts.findIndex((p) => p.col === old);
        if (i >= 0) parts.splice(i, 1);
      }
      this.colliderOwner.delete(old.handle);
      this.world.removeCollider(old, false);
      this.crateColliders.delete(id);
    }
    if (!place) return;
    const h = CRATE_SIZE / 2;
    let col: RAPIER.Collider;
    if ('shipId' in place) {
      const pose = this.shipPose.get(place.shipId);
      const parts = this.shipParts.get(place.shipId);
      if (!pose || !parts) return;
      const local = { x: place.local.x, y: place.local.y + h, z: place.local.z };
      col = this.box(localToWorld(local, pose.pos, pose.yaw), { x: h, y: h, z: h }, pose.yaw);
      parts.push({ col, local, yaw: 0 });
    } else {
      col = this.box({ x: place.world.x, y: place.world.y + h, z: place.world.z }, { x: h, y: h, z: h }, place.yaw);
    }
    this.colliderOwner.set(col.handle, { kind: 'crate', id });
    this.crateColliders.set(id, col);
  }

  addPlayer(id: string, feet: Vec3) {
    const col = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(PLAYER_HALF_HEIGHT, PLAYER_RADIUS).setTranslation(feet.x, feet.y + PLAYER_HALF_HEIGHT + PLAYER_RADIUS, feet.z),
    );
    this.colliderOwner.set(col.handle, { kind: 'player', id });
    this.playerColliders.set(id, col);
  }

  teleportPlayer(id: string, feet: Vec3) {
    this.playerColliders.get(id)?.setTranslation({ x: feet.x, y: feet.y + PLAYER_HALF_HEIGHT + PLAYER_RADIUS, z: feet.z });
  }

  /** Déplace le personnage avec collisions. Retourne la nouvelle position des pieds. */
  movePlayer(id: string, feet: Vec3, delta: Vec3): { feet: Vec3; grounded: boolean; blockedUp: boolean } {
    const col = this.playerColliders.get(id)!;
    const off = PLAYER_HALF_HEIGHT + PLAYER_RADIUS;
    col.setTranslation({ x: feet.x, y: feet.y + off, z: feet.z });
    this.controller.computeColliderMovement(col, delta, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS);
    const m = this.controller.computedMovement();
    const nf = { x: feet.x + m.x, y: feet.y + m.y, z: feet.z + m.z };
    col.setTranslation({ x: nf.x, y: nf.y + off, z: nf.z });
    return { feet: nf, grounded: this.controller.computedGrounded(), blockedUp: delta.y > 0 && m.y < delta.y * 0.5 };
  }

  /** Sur quoi se tient le personnage ? */
  groundOwner(playerId: string, feet: Vec3): { kind: string; id: string } | null {
    const col = this.playerColliders.get(playerId);
    const ray = new RAPIER.Ray({ x: feet.x, y: feet.y + 0.3, z: feet.z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(ray, 0.7, true, undefined, undefined, col);
    if (!hit) return null;
    return this.colliderOwner.get(hit.collider.handle) ?? { kind: 'static', id: '' };
  }

  /** Distance au premier obstacle le long d'un rayon (pour l'occlusion des interactions). */
  rayDistance(playerId: string, from: Vec3, dir: Vec3, max: number): { dist: number; owner: { kind: string; id: string } | null } {
    const col = this.playerColliders.get(playerId);
    const hit = this.world.castRay(new RAPIER.Ray(from, dir), max, true, undefined, undefined, col);
    if (!hit) return { dist: Infinity, owner: null };
    return { dist: hit.timeOfImpact, owner: this.colliderOwner.get(hit.collider.handle) ?? null };
  }

  step() { this.world.step(); }
}
