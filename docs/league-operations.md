# RoboTactic League — operator guide

How to configure, initialise, run and verify the competitive League (Stages A–G). It contains names and
procedures only, **never a secret value**. Production changes need the owner's approval (release decision 16).
For the general Worker set-up, see `cloudflare-deployment.md`; for the database, `neon-deployment.md`.

## 1. Secrets and configuration

| Name | Kind | Purpose | When missing or invalid |
|---|---|---|---|
| `ENABLE_LEAGUE` | build variable | Declares the League bindings below on the Worker, including `LEAGUE_ENABLED` (the runtime switch) and `LEAGUE_READ_LIMITER` (600 League reads per minute per network). | Bindings are not declared and the League answers 503. |
| `VITE_ENABLE_LEAGUE` | public build variable | Shows the League screens (G.2 decision 4). They appear only when this is `true` **and** `/api/arcade/league/availability` answers `true`. | Every League screen and entry point is hidden; Practice is unaffected. `checkCloudflareConfig` refuses a value different from `ENABLE_LEAGUE`. |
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
- **C14 grace (migration 029):** no round opens at or after the end. A round opened before it may finish during a
  5-minute grace period: its result counts only if it arrives before `ends_at + 5 minutes` (server clock); at or after
  that instant it gets no result (`after_close`), and the round is no longer valid (`round_expired`).

**Weekly rounds** (owner request of 2026-12-23, migration 034; replaces C59's five a day): at each level of each game a
player starts with **five** competitive rounds, and **one more comes every Sunday at 00:00 Riyadh time** (Saturday 21:00
UTC). Unused rounds are kept, up to five at a time. Every opened round counts. Opening another round ends the open one
(decision 9).
- `league_rounds_left` works the balance out from the player's rounds; nothing is stored per player. Rounds opened before
  migration 034 was applied are not counted (`league_rounds_rule.starts_at`): everyone starts with five.
- Apply 034 before deploying the website. In between, the deployed website plays by the new rule and shows the right
  number at each level; only the total on the map's player plate is off, so deploy soon after.
- Rollback: `backend/database/rollback/034_league_weekly_rounds.down.sql` brings back five a day. Run it before the
  rollback of 033.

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
- deletes counters older than a day;
- takes today's leaderboard copy if it is due and still missing (§5).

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

**One leaderboard per game, by the game total** (owner request of 2026-12-22, migration 033; it replaces the per-level
public boards of OD-1 and the private game total of OD-2 on the website):
- `GET /api/arcade/league/game-board?game=` is the website's leaderboard: each player's **best result at each of the five
  levels, added up** (up to 5000), then total play time in whole tenths of a second. Places up to 10 (every player tied
  at 10th included), each with the levels played, movement since the latest daily copy, and the caller's own row.
  **Live** (as migration 031): a result counts as soon as its round ends, and open pages read the board again every
  minute (`asOf`: when it was read). From the closing copy on it shows that copy (provisional: no gold, silver and
  bronze, never a podium); once final, the official copy's places 1–3 with their frozen names (the podium; D45: places
  4 and below are not published) and the caller's own row.
- A player who has not played every level is ranked with the levels they have: playing more levels raises the total.
- `GET /api/arcade/league/standing?game=` returns the caller's own place and game total, the same as their row on the board.
- `GET /api/arcade/league/board?game=&level=` (one level's Top 10; `level=all` answers 400) still answers, unchanged, but
  the website no longer shows it. The daily copies keep both rankings.
- The player's card (`/me`) gives the best place on a game board; `best.level` is the player's strongest level in that game.
- Rollback: `backend/database/rollback/033_league_game_boards.down.sql`, before the rollback of 032 (then deploy the
  previous website, which reads the level boards).
- Only results above 0 from completed, not excluded rounds count. Boards show nicknames only. A hidden player
  shows as "Hidden name", a deleted player as "Deleted player".

**Competition schedule** (Dashboard → Competition schedule; Super Admin only; migrations 025, 026; spec v1.29
C41, C66, C85, C86, C89):
- **What it sets,** all in Riyadh time (`Asia/Riyadh`, UTC+03:00):
  - the start (date and time);
  - the **final day**, which is included in full: the end is 00:00 the next day;
  - the daily publication time, in 5-minute steps, default 00:00.
- **Approved schedule:** start 13 Dec 2026 00:00; final day 7 Jan 2027; end 8 Jan 2027 00:00. Rounds open until
  7 Jan 23:59:59.999.
- **Activation:** saving the first schedule on the deployed service activates the competition (C2, C89). The
  activation time is shown on the page and recorded in the audit log. **Nothing before it counts:** no rounds,
  results or daily copies exist for the time between the official start and activation, and none are created
  afterwards.
- **Rules the server keeps:**
  - the end is always 00:00 after a final day (C41);
  - a started competition keeps its start, and a passed end cannot change (C42);
  - an end never moves into the past;
  - the publication time must be in 5-minute steps (also checked in the database).
- **Audit:** every change is in the admin audit log (Dashboard → Game visibility) with old and new values, who and
  when.

**Daily publication** (migrations 023, 025, 026; C63, C66, C86):
- **What it is for:** the public boards are live (migration 031). The daily copy is the history and the reference for the
  movement arrows; the closing copy (§5a) is the one the boards show after the end.
- **When:** once a day. Every 5 minutes (Worker cron `*/5 * * * *`) the Worker asks the database
  whether today's copy is due: due means the saved publication time (default 00:00 Riyadh) has come and is inside
  the competition window. The first copy is the first publication time after activation.
- **Why every 5 minutes:** Cloudflare cron triggers are fixed at deploy time and cannot follow a time saved in the
  Dashboard. A 5-minute check with 5-minute publication steps means a saved time is always met by a check.
- **What it takes:** an immutable copy of every level's ranking and every game's totals.
- **One copy per day:** each Riyadh date has one copy, which is never replaced or changed.
- **Source:** `scheduled` when taken within 10 minutes of the due time, else `catch_up`, always with the real time.
- **Missed run:** movement keeps comparing with the last copy. The next 5-minute run or hourly upkeep takes the day's copy once. A
  day missed completely is not back-filled.
- **Schedule changes:** a change and a publication take the same database lock and never interleave.
  - A later time today: today's copy waits for it.
  - An earlier time after today's copy was taken: tomorrow uses it.
  - An earlier time before today's copy was taken: the next run takes it (`catch_up`).
- **Moderation and exclusions:**
  - Hide and rename change the displayed name at once; places and points stay.
  - An excluded result leaves the live boards at once, and the next copy.
- **Logs:** `league_publication` (when a copy is taken), `league_publication_failed` (with a code), and
  `league_publication_catch_up`; counts and dates only.
- **Reports:**
  - `SELECT riyadh_date, published_at, source FROM arcade_round.league_publications ORDER BY riyadh_date DESC;`
  - `SELECT arcade_round.league_snapshot_bytes();`

**Storage** (owner decision P-3):
- **Limits:** daily copies have a **20 GB ceiling**, with an **alert at 15 GB**. Each run logs `snapshotBytes`;
  reaching 15 GB logs `league_snapshot_storage_alert` and 20 GB logs `league_snapshot_storage_ceiling`, as errors.
- **What to do:** reaching either limit means stopping and asking the owner. **Never delete or shorten copies to
  save space.**
- **Retention:** daily copies are deleted only after final results are fixed, on the C43 date (30 days after the
  collection day), by the Super Admin's checked deletion that F-2 adds. No automatic deletion exists. The closing
  and official copies (§5a) are permanent and never part of that deletion (C4).
- **Measured locally** (PostgreSQL 17 on a Mac, Stage F-1):

  | Players | Size per copy | Publication time |
  |---|---|---|
  | 15,000 | ≈ 24 MB | ≈ 0.8 s |
  | 50,000 | ≈ 87 MB | ≈ 3.3 s |

**Admin:** Super Admin and Competition Manager work under Dashboard → League.
- **Exclusion:** **only Super Admin can exclude a result** (G.2 decision 3). It cannot be undone, and it is recorded
  in the League audit and in the general admin audit log.
- **Competition Manager:** hides and renames nicknames and reviews results.

**Read protection** (G.2 decision 7):
- **Limit:** League reads (`GET` under `/api/arcade/league`) are limited to 600 per minute per network.
- **Where:** the Worker enforces it with `LEAGUE_READ_LIMITER`, the Node server in memory. A configured League
  without the binding answers 503.
- **When exceeded:** the answer is `429 rate_limited` with `Retry-After: 60`.
- **Index:** `league_bests(round_id)` speeds up the admin results list and exclusion.

### Deleting a player on request (manual procedure until F-2; owner decision P-2)

**Before finalisation** (C44: the player leaves the competition; their results are deleted, they leave the
boards and cannot win):

1. **Verify the request.** The event team verifies that the request comes from the player, as for any
   personal-data request: through the team's own channel, never through a League screen. Record the date and the
   nickname in the team's request log. Never record the Player Code.
2. **Delete the player.** As the database administrator, in one transaction:

   ```sql
   BEGIN;
   SET LOCAL ROLE arcade_round_owner;
   DELETE FROM arcade_round.players WHERE nickname_key = arcade_round.nickname_key('<nickname>') RETURNING player_id;
   COMMIT;
   ```

   Exactly one row must be returned; otherwise roll back and check the nickname. The player's rounds and bests
   are deleted with them (`ON DELETE CASCADE`), and their device no longer finds a player.
   Then remove them from the reset archive too, with the returned id, so that an undo cannot bring them back:

   ```sql
   BEGIN;
   SET LOCAL ROLE arcade_round_owner;
   DELETE FROM arcade_round.league_reset_rows WHERE data->>'player_id' = '<player id>';
   COMMIT;
   ```

   If no player was returned because the League was reset since, find the id first:
   `SELECT data->>'player_id' FROM arcade_round.league_reset_rows WHERE data->>'nickname_key' = arcade_round.nickname_key('<nickname>');`
3. **Do not touch the daily copies.** They keep every place. The live boards drop the player at once, and the players
   below move up.
4. **Audit log:** the League admin audit keeps the player's id, and a rename's old and new nicknames, for one
   year (C43). F-2 reviews this with C40.

**After finalisation** (C40): the official copy keeps each player's place and points. As `arcade_round_owner`, run
`SELECT arcade_round.league_final_anonymise('<player id>');` so the frozen name shows as "Deleted player" (§5a),
after verifying the request (step 1), then delete the player's row as in step 2. The official results never change.

### Player card, daily challenge and prizes (migration 032)

- `GET /api/arcade/league/me` returns only the caller's own card: nickname, best place, today's rounds, streak and perfect
  rounds. Badges come from these counts. Excluded rounds earn nothing. Points, places and tie rules do not change.
- The daily challenge is one listed game a day, changing at 00:00 Riyadh (`frontend/src/arcade/league/playerCard.js`). It gives no points.
- Prizes are the lines in `frontend/src/arcade/league/prizes.js`. While the list is empty the website says they are not announced.
- Rollback: `backend/database/rollback/032_league_player_summary.down.sql`, after the rollback of 033 and before those of 031 and 030.

### Resets (Super Admin, migration 030)

Dashboard → League → Players. Both can be undone there until the closing copy (list "Resets").

- **Reset scores** (one player): deletes their rounds, results and bests and gives back their five rounds. The player,
  nickname and Player Code stay. They leave the boards at once; daily copies do not change.
- **Reset the League**: the admin types `RESET`. It deletes every player, round, result and daily copy. The schedule,
  the limits, the Circuit boards (used ones stay used) and both audit logs stay. Everyone joins again. If today's copy
  was already due, the next 5-minute check takes a new one.
- **Undo** puts the removed rows back from the archive (`league_resets`, `league_reset_rows`) and keeps what was played
  since; each level keeps the better result. Only the newest reset still standing can be undone, so undo several from the
  newest back.
  - Someone who joined again on the same device with the same nickname stays one player, with their new Player Code.
  - If someone else took a nickname, the returning player gets `_2` (or the next free number), logged as a rename.
  - If another player now holds the device, it stays theirs; the returning player uses their Player Code.
  - Unfinished rounds do not come back. If a copy was taken again for the same date, the newer one stays.
- All answer `409` from the closing copy on; after that, exclude results instead (§5a).
- Each writes a League audit row and a general audit row (`league_player_reset`, `league_reset`, `league_reset_undone`).

**Rollback** (before any reset only): `backend/database/rollback/031_league_live_boards.down.sql` (back to daily boards), then
`030_league_resets.down.sql`.

## 5a. Closing and official results (F-2a, migration 029)

Decisions: `docs/league-f2a-decisions.md` (D41–D49). Two stages, never merged:

1. **Closing copy (automatic, provisional).**
   - The 5-minute check or the hourly upkeep takes it once, at the first run at or after `ends_at + 10 minutes`. That is
     after the C14 grace and a drain margin.
   - It waits for any result still being written, then copies every board and standing (kind `closing`).
   - It is never changed, and no daily copy is taken after the end.
   - The public pages say "provisional results, pending verification" and show no podium.
   - The Worker logs `league_closing_published`. It logs `league_closing_overdue` (error) when the end is 30 minutes
     past without it.
2. **Official results (manual, Super Admin).**
   - Dashboard → Official results shows the closing copy and the differences from the results as they stand now:
     exclusions since closing, changed level rows, and per game the changed, removed and added players and the podium.
   - The Super Admin confirms in two steps. The request names the closing copy reviewed (`stale` if it changed).
   - One transaction then writes:
     - the official copy, recomputed from the level bests (exclusions and deletions included);
     - the frozen names;
     - the record (who, when, input checksum, reconciliation, note);
     - a League audit row and the general audit row `league_results_finalized`.
   - A second request returns the same record.
   - **Review target:** 72 hours after the closing copy. It is never automatic. While provisional, the Dashboard shows
     a reminder and the Worker logs `league_final_pending` once a day from 24 hours after closing.

**What the public sees** (`results` in every board and standing response):

| `results` | Shown |
| --- | --- |
| `live` | as before |
| `closing_pending` | live ranking; "the final day's results are published within minutes" |
| `provisional` | closing copy; "pending verification" |
| `final` | each game's official podium: places 1–3 by game total, ties shared, empty places empty (`GET /api/arcade/league/final?game=`); each player's own final standing; level boards still from the closing copy, labelled (owner decision open) |

**After finalisation nothing feeds the results:**
- Exclusions answer `409`. The official copy, the record and the frozen names refuse every change.
- The only exception is C40 anonymisation, `league_final_anonymise`, an operator procedure.
- A fraud found later is handled in F-2b by voiding an entitlement (C22).

**Reports:** `SELECT * FROM arcade_round.league_finalization_status();`.

**Rollback** (before any closing copy only): `backend/database/rollback/029_league_closing_and_finalization.down.sql`,
reviewed and run by the database administrator in one transaction.
- It refuses when a closing or official copy exists. After that point, fix forward.
- It restores every function, constraint and grant of 021–028 exactly; this is tested.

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
5. Check the next hourly run's `league_maintenance` log, and the first `league_publication` log after the
   publication time (only the deployed cron can show it; local tests cover the database and the Worker dispatch).
6. Close the window (`set_league_window(NULL, NULL)`) and confirm new rounds answer `competition_closed`.
