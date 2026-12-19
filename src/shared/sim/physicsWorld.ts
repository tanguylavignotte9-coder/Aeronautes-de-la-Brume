import RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3 } from '../math';
import { rightOf, vadd, vscale, localToWorld } from '../math';
import type { WorldDef, CityDef } from './worldGen';
import { YARD, PIER_GANGWAY } from './worldGen';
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

  /** Boîte posée dans le repère du quai : along (vers l'extérieur), lateral, y bas/haut. */
  private portBox(c: CityDef, a0: number, a1: number, l0: number, l1: number, y0: number, y1: number) {
    const f = c.port.dir, r = rightOf(c.port.yaw);
    const a = (a0 + a1) / 2, l = (l0 + l1) / 2;
    const p = vadd(vadd(c.port.root, vscale(f, a)), vscale(r, l));
    this.box({ x: p.x, y: (y0 + y1) / 2, z: p.z }, { x: Math.abs(l1 - l0) / 2, y: (y1 - y0) / 2, z: Math.abs(a1 - a0) / 2 }, c.port.yaw);
  }

  private buildStatic(def: WorldDef) {
    for (const c of def.cities) {
      const y = c.center.y;
      this.box({ x: c.center.x, y: y - 1.5, z: c.center.z }, { x: c.half, y: 1.5, z: c.half });
      for (const h of c.houses) this.box({ x: h.x, y: y + h.h / 2, z: h.z }, { x: h.w / 2, y: h.h / 2, z: h.d / 2 });
      for (const t of c.towers) if (t.bottom >= y - 1) this.box({ x: t.x, y: (t.top + t.bottom) / 2, z: t.z }, { x: t.w / 2, y: (t.top - t.bottom) / 2, z: t.d / 2 });
      for (const st of c.stacks) this.box({ x: st.x, y: (y + st.y) / 2, z: st.z }, { x: 0.9, y: (st.y - y) / 2, z: 0.9 });
      // garde-corps du pourtour (le côté du port s'ouvre sur le quai)
      const edges: { mid: Vec3; along: Vec3; out: Vec3 }[] = [
        { mid: { x: c.center.x + c.half, y, z: c.center.z }, along: { x: 0, y: 0, z: 1 }, out: { x: 1, y: 0, z: 0 } },
        { mid: { x: c.center.x - c.half, y, z: c.center.z }, along: { x: 0, y: 0, z: 1 }, out: { x: -1, y: 0, z: 0 } },
        { mid: { x: c.center.x, y, z: c.center.z + c.half }, along: { x: 1, y: 0, z: 0 }, out: { x: 0, y: 0, z: 1 } },
        { mid: { x: c.center.x, y, z: c.center.z - c.half }, along: { x: 1, y: 0, z: 0 }, out: { x: 0, y: 0, z: -1 } },
      ];
      for (const e of edges) {
        if (Math.abs(e.out.x - c.port.dir.x) < 0.01 && Math.abs(e.out.z - c.port.dir.z) < 0.01) continue;
        const yaw = e.along.x !== 0 ? 0 : Math.PI / 2;
        this.box({ x: e.mid.x, y: y + 0.55, z: e.mid.z }, { x: c.half, y: 0.55, z: 0.06 }, yaw);
      }
      // quai : dalle, garde-corps avec ouvertures vers les pontons
      const P = c.port;
      this.portBox(c, 0, P.depth, -P.halfLen, P.halfLen, y - 1, y);
      const gaps = c.piers.map((p) => (p.root.x - P.root.x) * rightOf(P.yaw).x + (p.root.z - P.root.z) * rightOf(P.yaw).z).sort((a, b) => a - b);
      let from = -P.halfLen;
      for (const g of gaps) { this.portBox(c, P.depth - 0.12, P.depth, from, g - 2.2, y, y + 1.1); from = g + 2.2; }
      this.portBox(c, P.depth - 0.12, P.depth, from, P.halfLen, y, y + 1.1);
      for (const sgn of [-1, 1]) {
        this.portBox(c, 0, P.depth, sgn * P.halfLen - 0.06, sgn * P.halfLen + 0.06, y, y + 1.1);
        this.portBox(c, 0, 0.12, Math.min(sgn * c.half, sgn * P.halfLen), Math.max(sgn * c.half, sgn * P.halfLen), y, y + 1.1);
      }
      // halle aux marchandises : comptoirs, panneaux, colonnes
      const lat = (v: Vec3) => (v.x - P.root.x) * rightOf(P.yaw).x + (v.z - P.root.z) * rightOf(P.yaw).z;
      for (const st of [...c.hub.office, c.hub.reception, c.hub.market]) {
        const l = lat(st);
        this.portBox(c, 2.1, 3.1, l - 4, l + 4, y, y + 1.1);
        this.portBox(c, 0.9, 1.1, l - 5, l + 5, y, y + 4);
      }
      for (let l = -c.hub.halfLen - 4.5; l <= c.hub.halfLen + 4.51; l += 9) for (const a of [0.5, c.hub.depth - 0.4]) this.portBox(c, a - 0.18, a + 0.18, l - 0.18, l + 0.18, y, y + 7);
      // échoppes du quai : fond, côtés, comptoir ; fontaine ; bureau de la cale sèche
      for (const sh of c.shops) {
        const L = sh.l;
        this.portBox(c, 0.9, 1.1, L - 3.6, L + 3.6, y, y + 3.2);
        for (const sd of [-1, 1]) this.portBox(c, 1, 5.2, L + sd * 3.6 - 0.08, L + sd * 3.6 + 0.08, y, y + 3.2);
        this.portBox(c, 6.2, 6.9, L - 3.5, L + 3.5, y, y + 1.05);
      }
      this.box({ x: c.fountain.x, y: y + 0.4, z: c.fountain.z }, { x: 1.15, y: 0.4, z: 1.15 }, c.port.yaw);
      {
        const l = lat(c.yard.desk);
        this.portBox(c, 21.4, 22.6, l - 1.6, l + 1.6, y, y + 1.05);
        const yp = c.piers[c.yard.pier], r = rightOf(yp.yaw);
        for (const a of YARD.frames) for (const sd of [YARD.side0, YARD.side1]) {
          const q = vadd(vadd(yp.root, vscale(yp.dir, a)), vscale(r, sd));
          this.box({ x: q.x, y: y + YARD.height / 2, z: q.z }, { x: 0.3, y: YARD.height / 2, z: 0.3 }, yp.yaw);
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
        // passerelle vers le flanc du navire : tablier + deux mains courantes
        const G = PIER_GANGWAY, gs = (G.s0 + G.s1) / 2, ga = (G.a0 + G.a1) / 2;
        const gw = vadd(vadd(p.root, vscale(p.dir, ga)), vscale(rightOf(p.yaw), gs));
        this.box({ x: gw.x, y: y - 0.1, z: gw.z }, { x: (G.s1 - G.s0) / 2, y: 0.1, z: (G.a1 - G.a0) / 2 }, p.yaw);
        for (const a of [G.a0, G.a1]) {
          const rp = vadd(vadd(p.root, vscale(p.dir, a)), vscale(rightOf(p.yaw), gs));
          this.box({ x: rp.x, y: y + 0.55, z: rp.z }, { x: (G.s1 - G.s0) / 2, y: 0.55, z: 0.04 }, p.yaw);
        }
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
    let m = { ...this.controller.computedMovement() };
    let grounded = this.controller.computedGrounded();
    // arêtes internes entre deux caissons jointifs (planches, raccords de quai) : le
    // contrôleur bloque parfois net sur un tick. On retente en soulevant d'un rien
    // (le « snap » au sol redescend aussitôt) pour une foulée sans à-coups.
    const want = Math.hypot(delta.x, delta.z), got = Math.hypot(m.x, m.z);
    if (want > 1e-4 && got < want * 0.5 && delta.y <= 0) {
      const lift = 0.06;
      col.setTranslation({ x: feet.x, y: feet.y + off + lift, z: feet.z });
      this.controller.computeColliderMovement(col, { x: delta.x, y: Math.min(delta.y, 0) - lift, z: delta.z }, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS);
      const m2 = this.controller.computedMovement();
      if (Math.hypot(m2.x, m2.z) > got + want * 0.3) { m = { x: m2.x, y: m2.y + lift, z: m2.z }; grounded = this.controller.computedGrounded() || grounded; }
    }
    const nf = { x: feet.x + m.x, y: feet.y + m.y, z: feet.z + m.z };
    col.setTranslation({ x: nf.x, y: nf.y + off, z: nf.z });
    return { feet: nf, grounded, blockedUp: delta.y > 0 && m.y < delta.y * 0.5 };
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
