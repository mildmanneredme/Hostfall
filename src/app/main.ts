// Placeholder bootstrap. M0-T3 replaces the bare canvas with the three.js renderer.
const root = document.getElementById('app');
if (root) {
  const canvas = document.createElement('canvas');
  canvas.id = 'game';
  root.appendChild(canvas);
}
