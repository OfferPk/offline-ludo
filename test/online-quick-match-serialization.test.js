'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const migrationsDir = path.join(root, 'supabase/migrations');
const migrations = fs.readdirSync(migrationsDir).sort();
const migrationName = migrations.find(name => /_serialize_quick_match\.sql$/.test(name));
assert.ok(migrationName, 'quick-match serialization migration exists');
// It must apply after every migration that redefines the quick-match RPCs
// (classic locked rules, coin stakes, championship rooms), otherwise a later
// definition would overwrite the lock or the dropped two-argument overload
// would be resurrected.
assert.ok(migrationName > '20261005120000_online_classic_rules.sql', 'serialization applies after the locked-rules quick_match definition');
assert.ok(migrationName > '20261014143000_online_coin_stakes.sql', 'serialization applies after the quick_match_wager definition');
assert.ok(migrationName > '20261014160000_online_championship.sql', 'serialization applies after championship rooms exist');
const sql = fs.readFileSync(path.join(migrationsDir, migrationName), 'utf8');

function functionBody(signature) {
  const start = sql.indexOf('create or replace function public.' + signature);
  assert.ok(start >= 0, 'migration replaces public.' + signature);
  const end = sql.indexOf('$$;', start);
  assert.ok(end > start, signature + ' body is complete');
  return sql.slice(start, end);
}

let checks = 0;
function ok(value, message) {
  assert.ok(value, message);
  checks++;
  console.log('  ok -', message);
}

const lockKey = /hashtextextended\('online_quick_match:' \|\| p_mode \|\| ':' \|\| p_capacity::text, 0\)/i;

for (const [signature, label] of [
  ['quick_match(p_mode text, p_capacity integer default 2, p_rules jsonb default null)', 'quick_match'],
  ['quick_match_wager(', 'quick_match_wager'],
]) {
  const body = functionBody(signature);
  const lockAt = body.indexOf('pg_catalog.pg_advisory_xact_lock(');
  const ownRoomLookupAt = body.indexOf('own_member.user_id = v_user');
  const waitingRoomClaimAt = body.indexOf('for update skip locked');
  ok(/security definer[\s\S]*?set search_path = ''/i.test(body), label + ' retains its fixed-search-path security-definer boundary');
  ok(lockKey.test(body), label + ' uses the shared stable mode/capacity lock key, so free and wager calls serialize together');
  ok(lockAt >= 0 && ownRoomLookupAt > lockAt && waitingRoomClaimAt > lockAt, label + ' acquires the xact lock before existing-membership lookup and FOR UPDATE SKIP LOCKED selection');
  ok(/pg_advisory_xact_lock/i.test(body) && !/pg_advisory_lock\s*\(/i.test(body), label + ' lock releases automatically with the RPC transaction rather than leaking a session lock');
  ok(/join public\.room_members as own_member on own_member\.room_id = r\.id and own_member\.user_id = v_user[\s\S]*?where r\.status in \('waiting','active'\)|join public\.room_members as own_member on own_member\.room_id = r\.id and own_member\.user_id = v_user[\s\S]*?where r\.status in \('waiting', 'active'\)/i.test(body), label + ' retry for a user already in a same-bucket room returns that room');
  ok(/r\.status = 'waiting'[\s\S]*?pg_catalog\.count\(\*\)[\s\S]*?for update skip locked/i.test(body) && /insert into public\.room_members/i.test(body), label + ' free waiting-room seat remains selected and assigned server-side');
  ok(/not r\.championship_match/i.test(body), label + ' never claims a championship match room');
  ok(/if v_seat is null then raise exception 'This room is full'/i.test(body), label + ' refuses a seatless insert if the claimed room filled');
}

const quick = functionBody('quick_match(p_mode text, p_capacity integer default 2, p_rules jsonb default null)');
ok(/p_mode not in \('classic','mystery','lucky','ludo_chess'\)/i.test(quick) && /p_mode = 'ludo_chess' and p_capacity <> 2/i.test(quick), 'quick_match existing mode and two-seat Chess validation is preserved');
ok(/private\.online_ludo_normalize_rules\(coalesce\(p_rules, '\{\}'::jsonb\)\)/i.test(quick) && /r\.locked_rules is not distinct from v_rules/i.test(quick), 'quick_match locked house-rules matching is preserved');
ok(/and r\.entry_fee = 0/i.test(quick), 'free quick_match only claims free rooms, never a paid table');
ok(/if v_room_id is null then\s+return public\.create_room\(p_mode, p_capacity, v_rules\);/i.test(quick), 'quick_match no-room fallback still creates a room with locked rules');
ok(!/create or replace function public\.quick_match\(p_mode text, p_capacity integer default 2\)/i.test(sql), 'the dropped two-argument quick_match overload is not resurrected');

const wager = functionBody('quick_match_wager(');
ok(/p_mode not in \('classic', 'ludo_chess'\)/i.test(wager) && /p_entry_fee not in \(0, 50, 100, 500\)/i.test(wager) && /p_entry_fee > 0 and p_mode <> 'classic'/i.test(wager), 'quick_match_wager mode and entry-fee validation is preserved');
ok(/r\.entry_fee = p_entry_fee/i.test(wager) && /r\.locked_rules is not distinct from v_rules/i.test(wager), 'quick_match_wager entry-fee and locked-rules bucket matching is preserved');
ok(/public\.create_room\(p_mode, p_capacity, p_rules\)[\s\S]*?update public\.rooms set entry_fee = p_entry_fee/i.test(wager), 'quick_match_wager no-room fallback still creates and prices a room');

ok(/revoke all on function public\.quick_match\(text, integer, jsonb\) from public, anon[\s\S]*?grant execute on function public\.quick_match\(text, integer, jsonb\) to authenticated/i.test(sql), 'only authenticated clients retain quick_match execution access');
ok(/revoke all on function public\.quick_match_wager\(text, integer, integer, jsonb\) from public, anon[\s\S]*?grant execute on function public\.quick_match_wager\(text, integer, integer, jsonb\) to authenticated/i.test(sql), 'only authenticated clients retain quick_match_wager execution access');

console.log('\nQuick-match concurrency regression checks passed (' + checks + ' checks).');
