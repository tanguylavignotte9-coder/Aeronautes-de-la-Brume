import * as THREE from 'three';
import type { ShipState, WorldState } from '../../shared/sim/state';
import { SHIP, SHIP_COLLIDERS, SHIP_CONTROLS, SHIP_GAUGES, SHIP_PROPS, type ShipControlKind } from '../../shared/sim/shipLayout';
import { mats } from './materials';
import { worldBox, mesh, merge } from './geo';
import { dialTexture, compassTexture, clockTexture, plaqueTexture, textCanvas } from './textures';

const V = (p: { x: number; y: number; z: number }) => new THREE.Vector3(p.x, p.y, p.z);

interface Needle { obj: THREE.Object3D; get: (s: ShipState, w: WorldState) => number; min: number; max: number; start: number; sweep: number; value: number }

/** Maillage complet d'un dirigeable, construit depuis le plan partagé. */
export class ShipView {
  readonly group = new THREE.Group();
  readonly controls = new Map<ShipControlKind, THREE.Object3D>();
  private controlAnim: { kind: ShipControlKind; obj: THREE.Object3D; base: THREE.Euler }[] = [];
  private needles: Needle[] = [];
  private props: THREE.Object3D[] = [];
  private rudder = new THREE.Group();
  private coalPile: THREE.Mesh;
  private waterLevel: THREE.Mesh;
  private fireLight = new THREE.PointLight(0xff7a30, 0, 9, 1.6);
  private fireGlow: THREE.MeshBasicMaterial;
  private furnaceDoor = new THREE.Group();
  private lanternLight = new THREE.PointLight(0xffc070, 0, 22, 1.4);
  private lanternBulb: THREE.MeshStandardMaterial;
  private envelope: THREE.Mesh;
  private compassCard: THREE.Object3D;
  private clockHands: { h: THREE.Object3D; m: THREE.Object3D } | null = null;
  private piston = new THREE.Group();
  private details: THREE.Object3D[] = [];
  private detailOn = true;
  ledger: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; last: string } | null = null;
  /** Points d'émission (repère local) pour les particules et le son. */
  readonly chimneyTop = new THREE.Vector3(0, 5.6, 10.6);
  readonly safetyValve = new THREE.Vector3(0, 2.7, 9.5);
  readonly whistlePos = new THREE.Vector3(0.35, 3.0, 6.2);

  constructor(readonly id: string, name: string, isPlayer: boolean) {
    const M = mats();
    const g = this.group;
    // pont et coque
    const deck = mesh(worldBox(SHIP.halfWidth * 2, SHIP.deckThickness, SHIP.halfLength * 2, 2), M.deck);
    deck.position.y = -SHIP.deckThickness / 2;
    g.add(deck);
    const hullShape = new THREE.Shape();
    hullShape.moveTo(-SHIP.halfWidth, 0); hullShape.lineTo(SHIP.halfWidth, 0); hullShape.quadraticCurveTo(SHIP.halfWidth * 0.8, -1.8, 0, -2.0); hullShape.quadraticCurveTo(-SHIP.halfWidth * 0.8, -1.8, -SHIP.halfWidth, 0);
    const hullGeo = new THREE.ExtrudeGeometry(hullShape, { depth: SHIP.halfLength * 2 - 1, bevelEnabled: true, bevelSize: 0.5, bevelThickness: 0.5, bevelSegments: 2 });
    hullGeo.translate(0, -0.3, -SHIP.halfLength + 0.5);
    g.add(mesh(hullGeo, M.darkWood));
    // bastingages (rendu des colliders minces)
    for (const b of SHIP_COLLIDERS.slice(1, 7)) {
      const rail = mesh(new THREE.BoxGeometry(b.h.x * 2 + 0.04, 0.08, b.h.z * 2 + 0.04), M.brass, false);
      rail.position.set(b.c.x, SHIP.railHeight, b.c.z);
      g.add(rail);
      const n = Math.max(1, Math.round(Math.max(b.h.x, b.h.z) * 2 / 1.5));
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const post = mesh(new THREE.CylinderGeometry(0.035, 0.035, SHIP.railHeight, 6), M.brass, false);
        post.position.set(b.c.x - b.h.x + t * b.h.x * 2, SHIP.railHeight / 2, b.c.z - b.h.z + t * b.h.z * 2);
        g.add(post);
      }
    }
    // passerelle de commandement : murets, montants, toit, cloison
    const cabin = new THREE.Group();
    for (const sx of [-1, 1]) {
      const wall = mesh(worldBox(0.1, 1.0, 6, 1), M.darkWood); wall.position.set(sx * (SHIP.halfWidth - 0.05), 0.5, -9); cabin.add(wall);
      for (const z of [-11.9, -9, -6.1]) { const p = mesh(new THREE.BoxGeometry(0.12, 2.6, 0.12), M.darkWood); p.position.set(sx * (SHIP.halfWidth - 0.06), 1.3, z); cabin.add(p); }
    }
    const front = mesh(worldBox(SHIP.halfWidth * 2, 1.0, 0.1, 1), M.darkWood); front.position.set(0, 0.5, -11.95); cabin.add(front);
    for (const x of [-2.3, 0, 2.3]) { const p = mesh(new THREE.BoxGeometry(0.1, 1.6, 0.1), M.darkWood); p.position.set(x, 1.8, -11.95); cabin.add(p); }
    const glassFront = new THREE.Mesh(new THREE.PlaneGeometry(SHIP.halfWidth * 2, 1.6), M.glass); glassFront.position.set(0, 1.8, -11.95); cabin.add(glassFront);
    const roof = mesh(worldBox(SHIP.halfWidth * 2 + 0.3, 0.1, 6.3, 2), M.copper); roof.position.set(0, 2.65, -9); cabin.add(roof);
    for (const b of SHIP_COLLIDERS.slice(7, 10)) { const w = mesh(worldBox(b.h.x * 2, b.h.y * 2, b.h.z * 2, 2), M.darkWood); w.position.copy(V(b.c)); cabin.add(w); }
    g.add(cabin);
    // pupitre
    const console_ = mesh(worldBox(6, 1.0, 0.7, 1), M.darkWood); console_.position.set(0, 0.5, -11.3); g.add(console_);
    const consoleTop = mesh(new THREE.BoxGeometry(6.1, 0.06, 0.8), M.brass); consoleTop.position.set(0, 1.02, -11.3); g.add(consoleTop);
    const panel = mesh(new THREE.BoxGeometry(5.6, 0.7, 0.08), M.darkWood); panel.position.set(0, 1.45, -11.62); panel.rotation.x = -0.15; g.add(panel);
    // couchette
    const bunk = mesh(new THREE.BoxGeometry(2.0, 0.6, 0.9), M.darkWood); bunk.position.set(-2.4, 0.3, -6.55); g.add(bunk);
    const mattress = mesh(new THREE.BoxGeometry(1.9, 0.15, 0.8), M.cloth); mattress.position.set(-2.4, 0.66, -6.55); g.add(mattress);
    this.controls.set('bunk', mattress);
    // bureau + livre de bord
    const desk = mesh(new THREE.BoxGeometry(1.4, 0.8, 0.7), M.darkWood); desk.position.set(2.6, 0.4, -6.45); g.add(desk);
    const book = new THREE.Group();
    const cover = mesh(new THREE.BoxGeometry(0.75, 0.04, 0.5), new THREE.MeshStandardMaterial({ color: 0x5a1f14, roughness: 0.8 })); book.add(cover);
    if (isPlayer) {
      const tc = textCanvas(512, 340);
      const page = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.48), new THREE.MeshStandardMaterial({ map: tc.texture, roughness: 0.95 }));
      page.rotation.x = -Math.PI / 2; page.position.y = 0.025;
      book.add(page);
      this.ledger = { ctx: tc.ctx, tex: tc.texture, last: '' };
    }
    book.position.set(2.6, 0.83, -6.45); book.rotation.y = Math.PI;
    book.rotation.x = 0; g.add(book);
    this.controls.set('ledger', book);
    // manuel affiché
    const manual = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.3), new THREE.MeshStandardMaterial({ map: manualTexture(), roughness: 0.95 }));
    manual.position.set(-1.9, 1.55, -6.07); manual.rotation.y = Math.PI;
    if (isPlayer) g.add(manual);

    // ballon
    const env = new THREE.SphereGeometry(1, 40, 20);
    env.scale(SHIP.envelope.radius, SHIP.envelope.radius * 0.95, SHIP.envelope.halfLength);
    this.envelope = mesh(env, M.envelope);
    this.envelope.position.set(0, SHIP.envelope.y, SHIP.envelope.z);
    g.add(this.envelope);
    // nom sur le ballon
    for (const sx of [-1, 1]) {
      const nameTex = plaqueTexture(name.toUpperCase(), 'rgba(0,0,0,0)', '#3a1d10');
      const label = new THREE.Mesh(new THREE.PlaneGeometry(10, 2.5), new THREE.MeshStandardMaterial({ map: nameTex, transparent: true, roughness: 1 }));
      label.position.set(sx * (SHIP.envelope.radius + 0.05), SHIP.envelope.y + 1, 0);
      label.rotation.y = sx * Math.PI / 2;
      g.add(label);
    }
    // cerclages du ballon
    for (let z = -16; z <= 16; z += 8) {
      const t = z / SHIP.envelope.halfLength;
      const r = SHIP.envelope.radius * Math.sqrt(1 - t * t) + 0.05;
      const ring = mesh(new THREE.TorusGeometry(r, 0.06, 6, 40), M.brass, false);
      ring.position.set(0, SHIP.envelope.y, z); ring.scale.y = 0.95;
      g.add(ring);
    }
    // gréement
    const pts: number[] = [];
    for (let z = -10; z <= 10; z += 4) for (const sx of [-1, 1]) {
      const t = z / SHIP.envelope.halfLength;
      const r = SHIP.envelope.radius * Math.sqrt(1 - t * t);
      pts.push(sx * SHIP.halfWidth, SHIP.railHeight, z, sx * r * 0.8, SHIP.envelope.y - r * 0.6, z * 1.1);
    }
    const rig = new THREE.BufferGeometry(); rig.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    g.add(new THREE.LineSegments(rig, M.rope));
    // dérive et gouvernail
    const fin = mesh(new THREE.BoxGeometry(0.15, 6, 4), M.envelope); fin.position.set(0, SHIP.envelope.y + 3.5, 18); g.add(fin);
    const finH = mesh(new THREE.BoxGeometry(9, 0.15, 3.5), M.envelope); finH.position.set(0, SHIP.envelope.y, 18.5); g.add(finH);
    const rudderBlade = mesh(new THREE.BoxGeometry(0.12, 5, 2.4), M.copper); rudderBlade.position.set(0, 0, 1.2);
    this.rudder.add(rudderBlade); this.rudder.position.set(0, SHIP.envelope.y + 3, 20.2); g.add(this.rudder);

    // salle des machines
    const boiler = mesh(new THREE.CylinderGeometry(1.1, 1.1, 5.1, 20), M.iron); boiler.rotation.x = Math.PI / 2; boiler.position.set(0, 1.25, 8.2); g.add(boiler);
    const firebox = mesh(new THREE.BoxGeometry(2.3, 2.5, 0.4), M.blackIron); firebox.position.set(0, 1.25, 5.75); g.add(firebox);
    for (let z = 6.2; z <= 10.3; z += 1.3) { const band = mesh(new THREE.TorusGeometry(1.12, 0.05, 6, 24), M.brass, false); band.position.set(0, 1.25, z); g.add(band); }
    // porte du foyer
    this.fireGlow = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const mouth = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.45), this.fireGlow); mouth.position.set(0, 0.75, 5.54); mouth.rotation.y = Math.PI; g.add(mouth);
    const door = mesh(new THREE.BoxGeometry(0.66, 0.5, 0.05), M.blackIron); door.position.set(0.33, 0, 0);
    const handle = mesh(new THREE.BoxGeometry(0.06, 0.2, 0.06), M.brass); handle.position.set(0.58, 0, -0.06);
    this.furnaceDoor.add(door, handle); this.furnaceDoor.position.set(-0.33, 0.75, 5.5); g.add(this.furnaceDoor);
    this.controls.set('furnace', this.furnaceDoor);
    this.fireLight.position.set(0, 0.8, 5.0); if (isPlayer) g.add(this.fireLight);
    // cheminée
    const stack = mesh(new THREE.CylinderGeometry(0.35, 0.4, 4.0, 12), M.blackIron); stack.position.set(0, 4.3, 10.6); g.add(stack);
    const cap = mesh(new THREE.CylinderGeometry(0.55, 0.35, 0.4, 12), M.copper); cap.position.set(0, 6.3 - 0.5, 10.6); g.add(cap);
    // soupape & sifflet
    const sv = mesh(new THREE.CylinderGeometry(0.12, 0.15, 0.5, 8), M.brass); sv.position.set(0, 2.55, 9.5); g.add(sv);
    const wh = mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.6, 8), M.brass); wh.position.set(0.35, 2.7, 6.2); g.add(wh);
    const cord = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0.35, 2.45, 6.2), new THREE.Vector3(0.45, 2.4, -6.0), new THREE.Vector3(0.45, 2.2, -9.9)]);
    g.add(new THREE.Line(cord, M.rope));
    // soute à charbon
    const bunker = mesh(worldBox(1.7, 1.1, 1.6, 1), M.darkWood); bunker.position.set(-2.3, 0.55, 5.2); g.add(bunker);
    this.coalPile = mesh(new THREE.SphereGeometry(0.75, 10, 6), M.coal); this.coalPile.position.set(-2.3, 1.05, 5.2); g.add(this.coalPile);
    this.controls.set('coalBunker', this.coalPile);
    const shovel = new THREE.Group();
    const shaft = mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.1, 6), M.darkWood); shaft.rotation.z = 0.9; shovel.add(shaft);
    const blade = mesh(new THREE.BoxGeometry(0.25, 0.02, 0.3), M.iron); blade.position.set(0.45, -0.33, 0); shovel.add(blade);
    shovel.position.set(-1.35, 0.9, 5.6); g.add(shovel);
    // réservoir d'eau + compresseur + machine
    const tank = mesh(new THREE.CylinderGeometry(0.7, 0.7, 3.2, 16), M.copper); tank.rotation.x = Math.PI / 2; tank.position.set(2.5, 0.8, 8.5); g.add(tank);
    const comp = mesh(new THREE.BoxGeometry(1.2, 1.2, 2.0), M.iron); comp.position.set(-2.5, 0.6, 8.6); g.add(comp);
    const gasTank = mesh(new THREE.CylinderGeometry(0.4, 0.4, 2.0, 12), M.brass); gasTank.rotation.x = Math.PI / 2; gasTank.position.set(-2.5, 1.5, 8.9); g.add(gasTank);
    const engine = mesh(new THREE.BoxGeometry(3.2, 1.1, 1.1), M.blackIron); engine.position.set(0, 0.55, 11.3); g.add(engine);
    for (const sx of [-1, 1]) {
      const cyl = mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.9, 12), M.brass); cyl.position.set(sx * 0.9, 1.5, 11.3); g.add(cyl);
      const rod = mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.9, 6), M.iron); rod.position.set(sx * 0.9, 0.3, 0); this.piston.add(rod);
    }
    this.piston.position.set(0, 1.9, 11.3); g.add(this.piston);
    // arbres et hélices
    for (const p of SHIP_PROPS) {
      const strut = mesh(new THREE.BoxGeometry(Math.abs(p.x) - 1.5, 0.15, 0.3), M.iron); strut.position.set(p.x / 2 + Math.sign(p.x) * 0.75, p.y - 0.3, p.z); g.add(strut);
      const nacelle = mesh(new THREE.CylinderGeometry(0.35, 0.25, 1.4, 10), M.copper); nacelle.rotation.x = Math.PI / 2; nacelle.position.set(p.x, p.y, p.z - 0.3); g.add(nacelle);
      const prop = new THREE.Group();
      for (let k = 0; k < 4; k++) {
        const bladeP = mesh(new THREE.BoxGeometry(0.28, 1.6, 0.05), M.darkWood); bladeP.position.y = 0.8; bladeP.rotation.y = 0.4;
        const arm = new THREE.Group(); arm.add(bladeP); arm.rotation.z = (k * Math.PI) / 2; prop.add(arm);
      }
      prop.position.set(p.x, p.y, p.z + 0.5); g.add(prop); this.props.push(prop);
    }
    // fanal
    this.lanternBulb = new THREE.MeshStandardMaterial({ color: 0x7a6a40, emissive: 0xffc070, emissiveIntensity: 0 });
    const lant = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), this.lanternBulb); lant.position.set(0, 2.45, -11.6); g.add(lant);
    this.lanternLight.position.set(0, 2.3, -11.4); if (isPlayer) g.add(this.lanternLight);
    const switchObj = mesh(new THREE.BoxGeometry(0.08, 0.2, 0.1), M.brass); switchObj.position.copy(V(SHIP_CONTROLS.find((c) => c.kind === 'lantern')!.pos)); g.add(switchObj);
    this.controls.set('lantern', switchObj);

    // commandes du pupitre
    for (const c of SHIP_CONTROLS) {
      if (this.controls.has(c.kind)) continue;
      let obj: THREE.Object3D;
      switch (c.kind) {
        case 'helm': obj = helmWheel(); break;
        case 'throttle': case 'reverser': case 'mooring': case 'damper': obj = lever(c.kind === 'mooring' ? 0x8a2a1a : undefined); break;
        case 'whistle': obj = mesh(new THREE.SphereGeometry(0.06, 8, 6), M.darkWood); break;
        default: obj = valveWheel(c.kind === 'ventValve' ? 0xa02a1a : c.kind === 'gasValve' ? 0x2a6a3a : 0x8a6a2e);
      }
      obj.position.copy(V(c.pos));
      if (c.kind === 'helm') obj.rotation.x = -0.35;
      if (['damper', 'injector'].includes(c.kind)) obj.rotation.y = Math.PI;
      if (c.kind === 'compressor') obj.rotation.y = Math.PI / 2;
      g.add(obj);
      this.controls.set(c.kind, obj);
      this.controlAnim.push({ kind: c.kind, obj: (obj.userData.moving as THREE.Object3D) ?? obj, base: ((obj.userData.moving as THREE.Object3D) ?? obj).rotation.clone() });
      // plaque
      if (!['whistle', 'bunk', 'ledger', 'coalBunker', 'furnace'].includes(c.kind)) {
        const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.1), new THREE.MeshStandardMaterial({ map: plaqueTexture(c.label), metalness: 0.6, roughness: 0.4 }));
        const back = c.pos.z > 0;
        plate.position.set(c.pos.x, c.pos.y - (c.kind === 'helm' ? 0.75 : 0.2), c.pos.z + (back ? -0.02 : 0.25));
        if (c.kind === 'helm') plate.position.z = c.pos.z - 0.2;
        if (back) plate.rotation.y = Math.PI;
        if (c.kind === 'compressor') { plate.rotation.y = -Math.PI / 2; plate.position.set(c.pos.x - 0.01 + 0.62, c.pos.y - 0.25, c.pos.z); }
        if (c.kind === 'lantern') { plate.rotation.y = -Math.PI / 2; plate.position.set(c.pos.x - 0.05, c.pos.y - 0.2, c.pos.z); }
        g.add(plate);
      }
    }

    // instruments
    const gauge = (key: keyof typeof SHIP_GAUGES, tex: THREE.Texture, get: Needle['get'], min: number, max: number, facing: number, r = 0.16, start = Math.PI * 0.75, sweep = Math.PI * 1.5) => {
      const gg = new THREE.Group();
      const rim = mesh(new THREE.CylinderGeometry(r * 1.12, r * 1.12, 0.06, 24), M.brass, false); rim.rotation.x = Math.PI / 2; gg.add(rim);
      const face = new THREE.Mesh(new THREE.CircleGeometry(r, 32), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 })); face.position.z = 0.031; gg.add(face);
      const needle = new THREE.Group();
      const nm = new THREE.Mesh(new THREE.BoxGeometry(r * 0.06, r * 0.85, 0.01), new THREE.MeshStandardMaterial({ color: 0x1a0d08 })); nm.position.y = r * 0.42; needle.add(nm);
      needle.position.z = 0.04; gg.add(needle);
      gg.position.copy(V(SHIP_GAUGES[key])); gg.rotation.y = facing;
      if (facing === 0) gg.rotation.x = -0.15;
      g.add(gg);
      this.needles.push({ obj: needle, get, min, max, start, sweep, value: 0 });
    };
    const FWD = 0, AFT = Math.PI;
    gauge('altimeter', dialTexture('Altitude', 0, 300, 50, { unit: 'mètres' }), (s) => s.pos.y, 0, 300, FWD);
    gauge('airspeed', dialTexture('Vitesse', 0, 25, 5, { unit: 'm/s' }), (s) => s.airspeed, 0, 25, FWD);
    gauge('pressureRepeater', dialTexture('Pression', 0, 16, 2, { red: 12, unit: 'bar' }), (s) => s.boiler.pressure, 0, 16, FWD);
    gauge('gasGauge', dialTexture('Portance', -1000, 1000, 500, { unit: 'kg' }), (s) => s.lift - s.mass, -1000, 1000, FWD);
    gauge('ballastGauge', dialTexture('Lest', 0, 1200, 300, { unit: 'kg' }), (s) => s.tanks.ballast, 0, 1200, FWD);
    gauge('boilerPressure', dialTexture('Pression', 0, 16, 2, { red: 12, unit: 'bar' }), (s) => s.boiler.pressure, 0, 16, AFT, 0.2);
    gauge('fireTemp', dialTexture('Foyer', 0, 1400, 200, { unit: '°C' }), (s) => s.fire.temp, 0, 1400, AFT, 0.15);
    // compas horizontal
    const compass = new THREE.Group();
    const bowl = mesh(new THREE.CylinderGeometry(0.17, 0.13, 0.1, 20), M.brass, false); compass.add(bowl);
    this.compassCard = new THREE.Mesh(new THREE.CircleGeometry(0.15, 32), new THREE.MeshStandardMaterial({ map: compassTexture() }));
    this.compassCard.rotation.x = -Math.PI / 2; this.compassCard.position.y = 0.051;
    const cardHolder = new THREE.Group(); cardHolder.add(this.compassCard); compass.add(cardHolder);
    this.compassCard = cardHolder;
    compass.position.copy(V(SHIP_GAUGES.compass)); g.add(compass);
    // niveau d'eau
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.5, 8), M.glass); glass.position.copy(V(SHIP_GAUGES.waterGlass)); g.add(glass);
    this.waterLevel = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 8), M.water); this.waterLevel.position.copy(V(SHIP_GAUGES.waterGlass)); g.add(this.waterLevel);
    const wgPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.07), new THREE.MeshStandardMaterial({ map: plaqueTexture('EAU'), metalness: 0.6 })); wgPlate.position.copy(V(SHIP_GAUGES.waterGlass)).add(new THREE.Vector3(0, -0.32, 0.02)); wgPlate.rotation.y = Math.PI; g.add(wgPlate);
    // pendule
    if (isPlayer) {
      const clock = new THREE.Group();
      const face = new THREE.Mesh(new THREE.CircleGeometry(0.22, 32), new THREE.MeshStandardMaterial({ map: clockTexture() })); clock.add(face);
      const rim = mesh(new THREE.TorusGeometry(0.22, 0.02, 6, 24), M.brass, false); clock.add(rim);
      const hh = new THREE.Group(); const hm = mesh(new THREE.BoxGeometry(0.02, 0.12, 0.01), M.blackIron, false); hm.position.y = 0.06; hh.add(hm); hh.position.z = 0.01;
      const mm = new THREE.Group(); const mmm = mesh(new THREE.BoxGeometry(0.014, 0.18, 0.01), M.blackIron, false); mmm.position.y = 0.09; mm.add(mmm); mm.position.z = 0.015;
      clock.add(hh, mm);
      clock.position.copy(V(SHIP_GAUGES.clock)); clock.rotation.y = Math.PI;
      g.add(clock);
      this.clockHands = { h: hh, m: mm };
    }

    // objets animés : exclus de la fusion
    const dyn = (o: THREE.Object3D | null | undefined) => { if (o) o.userData.dynamic = true; };
    for (const o of this.controls.values()) dyn(o);
    for (const n of this.needles) dyn(n.obj);
    this.props.forEach(dyn);
    [this.rudder, this.piston, this.coalPile, this.waterLevel, this.furnaceDoor, this.compassCard, this.envelope, this.clockHands?.h, this.clockHands?.m].forEach(dyn);
    this.details = bakeStatic(g);
    for (const o of this.controls.values()) this.details.push(o);
    for (const n of this.needles) this.details.push(n.obj);
    this.details.push(this.piston, this.coalPile, this.waterLevel, this.furnaceDoor, this.compassCard);
    if (this.clockHands) this.details.push(this.clockHands.h, this.clockHands.m);
  }

  /** Niveau de détail : les petites pièces ne sont dessinées que de près. */
  setDetail(on: boolean) {
    if (on === this.detailOn) return;
    this.detailOn = on;
    for (const d of this.details) d.visible = on;
  }

  update(s: ShipState, w: WorldState, dtReal: number, pose: { x: number; y: number; z: number; yaw: number; pitch: number; roll: number }) {
    this.group.position.set(pose.x, pose.y, pose.z);
    this.group.rotation.set(pose.pitch, pose.yaw, pose.roll, 'YXZ');
    const c = s.controls;
    for (const p of this.props) p.rotation.z += s.engine.rpm * dtReal * 18;
    this.rudder.rotation.y = -c.rudder * 0.5;
    this.piston.position.y = 1.9 + Math.sin(s.engine.crank) * 0.15;
    this.piston.children.forEach((r, i) => (r.position.y = Math.sin(s.engine.crank + i * Math.PI) * 0.15));
    for (const a of this.controlAnim) {
      const o = a.obj;
      switch (a.kind) {
        case 'helm': o.rotation.z = -c.rudder * Math.PI * 1.5; break;
        case 'throttle': o.rotation.x = a.base.x + (c.throttle - 0.5) * 1.2; break;
        case 'reverser': o.rotation.x = a.base.x + c.reverser * 0.5; break;
        case 'mooring': o.rotation.x = a.base.x + (s.moored ? -0.5 : 0.5); break;
        case 'damper': o.rotation.x = a.base.x + (c.damper - 0.5) * 1.2; break;
        case 'gasValve': o.rotation.z = c.gasValve * Math.PI * 3; break;
        case 'ventValve': o.rotation.z = c.ventValve * Math.PI * 3; break;
        case 'ballastValve': o.rotation.z = c.ballastValve * Math.PI * 3; break;
        case 'injector': o.rotation.z = c.injector * Math.PI * 3; break;
        case 'compressor': o.rotation.z = c.compressor * Math.PI * 3; break;
        case 'whistle': o.position.y = 2.2 - (c.whistle > 0 ? 0.1 : 0); break;
      }
    }
    for (const n of this.needles) {
      const target = n.get(s, w);
      n.value += (target - n.value) * Math.min(1, dtReal * 4);
      const t = Math.max(-0.02, Math.min(1.02, (n.value - n.min) / (n.max - n.min)));
      n.obj.rotation.z = -(n.start + n.sweep * t) - Math.PI / 2;
    }
    this.compassCard.rotation.y = -s.yaw;
    const coalK = s.tanks.coal / SHIP.caps.coal;
    this.coalPile.scale.set(1, Math.max(0.05, coalK) * 0.7, 1);
    this.coalPile.visible = coalK > 0.005;
    const wk = Math.max(0.02, Math.min(1, s.boiler.water / SHIP.caps.boilerWater));
    this.waterLevel.scale.y = wk;
    this.waterLevel.position.y = SHIP_GAUGES.waterGlass.y - 0.25 + 0.25 * wk;
    const fireK = s.fire.lit ? Math.min(1, s.fire.temp / 1200) : Math.min(0.2, s.fire.temp / 2000);
    this.fireGlow.color.setRGB(fireK * 1.0, fireK * 0.45, fireK * 0.12);
    this.fireLight.intensity = fireK * (c.doorOpen ? 6 : 1.5) * (0.9 + Math.random() * 0.2);
    this.furnaceDoor.rotation.y = c.doorOpen ? -1.9 : 0;
    this.lanternLight.intensity = c.lantern ? 8 : 0;
    this.lanternBulb.emissiveIntensity = c.lantern ? 4 : 0;
    const gasK = Math.sqrt(Math.max(0.3, Math.min(1, s.gas.envelope / 11500)));
    this.envelope.scale.set(gasK, gasK, 1);
    if (this.clockHands) {
      const h = w.hours % 12, m = (w.hours % 1) * 60;
      this.clockHands.h.rotation.z = -(h / 12) * Math.PI * 2;
      this.clockHands.m.rotation.z = -(m / 60) * Math.PI * 2;
    }
  }
}

function valveWheel(color = 0x8a6a2e): THREE.Object3D {
  const M = mats();
  const g = new THREE.Group();
  const spin = new THREE.Group();
  const ring = mesh(new THREE.TorusGeometry(0.14, 0.022, 6, 18), new THREE.MeshStandardMaterial({ color, metalness: 0.6, roughness: 0.4 }), false);
  spin.add(ring);
  for (let k = 0; k < 3; k++) { const sp = mesh(new THREE.BoxGeometry(0.02, 0.28, 0.02), M.brass, false); sp.rotation.z = (k * Math.PI) / 3; spin.add(sp); }
  const stem = mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.2, 6), M.iron, false); stem.rotation.x = Math.PI / 2; stem.position.z = -0.1; g.add(stem);
  g.add(spin);
  g.userData.moving = spin;
  return g;
}

function lever(knobColor?: number): THREE.Object3D {
  const M = mats();
  const g = new THREE.Group();
  const base = mesh(new THREE.BoxGeometry(0.12, 0.06, 0.2), M.iron, false); base.position.y = -0.12; g.add(base);
  const arm = new THREE.Group();
  const rod = mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.32, 6), M.brass, false); rod.position.y = 0.06; arm.add(rod);
  const knob = mesh(new THREE.SphereGeometry(0.045, 8, 6), knobColor ? new THREE.MeshStandardMaterial({ color: knobColor, roughness: 0.5 }) : M.darkWood, false); knob.position.y = 0.22; arm.add(knob);
  arm.position.y = -0.12;
  g.add(arm);
  g.userData.moving = arm;
  return g;
}

function helmWheel(): THREE.Object3D {
  const M = mats();
  const g = new THREE.Group();
  const spin = new THREE.Group();
  spin.add(mesh(new THREE.TorusGeometry(0.42, 0.035, 8, 28), M.darkWood, false));
  for (let k = 0; k < 8; k++) {
    const sp = mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.05, 6), M.darkWood, false);
    sp.rotation.z = (k * Math.PI) / 8;
    spin.add(sp);
  }
  spin.add(mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 10).rotateX(Math.PI / 2), M.brass, false));
  const post = mesh(new THREE.BoxGeometry(0.18, 1.1, 0.18), M.darkWood); post.position.set(0, -0.6, 0.12);
  g.add(spin, post);
  g.userData.moving = spin;
  return g;
}

function manualTexture(): THREE.CanvasTexture {
  const { ctx: g, texture } = textCanvas(440, 520);
  g.fillStyle = '#e4d6b0'; g.fillRect(0, 0, 440, 520);
  g.fillStyle = '#2a1a0c'; g.textAlign = 'left';
  g.font = 'bold 24px Georgia'; g.fillText('Note du précédent capitaine', 20, 40);
  g.font = '17px Georgia';
  const lines = [
    '• Pelle : prendre à la soute, jeter au foyer (E).',
    '  Foyer éteint ? E avec du charbon dedans.',
    '• TIRAGE : plus d\'air = feu plus vif.',
    '• Garder la pression vers 8–11 bar.',
    '  Au-delà de 12 la soupape crache.',
    '• INJECTEUR : remplit la chaudière.',
    '  Surveillez le verre d\'eau !',
    '• RÉGULATEUR + MARCHE : hélices.',
    '• GAZ → BALLON : monter.',
    '  PURGE, ou COMPRESSEUR : descendre.',
    '• LEST : vidanger pour monter.',
    '• AMARRES : à l\'arrêt, près d\'un ponton.',
    '• Maintenez clic gauche / droit sur',
    '  une vanne, ou la molette.',
    '• Ne descendez JAMAIS dans la brume.',
    '',
    '  Bonne route. — A.',
  ];
  lines.forEach((l, i) => g.fillText(l, 20, 80 + i * 25));
  return texture;
}

/** Fusionne toutes les pièces fixes par matériau : quelques draw calls au lieu de centaines. */
function bakeStatic(root: THREE.Group): THREE.Object3D[] {
  root.updateMatrixWorld(true);
  const details: THREE.Object3D[] = [];
  const byMat = new Map<string, { mat: THREE.Material; small: boolean; geos: THREE.BufferGeometry[]; shadow: boolean }>();
  const victims: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material)) return;
    for (let a: THREE.Object3D | null = o; a && a !== root; a = a.parent) if (a.userData.dynamic) return;
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    const scale = new THREE.Vector3().setFromMatrixScale(m.matrixWorld);
    const small = m.geometry.boundingSphere!.radius * Math.max(scale.x, scale.y, scale.z) < 0.7;
    const key = m.material.uuid + (small ? ':s' : '');
    const entry = byMat.get(key) ?? { mat: m.material, small, geos: [], shadow: false };
    entry.geos.push(m.geometry.clone().applyMatrix4(m.matrixWorld));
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
