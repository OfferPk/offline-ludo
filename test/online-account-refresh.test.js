'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const online = fs.readFileSync(path.join(__dirname, '..', 'www', 'js', 'online.js'), 'utf8');
const pkg = fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8');

assert.match(online, /var accountRefreshSequence = 0;/, 'account refreshes carry a monotonic sequence');
assert.match(online, /function clearAccountChannels\(\) \{\s+clearRoomChannel\(\);\s+accountRefreshSequence\+\+;/,
  'clearing account channels invalidates in-flight profile/wallet reads');
assert.match(online, /if \(!client \|\| !currentUser \|\| isAnonymousUser\(\)\) \{\s+accountRefreshSequence\+\+;/,
  'signed-out or anonymous refresh invalidates in-flight account reads');
assert.match(online, /var requestedSequence = \+\+accountRefreshSequence;\s+refreshOnlineStakeCapability\(\);/,
  'each refresh claims the newest sequence before reading profile and wallet');
const guards = online.match(/if \(requestedSequence !== accountRefreshSequence \|\| !currentUser \|\| currentUser\.id !== requestedUserId\) return;/g) || [];
assert.equal(guards.length, 2, 'both the success and error paths ignore stale refreshes');
assert.ok(online.indexOf('requestedSequence !== accountRefreshSequence') < online.indexOf("$('online-profile-name').value = profile.display_name"),
  'the stale guard runs before any profile or wallet UI write');
assert.match(pkg, /"test:online-account-refresh": "node test\/online-account-refresh\.browser\.test\.js"/,
  'the mocked browser regression stays runnable by name');

console.log('Online account-refresh tests passed (stale profile/wallet reads and errors are ignored).');
