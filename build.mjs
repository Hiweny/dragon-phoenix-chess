import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const OUT = 'dist';
fs.rmSync(OUT, { recursive: true, force: true });

await build({
  entryPoints: ['src/main.tsx'],
  bundle: true,
  outdir: OUT,
  entryNames: 'app-[hash]',
  assetNames: 'a/[name]-[hash]',
  publicPath: '/',
  format: 'esm',
  target: ['es2020'],
  jsx: 'automatic',
  loader: {
    '.png': 'dataurl',
    '.webp': 'file',
    '.jpg': 'file',
    '.svg': 'dataurl',
    '.woff2': 'file',
    '.mp3': 'file',
  },
  minify: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'warning',
});

const files = fs.readdirSync(OUT);
const jsFile = files.find((f) => f.endsWith('.js'));
const cssFile = files.find((f) => f.endsWith('.css'));
let html = fs.readFileSync('index.html', 'utf8');

if (jsFile) html = html.replace('/app.js', '/' + jsFile);
if (cssFile) {
  const css = fs.readFileSync(path.join(OUT, cssFile), 'utf8');
  html = html.replace(/<link rel="stylesheet" href="\/app\.css"\s*\/?>/, `<style>${css}</style>`);
  fs.rmSync(path.join(OUT, cssFile), { force: true });
}
fs.writeFileSync(path.join(OUT, 'index.html'), html);

function walk(dir, base = '') {
  const out = [];
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${f.name}` : f.name;
    if (f.isDirectory()) out.push(...walk(path.join(dir, f.name), rel));
    else out.push(rel);
  }
  return out;
}
const outFiles = walk(OUT);
const typeMap = (f) => {
  if (f.endsWith('.html')) return 'text/html; charset=utf-8';
  if (f.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (f.endsWith('.css')) return 'text/css; charset=utf-8';
  if (f.endsWith('.json')) return 'application/json; charset=utf-8';
  if (f.endsWith('.svg')) return 'image/svg+xml';
  if (f.endsWith('.png')) return 'image/png';
  if (f.endsWith('.ico')) return 'image/x-icon';
  if (f.endsWith('.webp')) return 'image/webp';
  if (f.endsWith('.mp3')) return 'audio/mpeg';
  return 'application/octet-stream';
};
const entries = [];
for (const f of outFiles) {
  const buf = fs.readFileSync(path.join(OUT, f));
  entries.push(
    `  ${JSON.stringify('/' + f)}: { t: ${JSON.stringify(typeMap(f))}, b: ${JSON.stringify(buf.toString('base64'))} }`,
  );
}
const mod = `// 由 build.mjs 自动生成，请勿手改\nexport const ASSETS: Record<string, { t: string; b: string }> = {\n${entries.join(',\n')}\n};\n`;
fs.mkdirSync('server', { recursive: true });
fs.writeFileSync('server/assets.generated.ts', mod);

const total = outFiles.reduce((n, f) => n + fs.statSync(path.join(OUT, f)).size, 0);
console.log(`前端构建完成：${outFiles.length} 个文件，共 ${(total / 1024).toFixed(1)} KB`);
