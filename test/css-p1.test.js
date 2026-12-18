// CSS P1 (audit kami 1-3): token tap target, blanket filter scope, Community light contrast.
// Static pins only — the VM has no Chromium, so no screenshot/browser assert here.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const style = read('www/css/style.css');
const v180 = read('www/css/v180.css');
const game = read('www/js/game.js');

console.log('css-p1.test.js');

// --- Kami 1: movable token hit area >= 44x44px, visual size unchanged ---
assert.match(v180, /\.pc \{ width: calc\(var\(--cell\) \* \.6\); height: calc\(var\(--cell\) \* \.98\)/,
  'pawn visual size stays cell*.6 x cell*.98');
assert.match(game, /<span class="pc-hit" aria-hidden="true"><\/span>/,
  'tokenFace adds the invisible hit span');
assert.match(v180, /\.pc \.pc-hit \{ display: none; \}/,
  'hit span hidden unless the token can move');
assert.match(v180, /\.pc\.can \.pc-hit \{[^}]*width: max\(100%, 44px\); height: max\(100%, 44px\)/,
  'movable token hit area is at least 44x44px');
// Overlap safety: board pointerdown resolves taps to the nearest movable token.
assert.match(game, /best && bd < CELL \* 1\.6\) handleTokenTap\(best\.seat, best\.piece, false\)/,
  'overlapping hit areas resolve to the nearest movable token');
console.log('  ok - token hit area 44x44px via .pc-hit, visual size unchanged, nearest-token tap intact');

// --- Kami 2: filter guard scoped to the button, state cues alive on children ---
assert.doesNotMatch(v180.replace(/\/\*[\s\S]*?\*\//g, ''), /\.pc \*/,
  'blanket .pc * filter rule is gone');
assert.match(v180, /^\.pc \{ filter: none !important; \}$/m,
  'WebView filter guard applies to the .pc button only');
// The state cues the blanket rule used to kill must still exist in style.css.
assert.match(style, /\.pc\.is-frozen \.gem-token \{ filter: grayscale\(/,
  'frozen grayscale cue present');
assert.match(style, /\.pc\.can \.gem-token \{ filter: drop-shadow\(/,
  'movable-token glow cue present');
assert.match(style, /\.pc\.sel \.gem-token \{ filter: drop-shadow\(/,
  'selected-token glow cue present');
assert.match(style, /\.pc\[data-evo="5"\] \.gem-token \{ filter: drop-shadow\(/,
  'evo Lv5 glow cue present');
assert.match(style, /\.pc \.crown \{[^}]*filter: drop-shadow\(/,
  'crown shadow cue present');
// Non-filter fallbacks stay, and lowfx still strips child filters.
assert.match(style, /\.pc\.is-frozen \{ outline: 2px dashed/,
  'frozen dashed outline (non-filter cue) present');
assert.match(v180, /body\.lowfx \.pc \.gem-token,[^}]*filter: none !important/,
  'lowfx strips child filters on low-end devices');
console.log('  ok - filter guard scoped to .pc button; frozen/can/sel/evo/crown cues alive; lowfx strips them');

// --- Kami 3: Community light theme text is readable, dark theme untouched ---
const blockStart = style.indexOf('/* CSS P1: Community screen on light skins');
assert.ok(blockStart > 0, 'Community light block present');
const blockEnd = style.indexOf('/* END v1.6.4 light theme contrast block */', blockStart);
assert.ok(blockEnd > blockStart, 'Community light block inside the body.light block');
const block = style.slice(blockStart, blockEnd);

const required = [
  '.community-brand > span', '.community-demo-chip', '.community-eyebrow',
  '.community-intro p:last-child', '.community-tab', '.community-tab.is-active',
  '.eligibility-copy strong', '.eligibility-copy strong b', '.eligibility-copy small',
  '.community-section-head p', '.community-week-fixture summary',
  '.community-week-fixture select', '.leader-row', '.leader-player > b',
  '.leader-player small', '.leader-you-tag', '.leader-score', '.leader-score small',
  '.leader-podium .leader-score b', '.community-footnote', '.community-score-note',
  '.community-footer-label', '.community-footer-rank b', '.community-footer-timer time',
  '.referral-progress-head h3', '.referral-progress-head h3 small',
  '.referral-goal-label', '.referral-crystal-slot.is-filled',
  '.referral-preview-toggle', '.review-status-copy b', '.review-status-copy small',
  '.referral-review-details p', '.referral-privacy-note p', '.referral-privacy-note b',
  '.referral-stage-title b', '.referral-stage-list b', '.referral-stage-list span',
  '.referral-stage-flow', '.referral-more-states summary', '.referral-more-states select',
  '.referral-state-message', '.referral-retry',
  '.claim-crystal-reward', '.community-phone-label', '.community-phone-input',
  '.community-claim-note', '.community-claim-status',
];
for (const sel of required) {
  assert.ok(block.includes('body.light ' + sel), 'light override for ' + sel);
}
// Every rule in the block is scoped to body.light (dark theme untouched).
const selectors = [];
block.replace(/\/\*[\s\S]*?\*\//g, '').split('}').forEach(chunk => {
  const sel = chunk.split('{')[0].trim();
  if (sel && chunk.includes('{')) sel.split(',').forEach(s => selectors.push(s.trim()));
});
assert.ok(selectors.length >= 60, 'community light selectors: ' + selectors.length);
for (const s of selectors) assert.ok(/^body\.light\b/.test(s), 'scoped to body.light: ' + s);
// Original dark-theme colours still ship.
assert.match(style, /\.leader-player > b \{[^}]*color: #e9eff7/, 'dark leader name colour untouched');
assert.match(style, /\.eligibility-copy strong \{ color: #edf5ff/, 'dark eligibility colour untouched');
assert.match(style, /\.referral-progress-head h3 \{[^}]*color: #f1f5fb/, 'dark referral heading untouched');

// Contrast: every text colour used in the block must read on the light screen
// (#eef4fa -> #e9edf4 gradient) and on its near-white cards.
const hex = h => { h = h.replace('#', ''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); };
const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const A = lum(a), B = lum(b); return (Math.max(A, B) + 0.05) / (Math.min(A, B) + 0.05); };
const colors = [...new Set([...block.matchAll(/(?:^|[;{]\s*)color: (#[0-9a-f]{6})/g)].map(m => m[1]))];
assert.ok(colors.length >= 8, 'distinct community light text colours: ' + colors.length);
for (const c of colors) {
  for (const bg of ['#e9edf4', '#eef4fa', '#ffffff']) {
    assert.ok(ratio(hex(c), hex(bg)) >= 4.5, `${c} on ${bg} = ${ratio(hex(c), hex(bg)).toFixed(2)} >= 4.5`);
  }
}
console.log('  ok - ' + selectors.length + ' Community light selectors, ' + colors.length +
  ' text colours all >= 4.5:1 on light screen/cards, dark theme untouched');

console.log('css-p1.test.js passed');
