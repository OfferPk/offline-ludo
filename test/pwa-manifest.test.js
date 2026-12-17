// PWA install metadata: manifest stays valid, scope-relative (GitHub Pages
// subpath safe), theme-matched, and its icons exist at the declared sizes.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const www = path.join(__dirname, '..', 'www');
const html = fs.readFileSync(path.join(www, 'index.html'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(www, 'manifest.webmanifest'), 'utf8'));
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; console.log('  ok -', m); };

console.log('pwa-manifest.test.js');

const links = html.match(/<link rel="manifest"[^>]*>/g) || [];
ok(links.length === 1, 'exactly one manifest link');
ok(links[0] === '<link rel="manifest" href="manifest.webmanifest">',
  'manifest href is scope-relative (works under the Pages subpath)');

ok(manifest.name === 'Online Ludo', 'manifest name matches the app title');
ok(manifest.short_name === 'Ludo', 'short_name fits a home-screen label');
ok(typeof manifest.description === 'string' && manifest.description.length > 0,
  'description present');
for (const key of ['id', 'start_url', 'scope']) {
  ok(manifest[key] === './', key + ' is scope-relative, not root-absolute');
}
ok(manifest.display === 'standalone', 'installed app opens standalone');
ok(manifest.lang === 'en', 'lang declared');

const themeMeta = html.match(/<meta name="theme-color" content="([^"]+)">/);
ok(!!themeMeta, 'document theme-color meta present');
ok(manifest.theme_color === themeMeta[1], 'manifest theme_color matches document theme');
ok(manifest.background_color === themeMeta[1], 'splash background matches document theme');

// PNG IHDR: width/height are big-endian uint32 at bytes 16..24.
function pngSize(file) {
  const buf = fs.readFileSync(file);
  assert.equal(buf.toString('ascii', 1, 4), 'PNG', file + ' is a PNG');
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2, 'at least two icons declared');
const declared = manifest.icons.map(icon => icon.sizes);
ok(declared.includes('192x192'), '192x192 install icon declared');
ok(declared.includes('512x512'), '512x512 install icon declared');
for (const icon of manifest.icons) {
  ok(!/^(https?:)?\/\//.test(icon.src) && !icon.src.startsWith('/'),
    'icon src scope-relative: ' + icon.src);
  ok(icon.type === 'image/png', 'icon type png: ' + icon.src);
  const file = path.join(www, icon.src);
  ok(fs.existsSync(file), 'icon file exists: ' + icon.src);
  const [w, h] = pngSize(file);
  ok(icon.sizes === w + 'x' + h, 'declared size matches real pixels: ' + icon.src + ' ' + w + 'x' + h);
}

console.log('pwa-manifest.test.js: ' + checks + ' checks passed');
