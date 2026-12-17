/** Clavier/souris. Utilise event.code : ZQSD (AZERTY) et WASD (QWERTY) marchent tous deux. */
export class Input {
  keys = new Set<string>();
  yaw = 0;
  pitch = 0;
  lmb = false;
  rmb = false;
  locked = false;
  sensitivity = 0.0022;
  private presses: ('use+' | 'use-' | 'interact')[] = [];
  private wheel = 0;

  constructor(private el: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'KeyE' || e.code === 'KeyF') this.presses.push('interact');
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.lmb = this.rmb = false; });
    addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.yaw -= e.movementX * this.sensitivity;
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - e.movementY * this.sensitivity));
    });
    addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) { this.lmb = true; this.presses.push('use+'); }
      if (e.button === 2) { this.rmb = true; this.presses.push('use-'); }
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.lmb = false;
      if (e.button === 2) this.rmb = false;
    });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('wheel', (e) => { if (this.locked) this.wheel += Math.sign(-e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === this.el; if (!this.locked) { this.keys.clear(); this.lmb = this.rmb = false; } });
  }

  lock() { void this.el.requestPointerLock(); }

  axis(neg: string, pos: string) { return (this.keys.has(pos) ? 1 : 0) - (this.keys.has(neg) ? 1 : 0); }

  takePresses() { const p = this.presses; this.presses = []; return p; }
  takeWheel() { const w = this.wheel; this.wheel = 0; return w; }
}
