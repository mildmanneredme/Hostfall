import preact from '@preact/preset-vite';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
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

/**
 * Writes `sw.js` next to the built game: the template plus the list of every file the game needs
 * offline (the dev pages bench, nav and unit-lab with their chunks, source maps, and everything
 * under assets/lab/, where `assetFileNames` sends any asset imported from src/devtools, are left out) and a version
 * hash of their contents, so a new build is a new cache and triggers the update prompt.
 */
export function offlineWorker(): Plugin {
  let outDir = 'dist';
  return {
    name: 'offline-worker',
    apply: 'build',
    configResolved: (config) => void (outDir = resolve(config.root, config.build.outDir)),
    closeBundle() {
      const files: string[] = [];
      const walk = (dir: string): void => {
        for (const name of readdirSync(dir).sort()) {
          const path = join(dir, name);
          if (statSync(path).isDirectory()) walk(path);
          else files.push(relative(outDir, path).split('\\').join('/'));
        }
      };
      walk(outDir);
      const wanted = files.filter(
        (f) =>
          f !== 'sw.js' &&
          !f.endsWith('.map') &&
          !/^(bench|nav|unit-lab)\//.test(f) &&
          !f.startsWith('assets/unit-lab/') &&
          !f.startsWith('assets/lab/') &&
          !/^assets\/(bench|nav|unitLab|hyper3d|warden|cad)-/.test(f) &&
          !f.startsWith('assets/units/sample-'),
      );
      const hash = createHash('sha1');
      for (const f of wanted) hash.update(f).update(readFileSync(join(outDir, f)));
      const list = ['./', ...wanted].map((f) => (f === './' ? f : `./${f}`));
      const template = readFileSync(resolve(import.meta.dirname, 'scripts/sw.template.js'), 'utf8');
      writeFileSync(
        join(outDir, 'sw.js'),
        template
          .replace('__VERSION__', hash.digest('hex').slice(0, 12))
          .replace('__PRECACHE__', JSON.stringify(list, null, 2)),
      );
    },
  };
}

export default defineConfig({
  plugins: [preact(), benchRedirect(), offlineWorker()],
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
        // Assets imported from src/devtools (unit-lab models and textures) go to assets/lab/, which
        // the offline worker never precaches. Sorting by origin means no model pull request has to
        // extend a list of file-name prefixes.
        assetFileNames: (asset) =>
          asset.originalFileNames.some((n) => /(^|[\\/])src[\\/]devtools[\\/]/.test(n))
            ? 'assets/lab/[name]-[hash][extname]'
            : 'assets/[name]-[hash][extname]',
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
