import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

export const buildOptions = {
  absWorkingDir: fileURLToPath(new URL('..', import.meta.url)),
  entryPoints: { menu: 'frontend/menu.jsx', admin: 'frontend/admin.jsx' },
  outdir: '.build',
  bundle: true,
  format: 'esm',
  jsx: 'automatic',
  minify: true
};

if (process.argv[1] === fileURLToPath(import.meta.url)) await build(buildOptions);
