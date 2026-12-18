'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const online = fs.readFileSync(path.join(__dirname, '..', 'www', 'js', 'online.js'), 'utf8');
const pkg = fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8');

assert.match(online, /var profileNameDraftUserId = '';\s+var profileNameDraftValue = '';/,
  'unsaved profile edits are tracked per signed-in user');
assert.match(online, /\$\('online-profile-name'\)\.addEventListener\('input', function \(\) \{\s+if \(!currentUser \|\| isAnonymousUser\(\)\) return;\s+profileNameDraftUserId = currentUser\.id;\s+profileNameDraftValue = this\.value;/,
  'typing records the draft for the current account only');
assert.match(online, /var hasCurrentDraft = profileNameDraftUserId === requestedUserId && profileNameDraftValue === profileNameField\.value;\s+if \(!hasCurrentDraft \|\| profileNameDraftValue === savedDisplayName\)/,
  'a background refresh keeps a same-account draft but reconciles a saved value');
assert.ok(!/if \(anonymous\)[\s\S]{0,600}\$\('online-profile-name'\)\.value = '';\s+\$\('online-profile-handle'\)/.test(online),
  'rendering a signed-in account no longer clears the name field unconditionally');
assert.match(online, /if \(identityChanged\) \{\s+authSessionGeneration\+\+;\s+profileNameDraftUserId = '';/,
  'an identity change drops the previous account draft');
assert.match(online, /if \(!currentUser \|\| currentUser\.id !== requestedUserId\) return;\s+announce\('Display name saved/,
  'a save finishing after an account switch does not announce or refresh the new account');
assert.match(pkg, /"test:online-profile-draft": "node test\/online-profile-draft\.browser\.test\.js"/,
  'the mocked browser regression stays runnable by name');

console.log('Online profile-draft tests passed (unsaved edits survive refreshes, identity changes clear them).');
