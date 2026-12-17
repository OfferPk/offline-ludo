-- Serialize concurrent quick-match claims within each mode/capacity bucket.
--
-- Rebased onto the current definitions: public.quick_match(text, integer, jsonb)
-- from 20261005120000_online_classic_rules.sql (locked house rules) and
-- public.quick_match_wager(text, integer, integer, jsonb) from
-- 20261014143000_online_coin_stakes.sql (entry-fee buckets). This migration is
-- timestamped after 20261014160000_online_championship.sql so neither later
-- definition can overwrite the serialization lock, and the dropped two-argument
-- quick_match overload is not resurrected.
--
-- Without the transaction-scoped lock, concurrent callers can both inspect the
-- same eligible waiting room; FOR UPDATE SKIP LOCKED makes the later caller skip
-- it and create/join a different table instead of filling the same match.
-- Concurrent retries by one account can likewise pass the initial membership
-- lookup before either request commits. Both RPCs take the same lock key, so a
-- free quick_match and a quick_match_wager for the same mode/capacity also
-- serialize against each other. The lock is released at transaction end.
--
-- Bucket isolation while redefining: the free quick_match only claims
-- entry_fee = 0 rooms, and neither RPC claims championship_match rooms, so a
-- quick-match caller can never be seated (and later debited) in a paid or
-- championship table they did not enter. The existing-membership lookup is
-- unchanged, so a retry still returns the caller's own room.

create or replace function public.quick_match(p_mode text, p_capacity integer default 2, p_rules jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_room_id uuid;
  v_room public.rooms%rowtype;
  v_code text;
  v_seat integer;
  v_rules jsonb;
begin
  if v_user is null then raise exception 'Sign in is required' using errcode = '28000'; end if;
  if p_mode not in ('classic','mystery','lucky','ludo_chess') then raise exception 'Unsupported game mode' using errcode = '22023'; end if;
  if p_capacity not in (2,3,4) or (p_mode = 'ludo_chess' and p_capacity <> 2) then raise exception 'Ludo Chess requires exactly two seats; other modes support 2, 3, or 4' using errcode = '22023'; end if;
  v_rules := case when p_mode = 'classic' then private.online_ludo_normalize_rules(coalesce(p_rules, '{}'::jsonb)) else null end;

  -- All quick-match calls for this bucket observe the preceding transaction's
  -- membership insert before selecting a room. Hash collisions only serialize
  -- unrelated buckets; they cannot weaken matching correctness.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('online_quick_match:' || p_mode || ':' || p_capacity::text, 0)
  );

  select r.id into v_room_id
  from public.rooms as r
  join public.room_members as own_member on own_member.room_id = r.id and own_member.user_id = v_user
  where r.status in ('waiting','active') and r.mode = p_mode and r.capacity = p_capacity
    and (p_mode <> 'classic' or r.locked_rules is not distinct from v_rules)
  order by r.created_at desc
  limit 1;
  if v_room_id is not null then
    select i.invite_code into v_code
    from public.room_invites as i
    where i.room_id = v_room_id
    order by i.created_at desc
    limit 1;
    return pg_catalog.jsonb_build_object(
      'room_id', v_room_id,
      'invite_code', v_code,
      'status', (select r.status from public.rooms as r where r.id = v_room_id),
      'locked_rules', v_rules
    );
  end if;

  select r.id into v_room_id
  from public.rooms as r
  where r.status = 'waiting'
    and r.mode = p_mode
    and r.capacity = p_capacity
    and r.entry_fee = 0
    and not r.championship_match
    and (p_mode <> 'classic' or r.locked_rules is not distinct from v_rules)
    and (select pg_catalog.count(*) from public.room_members as rm where rm.room_id = r.id) < r.capacity
  order by r.created_at
  limit 1
  for update skip locked;

  if v_room_id is null then
    return public.create_room(p_mode, p_capacity, v_rules);
  end if;

  select r.* into v_room from public.rooms as r where r.id = v_room_id;
  select seats.seat_no into v_seat
  from pg_catalog.generate_series(0, v_room.capacity - 1) as seats(seat_no)
  where not exists (
    select 1 from public.room_members as rm
    where rm.room_id = v_room_id and rm.seat = seats.seat_no
  )
  order by seats.seat_no
  limit 1;
  if v_seat is null then raise exception 'This room is full' using errcode = '54000'; end if;

  insert into public.room_members (room_id, user_id, seat, role, ready)
  values (v_room_id, v_user, v_seat, 'player', false);
  update public.rooms set updated_at = now() where id = v_room_id;
  select i.invite_code into v_code
  from public.room_invites as i
  where i.room_id = v_room_id
  order by i.created_at desc
  limit 1;
  return pg_catalog.jsonb_build_object(
    'room_id', v_room_id,
    'invite_code', v_code,
    'status', v_room.status,
    'locked_rules', v_room.locked_rules
  );
end;
$$;

revoke all on function public.quick_match(text, integer, jsonb) from public, anon;
grant execute on function public.quick_match(text, integer, jsonb) to authenticated;

create or replace function public.quick_match_wager(
  p_mode text,
  p_capacity integer default 2,
  p_entry_fee integer default 0,
  p_rules jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_room_id uuid;
  v_room public.rooms%rowtype;
  v_code text;
  v_seat integer;
  v_rules jsonb;
  v_result jsonb;
begin
  if v_user is null then raise exception 'Sign in is required' using errcode = '28000'; end if;
  if p_mode not in ('classic', 'ludo_chess') then raise exception 'Online gameplay supports Classic and Ludo Chess only' using errcode = '22023'; end if;
  if p_capacity not in (2, 3, 4) or (p_mode = 'ludo_chess' and p_capacity <> 2) then raise exception 'Ludo Chess requires exactly two seats; other modes support 2, 3, or 4' using errcode = '22023'; end if;
  if p_entry_fee not in (0, 50, 100, 500) then raise exception 'Entry fee must be 0, 50, 100, or 500 coins' using errcode = '22023'; end if;
  if p_entry_fee > 0 and p_mode <> 'classic' then raise exception 'Coin stakes are available for Online Classic rooms only' using errcode = '22023'; end if;
  v_rules := case when p_mode = 'classic' then private.online_ludo_normalize_rules(coalesce(p_rules, '{}'::jsonb)) else null end;

  -- Same lock key as public.quick_match: free and wager quick-match calls for
  -- one mode/capacity bucket serialize against each other, so concurrent
  -- callers fill one table and same-account retries observe the committed
  -- membership instead of joining or creating a second room.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('online_quick_match:' || p_mode || ':' || p_capacity::text, 0)
  );

  select r.id into v_room_id
  from public.rooms as r
  join public.room_members as own_member on own_member.room_id = r.id and own_member.user_id = v_user
  where r.status in ('waiting', 'active') and r.mode = p_mode and r.capacity = p_capacity
    and r.entry_fee = p_entry_fee
    and (p_mode <> 'classic' or r.locked_rules is not distinct from v_rules)
  order by r.created_at desc
  limit 1;
  if v_room_id is not null then
    select i.invite_code into v_code from public.room_invites as i where i.room_id = v_room_id order by i.created_at desc limit 1;
    select r.* into v_room from public.rooms as r where r.id = v_room_id;
    return pg_catalog.jsonb_build_object('room_id', v_room_id, 'invite_code', v_code, 'status', v_room.status, 'entry_fee', v_room.entry_fee, 'locked_rules', v_room.locked_rules);
  end if;

  select r.id into v_room_id
  from public.rooms as r
  where r.status = 'waiting' and r.mode = p_mode and r.capacity = p_capacity and r.entry_fee = p_entry_fee
    and not r.championship_match
    and (p_mode <> 'classic' or r.locked_rules is not distinct from v_rules)
    and (select pg_catalog.count(*) from public.room_members as rm where rm.room_id = r.id) < r.capacity
  order by r.created_at
  limit 1
  for update skip locked;

  if v_room_id is null then
    v_result := public.create_room(p_mode, p_capacity, p_rules);
    v_room_id := (v_result->>'room_id')::uuid;
    update public.rooms set entry_fee = p_entry_fee, updated_at = now() where id = v_room_id and created_by = v_user and status = 'waiting';
    if not found then raise exception 'Could not configure the new room entry fee' using errcode = '55000'; end if;
    return v_result || pg_catalog.jsonb_build_object('entry_fee', p_entry_fee);
  end if;

  select r.* into v_room from public.rooms as r where r.id = v_room_id for update;
  select seats.seat_no into v_seat
  from pg_catalog.generate_series(0, v_room.capacity - 1) as seats(seat_no)
  where not exists (select 1 from public.room_members as rm where rm.room_id = v_room_id and rm.seat = seats.seat_no)
  order by seats.seat_no
  limit 1;
  if v_seat is null then raise exception 'This room is full' using errcode = '54000'; end if;
  insert into public.room_members (room_id, user_id, seat, role, ready)
  values (v_room_id, v_user, v_seat, 'player', false);
  update public.rooms set updated_at = now() where id = v_room_id;
  select i.invite_code into v_code from public.room_invites as i where i.room_id = v_room_id order by i.created_at desc limit 1;
  return pg_catalog.jsonb_build_object('room_id', v_room_id, 'invite_code', v_code, 'status', v_room.status, 'entry_fee', v_room.entry_fee, 'locked_rules', v_room.locked_rules);
end;
$$;

revoke all on function public.quick_match_wager(text, integer, integer, jsonb) from public, anon;
grant execute on function public.quick_match_wager(text, integer, integer, jsonb) to authenticated;
