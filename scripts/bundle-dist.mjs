/**
 * Produces two "just play it" artefacts from the portable build:
 *
 *   1. deflect-<version>.html — one self-contained file, CSS and JS inlined.
 *   2. Deflect-<version>-play.zip — a flat archive: index.html at the top level.
 *
 * The version comes from package.json, so bumping it there renames both.
 *
 * Both work by double-clicking: no server, no build step, no folder hunting.
 */
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const ROOT = new URL('..', import.meta.url).pathname;
const VERSION = JSON.parse(readFileSync('package.json', 'utf8')).version.replace(/\.0$/, '');
const SINGLE = `release/deflect-${VERSION}.html`;
const ZIP = `release/Deflect-${VERSION}-play.zip`;
process.chdir(ROOT);

const html = readFileSync('dist-portable/index.html', 'utf8');
const js = readFileSync('dist-portable/assets/game.js', 'utf8');
const css = readFileSync('dist-portable/assets/style.css', 'utf8');

if (/<\/script/i.test(js)) throw new Error('bundle contains a literal </script — cannot inline safely');

const icon = readFileSync('dist-portable/favicon.svg', 'utf8').replace(/\n/g, '');
const iconUri = `data:image/svg+xml;base64,${Buffer.from(icon).toString('base64')}`;

const single = html
  .replace(/<link rel="stylesheet"[^>]*>/, `<style>\n${css}\n</style>`)
  .replace(/\s*<script defer src="\.\/assets\/game\.js"><\/script>/, '')
  .replace('href="./favicon.svg" />', `href="${iconUri}" />`)
  .replace('href="./favicon.svg" />', `href="${iconUri}" />`)
  .replace('</body>', `  <script>\n${js}\n  </script>\n</body>`);

if (/src="\.\/assets\/game\.js"/.test(single)) throw new Error('script tag survived inlining');
if (!/<\/body>/.test(single)) throw new Error('no body close tag to anchor the inline script');
if (/href="\.\/favicon/.test(single)) throw new Error('icon still points at an external file');

writeFileSync(SINGLE, single);

// Flat playable folder: index.html sits at the archive root.
const flat = '.tmp/play';
execFileSync('rm', ['-rf', flat]);
mkdirSync(`${flat}/assets`, { recursive: true });
writeFileSync(`${flat}/index.html`, html);
copyFileSync('dist-portable/assets/game.js', `${flat}/assets/game.js`);
copyFileSync('dist-portable/assets/style.css', `${flat}/assets/style.css`);
copyFileSync('dist-portable/favicon.svg', `${flat}/favicon.svg`);
execFileSync('rm', ['-f', ZIP]);
execFileSync('zip', ['-q', '-r', '-9', `${ROOT}${ZIP}`, '.'], { cwd: flat });

console.log(`✓ ${SINGLE}`);
console.log(`✓ ${ZIP} (flat)`);
