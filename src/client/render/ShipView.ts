import * as THREE from 'three';
import type { ShipState, WorldState } from '../../shared/sim/state';
import {
  SHIP, SHIP_COLLIDERS, SHIP_CONTROLS, SHIP_GAUGES, SHIP_PROPS, SIDE_BOARDS, HATCH, fullOutline,
  type ShipControlKind, type ShipControlDef, type BoxDef,
} from '../../shared/sim/shipLayout';
import { ambientTemp } from '../../shared/sim/airship';
import { windAt } from '../../shared/sim/weather';
import { wrapAngle as wrapA } from '../../shared/math';
import { mats } from './materials';
import { worldBox, mesh } from './geo';
import { dialTexture, barometerTexture, compassTexture, clockTexture, plaqueTexture, plaque2Texture, noticeTexture, textCanvas } from './textures';
import { merge } from './geo';
import { ShipComfort } from './ShipComfort';

const V = (p: { x: number; y: number; z: number }) => new THREE.Vector3(p.x, p.y, p.z);
const LY = SHIP.lowerDeckY;

interface Needle { obj: THREE.Object3D; get: (s: ShipState, w: WorldState) => number; min: number; max: number; start: number; sweep: number; value: number }

/** Boîte orientée depuis une définition du plan (rendu identique à la collision). */
function boxMesh(b: BoxDef, mat: THREE.Material, scale = 2, grow = 0): THREE.Mesh {
  const m = mesh(worldBox(b.h.x * 2 + grow, b.h.y * 2 + grow, b.h.z * 2 + grow, scale), mat);
  m.position.copy(V(b.c));
  m.rotation.y = b.yaw ?? 0;
  return m;
}
const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;
const find = (pred: (b: BoxDef) => boolean) => SHIP_COLLIDERS.filter(pred);

/** Maillage complet d'un dirigeable, construit depuis le plan partagé. */
export class ShipView {
  readonly group = new THREE.Group();
  readonly controls = new Map<ShipControlKind, THREE.Object3D>();
  private controlAnim: { def: ShipControlDef; obj: THREE.Object3D }[] = [];
  private needles: Needle[] = [];
  private props: THREE.Object3D[] = [];
  /** Nacelles orientables (bâbord, tribord). */
  private pods: THREE.Group[] = [];
  private governor?: { head: THREE.Group; arms: THREE.Group[]; collar: THREE.Object3D };
  private rudder = new THREE.Group();
  private coalPile: THREE.Mesh;
  private waterLevel: THREE.Mesh;
  private fireLight = new THREE.PointLight(0xff7a30, 0, 9, 1.6);
  private fireGlow: THREE.MeshBasicMaterial;
  private furnaceDoor = new THREE.Group();
  private chestLid = new THREE.Group();
  private envelope: THREE.Mesh;
  /** Matériau propre à ce navire : le givre le blanchit. */
  private envMat!: THREE.MeshStandardMaterial;
  private envBase?: THREE.Color;
  private headingCard: THREE.Object3D;
  private pennant!: THREE.Mesh;
  private pennantYaw = 0;
  private pennantWind = { x: 0, z: 1 };
  private pennantPhase = 0;
  private coalBed!: THREE.Mesh;
  private coalBedMat!: THREE.MeshStandardMaterial;
  private clockHands: { h: THREE.Object3D; m: THREE.Object3D } | null = null;
  private piston = new THREE.Group();
  private details: THREE.Object3D[] = [];
  private detailOn = true;
  // brûleurs
  private flamePilot: THREE.Mesh;
  private flameReg: THREE.Mesh;
  private flameMain: THREE.Mesh;
  private burnerLight = new THREE.PointLight(0xffa040, 0, 22, 1.5);
  // électricité
  private bulbMat: THREE.MeshStandardMaterial;
  private navRed: THREE.MeshStandardMaterial;
  private navGreen: THREE.MeshStandardMaterial;
  private cabinLight = new THREE.PointLight(0xffd090, 0, 8, 1.4);
  private flicker = 1;
  ledger: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; last: string } | null = null;
  comfort!: ShipComfort;
  /** Carte de navigation punaisée dans le poste. */
  chart: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; w: number; h: number } | null = null;
  /** Points d'émission (repère local) pour les particules et le son. */
  readonly chimneyTop = new THREE.Vector3(0, 3.45, 11.6);
  readonly safetyValve = new THREE.Vector3(0.6, 2.75, 7.2);
  readonly whistlePos = new THREE.Vector3(-0.5, 2.9, 6.0);
  readonly burnerPos = V(SHIP.burner);
  readonly ventTop = new THREE.Vector3(0, SHIP.envelope.y + SHIP.envelope.radius * 0.95, 0);
  readonly ballastOutlet = new THREE.Vector3(2.4, -2.9, 0.5);

  constructor(readonly id: string, name: string, private isPlayer: boolean) {
    const M = mats();
    const g = this.group;
    this.bulbMat = new THREE.MeshStandardMaterial({ color: 0x6b5f4a, emissive: 0xffc070, emissiveIntensity: 0 });
    this.navRed = new THREE.MeshStandardMaterial({ color: 0x401010, emissive: 0xff2010, emissiveIntensity: 0 });
    this.navGreen = new THREE.MeshStandardMaterial({ color: 0x103018, emissive: 0x20ff50, emissiveIntensity: 0 });

    /* ---------------- coque, pont, bastingages ---------------- */
    g.add(mesh(hullGeometry(), M.darkWood));
    const deck = mesh(deckGeometry(), M.deck);
    g.add(deck);
    // liston sur le pourtour
    const outline = fullOutline();
    for (let i = 0; i < outline.length; i++) {
      const [x1, z1] = outline[i], [x2, z2] = outline[(i + 1) % outline.length];
      const len = Math.hypot(x2 - x1, z2 - z1);
      const b = mesh(new THREE.BoxGeometry(0.12, 0.14, len + 0.06), M.copper, false);
      b.position.set((x1 + x2) / 2, -0.05, (z1 + z2) / 2); b.rotation.y = Math.atan2(x2 - x1, z2 - z1);
      g.add(b);
    }
    for (const r of find((b) => near(b.h.x, 0.05) && near(b.h.y, SHIP.railHeight / 2))) g.add(railing(r));
    // beaupré et fanal de poupe
    const bowsprit = mesh(new THREE.CylinderGeometry(0.06, 0.1, 2.2, 8), M.darkWood); bowsprit.rotation.x = Math.PI / 2 - 0.25; bowsprit.position.set(0, 0.45, -11.4); g.add(bowsprit);
    const figure = mesh(new THREE.SphereGeometry(0.16, 10, 8), M.brass); figure.position.set(0, 0.72, -12.45); g.add(figure);
    // feux de position (bâbord rouge, tribord vert)
    for (const [sx, mat] of [[-1, this.navRed], [1, this.navGreen]] as const) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), mat); lamp.position.set(sx * 3.1, SHIP.railHeight + 0.12, -6.4); g.add(lamp);
    }
    const sternLamp = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), this.bulbMat); sternLamp.position.set(0, SHIP.railHeight + 0.15, 10.5); g.add(sternLamp);

    /* ---------------- poste de pilotage ---------------- */
    for (const c of find((b) => near(b.c.y, 0.5) && near(b.h.y, 0.5) && near(b.h.z, 0.25))) {
      g.add(boxMesh(c, M.darkWood));
      const top = boxMesh({ c: { x: c.c.x, y: 1.0, z: c.c.z }, h: { x: c.h.x + 0.04, y: 0.02, z: c.h.z + 0.04 }, yaw: c.yaw }, M.brass);
      g.add(top);
    }
    const board = find((b) => near(b.c.z, -8.37))[0];
    g.add(boxMesh(board, M.darkWood));
    const frame = boxMesh({ c: { x: 0, y: 1.25, z: -8.39 }, h: { x: 1.2, y: 0.29, z: 0.02 } }, M.brass); g.add(frame);
    const helmPost = find((b) => near(b.c.z, -7.3) && near(b.h.x, 0.1))[0];
    g.add(boxMesh(helmPost, M.darkWood));
    // estrade du timonier : planches, nez de marche en laiton
    const dais = find((b) => near(b.c.z, -6.65) && near(b.h.x, 0.9))[0];
    g.add(boxMesh(dais, M.darkWood));
    g.add(boxMesh({ c: { x: 0, y: 0.305, z: -5.76 }, h: { x: 0.92, y: 0.012, z: 0.03 } }, M.brass));
    for (const sx of [-1, 1]) g.add(boxMesh({ c: { x: sx * 0.89, y: 0.305, z: -6.65 }, h: { x: 0.03, y: 0.012, z: 0.92 } }, M.brass));
    const roof = find((b) => near(b.c.y, SHIP.roofY + 0.05))[0];
    g.add(boxMesh(roof, M.copper));
    // montants et vitrage avant
    const posts: [number, number][] = [[-1.8, -8.9], [1.8, -8.9], [-2.9, -5.6], [2.9, -5.6], [-2.75, -7.3], [2.75, -7.3]];
    for (const [x, z] of posts) { const p = mesh(new THREE.BoxGeometry(0.1, SHIP.roofY, 0.1), M.darkWood); p.position.set(x, SHIP.roofY / 2, z); g.add(p); }
    const glassF = new THREE.Mesh(new THREE.PlaneGeometry(3.6, SHIP.roofY - SHIP.railHeight - 0.1), M.glass); glassF.position.set(0, (SHIP.roofY + SHIP.railHeight) / 2 + 0.05, -8.9); g.add(glassF);
    for (const sx of [-1, 1]) {
      const a = new THREE.Vector3(sx * 1.8, 0, -8.9), b = new THREE.Vector3(sx * 2.75, 0, -7.3);
      const gl = new THREE.Mesh(new THREE.PlaneGeometry(a.distanceTo(b), SHIP.roofY - SHIP.railHeight - 0.1), M.glass);
      gl.position.set((a.x + b.x) / 2, (SHIP.roofY + SHIP.railHeight) / 2 + 0.05, (a.z + b.z) / 2);
      gl.rotation.y = Math.atan2(b.x - a.x, b.z - a.z) - Math.PI / 2;
      g.add(gl);
    }
    // lampe du poste
    const cockpitBulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), this.bulbMat); cockpitBulb.position.set(0, SHIP.roofY - 0.15, -7.4); g.add(cockpitBulb);
    const shade = mesh(new THREE.ConeGeometry(0.2, 0.15, 12, 1, true), M.brass, false); shade.position.set(0, SHIP.roofY - 0.08, -7.4); g.add(shade);
    // aide-mémoire du pilote
    const keys = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.62), new THREE.MeshStandardMaterial({
      map: noticeTexture('POSTE DE PILOTAGE', [
        'Z / S ........ régulateur (vitesse)',
        'Q / D ........ barre',
        'T / G ........ marche avant / arrière',
        'R / F ........ brûleur régulateur',
        'ESPACE ....... gros brûleur (tenir)',
        'MAJ .......... soupape du ballon (tenir)',
        'B ............ vidange du lest (tenir)',
        'H sifflet · M amarres · L éclairage',
        'E ............ quitter le poste',
      ], 512, 400), metalness: 0.5, roughness: 0.45,
    }));
    keys.position.set(-1.35, 2.15, -8.82); keys.rotation.y = 0.12; keys.rotation.x = -0.08;
    if (isPlayer) g.add(keys);
    if (isPlayer) {
      const tc = textCanvas(512, 448);
      const chart = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.7), new THREE.MeshStandardMaterial({ map: tc.texture, roughness: 0.95 }));
      chart.position.set(1.33, 2.1, -8.82); chart.rotation.y = -0.12; chart.rotation.x = -0.08;
      const board = mesh(new THREE.BoxGeometry(0.86, 0.76, 0.02), M.darkWood, false);
      board.position.set(0, 0, -0.015);
      chart.add(board);
      for (const [px, py] of [[-0.37, 0.32], [0.37, 0.32], [-0.37, -0.32], [0.37, -0.32]]) {
        const pin = mesh(new THREE.SphereGeometry(0.012, 6, 4), M.brass, false); pin.position.set(px, py, 0.008); chart.add(pin);
      }
      g.add(chart);
      this.chart = { ctx: tc.ctx, tex: tc.texture, w: 512, h: 448 };
    }

    /* ---------------- écoutille, escalier, quartiers ---------------- */
    for (const st of find((b) => b.c.x > HATCH.x0 && b.c.z < HATCH.zTop && b.c.z > HATCH.zBottom && b.c.y < -0.2 && b.h.y < 1.4 && !near(b.h.x, 0.05))) {
      g.add(boxMesh(st, M.deck));
    }
    const floor = find((b) => near(b.c.y, LY - 0.15))[0];
    g.add(boxMesh(floor, M.deck));
    for (const w of find((b) => near(b.c.y, LY + 1.2) && near(b.h.y, 1.2))) g.add(boxMesh(w, M.darkWood));
    // poutres sous le pont
    for (let z = -5.5; z <= 1; z += 1.6) { const beam = mesh(new THREE.BoxGeometry(5.5, 0.14, 0.14), M.darkWood); beam.position.set(0, -0.37, z); g.add(beam); }
    // couchette
    const bed = find((b) => near(b.c.z, -5.2) && b.c.y < -1)[0];
    g.add(boxMesh(bed, M.darkWood));
    const mattress = mesh(new THREE.BoxGeometry(1.0, 0.14, 1.8), M.cloth); mattress.position.set(bed.c.x, LY + 0.57, bed.c.z);
    const pillow = mesh(new THREE.BoxGeometry(0.6, 0.1, 0.3), new THREE.MeshStandardMaterial({ color: 0xd8ccb0, roughness: 1 })); pillow.position.set(0, 0.1, -0.7); mattress.add(pillow);
    g.add(mattress);
    this.controls.set('bunk', mattress);
    // coffre
    const chest = find((b) => near(b.c.z, -3.75) && b.c.y < -1)[0];
    g.add(boxMesh(chest, M.darkWood));
    const lid = mesh(new THREE.BoxGeometry(chest.h.x * 2 + 0.02, 0.08, chest.h.z * 2 + 0.02), M.darkWood); lid.position.set(chest.h.x, 0.04, 0);
    const band = mesh(new THREE.BoxGeometry(chest.h.x * 2 + 0.04, 0.1, 0.06), M.brass); band.position.set(chest.h.x, 0.04, 0);
    const lock = mesh(new THREE.BoxGeometry(0.04, 0.1, 0.1), M.brass); lock.position.set(chest.h.x * 2 + 0.02, -0.02, 0);
    this.chestLid.add(lid, band, lock);
    this.chestLid.position.set(chest.c.x - chest.h.x, chest.c.y + chest.h.y, chest.c.z);
    g.add(this.chestLid);
    this.controls.set('chest', this.chestLid);
    const purse = mesh(new THREE.SphereGeometry(0.1, 8, 6), new THREE.MeshStandardMaterial({ color: 0x6a3a1a, roughness: 0.9 })); purse.position.set(chest.c.x, chest.c.y + 0.12, chest.c.z + 0.15); g.add(purse);
    // bureau + livre de bord
    const desk = find((b) => near(b.c.z, -5.9) && b.c.y < -1)[0];
    g.add(boxMesh(desk, M.darkWood));
    const stool = mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.5, 10), M.darkWood); stool.position.set(0.6, LY + 0.25, -5.1); g.add(stool);
    const book = new THREE.Group();
    const cover = mesh(new THREE.BoxGeometry(0.75, 0.04, 0.5), new THREE.MeshStandardMaterial({ color: 0x5a1f14, roughness: 0.8 })); book.add(cover);
    if (isPlayer) {
      const tc = textCanvas(512, 340);
      const page = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.48), new THREE.MeshStandardMaterial({ map: tc.texture, roughness: 0.95 }));
      page.rotation.x = -Math.PI / 2; page.position.y = 0.025;
      book.add(page);
      this.ledger = { ctx: tc.ctx, tex: tc.texture, last: '' };
    }
    const ledgerDef = SHIP_CONTROLS.find((c) => c.kind === 'ledger')!;
    book.position.set(ledgerDef.pos.x, ledgerDef.pos.y - 0.02, ledgerDef.pos.z); book.rotation.x = 0.0;
    g.add(book);
    this.controls.set('ledger', book);
    // manuel du bord
    if (isPlayer) {
      const manual = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.06), new THREE.MeshStandardMaterial({ map: manualTexture(), roughness: 0.95 }));
      manual.position.set(-0.75, LY + 1.35, -6.18);
      g.add(manual);
    }
    // lampe des quartiers
    const qBulb = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), this.bulbMat); qBulb.position.set(0, -0.62, -3.2); g.add(qBulb);
    const qShade = mesh(new THREE.ConeGeometry(0.18, 0.14, 12, 1, true), M.brass, false); qShade.position.set(0, -0.55, -3.2); g.add(qShade);
    if (isPlayer) { this.cabinLight.position.set(0, SHIP.roofY - 0.3, -7.4); g.add(this.cabinLight); }

    /* ---------------- ballon, brûleurs ---------------- */
    const env = new THREE.SphereGeometry(1, 40, 20);
    env.scale(SHIP.envelope.radius, SHIP.envelope.radius * 0.95, SHIP.envelope.halfLength);
    this.envMat = (M.envelope as THREE.MeshStandardMaterial).clone();
    this.envelope = mesh(env, this.envMat);
    this.envelope.position.set(0, SHIP.envelope.y, SHIP.envelope.z);
    g.add(this.envelope);
    for (const sx of [-1, 1]) {
      const nameTex = plaqueTexture(name.toUpperCase(), 'rgba(0,0,0,0)', '#3a1d10');
      const label = new THREE.Mesh(new THREE.PlaneGeometry(10, 2.5), new THREE.MeshStandardMaterial({ map: nameTex, transparent: true, roughness: 1 }));
      label.position.set(sx * (SHIP.envelope.radius + 0.05), SHIP.envelope.y + 1, 0);
      label.rotation.y = sx * Math.PI / 2;
      this.envelope.add(label);
      label.position.sub(this.envelope.position);
    }
    for (let z = -12; z <= 12; z += 6) {
      const t = z / SHIP.envelope.halfLength;
      const r = SHIP.envelope.radius * Math.sqrt(1 - t * t) + 0.05;
      const ring = mesh(new THREE.TorusGeometry(r, 0.06, 6, 40), M.brass, false);
      ring.position.set(0, 0, z); ring.scale.y = 0.95;
      this.envelope.add(ring);
    }
    // jupe (bouche du ballon) et brûleur suspendu
    const skirtY = SHIP.envelope.y - SHIP.envelope.radius * 0.95 + 0.2;
    const skirt = mesh(new THREE.CylinderGeometry(1.4, 1.1, 1.3, 16, 1, true), M.envelope); skirt.position.set(SHIP.burner.x, skirtY - 0.3, SHIP.burner.z); g.add(skirt);
    const burner = new THREE.Group();
    const frameB = mesh(new THREE.TorusGeometry(0.55, 0.05, 6, 16), M.iron, false); frameB.rotation.x = Math.PI / 2; burner.add(frameB);
    for (const [x, z, r] of [[-0.22, 0, 0.16], [0.22, 0, 0.2]] as const) {
      const coil = mesh(new THREE.CylinderGeometry(r, r, 0.35, 12), M.copper, false); coil.position.set(x, 0, z); burner.add(coil);
    }
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      const cable = mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.0, 4), M.iron, false);
      cable.position.set(Math.cos(a) * 0.85, 0.45, Math.sin(a) * 0.85); cable.rotation.z = Math.cos(a) * 0.6; cable.rotation.x = -Math.sin(a) * 0.6;
      burner.add(cable);
    }
    burner.position.copy(this.burnerPos);
    g.add(burner);
    const flameMat = (c: number, o: number) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false });
    this.flamePilot = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.25, 8), flameMat(0x4070ff, 0.9));
    this.flamePilot.position.set(-0.22, 0.3, 0);
    this.flameReg = new THREE.Mesh(new THREE.ConeGeometry(0.16, 1, 10).translate(0, 0.5, 0), flameMat(0xffa040, 0.8));
    this.flameReg.position.set(-0.22, 0.18, 0);
    this.flameMain = new THREE.Mesh(new THREE.ConeGeometry(0.3, 1, 12).translate(0, 0.5, 0), flameMat(0xffc060, 0.85));
    this.flameMain.position.set(0.22, 0.18, 0);
    burner.add(this.flamePilot, this.flameReg, this.flameMain);
    if (isPlayer) { this.burnerLight.position.set(0, -0.4, 0); burner.add(this.burnerLight); }
    // bouteilles de gaz et tuyaux vers le brûleur
    for (const sx of [-1, 1]) {
      for (const dz of [-0.17, 0.17]) {
        const bottle = mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.4, 12), sx < 0 ? M.copper : M.iron); bottle.position.set(sx * 2.45 + dz * 0.6, 0.72, 8.0 + dz); g.add(bottle);
        const capB = mesh(new THREE.SphereGeometry(0.16, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), M.brass, false); capB.position.set(sx * 2.45 + dz * 0.6, 1.42, 8.0 + dz); g.add(capB);
      }
      const hose = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx * 2.45, 1.5, 8.0), new THREE.Vector3(sx * 2.6, 2.45, 7.2), new THREE.Vector3(sx * 2.6, 2.45, 0.5),
        new THREE.Vector3(sx * 1.2, 3.1, -0.6), new THREE.Vector3(sx * 0.3, 3.85, -1.0),
      ]);
      g.add(mesh(new THREE.TubeGeometry(hose, 24, 0.03, 5, false), M.blackIron, false));
    }
    // gréement
    const pts: number[] = [];
    for (const z of [-8, -4, 0, 4, 8]) for (const sx of [-1, 1]) {
      const t = z / SHIP.envelope.halfLength;
      const r = SHIP.envelope.radius * Math.sqrt(1 - t * t);
      const hw = Math.min(3.2, outlineHalfWidth(z) - 0.1);
      pts.push(sx * hw, SHIP.railHeight, z, sx * r * 0.75, SHIP.envelope.y - r * 0.62, z * 1.1);
    }
    const rig = new THREE.BufferGeometry(); rig.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    g.add(new THREE.LineSegments(rig, M.rope));
    // dérive et gouvernail
    const tail = SHIP.envelope.halfLength;
    const fin = mesh(new THREE.BoxGeometry(0.15, 5, 3.5), M.envelope); fin.position.set(0, SHIP.envelope.y + 3.6, tail - 1.6); g.add(fin);
    const finH = mesh(new THREE.BoxGeometry(8, 0.15, 3), M.envelope); finH.position.set(0, SHIP.envelope.y, tail - 1.2); g.add(finH);
    const rudderBlade = mesh(new THREE.BoxGeometry(0.12, 4.2, 2.2), M.copper); rudderBlade.position.set(0, 0, 1.1);
    this.rudder.add(rudderBlade); this.rudder.position.set(0, SHIP.envelope.y + 2.8, tail + 0.1); g.add(this.rudder);

    /* ---------------- chaufferie ---------------- */
    const boilerBox = find((b) => near(b.c.z, 6.6) && near(b.h.x, 1.1))[0];
    const front = boilerBox.c.z - boilerBox.h.z; // face avant (côté pont)
    const firebox = mesh(worldBox(2.2, 2.3, 0.8, 2), M.blackIron); firebox.position.set(0, 1.15, front + 0.4); g.add(firebox);
    const shell = mesh(new THREE.CylinderGeometry(1.05, 1.05, boilerBox.h.z * 2 - 0.8, 20), M.iron); shell.rotation.x = Math.PI / 2; shell.position.set(0, 1.2, front + 0.8 + (boilerBox.h.z * 2 - 0.8) / 2); g.add(shell);
    for (let z = front + 1.1; z <= front + boilerBox.h.z * 2 - 0.2; z += 0.9) { const bnd = mesh(new THREE.TorusGeometry(1.07, 0.04, 6, 24), M.brass, false); bnd.position.set(0, 1.2, z); g.add(bnd); }
    const saddle = mesh(new THREE.BoxGeometry(1.6, 0.2, 2.8), M.blackIron); saddle.position.set(0, 0.1, front + 2.2); g.add(saddle);
    // gueule du foyer et porte
    this.fireGlow = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const furnaceDef = SHIP_CONTROLS.find((c) => c.kind === 'furnace')!;
    const mouth = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.45), this.fireGlow); mouth.position.set(0, furnaceDef.pos.y, front - 0.005); mouth.rotation.y = Math.PI; g.add(mouth);
    const door = mesh(new THREE.BoxGeometry(0.66, 0.5, 0.05), M.blackIron); door.position.set(-0.33, 0, 0);
    const handle = mesh(new THREE.BoxGeometry(0.06, 0.2, 0.06), M.brass); handle.position.set(-0.58, 0, -0.05);
    this.furnaceDoor.add(door, handle); this.furnaceDoor.position.set(0.33, furnaceDef.pos.y, front - 0.03); g.add(this.furnaceDoor);
    // lit de charbon : visible porte ouverte, sa hauteur suit la charge du foyer
    this.coalBedMat = new THREE.MeshStandardMaterial({ color: 0x141210, roughness: 1, emissive: 0x000000 });
    this.coalBed = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.2, 0.02), this.coalBedMat);
    this.coalBed.geometry.translate(0, 0.1, 0);
    this.coalBed.position.set(0, furnaceDef.pos.y - 0.22, front - 0.012); g.add(this.coalBed);
    this.controls.set('furnace', this.furnaceDoor);
    this.fireLight.position.set(0, 0.8, front - 0.6); if (isPlayer) g.add(this.fireLight);
    // cheminée : monte derrière la chaudière puis part vers la poupe, loin du ballon
    const stackPath = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 2.2, 8.0), new THREE.Vector3(0, 3.1, 8.3), new THREE.Vector3(0, 3.45, 9.6), new THREE.Vector3(0, 3.45, 11.4)]);
    g.add(mesh(new THREE.TubeGeometry(stackPath, 16, 0.3, 10, false), M.blackIron));
    const capS = mesh(new THREE.CylinderGeometry(0.42, 0.3, 0.35, 12, 1, true), M.copper); capS.rotation.x = Math.PI / 2; capS.position.copy(this.chimneyTop); g.add(capS);
    // soupape de sûreté et sifflet
    const sv = mesh(new THREE.CylinderGeometry(0.1, 0.13, 0.45, 8), M.brass); sv.position.set(0.6, 2.45, 7.2); g.add(sv);
    const wh = mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.55, 8), M.brass); wh.position.set(-0.5, 2.55, 6.0); g.add(wh);
    const whistleDef = SHIP_CONTROLS.find((c) => c.kind === 'whistle')!;
    const cord = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-0.5, 2.3, 6.0), new THREE.Vector3(-0.2, 2.4, 2.0), new THREE.Vector3(whistleDef.pos.x, SHIP.roofY - 0.02, -5.5), new THREE.Vector3(whistleDef.pos.x, SHIP.roofY - 0.02, whistleDef.pos.z),
    ]);
    g.add(new THREE.Line(cord, M.rope));
    // soute à charbon
    const bunker = find((b) => near(b.c.z, 3.2) && near(b.c.x, -2.3))[0];
    const bunkerWalls = new THREE.Group();
    for (const [dx, dz, w, d] of [[0, -bunker.h.z, bunker.h.x * 2, 0.06], [0, bunker.h.z, bunker.h.x * 2, 0.06], [-bunker.h.x, 0, 0.06, bunker.h.z * 2]] as const) {
      const wall = mesh(worldBox(w, bunker.h.y * 2 + 0.1, d, 1), M.darkWood); wall.position.set(dx, 0.05, dz); bunkerWalls.add(wall);
    }
    const lip = mesh(worldBox(0.06, bunker.h.y * 2 - 0.3, bunker.h.z * 2, 1), M.darkWood); lip.position.set(bunker.h.x, -0.15, 0); bunkerWalls.add(lip);
    const bunkerFloor = mesh(new THREE.BoxGeometry(bunker.h.x * 2, 0.08, bunker.h.z * 2), M.darkWood); bunkerFloor.position.y = -bunker.h.y + 0.04; bunkerWalls.add(bunkerFloor);
    bunkerWalls.position.copy(V(bunker.c)); g.add(bunkerWalls);
    this.coalPile = mesh(new THREE.SphereGeometry(0.7, 10, 6), M.coal); this.coalPile.position.set(bunker.c.x, bunker.c.y + 0.1, bunker.c.z); g.add(this.coalPile);
    this.controls.set('coalBunker', this.coalPile);
    const shovel = new THREE.Group();
    const shaft = mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.1, 6), M.darkWood); shaft.rotation.z = 0.35; shovel.add(shaft);
    const blade = mesh(new THREE.BoxGeometry(0.25, 0.02, 0.3), M.iron); blade.position.set(0.2, -0.55, 0); blade.rotation.z = 1.2; shovel.add(blade);
    shovel.position.set(bunker.c.x + bunker.h.x + 0.1, 0.6, bunker.c.z + bunker.h.z + 0.2); g.add(shovel);
    // alternateur
    const alt = find((b) => near(b.c.z, 3.2) && near(b.c.x, 2.35))[0];
    g.add(boxMesh(alt, M.iron));
    const coilA = mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.7, 16), M.copper); coilA.rotation.x = Math.PI / 2; coilA.position.set(alt.c.x + 0.1, alt.c.y + 0.12, alt.c.z); g.add(coilA);
    const altPipe = new THREE.CatmullRomCurve3([new THREE.Vector3(alt.c.x, 0.7, alt.c.z + 0.5), new THREE.Vector3(1.6, 1.8, 4.2), new THREE.Vector3(1.0, 2.0, 5.0)]);
    g.add(mesh(new THREE.TubeGeometry(altPipe, 10, 0.045, 6, false), M.copper, false));
    const cable = new THREE.CatmullRomCurve3([new THREE.Vector3(alt.c.x + 0.4, 0.9, alt.c.z - 0.4), new THREE.Vector3(3.0, 2.3, 1.5), new THREE.Vector3(2.8, 2.45, -5.5), new THREE.Vector3(0.3, SHIP.roofY - 0.05, -7.4)]);
    g.add(mesh(new THREE.TubeGeometry(cable, 24, 0.018, 4, false), M.blackIron, false));
    // réservoir d'eau sous la chaufferie (visuel) et machine
    const engine = find((b) => near(b.c.z, 9.4))[0];
    g.add(boxMesh(engine, M.blackIron));
    for (const sx of [-1, 1]) {
      const cyl = mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.8, 12), M.brass); cyl.position.set(sx * 0.8, engine.c.y + engine.h.y + 0.4, engine.c.z); g.add(cyl);
      const rod = mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.8, 6), M.iron); rod.position.set(sx * 0.8, 0.3, 0); this.piston.add(rod);
    }
    this.piston.position.set(0, engine.c.y + engine.h.y + 0.7, engine.c.z); g.add(this.piston);
    // arbres, bras porteurs et nacelles orientables (pivot vertical, renvoi d'angle)
    for (const p of SHIP_PROPS) {
      const sx = Math.sign(p.x);
      const len = Math.abs(p.x) - engine.h.x;
      const shaftP = mesh(new THREE.CylinderGeometry(0.07, 0.07, len, 8), M.iron); shaftP.rotation.z = Math.PI / 2; shaftP.position.set(sx * (engine.h.x + len / 2), p.y + 0.55, p.z); g.add(shaftP);
      // bras en treillis depuis le flanc de la coque
      const armLen = Math.abs(p.x) - 2.6;
      for (const dz of [-0.35, 0.35]) {
        const arm = mesh(new THREE.BoxGeometry(armLen, 0.14, 0.14), M.iron); arm.position.set(sx * (2.6 + armLen / 2), p.y + 0.55, p.z + dz); g.add(arm);
        const brace = mesh(new THREE.BoxGeometry(armLen * 1.1, 0.1, 0.1), M.iron); brace.position.set(sx * (2.6 + armLen / 2), p.y - 0.1, p.z + dz); brace.rotation.z = sx * 0.42; g.add(brace);
      }
      // couronne d'orientation et carter du renvoi d'angle
      const ring = mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.18, 14), M.brass); ring.position.set(p.x, p.y + 0.42, p.z); g.add(ring);
      const pod = new THREE.Group(); pod.position.set(p.x, p.y, p.z); g.add(pod);
      const gear = mesh(new THREE.SphereGeometry(0.36, 12, 8), M.blackIron); pod.add(gear);
      const nacelle = mesh(new THREE.CylinderGeometry(0.35, 0.25, 1.3, 10), M.copper); nacelle.rotation.x = Math.PI / 2; nacelle.position.set(0, 0, 0.25); pod.add(nacelle);
      const cone = mesh(new THREE.ConeGeometry(0.34, 0.5, 10), M.copper); cone.rotation.x = -Math.PI / 2; cone.position.set(0, 0, -0.6); pod.add(cone);
      const prop = new THREE.Group();
      for (let k = 0; k < 4; k++) {
        const bladeP = mesh(new THREE.BoxGeometry(0.28, 1.5, 0.05), M.darkWood); bladeP.position.y = 0.75; bladeP.rotation.y = 0.4;
        const arm = new THREE.Group(); arm.add(bladeP); arm.rotation.z = (k * Math.PI) / 2; prop.add(arm);
      }
      prop.position.set(0, 0, 1.0); pod.add(prop); this.props.push(prop); this.pods.push(pod);
    }
    // ampoule de la chaufferie
    const engBulb = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), this.bulbMat); engBulb.position.set(0, 2.45, 3.6); g.add(engBulb);

    /* ---------------- commandes et plaques ---------------- */
    for (const c of SHIP_CONTROLS) {
      let obj = this.controls.get(c.kind);
      if (!obj) {
        switch (c.model) {
          case 'helm': obj = helmWheel(); break;
          case 'lever': obj = lever(c.kind === 'mooring' || c.kind === 'damper' ? 0x8a2a1a : c.kind === 'burnerMain' ? 0xc05a10 : c.kind === 'ventValve' ? 0xa02a1a : undefined); break;
          case 'wheel': obj = valveWheel(c.kind === 'governorSet' ? 0x6a3a8a : c.kind === 'ballastValve' ? 0x2a5a8a : c.kind === 'burnerReg' ? 0xc05a10 : c.kind === 'alternator' ? 0x2a6a3a : 0x8a6a2e, c.kind === 'injector'); break;
          case 'switch': obj = toggle(c.kind === 'pilotLight' ? 0x3050c0 : 0xd0c090); break;
          case 'cord': obj = pullHandle(); break;
          default: obj = new THREE.Group();
        }
        obj.position.copy(V(c.pos));
        obj.rotation.y = c.facing;
        g.add(obj);
        this.controls.set(c.kind, obj);
      }
      if (c.model !== 'none') this.controlAnim.push({ def: c, obj: (obj.userData.moving as THREE.Object3D) ?? obj });
      if (c.plaque) {
        const pw = c.plaque.w ?? 0.4;
        const plate = new THREE.Mesh(new THREE.PlaneGeometry(pw, pw * 0.35), new THREE.MeshStandardMaterial({ map: plaque2Texture(c.label, c.hint), metalness: 0.55, roughness: 0.45 }));
        const dir = new THREE.Vector3(Math.sin(c.facing), 0, Math.cos(c.facing));
        plate.position.copy(V(c.pos)).addScaledVector(dir, c.plaque.out);
        plate.position.y -= c.plaque.down;
        plate.rotation.y = c.facing;
        if (c.plaque.down < 0 && c.kind === 'whistle') plate.rotation.x = 0;
        g.add(plate);
      }
    }

    /* ---------------- instruments ---------------- */
    const gauge = (key: keyof typeof SHIP_GAUGES, tex: THREE.Texture, get: Needle['get'], min: number, max: number, facing: number, r = 0.1) => {
      const gg = new THREE.Group();
      const rim = mesh(new THREE.CylinderGeometry(r * 1.12, r * 1.12, 0.05, 24), M.brass, false); rim.rotation.x = Math.PI / 2; gg.add(rim);
      const face = new THREE.Mesh(new THREE.CircleGeometry(r, 32), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 })); face.position.z = 0.026; gg.add(face);
      const needle = new THREE.Group();
      const nm = new THREE.Mesh(new THREE.BoxGeometry(r * 0.07, r * 0.85, 0.01), new THREE.MeshStandardMaterial({ color: 0x1a0d08 })); nm.position.y = r * 0.42; needle.add(nm);
      needle.position.z = 0.034; gg.add(needle);
      gg.position.copy(V(SHIP_GAUGES[key])); gg.rotation.y = facing;
      g.add(gg);
      this.needles.push({ obj: needle, get, min, max, start: Math.PI * 0.75, sweep: Math.PI * 1.5, value: min });
    };
    const FWD = 0, AFT = Math.PI;
    gauge('altimeter', dialTexture('Altitude', 0, 300, 50, { unit: 'mètres' }), (s) => s.pos.y, 0, 300, FWD);
    gauge('variometer', dialTexture('Variomètre', -5, 5, 2.5, { unit: 'm/s' }), (s) => s.vel.y, -5, 5, FWD);
    const BL = SIDE_BOARDS[0].yaw, BR = SIDE_BOARDS[1].yaw;
    gauge('airspeed', dialTexture('Vitesse', 0, 25, 5, { unit: 'm/s' }), (s) => s.airspeed, 0, 25, BR);
    gauge('envelopeTemp', dialTexture('Ballon', 0, 140, 20, { red: 120, unit: '°C' }), (s) => s.balloon.temp, 0, 140, BL);
    gauge('fuel', dialTexture('Gaz brûleurs', 0, 300, 50, { unit: 'kg · les 3 brûleurs' }), (s) => s.balloon.fuel, 0, 300, BL);
    gauge('ballast', dialTexture('Lest', 0, 900, 150, { unit: 'kg' }), (s) => s.tanks.ballast, 0, 900, BL);
    gauge('pressureRepeater', dialTexture('Vapeur machine', 0, 10, 2, { red: 9, unit: 'bar détendue' }), (s) => s.boiler.reserveP ?? 0, 0, 10, FWD);
    gauge('battery', dialTexture('Accus', 0, 100, 25, { red: 85, unit: '%' }), (s) => s.electric.charge * 100, 0, 100, FWD);
    // tableaux latéraux : debout derrière les pupitres, hors du champ de la barre
    SIDE_BOARDS.forEach((b, i) => {
      const w = i === 0 ? 0.86 : 0.6;
      const board = mesh(new THREE.BoxGeometry(w, 0.36, 0.03), M.darkWood, false); board.position.set(b.x, b.y, b.z); board.rotation.y = b.yaw; g.add(board);
      const rimS = mesh(new THREE.BoxGeometry(w + 0.04, 0.4, 0.02), M.brass, false); rimS.position.set(b.x - b.n.x * 0.015, b.y, b.z - b.n.z * 0.015); rimS.rotation.y = b.yaw; g.add(rimS);
      for (const u of [-w / 2 + 0.03, w / 2 - 0.03]) {
        const leg = mesh(new THREE.BoxGeometry(0.03, b.y - 1.0, 0.03), M.blackIron, false);
        leg.position.set(b.x + b.a.x * u - b.n.x * 0.03, (b.y - 0.18 + 1.0) / 2, b.z + b.a.z * u - b.n.z * 0.03); leg.rotation.y = b.yaw; g.add(leg);
      }
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.08), new THREE.MeshStandardMaterial({ map: plaque2Texture(i === 0 ? 'BALLON' : 'ROUTE', i === 0 ? 'Température · gaz · lest' : 'Vitesse air · cap'), metalness: 0.55, roughness: 0.45 }));
      pl.position.set(b.x + b.n.x * 0.02, b.y + 0.24, b.z + b.n.z * 0.02); pl.rotation.y = b.yaw; g.add(pl);
    });
    // météo : baromètre et anémomètre (vent vrai), sur des platines aux deux bouts du tableau
    gauge('barometer', barometerTexture(), (_s, w) => w.weather.pressure, 970, 1040, FWD);
    gauge('windGauge', dialTexture('Vent', 0, 30, 5, { red: 18, unit: 'm/s' }), (s, w) => { const v = windAt(w, s.pos); return Math.hypot(v.x, v.z); }, 0, 30, FWD);
    for (const sx of [-1, 1]) {
      const plate = mesh(new THREE.BoxGeometry(0.3, 0.42, 0.03), M.darkWood, false); plate.position.set(sx * 1.38, 1.22, -8.375); g.add(plate);
      const rimB = mesh(new THREE.BoxGeometry(0.33, 0.45, 0.02), M.brass, false); rimB.position.set(sx * 1.38, 1.22, -8.39); g.add(rimB);
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.09), new THREE.MeshStandardMaterial({ map: plaque2Texture(sx < 0 ? 'BAROMÈTRE' : 'ANÉMOMÈTRE', sx < 0 ? 'Baisse = mauvais temps' : 'Vent vrai à bord'), metalness: 0.55, roughness: 0.45 }));
      pl.position.set(sx * 1.38, 1.07, -8.355); g.add(pl);
    }
    // fanion de proue : indique le vent apparent
    const mast = mesh(new THREE.CylinderGeometry(0.025, 0.035, 2.2, 6), M.blackIron, false); mast.position.set(0, 1.1, -10.05); g.add(mast);
    const ball = mesh(new THREE.SphereGeometry(0.06, 8, 6), M.brass, false); ball.position.set(0, 2.23, -10.05); g.add(ball);
    const pen = new THREE.Shape(); pen.moveTo(0, 0.18); pen.lineTo(0, -0.18); pen.lineTo(1.3, 0); pen.closePath();
    const penGeo = new THREE.ShapeGeometry(pen); penGeo.rotateY(-Math.PI / 2);
    this.pennant = new THREE.Mesh(penGeo, new THREE.MeshStandardMaterial({ color: 0x8a2018, side: THREE.DoubleSide, roughness: 0.9 }));
    this.pennant.position.set(0, 2.05, -10.05); g.add(this.pennant);
    const smallPlate = (text: string, hint: string, x: number, y: number, z: number, facing: number, w = 0.3) => {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.33), new THREE.MeshStandardMaterial({ map: plaque2Texture(text, hint), metalness: 0.55, roughness: 0.45 }));
      pl.position.set(x, y, z); pl.rotation.y = facing; g.add(pl);
    };
    gauge('boilerPressure', dialTexture('Haute pression', 0, 20, 2, { red: 15, unit: 'bar · chaudière' }), (s) => s.boiler.pressure, 0, 20, AFT, 0.2);
    gauge('waterTemp', dialTexture('Eau chaudière', 0, 250, 50, { red: 210, unit: '°C' }), (s) => s.boiler.temp, 0, 250, AFT, 0.12);
    smallPlate('EAU', 'Température', 0.62, 1.92, 4.6, AFT, 0.22);
    // réservoir secondaire : la chaudière le remplit par le détendeur, la machine y puise
    {
      const R = { x: 1.78, z: 6.3, r: 0.42 };
      const body = mesh(new THREE.CylinderGeometry(R.r, R.r, 1.5, 18), M.iron); body.position.set(R.x, 0.95, R.z); g.add(body);
      const dome = mesh(new THREE.SphereGeometry(R.r, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.iron); dome.position.set(R.x, 1.7, R.z); g.add(dome);
      for (const yy of [0.35, 0.95, 1.55]) { const band = mesh(new THREE.TorusGeometry(R.r + 0.015, 0.025, 6, 22).rotateX(Math.PI / 2), M.brass, false); band.position.set(R.x, yy, R.z); g.add(band); }
      const foot = mesh(new THREE.CylinderGeometry(R.r * 0.9, R.r, 0.2, 18), M.blackIron); foot.position.set(R.x, 0.1, R.z); g.add(foot);
      // conduite haute pression chaudière -> détendeur -> réservoir
      const hp = new THREE.CatmullRomCurve3([new THREE.Vector3(0.45, 2.25, 6.9), new THREE.Vector3(0.9, 2.35, 6.6), new THREE.Vector3(1.35, 2.3, 6.3), new THREE.Vector3(1.78, 2.15, 6.3), new THREE.Vector3(1.78, 1.95, 6.3)]);
      g.add(mesh(new THREE.TubeGeometry(hp, 14, 0.05, 6, false), M.copper, false));
      const valve = mesh(new THREE.SphereGeometry(0.11, 10, 8), M.brass); valve.position.set(1.35, 2.3, 6.3); g.add(valve);
      const spring = mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.22, 8), M.brass, false); spring.position.set(1.35, 2.48, 6.3); g.add(spring);
      // conduite basse pression vers la machine
      const lp = new THREE.CatmullRomCurve3([new THREE.Vector3(1.78, 0.5, 6.72), new THREE.Vector3(1.6, 0.45, 7.6), new THREE.Vector3(1.0, 0.8, 8.6), new THREE.Vector3(0.8, 1.1, 9.1)]);
      g.add(mesh(new THREE.TubeGeometry(lp, 14, 0.055, 6, false), M.copper, false));
      smallPlate('RÉSERVOIR DÉTENDU', 'Détendeur taré à 7 bar', 1.78, 1.24, 5.83, AFT, 0.3);
    }
    // régulateur à boules : il règle le registre d'air du foyer sur la pression (12 bar)
    {
      const gx = -0.95, gz = 4.38;
      const base = mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.06, 12), M.blackIron); base.position.set(gx, 0.03, gz); g.add(base);
      const col = mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.95, 8), M.blackIron); col.position.set(gx, 0.5, gz); g.add(col);
      const cup = mesh(new THREE.CylinderGeometry(0.08, 0.06, 0.08, 10), M.brass); cup.position.set(gx, 0.99, gz); g.add(cup);
      const head = new THREE.Group(); head.position.set(gx, 1.03, gz); g.add(head);
      const spindle = mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.46, 6), M.brass); spindle.position.y = 0.23; head.add(spindle);
      const cap = mesh(new THREE.SphereGeometry(0.03, 8, 6), M.brass); cap.position.y = 0.47; head.add(cap);
      const arms: THREE.Group[] = [];
      for (const sx of [-1, 1]) {
        const arm = new THREE.Group(); arm.position.y = 0.44; arm.userData.side = sx;
        const rod = mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.24, 5), M.iron); rod.position.y = -0.12; arm.add(rod);
        const ball = mesh(new THREE.SphereGeometry(0.05, 12, 8), M.brass); ball.position.y = -0.25; arm.add(ball);
        head.add(arm); arms.push(arm);
      }
      const collar = mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.04, 10), M.brass); head.add(collar);
      // tringle vers le registre du foyer
      const link = mesh(new THREE.BoxGeometry(0.02, 0.02, 0.5), M.iron); link.position.set(gx + 0.12, 0.55, gz + 0.2); g.add(link);
      smallPlate('RÉGULATEUR DE TIRAGE', 'À boules · tarage à la molette', gx, 0.3, gz - 0.12, AFT, 0.24);
      this.governor = { head, arms, collar };
    }
    gauge('reservePressure', dialTexture('Vapeur détendue', 0, 10, 1, { red: 9, unit: 'bar · machine' }), (s) => s.boiler.reserveP ?? 0, 0, 10, AFT, 0.14);
    gauge('fireTemp', dialTexture('Foyer', 0, 1400, 200, { unit: '°C' }), (s) => s.fire.temp, 0, 1400, AFT, 0.15);
    // charge du foyer, niveau de la soute, électricité : chaque réserve a son cadran
    gauge('furnaceLoad', dialTexture('Charge foyer', 0, 40, 5, { red: 34, unit: 'kg' }), (s) => s.fire.coal, 0, 40, AFT, 0.12);
    smallPlate('CHARGE', 'Charbon dans le foyer', -0.6, 1.82, 4.6, AFT, 0.26);
    const SIDE_L = Math.PI / 2, SIDE_R = -Math.PI / 2;
    {
      const bp = mesh(new THREE.BoxGeometry(0.04, 0.5, 0.34), M.darkWood, false); bp.position.set(-1.5, 1.05, 3.2); g.add(bp);
      const post = mesh(new THREE.BoxGeometry(0.04, 0.3, 0.06), M.darkWood, false); post.position.set(-1.5, 0.82, 3.2); g.add(post);
    }
    gauge('bunkerLevel', dialTexture('Soute', 0, SHIP.caps.coal, 75, { unit: 'kg' }), (s) => s.tanks.coal, 0, SHIP.caps.coal, SIDE_L, 0.12);
    {
      // tableau électrique contre le bordé, derrière l'alternateur (la vanne reste dégagée)
      const board = mesh(new THREE.BoxGeometry(0.04, 0.62, 1.3), M.darkWood, false); board.position.set(2.9, 1.55, 3.2); g.add(board);
      const rimE = mesh(new THREE.BoxGeometry(0.02, 0.65, 1.33), M.brass, false); rimE.position.set(2.92, 1.55, 3.2); g.add(rimE);
    }
    gauge('ammeter', dialTexture('Ampèremètre', -6, 12, 3, { unit: '+ charge · − décharge' }), (s) => ((s.electric.gen ?? 0) - (s.electric.drain ?? 0)) * 1000, -6, 12, SIDE_R, 0.12);
    gauge('batteryEng', dialTexture('Accus', 0, 100, 25, { unit: '%' }), (s) => s.electric.charge * 100, 0, 100, SIDE_R, 0.12);
    smallPlate('PRODUCTION', '+ = les accus se chargent', 2.875, 1.4, 2.78, SIDE_R, 0.26);
    smallPlate('ACCUS', 'Réserve électrique', 2.875, 1.4, 3.62, SIDE_R, 0.26);
    {
      // tableau « état du navire » sur le pavois bâbord : l'usure se lit d'un coup d'œil
      const sb = mesh(new THREE.BoxGeometry(0.05, 0.62, 2.0), M.darkWood, false); sb.position.set(-3.16, 1.48, 5.9); g.add(sb);
      const sr = mesh(new THREE.BoxGeometry(0.02, 0.65, 2.03), M.brass, false); sr.position.set(-3.14, 1.48, 5.9); g.add(sr);
      for (const z of [5.0, 6.8]) { const leg = mesh(new THREE.BoxGeometry(0.06, 1.2, 0.06), M.darkWood, false); leg.position.set(-3.16, 0.6, z); g.add(leg); }
      smallPlate('ÉTAT DU NAVIRE', 'Usure · cale sèche pour tout refaire', -3.12, 1.86, 5.9, SIDE_L, 0.5);
    }
    gauge('stHull', dialTexture('Coque', 0, 100, 25, { red: 30, unit: '%' }), (s) => s.hull * 100, 0, 100, SIDE_L, 0.11);
    gauge('stEnvelope', dialTexture('Enveloppe', 0, 100, 25, { red: 30, unit: '%' }), (s) => (1 - s.balloon.damage) * 100, 0, 100, SIDE_L, 0.11);
    gauge('stBoiler', dialTexture('Chaudière', 0, 100, 25, { red: 30, unit: '% · tartre' }), (s) => (s.wear?.boiler ?? 1) * 100, 0, 100, SIDE_L, 0.11);
    gauge('stEngine', dialTexture('Machine', 0, 100, 25, { red: 30, unit: '% · usure' }), (s) => (s.wear?.engine ?? 1) * 100, 0, 100, SIDE_L, 0.11);
    this.comfort = new ShipComfort(g, this.controls, isPlayer);
    // cap : rose tournante
    const hd = new THREE.Group();
    const hdRim = mesh(new THREE.CylinderGeometry(0.112, 0.112, 0.05, 24), M.brass, false); hdRim.rotation.x = Math.PI / 2; hd.add(hdRim);
    const card = new THREE.Mesh(new THREE.CircleGeometry(0.1, 32), new THREE.MeshStandardMaterial({ map: compassTexture(), roughness: 0.6 })); card.position.z = 0.026; hd.add(card);
    const lubber = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.04, 0.01), new THREE.MeshStandardMaterial({ color: 0xa3241c })); lubber.position.set(0, 0.095, 0.034); hd.add(lubber);
    hd.position.copy(V(SHIP_GAUGES.heading)); hd.rotation.y = SIDE_BOARDS[1].yaw; g.add(hd);
    this.headingCard = card;
    // niveau d'eau
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.5, 8), M.glass); glass.position.copy(V(SHIP_GAUGES.waterGlass)); g.add(glass);
    this.waterLevel = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 8), M.water); this.waterLevel.position.copy(V(SHIP_GAUGES.waterGlass)); g.add(this.waterLevel);
    const wgPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.1), new THREE.MeshStandardMaterial({ map: plaque2Texture('EAU', 'Niveau chaudière'), metalness: 0.6 }));
    wgPlate.position.copy(V(SHIP_GAUGES.waterGlass)).add(new THREE.Vector3(0, -0.34, -0.02)); wgPlate.rotation.y = Math.PI; g.add(wgPlate);
    // pendule des quartiers
    if (isPlayer) {
      const clock = new THREE.Group();
      const face = new THREE.Mesh(new THREE.CircleGeometry(0.2, 32), new THREE.MeshStandardMaterial({ map: clockTexture() })); clock.add(face);
      const rim = mesh(new THREE.TorusGeometry(0.2, 0.02, 6, 24), M.brass, false); clock.add(rim);
      const hh = new THREE.Group(); const hm = mesh(new THREE.BoxGeometry(0.02, 0.11, 0.01), M.blackIron, false); hm.position.y = 0.055; hh.add(hm); hh.position.z = 0.01;
      const mm = new THREE.Group(); const mmm = mesh(new THREE.BoxGeometry(0.014, 0.16, 0.01), M.blackIron, false); mmm.position.y = 0.08; mm.add(mmm); mm.position.z = 0.015;
      clock.add(hh, mm);
      clock.position.copy(V(SHIP_GAUGES.clock));
      g.add(clock);
      this.clockHands = { h: hh, m: mm };
    }

    // objets animés : exclus de la fusion
    const dyn = (o: THREE.Object3D | null | undefined) => { if (o) o.userData.dynamic = true; };
    for (const o of this.controls.values()) dyn(o);
    for (const n of this.needles) dyn(n.obj);
    this.props.forEach(dyn);
    this.pods.forEach(dyn);
    dyn(this.governor?.head);
    [this.pennant, this.rudder, this.piston, this.coalPile, this.coalBed, this.waterLevel, this.furnaceDoor, this.chestLid, this.headingCard, this.envelope, burner, this.clockHands?.h, this.clockHands?.m].forEach(dyn);
    this.details = bakeStatic(g);
    for (const o of this.controls.values()) this.details.push(o);
    for (const n of this.needles) this.details.push(n.obj);
    this.details.push(this.piston, this.coalPile, this.coalBed, this.waterLevel, this.headingCard);
    if (this.clockHands) this.details.push(this.clockHands.h, this.clockHands.m);
  }

  /** Niveau de détail : les petites pièces ne sont dessinées que de près. */
  setDetail(on: boolean) {
    if (on === this.detailOn) return;
    this.detailOn = on;
    for (const d of this.details) d.visible = on;
  }

  update(s: ShipState, w: WorldState, dtReal: number, pose: { x: number; y: number; z: number; yaw: number; pitch: number; roll: number }, camWorld?: THREE.Vector3) {
    this.group.position.set(pose.x, pose.y, pose.z);
    this.group.rotation.set(pose.pitch, pose.yaw, pose.roll, 'YXZ');
    const c = s.controls;
    for (const p of this.props) p.rotation.z += s.engine.rpm * dtReal * 18;
    // l'hélice passe par l'extérieur : bâbord tourne d'un côté, tribord de l'autre
    const pods = s.engine.pods ?? [0, 0];
    this.pods.forEach((pod, i) => (pod.rotation.y = (i === 0 ? -1 : 1) * pods[i]));
    // régulateur à boules : tourne avec la vapeur, les boules s'écartent avec la pression
    if (this.governor) {
      const P = Math.max(0, s.boiler.pressure);
      this.governor.head.rotation.y += Math.sqrt(P) * 2.2 * dtReal;
      const ang = 0.2 + 0.75 * Math.min(1, P / 15);
      for (const a of this.governor.arms) a.rotation.z = a.userData.side * ang;
      this.governor.collar.position.y = 0.44 - 0.27 * Math.cos(ang) * 0.9;
    }
    this.rudder.rotation.y = -c.rudder * 0.5;
    // givre du plafond nuageux : l'enveloppe se couvre d'une croûte blanc-bleuté
    {
      this.envBase ??= this.envMat.color.clone();
      const ice = Math.min(1, (s.balloon.ice ?? 0) / 300);
      this.envMat.color.copy(this.envBase).lerp(new THREE.Color(0xe4eef6), ice * 0.8);
      this.envMat.roughness = 0.9 - ice * 0.5;
    }
    this.piston.children.forEach((r, i) => (r.position.y = Math.sin(s.engine.crank + i * Math.PI) * 0.15));
    for (const a of this.controlAnim) {
      const o = a.obj, d = a.def;
      let v = 0;
      if (d.continuous) v = (c[d.continuous.key] - d.continuous.min) / (d.continuous.max - d.continuous.min);
      if (d.kind === 'burnerMain') v = Math.max(v, c.blast ? 1 : 0);
      if (d.kind === 'ventValve') v = Math.max(v, c.ventPull ? 1 : 0);
      if (d.kind === 'ballastValve') v = Math.max(v, c.ballastPull ? 1 : 0);
      switch (d.model) {
        case 'helm': o.rotation.z = -c.rudder * Math.PI * 1.5; break;
        case 'wheel': o.rotation.z = -v * Math.PI * 3; break;
        case 'lever':
          if (d.kind === 'reverser') v = (c.reverser + 1) / 2;
          if (d.kind === 'mooring') v = s.moored ? 0 : s.controls.mooringArmed ? 0.4 : 1;
          if (d.kind === 'damper') v = c.damperShut ? 0 : 1;
          o.rotation.x = -(v - 0.5) * 1.3;
          break;
        case 'switch': {
          const on = d.kind === 'lights' ? c.lights : d.kind === 'pilotLight' ? c.pilotLit : false;
          o.rotation.x = on ? -0.5 : 0.5;
          break;
        }
        case 'cord': o.position.y = c.whistle > 0 ? -0.1 : 0; break;
      }
    }
    for (const n of this.needles) {
      const target = n.get(s, w);
      n.value += (target - n.value) * Math.min(1, dtReal * 4);
      const t = Math.max(-0.02, Math.min(1.02, (n.value - n.min) / (n.max - n.min)));
      n.obj.rotation.z = -(n.start + n.sweep * t) - Math.PI / 2;
    }
    this.headingCard.rotation.z = -s.yaw;
    // fanion : flotte dans le sens de l'air qui passe (vent vrai moins vitesse du navire)
    {
      const wv = windAt(w, s.pos);
      const ax = wv.x - s.vel.x, az = wv.z - s.vel.z;
      const sp = Math.hypot(ax, az);
      const lx = ax * Math.cos(s.yaw) - az * Math.sin(s.yaw);
      const lz = ax * Math.sin(s.yaw) + az * Math.cos(s.yaw);
      // vent apparent filtré (~1,5 s) : pas d'à-coups dus aux rafales ni aux pas de simulation
      const kW = 1 - Math.exp(-dtReal / 1.5);
      this.pennantWind.x += (lx - this.pennantWind.x) * kW;
      this.pennantWind.z += (lz - this.pennantWind.z) * kW;
      const spF = Math.hypot(this.pennantWind.x, this.pennantWind.z);
      const target = spF > 0.3 ? Math.atan2(this.pennantWind.x, this.pennantWind.z) : this.pennantYaw;
      // la phase s'accumule : changer de fréquence ne fait plus sauter le fanion
      this.pennantPhase += dtReal * 12 * (1 + spF * 0.1);
      const flutter = Math.sin(this.pennantPhase) * (0.03 + Math.min(spF, 15) * 0.006);
      const dYaw = wrapA(target - this.pennantYaw) * (1 - Math.exp(-dtReal * 1.8));
      this.pennantYaw += Math.max(-dtReal * 1.5, Math.min(dtReal * 1.5, dYaw));
      this.pennant.rotation.set(Math.max(0, 1.2 - spF * 0.25), this.pennantYaw + flutter, 0, 'YXZ');
    }
    const coalK = s.tanks.coal / SHIP.caps.coal;
    this.coalPile.scale.set(1, Math.max(0.05, coalK) * 0.75, 1);
    this.coalPile.visible = coalK > 0.005;
    const bedK = Math.min(1, s.fire.coal / 25);
    this.coalBed.visible = s.fire.coal > 0.05;
    this.coalBed.scale.y = Math.max(0.08, bedK);
    const wk = Math.max(0.02, Math.min(1, s.boiler.water / SHIP.caps.boilerWater));
    this.waterLevel.scale.y = wk;
    this.waterLevel.position.y = SHIP_GAUGES.waterGlass.y - 0.25 + 0.25 * wk;
    const fireK = s.fire.lit ? Math.min(1, s.fire.temp / 1200) : Math.min(0.2, s.fire.temp / 2000);
    this.fireGlow.color.setRGB(fireK * 1.0, fireK * 0.45, fireK * 0.12);
    this.coalBedMat.emissive.setRGB(fireK * 0.9, fireK * 0.3, fireK * 0.05);
    this.fireLight.intensity = fireK * (c.doorOpen ? 6 : 1.5) * (0.9 + Math.random() * 0.2);
    this.furnaceDoor.rotation.y = c.doorOpen ? -1.9 : 0;
    this.chestLid.rotation.z = c.chestOpen ? 1.25 : 0;
    // flammes des brûleurs
    const lit = c.pilotLit && s.balloon.fuel > 0;
    const jitter = 0.85 + Math.random() * 0.3;
    const main = Math.max(c.burnerMain, c.blast ? 1 : 0);
    this.flamePilot.visible = lit;
    this.flameReg.visible = lit && c.burnerReg > 0.02;
    this.flameReg.scale.set(0.6 + c.burnerReg * 0.6, (0.2 + c.burnerReg * 0.9) * jitter, 0.6 + c.burnerReg * 0.6);
    this.flameMain.visible = lit && main > 0.02;
    this.flameMain.scale.set(0.6 + main * 0.6, (0.4 + main * 1.6) * jitter, 0.6 + main * 0.6);
    this.burnerLight.intensity = lit ? (0.4 + c.burnerReg * 3 + main * 10) * jitter : 0;
    // ballon : flasque quand l'air est froid
    const warm = Math.max(0, Math.min(1, (s.balloon.temp - ambientTemp(w, s.pos) - 5) / 35));
    const k = 0.86 + 0.14 * warm;
    this.envelope.scale.set(0.95 + 0.05 * warm, k, 1);
    this.envelope.position.y = SHIP.envelope.y - (1 - k) * SHIP.envelope.radius;
    // électricité
    if (Math.random() < dtReal * 8) this.flicker = s.electric.charge < 0.15 ? 0.4 + Math.random() * 0.6 : 1;
    const elec = s.electric.lit ? Math.min(1, s.electric.charge * 6) * this.flicker : 0;
    this.bulbMat.emissiveIntensity = elec * 3;
    this.navRed.emissiveIntensity = elec * 3;
    this.navGreen.emissiveIntensity = elec * 3;
    if (this.isPlayer) {
      // une seule lumière de cabine : dans les quartiers ou au poste, selon où se trouve la caméra
      let below = false;
      if (camWorld) below = this.group.worldToLocal(camWorld.clone()).y < -0.4;
      this.cabinLight.position.set(0, below ? -0.75 : SHIP.roofY - 0.3, below ? -3.2 : -7.4);
      this.cabinLight.intensity = elec * (below ? 3 : 2.5);
    }
    this.comfort.update(s, dtReal, camWorld && this.isPlayer ? this.group.worldToLocal(camWorld.clone()) : null, performance.now() / 1000);
    if (this.clockHands) {
      const h = w.hours % 12, m = (w.hours % 1) * 60;
      this.clockHands.h.rotation.z = -(h / 12) * Math.PI * 2;
      this.clockHands.m.rotation.z = -(m / 60) * Math.PI * 2;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Géométries                                                          */
/* ------------------------------------------------------------------ */

function outlineHalfWidth(z: number): number {
  const o = [...fullOutline().filter(([x]) => x >= 0)].sort((a, b) => a[1] - b[1]);
  for (let i = 0; i < o.length - 1; i++) {
    const [x1, z1] = o[i], [x2, z2] = o[i + 1];
    if (z >= z1 && z <= z2) return x1 + ((z - z1) / (z2 - z1 || 1)) * (x2 - x1);
  }
  return 0;
}

/** Coque lissée à partir du contour du pont : bordé, étrave et tableau arrière en « bateau ». */
function hullGeometry(): THREE.BufferGeometry {
  const ol = fullOutline();
  const levels = [
    { y: 0.0, sx: 1.0, sz: 1.0 },
    { y: -0.9, sx: 1.03, sz: 0.99 },
    { y: -1.9, sx: 1.0, sz: 0.97 },
    { y: -2.8, sx: 0.9, sz: 0.93 },
    { y: -3.35, sx: 0.5, sz: 0.8 },
  ];
  const rings = levels.map((l) => ol.map(([x, z]) => new THREE.Vector3(x * l.sx, l.y, z * l.sz)));
  const pos: number[] = [], uv: number[] = [];
  const perim: number[] = [0];
  for (let i = 1; i <= ol.length; i++) perim.push(perim[i - 1] + Math.hypot(ol[i % ol.length][0] - ol[i - 1][0], ol[i % ol.length][1] - ol[i - 1][1]));
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, ua: number[], ub: number[], uc: number[]) => {
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    uv.push(...ua, ...ub, ...uc);
  };
  for (let l = 0; l < rings.length - 1; l++) {
    for (let i = 0; i < ol.length; i++) {
      const j = (i + 1) % ol.length;
      const a = rings[l][i], b = rings[l][j], c = rings[l + 1][j], d = rings[l + 1][i];
      const ua = [perim[i] / 2, a.y / 2], ub = [perim[i + 1] / 2, b.y / 2], uc = [perim[i + 1] / 2, c.y / 2], ud = [perim[i] / 2, d.y / 2];
      tri(a, d, c, ua, ud, uc);
      tri(a, c, b, ua, uc, ub);
    }
  }
  // fond de cale
  const keel = rings[rings.length - 1];
  const faces = THREE.ShapeUtils.triangulateShape(keel.map((p) => new THREE.Vector2(p.x, p.z)), []);
  for (const [a, b, c] of faces) tri(keel[a], keel[b], keel[c], [keel[a].x / 2, keel[a].z / 2], [keel[b].x / 2, keel[b].z / 2], [keel[c].x / 2, keel[c].z / 2]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  orientOutward(geo);
  geo.computeVertexNormals();
  return geo;
}

/** Retourne les triangles dont la normale pointe vers l'intérieur de la coque. */
function orientOutward(geo: THREE.BufferGeometry) {
  const p = geo.attributes.position as THREE.BufferAttribute;
  const u = geo.attributes.uv as THREE.BufferAttribute;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), m = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    n.subVectors(b, a).cross(m.subVectors(c, a));
    const centroid = a.clone().add(b).add(c).divideScalar(3);
    const out = new THREE.Vector3(centroid.x, centroid.y + 1.5, centroid.z * 0.3);
    if (n.dot(out) < 0) {
      for (const attr of [p, u]) {
        const k = attr.itemSize;
        for (let e = 0; e < k; e++) { const t = attr.getComponent(i + 1, e); attr.setComponent(i + 1, e, attr.getComponent(i + 2, e)); attr.setComponent(i + 2, e, t); }
      }
    }
  }
}

/** Pont en planches suivant le contour, percé de l'écoutille. */
function deckGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape(fullOutline().map(([x, z]) => new THREE.Vector2(x, z)));
  const hole = new THREE.Path([
    new THREE.Vector2(HATCH.x0, HATCH.zOpen), new THREE.Vector2(HATCH.x1, HATCH.zOpen),
    new THREE.Vector2(HATCH.x1, HATCH.zTop), new THREE.Vector2(HATCH.x0, HATCH.zTop),
  ]);
  shape.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: SHIP.deckThickness, bevelEnabled: false });
  geo.rotateX(Math.PI / 2);
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 2, uv.getY(i) / 2);
  return geo;
}

function railing(b: BoxDef): THREE.Object3D {
  const M = mats();
  const g = new THREE.Group();
  const len = b.h.z * 2;
  const top = mesh(new THREE.BoxGeometry(0.08, 0.07, len + 0.06), M.brass, false); top.position.y = SHIP.railHeight; g.add(top);
  const mid = mesh(new THREE.BoxGeometry(0.04, 0.04, len), M.brass, false); mid.position.y = SHIP.railHeight * 0.5; g.add(mid);
  const n = Math.max(1, Math.round(len / 1.3));
  for (let i = 0; i <= n; i++) {
    const post = mesh(new THREE.CylinderGeometry(0.035, 0.035, SHIP.railHeight, 6), M.brass, false);
    post.position.set(0, SHIP.railHeight / 2, -len / 2 + (i / n) * len);
    g.add(post);
  }
  g.position.set(b.c.x, 0, b.c.z);
  g.rotation.y = b.yaw ?? 0;
  return g;
}

/* ------------------------------------------------------------------ */
/* Modèles des commandes (tous posés sur un support, rien dans le vide) */
/* ------------------------------------------------------------------ */

function valveWheel(color: number, wallMount: boolean): THREE.Object3D {
  const M = mats();
  const g = new THREE.Group();
  const spin = new THREE.Group();
  const ring = mesh(new THREE.TorusGeometry(0.12, 0.02, 6, 18), new THREE.MeshStandardMaterial({ color, metalness: 0.6, roughness: 0.4 }), false);
  spin.add(ring);
  for (let k = 0; k < 3; k++) { const sp = mesh(new THREE.BoxGeometry(0.018, 0.24, 0.018), M.brass, false); sp.rotation.z = (k * Math.PI) / 3; spin.add(sp); }
  const hub = mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.05, 8), M.brass, false); hub.rotation.x = Math.PI / 2; spin.add(hub);
  g.add(spin);
  if (wallMount) {
    const stem = mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.18, 6), M.iron, false); stem.rotation.x = Math.PI / 2; stem.position.z = -0.09; g.add(stem);
  } else {
    // vanne sur son corps, posée sur le pupitre
    const body = mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.15, 8), M.iron, false); body.position.set(0, -0.08, -0.04); g.add(body);
    const stem = mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.06, 6), M.iron, false); stem.rotation.x = Math.PI / 2; stem.position.z = -0.03; g.add(stem);
  }
  g.userData.moving = spin;
  return g;
}

function lever(knobColor?: number): THREE.Object3D {
  const M = mats();
  const g = new THREE.Group();
  const base = mesh(new THREE.BoxGeometry(0.1, 0.05, 0.2), M.iron, false); base.position.y = -0.1; g.add(base);
  const slot = mesh(new THREE.BoxGeometry(0.03, 0.052, 0.16), M.blackIron, false); slot.position.y = -0.099; g.add(slot);
  const arm = new THREE.Group();
  const rod = mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.28, 6), M.brass, false); rod.position.y = 0.14; arm.add(rod);
  const knob = mesh(new THREE.SphereGeometry(0.04, 8, 6), knobColor ? new THREE.MeshStandardMaterial({ color: knobColor, roughness: 0.5 }) : M.darkWood, false); knob.position.y = 0.29; arm.add(knob);
  arm.position.y = -0.1;
  g.add(arm);
  g.userData.moving = arm;
  return g;
}

function toggle(color: number): THREE.Object3D {
  const M = mats();
  const g = new THREE.Group();
  const plate = mesh(new THREE.BoxGeometry(0.12, 0.03, 0.14), M.brass, false); plate.position.y = -0.1; g.add(plate);
  const arm = new THREE.Group();
  const rod = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.1, 6), M.iron, false); rod.position.y = 0.05; arm.add(rod);
  const tip = mesh(new THREE.SphereGeometry(0.025, 8, 6), new THREE.MeshStandardMaterial({ color, roughness: 0.4 }), false); tip.position.y = 0.1; arm.add(tip);
  arm.position.y = -0.085;
  g.add(arm);
  g.userData.moving = arm;
  return g;
}

function pullHandle(): THREE.Object3D {
  const M = mats();
  const g = new THREE.Group();
  const moving = new THREE.Group();
  const cord = mesh(new THREE.CylinderGeometry(0.008, 0.008, SHIP.roofY - 2.05, 4), M.darkWood, false); cord.position.y = (SHIP.roofY - 2.05) / 2; moving.add(cord);
  const handle = mesh(new THREE.TorusGeometry(0.05, 0.012, 6, 12), M.darkWood, false); moving.add(handle);
  g.add(moving);
  g.userData.moving = moving;
  return g;
}

function helmWheel(): THREE.Object3D {
  const M = mats();
  const g = new THREE.Group();
  const spin = new THREE.Group();
  spin.add(mesh(new THREE.TorusGeometry(0.32, 0.03, 8, 28), M.darkWood, false));
  for (let k = 0; k < 8; k++) {
    const sp = mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.82, 6), M.darkWood, false);
    sp.rotation.z = (k * Math.PI) / 8;
    spin.add(sp);
  }
  spin.add(mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.12, 10).rotateX(Math.PI / 2), M.brass, false));
  // rayon-roi : poignée rouge et bague en laiton, en haut quand le gouvernail est droit
  const kingMat = new THREE.MeshStandardMaterial({ color: 0xb02418, roughness: 0.5 });
  const king = mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.1, 8), kingMat, false); king.position.y = 0.37; spin.add(king);
  const band = mesh(new THREE.TorusGeometry(0.034, 0.01, 6, 12).rotateX(Math.PI / 2), M.brass, false); band.position.y = 0.31; spin.add(band);
  // index fixe au-dessus de la roue : aligner la poignée rouge dessus = barre à zéro
  const idx = new THREE.Shape(); idx.moveTo(0, 0); idx.lineTo(-0.035, 0.06); idx.lineTo(0.035, 0.06); idx.closePath();
  const pointer = mesh(new THREE.ExtrudeGeometry(idx, { depth: 0.02, bevelEnabled: false }), M.brass, false); pointer.position.set(0, 0.44, -0.01);
  const arm = mesh(new THREE.BoxGeometry(0.02, 0.5, 0.02), M.brass, false); arm.position.set(0, 0.2, -0.13);
  const armTop = mesh(new THREE.BoxGeometry(0.02, 0.02, 0.14), M.brass, false); armTop.position.set(0, 0.46, -0.07);
  g.add(pointer, arm, armTop);
  const axle = mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.2, 8).rotateX(Math.PI / 2), M.iron, false); axle.position.z = -0.1;
  const stand = mesh(new THREE.BoxGeometry(0.1, 0.2, 0.1), M.brass, false); stand.position.set(0, -0.08, -0.14);
  g.add(spin, axle, stand);
  g.rotation.x = -0.45;
  g.userData.moving = spin;
  return g;
}

function manualTexture(): THREE.CanvasTexture {
  const { ctx: g, texture } = textCanvas(460, 540);
  g.fillStyle = '#e4d6b0'; g.fillRect(0, 0, 460, 540);
  g.fillStyle = '#2a1a0c'; g.textAlign = 'left';
  g.font = 'bold 23px Georgia'; g.fillText('Note du précédent capitaine', 18, 36);
  g.font = '16px Georgia';
  g.font = '15px Georgia';
  const lines = [
    'AU RÉVEIL, TOUT EST FROID ET ÉTEINT :',
    '1. Pelleter 10–15 kg (soute → foyer), allumer.',
    '2. Le régulateur à boules règle le tirage.',
    '3. ALTERNATEUR un peu ouvert (ampèremètre +).',
    '4. VEILLEUSE, puis BRÛLEUR RÉGUL. : chauffer.',
    'LE GAZ : une seule réserve de bouteilles pour',
    'veilleuse, brûleur régul. et gros brûleur',
    '(cadran « Gaz brûleurs »). Le gros brûleur',
    'en brûle 3 fois plus. Rachat aux pontons.',
    'LE BALLON : plus chaud = monte. SOUPAPE =',
    'descendre, LEST = monter. Max 120 °C.',
    'VAPEUR : la chaudière (H.P.) remplit le',
    'réservoir détendu à 7 bar. La machine boit',
    'au réservoir : garder la H.P. au-dessus de 8.',
    'Eau chaudière < 210 °C. RÉGULATEUR + MARCHE.',
    'Barre sans vitesse = rien : orienter les',
    'nacelles (MARCHE au neutre + barre = pivot).',
    'COMMANDES : clic gauche = action simple ;',
    'vanne, levier : maintenir clic gauche et',
    'glisser, ou molette. Clic droit : longue-vue.',
    'Barre : poignée rouge sur l\'index = droit.',
    '',
    'Ne descendez JAMAIS dans la brume. — A.',
  ];
  lines.forEach((l, i) => g.fillText(l, 18, 58 + i * 20.5));
  return texture;
}

/** Fusionne toutes les pièces fixes par matériau : quelques draw calls au lieu de centaines. */
function bakeStatic(root: THREE.Group): THREE.Object3D[] {
  root.updateMatrixWorld(true);
  const details: THREE.Object3D[] = [];
  const byMat = new Map<string, { mat: THREE.Material; small: boolean; geos: THREE.BufferGeometry[]; shadow: boolean }>();
  const victims: THREE.Mesh[] = [];
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material)) return;
    for (let a: THREE.Object3D | null = o; a && a !== root; a = a.parent) if (a.userData.dynamic) return;
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    const local = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
    const scale = new THREE.Vector3().setFromMatrixScale(local);
    const small = m.geometry.boundingSphere!.radius * Math.max(scale.x, scale.y, scale.z) < 0.7;
    const key = m.material.uuid + (small ? ':s' : '');
    const entry = byMat.get(key) ?? { mat: m.material, small, geos: [], shadow: false };
    entry.geos.push(m.geometry.clone().applyMatrix4(local));
    entry.shadow ||= m.castShadow && !small;
    byMat.set(key, entry);
    victims.push(m);
  });
  for (const e of byMat.values()) {
    let merged: THREE.BufferGeometry | null = null;
    try { merged = merge(e.geos); } catch { merged = null; }
    if (!merged) continue;
    const out = new THREE.Mesh(merged, e.mat);
    out.castShadow = e.shadow; out.receiveShadow = true;
    root.add(out);
    if (e.small) details.push(out);
  }
  for (const v of victims) v.removeFromParent();
  return details;
}
