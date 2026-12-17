'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'www', 'index.html'), 'utf8');
const descriptions = [...html.matchAll(/<meta\s+name="description"\s+content="([^"]*)"\s*>/gi)];

assert.equal(descriptions.length, 1, 'the landing page has exactly one description');
const description = descriptions[0][1];
assert.match(description, /ludo offline/i, 'the description mentions offline play');
assert.match(description, /online rooms/i, 'the description reflects enabled online rooms');
assert.match(description, /cloud profiles/i, 'the description mentions cloud profiles');
assert.ok(description.length <= 160, 'the description remains concise for search snippets');
assert.doesNotMatch(description, /sign-in is not yet enabled|sync are not available|in development/i,
  'the description does not claim current online features are unavailable');

const ogDescriptions = [...html.matchAll(/<meta\s+property="og:description"\s+content="([^"]*)"\s*>/gi)];
assert.equal(ogDescriptions.length, 1, 'the landing page has exactly one og:description');
assert.equal(ogDescriptions[0][1], description, 'og:description matches the meta description');

console.log('web-description.test.js: landing-page metadata accurately describes offline and online play.');
