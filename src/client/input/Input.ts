/** Clavier/souris. Utilise event.code : ZQSD (AZERTY) et WASD (QWERTY) marchent tous deux. */
export class Input {
  keys = new Set<string>();
  yaw = 0;
  pitch = 0;
  lmb = false;
  /** Clic droit maintenu : longue-vue (zoom). */
  rmb = false;
  /** Facteur appliqué à la sensibilité (réduit pendant le zoom). */
  sensScale = 1;
  locked = false;
  sensitivity = 0.0022;
  /** Pendant un glissé de commande, la souris déplace la commande et non le regard. */
  dragging = false;
  private dragDX = 0;
  private dragDY = 0;
  private presses: ('click' | 'interact')[] = [];
  private codes: string[] = [];
  private wheel = 0;

  constructor(private el: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      this.codes.push(e.code);
      if (e.code === 'KeyE') this.presses.push('interact');
      if (e.code === 'Space' || e.code === 'Tab' || e.code.startsWith('Arrow')) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.release());
    addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      if (this.dragging) { this.dragDX += e.movementX; this.dragDY += e.movementY; return; }
      const k = this.sensitivity * this.sensScale;
      this.yaw -= e.movementX * k;
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - e.movementY * k));
    });
    addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) { this.lmb = true; this.presses.push('click'); }
      if (e.button === 2) this.rmb = true;
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) { this.lmb = false; this.dragging = false; }
      if (e.button === 2) this.rmb = false;
    });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('wheel', (e) => { if (this.locked) this.wheel += Math.sign(-e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === this.el; if (!this.locked) this.release(); });
  }

  private release() { this.keys.clear(); this.lmb = false; this.rmb = false; this.dragging = false; this.dragDX = this.dragDY = 0; }

  lock() { void this.el.requestPointerLock(); }

  axis(neg: string, pos: string) { return (this.keys.has(pos) ? 1 : 0) - (this.keys.has(neg) ? 1 : 0); }

  takePresses() { const p = this.presses; this.presses = []; return p; }
  /** Touches enfoncées depuis la dernière image (event.code). */
  takeCodes() { const c = this.codes; this.codes = []; return c; }
  takeWheel() { const w = this.wheel; this.wheel = 0; return w; }
  takeDrag() { const d = { dx: this.dragDX, dy: this.dragDY }; this.dragDX = this.dragDY = 0; return d; }
}
