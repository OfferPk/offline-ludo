# ◆ Online Ludo

Online Ludo (Crossfour) is a Ludo game that plays fully offline on one device, over a local Wi-Fi/hotspot room between two phones, or in online rooms, with the existing local game modes and saves retained. Online play uses a dedicated Supabase backend for email/password accounts, cloud profiles, server-owned balances, matchmaking and invites. Two modes are playable online on the graphical board: **Online Classic Ludo** (server-generated dice; moves checked against the versioned server state) and **Ludo Chess** (standard chess rules, two players, server-validated moves). The portal accepts credentials from the user and does not hardcode or save passwords in local game data. Email confirmation is disabled, so signup immediately creates a signed-in session. Gmail SMTP remains configured for password resets, but reset-email delivery has not yet been live-tested. Supabase Auth currently limits email to 2 messages per hour and 60 seconds between sends per user. Mystery Tiles and Lucky Chaos remain offline-only. Offline coins and saves stay on the device and are never copied to cloud wallets; online rooms are currently free (the optional cloud-coin stakes and online Championship migrations are prepared in the repo but not applied to the live backend).

Local modes include computer players (**Easy, Normal, Hard**), pass & play for 2–4 players, **Lucky Chaos Ludo** (Boost/Chaos wheels, Danger tiles, Lucky Streaks, Revenge, a Mega Wheel and King tokens), **Mystery Tiles**, **Quick Ludo** (2 tokens), **Team Ludo** (2v2), **Arrow Ludo** and **Friendly** (no captures), an offline 8-player **Championship** bracket, a two-phone **Local Room** over the same Wi-Fi/hotspot (WebRTC, no internet or server needed), per-player dice, stacked sixes, Undo dice roll, quick chat, daily rewards and a daily free spin, board/dice skins, a Token Vault with token skins (including the Sovereign Kings + Heroes pawn pack) and Token Evolution, levels/XP and ranked local results. The app is written in vanilla HTML/CSS/JavaScript and ships as an **Android app** (Capacitor 8 + Google AdMob) built and signed by **GitHub Actions**.

**▶ Play in your browser (no install):** https://offerpk.github.io/offline-ludo/
**Privacy policy:** https://offerpk.github.io/offline-ludo/privacy.html
**Android downloads (signed AAB/APK):** [Releases](https://github.com/OfferPk/offline-ludo/releases)

> **Version status:** the source on `main` is **v1.9.7** (`package.json` and Android `versionName 1.9.7`, `versionCode 44`), and the latest published GitHub Release is **[v1.9.6](https://github.com/OfferPk/offline-ludo/releases/tag/v1.9.6)** — the downloadable APK/AAB in the install steps below is v1.9.6, and the browser version above serves the current `main` build.

### Install on Android

1. Open the [latest release (v1.9.6)](https://github.com/OfferPk/offline-ludo/releases/tag/v1.9.6) and download **`offline-ludo-v1.9.6.apk`** (the `.aab` file is the Google Play bundle, not for direct install).
2. Open the downloaded APK on your phone and allow installs from your browser/files app if Android asks.
3. The app installs as **Online Ludo** (`com.offerpk.offlineludo`); installing a newer APK over an older one keeps your local saves and progress.

No account is needed for offline modes, pass & play, or the Local Room. An email/password account is only for online rooms.

<p align="center">
  <img src="docs/screenshot-home.png" width="200" alt="Home">
  <img src="docs/screenshot-dice-board.png" width="200" alt="Per-player dice and stacked rolls">
  <img src="docs/screenshot-lucky-board.png" width="200" alt="Lucky Chaos Ludo board with tiles, meters and a King">
  <img src="docs/screenshot-lucky-mega.png" width="200" alt="Lucky Chaos Ludo Mega Wheel">
  <img src="docs/screenshot-mystery-wheel.png" width="200" alt="Mystery Tiles wheel">
  <img src="docs/screenshot-result.png" width="200" alt="Ranked result">
</p>

## How to play

Full rules: **[RULES.md](RULES.md)** (also in the game under **Rules**). In short:

- Every player rolls **their own die**, shown in their own corner next to their avatar (you sit bottom-left). The active player is highlighted; an optional 20 s turn timer ring is off by default.
- **Star style (default):** a 6 gives another roll straight away; rolls stack as **dice chips** (e.g. 6, 6, 3). After the non-6 roll you tap a chip, then a token (auto when only one move is possible). **Three 6s in a row forfeit the whole turn.** A **capture** and a token **reaching home** each give a bonus roll.
- 6 to leave base, exact roll to reach home, safe start and star squares.
- **House rules** in Settings: Star style vs **Classic** (move each 6 before rolling again), safe squares, **capture to enter home**, **blocks**, capture/home bonus rolls.
- **Undo dice roll:** Classic and Lucky Chaos retain 3 free undos per match, then an optional player-tapped rewarded ad. In Mystery Tiles, each undo costs 25 offline coins or one free rewarded-ad claim; the shared limits are 6 total, 2 per turn, and 2 ad-based per match.
- Finishing a match earns cosmetic **coins** and **XP/levels**. Coins unlock skins, token skins and evolution tiers and can pay for Mystery Tiles undo; they can't be bought, sold or cashed out and have no cash value. There are no purchases. Some offline matches offer an optional virtual-coin entry fee (winner takes the pool); online rooms are currently free.

## Modes

- **Play vs Computer:** 1 v 1 (opposite corners), 3 or 4 players, each computer Easy / Normal / Hard.
- **Lucky Chaos Ludo (new in v1.2):** 4 **?** Boost tiles (Shield, Jump +3, Double Roll, Extra Roll, Lucky 6, Safe Escape), 4 **!** Chaos tiles (Bomb, Swap, Zap, Freeze, Back 3, Wild Jump) and 4 **!!** Danger tiles (High Risk / High Reward: 50/50 wheel, stronger results). Lucky Streak, Revenge Charge (pick 1 of 2 results), Lucky Charge meter → manual **Mega Wheel**, **King** tokens (2 captures → crown), up to 2 stored powers, 3-second decision windows, capped comeback help and near-home protections. 1 v 1 or 4 players, vs AI or pass & play. See [RULES.md](RULES.md#lucky-chaos-ludo-mode-new-in-v12). The mode adds no separate fee; an optional offline virtual-coin entry fee can still be selected before a match.
- **Mystery Tiles (v1.1):** 4 **?** tiles spin the Boost wheel (Shield, Jump +3, Extra roll, Double die, Pick a number, Freeze) and 4 **!** tiles spin the Chaos wheel (Back 3, Swap, Zap, Stuck, Jump +6, Calm). Tiles recharge for two rounds after use. 1 v 1 or 4 players. The mode adds no separate fee; an optional offline virtual-coin entry fee can still be selected before a match.
- **Pass & Play:** 2–4 humans on one phone (humans and computers can be mixed). All-human Pass & Play is a practice match (10 XP, no coins/wins/streaks); add a computer seat for a ranked match.
- **Quick / Team / Arrow / Friendly (v1.3):** Quick is 2 tokens per player for fast games; Team is 2v2 with partners opposite (you cannot capture your partner); Arrow starts one token on the start square and landing exactly on an arrow jumps +4; Friendly turns captures off for a pure race home.
- **Championship (offline):** an 8-player bracket (quarter-final → semi-final → final) against offline opponents, with an optional virtual-coin entry fee and a coin jackpot + Champion Crown for a final win. Coins have no cash value.
- **Local Room (two phones, same Wi-Fi/hotspot):** Classic Ludo over a direct WebRTC data channel with QR/copy-paste signaling — no internet, Supabase, or STUN/TURN service. The host controls the game state; it is not server-authoritative or cheat-proof, and some hotspots isolate devices, so a local connection cannot be guaranteed.
- **Online Classic & Ludo Chess:** sign in with email/password for cloud profiles, quick matchmaking and invite rooms. Classic dice are server-generated and moves are server-validated; Ludo Chess is two-player standard chess with server-validated moves. Online rooms are currently free; Mystery Tiles and Lucky Chaos are offline-only.

## Features

- **Three AI levels** (`chooseMove()` in `www/js/logic.js`): Easy (mostly random), Normal (simple priorities), Hard (scores captures, safety vs. stacked-6 threats, escaping, blocks, mystery tiles and event targets; uses Pick-a-number sensibly). In the test suite Hard beats Easy ~93% and Normal ~87% of 1 v 1 games.
- **Quick chat & emotes:** preset phrases and 8 original drawn emoji faces shown as bubbles at the player's corner; computer players react now and then (toggle). Everything is local and cosmetic: there is no online chat.
- **Feel:** 3D dice per player, tokens stepping square by square, capture bursts with a board shake, animated event wheels, zap/freeze/shield effects, **WebAudio** synthesized sounds (no audio files), **haptics** via `@capacitor/haptics`. Sound, haptics, auto-move, undo, timer, computer chat and fast animations are toggles in Settings.
- **Save & resume:** a validated, versioned local snapshot keeps the whole match (including dice RNG state), profile/progression, settings and statistics on this device. A last-known-good checkpoint supports recovery; failed writes are shown in the app. Settings can export that offline snapshot as a JSON file for safekeeping; export does not upload or alter game progress. v2 saves migrate with match progress, and v1 profile/settings/statistics migrate without treating their incompatible match format as resumable. This local-save boundary is separate from the optional online account/lobby work; no local game state or offline balance is uploaded.
- **Skins & Token Vault:** many board themes (Graphite and Linen free; Walnut, Aurora, Midnight, Galaxy, Ocean, Forest, Monsoon, Kite Festival and more) and dice skins (Ivory free; Onyx, Brass, Frost, Ember and more). The Token Vault holds token skins — including the Sovereign Kings + Heroes pawn pack with a data-driven perk system — and Token Evolution tiers (Basic → Legendary), unlocked with cosmetic coins or wins.
- **Offline web access:** after the browser demo finishes its first online load, it caches the local app shell (including the install manifest and icons) so offline Ludo can be opened and played without a connection in supported secure-context browsers. Online rooms still require internet; the Android app continues to use its bundled assets.
- **Daily rewards:** a 7-day streak reward, today's challenge, and a daily free spin (refreshes every 24 hours), all cosmetic virtual coins.
- **Stats:** level/XP, matches, wins, win rate, captures, tokens home, sixes, wins vs each AI level, Mystery and Lucky Chaos wins, 1 v 1 and 4-player wins, events triggered. Result screen ranks all players 1st–4th.
- Original art and name: flat board with muted jewel colours (Coral, Jade, Saffron, Cobalt), simple robot/person avatars and drawn emoji faces, no mascots. It doesn't use the names, logos, art or designs of other Ludo apps.

## Chess guest play

The home screen offers **Play Chess as Guest** for a local game against the computer. It needs no email, account, room, or internet connection and does not create a Supabase Auth identity or touch online membership, cloud wallets, coins, or account progression. That local match cannot be transferred. A separate **online guest vs computer with human seat takeover** flow is implemented behind `anonymousChessEnabled: false`; do not enable it until the two documented additive migrations and Supabase Auth configuration are reviewed and applied. The existing email/password account flow remains intact. See the [guest Auth isolation and rollout boundary](docs/online-backend-setup.md#guest-chess-and-human-opponents).

## Online backend status

The live project is **Online Ludo** (`exggyvbsqhoasrqgzerf`, `ap-southeast-1`); the frontend uses its public publishable key and four additive schema/RLS migrations are applied (backend schema/RLS, profiles Realtime, authoritative Classic match state, and Ludo Chess). Live metadata confirms member-only match-state reads, no client writes, an RLS-protected private action ledger, authenticated-only turn/move RPC grants, and Realtime publication. After email/password sign-in the client supports cloud profile and read-only wallet sync, room invites and join-by-code, quick matchmaking, server-assigned seats, readiness, roster/profile updates and participant-visible history. **Online Classic Ludo and Ludo Chess are playable on the graphical board**: Classic dice are server-generated and turn/move RPCs validate membership, assigned seat, phase, queued value and expected version, with duplicate-action idempotency; Chess transitions are independently validated by the database. Two follow-on migrations (optional cloud-coin entry fees for Classic rooms, and the eight-player online Championship bracket) are present in the repo but **not applied** to the live backend, so online rooms remain free and the online Championship stays disabled. Mystery/Lucky online gameplay, disconnect grace/background turn-expiry processing, anti-cheat telemetry beyond database validation, and online rewards are not included; offline modes, saves, progression and coins remain unchanged and separate. Email confirmation is disabled, so signup creates a session immediately. Gmail SMTP remains configured for password resets, but delivery has not been live-tested; the current email limits are 2 per hour and 60 seconds per user. A separate live two-device synchronization session (online or Local Room) has not been run. See [Online Ludo backend setup](docs/online-backend-setup.md) for exact project, gameplay and authentication status.

## Project layout

```
www/                  ← the whole game (also the Capacitor webDir & the Pages site)
  index.html, privacy.html, icon.png
  css/                ← style.css, v180.css, ludo-chess-discovery.css, home/settings/setup polish
  js/logic.js         ← pure rules engine v2: geometry, stacked rolls, captures, safe squares, blocks, Mystery Tiles events, AI, simulator
  js/game.js          ← canvas board, player pods & dice, chips, wheel, animations, turn flow, undo roll, chat, skins, settings
  js/online.js        ← online lobby, Classic + Ludo Chess rooms (Supabase)
  js/chess.js         ← Ludo Chess client rules/hints
  js/local-room.js, js/local-peer.js  ← two-phone Local Room (WebRTC over Wi-Fi/hotspot)
  js/championship.js, js/daily.js, js/daily-spin.js, js/progression-rewards.js
  js/token-skins.js, js/token-evolution.js, js/skin-shop.js  ← Token Vault, perks, evolution
  js/community.js     ← Crystal League / referrals demo fixtures (offline, not synced)
  js/save-store.js    ← local-only versioned snapshot boundary, migration and last-known-good recovery
  js/art.js           ← original SVG emotes, event icons and avatars
  js/sound.js         ← WebAudio SFX
  js/themes.js        ← cosmetic board and dice skins
  js/ads-config.js    ← ★ ALL AdMob IDs + pacing numbers live here
  js/adgate.js        ← interstitial pacing rules (pure, unit-tested)
  js/ads.js           ← UMP consent, banner, interstitial, rewarded
android/              ← Capacitor Android project (committed)
assets/               ← icon/splash generator (make_icon.py) + 512 px store icon
store/                ← Google Play listing kit (graphics, text, answers, checklist, capture scripts)
test/                 ← Node logic/feature tests + headless-Chrome browser tests
.github/workflows/    ← tests.yml (PR + main test suite), android.yml (signed AAB/APK + Releases), pages.yml (web demo)
```

## Run locally

Requires Node.js 22 or newer (see `engines` in `package.json`).

```bash
npm ci
npm run serve          # http://localhost:8080
npm test               # rules/simulations, modes, chess, save migration/validation/recovery, ad pacing, daily/championship/local-room, token skins/perks, online backend contracts
GAMES=200 node test/logic.test.js   # quicker run
```

Headless phone-size (360x740) play test through the UI: local v1/v2 migration, save-failure warning, reload/resume with deterministic continuation, plus pods and per-player dice positions, stacked 6,6,3 chips, undo dice roll, chip + token moves, emote bubble, triple-6 forfeit, exact home and ranked result, Mystery Tiles 4-player with Boost and Chaos wheel events, Lucky Chaos Ludo (How to play, Danger tile wheel, Revenge choice, decision-window auto-pick, stored power, Mega Wheel, King crown, computers spending Mega spins), and pass & play with the Classic rule; it fails on any console error:

`puppeteer-core` is already a dev dependency, so after `npm ci`:

```bash
PUPPETEER=puppeteer-core node test/browser.test.js http://localhost:8080/ /tmp   # Chrome at /usr/bin/google-chrome (or CHROME=...)
```

## Ads (AdMob) and the ad rules

| Hook | When | In a browser |
|---|---|---|
| `Ads.init()` | on launch: **UMP consent** + SDK init only, **no ad is shown** | no-op |
| `Ads.showBanner()` | adaptive banner at the bottom of the **menu and gameplay screens**; the layout reserves its height so it never covers the board or the die | no-op |
| `Ads.maybeInterstitial(gate)` | only when leaving the **match result** screen (**Play again** or **Home**), when `AdGate` allows it | never |
| `Ads.showRewarded(cb)` | only when the player taps **Undo ▶ AD** (an extra dice-roll undo after the 3 free ones in a match) or **▶ 2× coins** on the result screen. The reward is granted only on the SDK's *earned reward* event | grants the reward immediately |

Interstitial pacing, enforced in `www/js/adgate.js` and tested in `test/adgate.test.js`:

- **None in the first session** (first app launch), and none until the player has completed **5 matches** *and* played for **3 minutes** in total.
- After that, at most **one every 2 completed matches** and at most **one per 120 s**, only after a match has ended. If an ad isn't ready, the game simply continues.
- **Never** on launch, exit, back press or mid-match. There are no app-open ads, and the pacing state is saved so restarting the app doesn't reset it.

### Swapping in your real AdMob IDs

The repo uses **Google's official test IDs**. Change them in exactly **two** places:

1. **`www/js/ads-config.js`**: set `APP_ID`, `BANNER_ID`, `INTERSTITIAL_ID` and `REWARDED_ID`, then set `IS_TESTING: false`.
2. **`android/app/src/main/AndroidManifest.xml`**: set the `com.google.android.gms.ads.APPLICATION_ID` meta-data value to your real **App ID** (`ca-app-pub-XXXX~YYYY`).

Then bump the version, commit and tag. CI builds a new signed AAB. In AdMob, also publish a **Privacy & messaging → GDPR message** so the consent form appears, and add an `app-ads.txt` to your developer website.

## Android build

- Capacitor 8, appId **`com.offerpk.offlineludo`** (retained for Android update and email-confirmation/password-reset deep-link compatibility), name **Online Ludo** (launcher label), plugins `@capacitor-community/admob` 8.1.0, `@capacitor/haptics` 8, `@capacitor/app` 8.1.2 and `@capacitor/browser` 8.0.5.
- `compileSdk`/`targetSdk` **36**, `minSdk` **24**, versionCode **44**, versionName **1.9.7** (in `android/app/build.gradle` / `android/variables.gradle`).
- Permissions: `INTERNET`, `ACCESS_NETWORK_STATE`, `AD_ID` (AdMob) and `VIBRATE` (haptics). No billing: the game has no purchases.

### CI (GitHub Actions)

`.github/workflows/android.yml` runs on every push to `main`, on `v*` tags, and on manual dispatch: Node 22 + JDK 21 → `npm ci` → `npm test` → `npx cap sync android` → `./gradlew bundleRelease assembleRelease` → it prints the APK's `targetSdkVersion` with `aapt2` and verifies the signatures. The signed **`.aab`** and **`.apk`** are uploaded as artifacts, and a `v*` tag also creates a **GitHub Release** with both files attached. `tests.yml` runs `npm ci`, `npm test` and the online-lobby UI tests on every pull request to `main` and on pushes to `main`. `pages.yml` deploys `www/` to GitHub Pages on pushes to `main` that touch `www/**` (or on manual dispatch).

Signing uses these repository secrets (the keystore and passwords are **never** committed):

| Secret | Contents |
|---|---|
| `KEYSTORE_BASE64` | `base64 -w0 upload.jks` |
| `KEYSTORE_PASSWORD` | keystore password |
| `KEY_ALIAS` | key alias (`upload`) |
| `KEY_PASSWORD` | key password |

### Build locally

```bash
npm ci
npx cap sync android
cd android
ANDROID_KEYSTORE_FILE=/path/upload.jks KEYSTORE_PASSWORD=... KEY_ALIAS=upload KEY_PASSWORD=... \
  ./gradlew bundleRelease assembleRelease
```

### Icons and splash

`python3 assets/make_icon.py` regenerates the original launcher icons (legacy, round and adaptive foreground), the splash screens, `www/icon.png` and the 512 px store icons.

## Releasing to Google Play

See **[`store/LAUNCH-CHECKLIST.md`](store/LAUNCH-CHECKLIST.md)** (it opens with a Roman Urdu summary), [`store/listing-en.md`](store/listing-en.md) and [`store/play-console-answers.md`](store/play-console-answers.md).

1. Bump `versionCode` (+1 every upload) and `versionName` in `android/app/build.gradle`, keep `package.json` `version` in step, and switch to your real AdMob IDs when ready (the repo still uses Google test IDs, `IS_TESTING: true`). The current source is **v1.9.7 / versionCode 44**, ahead of the latest published release **v1.9.6**.
2. Tag the release, e.g. `git tag vX.Y.Z && git push origin vX.Y.Z` for the next version. CI attaches `offline-ludo-vX.Y.Z.aab` and `.apk` to a Release.
3. Upload the `.aab` in Play Console with **Play App Signing** turned on. The CI keystore is your **upload key**.

## Offline backup restore

In **Settings**, choose a compatible Crossfour JSON backup (up to 1 MB) to restore this device's local profile, progression, settings, statistics and saved match. The game validates the file and checkpoints the current save before replacement; it never uploads the backup or changes online account data. Restore is disabled during an online match. Run `npm run test:save-restore` for the local browser regression flow.

## License

[MIT](LICENSE) © 2026 OfferPk. See also the [Privacy Policy](PRIVACY.md).
