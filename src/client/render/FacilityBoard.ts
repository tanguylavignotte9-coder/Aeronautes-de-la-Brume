import * as THREE from 'three';
import type { WorldDef } from '../../shared/sim/worldGen';
import type { PlayerState, ShipState } from '../../shared/sim/state';
import { SHIP } from '../../shared/sim/shipLayout';
import { GAS_PRICE, WATER_PRICE } from '../../shared/sim/economy';
import { mats } from './materials';

type What = 'coal' | 'water' | 'gas';

/**
 * Cadran de comptoir des installations de quai (goulotte, eau, gaz) : un seul tableau,
 * accroché à l'installation dont le joueur s'approche. Il affiche la réserve du navire,
 * le prix, et le résultat de la dernière manœuvre (rempli, plein, refusé…).
 */
export class FacilityBoard {
  readonly group = new THREE.Group();
  private ctx: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private key = '';
  private current: string | null = null;

  constructor(private def: WorldDef) {
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 288;
    this.ctx = canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    const M = mats();
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.675), new THREE.MeshStandardMaterial({ map: this.tex, roughness: 0.6, emissive: 0xffffff, emissiveMap: this.tex, emissiveIntensity: 0.25 }));
    face.position.z = 0.03;
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.77, 0.05), M.brass);
    // suspendu par deux chaînettes, comme une enseigne de comptoir
    for (const sx of [-0.5, 0.5]) {
      const ch = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.5, 4), M.blackIron);
      ch.position.set(sx, 0.62, 0); this.group.add(ch);
    }
    this.group.add(face, back);
    this.group.visible = false;
  }

  /** id = « pier:ville:n:quoi ». */
  update(me: PlayerState, ship: ShipState | undefined, tick: number, camPos: THREE.Vector3, objs: Map<string, THREE.Object3D>) {
    // l'installation la plus proche du joueur (moins de 7 m)
    let best: string | null = null, bestD = 7 * 7;
    const tmp = new THREE.Vector3();
    for (const id of this.candidates(me)) {
      const o = objs.get(id);
      if (!o) continue;
      o.getWorldPosition(tmp);
      const d = (tmp.x - me.pos.x) ** 2 + (tmp.z - me.pos.z) ** 2;
      if (d < bestD) { bestD = d; best = id; }
    }
    if (me.focus?.startsWith('pier:') && objs.has(me.focus)) best = me.focus;
    this.group.visible = !!best;
    if (!best) { this.current = null; return; }
    const obj = objs.get(best)!;
    // le cadran se tient à côté de l'installation, du côté du joueur, et se tourne vers lui
    obj.getWorldPosition(tmp);
    const dx = camPos.x - tmp.x, dz = camPos.z - tmp.z, dl = Math.hypot(dx, dz) || 1;
    const off = Math.min(1.1, dl * 0.5);
    const tx = tmp.x + (dx / dl) * off, tz = tmp.z + (dz / dl) * off, ty = tmp.y + 2.05;
    if (best !== this.current) { this.current = best; this.group.position.set(tx, ty, tz); }
    else this.group.position.lerp(tmp.set(tx, ty, tz), 0.15);
    this.group.rotation.y = Math.atan2(camPos.x - this.group.position.x, camPos.z - this.group.position.z);

    const [, cityId, pierS, what] = best.split(':') as [string, string, string, What];
    const city = this.def.cities.find((c) => c.id === cityId)!;
    const pier = +pierS;
    const mooredHere = !!ship?.moored && ship.moored.cityId === cityId && ship.moored.pier === pier;
    const note = me.note && me.note.target === best && tick - me.note.tick < 60 * 12 ? me.note : null;
    let title: string, price: string, level: string, k: number;
    if (what === 'coal') {
      title = 'CHARBON'; price = `${city.coalPrice.toFixed(2)} c. / kg`;
      const v = ship?.tanks.coal ?? 0; k = v / SHIP.caps.coal; level = `Soute : ${Math.round(v)} / ${SHIP.caps.coal} kg`;
    } else if (what === 'water') {
      title = 'EAU ET LEST'; price = `${(WATER_PRICE * 1000).toFixed(0)} c. / tonne`;
      const w = ship?.tanks.water ?? 0, b = ship?.tanks.ballast ?? 0;
      k = (w + b) / (SHIP.caps.water + SHIP.caps.ballast);
      level = `Eau ${Math.round(w)} / ${SHIP.caps.water} · Lest ${Math.round(b)} / ${SHIP.caps.ballast}`;
    } else {
      title = 'GAZ DES BRÛLEURS'; price = `${GAS_PRICE.toFixed(2)} c. / kg`;
      const v = ship?.balloon.fuel ?? 0; k = v / SHIP.caps.fuel; level = `Bouteilles : ${Math.round(v)} / ${SHIP.caps.fuel} kg`;
    }
    const status = note ? note.text : mooredHere ? (k > 0.995 ? 'Plein — rien à servir' : 'Prêt — clic gauche pour remplir') : 'Amarrez-vous à ce quai pour être servi';
    const ok = note ? note.ok : mooredHere && k <= 0.995;
    const key = `${title}|${price}|${level}|${status}|${ok}|${Math.round(k * 100)}|${me.money}`;
    if (key === this.key) return;
    this.key = key;
    this.draw(title, `QUAI ${city.piers[pier].number} · ${city.name}`, price, level, k, status, ok, !!note, me.money);
  }

  private *candidates(me: PlayerState): Iterable<string> {
    for (const c of this.def.cities) {
      if (Math.hypot(c.center.x - me.pos.x, c.center.z - me.pos.z) > c.half + 200) continue;
      for (let i = 0; i < c.piers.length; i++) for (const w of ['coal', 'water', 'gas']) yield `pier:${c.id}:${i}:${w}`;
    }
  }

  private draw(title: string, sub: string, price: string, level: string, k: number, status: string, ok: boolean, fresh: boolean, money: number) {
    const g = this.ctx, W = 512, H = 288;
    g.fillStyle = '#e6d7ad'; g.fillRect(0, 0, W, H);
    g.strokeStyle = '#5a3d1a'; g.lineWidth = 6; g.strokeRect(8, 8, W - 16, H - 16);
    g.fillStyle = '#2a1a0c'; g.textAlign = 'center';
    g.font = 'bold 34px Georgia'; g.fillText(title, W / 2, 50);
    g.font = 'italic 19px Georgia'; g.fillText(sub, W / 2, 78);
    g.textAlign = 'left'; g.font = '21px Georgia';
    g.fillText(`Tarif : ${price}`, 26, 114);
    g.textAlign = 'right'; g.fillText(`Bourse : ${money} c.`, W - 26, 114); g.textAlign = 'left';
    g.fillText(level, 26, 146);
    // jauge
    g.fillStyle = '#3a2a14'; g.fillRect(26, 160, W - 52, 26);
    g.fillStyle = k > 0.995 ? '#4f7a3a' : '#b07a2a'; g.fillRect(29, 163, (W - 58) * Math.max(0, Math.min(1, k)), 20);
    for (let i = 1; i < 4; i++) { g.fillStyle = '#e6d7ad'; g.fillRect(26 + ((W - 52) * i) / 4, 160, 2, 26); }
    // résultat
    g.fillStyle = ok ? (fresh ? '#2f5a24' : '#3a2a14') : '#8a1e14';
    g.fillRect(20, 204, W - 40, 64);
    g.fillStyle = '#f2e6c4'; g.textAlign = 'center';
    let fs = 24; g.font = `bold ${fs}px Georgia`;
    while (g.measureText(status).width > W - 60 && fs > 14) { fs--; g.font = `bold ${fs}px Georgia`; }
    g.fillText(status, W / 2, 245);
    this.tex.needsUpdate = true;
  }
}
