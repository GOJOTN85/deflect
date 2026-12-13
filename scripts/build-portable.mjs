/**
 * Builds the portable bundle used by the APK and the downloadable ZIP.
 *
 * Vite tags the IIFE entry as a module script; a module script will not load
 * over file:// and its `crossorigin` attribute turns the request into a CORS
 * one that also fails. Since the bundle is a classic IIFE we strip both so the
 * game runs from an https origin, a static host, or a plain double-click.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const ROOT = new URL('..', import.meta.url).pathname;
process.chdir(ROOT);

const vite = existsSync('node_modules/.bin/vite') ? 'node_modules/.bin/vite' : 'vite';
execFileSync(vite, ['build', '--config', 'vite.config.portable.ts'], { stdio: 'inherit' });

const htmlPath = 'dist-portable/index.html';
let html = readFileSync(htmlPath, 'utf8');
const before = html;
html = html
  // a module script is deferred implicitly; a classic script is not, so the
  // bundle would run before <canvas> exists. `defer` restores that ordering.
  .replace(/<script type="module" crossorigin/g, '<script defer')
  .replace(/<script type="module"/g, '<script defer')
  .replace(/<link rel="modulepreload"[^>]*>/g, '')
  .replace(/ crossorigin/g, '');

if (html !== before) writeFileSync(htmlPath, html);

const js = readFileSync('dist-portable/assets/game.js', 'utf8');
if (/^\s*(import|export)\s/m.test(js)) {
  throw new Error('portable bundle still uses ES modules — it will not run from file://');
}
if (!/<script defer src="\.\/assets\/game\.js">/.test(html)) {
  throw new Error('index.html does not defer the bundle with a relative path');
}
if (!/href="\.\/assets\/style\.css"/.test(html)) {
  throw new Error('index.html does not reference the stylesheet with a relative path');
}

console.log('✓ portable build ready in dist-portable/');
