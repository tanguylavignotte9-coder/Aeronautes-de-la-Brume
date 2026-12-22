import { LocalServer } from '../server/LocalServer';
import { Game } from './Game';

async function boot() {
  const title = document.getElementById('title')!;
  const loading = document.getElementById('loading')!;
  const server = await LocalServer.start();
  const conn = server.connect('joueur-1', 'Capitaine');
  const canvas = document.createElement('canvas');
  document.body.prepend(canvas);
  const game = new Game(conn, canvas);
  loading.textContent = '';
  server.paused = true;

  title.addEventListener('click', () => {
    game.input.lock();
    game.audio.start();
  });
  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === canvas;
    server.paused = !locked;
    title.classList.toggle('hidden', locked);
    if (!locked) title.querySelector('p')!.textContent = 'Pause — cliquez pour reprendre';
  });

  let last = performance.now();
  const loop = (now: number) => {
    requestAnimationFrame(loop);
    if (!game.shouldRender(now)) return;
    const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
    last = now;
    game.frame(dt);
  };
  requestAnimationFrame(loop);
  (window as unknown as { __game: unknown }).__game = { game, server };
}

boot().catch((e) => {
  console.error(e);
  document.getElementById('loading')!.textContent = 'Erreur : ' + (e as Error).message;
});
