# Online Ludo backend setup and current scope

## Verified project

The dedicated Supabase project is named **Online Ludo**, is active in `ap-southeast-1`, and has reference `exggyvbsqhoasrqgzerf`. Its project URL and public publishable key are configured in `www/js/supabase-config.js`; no service-role or secret key is included in the frontend. Billing was not changed, and neither of the two older Supabase projects was modified.

Four additive migrations are applied to this project only:

- `20261003182237_online_backend.sql` — the seven-table schema, RLS policies, room RPCs, server-only wallet/match functions, and initial Realtime publication entries. Supabase records version `20261003182237` with migration name `20261003213000_online_backend`.
- `20261003183133_profiles_realtime.sql` — adds member-visible profile rows to the Realtime publication for live profile and roster refresh.
- `20261004100500_online_authoritative_match.sql` — adds the member-readable/read-only `match_states` row, RLS-protected private idempotency ledger, Classic state initialization on room start, server-generated dice and validated move RPCs, optimistic versions, and Realtime publication for match state.
- `20261004135600_ludo_chess.sql` — adds the `ludo_chess` room mode, exact-two-player validation, an RLS-protected `ludo_chess_matches` table, server-side standard-chess legality/state-transition helpers, idempotent move/draw/resign RPCs, match-history handling, and Realtime publication. The matching version and name are recorded in `supabase_migrations.schema_migrations`.

The two invite-related migrations in PR #9 (`20261004224500_short_room_invite_codes.sql` and `20261004230000_room_join_rate_limits.sql`) are branch-only and have **not** been applied to the live project.

Post-apply metadata checks confirmed Chess match state is readable only to authenticated room participants, clients have no direct write access, `anon` has no access, and Chess transitions are exposed through authenticated security-definer RPCs rather than direct state mutation. The new functions validate room membership, assigned seat/turn, expected version, legal move and promotion, and an action-ID/payload-bound retry. The migration does not change email/password Auth settings, Classic Ludo rules, local saves, wallet operations, or production frontend hosting.

## Optional virtual stakes and online Championship (prepared, not applied)

Two additive follow-on migrations are present in the repository but were **not applied** to the configured Supabase project:

- `20261014143000_online_coin_stakes.sql` — adds bounded 0/50/100/500 cloud-coin entry fees for Online Classic rooms, server-side escrow at match start, full-pool winner payout, cancellation refunds, and fee-compatible matchmaking.
- `20261014160000_online_championship.sql` — adds eight-player, server-paired quarter-final → semi-final → final brackets, 50/100/500 buy-ins, waiting-entry refunds, match forfeits, the 8× final prize, and the Champion Crown flag.

The frontend keeps the bracket disabled until the authenticated backend capability advertises the Championship migration. Applying only the first migration enables ordinary Classic wager rooms but leaves the bracket hidden; to release both requested features, apply and verify both migrations in timestamp order. Neither migration is applied in the current production backend, so online rooms remain free.

This branch also proposes `20261007011000_expire_stale_waiting_rooms.sql`; it is **not applied** to the live project. It adds an authenticated, batch-limited cleanup that cancels only waiting rooms at least 24 hours old, matching the existing invite lifetime. The client invokes it before room recovery and Quick Match; active matches, room memberships, history, and wallets are untouched. Cleanup is best-effort, so a temporary RPC failure does not block matchmaking or room recovery.

## Email/password authentication

Supabase Auth email/password signup is enabled and email confirmation is disabled (`mailer_autoconfirm` is on). Signup immediately returns a signed-in session. Email/password is the only sign-in method supported by this portal.

The portal accepts an email address and password typed by the user. It uses Supabase Auth's `signInWithPassword`, `signUp`, `resetPasswordForEmail`, and `updateUser` flows. With auto-confirm enabled, `signUp` immediately establishes a signed-in session and does not request a confirmation link. Password-reset return URLs are passed to Supabase Auth; the app clears password fields after submission and does not write passwords to local game saves or source/config files. The account email is not prefilled or hardcoded.

The live Auth URL configuration is:

- **Site URL:** `https://offerpk.github.io/offline-ludo/`
- `https://offerpk.github.io/offline-ludo/` and `https://offerpk.github.io/offline-ludo/**`
- `http://localhost:8080/` and `http://localhost:8080/**`
- `com.offerpk.offlineludo://auth-callback` for Android password-reset deep links

Gmail SMTP remains configured for Supabase Auth (`smtp.gmail.com:587`) for password-reset mail; the sender account and App Password are not stored in this repository. Reset-email delivery has not been live-tested. Signup confirmation is disabled, so new accounts do not need or receive a confirmation link/OTP. Current Auth email limits are 2 messages per hour and a 60-second per-user resend interval. No test email/OTP was sent. The user enters their own password in the portal; no password is needed in source control or chat. See the [official SMTP guide](https://supabase.com/docs/guides/auth/auth-smtp) for the provider configuration model.

## What the online client supports

After email/password sign-in, the client can read the user's cloud profile and server-owned coin/diamond balances. Profile, wallet, room roster/readiness, match-state and participant-visible match-history changes use RLS-protected Realtime subscriptions. The lobby supports quick matchmaking, invite rooms, join-by-code, server-assigned seats, ready status, host start, leave, and sign-out flows. New room invites use six uppercase characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`; the server generates them from cryptographic randomness, enforces uniqueness, and retries collisions. Invite links continue to use the `?room=CODE` URL flow. Existing links remain usable only until their original 24-hour expiration, and joining still requires authentication plus server-side waiting-room, capacity, and seat checks. The join-rate-limit migration limits guesses to five per authenticated account and 20 per observed IP in a five-minute window; the IP bucket uses Supabase's documented first `x-forwarded-for` address when available, while per-account limiting always applies. Invalid, expired, full, and closed-room results share one generic response. **Online Classic Ludo and Ludo Chess are playable modes**: Classic retains server-generated dice and its existing Classic rules; Chess is restricted to two players and follows standard chess rules, including check/checkmate, stalemate, castling, en passant, promotion, resignation, and supported draw claims. Chess pieces use distinct red/blue Ludo-token styling. The browser computes legal-move hints, but the database independently validates and applies every Chess transition. Both modes use optimistic versions and the client refreshes after focus, visibility/network recovery, or Realtime reconnect; a pending request can be retried with the same action ID. Mystery Tiles and Lucky Chaos remain offline modes. Optional cloud-coin stakes and the online Championship card are visible only when their reviewed server migrations are installed.

These online account and match functions remain separate from offline play. Existing local game modes, house rules, saves, offline coins, and local progression stay on the device and are not copied to cloud wallets. The new Local Room option uses a direct WebRTC data channel over nearby Wi-Fi/hotspot signaling with no STUN/TURN server; it is separate from Supabase and is explicitly not server-authoritative or cheat-proof. The Android application ID and deep-link scheme remain `com.offerpk.offlineludo` to preserve installation/update and email-auth return compatibility; local save keys are unchanged. Online coin escrow and bracket rewards are not active until the two prepared migrations are applied.

**Rollout boundary:** the new virtual-stake and Championship migrations are unapplied, so no production database behavior or frontend deployment changed. A live two-device Local Room session has not been tested. Anti-cheat telemetry beyond database validation and Mystery/Lucky online mechanics remain out of scope. Gmail SMTP password-reset delivery has not been live-tested.

## Verification boundary

`npm test`, the mocked signed-in lobby/Classic/Chess browser flow, responsive home-card browser tests, and responsive setup-layout tests passed. The two new wager/Championship migrations passed PostgreSQL grammar parsing, but were **not applied or live-tested** against Supabase. Existing live SQL integration checks for the earlier Chess backend exercised authenticated create/join/ready/start, alternating legal moves, action-ID idempotency, illegal-move rejection, castling, en passant, underpromotion, and a draw claim. Synthetic Auth rows, rooms, and matches used for those checks were created inside explicit database transactions and rolled back; no test user or match was retained. The browser integration uses a mocked Auth/Supabase client and sends no email. A separate live two-device synchronization session was not run. Do not treat local coins and cloud balances as interchangeable.

The PR #9 invite-code and join-rate-limit migrations are covered by local static contract checks; they have not been applied to a live database or exercised through a live abuse test.

## Guest Chess and human opponents

**Play Chess as Guest** is a client-local game against the computer. It does not create a Supabase anonymous session, profile, wallet row, room, membership, match-history record, or currency award. The same legal-move engine is reused locally; online room/move RPCs are not called. Email/password sign-in remains available to existing users for online human rooms, while account creation is hidden only when Chess is the selected mode.

This local guest game is not a seat in an authoritative online room. There is currently no server-owned bot seat or authorized seat-takeover RPC, so a human cannot join and replace the computer in a running guest match. Do not silently rewrite a live room to imitate takeover. Supporting **anonymous online Chess** would require a reviewed Auth anonymous-signup configuration plus server/RLS policies that grant a guest only their own room membership and legal turn actions without wallet/profile/currency privileges. Supporting **bot-to-human replacement** additionally requires a migration/RPC with a version-checked, transactional seat/state transition, membership checks, idempotency, reconnect and disconnect rules, and corresponding tests. This guest-play change enables no anonymous Auth setting and applies no migration.
