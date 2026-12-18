'use strict';
// Regression pin: PRIVACY.md and www/privacy.html must stay aligned with each
// other and with the shipped app version, so the notices cannot silently go
// stale again (PR #104 residual: MD was stuck at Oct 4 2026 without the Chess
// disclosure while the HTML said version 1.9.2 against a 1.9.6 app).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const md = fs.readFileSync(path.join(root, 'PRIVACY.md'), 'utf8');
const html = fs.readFileSync(path.join(root, 'www', 'privacy.html'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
let checks = 0;
function ok(value, message) { assert.ok(value, message); checks++; }

const DATE = 'December 18, 2026';
for (const [name, text] of [['PRIVACY.md', md], ['www/privacy.html', html]]) {
  ok(text.includes('Last updated: ' + DATE), name + ' carries the current revision date ' + DATE);
  ok(text.includes('App version covered: ' + pkg.version),
    name + ' version covered matches package.json version ' + pkg.version);
  // Disclosures that must be present in BOTH notices (app-behaviour aligned).
  const required = [
    ['Online Ludo Chess', 'Online Chess disclosure'],
    ['chess-board position', 'shared chess-board position'],
    ['server-validated moves', 'server-validated chess moves'],
    ['draw offers', 'chess draw offers'],
    ['local Wi-Fi', 'local Wi-Fi two-device play'],
    ['WebRTC', 'WebRTC transport'],
    ['JSON backup file', 'save export/restore'],
    ['virtual-coin entry fee', 'conditional coins entry fee'],
    ['never charged in real money', 'entry fee never real money'],
    ['fictional demo names', 'Community preview is fictional'],
    ['Retention, deletion and your choices', 'retention/deletion section'],
    ['no in-app account-deletion button', 'honest account-deletion state'],
    ['Google AdMob', 'AdMob advertising'],
    ['Supabase Auth', 'Supabase Auth'],
  ];
  for (const [needle, label] of required) {
    ok(text.includes(needle), name + ' discloses: ' + label);
  }
  ok(!text.includes('October 4, 2026'), name + ' has no stale October date');
  ok(!text.includes('App version covered: 1.9.2'), name + ' has no stale 1.9.2 version');
}
console.log('privacy-notices: ' + checks + ' checks passed');
