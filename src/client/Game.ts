import * as THREE from 'three';
import type { GameConnection } from '../shared/net/connection';
import type { PlayerInput } from '../shared/protocol';
import type { ShipState } from '../shared/sim/state';
import { PLAYER_EYE, FOG_TOP } from '../shared/constants';
import { SHIP_CARGO_SLOTS, CRATE_SIZE, SHIP_CONTROLS, SHIP, controlDef } from '../shared/sim/shipLayout';
import { localToWorld, worldToLocal } from '../shared/math';
import type { WorldState } from '../shared/sim/state';
import { windAt, rainAt, cloudAt, turbulenceAt, barometerReading } from '../shared/sim/weather';
import { WeatherView } from './render/WeatherView';
import { Environment } from './render/Environment';
import { TerrainView } from './render/TerrainView';
import { terrainHeight, CLOUD_BASE } from '../shared/sim/terrain';
import { CityView } from './render/CityView';
import { FacilityBoard } from './render/FacilityBoard';
import { ShipView } from './render/ShipView';
import { crateMesh, npcMesh } from './render/ActorsView';
import { Particles } from './render/Particles';
import { mats } from './render/materials';
import { Audio } from './audio/Audio';
import { Input } from './input/Input';
import { loadQuality, saveQuality, type QualitySettings } from './Settings';
import { PerfMonitor } from './debug/PerfMonitor';
import { demandFactor } from '../shared/sim/market';
import { GpuTimer } from './debug/GpuTimer';

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpAngle = (a: number, b: number, t: number) => {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
};

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(72, 1, 0.05, 12000);
  readonly input: Input;
  readonly audio = new Audio();
  private env: Environment;
  private city: CityView;
  private board: FacilityBoard;
  private ships = new Map<string, ShipView>();
  private crates = new Map<string, THREE.Object3D>();
  private npcs: { root: THREE.Object3D; legs: THREE.Object3D[]; phase: number }[] = [];
  private particles = new Particles();
  private lampLights: THREE.PointLight[] = [];
  private highlights = new Map<THREE.Object3D, THREE.Object3D[]>();
  private highlightMat = new THREE.MeshBasicMaterial({ color: 0xffc070, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false });
  private currentHighlight: THREE.Object3D | null = null;
  private slotGhost: THREE.Mesh;
  private shovel: THREE.Object3D;
  private lastCarry = 0;
  private lastEventTick = 0;
  private lastHour = -1;
  private bob = 0;
  private ledgerTimer = 0;
  private boardTimer = 0;
  private weather = new WeatherView();
  private wx = { rain: 0, shelter: 0, cloud: 0, gust: 0, wind: new THREE.Vector3() };
  private time = 0;
  private fadeEl = document.getElementById('fade')!;
  private crosshair = document.getElementById('crosshair');
  private dragTarget: string | null = null;
  readonly quality: QualitySettings = loadQuality();
  readonly perf: PerfMonitor;
  private gpu: GpuTimer;
  private lastFrameT = performance.now();

  constructor(private conn: GameConnection, canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.quality.antialias, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.input = new Input(canvas);
    this.env = new Environment(this.scene);
    this.city = new CityView(conn.def);
    this.scene.add(new TerrainView(conn.def.terrain).mesh);
    this.board = new FacilityBoard(conn.def);
    this.scene.add(this.board.group);
    this.scene.add(this.city.group, this.camera, this.particles.points, this.weather.group);
    // petit réservoir de lumières, déplacé sur les réverbères les plus proches
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xffb060, 0, 18, 1.5);
      this.lampLights.push(l); this.scene.add(l);
    }
    this.gpu = new GpuTimer(this.renderer.getContext() as WebGL2RenderingContext);
    this.perf = new PerfMonitor({
      renderer: this.renderer, scene: this.scene, quality: this.quality,
      gameInfo: () => {
        const st = this.conn.state;
        const me = st.players[this.conn.playerId];
        const ship = st.ships[me.shipId];
        const near = this.conn.def.cities.map((c) => ({ c, d: Math.hypot(c.center.x - me.pos.x, c.center.z - me.pos.z) })).sort((a, b) => a.d - b.d)[0];
        return {
          position: `${me.pos.x.toFixed(0)}, ${me.pos.y.toFixed(0)}, ${me.pos.z.toFixed(0)}`,
          'ville proche': `${near.c.name} (${near.d.toFixed(0)} m)`,
          'à bord': !!me.onShip, 'en vol': !ship?.moored, heure: (st.hours % 24).toFixed(1),
        };
      },
      extraCounts: () => ({ particules: this.particles.count, 'PNJ visibles': this.npcs.filter((n) => n.root.visible).length, caisses: this.crates.size }),
    });
    this.perf.onSetting = (k) => this.cycleSetting(k);
    this.applyQuality();
    this.slotGhost = new THREE.Mesh(new THREE.BoxGeometry(CRATE_SIZE, CRATE_SIZE, CRATE_SIZE), new THREE.MeshBasicMaterial({ color: 0xffd090, transparent: true, opacity: 0.12, depthWrite: false }));
    this.slotGhost.visible = false;
    this.scene.add(this.slotGhost);
    this.shovel = makeShovel();
    this.shovel.visible = false;
    this.camera.add(this.shovel);
    const me = conn.state.players[conn.playerId];
    this.input.yaw = me.yaw;
    this.lastCarry = me.carryYaw;
    this.lastEventTick = conn.state.tick;
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  private cycleSetting(k: string) {
    const q = this.quality;
    const next = <T,>(arr: readonly T[], v: T) => arr[(arr.indexOf(v) + 1) % arr.length];
    if (k === '1') q.renderScale = next([1, 0.85, 0.75, 0.6, 0.5], q.renderScale);
    if (k === '2') q.shadows = next(['high', 'low', 'off'] as const, q.shadows);
    if (k === '3') q.fogLayers = next([4, 2, 1] as const, q.fogLayers);
    if (k === '4') q.lampLights = q.lampLights ? 0 : 3;
    if (k === '5') q.maxFps = next([0, 60, 30] as const, q.maxFps);
    if (k === '6') q.antialias = !q.antialias;
    saveQuality(q);
    this.applyQuality();
  }

  private applyQuality() {
    const q = this.quality;
    // au-delà de 1, le coût explose sur les écrans haute densité : plafonné à 1
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1) * q.renderScale);
    this.resize();
    const wantShadows = q.shadows !== 'off';
    if (this.renderer.shadowMap.enabled !== wantShadows) {
      this.renderer.shadowMap.enabled = wantShadows;
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (m) (Array.isArray(m) ? m : [m]).forEach((x) => (x.needsUpdate = true));
      });
    }
    const size = q.shadows === 'high' ? 2048 : 1024;
    const sun = this.env.sun;
    if (sun.shadow.mapSize.x !== size) {
      sun.shadow.mapSize.set(size, size);
      sun.shadow.map?.dispose();
      (sun.shadow as { map: THREE.WebGLRenderTarget | null }).map = null;
    }
    sun.castShadow = wantShadows;
    this.env.setFogLayers(q.fogLayers);
    for (const l of this.lampLights) l.visible = q.lampLights > 0;
  }

  /** Limite de FPS : la boucle demande si elle doit dessiner cette image. */
  shouldRender(now: number): boolean {
    const cap = this.quality.maxFps;
    if (!cap) return true;
    return now - this.lastFrameT >= 1000 / cap - 1;
  }

  private resize() {
    this.renderer.setSize(innerWidth, innerHeight);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  frame(dt: number) {
    const tStart = performance.now();
    const frameMs = tStart - this.lastFrameT;
    this.lastFrameT = tStart;
    this.time += dt;
    const conn = this.conn;
    const st = conn.state;
    const me = st.players[conn.playerId];

    // ----- entrées -> commandes -----
    const inp = this.input;
    if (me.carryYaw !== this.lastCarry) { inp.yaw += me.carryYaw - this.lastCarry; this.lastCarry = me.carryYaw; }
    const piloting = !!me.piloting;
    const shift = inp.keys.has('ShiftLeft') || inp.keys.has('ShiftRight');
    const input: PlayerInput = {
      moveX: inp.axis('KeyA', 'KeyD'), moveZ: inp.axis('KeyS', 'KeyW'),
      run: shift, jump: inp.keys.has('Space'),
      yaw: inp.yaw, pitch: inp.pitch, pilot: null,
    };
    if (piloting) {
      // au poste : ZQSD et les autres touches manœuvrent le dirigeable
      input.pilot = {
        throttle: inp.axis('KeyS', 'KeyW'), rudder: inp.axis('KeyA', 'KeyD'), burnerReg: inp.axis('KeyF', 'KeyR'),
        blast: inp.keys.has('Space'), vent: shift, ballast: inp.keys.has('KeyB'),
      };
      input.moveX = input.moveZ = 0; input.jump = false; input.run = false;
    }
    if (!inp.locked) { input.moveX = input.moveZ = 0; input.jump = false; input.pilot = null; }
    conn.send({ kind: 'input', playerId: me.id, input });
    const focusParts = me.focus?.split(':') ?? [];
    const focusDef = focusParts[0] === 'ship' ? controlDef(focusParts[2]) : undefined;
    for (const p of inp.takePresses()) {
      if (p === 'interact' && piloting) { conn.send({ kind: 'pilot', playerId: me.id, action: 'exit' }); continue; }
      if (p === 'click' && focusDef?.interaction === 'drag') {
        // maintenir le clic et glisser : la souris manœuvre la commande
        inp.dragging = true;
        this.dragTarget = me.focus;
        continue;
      }
      conn.send({ kind: 'use', playerId: me.id, dir: 1 });
    }
    for (const code of inp.takeCodes()) {
      if (!piloting) continue;
      const action = ({ KeyT: 'reverseUp', KeyG: 'reverseDown', KeyH: 'whistle', KeyM: 'moor', Semicolon: 'moor', KeyL: 'lights' } as const)[code as 'KeyT'];
      if (action) conn.send({ kind: 'pilot', playerId: me.id, action });
    }
    const drag = inp.takeDrag();
    if (inp.dragging) {
      if (!this.dragTarget || me.focus !== this.dragTarget) { inp.dragging = false; this.dragTarget = null; }
      else {
        const def = controlDef(this.dragTarget.split(':')[2]);
        const amount = (def?.axis === 'x' ? drag.dx : -drag.dy) * 0.004;
        if (amount) conn.send({ kind: 'drag', playerId: me.id, target: this.dragTarget, amount });
      }
    } else this.dragTarget = null;
    const wheel = inp.takeWheel();
    if (wheel) conn.send({ kind: 'nudge', playerId: me.id, amount: wheel });

    const tSim0 = performance.now();
    const alpha = conn.pump(dt);
    const tSim1 = performance.now();

    // ----- dirigeables -----
    for (const s of Object.values(st.ships)) {
      let v = this.ships.get(s.id);
      if (!v) {
        v = new ShipView(s.id, s.name, s.id === me.shipId);
        this.ships.set(s.id, v);
        this.scene.add(v.group);
      }
      // au-delà de la brume : invisible, inutile de l'animer
      const cp = this.camera.position;
      const far = s.id !== me.shipId && (s.pos.x - cp.x) ** 2 + (s.pos.z - cp.z) ** 2 > 5000 * 5000;
      v.group.visible = !far;
      if (far) continue;
      v.update(s, st, dt, this.shipPose(s, alpha), this.camera.position);
      v.setDetail(v.group.position.distanceToSquared(this.camera.position) < 150 * 150);
    }

    // ----- caisses -----
    for (const [id, obj] of this.crates) if (!st.crates[id]) { obj.removeFromParent(); this.crates.delete(id); }
    for (const c of Object.values(st.crates)) {
      let obj = this.crates.get(c.id);
      if (!obj) { obj = crateMesh(c, conn.def); this.crates.set(c.id, obj); }
      if (c.loc.kind === 'city') {
        const loc = c.loc;
        const slot = conn.def.cities.find((x) => x.id === loc.cityId)!.hub.slots[loc.slot];
        if (obj.parent !== this.scene) this.scene.add(obj);
        obj.position.set(slot.pos.x, slot.pos.y, slot.pos.z); obj.rotation.set(0, slot.yaw, 0); obj.scale.setScalar(1);
        obj.visible = (slot.pos.x - this.camera.position.x) ** 2 + (slot.pos.z - this.camera.position.z) ** 2 < 900 * 900;
      } else if (c.loc.kind === 'ship') {
        const v = this.ships.get(c.loc.shipId);
        if (v && obj.parent !== v.group) v.group.add(obj);
        const p = SHIP_CARGO_SLOTS[c.loc.slot];
        obj.position.set(p.x, p.y, p.z); obj.rotation.set(0, 0, 0); obj.scale.setScalar(1); obj.visible = true;
      } else if (c.loc.kind === 'held') {
        const holder = st.players[c.loc.playerId];
        if (holder?.id === me.id) {
          if (obj.parent !== this.camera) this.camera.add(obj);
          obj.position.set(0, -0.95, -0.95); obj.rotation.set(0.1, 0, 0); obj.scale.setScalar(0.8);
        }
      }
    }

    // ----- habitants -----
    if (!this.npcs.length) {
      for (const n of st.npcs) { const m = npcMesh(n); this.scene.add(m.root); this.npcs.push({ ...m, phase: Math.random() * 6 }); }
    }
    const camPos = this.camera.position;
    st.npcs.forEach((n, i) => {
      const v = this.npcs[i];
      const pv = conn.prev.npcs[i] ?? n.pos;
      const x = lerp(pv.x, n.pos.x, alpha), y = lerp(pv.y, n.pos.y, alpha), z = lerp(pv.z, n.pos.z, alpha);
      v.root.visible = n.visible && Math.hypot(x - camPos.x, z - camPos.z) < 350;
      v.root.position.set(x, y, z);
      v.root.rotation.y = n.yaw;
      v.phase += dt * n.speed * 4.5;
      const sw = n.speed > 0 ? Math.sin(v.phase) * 0.5 : 0;
      v.legs[0].rotation.x = sw; v.legs[1].rotation.x = -sw;
    });

    // ----- caméra -----
    const pp = conn.prev.players[me.id] ?? me.pos;
    const feet = new THREE.Vector3(lerp(pp.x, me.pos.x, alpha), lerp(pp.y, me.pos.y, alpha), lerp(pp.z, me.pos.z, alpha));
    const moving = inp.locked && !piloting && (input.moveX !== 0 || input.moveZ !== 0) && me.grounded && !me.sequence;
    this.bob += dt * (moving ? (input.run ? 11 : 7.5) : 0);
    const bobY = moving ? Math.sin(this.bob) * 0.04 : 0;
    const eye = feet.clone().add(new THREE.Vector3(0, PLAYER_EYE + bobY, 0));
    const look = new THREE.Quaternion().setFromEuler(new THREE.Euler(inp.pitch, inp.yaw, 0, 'YXZ'));
    const ship = me.onShip ? st.ships[me.onShip] : null;
    if (ship) {
      const pose = this.shipPose(ship, alpha);
      const full = new THREE.Quaternion().setFromEuler(new THREE.Euler(pose.pitch, pose.yaw, pose.roll, 'YXZ'));
      const flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, pose.yaw, 0, 'YXZ'));
      const tilt = full.multiply(flat.invert());
      const origin = new THREE.Vector3(pose.x, pose.y, pose.z);
      eye.sub(origin).applyQuaternion(tilt).add(origin);
      look.premultiply(tilt);
    }
    this.camera.position.copy(eye);
    this.camera.quaternion.copy(look);
    // clic droit maintenu : on plisse les yeux / longue-vue (lire un cadran, la carte, l'horizon)
    {
      const target = inp.rmb && inp.locked ? 26 : 72;
      const fov = this.camera.fov + (target - this.camera.fov) * Math.min(1, dt * 10);
      if (Math.abs(fov - this.camera.fov) > 0.01) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
      inp.sensScale = this.camera.fov / 72;
    }

    // objet tenu
    this.shovel.visible = me.held.kind === 'coal';
    this.shovel.position.y = -0.42 + (moving ? Math.sin(this.bob * 0.5) * 0.015 : 0);

    // ----- surbrillance de l'objet visé -----
    this.updateHighlight(me.focus);
    this.board.update(me, st.ships[me.shipId], st.tick, this.camera.position, this.city.interactables, dt);

    // ----- environnement -----
    const night = this.env.night;
    const wnd = windAt(st, camPos);
    const shelter = this.shelterAt(camPos, st);
    this.wx.rain += (rainAt(st, camPos) - this.wx.rain) * Math.min(1, dt * 0.8);
    this.wx.cloud += (cloudAt(st, camPos.x, camPos.z) - this.wx.cloud) * Math.min(1, dt * 0.5);
    this.wx.shelter = shelter;
    this.wx.wind.set(wnd.x, wnd.y, wnd.z);
    this.wx.gust = Math.max(0, Math.hypot(wnd.x, wnd.z) - 6) / 14 * (0.5 + turbulenceAt(st, camPos));
    this.env.update(st.hours, camPos, wnd, this.time, { cloud: this.wx.cloud, rain: this.wx.rain, flash: this.weather.flash });
    this.weather.update(dt, st, camPos, this.wx.rain, shelter, wnd, 1 - night, shelter >= 1 ? 3.2 : 0);
    this.city.update(st.hours, night, camPos, this.time);
    this.updateLampLights(night);

    // ----- particules -----
    for (const s of Object.values(st.ships)) this.shipParticles(s, dt);
    // fumée des cheminées d'usine
    for (const c of conn.def.cities) for (const p of c.stacks) {
      if (Math.random() > dt * 6) continue;
      const q = new THREE.Vector3(p.x, p.y + 0.5, p.z);
      if (q.distanceToSquared(this.camera.position) > 1400 * 1400) continue;
      this.particles.emit(q, new THREE.Vector3(1.2, 2.6, 0.4), { life: 10, size: 1.6, grow: 1.15, color: 0x2a2624, alpha: 0.5, spread: 0.8 });
    }
    this.particles.update(dt, this.wx.wind, 0.25 + 0.75 * (1 - night));

    // ----- évènements sonores -----
    for (const e of st.events) {
      if (e.tick <= this.lastEventTick) continue;
      const d = camPos.distanceTo(new THREE.Vector3(e.pos.x, e.pos.y, e.pos.z));
      this.audio.event(e.kind, d);
      if (e.kind === 'lightning') this.weather.bolt(e.pos, camPos);
      if (e.kind === 'explosion') {
        for (let i = 0; i < 60; i++) this.particles.emit(new THREE.Vector3(e.pos.x, e.pos.y, e.pos.z), new THREE.Vector3((Math.random() - 0.5) * 8, Math.random() * 6, (Math.random() - 0.5) * 8), { life: 4, size: 2, grow: 2, color: i % 3 ? 0x2a2622 : 0xff8a30, alpha: 0.8, spread: 2 });
      }
    }
    this.lastEventTick = st.tick;
    const hour = Math.floor(st.hours);
    if (this.lastHour >= 0 && hour !== this.lastHour) {
      const clockCity = conn.def.cities.find((c) => c.hasClock);
      if (clockCity) {
        const d = Math.hypot(clockCity.center.x - camPos.x, clockCity.center.z - camPos.z);
        if (d < 600) this.audio.bells(hour % 12 || 12, d * 0.3);
      }
    }
    this.lastHour = hour;

    // ----- ambiance sonore -----
    const myShip = st.ships[me.shipId];
    if (myShip) {
      const w = (p: { x: number; y: number; z: number }) => camPos.distanceTo(new THREE.Vector3().copy(localToWorld(p, myShip.pos, myShip.yaw) as THREE.Vector3Like));
      const furnace = SHIP_CONTROLS.find((c) => c.kind === 'furnace')!.pos;
      this.audio.update(dt, {
        airspeed: me.onShip ? myShip.airspeed : 0,
        altitudeWind: Math.max(0, (camPos.y - FOG_TOP) / 40) + Math.hypot(this.wx.wind.x, this.wx.wind.z) * 0.5,
        fireK: myShip.fire.lit ? Math.min(1, myShip.fire.temp / 1100) : 0,
        doorOpen: myShip.controls.doorOpen, distFurnace: w(furnace),
        safety: myShip.boiler.safetyOpen, distBoiler: w({ x: 0.6, y: 2.6, z: 7.2 }),
        whistle: myShip.controls.whistle > 0 && (myShip.boiler.reserveP ?? 0) > 0.5,
        rpm: myShip.engine.rpm, distEngine: w({ x: 0, y: 1, z: 9.4 }),
        burner: myShip.balloon.heatKW / 3300, distBurner: w(SHIP.burner),
        inFog: camPos.y < FOG_TOP, walking: moving, running: input.run,
        shipMotion: Math.abs(myShip.yawRate) * 20 + Math.abs(myShip.vel.y) + Math.abs(myShip.roll) * 30,
        rain: this.wx.rain, shelter: this.wx.shelter, gust: this.wx.gust,
      });
    }

    // ----- textes diégétiques -----
    this.ledgerTimer -= dt;
    if (this.ledgerTimer <= 0) { this.ledgerTimer = 0.5; this.updateLedger(); this.updateChart(); }
    this.boardTimer -= dt;
    if (this.boardTimer <= 0) { this.boardTimer = 2; this.updateBoards(); }

    // fondu (yeux qui se ferment)
    this.fadeEl.style.opacity = String(me.blackout);
    this.fadeEl.style.transition = 'none';
    // point de visée
    if (this.crosshair) {
      this.crosshair.style.display = inp.locked && !me.sequence ? 'block' : 'none';
      this.crosshair.className = inp.dragging ? 'drag' : me.focus ? 'focus' : '';
    }

    const tRender0 = performance.now();
    this.gpu.poll();
    this.gpu.begin();
    this.renderer.render(this.scene, this.camera);
    this.gpu.end();
    const tEnd = performance.now();
    const info = this.renderer.info.render;
    this.perf.push({
      t: tEnd, frame: frameMs, sim: tSim1 - tSim0, steps: conn.simStats.steps,
      update: tRender0 - tStart - (tSim1 - tSim0), render: tEnd - tRender0, gpu: this.gpu.lastMs,
      calls: info.calls, tris: info.triangles,
    });
  }

  private shipPose(s: ShipState, alpha: number) {
    const pv = this.conn.prev.ships[s.id];
    if (!pv) return { x: s.pos.x, y: s.pos.y, z: s.pos.z, yaw: s.yaw, pitch: s.pitch, roll: s.roll };
    return { x: lerp(pv.x, s.pos.x, alpha), y: lerp(pv.y, s.pos.y, alpha), z: lerp(pv.z, s.pos.z, alpha), yaw: lerpAngle(pv.yaw, s.yaw, alpha), pitch: lerp(pv.pitch, s.pitch, alpha), roll: lerp(pv.roll, s.roll, alpha) };
  }

  private shipParticles(s: ShipState, dt: number) {
    const v = this.ships.get(s.id);
    if (!v || !v.group.visible) return;
    const camD = this.camera.position.distanceTo(v.group.position);
    if (camD > 1500) return;
    const world = (p: THREE.Vector3) => p.clone().applyMatrix4(v.group.matrixWorld);
    const burn = s.isAI ? 0.5 : s.fire.lit ? Math.min(1, s.fire.temp / 1100) : 0;
    if (Math.random() < burn * dt * 25) {
      this.particles.emit(world(v.chimneyTop), new THREE.Vector3(0, 2.2, 0), { life: 7, size: 0.9, grow: 1.1, color: 0x2b2826, alpha: 0.55 * burn + 0.1, spread: 0.6 });
    }
    if (s.boiler.safetyOpen && Math.random() < dt * 40) {
      this.particles.emit(world(v.safetyValve), new THREE.Vector3(0, 7, 0), { life: 1.6, size: 0.4, grow: 1.6, color: 0xf0f0f0, alpha: 0.5, spread: 1.2 });
    }
    if (s.controls.whistle > 0 && (s.boiler.reserveP ?? 0) > 0.5 && Math.random() < dt * 30) {
      this.particles.emit(world(v.whistlePos), new THREE.Vector3(0, 4, 0), { life: 1.2, size: 0.25, grow: 1.2, color: 0xffffff, alpha: 0.45, spread: 0.6 });
    }
    const vent = Math.max(s.controls.ventValve, s.controls.ventPull ? 1 : 0);
    if (vent > 0.05 && s.balloon.temp > 30 && Math.random() < dt * 20 * vent) {
      this.particles.emit(world(v.ventTop), new THREE.Vector3(0, 3, 0), { life: 2, size: 0.8, grow: 1.5, color: 0xe8e4d8, alpha: 0.18, spread: 1.2 });
    }
    const ballast = Math.max(s.controls.ballastValve, s.controls.ballastPull ? 1 : 0);
    if (ballast > 0.05 && s.tanks.ballast > 0 && Math.random() < dt * 30 * ballast) {
      this.particles.emit(world(v.ballastOutlet), new THREE.Vector3(0, -6, 0), { life: 1.5, size: 0.2, grow: 0.4, color: 0x9ab0b8, alpha: 0.5, spread: 0.4 });
    }
    const main = Math.max(s.controls.burnerMain, s.controls.blast ? 1 : 0);
    if (s.controls.pilotLit && main > 0.3 && Math.random() < dt * 25 * main) {
      this.particles.emit(world(v.burnerPos.clone().setY(v.burnerPos.y + 1.2)), new THREE.Vector3(0, 5, 0), { life: 0.35, size: 0.35, grow: 1.4, color: 0xffa040, alpha: 0.5, spread: 0.2 });
    }
  }

  /** 0 = à découvert, 1 = sous un toit (cabine, quartiers, halle) ; sous le ballon : abri partiel. */
  private shelterAt(cam: THREE.Vector3, st: WorldState): number {
    for (const s of Object.values(st.ships)) {
      if (Math.abs(s.pos.x - cam.x) > 25 || Math.abs(s.pos.z - cam.z) > 25) continue;
      const l = worldToLocal(cam, s.pos, s.yaw);
      if (Math.abs(l.x) > SHIP.halfWidth + 0.5 || Math.abs(l.z) > SHIP.halfLength + 0.5 || l.y > SHIP.envelope.y) continue;
      if (l.y < 0.2) return 1;
      if (l.y < SHIP.roofY && l.z > -9.4 && l.z < -5.4 && Math.abs(l.x) < 2.9) return 1;
      return 0.55;
    }
    for (const c of this.conn.def.cities) {
      const P = c.port, H = c.hub;
      const rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw);
      const dx = cam.x - P.root.x, dz = cam.z - P.root.z;
      const a = dx * P.dir.x + dz * P.dir.z, lat = dx * rx + dz * rz;
      if (a > 0 && a < H.depth && Math.abs(lat) < H.halfLen + 5 && cam.y > c.center.y - 1 && cam.y < c.center.y + 8) return 1;
    }
    return 0;
  }

  private updateHighlight(focus: string | null) {
    let obj: THREE.Object3D | null = null;
    this.slotGhost.visible = false;
    if (focus) {
      const parts = focus.split(':');
      if (parts[0] === 'ship') obj = this.ships.get(parts[1])?.controls.get(parts[2] as never) ?? null;
      else if (parts[0] === 'crate') obj = this.crates.get(parts[1]) ?? null;
      else if (parts[0] === 'pier') obj = this.city.interactables.get(focus) ?? null;
      else if (parts[0] === 'slot') {
        if (parts[1] === 'ship') {
          const v = this.ships.get(parts[2]);
          const p = SHIP_CARGO_SLOTS[Number(parts[3])];
          if (v) { v.group.add(this.slotGhost); this.slotGhost.position.set(p.x, CRATE_SIZE / 2, p.z); this.slotGhost.rotation.set(0, 0, 0); this.slotGhost.visible = true; }
        } else {
          const city = this.conn.def.cities.find((c) => c.id === parts[2]);
          const slot = city?.hub.slots[Number(parts[3])];
          if (slot) { this.scene.add(this.slotGhost); this.slotGhost.position.set(slot.pos.x, slot.pos.y + CRATE_SIZE / 2, slot.pos.z); this.slotGhost.rotation.set(0, slot.yaw, 0); this.slotGhost.visible = true; }
        }
      }
    }
    if (obj === this.currentHighlight) return;
    if (this.currentHighlight) for (const h of this.highlights.get(this.currentHighlight) ?? []) h.visible = false;
    this.currentHighlight = obj;
    if (!obj) return;
    let hl = this.highlights.get(obj);
    if (!hl) {
      hl = [];
      const meshes: THREE.Mesh[] = [];
      obj.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
      for (const m of meshes) {
        const h = new THREE.Mesh(m.geometry, this.highlightMat);
        h.scale.setScalar(1.04);
        h.renderOrder = 20;
        m.add(h);
        hl.push(h);
      }
      this.highlights.set(obj, hl);
    }
    for (const h of hl) h.visible = true;
  }

  private updateLampLights(night: number) {
    const cam = this.camera.position;
    const lamps = this.city.lampsNear(cam, 250)
      .map((p) => ({ p, d: p.distanceToSquared(cam) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, this.lampLights.length);
    this.lampLights.forEach((l, i) => {
      const lamp = lamps[i];
      if (!lamp || night < 0.35 || !l.visible) { l.intensity = 0; return; }
      l.position.copy(lamp.p);
      l.intensity = 6 * Math.min(1, (night - 0.35) * 4);
    });
  }

  private chartBase: HTMLCanvasElement | null = null;

  /** Carte de navigation du poste : villes, phares, ruines, cap et position du navire. */
  private updateChart() {
    const st = this.conn.state;
    const me = st.players[this.conn.playerId];
    const view = this.ships.get(me.shipId);
    const ship = st.ships[me.shipId];
    if (!view?.chart || !ship) return;
    const def = this.conn.def;
    const { ctx: g, w: W, h: H } = view.chart;
    const M0 = { x: 10, y: 38, s: 400 };
    const EXT = 10600;
    const toC = (x: number, z: number) => [M0.x + ((x + EXT) / (2 * EXT)) * M0.s, M0.y + ((z + EXT) / (2 * EXT)) * M0.s] as const;
    if (!this.chartBase) {
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const b = c.getContext('2d')!;
      b.fillStyle = '#e2d3aa'; b.fillRect(0, 0, W, H);
      const grd = b.createRadialGradient(W / 2, H / 2, 100, W / 2, H / 2, 380);
      grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(1, 'rgba(90,60,20,0.35)');
      b.fillStyle = grd; b.fillRect(0, 0, W, H);
      b.fillStyle = '#2a1608'; b.font = 'bold 17px Georgia'; b.textAlign = 'center';
      b.fillText('CARTE DES CIMES — MER DE BRUME', W / 2, 24);
      b.strokeStyle = '#5a3a1a'; b.lineWidth = 2; b.strokeRect(M0.x, M0.y, M0.s, M0.s);
      // carroyage de 2 km
      b.lineWidth = 1; b.strokeStyle = 'rgba(90,60,30,0.25)'; b.font = '9px Georgia'; b.fillStyle = 'rgba(60,40,20,0.7)';
      for (let k = -10000; k <= 10000; k += 2000) {
        const [x0, y0] = toC(k, -EXT), [x1, y1] = toC(-EXT, k);
        b.beginPath(); b.moveTo(x0, y0); b.lineTo(x0, y0 + M0.s); b.stroke();
        b.beginPath(); b.moveTo(x1, y1); b.lineTo(x1 + M0.s, y1); b.stroke();
      }
      // relief : estompage sépia, cimes au-dessus du plafond hachurées de sombre
      {
        const img = b.getImageData(M0.x, M0.y, M0.s, M0.s);
        const px = img.data;
        for (let j = 0; j < M0.s; j++) for (let i = 0; i < M0.s; i++) {
          const wx = -EXT + ((i + 0.5) / M0.s) * 2 * EXT, wz = -EXT + ((j + 0.5) / M0.s) * 2 * EXT;
          const hgt = terrainHeight(def.terrain, wx, wz);
          if (hgt < 0) continue;
          const slope = terrainHeight(def.terrain, wx - 40, wz - 40) - hgt;
          const k = (j * M0.s + i) * 4;
          let dark = 0.12 + Math.min(0.4, hgt / 900) + Math.max(-0.08, Math.min(0.12, slope / 120));
          if (hgt > CLOUD_BASE) dark += ((i + j) % 4 < 2 ? 0.25 : 0.08);
          px[k] *= 1 - dark; px[k + 1] *= 1 - dark * 1.1; px[k + 2] *= 1 - dark * 1.3;
        }
        b.putImageData(img, M0.x, M0.y);
      }
      // couloirs : vallées praticables sous le plafond
      b.strokeStyle = 'rgba(40,70,110,0.55)'; b.lineWidth = 1.4; b.setLineDash([4, 3]);
      for (const r of def.terrain.routes) {
        b.beginPath();
        r.pts.forEach((p, i) => { const [x, y] = toC(p.x, p.z); if (i) b.lineTo(x, y); else b.moveTo(x, y); });
        b.stroke();
      }
      b.setLineDash([]);
      // ruines émergées : écueils ; colosses : grands carrés noirs
      b.fillStyle = 'rgba(70,60,50,0.45)';
      for (const r of def.ruins) if (r.top > 0 && !r.colossus) { const [x, y] = toC(r.x, r.z); b.fillRect(x - 0.8, y - 0.8, 1.6, 1.6); }
      b.fillStyle = 'rgba(25,18,12,0.9)';
      for (const r of def.ruins) if (r.colossus && r.tier === 0) { const [x, y] = toC(r.x, r.z); b.fillRect(x - 1.6, y - 1.6, 3.2, 3.2); }
      for (const c of def.cities) {
        const [x, y] = toC(c.center.x, c.center.z);
        b.fillStyle = '#7a3a1a'; b.beginPath(); b.arc(x, y, 5, 0, Math.PI * 2); b.fill();
        b.strokeStyle = '#2a1608'; b.lineWidth = 1.5; b.stroke();
        b.fillStyle = '#2a1608'; b.font = 'bold 11px Georgia'; b.textAlign = x > M0.x + M0.s - 90 ? 'right' : 'left';
        const dx = b.textAlign === 'right' ? -8 : 8;
        b.fillText(c.name, x + dx, y - 2);
        b.font = 'italic 9px Georgia';
        b.fillText(`${Math.round(c.center.y)} m · phare ${'•'.repeat(c.beaconFlashes)}`, x + dx, y + 9);
      }
      // légende : échelle et nord
      const lx = M0.x + M0.s + 12;
      b.textAlign = 'left'; b.font = '10px Georgia'; b.fillStyle = '#2a1608';
      const km5 = (5000 / (2 * EXT)) * M0.s;
      b.fillText('Échelle', lx, 70);
      b.fillRect(lx, 78, km5, 3); b.fillRect(lx, 74, 1.5, 10); b.fillRect(lx + km5, 74, 1.5, 10);
      b.fillText('5 km', lx + 4, 96);
      b.beginPath(); b.moveTo(lx + 40, 120); b.lineTo(lx + 32, 150); b.lineTo(lx + 40, 144); b.lineTo(lx + 48, 150); b.closePath(); b.fill();
      b.font = 'bold 14px Georgia'; b.fillText('N', lx + 35, 168);
      b.font = '9.5px Georgia';
      ['Phares : compter', 'les éclats', 'entre deux nuits.', '', '▲ notre navire', '○ livraison', '· ruines émergées', '■ colosses', '-- couloirs', '▨ cimes dans', '   les nuées', '', 'Plafond : 250 m.', 'Au-dessus : givre,', 'air rare, vent fort.'].forEach((l, i) => b.fillText(l, lx, 200 + i * 14));
      this.chartBase = c;
    }
    g.drawImage(this.chartBase, 0, 0);
    // destinations des caisses à bord
    const dests = new Set(ship.cargoSlots.filter(Boolean).map((id) => st.crates[id!]?.to).filter(Boolean));
    g.strokeStyle = '#a01e10'; g.lineWidth = 2;
    for (const c of def.cities) if (dests.has(c.id)) { const [x, y] = toC(c.center.x, c.center.z); g.beginPath(); g.arc(x, y, 10, 0, Math.PI * 2); g.stroke(); }
    // le navire
    const [sx, sy] = toC(ship.pos.x, ship.pos.z);
    const fx = -Math.sin(ship.yaw), fy = -Math.cos(ship.yaw);
    g.fillStyle = '#a01e10';
    g.beginPath(); g.moveTo(sx + fx * 9, sy + fy * 9); g.lineTo(sx - fx * 5 - fy * 5, sy - fy * 5 + fx * 5); g.lineTo(sx - fx * 5 + fy * 5, sy - fy * 5 - fx * 5); g.closePath(); g.fill();
    g.fillStyle = '#2a1608'; g.font = '10px Georgia'; g.textAlign = 'left';
    const lx = M0.x + M0.s + 12;
    g.fillText(`Alt. ${Math.round(ship.pos.y)} m`, lx, 320);
    const hdg = ((-ship.yaw * 180) / Math.PI + 360) % 360;
    g.fillText(`Cap ${Math.round(hdg)}°`, lx, 334);
    view.chart.tex.needsUpdate = true;
  }

  private updateLedger() {
    const st = this.conn.state;
    const me = st.players[this.conn.playerId];
    const view = this.ships.get(me.shipId);
    const ship = st.ships[me.shipId];
    if (!view?.ledger || !ship) return;
    const cargo = ship.cargoSlots.filter(Boolean).map((id) => st.crates[id!]).filter(Boolean);
    const lines = [
      `Bourse : ${me.money} couronnes`,
      `Charbon ${Math.round(ship.tanks.coal)} kg · Eau ${Math.round(ship.tanks.water)} kg · Gaz ${Math.round(ship.balloon.fuel)} kg`,
      `Ballon ${Math.round(ship.balloon.temp)} °C, enveloppe ${Math.round((1 - ship.balloon.damage) * 100)} % · Accus ${Math.round(ship.electric.charge * 100)} %`,
      `Coque ${Math.round(ship.hull * 100)} % · Chaudière ${Math.round((1 - ship.boiler.damage) * 100)} %`,
      `${barometerReading(st)}${ship.balloon.wet > 5 ? ` · enveloppe trempée ${Math.round(ship.balloon.wet)} kg` : ''}${(ship.balloon.ice ?? 0) > 5 ? ` · givre ${Math.round(ship.balloon.ice)} kg` : ''}`,
      'Cargaison :',
      ...(cargo.length ? cargo.map((c) => `  ${c.cargo} → ${this.conn.def.cities.find((x) => x.id === c.to)?.name} (${c.reward} c.)`) : ['  (vide)']),
      '',
      ...me.log.slice(-6),
    ];
    const key = lines.join('|');
    if (key === view.ledger.last) return;
    view.ledger.last = key;
    const g = view.ledger.ctx;
    g.fillStyle = '#e8dcbc'; g.fillRect(0, 0, 512, 340);
    g.strokeStyle = 'rgba(120,90,50,0.3)';
    for (let y = 30; y < 340; y += 20) { g.beginPath(); g.moveTo(10, y); g.lineTo(502, y); g.stroke(); }
    g.fillStyle = '#2a1608'; g.font = 'italic 15px Georgia'; g.textAlign = 'left';
    lines.slice(0, 16).forEach((l, i) => g.fillText(l, 14, 24 + i * 20, 488));
    view.ledger.tex.needsUpdate = true;
  }

  private updateBoards() {
    const st = this.conn.state;
    const def = this.conn.def;
    const cityName = (id: string) => def.cities.find((x) => x.id === id)?.name ?? id;
    const cam = this.camera.position;
    for (const b of this.city.boards) {
      const city = def.cities.find((c) => c.id === b.cityId)!;
      // seuls les tableaux de la ville où l'on se trouve sont tenus à jour
      if (Math.hypot(city.center.x - cam.x, city.center.z - cam.z) > city.half + 300) continue;
      const g = b.ctx;
      if (b.kind === 'reception') {
        const here = Object.values(st.crates).filter((c) => c.loc.kind === 'city' && c.loc.cityId === b.cityId && city.hub.slots[c.loc.slot]?.reception);
        const lines = [
          'Déposez ici les caisses adressées',
          `à ${city.name}. Paiement comptant.`,
          `Caisses reçues en attente d'enlèvement : ${here.length}`,
          '',
          `Charbon (goulottes des quais) : ${city.coalPrice.toFixed(2)} c./kg`,
          'Gaz des brûleurs : 0,12 c./kg',
          'Eau et lest : 0,004 c./kg',
          '',
          barometerReading(st),
        ];
        const title = `Réception — ${city.name}`;
        const key = title + '|' + lines.join('|');
        if (key === b.last) continue;
        b.last = key;
        paper(g, b.w, b.h);
        g.font = 'bold 24px Georgia'; g.fillText(title, 18, 38, 476);
        g.font = '17px Georgia';
        lines.forEach((l, i) => g.fillText(l, 18, 70 + i * 23, 476));
        b.tex.needsUpdate = true;
        continue;
      }
      const m = st.market?.[city.id];
      if (b.kind === 'offers') {
        const offers = Object.values(st.crates)
          .filter((c) => c.loc.kind === 'city' && c.loc.cityId === b.cityId && c.deliveredAt === null && !city.hub.slots[c.loc.slot]?.reception)
          .sort((x, y) => y.reward - x.reward);
        const per = 13;
        const shown = offers.slice(b.page * per, (b.page + 1) * per);
        const rows = shown.map((c) => {
          const short = st.market?.[c.to]?.shortage[c.cargo] !== undefined;
          return [c.cargo, c.company, cityName(c.to), `${c.mass} kg`, `${c.reward} c.`, short ? '!' : ''];
        });
        const key = b.page + '|' + offers.length + '|' + rows.map((r) => r.join(',')).join('|');
        if (key === b.last) continue;
        b.last = key;
        paper(g, b.w, b.h);
        g.font = 'bold 38px Georgia';
        g.fillText(b.page === 0 ? `Affrètements — ${city.name}` : 'Affrètements (suite)', 28, 52, 700);
        g.font = 'italic 22px Georgia'; g.textAlign = 'right';
        g.fillText(`${offers.length} caisse${offers.length > 1 ? 's' : ''} en partance`, b.w - 28, 50);
        g.textAlign = 'left';
        const X = [28, 290, 560, 790, 900];
        g.font = 'bold 21px Georgia';
        ['Marchandise', 'Société', 'Destination', 'Poids', 'Prime'].forEach((h, i) => g.fillText(h, X[i], 92));
        g.fillRect(24, 100, b.w - 48, 2);
        g.font = '22px Georgia';
        rows.forEach((r, i) => {
          const y = 132 + i * 33;
          g.fillStyle = r[5] ? '#8a1e14' : '#24160a';
          g.fillText(r[0], X[0], y, 255); g.fillText(r[1], X[1], y, 260); g.fillText(r[2] + (r[5] ? ' (pénurie)' : ''), X[2], y, 225);
          g.fillText(r[3], X[3], y, 100); g.font = 'bold 22px Georgia'; g.fillText(r[4], X[4], y, 100); g.font = '22px Georgia';
        });
        g.fillStyle = '#24160a';
        if (!rows.length) { g.font = 'italic 24px Georgia'; g.fillText(b.page === 0 ? 'Aucune caisse en partance pour le moment.' : 'Rien de plus.', 28, 140); }
        g.font = 'italic 19px Georgia';
        g.fillText(b.page === 0
          ? 'Prenez la caisse dans la halle, portez-la à votre navire. Payé à la réception de la ville de destination.'
          : 'Les primes suivent la demande des villes (voir la Bourse). Une offre non prise est retirée au bout de 36 h.', 28, b.h - 22, b.w - 56);
        b.tex.needsUpdate = true;
        continue;
      }
      // ----- bourse des marchandises -----
      if (!m) continue;
      const buy = Object.keys(m.demand).sort((x, y) => m.demand[y] - m.demand[x]).slice(0, 13);
      const rows = buy.map((gd) => {
        const d = m.demand[gd], ref = m.ref[gd] ?? d;
        const trend = d - ref > 0.05 ? '▲' : ref - d > 0.05 ? '▼' : '=';
        return { gd, f: demandFactor(d).toFixed(2), trend, short: m.shortage[gd] !== undefined };
      });
      const key = rows.map((r) => r.gd + r.f + r.trend + r.short).join('|');
      if (key === b.last) continue;
      b.last = key;
      paper(g, b.w, b.h);
      g.font = 'bold 38px Georgia'; g.fillText(`Bourse des marchandises — ${city.name}`, 28, 52, b.w - 56);
      g.font = 'bold 22px Georgia';
      g.fillText('La ville achète (cours des primes)', 28, 92); g.fillText('La ville produit', 590, 92);
      g.fillRect(24, 100, b.w - 48, 2);
      g.font = '22px Georgia';
      rows.forEach((r, i) => {
        const y = 132 + i * 33;
        g.fillStyle = r.short ? '#8a1e14' : '#24160a';
        g.fillText(r.gd + (r.short ? ' — PÉNURIE' : ''), 28, y, 360);
        g.textAlign = 'right'; g.fillText(`×${r.f}`, 470, y);
        g.fillStyle = r.trend === '▲' ? '#2f5a24' : r.trend === '▼' ? '#8a1e14' : '#24160a';
        g.fillText(r.trend, 520, y); g.textAlign = 'left';
      });
      g.fillStyle = '#24160a';
      let y = 132;
      for (const co of city.companies) {
        g.font = 'bold 20px Georgia'; g.fillText(co.company, 590, y, 400); y += 26;
        g.font = 'italic 19px Georgia'; g.fillText(co.produces.join(', '), 606, y, 384); y += 36;
      }
      g.font = 'italic 19px Georgia';
      g.fillText('Livrer une marchandise fait baisser son cours ici ; il remonte avec le temps. ▲▼ : tendance.', 28, b.h - 22, b.w - 56);
      b.tex.needsUpdate = true;
    }
  }
}

/** Fond de tableau d'affichage (papier punaisé). */
function paper(g: CanvasRenderingContext2D, w: number, h: number) {
  g.fillStyle = '#d9c9a0'; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(60,40,20,0.6)'; g.lineWidth = w > 600 ? 5 : 3; g.strokeRect(6, 6, w - 12, h - 12);
  g.fillStyle = '#24160a'; g.textAlign = 'left';
}

function makeShovel(): THREE.Object3D {
  const M = mats();
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.9, 6), M.darkWood);
  shaft.rotation.x = Math.PI / 2 - 0.35; shaft.position.set(0, 0.05, 0.25);
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.02, 0.3), M.iron);
  blade.position.set(0, -0.1, -0.2);
  g.add(shaft, blade);
  for (let i = 0; i < 6; i++) {
    const lump = new THREE.Mesh(new THREE.DodecahedronGeometry(0.05 + Math.random() * 0.03), M.coal);
    lump.position.set((Math.random() - 0.5) * 0.18, -0.06, -0.2 + (Math.random() - 0.5) * 0.2);
    g.add(lump);
  }
  g.position.set(0.32, -0.42, -0.55);
  return g;
}
