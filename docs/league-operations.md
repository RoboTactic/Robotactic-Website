# RoboTactic League — operator guide

How to configure, initialise, run and verify the competitive League (Stages A–G). It contains names and
procedures only, **never a secret value**. Production changes need the owner's approval (release decision 16).
For the general Worker set-up, see `cloudflare-deployment.md`; for the database, `neon-deployment.md`.

## 1. Secrets and configuration

| Name | Kind | Purpose | When missing or invalid |
|---|---|---|---|
| `ENABLE_LEAGUE` | build variable | Declares the League bindings below on the Worker. | Bindings are not declared and the League answers 503. |
| `PLAYER_IDENTITY_SECRET` | Worker secret, ≥ 32 random bytes | Hashes Player Codes, signs device cookies, derives network keys. | `/api/arcade/players` and `/api/arcade/league/*` answer 503. |
| `ROUND_CONTENT_SECRET` | Worker secret, ≥ 32 random bytes | Derives every round's content key and encrypts stored round state. Keys are never stored. | `/api/arcade/league/*` answers 503; hourly League upkeep does not run. |
| `ROUND_CONTENT_KEY_VERSION` | build variable, default `1` | The current secret's version (raise by 1 at each rotation). | Not a whole number from 1: rounds unavailable. |
| `ROUND_CONTENT_SECRET_PREVIOUS` | Worker secret, only while the version is above 1 | Lets rounds opened under the previous secret finish (one round lifetime, 2 h). | Those older rounds answer `round_expired`. |
| `CIRCUIT_POOL_KEY` | Worker secret, ≥ 32 random bytes | Decrypts pre-built Circuit Rush Master and Legend boards. | Those two levels answer `content_unavailable`; everything else works. |
| `CIRCUIT_POOL_KEY_ID`, `CIRCUIT_POOL_KEY_CHECK` | build variables (not secret) | The key's id (`p1`, `p2`, …) and check (`node backend/scripts/generateCircuitBoards.js --check`). | The deploy check refuses `ENABLE_LEAGUE=true`. |
| `CIRCUIT_POOL_PREVIOUS_KEY`, `_KEY_ID`, `_KEY_CHECK` | secret and build variables, only during a pool-key rotation | Boards encrypted under the previous key stay usable. | Those boards are not offered. |
| `ARCADE_SESSION_SECRET` | Worker secret (Face Lab Practice; independent of the League) | Face Lab sessions. | Only Face Lab answers 503. |

- **Setting secrets:** set every secret with Cloudflare's secret tooling, never in a file in Git, a command
  argument, a chat or a log.
- **Generating values:** generate them with a cryptographic generator. Do not reuse one value for two names.
- **Deploy check:** `scripts/checkCloudflareConfig.mjs` (run before deploy) refuses `ENABLE_LEAGUE=true` when the
  version, pool key id or check is missing or malformed, so a partial League cannot be deployed by accident. It
  never reads secrets.
- **Local development:** the same names go in `backend/.env`, which Git ignores.

### Player identity secret

- **Never rotate it during a competition.** Every Player Code, device cookie and network key depends on it;
  rotating it signs every player out and makes every saved code useless.
- If it leaks, stop the League first (close the window, see §3), then decide with the owner. A new secret means
  every player must register again.
- Codes are shown once. The database stores only an HMAC, and neither admins nor operators can see a code.

## 2. Database initialisation and migrations

The League lives in schema `arcade_round`, owned by the non-login role `arcade_round_owner`. Face Lab lives in
`arcade`, owned by `arcade_facelab_owner`. The runtime role `robotactic_app` only executes the reviewed functions
listed in `backend/scripts/runtimeRoleDefinition.js` (`definerFunctions`). It cannot read any arcade table, and
every arcade table has row-level security with no policies.

### A fresh Neon database (empty `public`, no `robotactic_app`)

1. `npm --prefix backend run db:neon:prepare` writes `backend/database/neon-initialize.sql`. This only writes the
   file; it makes no database connection.
2. Review the file. In order, it creates:
   - the schema;
   - the NOLOGIN runtime role;
   - each owner role right before the migration that needs it (`013`, `018`);
   - migrations `001`–`022`;
   - the reviewed table permissions.

   It refuses to run on a database that is not empty.
3. After approval, run it once as the Neon database administrator, as a single transaction.
4. `npm --prefix backend run db:role:audit` (read-only) must report no findings.
5. Only then give `robotactic_app` a password and LOGIN, interactively. See `neon-deployment.md`.

`npm run test:db-role` runs exactly this against a disposable non-superuser "Neon" database.

### An existing database (adding migrations)

1. Run `backend/database/createArcadeFaceLabOwner.sql` before migration 013, and
   `backend/database/createArcadeRoundOwner.sql` before migration 018, once each, as the administrator.
2. `npm --prefix backend run db:migrate` applies the remaining migrations in name order, in one transaction.
   Applied migrations are recorded by name and never re-run.
3. Run the role audit as above.

## 3. Competitive configuration and limits

Everything below is done as the administrator after `SET ROLE arcade_round_owner;`. Until a value is set, the
functions that need it refuse with `not_configured` (fail closed).

**Competition window** (C2, C13): `SELECT arcade_round.set_league_window('<start>'::timestamptz, '<end>'::timestamptz);`
- The window is half-open, `[start, end)`.
- `SELECT arcade_round.set_league_window(NULL, NULL);` closes the League.
- A round that ends at or after the end gets no result (`after_close`).

**Daily rounds** (C59): five competitive rounds per player per game and level per **Asia/Riyadh calendar day**.
The day turns over at 00:00 Riyadh time (21:00 UTC). Every opened round counts. Opening another round ends the
open one (decision 9).

**Limits:** `SELECT arcade_round.set_limit('<name>', <value>);`. Approved values are from release decision 3.
Values marked *owner* have no approved number yet and must be decided before activation.

| Limit | Value | Used for |
|---|---|---|
| `owner_live_rounds_max` | 5 | Live rounds per owner. |
| `round_lifetime_seconds` | 7200 | Round lifetime (2 h). |
| `retention_seconds` | 2592000 | Round state kept 30 days after expiry, then deleted hourly. |
| `batch_actions_max` | 200 | Actions per batch. |
| `batch_bytes_max` | 32768 | Bytes per batch. |
| `owner_unopened_reservations_max` | 1 | Unopened Circuit pool reservations per owner. |
| `reservation_stale_seconds` | 600 | An unopened reservation is returned to the pool after 10 min (hourly job). |
| `stored_rounds_max` | *owner* | Ceiling of stored rounds. At the ceiling, new rounds fail with `storage_full`. |
| `pool_outstanding_max`, `pool_per_minute_max`, `pool_per_day_max`, `pool_low_water` | *owner* | Pool reservation ceilings and the low-water alert. |
| `player_create_global_per_minute`, `player_create_per_network_hour` | *owner* | Joining rate limits. |
| `player_restore_global_per_minute`, `player_restore_per_network_hour`, `player_restore_per_pair_hour` | *owner* | Restore rate limits (guessing codes). |
| `league_open_per_minute`, `league_play_per_minute` | *owner* | Per-player round and request rate limits. |

**Reports:**
- `SELECT * FROM arcade_round.usage_report();`
- `SELECT * FROM arcade_round.pool_status();`
- `SELECT arcade_round.recount_usage();` repairs the stored-rounds counter if upkeep reports drift.

**Hourly upkeep** (Worker cron `17 * * * *`, only when the League is configured):
- deletes round state past retention;
- releases stale reservations;
- deletes counters older than a day.

It logs `league_maintenance` with counts or error codes only. `not_configured` there means a limit is unset.

## 4. Circuit Rush board pool (Master and Legend)

Boards are generated offline, encrypted with the pool key, imported, and each is used once.

1. **Generate** on a trusted machine with `CIRCUIT_POOL_KEY` and `CIRCUIT_POOL_KEY_ID` in its environment:
   `node backend/scripts/generateCircuitBoards.js --level master --count <n> --batch <name> --out <folder outside the repo>`,
   then the same for `--level legend`. `--check` prints the key check for `CIRCUIT_POOL_KEY_CHECK`.
2. **Register the key** (first time): `SELECT arcade_round.register_pool_key('p1');`
3. **Import:** `node backend/scripts/importCircuitBoards.js --confirm-host <database host> <files…>`. Each file is a
   batch and imports once. Delete the files after import; they contain ciphertext only.
4. **Activate:** `SELECT arcade_round.activate_pool_key('p1');`
5. **Watch** `pool_status()`, which shows eligible, reserved, opened and quarantined boards per level. The API does
   not yet log pool events (low water, quarantine, exhaustion), so check it on a schedule during the competition.
   - **Low water:** keep eligible boards above the `pool_low_water` value.
   - **Exhausted:** Master/Legend answer `content_unavailable`, and the other 28 game-level pairs are unaffected.
     Import more boards before that point.
   - **Quarantine:** a board that fails its rules or decryption is quarantined automatically. Review it with
     `arcade_round.review_quarantine(<board>, '<action>')`.
6. **Rotate the key:**
   1. generate key `p2`;
   2. register it and import its boards;
   3. move `p1` to the `CIRCUIT_POOL_PREVIOUS_*` variables and set `p2` as current;
   4. deploy, then activate `p2`;
   5. retire `p1` (`retire_pool_key('p1', '<reason>')`) once its boards are used or retired, then remove the
      previous variables.

## 5. Leaderboards

- `GET /api/arcade/league/board?game=&level=` (or `level=all`) returns the Top 10 by points, then play time in
  whole tenths of a second.
- Only results above 0 from completed, not excluded rounds count, and boards show nicknames only.
- Boards are **live**: they change as soon as a best changes. There is no scheduled daily publication. See the
  open decision in `robotactic-league-snapshots/2026-12-14-stageG/STAGE-G-REPORT.md`.
- **Admin** (Super Admin and Competition Manager) works under Dashboard → League. Every action is in the audit
  log. An exclusion cannot be undone.

## 6. Safe staging verification

Run only on a staging Worker and a staging database, never production:

1. Build with `ENABLE_LEAGUE=true` and the non-secret League variables, and run `node scripts/checkCloudflareConfig.mjs`.
2. Set the staging secrets with Cloudflare's tooling, then deploy to **staging**.
3. Initialise the staging database (§2) and run `db:role:audit`. Set the limits and a window that includes now
   (§3). Import a small pool (§4).
4. In a browser, follow the review checklist in the Stage G report:
   - join, then restore on a second browser;
   - one round per game;
   - Circuit Master from the pool;
   - leaderboard and "You";
   - admin hide, rename and exclude;
   - audit log.
5. Check the next hourly run's `league_maintenance` log.
6. Close the window (`set_league_window(NULL, NULL)`) and confirm new rounds answer `competition_closed`.
