// Offline shell: the service worker precache list must cover every local
// asset index.html (and its CSS) references — including the install
// manifest and icons — so the cached shell never goes stale against main.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const www = path.join(__dirname, '..', 'www');
const html = fs.readFileSync(path.join(www, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(www, 'service-worker.js'), 'utf8');
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; console.log('  ok -', m); };

console.log('offline-shell.test.js');

// Registration: secure contexts only, scope-relative worker URL.
ok(html.includes("navigator.serviceWorker.register('service-worker.js')"),
  'index registers the scope-relative service worker');
ok(html.includes("location.protocol === 'https:'") && html.includes("'localhost'"),
  'registration limited to https / localhost secure contexts');
ok((html.match(/serviceWorker\.register/g) || []).length === 1, 'exactly one registration');

const block = sw.match(/const SHELL_ASSETS = \[([\s\S]*?)\];/);
ok(!!block, 'SHELL_ASSETS list present');
const assets = [...block[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
ok(assets.length > 20, 'shell asset inventory found (' + assets.length + ')');
ok(new Set(assets).size === assets.length, 'no duplicate shell assets');
ok(assets.every(a => a.startsWith('./')), 'all shell assets scope-relative');

for (const asset of assets) {
  if (asset === './') continue;
  ok(fs.existsSync(path.join(www, asset.slice(2))), 'precached file exists: ' + asset);
}

// Every local css/js/icon/manifest reference in index.html is precached.
const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
  .map(m => m[1].split('?')[0])
  .filter(u => !/^(https?:)?\/\//.test(u) && !u.startsWith('data:') && !u.startsWith('#'));
for (const ref of new Set(refs)) {
  ok(assets.includes('./' + ref), 'index reference precached: ' + ref);
}

// Install metadata rides in the shell cache too.
for (const extra of ['./', './index.html', './privacy.html', './manifest.webmanifest',
  './icon.png', './icons/icon-192.png']) {
  ok(assets.includes(extra), 'shell includes ' + extra);
}

// Images the stylesheets pull in must also work offline.
for (const css of refs.filter(r => r.endsWith('.css'))) {
  const text = fs.readFileSync(path.join(www, css), 'utf8');
  for (const m of text.matchAll(/url\("?([^")]+)"?\)/g)) {
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(css), m[1].split('?')[0]));
    ok(assets.includes('./' + target), 'css image precached: ' + target);
  }
}

// Safety rails: never cache authenticated or backend traffic.
ok(sw.includes("request.headers.has('authorization')"), 'authorized requests never cached');
ok(/auth\|rest\|storage\|realtime\|functions/.test(sw), 'backend paths excluded from cache');
ok(sw.includes("request.method !== 'GET'"), 'non-GET requests never cached');
ok(sw.includes('no-store|private'), 'no-store/private responses never cached');
ok(sw.includes("CACHE_PREFIX = 'crossfour-shell-'"), 'versioned cache prefix present');

console.log('offline-shell.test.js: ' + checks + ' checks passed');
