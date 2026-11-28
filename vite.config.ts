import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so the build works from any static host path (GitHub Pages).
  base: './',
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
