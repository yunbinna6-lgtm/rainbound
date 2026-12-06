// RAINBOUND — 雨が降ると、僕は空を飛ぶ。 / When it rains, I fly.
import './ui/style.css';
import { Game } from './game/Game';

const app = document.getElementById('app')!;
const game = new Game(app);
(window as unknown as { __game: Game }).__game = game; // (for the console and for the smoke test)
addEventListener('keydown', (e) => { if (e.code === 'Backquote') game.toggleDebug(); });
game.init().catch((e) => {
  console.error(e);
  const msg = document.createElement('div');
  msg.style.cssText = 'position:fixed;inset:auto 0 40px 0;text-align:center;color:#e9eef3;font:14px system-ui;z-index:99';
  msg.textContent = 'RAINBOUND could not start: ' + (e?.message ?? e) + ' — WebGL 2 is required.';
  document.body.appendChild(msg);
});
