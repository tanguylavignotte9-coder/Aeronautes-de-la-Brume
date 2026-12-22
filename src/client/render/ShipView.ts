import * as THREE from 'three';
import type { ShipState, WorldState } from '../../shared/sim/state';
import {
  SHIP, SHIP_COLLIDERS, SHIP_CONTROLS, SHIP_GAUGES, SHIP_PROPS, SIDE_BOARDS, HATCH, fullOutline,
  type ShipControlKind, type ShipControlDef, type BoxDef,
} from '../../shared/sim/shipLayout';
import { ambientTemp } from '../../shared/sim/airship';
import { windAt } from '../../shared/sim/weather';
import { wrapAngle as wrapA } from '../../shared/math';
import { shipMats } from './materials';
import { worldBox, merge, mesh, bakeStatic, regrain } from './geo';
import { Rigging, buildBurner, buildDeckGear, buildEnvelopeGear, buildHull, buildPod, buildSuperstructure, envelopeGeometry, envelopeMaterial, lantern, pipe, rod } from './ShipExterior';
import { dialTexture, barometerTexture, compassTexture, clockTexture, plaque2Texture, noticeTexture, textCanvas } from './textures';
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
  private flywheel = new THREE.Group();
  private rigging!: Rigging;
  private governor?: { head: THREE.Group; arms: THREE.Group[]; collar: THREE.Object3D };
  private rudder: THREE.Group;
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
  /** Vitres des hublots : elles rougeoient la nuit quand on éclaire à bord. */
  private portholeMat: THREE.MeshStandardMaterial;
  private navRed: THREE.MeshStandardMaterial;
  private navGreen: THREE.MeshStandardMaterial;
  private cabinLight = new THREE.PointLight(0xffd090, 0, 11, 1.2);
  private flicker = 1;
  ledger: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; last: string } | null = null;
  comfort!: ShipComfort;
  /** Carte de navigation punaisée dans le poste. */
  chart: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; w: number; h: number } | null = null;
  /** Points d'émission (repère local) pour les particules et le son. */
  readonly chimneyTop = new THREE.Vector3(0, 3.45, 11.65);
  readonly safetyValve = new THREE.Vector3(0.6, 2.75, 7.2);
  readonly whistlePos = new THREE.Vector3(-0.5, 2.9, 6.0);
  readonly burnerPos = V(SHIP.burner);
  readonly ventTop = new THREE.Vector3(0, SHIP.envelope.y + SHIP.envelope.radius * 0.95, 0);
  readonly ballastOutlet = new THREE.Vector3(2.42, -3.4, 0.5);

  constructor(readonly id: string, name: string, private isPlayer: boolean) {
    const M = shipMats();
    const g = this.group;
    this.bulbMat = new THREE.MeshStandardMaterial({ color: 0x6b5f4a, emissive: 0xffc070, emissiveIntensity: 0 });
    this.portholeMat = new THREE.MeshStandardMaterial({ color: 0x9fb8b0, transparent: true, opacity: 0.22, roughness: 0.1, metalness: 0.2, depthWrite: false, emissive: 0xffb860, emissiveIntensity: 0, side: THREE.DoubleSide });
    this.navRed = new THREE.MeshStandardMaterial({ color: 0x401010, emissive: 0xff2010, emissiveIntensity: 0 });
    this.navGreen = new THREE.MeshStandardMaterial({ color: 0x103018, emissive: 0x20ff50, emissiveIntensity: 0 });

    /* ---------------- coque, pont, bastingages ---------------- */
    buildHull(g, name, this.portholeMat);
    buildSuperstructure(g, this.bulbMat);
    if (isPlayer) buildDeckGear(g);
    const deck = mesh(deckGeometry(), M.deck);
    g.add(deck);
    for (const r of find((b) => near(b.h.x, 0.05) && near(b.h.y, SHIP.railHeight / 2))) g.add(railing(r));
    // feux de position (bâbord rouge, tribord vert) et fanal de poupe, en lanternes
    for (const [sx, mat] of [[-1, this.navRed], [1, this.navGreen]] as const) {
      const lamp = lantern(mat); lamp.position.set(sx * 3.12, SHIP.railHeight + 0.03, -6.5); g.add(lamp);
    }
    const sternLamp = lantern(this.bulbMat, 1.3); sternLamp.position.set(0, SHIP.railHeight + 0.03, 10.5); g.add(sternLamp);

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
    g.add(boxMesh(roof, M.deck));
    // montants et vitrage avant
    const posts: [number, number][] = [[-1.8, -8.9], [1.8, -8.9], [-2.9, -5.6], [2.9, -5.6], [-2.75, -7.3], [2.75, -7.3]];
    for (const [x, z] of posts) { const p = mesh(new THREE.BoxGeometry(0.1, SHIP.roofY, 0.1), M.wood); p.position.set(x, SHIP.roofY / 2, z); g.add(p); }
    // cadre du pare-brise : appui, traverse haute et meneaux
    for (const y of [SHIP.railHeight + 0.06, SHIP.roofY - 0.05]) {
      g.add(rod(new THREE.Vector3(-1.8, y, -8.9), new THREE.Vector3(1.8, y, -8.9), 0.028, M.brass, 6));
      for (const sx of [-1, 1]) g.add(rod(new THREE.Vector3(sx * 1.8, y, -8.9), new THREE.Vector3(sx * 2.75, y, -7.3), 0.028, M.brass, 6));
    }
    for (const x of [-0.88, 0.88]) g.add(rod(new THREE.Vector3(x, SHIP.railHeight + 0.06, -8.9), new THREE.Vector3(x, SHIP.roofY, -8.9), 0.02, M.brass, 6));
    // goussets entre les pupitres : plus de jour dans l'angle
    for (const sx of [-1, 1]) {
      const tri = new THREE.Shape([new THREE.Vector2(sx * 1.12, 8.4), new THREE.Vector2(sx * 1.46, 8.2), new THREE.Vector2(sx * 1.12, 7.84)]);
      const gus = mesh(new THREE.ExtrudeGeometry(tri, { depth: 0.985, bevelEnabled: false }).rotateX(-Math.PI / 2), M.wood); g.add(gus);
      const cap = mesh(new THREE.ExtrudeGeometry(tri, { depth: 0.025, bevelEnabled: false }).rotateX(-Math.PI / 2), M.brass, false); cap.position.y = 0.988; g.add(cap);
    }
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
      ], 512, 400), metalness: 0.12, roughness: 0.6,
    }));
    keys.position.set(-1.35, 2.15, -8.82); keys.rotation.y = 0.12; keys.rotation.x = -0.08;
    if (isPlayer) g.add(keys);
    if (isPlayer) {
      const tc = textCanvas(512, 448);
      const chart = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.7), new THREE.MeshStandardMaterial({ map: tc.texture, roughness: 0.95 }));
      chart.position.set(1.33, 2.1, -8.82); chart.rotation.y = -0.12; chart.rotation.x = -0.08;
      const board = mesh(new THREE.BoxGeometry(0.86, 0.76, 0.02), M.wood, false);
      board.position.set(0, 0, -0.015);
      chart.add(board);
      for (const [px, py] of [[-0.37, 0.32], [0.37, 0.32], [-0.37, -0.32], [0.37, -0.32]]) {
        const pin = mesh(new THREE.SphereGeometry(0.012, 6, 4), M.brass, false); pin.position.set(px, py, 0.008); chart.add(pin);
      }
      g.add(chart);
      this.chart = { ctx: tc.ctx, tex: tc.texture, w: 512, h: 448 };
    }

    /* ---------------- écoutille, escalier, quartiers ---------------- */
    for (const st of find((b) => b.c.x > HATCH.x0 && b.c.z < HATCH.zTop && b.c.z > HATCH.zBottom && b.c.y < -0.2 && b.h.y < 1.4 && b.h.x > 0.2)) {
      g.add(boxMesh(st, M.deck));
      // nez de marche
      const nose = mesh(new THREE.BoxGeometry(st.h.x * 2, 0.025, 0.035), M.brass, false); nose.position.set(st.c.x, st.c.y + st.h.y + 0.004, st.c.z - st.h.z + 0.012); g.add(nose);
    }
    // hiloires de l'écoutille et main courante de l'escalier
    for (const [x, z, w, d] of [[HATCH.x0 - 0.03, (HATCH.zOpen + HATCH.zTop) / 2, 0.06, HATCH.zTop - HATCH.zOpen], [HATCH.x1 + 0.03, (HATCH.zOpen + HATCH.zTop) / 2, 0.06, HATCH.zTop - HATCH.zOpen], [(HATCH.x0 + HATCH.x1) / 2, HATCH.zOpen - 0.03, HATCH.x1 - HATCH.x0 + 0.12, 0.06]] as const) {
      const c = mesh(new THREE.BoxGeometry(w, 0.38, d), M.wood, false); c.position.set(x, -0.13, z); g.add(c);
    }
{
      const x = HATCH.x1 - 0.05, a = new THREE.Vector3(x, 0.55, HATCH.zTop - 0.05), b = new THREE.Vector3(x, LY + 0.75, HATCH.zBottom + 0.1);
      g.add(rod(a, b, 0.02, M.brass, 7), rod(new THREE.Vector3(x, -0.3, a.z), a, 0.02, M.brass, 7), rod(new THREE.Vector3(x, LY, b.z), b, 0.02, M.brass, 7));
      const pom = mesh(new THREE.SphereGeometry(0.035, 8, 6), M.brass, false); pom.position.copy(a); g.add(pom);
    }
    const floor = find((b) => near(b.c.y, LY - 0.15))[0];
    g.add(boxMesh(floor, M.deck));
    for (const w of find((b) => near(b.c.y, LY + 1.2) && near(b.h.y, 1.2))) g.add(boxMesh(w, M.cabin));
    // poutres sous le pont
    for (let z = -5.5; z <= 1; z += 1.6) { const beam = mesh(new THREE.BoxGeometry(5.5, 0.14, 0.14), M.wood); beam.position.set(0, -0.37, z); g.add(beam); }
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
    const lid = mesh(new THREE.BoxGeometry(chest.h.x * 2 + 0.02, 0.08, chest.h.z * 2 + 0.02), M.wood); lid.position.set(chest.h.x, 0.04, 0);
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
    const stool = mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.5, 10), M.wood); stool.position.set(0.6, LY + 0.25, -5.1); g.add(stool);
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
    this.envMat = envelopeMaterial();
    this.envelope = mesh(envelopeGeometry(), this.envMat);
    this.envelope.position.set(0, SHIP.envelope.y, SHIP.envelope.z);
    g.add(this.envelope);
    const { gear, rudder } = buildEnvelopeGear(name);
    this.rudder = rudder;
    this.envelope.add(gear, rudder);
    const burner = buildBurner(g);
    const flameMat = (c: number, o: number) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false });
    this.flamePilot = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.25, 8), flameMat(0x4070ff, 0.9));
    this.flamePilot.position.set(-0.24, 0.2, 0);
    this.flameReg = new THREE.Mesh(new THREE.ConeGeometry(0.16, 1, 10).translate(0, 0.5, 0), flameMat(0xffa040, 0.8));
    this.flameReg.position.set(-0.24, 0.08, 0);
    this.flameMain = new THREE.Mesh(new THREE.ConeGeometry(0.3, 1, 12).translate(0, 0.5, 0), flameMat(0xffc060, 0.85));
    this.flameMain.position.set(0.24, 0.08, 0);
    burner.add(this.flamePilot, this.flameReg, this.flameMain);
    if (isPlayer) { this.burnerLight.position.set(0, -0.4, 0); burner.add(this.burnerLight); }
    // bouteilles de gaz et tuyaux vers le brûleur
    for (const sx of [-1, 1]) {
      for (const dz of [-0.17, 0.17]) {
        const bottle = mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.4, 12), sx < 0 ? M.copper : M.iron); bottle.position.set(sx * 2.45 + dz * 0.6, 0.72, 8.0 + dz); g.add(bottle);
        const capB = mesh(new THREE.SphereGeometry(0.16, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), M.brass, false); capB.position.set(sx * 2.45 + dz * 0.6, 1.42, 8.0 + dz); g.add(capB);
      }
      for (const y of [0.35, 1.1]) { const strap = mesh(new THREE.BoxGeometry(0.62, 0.05, 0.72), M.blackIron, false); strap.position.set(sx * 2.45, y, 8.0); g.add(strap); }
      // du col des bouteilles à la lisse haute, puis descente en col de cygne vers la rampe
      g.add(pipe([[sx * 2.45, 1.5, 8.0], [sx * 2.62, 2.0, 7.7], [sx * 2.8, 2.42, 6.9], [sx * 2.8, 2.54, 5], [sx * 2.8, 2.55, 1.2], [sx * 2.5, 2.75, 0.2], [sx * 1.5, 3.3, -0.55], [sx * 0.75, 3.74, -0.95], [sx * 0.24, 3.76, -1.0]], 0.024, M.copper, 90, 7));
      for (const z of [6, 4.4, 3, 1.4]) { const clip = mesh(new THREE.TorusGeometry(0.045, 0.012, 5, 10), M.brass, false); clip.position.set(sx * 2.8, 2.51, z); g.add(clip); }
    }
    this.rigging = new Rigging(g);

    /* ---------------- chaufferie ---------------- */
    const boilerBox = find((b) => near(b.c.z, 6.6) && near(b.h.x, 1.1))[0];
    const front = boilerBox.c.z - boilerBox.h.z; // face avant (côté pont)
    const firebox = mesh(worldBox(2.2, 2.3, 0.8, 2), M.blackIron); firebox.position.set(0, 1.15, front + 0.4); g.add(firebox);
    const shell = mesh(new THREE.CylinderGeometry(1.05, 1.05, boilerBox.h.z * 2 - 0.8, 20), M.iron); shell.rotation.x = Math.PI / 2; shell.position.set(0, 1.2, front + 0.8 + (boilerBox.h.z * 2 - 0.8) / 2); g.add(shell);
    for (let z = front + 1.1; z <= front + boilerBox.h.z * 2 - 0.2; z += 0.9) { const bnd = mesh(new THREE.TorusGeometry(1.07, 0.04, 6, 24), M.brass, false); bnd.position.set(0, 1.2, z); g.add(bnd); }
    boilerDetails(g, front, front + boilerBox.h.z * 2);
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
    g.add(mesh(new THREE.TubeGeometry(stackPath, 40, 0.3, 18, false), M.blackIron));
    const capS = mesh(new THREE.CylinderGeometry(0.42, 0.3, 0.35, 12, 1, true), M.copper); capS.rotation.x = Math.PI / 2; capS.position.set(0, 3.45, 11.55); g.add(capS);
    (capS.material as THREE.Material).side = THREE.DoubleSide;
    for (const t of [0.02, 0.45, 0.75, 0.98]) { const p = stackPath.getPointAt(t), d = stackPath.getTangentAt(t); const b = mesh(new THREE.TorusGeometry(0.315, 0.03, 7, 22), M.brass, false); b.position.copy(p); b.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d); g.add(b); }
    for (const sx of [-1, 1]) g.add(rod(new THREE.Vector3(sx * 0.27, 3.4, 9.9), new THREE.Vector3(sx * 1.35, 1.4, 9.9), 0.02, M.iron));
    // soupape de sûreté et sifflet
    const sv = mesh(new THREE.CylinderGeometry(0.1, 0.13, 0.45, 8), M.brass); sv.position.set(0.6, 2.45, 7.2); g.add(sv);
    const wh = mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.55, 8), M.brass); wh.position.set(-0.5, 2.55, 6.0); g.add(wh);
    const whistleDef = SHIP_CONTROLS.find((c) => c.kind === 'whistle')!;
    const cz = whistleDef.pos.z;
    g.add(pipe([[-0.5, 2.82, 6.0], [-0.25, 2.93, 4], [0.1, 2.96, 2.25], [0.4, 2.72, -2], [whistleDef.pos.x, SHIP.roofY - 0.12, -5.4], [whistleDef.pos.x, SHIP.roofY - 0.05, cz]], 0.008, M.hemp, 50, 4));

    // soute à charbon
    const bunker = find((b) => near(b.c.z, 3.2) && near(b.c.x, -2.3))[0];
    const bunkerWalls = new THREE.Group();
    for (const [dx, dz, w, d] of [[0, -bunker.h.z, bunker.h.x * 2, 0.06], [0, bunker.h.z, bunker.h.x * 2, 0.06], [-bunker.h.x, 0, 0.06, bunker.h.z * 2]] as const) {
      const wall = mesh(worldBox(w, bunker.h.y * 2 + 0.1, d, 1), M.darkWood); wall.position.set(dx, 0.05, dz); bunkerWalls.add(wall);
    }
    const lip = mesh(worldBox(0.06, bunker.h.y * 2 - 0.3, bunker.h.z * 2, 1), M.darkWood); lip.position.set(bunker.h.x, -0.15, 0); bunkerWalls.add(lip);
    const bunkerFloor = mesh(new THREE.BoxGeometry(bunker.h.x * 2, 0.08, bunker.h.z * 2), M.wood); bunkerFloor.position.y = -bunker.h.y + 0.04; bunkerWalls.add(bunkerFloor);
    bunkerWalls.position.copy(V(bunker.c)); g.add(bunkerWalls);
    this.coalPile = mesh(coalGeometry(bunker.h.x - 0.06, bunker.h.z - 0.06), M.coal); this.coalPile.position.set(bunker.c.x, bunker.c.y + 0.1, bunker.c.z); g.add(this.coalPile);
    this.controls.set('coalBunker', this.coalPile);
    const shovel = new THREE.Group();
    const shaft = mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.1, 6), M.wood); shaft.rotation.z = 0.35; shovel.add(shaft);
    const blade = mesh(new THREE.BoxGeometry(0.25, 0.02, 0.3), M.iron); blade.position.set(0.2, -0.55, 0); blade.rotation.z = 1.2; shovel.add(blade);
    shovel.position.set(bunker.c.x + bunker.h.x + 0.1, 0.6, bunker.c.z + bunker.h.z + 0.2); g.add(shovel);
    // alternateur
    const alt = find((b) => near(b.c.z, 3.2) && near(b.c.x, 2.35))[0];
    dynamo(g, alt);
    const altPipe = new THREE.CatmullRomCurve3([new THREE.Vector3(alt.c.x, 0.62, alt.c.z + 0.5), new THREE.Vector3(1.6, 1.8, 4.2), new THREE.Vector3(1.0, 2.0, 5.0)]);
    g.add(mesh(new THREE.TubeGeometry(altPipe, 10, 0.045, 6, false), M.copper, false));
    g.add(pipe([[alt.c.x + 0.4, 0.75, alt.c.z - 0.42], [3.05, 1.3, 2.4], [2.98, 2.2, 2.2], [2.84, 2.43, 1.6], [2.84, 2.43, -5.2], [2.2, 2.52, -6.2], [0.3, SHIP.roofY - 0.05, -7.4]], 0.014, M.blackIron, 70, 5));
    // réservoir d'eau sous la chaufferie (visuel) et machine
    const engine = find((b) => near(b.c.z, 9.4))[0];
    engineBlock(g, engine, SHIP_PROPS[0].y + 0.55);
    for (const sx of [-1, 1]) { const rd = mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.8, 10), M.iron); rd.position.set(sx * 0.95, 0.3, 0); this.piston.add(rd); }
    // volant d'inertie sur l'arbre
    {
      const w = this.flywheel;
      const tr = (o: THREE.Mesh) => { w.add(o); };
      tr(mesh(new THREE.TorusGeometry(0.62, 0.065, 8, 36).rotateY(Math.PI / 2), M.iron));
      tr(mesh(new THREE.TorusGeometry(0.62, 0.03, 6, 36).rotateY(Math.PI / 2).translate(0.06, 0, 0), M.brass, false));
      tr(mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.2, 14).rotateZ(Math.PI / 2), M.brass));
      for (let k = 0; k < 3; k++) tr(mesh(new THREE.BoxGeometry(0.05, 1.2, 0.07).rotateX((k * Math.PI) / 3), M.iron));
      bakeStatic(w);
      w.position.set(0, SHIP_PROPS[0].y + 0.55, engine.c.z); g.add(w);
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
      const { pod, prop } = buildPod(); pod.position.set(p.x, p.y, p.z); g.add(pod);
      this.props.push(prop); this.pods.push(pod);
    }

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
        const plate = new THREE.Mesh(new THREE.PlaneGeometry(pw, pw * 0.35), new THREE.MeshStandardMaterial({ map: plaque2Texture(c.label, c.hint), metalness: 0.12, roughness: 0.55 }));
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
      const board = mesh(new THREE.BoxGeometry(w, 0.36, 0.03), M.wood, false); board.position.set(b.x, b.y, b.z); board.rotation.y = b.yaw; g.add(board);
      const rimS = mesh(new THREE.BoxGeometry(w + 0.04, 0.4, 0.02), M.brass, false); rimS.position.set(b.x - b.n.x * 0.015, b.y, b.z - b.n.z * 0.015); rimS.rotation.y = b.yaw; g.add(rimS);
      for (const u of [-w / 2 + 0.03, w / 2 - 0.03]) {
        const leg = mesh(new THREE.BoxGeometry(0.03, b.y - 1.0, 0.03), M.blackIron, false);
        leg.position.set(b.x + b.a.x * u - b.n.x * 0.03, (b.y - 0.18 + 1.0) / 2, b.z + b.a.z * u - b.n.z * 0.03); leg.rotation.y = b.yaw; g.add(leg);
      }
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.08), new THREE.MeshStandardMaterial({ map: plaque2Texture(i === 0 ? 'BALLON' : 'ROUTE', i === 0 ? 'Température · gaz · lest' : 'Vitesse air · cap'), metalness: 0.12, roughness: 0.55 }));
      pl.position.set(b.x + b.n.x * 0.02, b.y + 0.24, b.z + b.n.z * 0.02); pl.rotation.y = b.yaw; g.add(pl);
    });
    // météo : baromètre et anémomètre (vent vrai), sur des platines aux deux bouts du tableau
    gauge('barometer', barometerTexture(), (_s, w) => w.weather.pressure, 970, 1040, FWD);
    gauge('windGauge', dialTexture('Vent', 0, 30, 5, { red: 18, unit: 'm/s' }), (s, w) => { const v = windAt(w, s.pos); return Math.hypot(v.x, v.z); }, 0, 30, FWD);
    for (const sx of [-1, 1]) {
      const plate = mesh(new THREE.BoxGeometry(0.3, 0.42, 0.03), M.wood, false); plate.position.set(sx * 1.38, 1.22, -8.375); g.add(plate);
      const rimB = mesh(new THREE.BoxGeometry(0.33, 0.45, 0.02), M.brass, false); rimB.position.set(sx * 1.38, 1.22, -8.39); g.add(rimB);
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.09), new THREE.MeshStandardMaterial({ map: plaque2Texture(sx < 0 ? 'BAROMÈTRE' : 'ANÉMOMÈTRE', sx < 0 ? 'Baisse = mauvais temps' : 'Vent vrai à bord'), metalness: 0.12, roughness: 0.55 }));
      pl.position.set(sx * 1.38, 1.07, -8.355); g.add(pl);
    }
    // fanion de proue : indique le vent apparent
    const mast = mesh(new THREE.CylinderGeometry(0.025, 0.035, 2.2, 6), M.blackIron, false); mast.position.set(0, 1.1, -10.05); g.add(mast);
    const ball = mesh(new THREE.SphereGeometry(0.06, 8, 6), M.brass, false); ball.position.set(0, 2.23, -10.05); g.add(ball);
    const pen = new THREE.Shape(); pen.moveTo(0, 0.18); pen.lineTo(0, -0.18); pen.lineTo(0.95, 0); pen.closePath();
    const penGeo = new THREE.ShapeGeometry(pen); penGeo.rotateY(-Math.PI / 2);
    this.pennant = new THREE.Mesh(penGeo, new THREE.MeshStandardMaterial({ color: 0x8a2018, side: THREE.DoubleSide, roughness: 0.9 }));
    this.pennant.position.set(0, 2.05, -10.05); g.add(this.pennant);
    const smallPlate = (text: string, hint: string, x: number, y: number, z: number, facing: number, w = 0.3) => {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.33), new THREE.MeshStandardMaterial({ map: plaque2Texture(text, hint), metalness: 0.12, roughness: 0.55 }));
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
      const bp = mesh(new THREE.BoxGeometry(0.04, 0.5, 0.34), M.wood, false); bp.position.set(-1.5, 1.05, 3.2); g.add(bp);
      const post = mesh(new THREE.BoxGeometry(0.04, 0.3, 0.06), M.wood, false); post.position.set(-1.5, 0.82, 3.2); g.add(post);
    }
    gauge('bunkerLevel', dialTexture('Soute', 0, SHIP.caps.coal, 75, { unit: 'kg' }), (s) => s.tanks.coal, 0, SHIP.caps.coal, SIDE_L, 0.12);
    {
      // tableau électrique contre le bordé, derrière l'alternateur (la vanne reste dégagée)
      const board = mesh(new THREE.BoxGeometry(0.04, 0.62, 1.3), M.wood, false); board.position.set(2.9, 1.55, 3.2); g.add(board);
      const rimE = mesh(new THREE.BoxGeometry(0.02, 0.65, 1.33), M.brass, false); rimE.position.set(2.92, 1.55, 3.2); g.add(rimE);
    }
    gauge('ammeter', dialTexture('Ampèremètre', -6, 12, 3, { unit: '+ charge · − décharge' }), (s) => ((s.electric.gen ?? 0) - (s.electric.drain ?? 0)) * 1000, -6, 12, SIDE_R, 0.12);
    gauge('batteryEng', dialTexture('Accus', 0, 100, 25, { unit: '%' }), (s) => s.electric.charge * 100, 0, 100, SIDE_R, 0.12);
    smallPlate('PRODUCTION', '+ = les accus se chargent', 2.875, 1.4, 2.78, SIDE_R, 0.26);
    smallPlate('ACCUS', 'Réserve électrique', 2.875, 1.4, 3.62, SIDE_R, 0.26);
    {
      // tableau « état du navire » sur le pavois bâbord : l'usure se lit d'un coup d'œil
      const sb = mesh(new THREE.BoxGeometry(0.05, 0.62, 2.0), M.wood, false); sb.position.set(-3.16, 1.48, 5.9); g.add(sb);
      const sr = mesh(new THREE.BoxGeometry(0.02, 0.65, 2.03), M.brass, false); sr.position.set(-3.18, 1.48, 5.9); g.add(sr);
      for (const z of [5.0, 6.8]) { const leg = mesh(new THREE.BoxGeometry(0.06, 1.2, 0.06), M.wood, false); leg.position.set(-3.16, 0.6, z); g.add(leg); }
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
    const wgPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.1), new THREE.MeshStandardMaterial({ map: plaque2Texture('EAU', 'Niveau chaudière'), metalness: 0.12 }));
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
    dyn(this.flywheel);
    [this.pennant, this.piston, this.coalPile, this.coalBed, this.waterLevel, this.furnaceDoor, this.chestLid, this.headingCard, this.envelope, burner, this.clockHands?.h, this.clockHands?.m].forEach(dyn);
    regrain(g, M.wood);
    this.details = bakeStatic(g);
    for (const o of this.controls.values()) this.details.push(o);
    for (const n of this.needles) this.details.push(n.obj);
    this.details.push(this.flywheel, this.piston, this.coalPile, this.coalBed, this.waterLevel, this.headingCard);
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
    this.flywheel.rotation.x += s.engine.rpm * dtReal * 9;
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
    this.rigging.update(this.envelope);
    // électricité
    if (Math.random() < dtReal * 8) this.flicker = s.electric.charge < 0.15 ? 0.4 + Math.random() * 0.6 : 1;
    const elec = s.electric.lit ? Math.min(1, s.electric.charge * 6) * this.flicker : 0;
    this.bulbMat.emissiveIntensity = elec * 3;
    this.portholeMat.emissiveIntensity = elec * 1.4;
    this.navRed.emissiveIntensity = elec * 3;
    this.navGreen.emissiveIntensity = elec * 3;
    if (this.isPlayer) {
      // une seule lumière de cabine : dans les quartiers ou au poste, selon où se trouve la caméra
      let below = false;
      if (camWorld) below = this.group.worldToLocal(camWorld.clone()).y < -0.4;
      this.cabinLight.position.set(0, below ? -0.75 : SHIP.roofY - 0.3, below ? -3.2 : -7.4);
      this.cabinLight.intensity = elec * (below ? 4.5 : 2.5);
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
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) / 6, uv.getX(i) / 2.6);
  return geo;
}

function railing(b: BoxDef): THREE.Object3D {
  const M = shipMats();
  const g = new THREE.Group();
  const len = b.h.z * 2;
  const top = mesh(new THREE.BoxGeometry(0.11, 0.055, len + 0.05), M.wood, false); top.position.y = SHIP.railHeight; g.add(top);
  const under = mesh(new THREE.BoxGeometry(0.05, 0.03, len), M.brass, false); under.position.y = SHIP.railHeight - 0.04; g.add(under);
  for (const y of [0.36, 0.72]) { const bar = mesh(new THREE.CylinderGeometry(0.014, 0.014, len, 6).rotateX(Math.PI / 2), M.brass, false); bar.position.y = y; g.add(bar); }
  const n = Math.max(1, Math.round(len / 1.3));
  for (let i = 0; i <= n; i++) {
    const z = -len / 2 + (i / n) * len, end = i === 0 || i === n;
    const add = (geo: THREE.BufferGeometry, y: number) => { const o = mesh(geo, M.brass, false); o.position.set(0, y, z); g.add(o); };
    add(new THREE.CylinderGeometry(end ? 0.032 : 0.024, end ? 0.036 : 0.028, SHIP.railHeight - 0.04, 8), (SHIP.railHeight - 0.04) / 2);
    add(new THREE.CylinderGeometry(0.055, 0.065, 0.03, 8), 0.015);
    add(new THREE.SphereGeometry(0.036, 7, 5), 0.72);
    if (end) add(new THREE.SphereGeometry(0.06, 10, 7), SHIP.railHeight + 0.045);
  }
  g.position.set(b.c.x, 0, b.c.z);
  g.rotation.y = b.yaw ?? 0;
  return g;
}

/* ------------------------------------------------------------------ */
/* Modèles des commandes (tous posés sur un support, rien dans le vide) */
/* ------------------------------------------------------------------ */

function valveWheel(color: number, wallMount: boolean): THREE.Object3D {
  const M = shipMats();
  const g = new THREE.Group();
  const spin = new THREE.Group();
  const ring = mesh(new THREE.TorusGeometry(0.12, 0.02, 6, 18), new THREE.MeshStandardMaterial({ color, metalness: 0.15, roughness: 0.4 }), false);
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
  const M = shipMats();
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
  const M = shipMats();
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
  const M = shipMats();
  const g = new THREE.Group();
  const moving = new THREE.Group();
  const cord = mesh(new THREE.CylinderGeometry(0.008, 0.008, SHIP.roofY - 2.05, 4), M.wood, false); cord.position.y = (SHIP.roofY - 2.05) / 2; moving.add(cord);
  const handle = mesh(new THREE.TorusGeometry(0.05, 0.012, 6, 12), M.wood, false); moving.add(handle);
  g.add(moving);
  g.userData.moving = moving;
  return g;
}

function helmWheel(): THREE.Object3D {
  const M = shipMats();
  const g = new THREE.Group();
  const spin = new THREE.Group();
  { // jante : le fil suit le cercle
    const rim = new THREE.TorusGeometry(0.32, 0.03, 10, 48), uv = rim.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i) * 2);
    spin.add(mesh(rim, M.wood, false));
  }
  for (let k = 0; k < 8; k++) {
    const sp = mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.82, 6), M.wood, false);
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

/* ------------------------------------------------------------------ */
/* Chaufferie : pièces détaillées                                      */
/* ------------------------------------------------------------------ */

const rivet = (g: THREE.Group, x: number, y: number, z: number, mat: THREE.Material, r = 0.018) => { const o = mesh(new THREE.SphereGeometry(r, 5, 4), mat, false); o.position.set(x, y, z); g.add(o); };

/** Façade du foyer (cornières, rivets, cadre de porte, cendrier), virole rivetée, dôme de vapeur, fond bombé. */
function boilerDetails(g: THREE.Group, front: number, back: number) {
  const M = shipMats();
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material) => { const o = mesh(new THREE.BoxGeometry(w, h, d), m, false); o.position.set(x, y, z); g.add(o); };
  for (const sx of [-1, 1]) {
    box(0.09, 2.3, 0.05, sx * 1.07, 1.15, front, M.iron); box(0.05, 2.3, 0.09, sx * 1.1, 1.15, front + 0.03, M.iron);
    for (let y = 0.12; y < 2.3; y += 0.2) rivet(g, sx * 1.07, y, front - 0.03, M.brass);
  }
  box(2.24, 0.09, 0.05, 0, 2.27, front, M.iron); box(2.24, 0.09, 0.05, 0, 0.05, front, M.iron);
  for (let x = -0.85; x <= 0.86; x += 0.243) { rivet(g, x, 2.27, front - 0.03, M.brass); rivet(g, x, 0.05, front - 0.03, M.brass); }
  box(2.3, 0.05, 0.9, 0, 2.325, front + 0.4, M.iron);
  // porte du foyer : cadre et gonds ; cendrier dessous
  for (const sx of [-1, 1]) box(0.05, 0.62, 0.035, sx * 0.375, 0.75, front - 0.01, M.iron);
  for (const y of [0.45, 1.05]) box(0.8, 0.05, 0.035, 0, y, front - 0.01, M.iron);
  for (const y of [0.6, 0.9]) box(0.05, 0.08, 0.07, 0.36, y, front - 0.03, M.brass);
  box(0.62, 0.16, 0.03, 0, 0.25, front - 0.01, M.iron);
  for (let k = -2; k <= 2; k++) box(0.06, 0.1, 0.012, k * 0.105, 0.25, front - 0.028, M.webbing);
  // virole : couture longitudinale et rivets de part et d'autre des cerclages
  for (let z = front + 1.0; z < back - 0.1; z += 0.9) for (const dz of [0, 0.2]) for (let k = 0; k <= 10; k++) { const a = (k / 10) * Math.PI; rivet(g, Math.cos(a) * 1.055, 1.2 + Math.sin(a) * 1.055, z + dz, M.iron, 0.02); }
  // fond arrière bombé avec trappe de visite
  const end = mesh(new THREE.SphereGeometry(1.05, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), M.iron); end.scale.z = 0.2; end.position.set(0, 1.2, back); g.add(end);
  // dôme de vapeur et raccords
  const dome = mesh(new THREE.SphereGeometry(0.3, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), M.brass); dome.position.set(0, 2.42, 6.6); g.add(dome);
  const seat = mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.26, 20), M.brass); seat.position.set(0, 2.3, 6.6); g.add(seat);
  for (const [x, z] of [[0.6, 7.2], [-0.5, 6.0]]) { const fl = mesh(new THREE.CylinderGeometry(0.16, 0.17, 0.06, 14), M.iron, false); fl.position.set(x, 1.2 + Math.sqrt(1.05 ** 2 - x * x) + 0.02, z); g.add(fl); }
  // levier et poids de la soupape de sûreté, cloche du sifflet
  g.add(rod(new THREE.Vector3(0.6, 2.7, 7.2), new THREE.Vector3(1.0, 2.68, 7.2), 0.012, M.iron)); const wt = mesh(new THREE.SphereGeometry(0.05, 10, 8), M.blackIron, false); wt.position.set(0.98, 2.63, 7.2); g.add(wt);
  const bell = mesh(new THREE.SphereGeometry(0.1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), M.brass, false); bell.position.set(-0.5, 2.84, 6.0); g.add(bell);
  // pieds de calage
  for (const z of [front + 1.3, back - 0.5]) for (const sx of [-1, 1]) box(0.2, 0.5, 0.18, sx * 0.72, 0.25, z, M.blackIron);
}

/** Dynamo : carter cylindrique à ailettes sur berceau, paliers et balais. */
function dynamo(g: THREE.Group, b: BoxDef) {
  const M = shipMats(), { x, z } = b.c;
  const cyl = (r: number, l: number, dz: number, m: THREE.Material, y = 0.52) => { const o = mesh(new THREE.CylinderGeometry(r, r, l, 22).rotateX(Math.PI / 2), m); o.position.set(x, y, z + dz); g.add(o); };
  const cradle = mesh(new THREE.BoxGeometry(b.h.x * 2 - 0.1, 0.2, b.h.z * 2), M.blackIron); cradle.position.set(x, 0.1, z); g.add(cradle);
  cyl(0.38, 0.62, 0, M.iron);
  for (let k = -3; k <= 3; k++) cyl(0.405, 0.03, k * 0.085, M.copper);
  for (const s of [-1, 1]) { cyl(0.33, 0.1, s * 0.36, M.brass); cyl(0.12, 0.12, s * 0.45, M.blackIron); for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; rivet(g, x + Math.cos(a) * 0.26, 0.52 + Math.sin(a) * 0.26, z + s * 0.415, M.blackIron, 0.022); } }
  const box = mesh(new THREE.BoxGeometry(0.16, 0.12, 0.24), M.blackIron); box.position.set(x, 0.92, z); g.add(box);
  // support de la plaque
  const pl = mesh(new THREE.BoxGeometry(0.03, 0.32, 0.5), M.wood, false); pl.position.set(x - 0.545, 0.38, z); g.add(pl);
}

/** Machine : deux bâtis, vilebrequin, cylindres calorifugés à brides, tiroirs. */
function engineBlock(g: THREE.Group, e: BoxDef, shaftY: number) {
  const M = shipMats(), z = e.c.z, top = e.c.y + e.h.y;
  const put = (geo: THREE.BufferGeometry, x: number, y: number, dz: number, m: THREE.Material, sh = true) => { const o = mesh(geo, m, sh); o.position.set(x, y, z + dz); g.add(o); };
  put(new THREE.BoxGeometry(e.h.x * 2, 0.26, e.h.z * 2), 0, 0.13, 0, M.blackIron);
  put(new THREE.CylinderGeometry(0.07, 0.07, e.h.x * 2 + 0.05, 12).rotateZ(Math.PI / 2), 0, shaftY, 0, M.iron);
  for (const s of [-1, 1]) {
    put(new THREE.BoxGeometry(1.0, top - 0.26, e.h.z * 1.7), s * 0.95, (top + 0.26) / 2, 0, M.iron);
    put(new THREE.BoxGeometry(1.08, 0.06, e.h.z * 1.85), s * 0.95, top, 0, M.brass, false);
    // trappes de visite boulonnées sur les deux faces
    for (const f of [-1, 1]) {
      put(new THREE.CylinderGeometry(0.27, 0.27, 0.04, 20).rotateX(Math.PI / 2), s * 0.95, 0.82, f * (e.h.z * 0.85 + 0.01), M.blackIron, false);
      for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; rivet(g, s * 0.95 + Math.cos(a) * 0.22, 0.82 + Math.sin(a) * 0.22, z + f * (e.h.z * 0.85 + 0.035), M.brass, 0.02); }
    }
    put(new THREE.CylinderGeometry(0.27, 0.27, 0.74, 24), s * 0.95, top + 0.4, 0, M.brass);
    for (const y of [0.05, 0.4, 0.77]) put(new THREE.CylinderGeometry(0.32, 0.32, 0.05, 24), s * 0.95, top + y, 0, M.iron, false);
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; rivet(g, s * 0.95 + Math.cos(a) * 0.285, top + 0.81, z + Math.sin(a) * 0.285, M.brass, 0.022); }
    put(new THREE.CylinderGeometry(0.09, 0.12, 0.1, 12), s * 0.95, top + 0.84, 0, M.brass, false);
    put(new THREE.BoxGeometry(0.22, 0.5, 0.2), s * 0.95, top + 0.38, -0.36, M.blackIron);
    g.add(rod(new THREE.Vector3(s * 0.95, top + 0.62, z - 0.36), new THREE.Vector3(s * 0.7, top + 0.05, z - 0.42), 0.04, M.copper));
  }
}

/** Tas de charbon : dôme irrégulier et gaillettes, contenu dans les parois de la soute. */
function coalGeometry(hx: number, hz: number): THREE.BufferGeometry {
  const rnd = (k: number) => { const v = Math.sin(k * 127.1) * 43758.5453; return v - Math.floor(v); };
  const top = new THREE.PlaneGeometry(hx * 2, hz * 2, 10, 8).rotateX(-Math.PI / 2);
  const p = top.attributes.position;
  const H = (x: number, z: number) => 0.62 * (1 - 0.55 * ((x / hx) ** 2 + (z / hz) ** 2) / 2);
  for (let i = 0; i < p.count; i++) p.setY(i, H(p.getX(i), p.getZ(i)) + (rnd(i) - 0.5) * 0.07);
  const geos: THREE.BufferGeometry[] = [top];
  for (let i = 0; i < 60; i++) {
    const s = 0.05 + rnd(i + 200) * 0.055, x = (rnd(i + 300) * 2 - 1) * (hx - s), z = (rnd(i + 400) * 2 - 1) * (hz - s);
    geos.push(new THREE.DodecahedronGeometry(s, 0).rotateX(rnd(i + 500) * 3).rotateY(rnd(i + 600) * 6).translate(x, H(x, z) + s * 0.3, z));
  }
  const m = merge(geos).toNonIndexed(); m.computeVertexNormals(); return m;
}
