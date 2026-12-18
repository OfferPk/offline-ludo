'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const online = fs.readFileSync(path.join(root, 'www/js/online.js'), 'utf8');
const lobby = fs.readFileSync(path.join(root, 'test/online-lobby.browser.test.js'), 'utf8');
const pkg = fs.readFileSync(path.join(root, 'package.json'), 'utf8');
let checks = 0;
function ok(cond, msg) { assert.ok(cond, msg); checks++; }
function count(haystack, needle) { return haystack.split(needle).length - 1; }

// One shared single-flight lock for all three email-auth requests.
ok(online.includes('var authRequestInFlight = false;'), 'auth single-flight flag exists');
ok(online.includes('function renderAuthActions()'), 'auth actions render through one helper');
ok(online.includes('function setAuthRequestBusy(busy)'), 'busy state setter exists');
ok(online.includes("authPanel.setAttribute('aria-busy', 'true')"), 'pending state is exposed with aria-busy');
ok(online.includes("authPanel.removeAttribute('aria-busy')"), 'aria-busy clears when the request settles');
ok(online.includes("$(id).disabled = authRequestInFlight || !client || !emailPasswordEnabled();"),
  'sign-in, sign-up and reset share the lock and the client/email-auth gate');
ok(online.includes("$('online-email').disabled = authRequestInFlight;"), 'email field disabled while in flight');
ok(online.includes("$('online-password').disabled = authRequestInFlight;"), 'password field disabled while in flight');
ok(count(online, 'renderAuthActions();') >= 2, 'renderAccount and the busy setter both render auth actions');

// Every handler guards, locks before the request, and unlocks in finally so
// success, failure and a synchronous throw all release the controls.
for (const fn of ['signInWithPassword', 'signUpWithPassword', 'requestPasswordReset']) {
  const start = online.indexOf('function ' + fn + '()');
  ok(start >= 0, fn + ' exists');
  const body = online.slice(start, online.indexOf('\n  function ', start + 1));
  ok(body.includes('if (authRequestInFlight) return;'), fn + ' returns early while a request is in flight');
  ok(body.includes('setAuthRequestBusy(true);'), fn + ' locks before sending');
  ok(body.includes('catch (error) { request = Promise.reject(error); }'), fn + ' turns a synchronous throw into a rejection');
  ok(body.includes('.finally(function () { setAuthRequestBusy(false); });'), fn + ' unlocks in finally');
  ok(body.indexOf('if (authRequestInFlight) return;') < body.indexOf('setAuthRequestBusy(true);'),
    fn + ' checks the lock before taking it');
}
ok(count(online, 'if (authRequestInFlight) return;') === 3, 'exactly the three email-auth handlers are guarded');

// Guest/anonymous and recovery flows keep their own paths, untouched by the lock.
ok(online.includes('client.auth.signInAnonymously()'), 'anonymous guest flow still present');
ok(!online.slice(online.indexOf('function updateRecoveredPassword'), online.indexOf('function refreshAccount')).includes('authRequestInFlight'),
  'recovery password update keeps its separate lock');

// Browser regression is wired and exercises duplicate submits/clicks + retry.
ok(pkg.includes('"test:online-auth-guard": "ONLINE_AUTH_GUARD_ONLY=1 node test/online-lobby.browser.test.js"'),
  'auth guard browser script is registered');
ok(pkg.includes('node test/online-auth-guard.test.js'), 'static auth guard test is in the npm chain');
ok(lobby.includes("process.env.ONLINE_AUTH_GUARD_ONLY === '1'"), 'lobby browser test has the auth guard block');
ok(lobby.includes('duplicate form submits start only one sign-in request'), 'duplicate submit regression asserted');
ok(lobby.includes('failed account creation unlocks the controls for retry'), 'sign-up failure unlock asserted');
ok(lobby.includes('failed password reset unlocks the controls for retry'), 'reset failure unlock asserted');

console.log('Online auth single-flight static checks passed (' + checks + ').');
