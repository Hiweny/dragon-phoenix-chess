import { build } from 'esbuild';

const common = {
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  logLevel: 'warning',
};

await build({ ...common, entryPoints: ['src/lib/game/engine.ts'], outfile: 'tests/engine.mjs' });
await build({ ...common, entryPoints: ['src/lib/game/geometry.ts'], outfile: 'tests/geometry.mjs' });
console.log('engine build ok');
