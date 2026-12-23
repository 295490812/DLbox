import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const outMain = path.resolve('dist-electron/main');
const outPreload = path.resolve('dist-electron/preload');
fs.mkdirSync(outMain, { recursive: true });
fs.mkdirSync(outPreload, { recursive: true });

await esbuild.build({
  entryPoints: ['src/main/index.ts'],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  outfile: path.join(outMain, 'index.js'),
  external: ['electron', '7zip-bin', 'sql.js'],
  sourcemap: true
});

await esbuild.build({
  entryPoints: ['src/preload/index.ts'],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  outfile: path.join(outPreload, 'index.js'),
  external: ['electron'],
  sourcemap: true
});

console.log('Electron main & preload built successfully.');
