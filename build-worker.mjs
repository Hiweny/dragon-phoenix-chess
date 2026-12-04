import { build } from 'esbuild';
await build({
  entryPoints: ['server/room.ts'],
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  outfile: 'server/worker.js',
  logLevel: 'warning',
});
console.log('worker 打包完成');
