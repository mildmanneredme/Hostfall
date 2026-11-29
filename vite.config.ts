import preact from '@preact/preset-vite';
import { resolve } from 'node:path';
import { defineConfig, type Connect, type Plugin } from 'vite';

/** `/bench?scene=clash` works like on Vercel (see vercel.json): it redirects to the `/bench/` page. */
function benchRedirect(): Plugin {
  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    if (req.url && /^\/bench(\?|$)/.test(req.url)) {
      res.statusCode = 302;
      res.setHeader('Location', req.url.replace('/bench', '/bench/'));
      res.end();
      return;
    }
    next();
  };
  return {
    name: 'bench-redirect',
    configureServer: (server) => void server.middlewares.use(middleware),
    configurePreviewServer: (server) => void server.middlewares.use(middleware),
  };
}

export default defineConfig({
  plugins: [preact(), benchRedirect()],
  // Relative base so the build works from any static host path.
  base: './',
  // The sim worker is an ES module worker (it imports shared sim code).
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    sourcemap: true,
    // three.js alone is about 530 kB minified (131 kB gzipped). The real gate is the 250 KB
    // gzipped entry budget in docs/04; this keeps the warning for chunks that grow past three.
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      output: {
        // Named so the bundle report and cache headers say what each chunk is: three.js,
        // and the engine code that the game and the bench page share.
        codeSplitting: {
          groups: [
            // High's post chain and three's post-processing addons stay out of both groups, so
            // the dynamic import() in render/stage.ts gives them a chunk of their own (art doc 1.7).
            { name: 'three', test: /node_modules[\\/]three[\\/](build|src)/ },
            {
              name: 'engine',
              test: /src[\\/](render|sim)[\\/](?!post[\\/]highChain|units[\\/]gltf)/,
            },
          ],
        },
      },
      // The game at / and the benchmark page at /bench/ are separate entries.
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        bench: resolve(import.meta.dirname, 'bench/index.html'),
        nav: resolve(import.meta.dirname, 'nav/index.html'),
        unitLab: resolve(import.meta.dirname, 'unit-lab/index.html'),
      },
    },
  },
});
