import './style.css';
import { BlackHoleRenderer } from './engine/BlackHoleRenderer';
import { ControlDrawer } from './ui/ControlDrawer';

const canvas = document.getElementById('viewport');
const hudRoot = document.getElementById('hud-root');

if (!(canvas instanceof HTMLCanvasElement) || !(hudRoot instanceof HTMLElement)) {
  throw new Error('Failed to initialize viewport or HUD container.');
}

let drawer: ControlDrawer | null = null;
const renderer = new BlackHoleRenderer(canvas, (snapshot) => {
  drawer?.updateTelemetry(snapshot);
});
drawer = new ControlDrawer(hudRoot, renderer);

renderer.start();

window.addEventListener('beforeunload', () => {
  drawer?.dispose();
  renderer.dispose();
});
