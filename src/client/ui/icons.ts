import { ITEMS, type ItemId } from '../../shared/sim/items';

const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');

/** Petites icônes dessinées à la main (canvas 2D), pour la barre d'objets et le sac. */
export function drawIcon(g: CanvasRenderingContext2D, id: ItemId, S: number) {
  const d = ITEMS[id];
  const col = hex(d.color);
  g.save();
  g.clearRect(0, 0, S, S);
  g.translate(S / 2, S / 2);
  g.scale(S / 64, S / 64);
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = '#1a120a'; g.lineWidth = 2.5; g.fillStyle = col;
  const shape = (f: () => void) => { g.beginPath(); f(); g.fill(); g.stroke(); };
  switch (id) {
    case 'pain':
      shape(() => g.ellipse(0, 4, 24, 14, 0, Math.PI, 0)); g.fillRect(-24, 3, 48, 8); g.strokeRect(-24, 3, 48, 8);
      g.strokeStyle = '#7a4a1a'; for (const x of [-10, 0, 10]) { g.beginPath(); g.moveTo(x - 4, -6); g.lineTo(x + 4, 0); g.stroke(); }
      break;
    case 'saucisson':
      g.lineWidth = 16; g.strokeStyle = col; g.beginPath(); g.arc(0, 18, 28, -2.6, -0.5); g.stroke();
      g.fillStyle = '#e8d8c0'; for (const [x, y] of [[-8, -8], [6, -9], [16, -2]]) { g.beginPath(); g.arc(x, y, 1.6, 0, 7); g.fill(); }
      break;
    case 'pomme':
      shape(() => g.arc(0, 4, 18, 0, Math.PI * 2));
      g.strokeStyle = '#4a2a10'; g.beginPath(); g.moveTo(0, -12); g.lineTo(3, -22); g.stroke();
      g.fillStyle = '#5a8a2a'; g.beginPath(); g.ellipse(9, -18, 7, 3.5, -0.4, 0, 7); g.fill();
      break;
    case 'conserve':
      shape(() => g.rect(-16, -18, 32, 38)); g.fillStyle = '#c84a2a'; g.fillRect(-16, -8, 32, 16); g.strokeRect(-16, -8, 32, 16);
      g.beginPath(); g.ellipse(0, -18, 16, 4, 0, 0, 7); g.fillStyle = '#b0b0a8'; g.fill(); g.stroke();
      break;
    case 'eau': case 'biere':
      shape(() => { g.moveTo(-7, -26); g.lineTo(7, -26); g.lineTo(7, -14); g.lineTo(13, -6); g.lineTo(13, 26); g.lineTo(-13, 26); g.lineTo(-13, -6); g.lineTo(-7, -14); g.closePath(); });
      g.fillStyle = id === 'eau' ? '#e8f0f0' : '#e8d8a0'; g.fillRect(-13, 2, 26, 12); g.strokeRect(-13, 2, 26, 12);
      g.fillStyle = '#5a3a1a'; g.fillRect(-6, -30, 12, 5);
      break;
    case 'thermos':
      shape(() => g.rect(-11, -20, 22, 46)); g.fillStyle = '#2a2a24'; g.fillRect(-13, -28, 26, 9); g.strokeRect(-13, -28, 26, 9);
      g.fillStyle = '#b8a060'; g.fillRect(-11, 4, 22, 4);
      break;
    case 'cle':
      g.lineWidth = 9; g.strokeStyle = col; g.beginPath(); g.moveTo(-18, 20); g.lineTo(10, -8); g.stroke();
      g.fillStyle = col; g.beginPath(); g.arc(14, -12, 12, 0, 7); g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#1a120a'; g.stroke();
      g.fillStyle = '#20180c'; g.fillRect(12, -26, 8, 14);
      break;
    case 'marteau':
      g.lineWidth = 7; g.strokeStyle = '#8a6030'; g.beginPath(); g.moveTo(-14, 24); g.lineTo(8, -8); g.stroke();
      g.save(); g.rotate(0.6); g.fillStyle = '#6a6a70'; g.fillRect(-4, -30, 30, 12); g.lineWidth = 2.5; g.strokeStyle = '#1a120a'; g.strokeRect(-4, -30, 30, 12); g.restore();
      break;
    case 'aiguille':
      g.fillStyle = '#e0d0a8'; g.beginPath(); g.arc(-6, 6, 14, 0, 7); g.fill(); g.stroke();
      g.strokeStyle = '#a08050'; g.lineWidth = 1.5; for (let i = -12; i < 14; i += 4) { g.beginPath(); g.moveTo(-18, 6 + i * 0.3); g.lineTo(6, 6 + i * 0.3 - 6); g.stroke(); }
      g.strokeStyle = '#c0c0c8'; g.lineWidth = 3; g.beginPath(); g.moveTo(4, 12); g.lineTo(24, -22); g.stroke();
      break;
    case 'burette':
      shape(() => g.ellipse(-4, 12, 16, 12, 0, 0, 7));
      g.lineWidth = 4; g.strokeStyle = col; g.beginPath(); g.moveTo(4, 2); g.lineTo(24, -24); g.stroke();
      g.lineWidth = 2.5; g.strokeStyle = '#1a120a'; g.beginPath(); g.arc(-18, 6, 8, 1.4, 4.6); g.stroke();
      break;
    case 'joint':
      g.lineWidth = 9; g.strokeStyle = '#2a2a2a'; g.beginPath(); g.arc(0, 0, 18, 0, 7); g.stroke();
      g.lineWidth = 1.5; g.strokeStyle = '#6a6a6a'; g.beginPath(); g.arc(0, 0, 22, 0, 7); g.stroke(); g.beginPath(); g.arc(0, 0, 14, 0, 7); g.stroke();
      break;
    case 'rustine':
      g.save(); g.rotate(-0.2); shape(() => g.rect(-20, -16, 40, 32));
      g.setLineDash([4, 3]); g.strokeStyle = '#8a6a3a'; g.strokeRect(-15, -11, 30, 22); g.restore();
      break;
    case 'tole':
      shape(() => g.rect(-22, -16, 44, 32)); g.fillStyle = '#3a2a1a'; for (const [x, y] of [[-16, -10], [16, -10], [-16, 10], [16, 10], [0, -10], [0, 10]]) { g.beginPath(); g.arc(x, y, 2.4, 0, 7); g.fill(); }
      break;
    case 'fusible':
      shape(() => g.rect(-8, -20, 16, 40)); g.fillStyle = '#b08a40'; g.fillRect(-10, -26, 20, 8); g.fillRect(-10, 18, 20, 8);
      g.strokeRect(-10, -26, 20, 8); g.strokeRect(-10, 18, 20, 8);
      break;
    case 'lanterne':
      g.fillStyle = '#ffd070'; g.fillRect(-11, -12, 22, 26);
      g.strokeRect(-11, -12, 22, 26); g.fillStyle = col; g.fillRect(-14, 14, 28, 7); g.strokeRect(-14, 14, 28, 7);
      g.fillRect(-12, -19, 24, 7); g.strokeRect(-12, -19, 24, 7); g.beginPath(); g.arc(0, -22, 8, Math.PI, 0); g.stroke();
      break;
    case 'longuevue':
      g.save(); g.rotate(-0.5); g.fillStyle = col;
      g.fillRect(-28, -5, 20, 10); g.strokeRect(-28, -5, 20, 10); g.fillRect(-9, -7, 20, 14); g.strokeRect(-9, -7, 20, 14); g.fillStyle = '#3a2a1a'; g.fillRect(11, -9, 16, 18); g.strokeRect(11, -9, 16, 18); g.restore();
      break;
    case 'montre':
      shape(() => g.arc(0, 4, 20, 0, 7)); g.fillStyle = '#f4ecd8'; g.beginPath(); g.arc(0, 4, 15, 0, 7); g.fill();
      g.strokeStyle = '#1a120a'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, 4); g.lineTo(0, -7); g.moveTo(0, 4); g.lineTo(7, 7); g.stroke();
      g.fillStyle = col; g.beginPath(); g.arc(0, -19, 4, 0, 7); g.fill(); g.stroke();
      break;
    case 'boussole':
      shape(() => g.arc(0, 0, 22, 0, 7)); g.fillStyle = '#f0e8d0'; g.beginPath(); g.arc(0, 0, 17, 0, 7); g.fill();
      g.fillStyle = '#b02a1a'; g.beginPath(); g.moveTo(0, -15); g.lineTo(4, 0); g.lineTo(-4, 0); g.fill();
      g.fillStyle = '#3a3a3a'; g.beginPath(); g.moveTo(0, 15); g.lineTo(4, 0); g.lineTo(-4, 0); g.fill();
      break;
    default: // disques
      g.fillStyle = '#141414'; g.beginPath(); g.arc(0, 0, 25, 0, 7); g.fill(); g.stroke();
      g.strokeStyle = '#3a3a3a'; g.lineWidth = 1; for (const r of [12, 16, 20]) { g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke(); }
      g.fillStyle = id === 'disque_valse' ? '#c0505a' : id === 'disque_java' ? '#4a7ab0' : '#d0a040'; g.beginPath(); g.arc(0, 0, 8, 0, 7); g.fill();
  }
  g.restore();
}
