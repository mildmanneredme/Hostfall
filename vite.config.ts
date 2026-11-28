import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [preact()],
  // Relative base so the build works from any static host path (GitHub Pages).
  base: './',
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
