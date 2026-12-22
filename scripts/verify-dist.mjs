import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const distDir = path.join(root, 'dist');
const distIndexPath = path.join(distDir, 'index.html');
const distManifestPath = path.join(distDir, 'manifest.webmanifest');
const distSwPath = path.join(distDir, 'sw.js');
const publicIndexPath = path.join(root, 'public', 'index.html');
const distSrcMainPath = path.join(distDir, 'src', 'main.tsx');

function fail(msg) {
  console.error(`[verify:dist] FAILED: ${msg}`);
  process.exit(1);
}

if (!fs.existsSync(distIndexPath)) fail('dist/index.html is missing.');
if (!fs.existsSync(distManifestPath)) fail('dist/manifest.webmanifest is missing.');
if (!fs.existsSync(distSwPath)) fail('dist/sw.js is missing.');
if (fs.existsSync(publicIndexPath)) fail('public/index.html must NOT exist (could overwrite dist/index.html).');
if (fs.existsSync(distSrcMainPath)) fail('dist/src/main.tsx must NOT exist in compiled output.');

const html = fs.readFileSync(distIndexPath, 'utf8');
if (html.includes('src/main.tsx') || html.includes('/src/main.tsx')) {
  fail('dist/index.html still references uncompiled src/main.tsx.');
}
if (html.includes('@vite/client')) {
  fail('dist/index.html still references @vite/client.');
}
if (/["']\/assets\//.test(html)) {
  fail('dist/index.html contains root-relative /assets/ instead of /3D-file-open/assets/.');
}
if (!html.includes('/3D-file-open/assets/')) {
  fail('dist/index.html is missing compiled /3D-file-open/assets/ bundle references.');
}

const assetMatches = [...html.matchAll(/\/3D-file-open\/assets\/([^"'\s>]+)/g)].map((m) => m[1]);
if (assetMatches.length === 0) {
  fail('No compiled JS/CSS bundle files referenced in dist/index.html.');
}
for (const file of assetMatches) {
  const full = path.join(distDir, 'assets', file);
  if (!fs.existsSync(full)) {
    fail(`Referenced bundle missing on disk: dist/assets/${file}`);
  }
}

console.log(
  `[verify:dist] PASSED: dist/index.html clean (${assetMatches.length} bundles verified under /3D-file-open/assets/, zero src/main.tsx).`,
);
