'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const verifyStartRoomGuard = require('./online-start-room.helper');
const puppeteer = require(process.env.PUPPETEER || 'puppeteer-core');
const verifyReadyToggleGuard = require('./online-ready-toggle.helper');
const webRoot = path.resolve(__dirname, '..', 'www');
const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon'
};
function startLocalServer() {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      const pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
      const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const file = path.resolve(webRoot, rel);
      if (file !== webRoot && !file.startsWith(webRoot + path.sep)) {
        res.writeHead(403).end('Forbidden');
        return;
      }
      fs.readFile(file, (error, data) => {
        if (error) { res.writeHead(404).end('Not found'); return; }
        res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' });
        res.end(data);
      });
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, url: 'http://127.0.0.1:' + server.address().port + '/' }));
  });
}
async function testWaitingRoomRestoration(page) {
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.evaluate(() => {
    const roomId = 'resume-waiting-classic';
    const fixture = {
      session: { user: { id: 'user-one', email: 'alice@example.test' } },
      tables: {
        profiles: [{ id: 'user-one', handle: 'alice123', display_name: 'Alice' }],
        wallets: [{ user_id: 'user-one', coins: 1250, diamonds: 7 }],
        rooms: [{ id: roomId, created_by: 'user-one', mode: 'classic', capacity: 2, status: 'waiting', updated_at: '2026-10-04T12:00:00.000Z' }],
        room_members: [{ room_id: roomId, user_id: 'user-one', seat: 0, role: 'host', ready: true }],
        room_invites: [{ room_id: roomId, invite_code: 'W7K2P9' }],
        match_history: [], match_states: [], ludo_chess_matches: []
      }
    };
    sessionStorage.setItem('crossfour.online.test-fixture', JSON.stringify(fixture));
    sessionStorage.removeItem('crossfour.online.room');
  });
  await page.reload({ waitUntil: 'networkidle0', timeout: 30000 });
  await page.click('#btn-online');
  await page.waitForFunction(() => !document.querySelector('#online-room-card').classList.contains('hidden') && document.querySelector('#online-room-mode').textContent.startsWith('Classic · 2 seats'), { timeout: 5000 });
  assert.equal(await page.$eval('#online-room-mode', el => el.textContent), 'Classic · 2 seats · free', 'restored waiting room shows its mode, seats, and free entry');
  assert.match(await page.$eval('#online-room-status', el => el.textContent), /Waiting for players/, 'a fresh session restores the existing waiting-room lobby');
  assert.equal(await page.evaluate(() => sessionStorage.getItem('crossfour.online.room')), 'resume-waiting-classic', 'discovery persists the restored waiting-room ID for subsequent refreshes');
  assert.equal(await page.$eval('#online-match-panel', el => el.classList.contains('hidden')), true, 'waiting-room recovery does not fabricate an active match state');
  assert.equal(await page.evaluate(() => window.__mockBackend.channels.some(channel => channel.name === 'crossfour-room-resume-waiting-classic' && !channel.removed)), true, 'the restored waiting room subscribes to its live roster');
  await page.$eval('#online-room-card', el => el.scrollIntoView({ block: 'start' }));
  const previewPath = path.resolve(__dirname, '../../artifacts/online-waiting-room-restore/mobile.png');
  fs.mkdirSync(path.dirname(previewPath), { recursive: true });
  await page.screenshot({ path: previewPath });
}
async function captureRoomPreview(page) {
  if (!process.env.PREVIEW_DIR) return;
  await fs.promises.mkdir(process.env.PREVIEW_DIR, { recursive: true });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(process.env.PREVIEW_DIR, 'mobile.png'), fullPage: true });
}
(async () => {
  let localServer = null;
  const readinessOnly = process.argv.includes('--readiness-only');
  const recoveryOnly = process.argv.includes('--realtime-recovery-only');
  let url = process.argv.slice(2).find(arg => !arg.startsWith('--'));
  if (!url) { localServer = await startLocalServer(); url = localServer.url; }
  const origin = new URL(url).origin;
  let sharedInviteUrl = '';
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || ['/usr/bin/chromium', '/usr/bin/google-chrome', '/usr/bin/chromium-browser'].find(p => require('fs').existsSync(p)),
    headless: 'new',
    args: ['--no-sandbox']
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    const errors = [];
    const sdkRequests = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setRequestInterception(true);
    page.on('request', request => {
      const requestUrl = new URL(request.url());
      if (requestUrl.pathname.endsWith('/js/supabase-config.js')) {
        request.respond({
          status: 200,
          contentType: 'text/javascript',
          body: "window.CROSSFOUR_SUPABASE_CONFIG = Object.freeze({ url: 'https://exggyvbsqhoasrqgzerf.supabase.co', publishableKey: 'sb_publishable_mock_only_for_browser_tests', emailPasswordEnabled: true });"
        }).catch(() => {});
        return;
      }
      if (/supabase-js/.test(request.url())) {
        sdkRequests.push(request.url());
        request.abort().catch(() => {});
        return;
      }
      if (requestUrl.origin === origin) request.continue().catch(() => {});
      else request.abort().catch(() => {});
    });
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { window.__mockClipboardText = text; } } });
      let resumeFixture = null;
      try { resumeFixture = JSON.parse(sessionStorage.getItem('crossfour.online.test-fixture') || 'null'); } catch (_) {}
      const state = window.__mockBackend = {
        clientCalls: [], authCalls: [], rpcCalls: [], channels: [], authListeners: [],
        removedChannels: 0, activeRoomId: null, failRpc: null, failAuth: null, joinResult: null, session: resumeFixture && resumeFixture.session || null,
        delayRpc: null, delayRpcMs: 0,
        delayNextRead: null, failNextHistoryRead: false, deferNextReadyRpc: false, releaseReadyRpc: null,
        actionResponses: {}, chessActionResponses: {}, championship: null, rollCount: 0, forceChessStale: false, dropChessResponseAfterCommit: false, dropNextDrawResponseAfterCommit: false,
        deferNextStartRpc: false, releaseStartRoomRpc: null,
        tables: resumeFixture && resumeFixture.tables || {
          profiles: [
            { id: 'user-one', handle: 'alice123', display_name: 'Alice' },
            { id: 'user-two', handle: 'bob123', display_name: 'Bob' }
          ],
          wallets: [{ user_id: 'user-one', coins: 1250, diamonds: 7 }],
          rooms: [], room_members: [], room_invites: [], match_history: [], match_states: [], ludo_chess_matches: []
        }
      };
      function ensureRoom(id, owner, mode, capacity) {
        let room = state.tables.rooms.find(row => row.id === id);
        if (!room) {
          room = { id, created_by: owner, mode: mode || 'classic', capacity: capacity || 2, status: 'waiting', updated_at: '2026-10-03T12:00:00.000Z' };
          state.tables.rooms.push(room);
        }
        if (!state.tables.room_invites.some(row => row.room_id === id)) {
          state.tables.room_invites.push({ room_id: id, invite_code: id === 'quick-room' ? 'Q7K2M9' : id === 'host-room' ? 'A7K2P9' : 'B6C4D8' });
        }
        return room;
      }
      function ensureMember(roomId, userId, seat, role, ready) {
        let member = state.tables.room_members.find(row => row.room_id === roomId && row.user_id === userId);
        if (!member) {
          member = { room_id: roomId, user_id: userId, seat, role, ready: !!ready };
          state.tables.room_members.push(member);
        }
        return member;
      }
      state.emit = function (table, event) {
        state.channels.filter(channel => !channel.removed).forEach(channel => {
          channel.handlers.forEach(handler => {
            const filter = handler.filter || {};
            if (filter.table !== table) return;
            if (filter.event && filter.event !== '*' && event.event && filter.event !== event.event) return;
            if (filter.filter) {
              const match = /^([a-z_]+)=eq\.(.+)$/.exec(filter.filter);
              const row = event.new || event.old || {};
              if (match && String(row[match[1]]) !== match[2]) return;
            }
            handler.callback(event);
          });
        });
      };
      state.snapshot = function () {
        return {
          clientCalls: state.clientCalls,
          authCalls: state.authCalls,
          rpcCalls: state.rpcCalls,
          channels: state.channels.map(channel => ({ name: channel.name, removed: !!channel.removed, tables: channel.handlers.map(handler => handler.filter.table) })),
          removedChannels: state.removedChannels
        };
      };
      function queryBuilder(table) {
        let operation = 'select';
        let patch = null;
        let filters = [];
        let maxRows = null;
        let rangeBounds = null;
        function matches(row) {
          return filters.every(filter => filter.kind === 'eq'
            ? String(row[filter.field]) === String(filter.value)
            : filter.values.some(value => String(value) === String(row[filter.field])));
        }
        function execute(single) {
          return Promise.resolve().then(() => {
            const matchedRows = (state.tables[table] || []).filter(matches);
            if (operation === 'update') {
              matchedRows.forEach(row => Object.assign(row, patch));
              return { data: null, error: null };
            }
            if (table === 'match_history' && state.failNextHistoryRead) {
              state.failNextHistoryRead = false;
              return { data: null, error: { message: 'Simulated history read failure' } };
            }
            const rows = matchedRows.map(row => JSON.parse(JSON.stringify(row)));
            const ranged = rangeBounds === null ? rows : rows.slice(rangeBounds.from, rangeBounds.to + 1);
            const limited = maxRows === null ? ranged : ranged.slice(0, maxRows);
            const result = { data: single ? (limited[0] || null) : limited, error: null };
            if (state.delayNextRead && state.delayNextRead.table === table) {
              const delayMs = state.delayNextRead.ms;
              state.delayNextRead = null;
              return new Promise(resolve => setTimeout(() => resolve(result), delayMs));
            }
            return result;
          });
        }
        const builder = {
          select() { operation = 'select'; return builder; },
          update(values) { operation = 'update'; patch = values; return builder; },
          eq(field, value) { filters.push({ kind: 'eq', field, value }); return builder; },
          in(field, values) { filters.push({ kind: 'in', field, values }); return builder; },
          order() { return builder; },
          limit(value) { maxRows = value; return builder; },
          range(from, to) { rangeBounds = { from, to }; return builder; },
          maybeSingle() { return execute(true); },
          then(resolve, reject) { return execute(false).then(resolve, reject); }
        };
        return builder;
      }
      function makeChannel(name) {
        const channel = {
          name,
          handlers: [],
          statusCallback: null,
          on(_type, filter, callback) { channel.handlers.push({ filter, callback }); return channel; },
          subscribe(callback) {
            state.channels.push(channel);
            channel.statusCallback = callback || null;
            if (channel.statusCallback) channel.statusCallback('SUBSCRIBED');
            return channel;
          }
        };
        return channel;
      }
      window.supabase = {
        createClient(url, key, options) {
          state.clientCalls.push({ url, key, options });
          const client = {
            auth: {
              onAuthStateChange(callback) { state.authListeners.push(callback); return { data: { subscription: { unsubscribe() {} } } }; },
              getSession() { return Promise.resolve({ data: { session: state.session }, error: null }); },
              signInWithPassword(credentials) {
                state.authCalls.push({ method: 'signInWithPassword', email: credentials.email, passwordLength: credentials.password.length });
                if (state.failAuth === 'signInWithPassword') return Promise.resolve({ data: null, error: { message: 'Invalid login credentials' } });
                state.session = { user: { id: 'user-one', email: credentials.email } };
                state.authListeners.forEach(callback => callback('SIGNED_IN', state.session));
                return Promise.resolve({ data: { user: state.session.user, session: state.session }, error: null });
              },
              signUp(credentials) {
                state.authCalls.push({ method: 'signUp', email: credentials.email, passwordLength: credentials.password.length });
                if (state.failAuth === 'signUp') return Promise.resolve({ data: null, error: { message: 'Unable to create account' } });
                state.session = { user: { id: 'user-one', email: credentials.email } };
                state.authListeners.forEach(callback => callback('SIGNED_IN', state.session));
                return Promise.resolve({ data: { user: state.session.user, session: state.session }, error: null });
              },
              resetPasswordForEmail(email, options) {
                state.authCalls.push({ method: 'resetPasswordForEmail', email, redirectTo: options.redirectTo });
                if (state.failAuth === 'resetPasswordForEmail') return Promise.resolve({ data: null, error: { message: 'Email service unavailable' } });
                return Promise.resolve({ data: {}, error: null });
              },
              updateUser(values) {
                state.authCalls.push({ method: 'updateUser', passwordLength: values.password.length });
                if (state.failAuth === 'updateUser') return Promise.resolve({ data: null, error: { message: 'Recovery link expired' } });
                if (!state.session) state.session = { user: { id: 'user-one', email: 'alice@example.test' } };
                state.authListeners.forEach(callback => callback('USER_UPDATED', state.session));
                return Promise.resolve({ data: { user: state.session.user }, error: null });
              },
              signOut() {
                state.session = null;
                state.authListeners.forEach(callback => callback('SIGNED_OUT', null));
                return Promise.resolve({ error: null });
              }
            },
            from: queryBuilder,
            rpc(name, args) {
              state.rpcCalls.push({ name, args });
              if (name === 'join_room' && state.delayJoinRoom) {
                const roomId = 'stale-invite-room';
                ensureRoom(roomId, 'user-three', 'classic', 2);
                ensureMember(roomId, 'user-three', 0, 'host', true);
                ensureMember(roomId, 'user-one', 1, 'member', false);
                state.delayJoinRoom = false;
                return new Promise(resolve => { state.completeJoinRoom = () => resolve({ data: { room_id: roomId, status: 'waiting' }, error: null }); });
              }
              if (state.failRpc === name) return Promise.resolve({ data: null, error: { message: 'The matching service is unavailable.' } });
              if (name === 'start_room' && state.deferNextStartRpc) {
                state.deferNextStartRpc = false;
                return new Promise(resolve => {
                  state.releaseStartRoomRpc = () => {
                    state.releaseStartRoomRpc = null;
                    const room = state.tables.rooms.find(row => row.id === args.p_room_id);
                    if (room) room.status = 'active';
                    resolve({ data: { started: true }, error: null });
                  };
                });
              }
              let data = {};
              if (name === 'online_stakes_enabled') {
                data = { enabled: true, version: 2, championships: true };
              } else if (name === 'get_my_online_championship') {
                data = state.championship || { status: 'none' };
              } else if (name === 'enter_online_championship') {
                const wallet = state.tables.wallets.find(row => row.user_id === 'user-one');
                if (!state.championship || state.championship.status === 'none') {
                  wallet.coins -= args.p_entry_fee;
                  state.championship = { status: 'waiting', participants: 1, entry_fee: args.p_entry_fee };
                }
                data = state.championship;
              } else if (name === 'leave_online_championship') {
                const wallet = state.tables.wallets.find(row => row.user_id === 'user-one');
                const fee = state.championship ? state.championship.entry_fee : 0;
                wallet.coins += fee;
                state.championship = null;
                data = { entry_fee: fee, refunded: true };
              } else if (name === 'quick_match' || name === 'quick_match_wager') {
                const roomId = args.p_mode === 'ludo_chess' ? 'quick-chess-room' : 'quick-room';
                const room = ensureRoom(roomId, 'user-two', args.p_mode, args.p_capacity);
                if (Object.hasOwn(args, 'p_entry_fee')) room.entry_fee = args.p_entry_fee;
                ensureMember(roomId, 'user-one', 1, 'member', false);
                ensureMember(roomId, 'user-two', 0, 'host', true);
                state.activeRoomId = roomId;
                data = { room_id: roomId, status: 'waiting' };
              } else if (name === 'create_room' || name === 'create_wager_room') {
                const roomId = args.p_mode === 'ludo_chess' ? 'chess-room' : 'host-room';
                const room = ensureRoom(roomId, 'user-one', args.p_mode, args.p_capacity);
                if (Object.hasOwn(args, 'p_entry_fee')) room.entry_fee = args.p_entry_fee;
                ensureMember(roomId, 'user-one', 0, 'host', false);
                if (roomId !== 'host-room') ensureMember(roomId, 'user-two', 1, 'member', true);
                state.activeRoomId = roomId;
                data = { room_id: roomId, status: 'waiting' };
              } else if (name === 'join_room') {
                if (state.joinResult) {
                  data = state.joinResult;
                  state.joinResult = null;
                } else {
                  ensureRoom('invite-room', 'user-two', 'classic', 2);
                  ensureMember('invite-room', 'user-two', 0, 'host', true);
                  ensureMember('invite-room', 'user-one', 1, 'member', false);
                  state.activeRoomId = 'invite-room';
                  data = { room_id: 'invite-room', status: 'waiting' };
                }
              } else if (name === 'set_room_ready') {
                const member = state.tables.room_members.find(row => row.room_id === args.p_room_id && row.user_id === 'user-one');
                if (member) member.ready = args.p_ready;
                data = { ready: args.p_ready };
                if (state.deferNextReadyRpc) {
                  state.deferNextReadyRpc = false;
                  return new Promise(resolve => {
                    state.releaseReadyRpc = () => {
                      state.releaseReadyRpc = null;
                      resolve({ data, error: null });
                    };
                  });
                }
              } else if (name === 'start_room') {
                const room = state.tables.rooms.find(row => row.id === args.p_room_id);
                if (room) room.status = 'active';
                if (!state.tables.match_history.some(row => row.room_id === args.p_room_id)) {
                  state.tables.match_history.push({ id: 'history-' + args.p_room_id, room_id: args.p_room_id, mode: room ? room.mode : 'classic', status: 'active', winner_id: null, started_at: '2026-10-03T12:30:00.000Z', finished_at: null });
                }
                if (room && room.mode === 'ludo_chess') {
                  const match = { room_id: args.p_room_id, version: 0, state: window.LudoChess.initialState(), draw_offer: null };
                  state.tables.ludo_chess_matches = state.tables.ludo_chess_matches.filter(row => row.room_id !== args.p_room_id);
                  state.tables.ludo_chess_matches.push(match);
                  state.emit('ludo_chess_matches', { event: 'INSERT', new: match });
                } else {
                  const match = {
                    room_id: args.p_room_id, version: 0,
                    state: { protocol: 1, mode: 'classic', roll_style: 'star', players: [0, 1], pieces: [[-1, -1, -1, -1], [-1, -1, -1, -1], null, null], rules: { rollStyle: 'star', safeSquares: true, captureToEnter: false, blocks: false, bonusOnCapture: true, bonusOnHome: true }, turn: 0, phase: 'roll', queue: [], sixes: 0, bonus: 0, ranking: [], turn_count: 0, last_roll: null, last_action: null }
                  };
                  state.tables.match_states = state.tables.match_states.filter(row => row.room_id !== args.p_room_id);
                  state.tables.match_states.push(match);
                  state.emit('match_states', { event: 'INSERT', new: match });
                }
                data = { started: true };
              } else if (name === 'roll_match') {
                const match = state.tables.match_states.find(row => row.room_id === args.p_room_id);
                if (state.actionResponses[args.p_action_id]) {
                  data = Object.assign({}, state.actionResponses[args.p_action_id], { duplicate: true });
                } else {
                  const face = state.rollCount++ === 0 ? 6 : 3;
                  const nextState = Object.assign({}, match.state, {
                    last_roll: { seat: match.state.turn, face },
                    last_action: { type: 'roll', seat: match.state.turn, face },
                    queue: match.state.queue.concat([face]),
                    phase: face === 6 ? 'roll' : 'move',
                    sixes: face === 6 ? match.state.sixes + 1 : match.state.sixes
                  });
                  match.version++;
                  match.state = nextState;
                  data = { room_id: args.p_room_id, action_id: args.p_action_id, duplicate: false, version: match.version, state: nextState };
                  state.actionResponses[args.p_action_id] = data;
                  state.emit('match_states', { event: 'UPDATE', new: match });
                }
              } else if (name === 'move_match') {
                const match = state.tables.match_states.find(row => row.room_id === args.p_room_id);
                const nextState = JSON.parse(JSON.stringify(match.state));
                const die = nextState.queue[args.p_queue_index];
                nextState.pieces[nextState.turn][args.p_piece] = 0;
                nextState.queue = [];
                nextState.turn = 1;
                nextState.phase = 'roll';
                nextState.sixes = 0;
                nextState.last_action = { type: 'move', seat: 0, piece: args.p_piece, die, from: -1, to: 0, captures: [], finish: false };
                match.version++;
                match.state = nextState;
                data = { room_id: args.p_room_id, action_id: args.p_action_id, duplicate: false, version: match.version, state: nextState };
                state.emit('match_states', { event: 'UPDATE', new: match });
              } else if (name === 'expire_grace') {
                const match = state.tables.match_states.find(row => row.room_id === args.p_room_id);
                const room = state.tables.rooms.find(row => row.id === args.p_room_id);
                const grace = match && match.state.grace;
                if (!grace || Number(grace.until) > Date.now()) {
                  return Promise.resolve({ data: null, error: { message: 'Reconnect grace has not expired', code: '55000' } });
                }
                const abandoned = (match.state.abandoned || []).concat(Number(grace.seat));
                // The authoritative RPC clears the expired member's
                // disconnected_at; model that so the multi-seat scheduler
                // does not retry an already-expired seat.
                state.tables.room_members.forEach(member => {
                  if (member.room_id === args.p_room_id && Number(member.seat) === Number(grace.seat)) member.disconnected_at = null;
                });
                const nextState = Object.assign({}, match.state, { grace: null, abandoned: Array.from(new Set(abandoned)) });
                const activeSeats = (nextState.players || []).filter(seat => !nextState.abandoned.includes(Number(seat)) && !(nextState.ranking || []).includes(Number(seat)));
                if (activeSeats.length < 2) {
                  nextState.phase = 'over';
                  nextState.result = 'abandoned';
                  nextState.turn_deadline = null;
                  if (room) room.status = 'completed';
                  const history = state.tables.match_history.find(row => row.room_id === args.p_room_id);
                  if (history) Object.assign(history, { status: 'completed', result: { result: 'abandoned', state: nextState }, finished_at: new Date().toISOString() });
                }
                match.version++;
                match.state = nextState;
                data = { room_id: args.p_room_id, version: match.version, state: nextState };
                state.emit('match_states', { event: 'UPDATE', new: match });
                if (room) state.emit('rooms', { event: 'UPDATE', new: room });
              } else if (name === 'ludo_chess_move') {
                const match = state.tables.ludo_chess_matches.find(row => row.room_id === args.p_room_id);
                const request = { type: 'chess_move', expected_version: args.p_expected_version, from: args.p_from, to: args.p_to, promotion: args.p_promotion };
                const actorId = state.session && state.session.user && state.session.user.id;
                const prior = state.chessActionResponses[args.p_action_id];
                if (prior) {
                  if (prior.actorId !== actorId || JSON.stringify(prior.request) !== JSON.stringify(request)) {
                    return Promise.resolve({ data: null, error: { message: 'Action ID was reused for a different request', code: '23505' } });
                  }
                  data = Object.assign({}, prior.response, { duplicate: true });
                  return Promise.resolve({ data, error: null });
                }
                if (state.forceChessStale || Number(args.p_expected_version) !== Number(match.version)) {
                  if (state.forceChessStale) {
                    state.forceChessStale = false;
                    match.version++;
                    state.emit('ludo_chess_matches', { event: 'UPDATE', new: match });
                  }
                  return Promise.resolve({ data: null, error: { message: 'Match state is stale; refresh and try again', code: '40001' } });
                }
                let nextState;
                try { nextState = window.LudoChess.applyMove(match.state, { from: args.p_from, to: args.p_to, promotion: args.p_promotion }); }
                catch (error) { return Promise.resolve({ data: null, error: { message: error.message, code: '22023' } }); }
                match.version++;
                match.state = nextState;
                match.draw_offer = null;
                data = { room_id: args.p_room_id, action_id: args.p_action_id, duplicate: false, version: match.version, state: nextState };
                state.chessActionResponses[args.p_action_id] = { actorId, request, response: data };
                state.emit('ludo_chess_matches', { event: 'UPDATE', new: match });
                if (state.dropChessResponseAfterCommit) {
                  state.dropChessResponseAfterCommit = false;
                  return Promise.resolve({ data: null, error: { message: 'The response was lost after the server applied the move' } });
                }
              } else if (name === 'claim_ludo_chess_draw_by_move') {
                const match = state.tables.ludo_chess_matches.find(row => row.room_id === args.p_room_id);
                if (Number(args.p_expected_version) !== Number(match.version)) {
                  return Promise.resolve({ data: null, error: { message: 'Match state is stale; refresh and try again', code: '40001' } });
                }
                const result = window.LudoChess.claimableDrawByMove(match.state, { from: args.p_from, to: args.p_to, promotion: args.p_promotion });
                if (!result) return Promise.resolve({ data: null, error: { message: 'That move does not create a claimable draw', code: '22023' } });
                const nextState = Object.assign({}, match.state, {
                  phase: 'over', result, winner: null,
                  draw_claim: { basis: result, intended_move: { from: args.p_from, to: args.p_to, promotion: args.p_promotion } }
                });
                match.version++;
                match.state = nextState;
                match.draw_offer = null;
                const room = state.tables.rooms.find(row => row.id === args.p_room_id);
                if (room) room.status = 'completed';
                const history = state.tables.match_history.find(row => row.room_id === args.p_room_id);
                if (history) Object.assign(history, { status: 'completed', winner_id: null, result: { version: match.version, state: nextState } });
                data = { room_id: args.p_room_id, action_id: args.p_action_id, duplicate: false, version: match.version, state: nextState, draw_offer: null };
                state.emit('ludo_chess_matches', { event: 'UPDATE', new: match });
              } else if (name === 'offer_ludo_chess_draw' || name === 'respond_ludo_chess_draw') {
                const match = state.tables.ludo_chess_matches.find(row => row.room_id === args.p_room_id);
                const room = state.tables.rooms.find(row => row.id === args.p_room_id);
                const actorId = state.session && state.session.user && state.session.user.id;
                const member = state.tables.room_members.find(row => row.room_id === args.p_room_id && row.user_id === actorId);
                const isOffer = name === 'offer_ludo_chess_draw';
                const request = isOffer
                  ? { type: 'chess_draw_offer', expected_version: args.p_expected_version }
                  : { type: 'chess_draw_response', expected_version: args.p_expected_version, response: args.p_response };
                const prior = state.chessActionResponses[args.p_action_id];
                if (prior) {
                  if (prior.actorId !== actorId || JSON.stringify(prior.request) !== JSON.stringify(request)) {
                    return Promise.resolve({ data: null, error: { message: 'Action ID was reused for a different request', code: '23505' } });
                  }
                  return Promise.resolve({ data: Object.assign({}, prior.response, { duplicate: true }), error: null });
                }
                if (!member) return Promise.resolve({ data: null, error: { message: 'You are not a member of this room', code: '42501' } });
                if (Number(args.p_expected_version) !== Number(match.version)) return Promise.resolve({ data: null, error: { message: 'Match state is stale; refresh and try again', code: '40001' } });
                if (!room || room.status !== 'active' || match.state.phase !== 'active') return Promise.resolve({ data: null, error: { message: 'Chess game is not active', code: '55000' } });
                if (isOffer) {
                  if (match.draw_offer) return Promise.resolve({ data: null, error: { message: 'A draw offer is already pending', code: '55000' } });
                  match.draw_offer = { offered_by: Number(member.seat), position_version: Number(match.version) };
                } else {
                  const offer = match.draw_offer;
                  if (!offer) return Promise.resolve({ data: null, error: { message: 'There is no pending draw offer', code: '55000' } });
                  if (args.p_response === 'withdraw' && Number(member.seat) !== Number(offer.offered_by)) return Promise.resolve({ data: null, error: { message: 'Only the player who offered the draw can withdraw it', code: '42501' } });
                  if (['accept', 'decline'].includes(args.p_response) && Number(member.seat) === Number(offer.offered_by)) return Promise.resolve({ data: null, error: { message: 'Only the other player can respond to this draw offer', code: '42501' } });
                  if (!['accept', 'decline', 'withdraw'].includes(args.p_response)) return Promise.resolve({ data: null, error: { message: 'Match action is invalid', code: '22023' } });
                  if (Number(offer.position_version) !== Number(match.version) - 1) return Promise.resolve({ data: null, error: { message: 'Draw offer is stale; refresh and try again', code: '40001' } });
                  if (args.p_response === 'accept') {
                    match.state = Object.assign({}, match.state, { phase: 'over', result: 'draw_agreement', winner: null });
                    room.status = 'completed';
                    const history = state.tables.match_history.find(row => row.room_id === args.p_room_id);
                    if (history) Object.assign(history, { status: 'completed', winner_id: null, result: { version: Number(match.version) + 1, state: match.state }, finished_at: '2026-10-05T00:00:00.000Z' });
                  }
                  match.draw_offer = null;
                }
                match.version++;
                data = { room_id: args.p_room_id, action_id: args.p_action_id, duplicate: false, version: match.version, state: match.state, draw_offer: match.draw_offer };
                state.chessActionResponses[args.p_action_id] = { actorId, request, response: data };
                state.emit('ludo_chess_matches', { event: 'UPDATE', new: match });
                if (state.dropNextDrawResponseAfterCommit) {
                  state.dropNextDrawResponseAfterCommit = false;
                  return Promise.resolve({ data: null, error: { message: 'The draw response was lost after the server applied the action' } });
                }
              } else if (name === 'leave_room') {
                state.tables.room_members = state.tables.room_members.filter(row => !(row.room_id === args.p_room_id && row.user_id === 'user-one'));
                state.activeRoomId = null;
                data = { left: true };
              }
              if (state.delayRpc === name) {
                state.delayRpc = null;
                return new Promise(resolve => setTimeout(() => resolve({ data, error: null }), state.delayRpcMs));
              }
              return Promise.resolve({ data, error: null });
            },
            channel: makeChannel,
            removeChannel(channel) { if (channel) channel.removed = true; state.removedChannels++; return Promise.resolve('ok'); }
          };
          return client;
        }
      };
    });

    await page.goto(url, { waitUntil: 'networkidle0', timeout: 30000 });
    await page.waitForSelector('#home:not(.hidden)');
    if (process.env.ONLINE_WAITING_ROOM_RESTORE_ONLY === '1') {
      await testWaitingRoomRestoration(page);
      assert.deepEqual(errors, [], 'page has no uncaught JavaScript errors during waiting-room recovery');
      console.log('Online waiting-room restoration browser regression passed.');
      return;
    }
    assert.deepEqual(sdkRequests, [], 'offline-first startup does not download the Supabase SDK');
    assert.equal(await page.$eval('#online', el => el.classList.contains('hidden')), true, 'online screen stays hidden at startup');
    for (const [width, height] of [[320, 568], [320, 844], [360, 844], [390, 844]]) {
      await page.setViewport({ width, height, isMobile: true, hasTouch: true });
      const entry = await page.$eval('#btn-guest-chess', button => {
        const rect = button.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        const title = document.getElementById(button.getAttribute('aria-labelledby'));
        const description = document.getElementById(button.getAttribute('aria-describedby'));
        return {
          tag: button.tagName, type: button.type, title: title && title.textContent.trim(),
          description: description && description.textContent.trim(),
          visible: getComputedStyle(button).display !== 'none' && getComputedStyle(button).visibility === 'visible' && rect.width > 0 && rect.height > 0 && rect.top >= 0 && rect.bottom <= innerHeight,
          hitTarget: hit === button || button.contains(hit), width: rect.width, height: rect.height,
          overflow: document.documentElement.scrollWidth > innerWidth
        };
      });
      const label = width + '×' + height;
      assert.equal(entry.tag + ':' + entry.type, 'BUTTON:button', label + ': Chess entry uses a native button');
      assert.equal(entry.title, 'Play Chess as Guest', label + ': first-screen card offers the no-email Chess route');
      assert.match(entry.description, /No email.*Computer opponent.*No coins/i, label + ': card describes the guest computer game');
      assert.equal(entry.visible, true, label + ': Chess entry is visible above the fold');
      assert.equal(entry.hitTarget, true, label + ': the center of the card is a working tap target');
      assert.ok(entry.height >= 44, label + ': home card meets the 44px mobile target height');
      assert.equal(entry.overflow, false, label + ': the home screen has no horizontal overflow');
    }
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.click('#btn-guest-chess');
    await page.waitForSelector('#guest-chess-screen:not(.hidden)');
    assert.deepEqual(sdkRequests, [], 'the home Chess action starts a guest game without loading Supabase');
    await page.click('#guest-chess-online');
    await page.waitForSelector('#online:not(.hidden)');
    await page.waitForFunction(() => window.__mockBackend.clientCalls.length === 1);
    assert.equal(await page.$eval('#online-mode', el => el.value), 'ludo_chess', 'the guest human-room route opens the existing online lobby with Ludo Chess selected');
    assert.equal(await page.$eval('#online-capacity', el => el.value + ':' + el.disabled), '2:true', 'the Chess entry preserves the online mode two-seat requirement');
    assert.match(await page.$eval('#online-auth-panel', el => el.textContent), /sign in immediately; no confirmation link is required/i);
    assert.equal(await page.$eval('#online-email', el => el.value), '', 'email is not prefilled or hardcoded in the portal');
    assert.equal(await page.$eval('#online-signin', el => el.disabled), false, 'verified email/password auth enables sign-in');
    assert.equal(await page.$eval('#online-signup', el => el.classList.contains('hidden')), true, 'Chess mode does not present account creation as a prerequisite');
    assert.equal(await page.$eval('#online-guest-chess-option', el => el.classList.contains('hidden')), false, 'Chess mode offers its local guest computer game before authentication');
    assert.equal(await page.$eval('#online-signup', el => el.disabled), false, 'enabled project signup enables account creation');
    if (process.env.ONLINE_AUTH_GUARD_ONLY === '1') {
      await page.select('#online-mode', 'classic');
      if (process.env.PREVIEW_DIR) {
        await fs.promises.mkdir(process.env.PREVIEW_DIR, { recursive: true });
        await page.$eval('#online-auth-form', el => el.scrollIntoView({ block: 'start' }));
        await page.screenshot({ path: path.join(process.env.PREVIEW_DIR, 'mobile.png'), fullPage: true });
      }
      await page.$eval('#online-email', el => { el.value = 'alice@example.test'; });
      await page.$eval('#online-password', el => { el.value = 'synthetic-test-password'; });
      const signInState = await page.evaluate(() => {
        const state = window.__mockBackend;
        const form = document.querySelector('#online-auth-form');
        const start = state.authCalls.filter(call => call.method === 'signInWithPassword').length;
        const submit = () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        submit();
        const pending = {
          busy: document.querySelector('#online-auth-panel').getAttribute('aria-busy'),
          emailDisabled: document.querySelector('#online-email').disabled,
          passwordDisabled: document.querySelector('#online-password').disabled,
          signInDisabled: document.querySelector('#online-signin').disabled,
          signUpDisabled: document.querySelector('#online-signup').disabled,
          resetDisabled: document.querySelector('#online-reset-request').disabled
        };
        submit();
        document.querySelector('#online-signup').dispatchEvent(new MouseEvent('click', { bubbles: true }));
        document.querySelector('#online-reset-request').dispatchEvent(new MouseEvent('click', { bubbles: true }));
        return {
          pending,
          calls: state.authCalls.filter(call => call.method === 'signInWithPassword').length - start,
          crossCalls: state.authCalls.filter(call => call.method === 'signUp' || call.method === 'resetPasswordForEmail').length
        };
      });
      assert.equal(signInState.calls, 1, 'duplicate form submits start only one sign-in request');
      assert.equal(signInState.crossCalls, 0, 'sign-up and reset stay locked while sign-in is in flight');
      assert.deepEqual(signInState.pending, { busy: 'true', emailDisabled: true, passwordDisabled: true, signInDisabled: true, signUpDisabled: true, resetDisabled: true }, 'all email-auth controls expose one shared pending state');
      await page.waitForFunction(() => !document.querySelector('#online-auth-panel').hasAttribute('aria-busy') && !document.querySelector('#online-account-panel').classList.contains('hidden'));
      await page.click('#online-signout');
      await page.waitForFunction(() => !document.querySelector('#online-auth-panel').classList.contains('hidden') && !document.querySelector('#online-auth-panel').hasAttribute('aria-busy'));
      assert.equal(await page.$eval('#online-email', el => el.disabled), false, 'email field unlocks after sign-out');

      await page.evaluate(() => { window.__mockBackend.failAuth = 'signUp'; });
      await page.$eval('#online-password', el => { el.value = 'synthetic-test-password'; });
      const signUpState = await page.evaluate(() => {
        const state = window.__mockBackend;
        const button = document.querySelector('#online-signup');
        const start = state.authCalls.filter(call => call.method === 'signUp').length;
        button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        return { calls: state.authCalls.filter(call => call.method === 'signUp').length - start, busy: document.querySelector('#online-auth-panel').getAttribute('aria-busy') };
      });
      assert.deepEqual(signUpState, { calls: 1, busy: 'true' }, 'duplicate account-create events share the same request lock');
      await page.waitForFunction(() => document.querySelector('#online-status').textContent.includes('Account creation failed:') && !document.querySelector('#online-auth-panel').hasAttribute('aria-busy'));
      assert.equal(await page.$eval('#online-signup', el => el.disabled), false, 'failed account creation unlocks the controls for retry');

      await page.evaluate(() => { window.__mockBackend.failAuth = 'resetPasswordForEmail'; });
      const resetState = await page.evaluate(() => {
        const state = window.__mockBackend;
        const button = document.querySelector('#online-reset-request');
        const start = state.authCalls.filter(call => call.method === 'resetPasswordForEmail').length;
        button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        return { calls: state.authCalls.filter(call => call.method === 'resetPasswordForEmail').length - start, busy: document.querySelector('#online-auth-panel').getAttribute('aria-busy') };
      });
      assert.deepEqual(resetState, { calls: 1, busy: 'true' }, 'duplicate reset events share the same request lock');
      await page.waitForFunction(() => document.querySelector('#online-status').textContent.includes('Password reset could not be requested:') && !document.querySelector('#online-auth-panel').hasAttribute('aria-busy'));
      assert.equal(await page.$eval('#online-reset-request', el => el.disabled), false, 'failed password reset unlocks the controls for retry');
      assert.deepEqual(errors, [], 'the auth single-flight flow has no uncaught JavaScript errors');
      console.log('Online email-auth single-flight browser regression passed.');
      return;
    }
    await page.select('#online-mode', 'classic');
    assert.equal(await page.$eval('#online-signup', el => el.classList.contains('hidden')), false, 'email account creation remains available for other modes');
    const clientConfig = await page.evaluate(() => window.__mockBackend.clientCalls[0]);
    assert.equal(clientConfig.url, 'https://exggyvbsqhoasrqgzerf.supabase.co', 'client is constructed for the dedicated Online Ludo project');
    assert.equal(clientConfig.options.auth.flowType, 'pkce', 'browser auth uses PKCE');
    await page.$eval('#online-email', el => { el.value = 'alice@example.test'; });
    await page.$eval('#online-password', el => { el.value = 'not-a-real-password'; });
    await page.evaluate(() => { window.__mockBackend.failAuth = 'signInWithPassword'; });
    await page.click('#online-signin');
    await page.waitForFunction(() => document.querySelector('#online-status').textContent.includes('Sign-in failed: Invalid login credentials'));
    assert.equal(await page.$eval('#online-password', el => el.value), '', 'password field is cleared after a sign-in attempt');
    await page.evaluate(() => { window.__mockBackend.failAuth = null; });
    await page.$eval('#online-password', el => { el.value = 'synthetic-test-password'; });
    await page.click('#online-signin');
    assert.deepEqual(sdkRequests, [], 'mocked Supabase client prevents external SDK or project traffic in this deterministic test');

    await page.waitForFunction(() => document.querySelector('#online-account-panel').classList.contains('hidden') === false && document.querySelector('#online-profile-name').value === 'Alice');
    if (process.env.ONLINE_JOIN_GUARD_ONLY === '1') {
      await page.$eval('#online-join-code', el => { el.value = 'invite-room-code'; });
      if (process.env.PREVIEW_DIR) {
        await fs.promises.mkdir(process.env.PREVIEW_DIR, { recursive: true });
        await page.$eval('#online-join-code', el => el.scrollIntoView({ block: 'center' }));
        await page.screenshot({ path: path.join(process.env.PREVIEW_DIR, 'mobile.png'), fullPage: true });
      }
      const pendingState = await page.evaluate(() => {
        const button = document.querySelector('#online-join-room');
        const state = window.__mockBackend;
        button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        const firstClick = { disabled: button.disabled, codeDisabled: document.querySelector('#online-join-code').disabled, ariaBusy: button.getAttribute('aria-busy'), label: button.textContent, status: document.querySelector('#online-status').textContent };
        button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        return { firstClick, joinCalls: state.rpcCalls.filter(call => call.name === 'join_room').length };
      });
      assert.equal(pendingState.joinCalls, 1, 'two synchronous Join events send only one room-join RPC');
      assert.deepEqual(pendingState.firstClick, { disabled: true, codeDisabled: true, ariaBusy: 'true', label: 'Joining…', status: 'Joining room…' }, 'the Join control, code field, and live status expose the pending state immediately');
      await page.waitForFunction(() => !document.querySelector('#online-room-card').classList.contains('hidden') && !document.querySelector('#online-join-room').disabled);
      assert.equal(await page.$eval('#online-join-room', el => el.getAttribute('aria-busy')), null, 'the busy state clears after the room is attached');
      assert.equal(await page.$eval('#online-join-code', el => el.disabled), false, 'the invite field becomes available again after completion');
      await page.click('#online-leave-room');
      await page.waitForFunction(() => document.querySelector('#online-room-card').classList.contains('hidden'));
      await page.evaluate(() => { window.__mockBackend.failRpc = 'join_room'; });
      await page.$eval('#online-join-code', el => { el.value = 'retry-room-code'; });
      await page.click('#online-join-room');
      await page.waitForFunction(() => document.querySelector('#online-status').textContent.includes('Could not join room:'));
      await page.waitForFunction(() => !document.querySelector('#online-join-room').disabled && !document.querySelector('#online-join-code').disabled);
      assert.equal(await page.$eval('#online-join-room', el => el.textContent), 'Join', 'a failed join restores the original control label for retry');
      assert.deepEqual(errors, [], 'the join single-flight flow has no uncaught JavaScript errors');
      console.log('Online invite-join single-flight browser regression passed.');
      return;
    }
    const signInCall = await page.evaluate(() => window.__mockBackend.authCalls.find(call => call.method === 'signInWithPassword'));
    assert.equal(signInCall.email, 'alice@example.test', 'typed email is passed to Supabase Auth');
    assert.equal(Object.hasOwn(signInCall, 'password'), false, 'auth mock records no password value');
    assert.equal(await page.$eval('#online-wallet-coins', el => el.textContent), '1,250', 'cloud coin balance loads from the wallet row');
    assert.equal(await page.$eval('#online-wallet-diamonds', el => el.textContent), '7', 'cloud diamond balance loads from the wallet row');
    assert.match(await page.$eval('#online-profile-handle', el => el.textContent), /@alice123/, 'cloud profile handle loads');
    await page.waitForFunction(() => window.__mockBackend.channels.some(channel => channel.name.startsWith('crossfour-wallet-')) && window.__mockBackend.channels.some(channel => channel.name.startsWith('crossfour-profile-')) && window.__mockBackend.channels.some(channel => channel.name.startsWith('crossfour-history-')));

    if (process.env.ONLINE_ROOM_REQUEST_LOCK_ONLY === '1') {
      const roomRequestCount = await page.evaluate(() => window.__mockBackend.rpcCalls.length);
      await page.evaluate(() => { window.__mockBackend.delayRpc = 'create_room'; window.__mockBackend.delayRpcMs = 350; });
      await page.click('#online-create-room');
      await page.waitForFunction(() => document.querySelector('#online-create-room').disabled && document.querySelector('#online-quick-match').disabled);
      assert.equal(await page.$eval('#online-create-room', button => button.getAttribute('aria-busy')), 'true', 'room creation exposes its pending state accessibly');
      await page.evaluate(() => {
        ['online-create-room', 'online-quick-match'].forEach(id => document.getElementById(id).dispatchEvent(new MouseEvent('click', { bubbles: true })));
      });
      await new Promise(resolve => setTimeout(resolve, 60));
      const overlappingRoomRequests = await page.evaluate(start => window.__mockBackend.rpcCalls.slice(start).map(call => call.name), roomRequestCount);
      assert.deepEqual(overlappingRoomRequests, ['create_room'], 'rapid repeated create/quick-match events cannot start a second room request');
      await page.waitForFunction(() => !document.querySelector('#online-room-card').classList.contains('hidden') && document.querySelector('#online-create-room').getAttribute('aria-busy') === null);
      assert.equal(await page.$eval('#online-create-room', button => button.disabled), false, 'room controls unlock after the server response and room refresh complete');
      console.log('Online room request single-flight browser regression passed.');
      return;
    }

    await page.$eval('#online-profile-name', el => { el.value = 'Alice Online'; });
    await page.click('#online-profile-form button[type="submit"]');
    await page.waitForFunction(() => document.querySelector('#online-profile-name').value === 'Alice Online');
    assert.equal(await page.evaluate(() => window.__mockBackend.tables.profiles.find(row => row.id === 'user-one').display_name), 'Alice Online', 'profile edit persists through the Supabase client path');
    if (process.env.ONLINE_START_GUARD_ONLY === '1') {
      await page.click('#online-create-room');
      await page.waitForFunction(() => !document.querySelector('#online-room-card').classList.contains('hidden') && document.querySelector('#online-invite-code').value === 'A7K2P9');
      await page.click('#online-ready');
      await page.waitForFunction(() => document.querySelector('#online-ready').textContent === 'Mark not ready');
      await verifyStartRoomGuard(page);
      console.log('Online Ludo Start-room browser checks passed (duplicate submission blocked; success and failure clear pending state).');
      return;
    }

    await page.evaluate(() => {
      const state = window.__mockBackend;
      const wallet = state.tables.wallets[0];
      wallet.coins = 2500;
      wallet.diamonds = 12;
      state.emit('wallets', { event: 'UPDATE', old: { user_id: 'user-one' }, new: wallet });
    });
    await page.waitForFunction(() => document.querySelector('#online-wallet-coins').textContent === '2,500' && document.querySelector('#online-wallet-diamonds').textContent === '12');
    if (process.env.ONLINE_ROOM_JOIN_AUTH_GUARD_ONLY === '1') {
      await page.evaluate(() => { window.__mockBackend.delayJoinRoom = true; });
      await page.$eval('#online-join-code', el => { el.value = 'C2D8F4'; });
      await page.click('#online-join-room');
      await page.waitForFunction(() => typeof window.__mockBackend.completeJoinRoom === 'function');
      await page.evaluate(() => {
        const state = window.__mockBackend;
        state.session = { user: { id: 'user-two', email: 'bob@example.test' } };
        state.authListeners.forEach(listener => listener('SIGNED_IN', state.session));
      });
      await page.waitForFunction(() => window.__mockBackend.channels.some(channel => channel.name === 'crossfour-profile-user-two'));
      await page.evaluate(() => window.__mockBackend.completeJoinRoom());
      await new Promise(resolve => setTimeout(resolve, 100));
      const staleJoinOutcome = await page.evaluate(() => ({
        userId: window.__mockBackend.session.user.id,
        storedRoom: sessionStorage.getItem('crossfour.online.room'),
        staleRoomChannelCreated: window.__mockBackend.channels.some(channel => channel.name === 'crossfour-room-stale-invite-room')
      }));
      assert.equal(staleJoinOutcome.userId, 'user-two', 'the newer signed-in identity remains active');
      assert.equal(staleJoinOutcome.storedRoom, null, 'a delayed join from the previous account cannot persist a room in the new session');
      assert.equal(staleJoinOutcome.staleRoomChannelCreated, false, 'a delayed join cannot subscribe the new account to the previous request room');
      assert.deepEqual(errors, [], 'the auth-switch regression has no uncaught JavaScript errors');
      console.log('Online room join auth-generation regression passed.');
      return;
    }

    await page.waitForFunction(() => !document.querySelector('#online-championship-enter').disabled);
    await page.select('#online-championship-fee', '100');
    await page.click('#online-championship-enter');
    await page.waitForFunction(() => document.querySelector('#online-championship-status').textContent.includes('Waiting for entrants'));
    await page.waitForFunction(() => document.querySelector('#online-wallet-coins').textContent === '2,400');
    assert.equal(await page.evaluate(() => window.__mockBackend.rpcCalls.findLast(call => call.name === 'enter_online_championship').args.p_entry_fee), 100, 'Championship entry uses the selected virtual buy-in');
    assert.equal(await page.$eval('#online-wallet-coins', el => el.textContent), '2,400', 'server-held Championship entry is reflected in the cloud wallet');
    await page.click('#online-championship-leave');
    await page.waitForFunction(() => document.querySelector('#online-championship-status').textContent.startsWith('Eight signed-in players'));
    await page.waitForFunction(() => document.querySelector('#online-wallet-coins').textContent === '2,500');
    assert.equal(await page.$eval('#online-wallet-coins', el => el.textContent), '2,500', 'leaving while waiting refunds the selected cloud-coin entry');

    await page.click('#online-quick-match');
    await page.waitForFunction(() => !document.querySelector('#online-room-card').classList.contains('hidden') && document.querySelector('#online-room-mode').textContent.startsWith('Classic · 2 seats'));
    assert.equal(await page.$eval('#online-room-entry', el => el.classList.contains('hidden')), true, 'room-entry actions are hidden while a table is open');
    assert.equal(await page.$eval('#online-room-entry-note', el => !el.classList.contains('hidden')), true, 'the user is told to leave the current table before matchmaking again');
    await captureRoomPreview(page);
    await verifyReadyToggleGuard(page);
    if (process.env.ONLINE_READY_GUARD_ONLY === '1') {
      console.log('Online Ludo Ready-toggle browser checks passed (duplicate submission blocked; success and failure both clear pending state).');
      return;
    }
    assert.match(await page.$eval('#online-room-roster', el => el.textContent), /Bob[\s\S]*Seat 1[\s\S]*Alice Online[\s\S]*Seat 2/, 'matchmaking loads a room roster with cloud names in assigned seat order');
    await page.evaluate(() => {
      const state = window.__mockBackend;
      const bob = state.tables.profiles.find(row => row.id === 'user-two');
      bob.display_name = 'Bobby Live';
      state.emit('profiles', { event: 'UPDATE', old: { id: 'user-two' }, new: bob });
    });
    await page.waitForFunction(() => document.querySelector('#online-room-roster').textContent.includes('Bobby Live'));
    assert.ok((await page.evaluate(() => window.__mockBackend.snapshot())).channels.some(channel => channel.tables.includes('room_members')), 'room roster/status changes subscribe through Realtime');

    await page.click('#online-leave-room');
    await page.waitForFunction(() => document.querySelector('#online-room-card').classList.contains('hidden'));
    assert.equal(await page.$eval('#online-room-entry', el => !el.classList.contains('hidden')), true, 'leaving a room restores matchmaking and invite controls');
    assert.equal(await page.$eval('#online-room-entry-note', el => el.classList.contains('hidden')), true, 'the room-entry note disappears after leaving');
    if (process.env.ONLINE_CHESS_REVIEW_ONLY !== '1') {
    await page.click('#online-create-room');
    await page.waitForFunction(() => !document.querySelector('#online-room-card').classList.contains('hidden') && document.querySelector('#online-invite-code').value === 'A7K2P9');
    assert.match(await page.$eval('#online-invite-code', el => el.value), /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/, 'newly created rooms display exactly six ambiguity-free invite characters');
    assert.deepEqual(await page.$eval('#online-join-code', el => [el.maxLength, el.placeholder]), [6, '6-character code'], 'manual join input advertises and enforces the six-character format');
    assert.equal(await page.$eval('#online-start-room', button => button.disabled), true, 'the host cannot start until every room member is ready');
    assert.equal(await page.$eval('#online-room-entry', el => el.classList.contains('hidden')), true, 'creating a room also hides other room-entry actions');
    if (process.env.ROOM_ENTRY_ONLY) {
      await page.click('#online-leave-room');
      await page.waitForFunction(() => document.querySelector('#online-room-card').classList.contains('hidden'));
      assert.equal(await page.$eval('#online-room-entry', el => !el.classList.contains('hidden')), true, 'leaving a created room restores the room-entry actions');
      await page.$eval('#online-join-code', el => { el.value = ' b6c4d8 '; });
      await page.click('#online-join-room');
      await page.waitForFunction(() => !document.querySelector('#online-room-card').classList.contains('hidden') && document.querySelector('#online-invite-code').value === 'B6C4D8');
      assert.equal(await page.$eval('#online-room-entry', el => el.classList.contains('hidden')), true, 'joining by invite hides the room-entry actions');
      await page.click('#online-leave-room');
      await page.waitForFunction(() => document.querySelector('#online-room-card').classList.contains('hidden'));
      assert.equal(await page.$eval('#online-room-entry', el => !el.classList.contains('hidden')), true, 'leaving an invite room restores the room-entry actions');
      assert.deepEqual(errors, [], 'focused room-entry flow has no uncaught JavaScript errors');
      console.log('Online room-entry lifecycle passed (quick match, create, invite join, and leave).');
      return;
    }
    assert.equal(await page.$eval('#online-invite-feedback', el => el.getAttribute('role') === 'status' && el.getAttribute('aria-live') === 'polite'), true, 'invite feedback is announced accessibly');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'invite controls fit the mobile viewport without horizontal scrolling');
    await page.setViewport({ width: 320, height: 740, isMobile: true, hasTouch: true });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'invite actions also fit a narrow 320-pixel handset');
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.evaluate(() => {
      window.__inviteShareCalls = [];
      window.__inviteClipboardCalls = [];
      window.__resolveInviteShare = null;
      Object.defineProperty(navigator, 'share', { configurable: true, value(data) { window.__inviteShareCalls.push(data); return new Promise(resolve => { window.__resolveInviteShare = resolve; }); } });
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText(text) { window.__inviteClipboardCalls.push(text); return Promise.resolve(); } } });
    });
    await page.click('#online-share-invite');
    await page.waitForFunction(() => document.querySelector('#online-share-invite').disabled);
    assert.equal(await page.evaluate(() => document.querySelector('#online-share-invite').getAttribute('aria-busy') === 'true' && document.querySelector('#online-copy-invite').disabled), true, 'invite actions expose an accessible busy state during native sharing');
    await page.evaluate(() => window.__resolveInviteShare());
    await page.waitForFunction(() => document.querySelector('#online-invite-feedback').textContent.includes('Invite shared.'));
    const shareCall = await page.evaluate(() => window.__inviteShareCalls[0]);
    sharedInviteUrl = shareCall.url;
    assert.equal(shareCall.title, 'Join my Online Ludo table', 'native share uses a clear invite title');
    assert.equal(sharedInviteUrl, origin + '/?room=A7K2P9', 'shared link continues to carry the six-character room invite code');
    await page.click('#online-copy-invite');
    await page.waitForFunction(() => document.querySelector('#online-invite-feedback').textContent.includes('Invite link copied.'));
    assert.deepEqual(await page.evaluate(() => window.__inviteClipboardCalls), [sharedInviteUrl], 'copy action writes the same direct room link');
    const inviteScreenshotPath = path.resolve(__dirname, '../../artifacts/online-room-invite-mobile.png');
    fs.mkdirSync(path.dirname(inviteScreenshotPath), { recursive: true });
    await page.$eval('#online-room-card', el => el.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: inviteScreenshotPath });
    await page.evaluate(() => {
      const state = window.__mockBackend;
      const member = { room_id: 'host-room', user_id: 'user-two', seat: 1, role: 'member', ready: true };
      state.tables.room_members.push(member);
      state.emit('room_members', { event: 'INSERT', new: member });
    });
    await page.waitForFunction(() => document.querySelector('#online-room-roster').textContent.includes('Bob'));
    const clipboardCallsBeforeCancel = await page.evaluate(() => window.__inviteClipboardCalls.length);
    await page.evaluate(() => Object.defineProperty(navigator, 'share', { configurable: true, value() { return Promise.reject(Object.assign(new Error('Share dismissed'), { name: 'AbortError' })); } }));
    await page.click('#online-share-invite');
    await page.waitForFunction(() => document.querySelector('#online-invite-feedback').textContent.includes('Share cancelled.'));
    assert.equal(await page.evaluate(() => window.__inviteClipboardCalls.length), clipboardCallsBeforeCancel, 'cancelling the native share sheet does not unexpectedly copy the link');
    await page.evaluate(() => Object.defineProperty(navigator, 'share', { configurable: true, value: undefined }));
    await page.click('#online-share-invite');
    await page.waitForFunction(() => document.querySelector('#online-invite-feedback').textContent.includes('Invite link copied.'));
    assert.equal(await page.evaluate(() => window.__inviteClipboardCalls.at(-1)), sharedInviteUrl, 'unsupported native sharing falls back to clipboard copy');
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText() { return Promise.reject(new Error('Clipboard denied')); } } });
      Object.defineProperty(document, 'execCommand', { configurable: true, value() { return false; } });
    });
    await page.click('#online-copy-invite');
    await page.waitForFunction(() => document.querySelector('#online-invite-feedback').textContent.includes('The invite code is selected'));
    assert.equal(await page.$eval('#online-invite-code', el => document.activeElement === el && el.selectionStart === 0 && el.selectionEnd === el.value.length), true, 'failed clipboard access selects the room code for manual copying');
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { window.__mockClipboardText = text; } } });
      Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    });
    await page.click('#online-ready');
    await page.waitForFunction(() => document.querySelector('#online-ready').textContent === 'Mark not ready');
    assert.equal(await page.$eval('#online-start-room', button => button.disabled), false, 'the start control enables when at least two players are all ready');
    await page.evaluate(() => {
      const state = window.__mockBackend;
      const index = state.tables.room_members.findIndex(row => row.room_id === 'host-room' && row.user_id === 'user-two');
      state.readinessRemovedMember = state.tables.room_members.splice(index, 1)[0];
      state.emit('room_members', { event: 'DELETE', old: state.readinessRemovedMember });
    });
    await page.waitForFunction(() => document.querySelector('#online-start-room').disabled && document.querySelector('#online-room-status').textContent.includes('1/2 minimum players joined'));
    await page.evaluate(() => {
      const state = window.__mockBackend;
      const member = state.readinessRemovedMember;
      state.readinessRemovedMember = null;
      state.tables.room_members.push(member);
      state.emit('room_members', { event: 'INSERT', new: member });
    });
    await page.waitForFunction(() => !document.querySelector('#online-start-room').disabled && document.querySelector('#online-room-status').textContent.includes('everyone is ready'));
    await page.evaluate(() => {
      const state = window.__mockBackend;
      const member = state.tables.room_members.find(row => row.room_id === 'host-room' && row.user_id === 'user-two');
      member.ready = false;
      state.emit('room_members', { event: 'UPDATE', old: member, new: member });
    });
    await page.waitForFunction(() => document.querySelector('#online-start-room').disabled && document.querySelector('#online-room-status').textContent.includes('1/2 ready'));
    await page.evaluate(() => {
      const state = window.__mockBackend;
      const member = state.tables.room_members.find(row => row.room_id === 'host-room' && row.user_id === 'user-two');
      member.ready = true;
      state.emit('room_members', { event: 'UPDATE', old: member, new: member });
    });
    await page.waitForFunction(() => !document.querySelector('#online-start-room').disabled && document.querySelector('#online-room-status').textContent.includes('everyone is ready'));
    if (readinessOnly) {
      console.log('Online Ludo lobby readiness browser checks passed (two-player minimum and live all-ready gate).');
      return;
    }
    await page.click('#online-start-room');
      await page.waitForFunction(() => document.querySelector('#online-room-status').textContent.includes('validated by the server'));
    await page.waitForFunction(() => document.querySelector('#online-history-list').textContent.includes('Classic · Active'));
    await page.evaluate(() => {
      const state = window.__mockBackend;
      state.failNextHistoryRead = true;
      state.emit('match_history', { event: 'UPDATE', new: state.tables.match_history[0] });
    });
    await page.waitForFunction(() => !document.querySelector('#online-history-feedback').classList.contains('hidden') && !document.querySelector('#online-history-retry').disabled);
    assert.match(await page.$eval('#online-history-feedback-message', el => el.textContent), /could not be refreshed/i, 'history failures are explained beside the history list');
    assert.equal(await page.$$eval('#online-history-list li', items => items.length), 1, 'a failed refresh preserves the last successful history rows');
    await page.evaluate(() => { window.__mockBackend.delayNextRead = { table: 'match_history', ms: 120 }; });
    await page.evaluate(() => document.querySelector('#online-history-retry').click());
    await page.waitForFunction(() => !document.querySelector('#online-history-feedback').classList.contains('hidden') && document.querySelector('#online-history-retry').disabled && document.querySelector('#online-history-feedback-message').textContent.includes('Refreshing'));
    await page.waitForFunction(() => document.querySelector('#online-history-feedback').classList.contains('hidden') && document.querySelector('#online-history-list').textContent.includes('Classic · Active'));
    assert.equal(await page.$eval('#online-status', el => el.textContent), 'Match history refreshed.', 'manual retry clears the prior global error status');
    await page.evaluate(() => {
      const state = window.__mockBackend;
      state.delayNextRead = { table: 'match_history', ms: 180 };
      state.emit('match_history', { event: 'UPDATE', new: state.tables.match_history[0] });
      setTimeout(() => {
        const row = state.tables.match_history[0];
        row.status = 'completed';
        state.emit('match_history', { event: 'UPDATE', new: row });
      }, 10);
    });
    await page.waitForFunction(() => document.querySelector('#online-history-list').textContent.includes('Classic · Completed'));
    await new Promise(resolve => setTimeout(resolve, 220));
    assert.match(await page.$eval('#online-history-list', el => el.textContent), /Classic · Completed/, 'a slower stale response cannot overwrite a newer history refresh');
    await page.evaluate(() => {
      const state = window.__mockBackend;
      state.tables.match_history[0].status = 'active';
      state.emit('match_history', { event: 'UPDATE', new: state.tables.match_history[0] });
    });
    await page.waitForFunction(() => document.querySelector('#online-history-list').textContent.includes('Classic · Active'));
    if (process.env.ONLINE_HISTORY_RETRY_ONLY === '1') {
      assert.deepEqual(errors, [], 'history retry does not cause browser runtime errors');
      console.log('Online history retry browser checks passed.');
      return;
    }
      await page.waitForFunction(() => !document.querySelector('#online-match-panel').classList.contains('hidden') && document.querySelector('#online-match-version').textContent === 'Version 0');
    const recoveryRpcStart = await page.evaluate(() => window.__mockBackend.rpcCalls.length);
    await page.evaluate(() => {
      const channel = window.__mockBackend.channels.find(item => item.name === 'crossfour-room-host-room' && !item.removed);
      if (!channel) throw new Error('Active Classic room Realtime channel was not found.');
      channel.statusCallback('CHANNEL_ERROR');
      window.dispatchEvent(new Event('offline'));
      channel.statusCallback('TIMED_OUT');
    });
    await page.waitForFunction(() => document.querySelector('#online-room-connection').dataset.state === 'reconnecting');
    assert.equal(await page.$eval('#online-roll', el => el.disabled), true, 'Classic actions pause while the Realtime channel is reconnecting');
    await page.waitForFunction(start => window.__mockBackend.rpcCalls.slice(start).some(call => call.name === 'note_disconnect'), {}, recoveryRpcStart);
    await page.evaluate(() => {
      const channel = window.__mockBackend.channels.find(item => item.name === 'crossfour-room-host-room' && !item.removed);
      channel.statusCallback('SUBSCRIBED');
    });
    await page.waitForFunction(() => document.querySelector('#online-room-connection').dataset.state === 'connected' && /Room reconnected\. Latest server state restored\./.test(document.querySelector('#online-status').textContent));
    assert.deepEqual(await page.evaluate(start => window.__mockBackend.rpcCalls.slice(start).map(call => call.name).filter(name => name === 'note_disconnect' || name === 'rejoin_match'), recoveryRpcStart), ['note_disconnect', 'rejoin_match'], 'a transient Realtime outage records one Classic disconnect and performs one same-seat rejoin in order');
    if (recoveryOnly) {
      console.log('Online Realtime recovery browser regression passed.');
      return;
    }
      await page.waitForFunction(() => !document.querySelector('#game').classList.contains('hidden') && document.querySelector('#board') && document.querySelector('#online-match-pieces').classList.contains('hidden'));
      const matchBeforeGrace = await page.evaluate(() => {
        const backend = window.__mockBackend;
        const match = backend.tables.match_states.find(row => row.room_id === 'host-room');
        const history = backend.tables.match_history.find(row => row.room_id === 'host-room');
        return { version: match.version, state: JSON.parse(JSON.stringify(match.state)), historyStatus: history.status };
      });
      await page.evaluate(() => {
        const backend = window.__mockBackend;
        const match = backend.tables.match_states.find(row => row.room_id === 'host-room');
        const graceUntil = Date.now() + 400;
        match.state = Object.assign({}, match.state, {
          players: [0, 1, 2],
          pieces: [match.state.pieces[0], match.state.pieces[1], [-1, -1, -1, -1], null],
          grace: { seat: 1, until: graceUntil },
          abandoned: []
        });
        // Server sets room_members.disconnected_at per seat (20s window);
        // the multi-seat scheduler reads that, not only state.grace.
        backend.tables.room_members.forEach(member => {
          if (member.room_id === 'host-room' && Number(member.seat) === 1) {
            member.disconnected_at = new Date(graceUntil - 20000).toISOString();
          }
        });
        backend.emit('match_states', { event: 'UPDATE', new: match });
      });
      await page.waitForFunction(() => {
        const backend = window.__mockBackend;
        const match = backend.tables.match_states.find(row => row.room_id === 'host-room');
        return backend.rpcCalls.some(call => call.name === 'expire_grace') && match.state.phase === 'roll' && match.state.abandoned.includes(1);
      });
      const graceExpiryResult = await page.evaluate(() => {
        const backend = window.__mockBackend;
        const match = backend.tables.match_states.find(row => row.room_id === 'host-room');
        return { calls: backend.rpcCalls.filter(call => call.name === 'expire_grace'), version: match.version, state: match.state, roomStatus: backend.tables.rooms.find(row => row.id === 'host-room').status };
      });
      assert.equal(graceExpiryResult.calls.length, 1, 'an expired reconnect window invokes the authoritative expiry RPC once');
      assert.equal(graceExpiryResult.calls[0].args.p_room_id, 'host-room', 'grace expiry is scoped to the active room');
      assert.equal(graceExpiryResult.state.abandoned.includes(1), true, 'the disconnected seat is marked abandoned after its grace period');
      assert.equal(graceExpiryResult.state.phase, 'roll', 'the game continues while two of three seats remain active');
      assert.equal(graceExpiryResult.roomStatus, 'active', 'one abandonment does not prematurely complete a room with two active players');
      if (process.env.ONLINE_GRACE_ONLY === '1') {
        assert.deepEqual(errors, [], 'the grace-expiry browser flow has no uncaught page errors');
        console.log('Online reconnect-grace browser regression passed (room-scoped RPC, abandoned seat, remaining active players continue).');
        return;
      }
      await page.evaluate(saved => {
        const backend = window.__mockBackend;
        const match = backend.tables.match_states.find(row => row.room_id === 'host-room');
        const room = backend.tables.rooms.find(row => row.id === 'host-room');
        const history = backend.tables.match_history.find(row => row.room_id === 'host-room');
        // Keep the authoritative version monotonic: expire_grace already
        // advanced it, and refreshRoom rightly ignores a rewound version.
        match.state = saved.state;
        room.status = 'active'; history.status = saved.historyStatus;
        backend.emit('match_states', { event: 'UPDATE', new: match });
        backend.emit('rooms', { event: 'UPDATE', new: room });
        backend.emit('match_history', { event: 'UPDATE', new: history });
      }, matchBeforeGrace);
      await page.waitForFunction(() => document.querySelector('#online-match-version').textContent === 'Version 1' && document.querySelector('#online-room-status').textContent.includes('match is active') && window.__cf.game && window.__cf.game.st.players.length === 2 && !(window.__cf.game.st.abandoned || []).length);
      await page.evaluate(() => { window.__mockBackend.failRpc = 'roll_match'; });
      await page.evaluate(() => document.querySelector('#game .pod[data-seat="0"] .pdice').click());
      await page.waitForFunction(() => document.querySelector('#online-status').textContent.includes('Retry uses the same action ID.'));
      const firstRollId = await page.evaluate(() => window.__mockBackend.rpcCalls.findLast(call => call.name === 'roll_match').args.p_action_id);
      await page.evaluate(() => { window.__mockBackend.failRpc = null; });
      // The lobby is hidden behind the active board, so retry through the
      // board's own retry control (same pending-action handler).
      assert.equal(await page.$eval('#online', el => el.classList.contains('hidden')), true, 'the lobby stays hidden behind the active Classic board');
      await page.click('#online-board-retry');
      await page.waitForFunction(() => document.querySelector('#online-match-version').textContent === 'Version 2' && document.querySelector('#online-match-dice').textContent.includes('rolled 6'));
      await page.evaluate(() => document.querySelector('#game .pod[data-seat="0"] .pdice').click());
      await page.waitForFunction(() => document.querySelector('#online-match-version').textContent === 'Version 3' && document.querySelector('#online-match-turn').textContent.includes('choose a legal token move'));
      await page.waitForFunction(() => {
        const g = window.__cf && window.__cf.game;
        const pawn = document.querySelector('#pieces .pc[data-seat="0"][data-piece="0"]');
        return g && g.online && g.st.phase === 'move' && g.st.moves.some(m => m.piece === 0) && !window.__cf.busy && pawn && !pawn.disabled;
      });
      await page.click('#pieces .pc[data-seat="0"][data-piece="0"]');
      await page.waitForFunction(() => document.querySelector('#online-match-version').textContent === 'Version 4' && window.__cf.game && window.__cf.game.st.pieces[0][0] === 0, { timeout: 10000 }).catch(async error => {
        const state = await page.evaluate(() => ({
          status: document.querySelector('#online-status') && document.querySelector('#online-status').textContent,
          version: document.querySelector('#online-match-version') && document.querySelector('#online-match-version').textContent,
          game: window.__cf && window.__cf.game ? { online: window.__cf.game.online, phase: window.__cf.game.st.phase, turn: window.__cf.game.st.turn, pieces: window.__cf.game.st.pieces } : null,
          calls: window.__mockBackend.rpcCalls.slice(-8).map(call => call.name),
          match: window.__mockBackend.tables.match_states.find(row => row.room_id === window.__mockBackend.activeRoomId)
        }));
        console.error('Online move failure diagnostics:', JSON.stringify(state), 'page errors:', errors);
        throw error;
      });
      const matchCalls = await page.evaluate(() => window.__mockBackend.rpcCalls.filter(call => ['roll_match', 'move_match'].includes(call.name)));
      assert.equal(matchCalls[0].args.p_action_id, firstRollId, 'retry sends the same idempotency key after a dropped action');
      assert.equal(Object.hasOwn(matchCalls[0].args, 'p_die'), false, 'client cannot pass a dice face into the server roll RPC');
      assert.equal(Object.hasOwn(matchCalls[2].args, 'p_die'), false, 'move RPC receives only a server queue index, not a forged die face');
      await page.waitForFunction(() => document.querySelector('#online-match-turn').textContent.includes('Bobby Live · waiting for their turn'));
      assert.ok((await page.evaluate(() => window.__mockBackend.snapshot())).channels.some(channel => channel.tables.includes('match_states')), 'live match-state changes are subscribed and re-read after reconnect');
      await page.evaluate(() => window.__mockBackend.emit('match_history', { event: 'INSERT', new: { id: 'history-one', user_id: 'user-one' } }));

    await page.evaluate(() => document.querySelector('#btn-home').click());
    const leaveCallsBeforeActiveLeave = await page.evaluate(() => window.__mockBackend.rpcCalls.filter(call => call.name === 'leave_room').length);
    await page.click('#online-leave-room');
    await page.waitForSelector('#confirm:not(.hidden)');
    assert.equal(await page.$eval('#confirm-title', el => el.textContent), 'Leave active match?', 'leaving an active match asks for confirmation first');
    assert.equal(await page.$eval('#confirm-yes', el => el.textContent), 'Leave match', 'the active-match confirmation labels the destructive action');
    assert.equal(await page.evaluate(() => window.__mockBackend.rpcCalls.filter(call => call.name === 'leave_room').length), leaveCallsBeforeActiveLeave, 'no leave request is sent before the player confirms');
    await page.click('#confirm-yes');
    await page.waitForFunction(() => document.querySelector('#online-room-card').classList.contains('hidden'));
    assert.equal(await page.$eval('#online-room-entry', el => !el.classList.contains('hidden')), true, 'leaving an active Classic match restores matchmaking');
    }
    await page.$eval('#online-capacity', el => { el.value = '3'; el.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.select('#online-mode', 'ludo_chess');
    assert.equal(await page.$eval('#online-capacity', el => el.value + ':' + el.disabled), '2:true', 'Chess mode forces and locks a two-player table');
    assert.match(await page.$eval('#online-mode-note', el => el.textContent), /exactly two players/i, 'the mode explanation states the two-seat rule');
    await page.select('#online-mode', 'classic');
    assert.equal(await page.$eval('#online-capacity', el => el.value + ':' + el.disabled), '3:false', 'switching back to Classic restores the selected capacity');
    await page.select('#online-mode', 'ludo_chess');
    await page.click('#online-create-room');
    await page.waitForFunction(() => !document.querySelector('#online-room-card').classList.contains('hidden') && document.querySelector('#online-invite-code').value === 'B6C4D8').catch(async error => {
      console.error('Chess create diagnostics:', JSON.stringify(await page.evaluate(() => ({
        invite: document.querySelector('#online-invite-code').value,
        cardHidden: document.querySelector('#online-room-card').classList.contains('hidden'),
        status: document.querySelector('#online-status').textContent,
        mode: document.querySelector('#online-mode').value,
        createDisabled: document.querySelector('#online-create-room').disabled,
        rpc: window.__mockBackend.rpcCalls.slice(-5)
      }))), 'page errors:', errors);
      throw error;
    });
    assert.equal(await page.$eval('#online-room-entry', el => el.classList.contains('hidden')), true, 'Ludo Chess rooms use the same one-current-room navigation state');
    await page.waitForFunction(() => document.querySelector('#online-room-mode').textContent.startsWith('Ludo Chess · 2 seats'));
    await page.click('#online-ready');
    await page.waitForFunction(() => document.querySelector('#online-ready').textContent === 'Mark not ready');
    await page.click('#online-start-room');
    await page.waitForFunction(() => !document.querySelector('#online-chess-play').classList.contains('hidden') && document.querySelectorAll('#online-chess-board [data-square]').length === 64);
    assert.equal(await page.$eval('#online-chess-screen', el => !el.classList.contains('hidden') && el.getAttribute('aria-hidden') === 'false'), true, 'an active Chess room opens the dedicated accessible play screen');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'online-chess-screen-title', 'opening the play screen moves focus to its visible title');
    assert.match(await page.$eval('#online-chess-screen-title', el => getComputedStyle(el).outlineStyle), /solid/, 'the focused screen title has a visible focus indicator');
    assert.equal(await page.$eval('#online-match-panel', el => el.parentElement.id), 'online-chess-screen', 'the Chess match panel is moved into the focused screen without duplicating state');
    assert.equal(await page.$eval('#online-chess-red-clock', el => el.textContent.trim()), 'Untimed', 'the UI does not invent a clock absent from server match state');
    assert.equal(await page.$eval('#online-chess-resign', el => !el.classList.contains('hidden')), true, 'the active player sees the existing resignation control');
    assert.equal(await page.$eval('#online-chess-screen-title', el => el.textContent), 'Ludo Chess', 'the play screen has a clear accessible title');
    const boardSemantics = await page.evaluate(() => {
      const board = document.querySelector('#online-chess-board');
      return { role: board.getAttribute('role'), rowCount: board.getAttribute('aria-rowcount'), colCount: board.getAttribute('aria-colcount'), describedBy: board.getAttribute('aria-describedby'), rows: [...board.children].map(row => ({ role: row.getAttribute('role'), index: row.getAttribute('aria-rowindex'), cells: row.children.length })), firstSquareRole: board.querySelector('[data-square="0"]').getAttribute('role'), firstSquareName: board.querySelector('[data-square="0"]').getAttribute('aria-label'), firstSquareDisabled: board.querySelector('[data-square="0"]').getAttribute('aria-disabled'), firstSquareSelected: board.querySelector('[data-square="0"]').getAttribute('aria-selected') };
    });
    assert.equal(boardSemantics.role + ':' + boardSemantics.rowCount + ':' + boardSemantics.colCount, 'grid:8:8', 'the board exposes an 8-by-8 ARIA grid');
    assert.equal(boardSemantics.rows.length, 8, 'the Chess grid has eight explicit accessible rows');
    assert.ok(boardSemantics.rows.every((row, index) => row.role === 'row' && row.index === String(index + 1) && row.cells === 8), 'each grid row exposes its index and eight squares');
    assert.equal(boardSemantics.firstSquareRole, 'gridcell', 'each square exposes the gridcell role');
    assert.match(boardSemantics.firstSquareName, /(?:Red|Blue) rook on a8/, 'each square has a spoken piece and coordinate name');
    assert.equal(boardSemantics.firstSquareDisabled, 'false', 'the active player can act on their own turn');
    assert.equal(boardSemantics.firstSquareSelected, 'false', 'square selection state is exposed to assistive technology');
    assert.match(await page.$eval('#online-chess-board-instructions', el => el.textContent), /arrow keys[\s\S]*Enter or Space/i, 'keyboard instructions describe board navigation and activation');
    const liveSemantics = await page.evaluate(() => ['online-chess-status', 'online-chess-announcement', 'online-room-connection'].map(id => { const el = document.getElementById(id); return [el.getAttribute('role'), el.getAttribute('aria-live'), el.getAttribute('aria-atomic')]; }));
    assert.ok(liveSemantics.every(parts => parts[0] === 'status' && parts[1] === 'polite' && parts[2] === 'true'), 'turn, move-result, and connection updates use polite atomic status announcements');
    assert.match(await page.$eval('#online-chess-status', el => el.textContent), /Alice.*your move/, 'the current turn is announced with the player name');
    assert.equal(await page.$$eval('#online-chess-board [data-square][tabindex="0"]', cells => cells.length), 1, 'the chess grid uses a single roving keyboard tab stop');
    await page.focus('#online-chess-board [data-square="52"]');
    assert.equal(await page.$eval('#online-chess-board [data-square="52"]', el => el.tabIndex), 0, 'the focused square becomes the roving tab stop');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.square), '53', 'arrow keys move keyboard focus across board squares');
    assert.equal(await page.$eval('#online-chess-board [data-square="53"]', el => el.tabIndex), 0, 'arrow navigation moves the single tab stop with focus');
    assert.equal(await page.$eval('#online-chess-board [data-square="52"]', el => el.tabIndex), -1, 'the previous square leaves the tab sequence');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'online-chess-offer-draw', 'Tab exits the grid to the first visible draw-offer control');
    await page.keyboard.down('Shift');
    await page.keyboard.press('Tab');
    await page.keyboard.up('Shift');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.square), '53', 'Shift+Tab re-enters the grid at its current roving tab stop');
    const mobileBoard = await page.evaluate(() => ({ board: document.querySelector('#online-chess-board').getBoundingClientRect().width, viewport: innerWidth, square: document.querySelector('#online-chess-board [data-square]').getBoundingClientRect().width, overflow: document.documentElement.scrollWidth > innerWidth }));
    assert.equal(mobileBoard.overflow, false, 'the Chess screen has no horizontal overflow on a phone viewport');
    assert.ok(mobileBoard.board <= mobileBoard.viewport && mobileBoard.square >= 35, 'the mobile board fits the screen with practical touch targets');
    const touchTargets = await page.evaluate(() => ['#online-chess-back', '#online-leave-room', '#online-chess-offer-draw', '#online-chess-resign'].map(selector => { const r = document.querySelector(selector).getBoundingClientRect(); return { selector, width: r.width, height: r.height }; }));
    assert.ok(touchTargets.every(target => target.width >= 24 && target.height >= 44), 'room navigation and gameplay actions have WCAG-sized mobile tap targets: ' + JSON.stringify(touchTargets));
    const contrast = await page.evaluate(() => {
      function rgb(value) { return value.match(/[\d.]+/g).slice(0, 3).map(Number).map(channel => channel / 255); }
      function luminance(value) { const channels = rgb(value).map(channel => channel <= .04045 ? channel / 12.92 : Math.pow((channel + .055) / 1.055, 2.4)); return .2126 * channels[0] + .7152 * channels[1] + .0722 * channels[2]; }
      function ratio(foreground, background) { const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a); return (values[0] + .05) / (values[1] + .05); }
      const light = document.querySelector('#online-chess-board [data-square="52"]');
      const dark = document.querySelector('#online-chess-board [data-square="56"]');
      const lightCoordinate = document.querySelector('#online-chess-board [data-square="0"]');
      return {
        lightCoordinate: ratio(getComputedStyle(lightCoordinate.querySelector('.square-coord')).color, getComputedStyle(lightCoordinate).backgroundColor),
        darkCoordinate: ratio(getComputedStyle(dark.querySelector('.square-coord')).color, getComputedStyle(dark).backgroundColor),
        lightPieceEdge: ratio(getComputedStyle(light.querySelector('.online-chess-piece')).webkitTextStrokeColor, getComputedStyle(light).backgroundColor),
        darkPieceEdge: ratio(getComputedStyle(dark.querySelector('.online-chess-piece')).webkitTextStrokeColor, getComputedStyle(dark).backgroundColor),
        focus: { outline: getComputedStyle(document.activeElement).outlineColor, shadow: getComputedStyle(document.activeElement).boxShadow }
      };
    });
    assert.ok(contrast.lightCoordinate >= 4.5 && contrast.darkCoordinate >= 4.5, 'board coordinates meet 4.5:1 text contrast on both square tones');
    assert.ok(contrast.lightPieceEdge >= 3 && contrast.darkPieceEdge >= 3, 'piece outlines meet 3:1 non-text contrast on both square tones');
    assert.match(contrast.focus.outline, /255, 245, 223/, 'focused squares use a high-contrast light outline');
    assert.match(contrast.focus.shadow, /inset/, 'focused squares also use a contrasting inner outline');
    await page.setViewport({ width: 320, height: 780, isMobile: true, hasTouch: true });
    const compactBoard = await page.evaluate(() => ({ overflow: document.documentElement.scrollWidth > innerWidth, square: document.querySelector('#online-chess-board [data-square]').getBoundingClientRect().width }));
    assert.equal(compactBoard.overflow, false, 'the board remains within a narrow 320px phone viewport');
    assert.ok(compactBoard.square >= 24, 'even the narrow phone layout retains accessible square tap targets');
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    assert.equal(await page.$eval('#online-chess-board [data-square="52"] .online-chess-piece', el => el.classList.contains('red-piece')), true, 'seat zero is rendered as Red Ludo-colored pieces');
    await page.click('#online-chess-board [data-square="52"]');
    await page.waitForSelector('#online-chess-board [data-square="36"].is-legal');
    await page.click('#online-chess-board [data-square="36"]');
    await page.waitForFunction(() => document.querySelector('#online-match-version').textContent === 'Version 1' && document.querySelector('#online-match-turn').textContent.includes('Blue · Bobby Live'));
    assert.match(await page.$eval('#online-chess-announcement', el => el.textContent), /Red · Alice(?: Online)? moved from e2 to e4\. Blue · Bobby Live to move\./, 'an accepted move result is announced with its coordinates and the next player');
    assert.deepEqual(await page.$eval('#online-chess-board [data-square="52"]', el => ({ disabled: el.disabled, ariaDisabled: el.getAttribute('aria-disabled') })), { disabled: false, ariaDisabled: 'true' }, 'opponent-turn squares are announced disabled but remain focusable');
    await page.focus('#online-chess-board [data-square="52"]');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.square), '53', 'arrow navigation remains available while waiting for the opponent');
    const waitingRpcCount = await page.evaluate(() => window.__mockBackend.rpcCalls.length);
    await page.click('#online-chess-board [data-square="53"]');
    assert.equal(await page.evaluate(() => window.__mockBackend.rpcCalls.length), waitingRpcCount, 'aria-disabled board squares cannot submit an out-of-turn action');
    assert.match(await page.$eval('#online-chess-move-list', el => el.textContent), /1\.\s*e4/, 'the move list shows SAN reconstructed from server position history');
    assert.match(await page.$eval('#online-chess-history-notation', el => el.textContent), /standard algebraic notation/i, 'the move-list format is explicitly identified as SAN');
    assert.equal(await page.$eval('#online-chess-copy-pgn', el => el.disabled), false, 'PGN export is enabled only after the complete initial-to-current history verifies');
    const reviewBaseline = await page.evaluate(() => {
      const state = window.__mockBackend, match = state.tables.ludo_chess_matches.find(row => row.room_id === state.activeRoomId);
      return { version: match.version, matchState: JSON.stringify(match.state), rpcCount: state.rpcCalls.length };
    });
    await page.click('#online-chess-review-start');
    await page.waitForFunction(() => document.querySelector('#online-chess-review-status').textContent.includes('Reviewing the starting position'));
    assert.match(await page.$eval('#online-chess-board [data-square="52"]', el => el.getAttribute('aria-label')), /Red pawn on e2/, 'Start displays the verified initial board position');
    assert.match(await page.$eval('#online-chess-board [data-square="36"]', el => el.getAttribute('aria-label')), /Empty square on e4/, 'the historical position shows the pawn before its live move');
    assert.equal(await page.$$eval('#online-chess-board [data-square][aria-disabled="true"]', cells => cells.length), 64, 'every square is read-only during position review');
    assert.equal(await page.$eval('#online-chess-board', el => el.getAttribute('aria-readonly')), 'true', 'the Chess grid exposes its read-only review state');
    assert.equal(await page.$eval('#online-chess-review-previous', el => el.disabled), true, 'Previous is disabled at the starting position');
    await page.click('#online-chess-review-next');
    await page.waitForFunction(() => document.querySelector('#online-chess-review-status').textContent.includes('after 1. e4'));
    assert.match(await page.$eval('#online-chess-board [data-square="36"]', el => el.getAttribute('aria-label')), /Red pawn on e4/, 'Next displays the verified position after e4');
    assert.match(await page.$eval('#online-chess-status', el => el.textContent), /Blue.*waiting for their move/, 'reviewing history does not rewrite the live turn announcement');
    if (process.env.SAVE_PREVIEW === '1') {
      const previewDir = path.resolve(__dirname, '..', 'docs', 'previews', 'online-chess-position-review');
      fs.mkdirSync(previewDir, { recursive: true });
      await page.setViewport({ width: 390, height: 1200, isMobile: true, hasTouch: true });
      await page.evaluate(() => { document.querySelector('#online-chess-screen').scrollTop = 0; });
      await page.screenshot({ path: path.join(previewDir, 'mobile.png'), fullPage: true });
      await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    }
    await page.click('#online-chess-review-live');
    await page.waitForFunction(() => document.querySelector('#online-chess-review-status').textContent.startsWith('Live server position'));
    const reviewAfter = await page.evaluate(() => {
      const state = window.__mockBackend, match = state.tables.ludo_chess_matches.find(row => row.room_id === state.activeRoomId);
      return { version: match.version, matchState: JSON.stringify(match.state), rpcCount: state.rpcCalls.length };
    });
    assert.deepEqual(reviewAfter, reviewBaseline, 'review navigation is read-only and sends no match RPCs');
    if (process.env.ONLINE_CHESS_REVIEW_ONLY === '1') {
      console.log('Online Chess position review browser checks passed.');
      return;
    }
    await page.click('#online-chess-copy-pgn');
    await page.waitForFunction(() => document.querySelector('#online-chess-pgn-status').textContent === 'PGN copied to clipboard.');
    const firstPgn = await page.evaluate(() => window.__mockClipboardText);
    assert.match(firstPgn, /\[Event "Ludo Chess"\][\s\S]*\[Result "\*"\][\s\S]*1\. e4 \*/, 'copy action exports the verified SAN game as PGN without inventing a result');
    assert.equal(await page.$eval('#online-chess-board [data-square="52"]', el => el.classList.contains('last-from')), true, 'the board marks the origin square of the latest move');
    assert.equal(await page.$eval('#online-chess-board [data-square="36"]', el => el.classList.contains('last-to')), true, 'the board marks the destination square of the latest move');
    const chessCall = await page.evaluate(() => window.__mockBackend.rpcCalls.findLast(call => call.name === 'ludo_chess_move'));
    assert.equal(chessCall.args.p_from, 52, 'Chess RPC receives the selected source square');
    assert.equal(chessCall.args.p_to, 36, 'Chess RPC receives a locally legal destination square');
    assert.equal(chessCall.args.p_expected_version, 0, 'Chess action uses the observed authoritative state version');
    assert.equal(Object.hasOwn(chessCall.args, 'p_die'), false, 'Chess RPC does not accept any client-generated dice value');
    assert.ok((await page.evaluate(() => window.__mockBackend.snapshot())).channels.some(channel => channel.tables.includes('ludo_chess_matches')), 'Chess state is subscribed through Realtime');

    async function seedPromotionPosition(color) {
      const version = await page.evaluate(color => {
        const backend = window.__mockBackend;
        const match = backend.tables.ludo_chess_matches.find(row => row.room_id === backend.activeRoomId);
        backend.tables.room_members.filter(member => member.room_id === match.room_id).forEach(member => { member.seat = member.user_id === 'user-one' ? color : 1 - color; });
        const position = window.LudoChess.initialState();
        const board = Array(64).fill('.');
        board[60] = 'K'; board[4] = 'k';
        if (color === 0) board[8] = 'P'; else board[55] = 'p';
        position.board = board.join(''); position.turn = color; position.phase = 'active'; position.castling = ''; position.en_passant = -1;
        position.halfmove = 0; position.fullmove = 1; position.last_move = null; position.winner = null; position.result = null; position.check = false;
        position.position_history = [window.LudoChess.positionKey(position)];
        match.version++; match.state = position;
        backend.emit('ludo_chess_matches', { event: 'UPDATE', new: match });
        return match.version;
      }, color);
      await page.waitForFunction(value => document.querySelector('#online-match-version').textContent === 'Version ' + value, {}, version);
      await page.waitForFunction(value => document.querySelector('#online-chess-status').textContent.includes((value === 0 ? 'Red' : 'Blue') + ' · Alice Online · your move'), {}, color);
      return version;
    }

    for (const choice of ['q', 'r', 'b', 'n']) {
      const version = await seedPromotionPosition(0);
      await page.click('#online-chess-board [data-square="8"]');
      await page.waitForSelector('#online-chess-board [data-square="0"].is-legal');
      await page.$eval('#online-chess-board [data-square="0"]', el => el.scrollIntoView({ block: 'center', inline: 'center' }));
      const destinationHit = await page.evaluate(() => {
        const cell = document.querySelector('#online-chess-board [data-square="0"]'), rect = cell.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        const header = document.querySelector('.online-chess-header'), headerRect = header.getBoundingClientRect();
        return { reachable: hit === cell || cell.contains(hit), headerPosition: getComputedStyle(header).position };
      });
      assert.equal(destinationHit.reachable, true, 'the top-rank promotion destination is not covered by screen chrome on mobile');
      assert.equal(destinationHit.headerPosition, 'relative', 'the play-screen header scrolls with content instead of overlaying board cells');
      await page.click('#online-chess-board [data-square="0"]');
      const chooser = await page.waitForFunction(() => {
        const group = document.querySelector('#online-chess-promotion');
        return !group.classList.contains('hidden') ? group : false;
      }, { timeout: 10000 });
      assert.ok(await chooser.evaluate(el => el.getAttribute('role') === 'group' && el.getAttribute('aria-label') === 'Choose a promotion piece'), 'the visible mobile promotion chooser is a named accessible group');
      const choices = await page.$$eval('#online-chess-promotion [data-promotion]', buttons => buttons.map(button => ({ piece: button.dataset.promotion, name: button.getAttribute('aria-label'), height: button.getBoundingClientRect().height, disabled: button.disabled })));
      assert.deepEqual(choices.map(button => [button.piece, button.name]), [['q', 'Queen'], ['r', 'Rook'], ['b', 'Bishop'], ['n', 'Knight']], 'the chooser offers accessible Queen, Rook, Bishop, and Knight options');
      assert.ok(choices.every(button => button.height >= 44 && !button.disabled), 'each promotion choice has a 44px touch target while synchronized');
      if (choice === 'q') await page.evaluate(() => { window.__mockBackend.dropChessResponseAfterCommit = true; });
      await page.click('#online-chess-promotion [data-promotion="' + choice + '"]');
      if (choice === 'q') {
        await page.waitForFunction(() => document.querySelector('#online-status').textContent.includes('Retry uses the same action ID.'));
        const firstAttempt = await page.evaluate(() => window.__mockBackend.rpcCalls.filter(call => call.name === 'ludo_chess_move').at(-1).args);
        assert.equal(firstAttempt.p_promotion, choice, 'the Queen choice reaches the authoritative move RPC unchanged');
        await page.click('#online-match-retry');
        await page.waitForFunction(() => document.querySelector('#online-status').textContent.includes('The server confirmed this was already applied.'));
        const retried = await page.evaluate(() => window.__mockBackend.rpcCalls.filter(call => call.name === 'ludo_chess_move').slice(-2).map(call => call.args));
        assert.deepEqual(retried[1], retried[0], 'a retry after a lost response reuses the same promotion, version, and action ID');
      } else {
        await page.waitForFunction(value => document.querySelector('#online-match-version').textContent === 'Version ' + (value + 1), {}, version);
      }
      const result = await page.evaluate(() => {
        const backend = window.__mockBackend, match = backend.tables.ludo_chess_matches.find(row => row.room_id === backend.activeRoomId);
        const call = backend.rpcCalls.filter(item => item.name === 'ludo_chess_move').at(-1);
        return { piece: match.state.board[0], version: match.version, args: call.args };
      });
      assert.equal(result.piece, choice.toUpperCase(), 'the server-returned Red board contains the selected ' + choice.toUpperCase());
      assert.equal(result.version, version + 1, 'duplicate promotion retries advance the authoritative state only once');
      assert.deepEqual([result.args.p_from, result.args.p_to, result.args.p_promotion, result.args.p_expected_version], [8, 0, choice, version], 'the exact Red source, destination, choice, and observed version are sent');
    }

    const staleVersion = await seedPromotionPosition(0);
    await page.click('#online-chess-board [data-square="8"]');
    await page.waitForSelector('#online-chess-board [data-square="0"].is-legal');
    await page.click('#online-chess-board [data-square="0"]');
    await page.evaluate(() => { window.__mockBackend.forceChessStale = true; });
    await page.click('#online-chess-promotion [data-promotion="b"]');
    await page.waitForFunction(() => document.querySelector('#online-status').textContent.includes('Refresh the state and try again.'));
    await page.waitForFunction(value => document.querySelector('#online-match-version').textContent === 'Version ' + (value + 1), {}, staleVersion);
    const staleState = await page.evaluate(() => {
      const backend = window.__mockBackend, match = backend.tables.ludo_chess_matches.find(row => row.room_id === backend.activeRoomId);
      const call = backend.rpcCalls.filter(item => item.name === 'ludo_chess_move').at(-1);
      return { board: match.state.board, action: sessionStorage.getItem('crossfour.online.pending-match-action'), args: call.args };
    });
    assert.equal(staleState.board[8], 'P', 'a stale promotion request leaves the pawn and server board unchanged');
    assert.equal(staleState.board[0], '.', 'stale choices never alter the authoritative destination square');
    assert.equal(staleState.action, null, 'the client clears a rejected stale action instead of retrying it indefinitely');
    assert.equal(staleState.args.p_promotion, 'b', 'the stale request still carries its explicit Bishop choice for server validation');

    const blueVersion = await seedPromotionPosition(1);
    const blueOrientation = await page.evaluate(() => ({
      label: document.querySelector('#online-chess-board').getAttribute('aria-label'),
      top: [...document.querySelector('#online-chess-board').children[0].children].map(square => Number(square.dataset.square)),
      bottom: [...document.querySelector('#online-chess-board').children[7].children].map(square => Number(square.dataset.square)),
      blue: document.querySelector('#online-chess-board [data-square="55"] .online-chess-piece').classList.contains('blue-piece'),
      redKing: document.querySelector('#online-chess-board [data-square="60"] .online-chess-piece').classList.contains('red-piece'),
      blueRole: document.querySelector('#online-chess-blue-role').textContent
    }));
    assert.match(blueOrientation.label, /Blue side at bottom/);
    assert.deepEqual(blueOrientation.top, [63, 62, 61, 60, 59, 58, 57, 56], 'Blue sees the board rotated so the Red home rank is at the top');
    assert.deepEqual(blueOrientation.bottom, [7, 6, 5, 4, 3, 2, 1, 0], 'Blue sees their own home rank at the bottom of the board');
    assert.equal(blueOrientation.blue, true, 'the Blue pawn remains correctly colored on h2');
    assert.equal(blueOrientation.redKing, true, 'the Red king remains correctly colored at the top');
    assert.match(blueOrientation.blueRole, /Blue pieces · you/);
    await page.click('#online-chess-board [data-square="55"]');
    await page.waitForSelector('#online-chess-board [data-square="63"].is-legal');
    await page.click('#online-chess-board [data-square="63"]');
    await page.waitForFunction(() => !document.querySelector('#online-chess-promotion').classList.contains('hidden'));
    await page.click('#online-chess-promotion [data-promotion="n"]');
    await page.waitForFunction(value => document.querySelector('#online-match-version').textContent === 'Version ' + (value + 1), {}, blueVersion);
    const blueResult = await page.evaluate(() => {
      const backend = window.__mockBackend, match = backend.tables.ludo_chess_matches.find(row => row.room_id === backend.activeRoomId);
      const call = backend.rpcCalls.filter(item => item.name === 'ludo_chess_move').at(-1);
      return { piece: match.state.board[63], args: call.args };
    });
    assert.equal(blueResult.piece, 'n', 'the Blue Knight underpromotion is applied with lowercase Blue piece notation');
    assert.deepEqual([blueResult.args.p_from, blueResult.args.p_to, blueResult.args.p_promotion, blueResult.args.p_expected_version], [55, 63, 'n', blueVersion], 'the Blue Knight underpromotion reaches the RPC with correct board coordinates and version');

    const drawSetupVersion = await page.evaluate(() => {
      const backend = window.__mockBackend, match = backend.tables.ludo_chess_matches.find(row => row.room_id === backend.activeRoomId);
      match.state = window.LudoChess.initialState();
      match.draw_offer = null;
      match.version++;
      backend.tables.room_members.forEach(member => { member.seat = member.user_id === 'user-one' ? 0 : 1; });
      const room = backend.tables.rooms.find(row => row.id === match.room_id);
      room.status = 'active';
      backend.emit('ludo_chess_matches', { event: 'UPDATE', new: match });
      return match.version;
    });
    await page.waitForFunction(value => document.querySelector('#online-match-version').textContent === 'Version ' + value && !document.querySelector('#online-chess-offer-draw').classList.contains('hidden'), {}, drawSetupVersion);
    const balancesBeforeDrawActions = await page.evaluate(() => window.__mockBackend.tables.wallets.map(wallet => [wallet.user_id, wallet.coins]));

    const staleOfferVersion = await page.evaluate(() => {
      const backend = window.__mockBackend, match = backend.tables.ludo_chess_matches.find(row => row.room_id === backend.activeRoomId);
      const version = match.version;
      match.version++;
      return version;
    });
    const offerButtonState = await page.evaluate(() => {
      const backend = window.__mockBackend, button = document.querySelector('#online-chess-offer-draw'), match = backend.tables.ludo_chess_matches[0];
      const rect = button.getBoundingClientRect();
      return { className: button.className, disabled: button.disabled, rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }, phase: match.state.phase, roomStatus: backend.tables.rooms.find(row => row.id === match.room_id).status, offer: match.draw_offer };
    });
    assert.equal(offerButtonState.className.includes('hidden'), false, 'offer control is shown for the active match: ' + JSON.stringify(offerButtonState));
    await page.click('#online-chess-offer-draw');
    await page.waitForFunction(() => document.querySelector('#online-status').textContent.includes('Match state is stale; refresh and try again'));
    await page.waitForFunction(value => document.querySelector('#online-match-version').textContent === 'Version ' + (value + 1), {}, staleOfferVersion);
    const staleOffer = await page.evaluate(() => {
      const backend = window.__mockBackend, match = backend.tables.ludo_chess_matches.find(row => row.room_id === backend.activeRoomId);
      return { offer: match.draw_offer, args: backend.rpcCalls.filter(call => call.name === 'offer_ludo_chess_draw').at(-1).args };
    });
    assert.equal(staleOffer.offer, null, 'a stale draw offer request is rejected without creating an offer');
    assert.equal(staleOffer.args.p_expected_version, staleOfferVersion, 'the stale offer sends only the version the client actually observed');

    const versionBeforeRetryableOffer = await page.evaluate(() => {
      window.__mockBackend.dropNextDrawResponseAfterCommit = true;
      return window.__mockBackend.tables.ludo_chess_matches[0].version;
    });
    await page.click('#online-chess-offer-draw');
    await page.waitForFunction(() => document.querySelector('#online-status').textContent.includes('Retry uses the same action ID.'));
    const offerBeforeRetry = await page.evaluate(() => window.__mockBackend.rpcCalls.filter(call => call.name === 'offer_ludo_chess_draw').at(-1).args);
    await page.click('#online-match-retry');
    await page.waitForFunction(() => document.querySelector('#online-status').textContent.includes('The server confirmed this was already applied.'));
    const retriedOffer = await page.evaluate(() => {
      const backend = window.__mockBackend, match = backend.tables.ludo_chess_matches[0];
      return { calls: backend.rpcCalls.filter(call => call.name === 'offer_ludo_chess_draw').slice(-2).map(call => call.args), version: match.version, offer: match.draw_offer };
    });
    assert.deepEqual(retriedOffer.calls[1], offerBeforeRetry, 'a lost offer response retries the identical version, action ID, and payload');
    assert.equal(retriedOffer.version, versionBeforeRetryableOffer + 1, 'an idempotent offer retry advances the match only once');
    assert.match(await page.$eval('#online-chess-draw-status', el => el.textContent), /Your draw offer is pending/i, 'the offerer sees a clear pending-offer state');
    assert.equal(retriedOffer.offer.offered_by, 0, 'the server-bound pending offer records the offerer seat, not a board move');
    await page.click('#online-chess-withdraw-draw');
    await page.waitForFunction(() => document.querySelector('#online-chess-offer-draw').classList.contains('hidden') === false && document.querySelector('#online-chess-withdraw-draw').classList.contains('hidden'));
    assert.equal(await page.evaluate(() => window.__mockBackend.tables.ludo_chess_matches[0].draw_offer), null, 'withdrawing cancels only the pending offer');

    async function seedOpponentDrawOffer() {
      const version = await page.evaluate(() => {
        const backend = window.__mockBackend, match = backend.tables.ludo_chess_matches[0];
        match.draw_offer = { offered_by: 1, position_version: match.version };
        match.version++;
        backend.emit('ludo_chess_matches', { event: 'UPDATE', new: match });
        return match.version;
      });
      await page.waitForFunction(value => document.querySelector('#online-match-version').textContent === 'Version ' + value, {}, version);
      return version;
    }
    await seedOpponentDrawOffer();
    assert.match(await page.$eval('#online-chess-draw-status', el => el.textContent), /Blue .* offered a draw/i, 'the opponent offer is identified in an accessible live status');
    assert.equal(await page.$eval('#online-chess-accept-draw', el => !el.classList.contains('hidden')), true, 'only the recipient is shown the accept action');
    assert.equal(await page.$eval('#online-chess-withdraw-draw', el => !el.classList.contains('hidden')), false, 'the recipient cannot withdraw another player’s offer');
    const versionBeforeDecline = await page.evaluate(() => window.__mockBackend.tables.ludo_chess_matches[0].version);
    await page.click('#online-chess-decline-draw');
    await page.waitForFunction(value => document.querySelector('#online-match-version').textContent === 'Version ' + (value + 1), {}, versionBeforeDecline);
    const declined = await page.evaluate(() => {
      const backend = window.__mockBackend, match = backend.tables.ludo_chess_matches[0];
      return { offer: match.draw_offer, state: match.state, history: backend.tables.match_history[0] };
    });
    assert.equal(declined.offer, null, 'declining clears the pending offer');
    assert.equal(declined.state.phase, 'active', 'declining leaves the Chess game active');
    assert.equal(declined.history.status, 'active', 'declining does not finish or rewrite match history');

    await seedOpponentDrawOffer();
    const versionBeforeMove = await page.evaluate(() => window.__mockBackend.tables.ludo_chess_matches[0].version);
    await page.click('#online-chess-board [data-square="52"]');
    await page.waitForSelector('#online-chess-board [data-square="36"].is-legal');
    await page.click('#online-chess-board [data-square="36"]');
    await page.waitForFunction(value => document.querySelector('#online-match-version').textContent === 'Version ' + (value + 1) && document.querySelector('#online-chess-accept-draw').classList.contains('hidden'), {}, versionBeforeMove);
    assert.equal(await page.evaluate(() => window.__mockBackend.tables.ludo_chess_matches[0].draw_offer), null, 'a completed move automatically clears an unanswered offer');
    assert.match(await page.$eval('#online-chess-announcement', el => el.textContent), /moved from e2 to e4/i, 'the offer-clearing move remains the announced legal game action');

    await seedOpponentDrawOffer();
    await page.click('#online-chess-accept-draw');
    await page.waitForFunction(() => document.querySelector('#online-match-turn').textContent.includes('Draw · by agreement'));
    const agreedDraw = await page.evaluate(() => {
      const backend = window.__mockBackend, match = backend.tables.ludo_chess_matches[0];
      const room = backend.tables.rooms.find(row => row.id === match.room_id);
      const history = backend.tables.match_history.find(row => row.room_id === match.room_id);
      return { state: match.state, offer: match.draw_offer, room: room.status, history };
    });
    assert.equal(agreedDraw.state.phase, 'over', 'accepting an offer ends the game');
    assert.equal(agreedDraw.state.result, 'draw_agreement', 'the authoritative game result identifies an agreed draw');
    assert.equal(agreedDraw.state.winner, null, 'an agreed draw has no winner');
    assert.equal(agreedDraw.offer, null, 'the accepted offer is cleared');
    assert.equal(agreedDraw.room, 'completed', 'acceptance completes the room');
    assert.equal(agreedDraw.history.status, 'completed', 'acceptance completes match history');
    assert.equal(agreedDraw.history.winner_id, null, 'draw history records no winner');
    assert.equal(agreedDraw.history.result.state.result, 'draw_agreement', 'history stores the same agreed-draw state');
    assert.equal(await page.$eval('#online-chess-result', el => el.textContent.includes('Draw · by agreement')), true, 'the final result is explained in the Chess screen');
    assert.deepEqual(await page.evaluate(() => window.__mockBackend.tables.wallets.map(wallet => [wallet.user_id, wallet.coins])), balancesBeforeDrawActions, 'draw offers and acceptance do not change any wallet balance');

    async function seedIntendedClaimPosition() {
      const version = await page.evaluate(() => {
        const backend = window.__mockBackend;
        const match = backend.tables.ludo_chess_matches[0];
        const state = window.LudoChess.initialState();
        const board = Array(64).fill('.');
        board[60] = 'K'; board[4] = 'k'; board[56] = 'R'; board[7] = 'r';
        state.board = board.join(''); state.turn = 0; state.castling = ''; state.en_passant = -1;
        state.halfmove = 99; state.fullmove = 51; state.last_move = null; state.winner = null; state.result = null; state.check = false;
        state.position_history = [window.LudoChess.positionKey(state)];
        match.version++; match.state = state; match.draw_offer = null;
        const room = backend.tables.rooms.find(row => row.id === match.room_id);
        if (room) room.status = 'active';
        const history = backend.tables.match_history.find(row => row.room_id === match.room_id);
        if (history) Object.assign(history, { status: 'active', winner_id: null, result: null });
        backend.emit('ludo_chess_matches', { event: 'UPDATE', new: match });
        if (room) backend.emit('rooms', { event: 'UPDATE', new: room });
        return match.version;
      });
      await page.waitForFunction(value => document.querySelector('#online-match-version').textContent === 'Version ' + value && document.querySelector('#online-chess-board [data-square="56"] .online-chess-piece'), {}, version);
      return version;
    }
    await page.click('#online-leave-room');
    await page.waitForFunction(() => document.querySelector('#online-room-card').classList.contains('hidden'));
    await page.select('#online-mode', 'ludo_chess');
    await page.evaluate(() => {
      const state = window.__mockBackend;
      state.tables.rooms = state.tables.rooms.filter(row => row.id !== 'chess-room');
      state.tables.room_members = state.tables.room_members.filter(row => row.room_id !== 'chess-room');
      state.tables.room_invites = state.tables.room_invites.filter(row => row.room_id !== 'chess-room');
      state.tables.ludo_chess_matches = state.tables.ludo_chess_matches.filter(row => row.room_id !== 'chess-room');
      state.tables.match_history = state.tables.match_history.filter(row => row.room_id !== 'chess-room');
    });
    await page.click('#online-create-room');
    await page.waitForFunction(() => !document.querySelector('#online-room-card').classList.contains('hidden'));
    await page.$eval('#online-ready', el => el.scrollIntoView({ block: 'center' }));
    if (await page.$eval('#online-ready', el => el.textContent) !== 'Mark not ready') await page.click('#online-ready');
    await page.waitForFunction(() => document.querySelector('#online-ready').textContent === 'Mark not ready');
    await page.$eval('#online-start-room', el => el.scrollIntoView({ block: 'center' }));
    await page.click('#online-start-room');
    await page.waitForFunction(() => !document.querySelector('#online-chess-play').classList.contains('hidden') && document.querySelectorAll('#online-chess-board [data-square]').length === 64);

    const playIntendedVersion = await seedIntendedClaimPosition();
    await page.click('#online-chess-board [data-square="56"]');
    await page.waitForSelector('#online-chess-board [data-square="48"].is-legal');
    await page.click('#online-chess-board [data-square="48"]');
    await page.waitForFunction(() => !document.querySelector('#online-chess-play-claimable-move').classList.contains('hidden'));
    await page.click('#online-chess-play-claimable-move');
    await page.waitForFunction(value => document.querySelector('#online-match-version').textContent === 'Version ' + (value + 1), {}, playIntendedVersion);
    const playedMatch = await page.evaluate(() => window.__mockBackend.tables.ludo_chess_matches[0]);
    assert.equal(playedMatch.state.board[48], 'R', 'choosing Play intended move applies the declared move instead of claiming');
    assert.equal(playedMatch.state.phase, 'active', 'playing the intended move leaves the claimable game active for the opponent');

    const intendedClaimVersion = await seedIntendedClaimPosition();
    const chessMovesBeforeClaim = await page.evaluate(() => window.__mockBackend.rpcCalls.filter(call => call.name === 'ludo_chess_move').length);
    await page.click('#online-chess-board [data-square="56"]');
    await page.waitForSelector('#online-chess-board [data-square="48"].is-legal');
    await page.click('#online-chess-board [data-square="48"]');
    await page.waitForFunction(() => !document.querySelector('#online-chess-claim-draw').classList.contains('hidden') && !document.querySelector('#online-chess-play-claimable-move').classList.contains('hidden'));
    assert.match(await page.$eval('#online-chess-result', el => el.textContent), /claiming ends the game before the move/i, 'the UI explains that an intended-move claim leaves the board unchanged');
    assert.equal(await page.evaluate(() => window.__mockBackend.rpcCalls.filter(call => call.name === 'ludo_chess_move').length), chessMovesBeforeClaim, 'selecting a claimable intended move does not silently play it');
    await page.click('#online-chess-claim-draw');
    await page.waitForFunction(value => document.querySelector('#online-match-version').textContent === 'Version ' + (value + 1) && document.querySelector('#online-match-turn').textContent.includes('50-move claim'), {}, intendedClaimVersion);
    const intendedClaimCall = await page.evaluate(() => window.__mockBackend.rpcCalls.findLast(call => call.name === 'claim_ludo_chess_draw_by_move'));
    const claimedMatch = await page.evaluate(() => window.__mockBackend.tables.ludo_chess_matches[0]);
    assert.equal(intendedClaimCall.args.p_from, 56, 'the server claim RPC receives the declared source square');
    assert.equal(intendedClaimCall.args.p_to, 48, 'the server claim RPC receives the declared intended destination');
    assert.equal(intendedClaimCall.args.p_expected_version, intendedClaimVersion, 'the intended claim is bound to the observed authoritative version');
    assert.equal(claimedMatch.state.board[56], 'R', 'claiming ends the match without applying the declared move');
    assert.equal(claimedMatch.state.result, 'draw_fifty_move_claim', 'the authoritative result records the exact 50-move claim');
    assert.equal(claimedMatch.state.draw_claim.intended_move.to, 48, 'the terminal state retains the declared move for match history');
    const chessHistory = await page.evaluate(roomId => window.__mockBackend.tables.match_history.find(row => row.room_id === roomId), claimedMatch.room_id);
    assert.equal(chessHistory.status, 'completed', 'the claim completes the match-history row');
    assert.equal(chessHistory.result.state.result, 'draw_fifty_move_claim', 'the match-history result contains the server draw result');

    await page.click('#online-leave-room');
    await page.waitForFunction(() => document.querySelector('#online-room-card').classList.contains('hidden'));
    assert.equal(await page.$eval('#online-room-entry', el => !el.classList.contains('hidden')), true, 'leaving a completed Chess room restores the room-entry controls');
    await page.select('#online-mode', 'classic');
    await page.evaluate(() => { window.__mockBackend.joinResult = { error: 'invite_unavailable' }; });
    await page.$eval('#online-join-code', el => { el.value = 'A0A0A0'; });
    await page.click('#online-join-room');
    await page.waitForFunction(() => document.querySelector('#online-status').textContent.includes('That invite is invalid, expired, or unavailable.'));
    assert.match(await page.$eval('#online-status', el => el.textContent), /That invite is invalid, expired, or unavailable/, 'join failures use the same non-enumerating user message');
    await page.evaluate(() => { window.__mockBackend.joinResult = { error: 'join_rate_limited' }; });
    await page.$eval('#online-join-code', el => { el.value = ' a7k2p9 '; });
    await page.click('#online-join-room');
    await page.waitForFunction(() => document.querySelector('#online-status').textContent.includes('Too many join attempts.'));
    assert.match(await page.$eval('#online-status', el => el.textContent), /wait a few minutes/, 'rate-limited joins receive retry guidance');
    await page.$eval('#online-join-code', el => { el.value = ' a7k2p9 '; });
    await page.click('#online-join-room');
    await page.waitForFunction(() => !document.querySelector('#online-room-card').classList.contains('hidden') && document.querySelector('#online-invite-code').value === 'B6C4D8');
    assert.equal(await page.$eval('#online-room-entry', el => el.classList.contains('hidden')), true, 'joining with an invite also hides room-entry controls');
    assert.equal(await page.evaluate(() => window.__mockBackend.rpcCalls.findLast(call => call.name === 'join_room').args.p_invite_code), 'A7K2P9', 'valid six-character invite is normalized before the authenticated join RPC');

    await page.click('#online-leave-room');
    await page.waitForFunction(() => document.querySelector('#online-room-card').classList.contains('hidden'));
    assert.equal(await page.$eval('#online-room-entry', el => !el.classList.contains('hidden')), true, 'leaving an invite room restores the room-entry controls');
    await page.evaluate(() => { window.__mockBackend.failRpc = 'quick_match_wager'; });
    await page.click('#online-quick-match');
    await page.waitForFunction(() => document.querySelector('#online-status').textContent.includes('Matchmaking failed: The matching service is unavailable.'));
    await page.evaluate(() => { window.__mockBackend.failRpc = null; });

    await page.click('#online-signout');
    await page.waitForFunction(() => document.querySelector('#online-account-panel').classList.contains('hidden') && !document.querySelector('#online-auth-panel').classList.contains('hidden'));
    assert.ok((await page.evaluate(() => window.__mockBackend.snapshot())).removedChannels > 0, 'sign-out removes user-scoped Realtime channels');
    await page.$eval('#online-email', el => { el.value = 'new-player@example.test'; });
    await page.$eval('#online-password', el => { el.value = 'synthetic-signup-password'; });
    await page.evaluate(() => { window.__mockBackend.failAuth = 'signUp'; });
    await page.click('#online-signup');
    await page.waitForFunction(() => document.querySelector('#online-status').textContent.includes('Account creation failed: Unable to create account'));
    await page.evaluate(() => { window.__mockBackend.failAuth = null; });
    await page.$eval('#online-password', el => { el.value = 'synthetic-signup-password'; });
    // A restored room may legitimately announce over the signup message, so
    // record announcements instead of racing to poll the transient status.
    await page.evaluate(() => {
      window.__signupAnnouncements = [];
      const status = document.querySelector('#online-status');
      new MutationObserver(() => window.__signupAnnouncements.push(status.textContent))
        .observe(status, { childList: true, characterData: true, subtree: true });
    });
    await page.click('#online-signup');
    await page.waitForFunction(() => !document.querySelector('#online-account-panel').classList.contains('hidden') && document.querySelector('#online-auth-panel').classList.contains('hidden')).catch(async error => {
      const state = await page.evaluate(() => ({
        status: document.querySelector('#online-status').textContent,
        accountHidden: document.querySelector('#online-account-panel').classList.contains('hidden'),
        authHidden: document.querySelector('#online-auth-panel').classList.contains('hidden'),
        confirmHidden: document.querySelector('#confirm').classList.contains('hidden'),
        email: document.querySelector('#online-email').value,
        signupDisabled: document.querySelector('#online-signup').disabled,
        sessionEmail: window.__mockBackend.session && window.__mockBackend.session.user.email,
        authCalls: window.__mockBackend.authCalls.map(call => call.method)
      }));
      console.error('Signup failure diagnostics:', JSON.stringify(state), 'page errors:', errors);
      throw error;
    });
    assert.ok((await page.evaluate(() => window.__signupAnnouncements)).includes('Account created and signed in.'), 'successful signup announces account creation even if room restoration announces afterwards');
    assert.equal(await page.$eval('#online-password', el => el.value), '', 'password field is cleared after account creation');
    const signupCall = await page.evaluate(() => window.__mockBackend.authCalls.find(call => call.method === 'signUp'));
    assert.equal(signupCall.redirectTo, undefined, 'signup does not request a confirmation-email redirect');
    assert.equal(Object.hasOwn(signupCall, 'password'), false, 'signup mock records no password value');
    assert.equal(await page.evaluate(() => window.__mockBackend.session.user.email), 'new-player@example.test', 'mocked signup returns an immediate signed-in session');
    assert.deepEqual(sdkRequests, [], 'mocked signup sends no email, OTP, or live Auth API request');
    await page.click('#online-signout');
    await page.waitForFunction(() => document.querySelector('#online-account-panel').classList.contains('hidden') && !document.querySelector('#online-auth-panel').classList.contains('hidden'));
    await page.evaluate(() => { window.__mockBackend.failAuth = 'resetPasswordForEmail'; });
    await page.click('#online-reset-request');
    await page.waitForFunction(() => document.querySelector('#online-status').textContent.includes('Password reset could not be requested: Email service unavailable'));
    await page.evaluate(() => { window.__mockBackend.failAuth = null; });
    await page.click('#online-reset-request');
    await page.waitForFunction(() => document.querySelector('#online-status').textContent.includes('If an account exists for that address, a reset link will be sent'));
    const resetCall = await page.evaluate(() => window.__mockBackend.authCalls.find(call => call.method === 'resetPasswordForEmail'));
    assert.equal(resetCall.redirectTo, origin + '/', 'password reset returns to the current approved page');
    await page.evaluate(() => {
      const state = window.__mockBackend;
      state.session = { user: { id: 'user-one', email: 'alice@example.test' } };
      state.authListeners.forEach(callback => callback('PASSWORD_RECOVERY', state.session));
    });
    await page.waitForFunction(() => !document.querySelector('#online-recovery-panel').classList.contains('hidden'));
    await page.$eval('#online-new-password', el => { el.value = 'synthetic-recovery-password'; });
    await page.evaluate(() => { window.__mockBackend.failAuth = 'updateUser'; });
    await page.click('#online-recovery-submit');
    await page.waitForFunction(() => document.querySelector('#online-status').textContent.includes('Password could not be updated: Recovery link expired'));
    await page.evaluate(() => { window.__mockBackend.failAuth = null; });
    await page.$eval('#online-new-password', el => { el.value = 'synthetic-recovery-password'; });
    await page.click('#online-recovery-submit');
    await page.waitForFunction(() => !document.querySelector('#online-account-panel').classList.contains('hidden') && document.querySelector('#online-status').textContent.includes('Password updated. You are signed in.'));
    const updateCall = await page.evaluate(() => window.__mockBackend.authCalls.find(call => call.method === 'updateUser'));
    assert.equal(Object.hasOwn(updateCall, 'password'), false, 'recovery mock records no password value');
    await page.click('#online-signout');
    await page.waitForFunction(() => document.querySelector('#online-account-panel').classList.contains('hidden'));

    await page.evaluate(() => {
      sessionStorage.setItem('crossfour.online.test-fixture', JSON.stringify({
        session: null,
        tables: {
          profiles: [{ id: 'user-one', handle: 'alice123', display_name: 'Alice' }, { id: 'user-two', handle: 'bob123', display_name: 'Bob' }],
          wallets: [{ user_id: 'user-one', coins: 1250, diamonds: 7 }], rooms: [], room_members: [], room_invites: [], match_history: [], match_states: [], ludo_chess_matches: []
        }
      }));
      sessionStorage.removeItem('crossfour.online.room');
      sessionStorage.removeItem('crossfour.online.pending-invite');
    });
    await page.goto(sharedInviteUrl, { waitUntil: 'networkidle0', timeout: 30000 });
    await page.click('#btn-online');
    await page.waitForFunction(() => window.__mockBackend.clientCalls.length === 1 && !document.querySelector('#online-auth-panel').classList.contains('hidden'));
    assert.equal(await page.evaluate(() => sessionStorage.getItem('crossfour.online.pending-invite')), 'A7K2P9', 'six-character guest invite link is retained while the visitor signs in');
    assert.equal(await page.evaluate(() => window.__mockBackend.rpcCalls.some(call => call.name === 'join_room')), false, 'opening a guest invite does not bypass account and room authorization');
    await page.$eval('#online-email', el => { el.value = 'guest@example.test'; });
    await page.$eval('#online-password', el => { el.value = 'synthetic-guest-password'; });
    await page.click('#online-signin');
    await page.waitForFunction(() => window.__mockBackend.rpcCalls.some(call => call.name === 'join_room' && call.args.p_invite_code === 'A7K2P9') && !document.querySelector('#online-room-card').classList.contains('hidden'));
    assert.equal(await page.$eval('#online-invite-code', el => el.value), 'B6C4D8', 'authenticated guest lands in the joined room through the existing validated six-character join flow');

    await page.evaluate(() => {
      sessionStorage.setItem('crossfour.online.test-fixture', JSON.stringify({
        session: null,
        tables: {
          profiles: [{ id: 'user-one', handle: 'alice123', display_name: 'Alice' }, { id: 'user-two', handle: 'bob123', display_name: 'Bob' }],
          wallets: [{ user_id: 'user-one', coins: 1250, diamonds: 7 }], rooms: [], room_members: [], room_invites: [], match_history: [], match_states: [], ludo_chess_matches: []
        }
      }));
      sessionStorage.removeItem('crossfour.online.room');
      sessionStorage.removeItem('crossfour.online.pending-invite');
    });
    const legacyInviteUrl = origin + '/?room=ABCDEF0123456789';
    await page.goto(legacyInviteUrl, { waitUntil: 'networkidle0', timeout: 30000 });
    await page.click('#btn-online');
    await page.waitForFunction(() => window.__mockBackend.clientCalls.length === 1 && !document.querySelector('#online-auth-panel').classList.contains('hidden'));
    assert.equal(await page.evaluate(() => sessionStorage.getItem('crossfour.online.pending-invite')), 'ABCDEF0123456789', 'a previously shared URL code is retained while its visitor signs in');
    assert.equal(await page.evaluate(() => window.__mockBackend.rpcCalls.some(call => call.name === 'join_room')), false, 'legacy URL invites do not bypass authentication');
    await page.$eval('#online-email', el => { el.value = 'legacy-guest@example.test'; });
    await page.$eval('#online-password', el => { el.value = 'synthetic-legacy-password'; });
    await page.click('#online-signin');
    await page.waitForFunction(() => window.__mockBackend.rpcCalls.some(call => call.name === 'join_room' && call.args.p_invite_code === 'ABCDEF0123456789') && !document.querySelector('#online-room-card').classList.contains('hidden'));

    async function seedAndReload(mode, storeRoomId) {
      await page.evaluate(({ mode, storeRoomId }) => {
        const roomId = 'resume-' + mode;
        const classicState = {
          protocol: 1, mode: 'classic', roll_style: 'star', players: [0, 1],
          pieces: [[-1, -1, -1, -1], [-1, -1, -1, -1], null, null],
          rules: { rollStyle: 'star', safeSquares: true, captureToEnter: false, blocks: false, bonusOnCapture: true, bonusOnHome: true },
          turn: 0, phase: 'roll', queue: [], sixes: 0, bonus: 0, ranking: [], turn_count: 0, last_roll: null, last_action: null
        };
        const row = { id: roomId, created_by: 'user-one', mode, capacity: 2, status: 'active', updated_at: '2026-10-04T12:00:00.000Z' };
        const fixture = {
          session: { user: { id: 'user-one', email: 'alice@example.test' } },
          tables: {
            profiles: [
              { id: 'user-one', handle: 'alice123', display_name: 'Alice' },
              { id: 'user-two', handle: 'bob123', display_name: 'Bob' }
            ],
            wallets: [{ user_id: 'user-one', coins: 1250, diamonds: 7 }],
            rooms: [row],
            room_members: [
              { room_id: roomId, user_id: 'user-one', seat: 0, role: 'host', ready: true },
              { room_id: roomId, user_id: 'user-two', seat: 1, role: 'player', ready: true }
            ],
            room_invites: [{ room_id: roomId, invite_code: 'C2D8F4' }],
            match_history: [{ id: 'history-' + roomId, room_id: roomId, mode, status: 'active', winner_id: null, started_at: '2026-10-04T12:00:00.000Z', finished_at: null }],
            match_states: mode === 'classic' ? [{ room_id: roomId, version: 7, state: classicState }] : [],
            ludo_chess_matches: mode === 'ludo_chess' ? [{ room_id: roomId, version: 4, state: window.LudoChess.initialState() }] : []
          }
        };
        sessionStorage.setItem('crossfour.online.test-fixture', JSON.stringify(fixture));
        if (storeRoomId) sessionStorage.setItem('crossfour.online.room', roomId);
        else sessionStorage.removeItem('crossfour.online.room');
      }, { mode, storeRoomId });
      await page.reload({ waitUntil: 'networkidle0', timeout: 30000 });
      await page.click('#btn-online');
      await page.waitForFunction(() => window.__mockBackend && window.__mockBackend.clientCalls.length === 1);
      await page.waitForFunction(() => !document.querySelector('#online-room-card').classList.contains('hidden'));
    }

    await seedAndReload('classic', true);
    await page.waitForFunction(() => document.querySelector('#online-room-mode').textContent.startsWith('Classic · 2 seats') && document.querySelector('#online-match-version').textContent === 'Version 7');
    assert.equal(await page.$eval('#online-room-connection', el => el.dataset.state), 'connected', 'refresh resumes the stored Classic room from authoritative version 7');
    assert.equal(await page.evaluate(() => sessionStorage.getItem('crossfour.online.room')), 'resume-classic', 'refresh keeps the authenticated active room selected');
    const screenshotPath = path.resolve(__dirname, '../../artifacts/online-reconnect-mobile.png');
    fs.mkdirSync(path.dirname(screenshotPath), { recursive: true });
    await page.$eval('#online-match-panel', el => el.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: screenshotPath });

    await page.evaluate(() => {
      const state = window.__mockBackend;
      const channel = state.channels.find(item => item.name === 'crossfour-room-resume-classic' && !item.removed);
      channel.statusCallback('CHANNEL_ERROR');
    });
    await page.waitForFunction(() => document.querySelector('#online-room-connection').dataset.state === 'reconnecting');
    assert.equal(await page.$eval('#online-roll', el => el.disabled), true, 'Classic actions pause while the realtime room is reconnecting');
    await page.evaluate(() => {
      const state = window.__mockBackend;
      const match = state.tables.match_states[0];
      match.version = 8;
      match.state = Object.assign({}, match.state, { turn: 1, turn_count: 1 });
      const channel = state.channels.find(item => item.name === 'crossfour-room-resume-classic' && !item.removed);
      channel.statusCallback('SUBSCRIBED');
    });
    await page.waitForFunction(() => document.querySelector('#online-match-version').textContent === 'Version 8' && document.querySelector('#online-room-connection').dataset.state === 'connected');
    assert.match(await page.$eval('#online-status', el => el.textContent), /Room reconnected\. Latest server state restored\./, 'transient channel rejoin reports successful server resynchronization');

    await page.evaluate(() => {
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await new Promise(resolve => setTimeout(resolve, 80));
    assert.equal(await page.evaluate(() => window.__mockBackend.channels.filter(channel => channel.name === 'crossfour-room-resume-classic' && !channel.removed).length), 1, 'focus, visibility, and online events reuse one room subscription');
    assert.equal(await page.evaluate(() => window.__mockBackend.channels.find(channel => channel.name === 'crossfour-room-resume-classic' && !channel.removed).handlers.length), 4, 'recovery reuses one set of room listeners without duplication');

    await page.evaluate(() => {
      const state = window.__mockBackend;
      state.delayNextRead = { table: 'match_states', ms: 220 };
      window.dispatchEvent(new Event('focus'));
    });
    await page.waitForFunction(() => window.__mockBackend.delayNextRead === null);
    await page.evaluate(() => {
      const state = window.__mockBackend;
      const match = state.tables.match_states[0];
      match.version = 9;
      match.state = Object.assign({}, match.state, { turn: 0, turn_count: 2 });
      state.emit('match_states', { event: 'UPDATE', new: match });
    });
    await page.waitForFunction(() => document.querySelector('#online-match-version').textContent === 'Version 9');
    await new Promise(resolve => setTimeout(resolve, 260));
    assert.equal(await page.$eval('#online-match-version', el => el.textContent), 'Version 9', 'a delayed stale Classic snapshot cannot downgrade a newer synchronized version');
    await page.evaluate(() => {
      const state = window.__mockBackend;
      state.tables.rooms[0].status = 'completed';
      state.emit('rooms', { event: 'UPDATE', new: state.tables.rooms[0] });
    });
    await page.waitForFunction(() => document.querySelector('#online-room-connection').dataset.state === 'ended');
    assert.match(await page.$eval('#online-room-connection', el => el.textContent), /Room ended/, 'terminal room state is clearly displayed');

    await seedAndReload('ludo_chess', false);
    await page.waitForFunction(() => document.querySelector('#online-room-mode').textContent.startsWith('Ludo Chess · 2 seats') && document.querySelector('#online-match-version').textContent === 'Version 4');
    assert.equal(await page.evaluate(() => sessionStorage.getItem('crossfour.online.room')), 'resume-ludo_chess', 'room recovery discovers an active Chess room when no room ID was persisted');
    assert.equal(await page.$eval('#online-room-connection', el => el.dataset.state), 'connected', 'discovered Chess room synchronizes its authoritative state');
    await page.evaluate(() => {
      const state = window.__mockBackend;
      const match = state.tables.ludo_chess_matches[0];
      let position = match.state;
      position = window.LudoChess.applyMove(position, { from: 52, to: 36, promotion: null });
      position = window.LudoChess.applyMove(position, { from: 11, to: 27, promotion: null });
      position = window.LudoChess.applyMove(position, { from: 36, to: 27, promotion: null });
      match.version = 5;
      match.state = position;
      state.emit('ludo_chess_matches', { event: 'UPDATE', new: match });
    });
    await page.waitForFunction(() => document.querySelector('#online-match-version').textContent === 'Version 5' && document.querySelector('#online-chess-move-list').textContent.includes('exd5'));
    assert.match(await page.$eval('#online-chess-announcement', el => el.textContent), /moved from e4 to d5 and captured a piece/, 'an authoritative opponent-state update announces the captured move');
    assert.match(await page.$eval('#online-chess-move-list', el => el.textContent), /1\.\s*e4[\s\S]*d5[\s\S]*2\.\s*exd5/, 'history reconstructs numbered SAN and captures from synchronized position snapshots');
    assert.equal(await page.$eval('#online-chess-red-captured', el => el.getAttribute('aria-label')), '1 captured pieces', 'capture tray counts the exact captured piece from match history');
    await page.click('#online-chess-copy-pgn');
    await page.waitForFunction(() => document.querySelector('#online-chess-pgn-status').textContent === 'PGN copied to clipboard.');
    assert.match(await page.evaluate(() => window.__mockClipboardText), /1\. e4 d5 2\. exd5 \*/, 'PGN copy preserves fullmove numbers and capture SAN');
    await page.evaluate(() => {
      const state = window.__mockBackend;
      const match = state.tables.ludo_chess_matches[0];
      match.state.position_history = match.state.position_history.slice(1);
      match.version++;
      state.emit('ludo_chess_matches', { event: 'UPDATE', new: match });
    });
    await page.waitForFunction(() => document.querySelector('#online-match-version').textContent === 'Version 6' && document.querySelector('#online-chess-history-notation').textContent.includes('incomplete'));
    assert.equal(await page.$eval('#online-chess-copy-pgn', el => el.disabled), true, 'PGN export is disabled when the server history is truncated');
    assert.match(await page.$eval('#online-chess-pgn-status', el => el.textContent), /complete server move history is unavailable/i, 'the UI explains the missing complete server history');
    assert.match(await page.$eval('#online-chess-move-list', el => el.textContent), /d7–d5[\s\S]*e4×d5/, 'a partial history retains only verified coordinate moves instead of manufacturing SAN or PGN');
    const previewDir = path.resolve(__dirname, '../../artifacts/ludo-chess-play');
    fs.mkdirSync(previewDir, { recursive: true });
    await page.screenshot({ path: path.join(previewDir, 'mobile.png') });
    await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await page.waitForFunction(() => innerWidth >= 901 && getComputedStyle(document.querySelector('.online-chess-stage')).gridTemplateColumns.trim().split(/\s+/).length === 2);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'the Chess screen has no horizontal overflow on desktop');
    await page.screenshot({ path: path.join(previewDir, 'desktop.png') });
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.click('#online-chess-back');
    await page.waitForFunction(() => document.querySelector('#online-chess-screen').classList.contains('hidden') && !document.querySelector('#online-chess-resume').classList.contains('hidden'));
    assert.equal(await page.$eval('#online-match-panel', el => el.parentElement.id), 'online-room-card', 'Room details returns the same live panel to the lobby without leaving the game');
    await page.click('#online-chess-resume');
    await page.waitForFunction(() => !document.querySelector('#online-chess-screen').classList.contains('hidden'));
    assert.equal(await page.$eval('#online-match-panel', el => el.parentElement.id), 'online-chess-screen', 'the same match can be resumed from the lobby');
    await page.evaluate(() => {
      const state = window.__mockBackend;
      const channel = state.channels.find(item => item.name === 'crossfour-room-resume-ludo_chess' && !item.removed);
      channel.statusCallback('CHANNEL_ERROR');
    });
    await page.waitForFunction(() => document.querySelector('#online-room-connection').dataset.state === 'reconnecting');
    assert.match(await page.$eval('#online-room-connection', el => el.textContent), /Reconnecting/);
    assert.equal(await page.$eval('#online-room-connection', el => el.getAttribute('aria-live') + ':' + el.getAttribute('aria-atomic')), 'polite:true', 'reconnection changes are exposed as complete polite live updates');
    await page.evaluate(() => {
      const state = window.__mockBackend;
      state.tables.ludo_chess_matches[0].version = 6;
      const channel = state.channels.find(item => item.name === 'crossfour-room-resume-ludo_chess' && !item.removed);
      channel.statusCallback('SUBSCRIBED');
    });
    await page.waitForFunction(() => document.querySelector('#online-match-version').textContent === 'Version 6' && document.querySelector('#online-room-connection').dataset.state === 'connected');
    assert.match(await page.$eval('#online-room-connection', el => el.textContent), /Connected/);
    assert.equal(await page.evaluate(() => window.__mockBackend.channels.filter(channel => channel.name === 'crossfour-room-resume-ludo_chess' && !channel.removed).length), 1, 'Chess reconnect rejoins the same single room channel');

    await page.evaluate(() => {
      const state = window.__mockBackend;
      state.session = { user: { id: 'user-three', email: 'new@example.test' } };
      state.authListeners.forEach(callback => callback('SIGNED_IN', state.session));
    });
    await page.waitForFunction(() => document.querySelector('#online-room-card').classList.contains('hidden') && sessionStorage.getItem('crossfour.online.room') === null);
    assert.equal(await page.evaluate(() => window.__mockBackend.channels.filter(channel => channel.name === 'crossfour-room-resume-ludo_chess' && !channel.removed).length), 0, 'changing auth identity removes the prior account room subscription and selection');

    await page.evaluate(() => {
      const state = window.__mockBackend;
      state.session = { user: { id: 'user-one', email: 'alice@example.test' } };
      state.authListeners.forEach(callback => callback('SIGNED_IN', state.session));
    });
    await page.waitForFunction(() => !document.querySelector('#online-room-card').classList.contains('hidden') && document.querySelector('#online-room-mode').textContent.startsWith('Ludo Chess · 2 seats'));
    await page.evaluate(() => {
      const state = window.__mockBackend;
      state.tables.rooms[0].status = 'completed';
      state.emit('rooms', { event: 'UPDATE', new: state.tables.rooms[0] });
    });
    await page.waitForFunction(() => document.querySelector('#online-room-connection').dataset.state === 'ended');
    await page.click('#online-leave-room');
    await page.waitForFunction(() => document.querySelector('#online-room-card').classList.contains('hidden') && sessionStorage.getItem('crossfour.online.room') === null);
    await page.evaluate(() => {
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
    });
    await new Promise(resolve => setTimeout(resolve, 80));
    assert.equal(await page.evaluate(() => window.__mockBackend.channels.filter(channel => channel.name === 'crossfour-room-resume-ludo_chess' && !channel.removed).length), 0, 'clean leave clears the persisted room and does not reattach on focus');

    await page.click('#online-back');
    await page.click('#btn-vs-ai');
    await page.waitForSelector('#setup:not(.hidden)');
    assert.equal(await page.$eval('#btn-online', el => !!el), true, 'offline game setup remains reachable after online sign-out');
    await page.click('#btn-setup-back');
    await page.waitForSelector('#home:not(.hidden)');
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    const discoveryPreviewDir = path.resolve(__dirname, '../../artifacts/ludo-chess-discovery-preview');
    fs.mkdirSync(discoveryPreviewDir, { recursive: true });
    await page.screenshot({ path: path.join(discoveryPreviewDir, 'mobile-home-ludo-chess.png') });
    await page.click('#btn-guest-chess');
    await page.waitForSelector('#guest-chess-screen:not(.hidden)');
    await page.click('#guest-chess-online');
    await page.waitForFunction(() => !document.querySelector('#online').classList.contains('hidden') && document.querySelector('#online-mode').value === 'ludo_chess');
    await page.evaluate(() => {
      const state = window.__mockBackend;
      state.tables.rooms = state.tables.rooms.filter(row => row.id !== 'chess-room');
      state.tables.room_members = state.tables.room_members.filter(row => row.room_id !== 'chess-room');
      state.tables.room_invites = state.tables.room_invites.filter(row => row.room_id !== 'chess-room');
      state.tables.ludo_chess_matches = state.tables.ludo_chess_matches.filter(row => row.room_id !== 'chess-room');
    });
    await page.click('#online-create-room');
    await page.waitForFunction(() => document.querySelector('#online-room-mode').textContent.startsWith('Ludo Chess · 2 seats') && document.querySelector('#online-room-status').textContent.includes('2 players joined · 1/2 ready'));
    await page.click('#online-ready');
    await page.waitForFunction(() => document.querySelector('#online-ready').textContent === 'Mark not ready');
    await page.click('#online-start-room');
    await page.waitForFunction(() => !document.querySelector('#online-chess-screen').classList.contains('hidden') && document.querySelectorAll('#online-chess-board [data-square]').length === 64);
    for (const [width, height, squareIndex] of [[320, 568, 52], [320, 844, 53], [360, 844, 54], [390, 844, 55]]) {
      await page.setViewport({ width, height, isMobile: true, hasTouch: true });
      await page.evaluate(compactHeight => {
        const screen = document.querySelector('#online-chess-screen');
        screen.scrollTop = 0;
        if (compactHeight < 700) document.querySelector('#online-chess-board').scrollIntoView({ block: 'center' });
      }, height);
      const geometry = await page.evaluate(index => {
        const screen = document.querySelector('#online-chess-screen');
        const header = document.querySelector('.online-chess-header');
        const board = document.querySelector('#online-chess-board');
        const frame = board.closest('.online-chess-board-frame');
        const square = board.querySelector('[data-square="' + index + '"]');
        const b = board.getBoundingClientRect(), f = frame.getBoundingClientRect(), s = square.getBoundingClientRect(), h = header.getBoundingClientRect();
        const hit = document.elementFromPoint(s.left + s.width / 2, s.top + s.height / 2);
        return {
          viewport: innerWidth, documentWidth: document.documentElement.scrollWidth,
          screenWidth: screen.getBoundingClientRect().width, board: { left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width, height: b.height },
          frameCenter: f.left + f.width / 2, square: { width: s.width, height: s.height },
          rows: [...board.children].map(row => row.children.length), headerBottom: h.bottom,
          hitSquare: !!hit && hit.closest('[data-square]') === square,
          visible: !board.closest('#online-chess-screen').classList.contains('hidden') && b.width > 0 && b.top >= h.bottom && b.bottom <= innerHeight
        };
      }, squareIndex);
      assert.equal(geometry.documentWidth <= width, true, width + 'px: Chess play screen has no horizontal overflow');
      assert.ok(geometry.board.left >= 0 && geometry.board.right <= width, width + 'px: centered board fits inside the phone viewport');
      assert.ok(Math.abs(geometry.board.width - geometry.board.height) <= 1, width + 'px: chess surface remains square');
      assert.ok(Math.abs((geometry.board.left + geometry.board.width / 2) - geometry.frameCenter) <= 2, width + 'px: 8×8 board is centered in its frame');
      assert.deepEqual(geometry.rows, Array(8).fill(8), width + 'px: rendered play surface has exactly 8 rows × 8 columns');
      assert.ok(geometry.square.width >= 24 && geometry.square.height >= 24, width + 'px: each square retains a practical touch target');
      assert.equal(geometry.hitSquare, true, width + 'px: a touch at the square center resolves to the intended board cell');
      assert.equal(geometry.visible, true, width + 'px: board is visible below the flowing header without overlay');
      await page.touchscreen.tap(geometry.board.left + geometry.board.width * ((squareIndex % 8) + .5) / 8, geometry.board.top + geometry.board.height * (Math.floor(squareIndex / 8) + .5) / 8);
      await page.waitForFunction(index => document.querySelector('#online-chess-board [data-square="' + index + '"]').getAttribute('aria-selected') === 'true', {}, squareIndex);
    }
    await page.screenshot({ path: path.join(discoveryPreviewDir, 'mobile-ludo-chess.png') });
    await testWaitingRoomRestoration(page);
    assert.deepEqual(errors, [], 'page has no uncaught JavaScript errors');
    console.log('Online Ludo deterministic browser test passed (mocked Auth, active-match and waiting-room discovery, Classic/Chess refresh recovery and rejoin, stale snapshots, auth changes, clean leave, mobile preview, and offline fallback).');
  } finally {
    await browser.close();
    if (localServer) await new Promise(resolve => localServer.server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
