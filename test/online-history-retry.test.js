'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'www/index.html'), 'utf8');
const online = fs.readFileSync(path.join(root, 'www/js/online.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'www/css/style.css'), 'utf8');
const pkg = fs.readFileSync(path.join(root, 'package.json'), 'utf8');
let checks = 0;
function ok(cond, msg) { assert.ok(cond, msg); checks++; }

// Feedback UI exists beside the history list, accessible and initially hidden.
ok(index.includes('id="online-history-feedback" class="online-history-feedback hidden"'), 'feedback container hidden by default');
ok(index.includes('id="online-history-feedback-message" role="status" aria-live="polite"'), 'feedback message is a polite live region');
ok(index.includes('id="online-history-retry"') && index.includes('aria-controls="online-history-list"'), 'retry button controls the history list');
ok(index.indexOf('online-history-feedback') > index.indexOf('online-history-list'), 'feedback sits after the history list');
ok(css.includes('.online-history-feedback {'), 'feedback layout styled');
ok(css.includes('.online-history-feedback .btn { min-height: 40px; }'), 'retry tap target at least 40px');

// Wiring: manual retry, progress, failure feedback, success clear + announce.
ok(online.includes("$('online-history-retry').addEventListener('click', function () { refreshHistory(true); });"), 'retry button triggers a manual refresh');
ok(online.includes('function refreshHistory(isManualRetry)'), 'refresh knows manual retries');
ok(online.includes("setHistoryFeedback('Refreshing match history…', true)"), 'manual retry shows progress and disables retry');
ok(online.includes("setHistoryFeedback('Match history could not be refreshed.', false)"), 'refresh failure shows feedback with retry enabled');
ok(online.includes("setHistoryFeedback('Older match history could not be loaded.', false)"), 'load-more failure shows feedback with retry enabled');
ok(online.includes("if (isManualRetry === true) announce('Match history refreshed.');"), 'manual retry success is announced');
ok((online.match(/clearHistoryFeedback\(\);/g) || []).length >= 3, 'feedback cleared on refresh success, load-more success and account clear');

// Stale-response guard and pagination/filter behaviour stay intact.
ok(online.includes('historyRequestSequence'), 'sequence guard present');
ok(online.includes('if (requestedSequence !== historyRequestSequence'), 'stale responses ignored');
ok(online.includes('.range(0, requestedCount)'), 'paginated refresh range preserved');
ok(online.includes('historyRefreshPending'), 'pending refresh during load-more preserved');
ok(online.includes('refreshHistory(historyFeedbackVisible())'), 'pending manual retry keeps progress state');

// Failed refresh must not wipe existing rows: catch only sets feedback.
const refreshCatch = online.slice(online.indexOf("setHistoryFeedback('Match history could not be refreshed.'"));
ok(!refreshCatch.slice(0, 300).includes('historyRows = []'), 'failure path does not clear history rows');

ok(pkg.includes('"test:online-history-retry": "node test/online-history-retry.browser.test.js"'), 'browser retry script registered');
ok(pkg.includes('node test/online-history-retry.test.js'), 'static retry test in npm chain');
console.log(`Online history retry static checks passed (${checks}).`);
