import { ITEMS, HOTBAR, INV_SIZE, type ItemStack, type ItemId } from '../../shared/sim/items';
import type { PlayerState } from '../../shared/sim/state';
import { drawIcon } from './icons';

const CSS = `
#hotbar { position: fixed; left: 50%; bottom: 14px; transform: translateX(-50%); display: flex; gap: 5px; z-index: 6; pointer-events: none;
  font-family: Georgia, serif; transition: opacity 0.4s; }
#hotbar .slot, #bag .slot { position: relative; width: 50px; height: 50px; border-radius: 6px; background: rgba(28, 20, 12, 0.42);
  box-shadow: inset 0 0 0 1px rgba(210, 170, 100, 0.25); }
#hotbar .slot.sel { background: rgba(60, 42, 20, 0.6); box-shadow: inset 0 0 0 2px rgba(240, 190, 100, 0.85); }
.slot canvas { position: absolute; left: 5px; top: 5px; width: 40px; height: 40px; }
.slot .k { position: absolute; left: 4px; top: 1px; font-size: 10px; color: rgba(240, 220, 180, 0.55); }
.slot .n { position: absolute; right: 4px; bottom: 1px; font-size: 12px; color: #f0dcb0; text-shadow: 0 1px 2px #000; }
.slot .u { position: absolute; left: 6px; right: 6px; bottom: 3px; height: 3px; background: rgba(0,0,0,0.4); border-radius: 2px; overflow: hidden; }
.slot .u i { display: block; height: 100%; background: #d8b060; }
#hotname { position: fixed; left: 50%; bottom: 72px; transform: translateX(-50%); z-index: 6; pointer-events: none; color: #f0dcb0;
  font: italic 15px Georgia, serif; text-shadow: 0 1px 3px #000, 0 0 8px #000; white-space: nowrap; transition: opacity 0.5s; }
#hint { position: fixed; left: 50%; top: calc(50% + 22px); transform: translateX(-50%); z-index: 6; pointer-events: none; color: #f4e2b8;
  font: 14px Georgia, serif; text-shadow: 0 1px 3px #000, 0 0 6px #000; white-space: nowrap; text-align: center; }
#hint small { display: block; font-style: italic; font-size: 12px; color: #d8c49a; }
#needs { position: fixed; left: calc(50% + 150px); bottom: 24px; display: flex; gap: 6px; z-index: 6; pointer-events: none; font-size: 20px; }
#needs span { opacity: 0; transition: opacity 1.5s; filter: drop-shadow(0 1px 2px #000); }
#ring { position: fixed; left: 50%; top: 50%; width: 34px; height: 34px; margin: -17px 0 0 -17px; z-index: 6; pointer-events: none; display: none; }
#vignette { position: fixed; inset: 0; pointer-events: none; z-index: 4; opacity: 0; transition: opacity 3s;
  background: radial-gradient(ellipse at center, rgba(0,0,0,0) 45%, rgba(30, 18, 8, 0.75) 100%); }
#bag { position: fixed; left: 50%; bottom: 82px; transform: translateX(-50%); z-index: 7; display: none; padding: 12px 14px 10px;
  background: rgba(40, 28, 16, 0.88); border-radius: 8px; box-shadow: 0 0 0 1px rgba(210,170,100,0.4), 0 8px 30px rgba(0,0,0,0.6);
  color: #f0dcb0; font-family: Georgia, serif; pointer-events: none; width: 435px; }
#bag h3 { margin: 0 0 8px; font-weight: normal; font-size: 16px; letter-spacing: 1px; }
#bag .grid { display: flex; gap: 5px; flex-wrap: wrap; }
#bag .slot.cur { box-shadow: inset 0 0 0 2px rgba(240, 190, 100, 0.9); background: rgba(80, 56, 26, 0.7); }
#bag .info { margin-top: 8px; font-size: 13px; min-height: 34px; }
#bag .info i { color: #c8b48a; }
#bag .help { margin-top: 6px; font-size: 11px; color: #a8946a; }
`;

interface SlotEl { root: HTMLDivElement; cv: HTMLCanvasElement; n: HTMLDivElement; u: HTMLDivElement; key: string }

/**
 * Barre d'objets (touches 1 à 5) et sac (Tab). Seule entorse à l'interface diégétique,
 * avec le point de visée : discrète, elle s'efface quand on ne s'en sert pas.
 */
export class Hotbar {
  private bar: HTMLDivElement;
  private slots: SlotEl[] = [];
  private bagEl: HTMLDivElement;
  private bagSlots: SlotEl[] = [];
  private nameEl: HTMLDivElement;
  private hintEl: HTMLDivElement;
  private needsEl: HTMLDivElement;
  private ringEl: HTMLDivElement;
  private vignette: HTMLDivElement;
  private infoEl: HTMLDivElement;
  private nameT = 0;
  private lastSel = -1;
  private lastSelId: ItemId | null = null;
  private idle = 0;
  bagOpen = false;
  /** Case du sac désignée (0..INV_SIZE-1). */
  cursor = HOTBAR;

  constructor() {
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    this.bar = div('hotbar'); document.body.appendChild(this.bar);
    for (let i = 0; i < HOTBAR; i++) { const s = this.slotEl(String(i + 1)); this.bar.appendChild(s.root); this.slots.push(s); }
    this.nameEl = div('hotname'); document.body.appendChild(this.nameEl);
    this.hintEl = div('hint'); document.body.appendChild(this.hintEl);
    this.needsEl = div('needs'); this.needsEl.innerHTML = '<span title="faim">🍞</span><span title="soif">💧</span>'; document.body.appendChild(this.needsEl);
    this.ringEl = div('ring');
    this.ringEl.innerHTML = '<svg viewBox="0 0 34 34"><circle cx="17" cy="17" r="14" fill="none" stroke="rgba(0,0,0,0.45)" stroke-width="4"/><circle id="ringArc" cx="17" cy="17" r="14" fill="none" stroke="#f0c070" stroke-width="3" stroke-dasharray="88" stroke-dashoffset="88" transform="rotate(-90 17 17)"/></svg>';
    document.body.appendChild(this.ringEl);
    this.vignette = div('vignette'); document.body.appendChild(this.vignette);
    this.bagEl = div('bag');
    this.bagEl.innerHTML = '<h3>Sac</h3>';
    const grid = document.createElement('div'); grid.className = 'grid';
    for (let i = 0; i < INV_SIZE; i++) {
      const s = this.slotEl(i < HOTBAR ? String(i + 1) : '');
      grid.appendChild(s.root); this.bagSlots.push(s);
      if (i === HOTBAR - 1) { const sp = document.createElement('div'); sp.style.flexBasis = '100%'; sp.style.height = '4px'; grid.appendChild(sp); }
    }
    this.bagEl.appendChild(grid);
    // le sac tient sur deux rangées : barre (5) puis sac (8)
    grid.style.flexWrap = 'wrap';
    this.infoEl = document.createElement('div'); this.infoEl.className = 'info'; this.bagEl.appendChild(this.infoEl);
    const help = document.createElement('div'); help.className = 'help';
    help.textContent = 'Molette / ← → : choisir · 1 à 5 : ranger dans la barre · X : jeter · Tab : fermer';
    this.bagEl.appendChild(help);
    document.body.appendChild(this.bagEl);
  }

  private slotEl(k: string): SlotEl {
    const root = document.createElement('div'); root.className = 'slot';
    const cv = document.createElement('canvas'); cv.width = 80; cv.height = 80;
    const kk = document.createElement('div'); kk.className = 'k'; kk.textContent = k;
    const n = document.createElement('div'); n.className = 'n';
    const u = document.createElement('div'); u.className = 'u'; u.innerHTML = '<i></i>';
    root.append(cv, kk, n, u);
    return { root, cv, n, u, key: '' };
  }

  private fill(s: SlotEl, st: ItemStack | null) {
    const key = st ? `${st.id}|${st.n}|${st.uses ?? ''}` : '';
    if (key === s.key) return;
    s.key = key;
    const g = s.cv.getContext('2d')!;
    if (!st) { g.clearRect(0, 0, 80, 80); s.n.textContent = ''; s.u.style.display = 'none'; return; }
    drawIcon(g, st.id, 80);
    s.n.textContent = st.n > 1 ? String(st.n) : '';
    const max = ITEMS[st.id].uses;
    if (max) { s.u.style.display = 'block'; (s.u.firstChild as HTMLElement).style.width = `${(100 * (st.uses ?? 0)) / max}%`; }
    else s.u.style.display = 'none';
  }

  moveCursor(d: number) { this.cursor = (this.cursor + d + INV_SIZE) % INV_SIZE; }

  update(me: PlayerState, dt: number, visible: boolean, hint: { title: string; sub?: string } | null) {
    const show = visible && !me.sequence;
    for (let i = 0; i < HOTBAR; i++) {
      this.fill(this.slots[i], me.inv[i]);
      this.slots[i].root.classList.toggle('sel', i === me.sel);
    }
    const sel = me.inv[me.sel];
    if (me.sel !== this.lastSel || (sel?.id ?? null) !== this.lastSelId) {
      this.lastSel = me.sel; this.lastSelId = sel?.id ?? null; this.nameT = 2.2; this.idle = 0;
      this.nameEl.textContent = sel ? ITEMS[sel.id].name + (ITEMS[sel.id].cat === 'vivres' ? ' — F : consommer' : '') : '';
    }
    this.nameT -= dt;
    this.idle += dt;
    this.nameEl.style.opacity = show && !this.bagOpen && this.nameT > 0 ? '1' : '0';
    // la barre pâlit quand on ne s'en sert pas
    this.bar.style.opacity = !show ? '0' : this.bagOpen || this.idle < 6 ? '1' : '0.55';
    // indication sous le point de visée (pannes, étals)
    if (show && hint) { this.hintEl.style.display = 'block'; this.hintEl.innerHTML = esc(hint.title) + (hint.sub ? `<small>${esc(hint.sub)}</small>` : ''); }
    else this.hintEl.style.display = 'none';
    // faim / soif : rien tant que ça va
    const [hs, ts] = this.needsEl.children as unknown as HTMLElement[];
    hs.style.opacity = show && me.hunger < 0.25 ? String(me.hunger < 0.12 ? 1 : 0.6) : '0';
    ts.style.opacity = show && me.thirst < 0.25 ? String(me.thirst < 0.12 ? 1 : 0.6) : '0';
    const low = Math.min(me.hunger, me.thirst);
    this.vignette.style.opacity = String(low < 0.2 ? Math.min(0.85, (0.2 - low) * 6 + 0.25) : 0);
    // anneau de réparation
    if (me.task && show) {
      this.ringEl.style.display = 'block';
      (this.ringEl.querySelector('#ringArc') as SVGCircleElement).setAttribute('stroke-dashoffset', String(88 * (1 - me.task.t / me.task.dur)));
    } else this.ringEl.style.display = 'none';
    // sac
    this.bagEl.style.display = show && this.bagOpen ? 'block' : 'none';
    if (this.bagOpen) {
      for (let i = 0; i < INV_SIZE; i++) { this.fill(this.bagSlots[i], me.inv[i]); this.bagSlots[i].root.classList.toggle('cur', i === this.cursor); }
      const c = me.inv[this.cursor];
      const html = c ? `<b>${esc(ITEMS[c.id].name)}</b>${c.n > 1 ? ` ×${c.n}` : ''} — <i>${esc(ITEMS[c.id].desc)}</i>${c.uses !== undefined ? ` (${c.uses}/${ITEMS[c.id].uses})` : ''}` : '<i>Case vide</i>';
      if (this.infoEl.innerHTML !== html) this.infoEl.innerHTML = html;
    }
  }

  wake() { this.idle = 0; }
}

function div(id: string) { const d = document.createElement('div'); d.id = id; return d; }
function esc(s: string) { return s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!); }
