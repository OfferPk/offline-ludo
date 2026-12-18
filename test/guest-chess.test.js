'use strict';
// Guest Chess wiring: the no-email local computer game must stay isolated
// from Supabase rooms, accounts and cloud currency, and the signed-in human
// route must stay separate. Browser behaviour lives in
// test/guest-chess.browser.test.js and the online lobby browser test.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
let checks = 0;
function ok(value, message) { assert.ok(value, message); checks++; }

const html = read('www/index.html');
const guest = read('www/js/guest-chess.js');
const discovery = read('www/js/ludo-chess-discovery.js');
const online = read('www/js/online.js');
const chess = read('www/js/chess.js');
const sw = read('www/service-worker.js');
const pkg = read('package.json');

// Home entry is guest-first, one tap, no online lobby in between.
ok(discovery.includes("card.id = 'btn-guest-chess'"), 'home card is the guest Chess entry');
ok(discovery.includes("'Play Chess as Guest'"), 'home card offers guest Chess by name');
ok(discovery.includes("'No email · Computer opponent · No coins'"), 'home card discloses no email and no currency');
ok(discovery.includes('window.GuestChess.start()'), 'home card starts the local guest game directly');
ok(!discovery.includes('btn-online-chess'), 'the old online-first Chess card is gone');

// Guest screen + auth-panel option exist exactly once.
for (const id of ['guest-chess-screen', 'guest-chess-board', 'guest-chess-online',
                  'guest-chess-new', 'guest-chess-home', 'guest-chess-claim-draw',
                  'online-guest-chess-option', 'online-guest-chess', 'online-email-signup-note']) {
  ok((html.match(new RegExp('id="' + id + '"', 'g')) || []).length === 1, 'exactly one #' + id);
}
ok(html.includes('cannot replace the computer in this game'), 'UI does not promise live human takeover');
ok(html.includes('js/guest-chess.js?v=1.9.6'), 'guest script is loaded with the current cache-bust');
ok(html.indexOf('js/ludo-chess-discovery.js') < html.indexOf('js/guest-chess.js'), 'guest script loads after the discovery card script');

// Local isolation: no Supabase, storage, network or currency surface in code
// (comments may name what the guest game deliberately avoids).
const guestCode = guest.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
for (const banned of ['supabase', 'localStorage', 'sessionStorage', 'fetch(', 'XMLHttpRequest', 'wallet', 'coins']) {
  ok(!guestCode.toLowerCase().includes(banned.toLowerCase()), 'guest game code has no ' + banned + ' surface');
}
ok(guest.includes('window.GuestChess'), 'guest game exposes its start/snapshot handle');
ok(!guest.includes("getElementById('btn-guest-chess').addEventListener"), 'home card is not double-bound (discovery calls start)');
ok(guest.includes('chooseComputerMove'), 'computer reply comes from the shared Chess engine');
ok(chess.includes('chooseComputerMove: chooseComputerMove'), 'Chess engine exports the computer move chooser');

// Chess mode in the online lobby: signup hidden, guest option + sign-in kept.
ok(online.includes('function updateChessAuthControls()'), 'online lobby has Chess auth controls');
ok(online.includes("$('online-signup').classList.toggle('hidden', chessMode)"), 'account creation hides only in Chess mode');
ok(online.includes("$('online-guest-chess-option').classList.toggle('hidden', !chessMode)"), 'guest option shows only in Chess mode');
ok((online.match(/updateChessAuthControls\(\);/g) || []).length >= 2, 'auth controls refresh on account render and mode change');

// Offline shell precaches the new script so guest Chess works offline.
ok(sw.includes("'./js/guest-chess.js'"), 'service worker precaches guest-chess.js');

// Test wiring.
ok(pkg.includes('"test:guest-chess": "node test/guest-chess.browser.test.js"'), 'guest browser test script exists');
ok(pkg.includes('node test/guest-chess.test.js'), 'guest static test runs in npm test');

console.log('\nGuest Chess wiring tests passed (' + checks + ' checks).');
