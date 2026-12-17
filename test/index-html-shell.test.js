// index.html shell: install/share metadata, noscript fallback, toast live
// region, explicit button types and decorative icon SVGs stay in place.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'www', 'index.html'), 'utf8');
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; console.log('  ok -', m); };

console.log('index-html-shell.test.js');

// Mobile web-app / installed-app metadata.
for (const meta of [
  '<meta name="mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">',
  '<meta name="apple-mobile-web-app-title" content="Online Ludo">',
  '<meta name="color-scheme" content="dark light">',
  '<meta name="format-detection" content="telephone=no">',
]) ok(html.includes(meta), 'head meta: ' + meta);

// Link-share preview metadata points at the live Pages site and its icon.
ok(html.includes('<meta property="og:title" content="Online Ludo">'), 'og:title present');
ok(/<meta property="og:description" content="[^"]+">/.test(html), 'og:description present');
ok(html.includes('<meta property="og:url" content="https://offerpk.github.io/offline-ludo/">'), 'og:url is the Pages site');
ok(html.includes('<meta property="og:image" content="https://offerpk.github.io/offline-ludo/icon.png">'), 'og:image is the Pages icon');
ok(html.includes('<meta name="twitter:card" content="summary">'), 'twitter:card present');

// No-JavaScript fallback explains itself in English and Roman Urdu.
const noscript = html.match(/<noscript>([\s\S]*?)<\/noscript>/);
ok(!!noscript, 'noscript fallback present');
ok(/needs JavaScript/.test(noscript[1]) && /JavaScript zaroori hai/.test(noscript[1]), 'noscript message is bilingual');

// Toast messages are announced to screen readers.
ok(html.includes('<div id="toast" class="toast hidden" role="status" aria-live="polite" aria-atomic="true"></div>'),
  'toast is a polite atomic live region');

// Every button declares its type; only the three form buttons submit.
const buttons = html.match(/<button[^>]*>/g) || [];
ok(buttons.length > 100, 'button inventory found (' + buttons.length + ')');
ok(buttons.every(b => /\btype="(button|submit)"/.test(b)), 'every button has an explicit type');
ok(buttons.filter(b => b.includes('type="submit"')).length === 3, 'exactly the three form buttons submit');

// Decorative icons inside aria-labelled buttons stay out of the a11y tree.
for (const id of ['btn-setup-back', 'btn-home', 'btn-game-settings', 'btn-undo', 'btn-chat']) {
  const re = new RegExp('<button id="' + id + '"[^>]*><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">');
  ok(re.test(html), id + ' icon svg is decorative');
}

// Structural invariants the audit verified: no duplicate ids, aria refs resolve.
const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
ok(new Set(ids).size === ids.length, 'no duplicate ids (' + ids.length + ' ids)');
const idSet = new Set(ids);
for (const attr of ['aria-labelledby', 'aria-describedby', 'aria-controls']) {
  const refs = [...html.matchAll(new RegExp(attr + '="([^"]+)"', 'g'))].flatMap(m => m[1].split(/\s+/));
  ok(refs.every(r => idSet.has(r)), attr + ' references all resolve (' + refs.length + ')');
}

console.log('index-html-shell.test.js: ' + checks + ' checks passed');
