-- Competitive League rounds (RELEASE-PLAN.md stage D; COMPETITIVE-LEAGUE-DESIGN.md C13, C26, C59, C73,
-- C75–C77; release decisions 7–11). A League round is a round of migration 018 owned by a player
-- (migration 020): its owner key is derived from the player, so only that player's device can play it.
-- The API replays every action, measures time with its own clock and computes the points; the client
-- only ever sends actions. Opening a round, counting the day's attempt and ending the player's other
-- open round happen in one transaction; so do applying a batch and recording a result and a best.
-- Requires migrations 018, 019 and 020.
DO $require$
BEGIN
    -- Catalog lookups, not to_regclass: the administrator applying this need not have USAGE on the owner's schema (Neon).
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'arcade_round_owner')
       OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'arcade_round' AND c.relname = 'players')
       OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'arcade_round' AND c.relname = 'circuit_boards') THEN
        RAISE EXCEPTION 'Run migrations 018, 019 and 020 before migration 021.';
    END IF;
END
$require$;

SET LOCAL ROLE arcade_round_owner;

-- The competition: the half-open interval [starts_at, ends_at) (C13). No row: the League is closed.
CREATE TABLE arcade_round.league_window (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL,
    CHECK (ends_at > starts_at)
);

CREATE TABLE arcade_round.league_rounds (
    round_id uuid PRIMARY KEY,                  -- the round of arcade_round.rounds (kept after that row is cleaned up)
    player_id uuid NOT NULL REFERENCES arcade_round.players ON DELETE CASCADE,
    game text NOT NULL CHECK (game IN ('robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake')),
    level text NOT NULL CHECK (level IN ('trainee', 'engineer', 'expert', 'master', 'legend')),
    competition_day date NOT NULL,              -- the Riyadh day the round was opened (C59)
    status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'completed', 'no_result', 'rejected', 'replaced')),
    issued_at timestamptz NOT NULL,             -- league-v1's start of elapsed time
    started_at timestamptz,                     -- S: first playable content (C76)
    last_contact_at timestamptz,
    ended_at timestamptz,                       -- E for a finished round
    paused_ms bigint NOT NULL DEFAULT 0 CHECK (paused_ms >= 0),
    paused_since timestamptz,
    min_rtt_ms integer CHECK (min_rtt_ms BETWEEN 0 AND 60000),
    shown_ms bigint NOT NULL DEFAULT 0 CHECK (shown_ms >= 0),     -- Recall: time the game spent showing
    mech_ms bigint NOT NULL DEFAULT 0 CHECK (mech_ms >= 0),       -- the replay's mechanical minimum so far
    points integer CHECK (points BETWEEN 0 AND 1000),
    play_time_ms integer CHECK (play_time_ms >= 0),
    elapsed_ms integer CHECK (elapsed_ms >= 0),
    metrics jsonb CHECK (metrics IS NULL OR pg_catalog.octet_length(metrics::text) <= 1024),
    flags text[] NOT NULL DEFAULT '{}' CHECK (pg_catalog.cardinality(flags) <= 16),
    reason text CHECK (pg_catalog.char_length(reason) <= 40),
    scoring_version text CHECK (scoring_version IN ('league-v1')),
    CHECK ((status = 'completed') = (points IS NOT NULL))
);
CREATE INDEX league_rounds_attempts_idx ON arcade_round.league_rounds (player_id, game, level, competition_day);
CREATE UNIQUE INDEX league_rounds_one_open ON arcade_round.league_rounds (player_id) WHERE status = 'open';

-- A player's best result per game and level (C26): more points, or the same points in a shorter play
-- time compared to 0.1 s.
CREATE TABLE arcade_round.league_bests (
    player_id uuid NOT NULL REFERENCES arcade_round.players ON DELETE CASCADE,
    game text NOT NULL,
    level text NOT NULL,
    points integer NOT NULL CHECK (points BETWEEN 0 AND 1000),
    play_time_ms integer NOT NULL CHECK (play_time_ms >= 0),
    round_id uuid NOT NULL REFERENCES arcade_round.league_rounds,
    achieved_at timestamptz NOT NULL,
    PRIMARY KEY (player_id, game, level)
);

ALTER TABLE arcade_round.league_window ENABLE ROW LEVEL SECURITY;
ALTER TABLE arcade_round.league_rounds ENABLE ROW LEVEL SECURITY;
ALTER TABLE arcade_round.league_bests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON arcade_round.league_window, arcade_round.league_rounds, arcade_round.league_bests FROM PUBLIC;

-- ── Internal helpers (never granted) ────────────────────────────────────────────────────────────

-- The rounds owner key of a player: only the player's device reaches the player's rounds.
CREATE FUNCTION arcade_round.league_owner(p_player uuid) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('rt-league-owner|' || p_player::text, 'UTF8')), 'hex')
$$;

CREATE FUNCTION arcade_round.player_of_device(p_device text) RETURNS uuid
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT p.player_id FROM arcade_round.players AS p WHERE p.device_hash = p_device
$$;

-- ── Runtime functions ───────────────────────────────────────────────────────────────────────────
-- Lock order: owner advisory lock, level advisory lock, limits rows, rate_counters rows, rounds rows,
-- league_rounds rows, (inside 018/019: boards, new round, usage), league_bests rows.

-- Opens a League round for the player of this device. p_board: the Circuit pool board reserved for it
-- (Master and Legend), else NULL. p_now: the API's clock. → status: opened | no_player | rate_limited |
-- competition_closed | attempts_exhausted, the round's expiry and the attempts left today at this level.
CREATE FUNCTION arcade_round.open_league_round(p_device text, p_round uuid, p_game text, p_level text, p_key_version smallint,
    p_state bytea, p_log_hash bytea, p_reveals text[], p_board uuid, p_now timestamptz)
RETURNS TABLE (status text, expires_at timestamptz, attempts_left integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s' AS $$
DECLARE
    v_player uuid;
    v_owner text;
    v_rate bigint;
    v_window arcade_round.league_window%ROWTYPE;
    v_day date;
    v_used integer;
    v_old uuid[];
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) OR p_round IS NULL OR p_now IS NULL
       OR p_game IS NULL OR p_game NOT IN ('robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake')
       OR p_level IS NULL OR p_level NOT IN ('trainee', 'engineer', 'expert', 'master', 'legend')
       OR (p_board IS NOT NULL AND (p_game <> 'circuit-rush' OR p_level NOT IN ('master', 'legend')))
       OR (p_board IS NULL AND p_game = 'circuit-rush' AND p_level IN ('master', 'legend')) THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    v_player := arcade_round.player_of_device(p_device);
    IF v_player IS NULL THEN status := 'no_player'; RETURN NEXT; RETURN; END IF;
    v_owner := arcade_round.league_owner(v_player);

    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('arcade_round.owner:' || v_owner, 0));
    IF p_board IS NOT NULL THEN PERFORM arcade_round.lock_level(p_level); END IF;
    v_rate := arcade_round.require_limit('league_open_per_minute');
    PERFORM arcade_round.require_limit('owner_live_rounds_max');
    PERFORM arcade_round.require_limit('round_lifetime_seconds');
    PERFORM arcade_round.require_limit('stored_rounds_max');
    IF NOT arcade_round.within_limit('league:open:' || v_player::text, 'minute', v_rate) THEN
        status := 'rate_limited'; RETURN NEXT; RETURN;
    END IF;

    SELECT * INTO v_window FROM arcade_round.league_window;
    IF NOT FOUND OR p_now < v_window.starts_at OR p_now >= v_window.ends_at THEN
        status := 'competition_closed'; RETURN NEXT; RETURN;
    END IF;

    -- C59: at most 5 competitive rounds per level per Riyadh day; every opened round counts.
    v_day := arcade_round.pool_day(p_now);
    SELECT pg_catalog.count(*) INTO v_used FROM arcade_round.league_rounds AS l
     WHERE l.player_id = v_player AND l.game = p_game AND l.level = p_level AND l.competition_day = v_day;
    IF v_used >= 5 THEN status := 'attempts_exhausted'; attempts_left := 0; RETURN NEXT; RETURN; END IF;

    -- Decision 9: one open round per player; opening another ends it (it has used its attempt).
    SELECT pg_catalog.array_agg(l.round_id) INTO v_old FROM arcade_round.league_rounds AS l WHERE l.player_id = v_player AND l.status = 'open';
    IF v_old IS NOT NULL THEN
        -- A round already past its lifetime ended as expired; a live one is ended now as replaced.
        UPDATE arcade_round.league_rounds AS l
           SET status = CASE WHEN r.expires_at IS NULL OR r.expires_at <= pg_catalog.now() THEN 'no_result' ELSE 'replaced' END,
               reason = CASE WHEN r.expires_at IS NULL OR r.expires_at <= pg_catalog.now() THEN 'expired' ELSE 'replaced' END,
               ended_at = p_now
          FROM (SELECT o.id, rr.expires_at FROM pg_catalog.unnest(v_old) AS o(id)
                  LEFT JOIN arcade_round.rounds AS rr ON rr.round_id = o.id) AS r
         WHERE l.round_id = r.id;
        UPDATE arcade_round.rounds AS rr SET expires_at = LEAST(rr.expires_at, pg_catalog.now()), updated_at = pg_catalog.now()
         WHERE rr.round_id = ANY (v_old);
    END IF;

    IF p_board IS NULL THEN
        expires_at := arcade_round.open_round(v_owner, p_round, p_game, p_level, p_key_version, p_state, p_log_hash, p_reveals);
    ELSE
        expires_at := arcade_round.open_circuit_round(v_owner, p_round, p_level, p_key_version, p_state, p_log_hash, p_reveals, p_board);
    END IF;
    INSERT INTO arcade_round.league_rounds (round_id, player_id, game, level, competition_day, issued_at, started_at, last_contact_at)
    VALUES (p_round, v_player, p_game, p_level, v_day, p_now, CASE WHEN p_game = 'robo-recall' THEN NULL ELSE p_now END, p_now);
    status := 'opened';
    attempts_left := 4 - v_used;
    RETURN NEXT;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'storage_busy';
END
$$;

-- Circuit Rush Master and Legend: reserves the pool board for a League round about to open, under the
-- player's owner key (migration 019). Refused early when the round could not open anyway.
CREATE FUNCTION arcade_round.reserve_league_board(p_device text, p_round uuid, p_level text, p_pick bigint, p_key_ids text[], p_now timestamptz)
RETURNS TABLE (status text, board_id uuid, key_id text, dedup_tag bytea, iv bytea, ct bytea, low_water boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_player uuid;
    v_window arcade_round.league_window%ROWTYPE;
    v_used integer;
    v_board record;
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) OR p_now IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    v_player := arcade_round.player_of_device(p_device);
    IF v_player IS NULL THEN status := 'no_player'; RETURN NEXT; RETURN; END IF;
    SELECT * INTO v_window FROM arcade_round.league_window;
    IF NOT FOUND OR p_now < v_window.starts_at OR p_now >= v_window.ends_at THEN status := 'competition_closed'; RETURN NEXT; RETURN; END IF;
    SELECT pg_catalog.count(*) INTO v_used FROM arcade_round.league_rounds AS l
     WHERE l.player_id = v_player AND l.game = 'circuit-rush' AND l.level = p_level AND l.competition_day = arcade_round.pool_day(p_now);
    IF v_used >= 5 THEN status := 'attempts_exhausted'; RETURN NEXT; RETURN; END IF;
    SELECT * INTO v_board FROM arcade_round.reserve_circuit_board(arcade_round.league_owner(v_player), p_round, p_level, p_pick, p_key_ids);
    status := 'reserved'; board_id := v_board.board_id; key_id := v_board.key_id; dedup_tag := v_board.dedup_tag;
    iv := v_board.iv; ct := v_board.ct; low_water := v_board.low_water;
    RETURN NEXT;
END
$$;

CREATE FUNCTION arcade_round.quarantine_league_board(p_device text, p_round uuid, p_level text, p_board uuid, p_reason text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_player uuid;
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) THEN PERFORM arcade_round.fail('bad_request'); END IF;
    v_player := arcade_round.player_of_device(p_device);
    IF v_player IS NULL THEN PERFORM arcade_round.fail('round_not_found'); END IF;
    PERFORM arcade_round.quarantine_reserved_board(arcade_round.league_owner(v_player), p_round, p_level, p_board, p_reason);
END
$$;

-- The player's League round as stored, with its timing so far. Another player's round is round_not_found.
CREATE FUNCTION arcade_round.load_league_round(p_device text, p_round uuid)
RETURNS TABLE (game text, level text, n integer, key_version smallint, log_hash bytea, state_enc bytea, done boolean, result jsonb,
               round_expires_at timestamptz, league_status text, issued_at timestamptz, started_at timestamptz, last_contact_at timestamptz,
               paused_ms bigint, paused_since timestamptz, min_rtt_ms integer, shown_ms bigint, mech_ms bigint,
               points integer, play_time_ms integer, reason text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_player uuid;
    v_league arcade_round.league_rounds%ROWTYPE;
    v_round record;
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) OR p_round IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    v_player := arcade_round.player_of_device(p_device);
    SELECT * INTO v_league FROM arcade_round.league_rounds AS l WHERE l.round_id = p_round;
    IF v_player IS NULL OR NOT FOUND OR v_league.player_id <> v_player THEN PERFORM arcade_round.fail('round_not_found'); END IF;
    SELECT * INTO v_round FROM arcade_round.load_round(arcade_round.league_owner(v_player), p_round);
    game := v_round.game; level := v_round.level; n := v_round.n; key_version := v_round.key_version; log_hash := v_round.log_hash;
    state_enc := v_round.state_enc; done := v_round.done; result := v_round.result; round_expires_at := v_round.expires_at;
    league_status := v_league.status; issued_at := v_league.issued_at; started_at := v_league.started_at;
    last_contact_at := v_league.last_contact_at; paused_ms := v_league.paused_ms; paused_since := v_league.paused_since;
    min_rtt_ms := v_league.min_rtt_ms; shown_ms := v_league.shown_ms; mech_ms := v_league.mech_ms;
    points := v_league.points; play_time_ms := v_league.play_time_ms; reason := v_league.reason;
    RETURN NEXT;
END
$$;

-- Applies a batch (migration 018's compare-and-set) and records the round's timing, and its result when
-- the batch ends it, in one transaction. p_league: the timing and, at the end, the result the API
-- computed by replaying the round. → status: applied | rate_limited, the new action number and, for the
-- batch that ends the round, the result's status and reason as recorded.
CREATE FUNCTION arcade_round.commit_league_batch(p_device text, p_round uuid, p_expected_n integer, p_state bytea, p_log_hash bytea,
    p_actions jsonb, p_reveals text[], p_done boolean, p_result jsonb, p_league jsonb)
RETURNS TABLE (status text, n integer, result_status text, result_reason text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s' AS $$
DECLARE
    v_player uuid;
    v_rate bigint;
    v_league arcade_round.league_rounds%ROWTYPE;
    v_window arcade_round.league_window%ROWTYPE;
    v_final jsonb;
    v_status text;
    v_points integer;
    v_play integer;
    v_ended timestamptz;
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) OR p_round IS NULL OR p_league IS NULL OR pg_catalog.jsonb_typeof(p_league) <> 'object'
       OR pg_catalog.octet_length(p_league::text) > 4096 OR (p_done AND pg_catalog.jsonb_typeof(p_league -> 'final') IS DISTINCT FROM 'object') THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    v_player := arcade_round.player_of_device(p_device);
    IF v_player IS NULL THEN PERFORM arcade_round.fail('round_not_found'); END IF;
    v_rate := arcade_round.require_limit('league_play_per_minute');
    IF NOT arcade_round.within_limit('league:play:' || v_player::text, 'minute', v_rate) THEN
        status := 'rate_limited'; RETURN NEXT; RETURN;
    END IF;

    n := arcade_round.commit_batch(arcade_round.league_owner(v_player), p_round, p_expected_n, p_state, p_log_hash, p_actions, p_reveals, p_done, p_result);

    SELECT * INTO v_league FROM arcade_round.league_rounds AS l WHERE l.round_id = p_round FOR UPDATE;
    IF NOT FOUND OR v_league.player_id <> v_player OR v_league.status <> 'open' THEN PERFORM arcade_round.fail('round_not_found'); END IF;
    UPDATE arcade_round.league_rounds AS l SET
        started_at = COALESCE(l.started_at, (p_league ->> 'startedAt')::timestamptz),
        last_contact_at = (p_league ->> 'contactAt')::timestamptz,
        paused_ms = (p_league ->> 'pausedMs')::bigint,
        paused_since = (p_league ->> 'pausedSince')::timestamptz,
        min_rtt_ms = (p_league ->> 'minRttMs')::integer,
        shown_ms = (p_league ->> 'shownMs')::bigint,
        mech_ms = (p_league ->> 'mechMs')::bigint,
        flags = ARRAY(SELECT DISTINCT f FROM pg_catalog.unnest(l.flags || ARRAY(SELECT pg_catalog.jsonb_array_elements_text(COALESCE(p_league -> 'flags', '[]'::jsonb)))) AS f)
     WHERE l.round_id = p_round;

    IF p_done THEN
        v_final := p_league -> 'final';
        v_status := v_final ->> 'status';
        v_ended := (v_final ->> 'endedAt')::timestamptz;
        IF v_status NOT IN ('completed', 'no_result', 'rejected') OR v_ended IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
        -- C13: a round that ends at or after the close does not count.
        SELECT * INTO v_window FROM arcade_round.league_window;
        IF v_status = 'completed' AND (NOT FOUND OR v_ended >= v_window.ends_at) THEN
            v_status := 'no_result';
            v_final := v_final || '{"reason": "after_close"}'::jsonb;
        END IF;
        v_points := CASE WHEN v_status = 'completed' THEN (v_final ->> 'points')::integer END;
        v_play := (v_final ->> 'playTimeMs')::integer;
        UPDATE arcade_round.league_rounds AS l SET status = v_status, ended_at = v_ended, points = v_points, play_time_ms = v_play,
               elapsed_ms = (v_final ->> 'elapsedMs')::integer, metrics = v_final -> 'metrics', reason = v_final ->> 'reason',
               scoring_version = 'league-v1'
         WHERE l.round_id = p_round;
        -- C26: the best stays unless the new result has more points, or the same points in a shorter play time (0.1 s).
        IF v_status = 'completed' THEN
            INSERT INTO arcade_round.league_bests AS b (player_id, game, level, points, play_time_ms, round_id, achieved_at)
            VALUES (v_player, v_league.game, v_league.level, v_points, v_play, p_round, v_ended)
            ON CONFLICT (player_id, game, level) DO UPDATE
               SET points = EXCLUDED.points, play_time_ms = EXCLUDED.play_time_ms, round_id = EXCLUDED.round_id, achieved_at = EXCLUDED.achieved_at
             WHERE EXCLUDED.points > b.points
                OR (EXCLUDED.points = b.points AND EXCLUDED.play_time_ms / 100 < b.play_time_ms / 100);
        END IF;
        result_status := v_status;
        result_reason := v_final ->> 'reason';
    END IF;
    status := 'applied';
    RETURN NEXT;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'storage_busy';
    WHEN invalid_text_representation OR invalid_datetime_format OR numeric_value_out_of_range OR check_violation THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'bad_request';
END
$$;

-- Today's attempts (Riyadh day) and best results of the player of this device; the open round, if any.
CREATE FUNCTION arcade_round.league_status(p_device text, p_now timestamptz)
RETURNS TABLE (game text, level text, used integer, best_points integer, best_play_time_ms integer, open_round uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_player uuid;
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) OR p_now IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    v_player := arcade_round.player_of_device(p_device);
    IF v_player IS NULL THEN RETURN; END IF;
    RETURN QUERY
    SELECT g.game, g.level,
           (SELECT pg_catalog.count(*)::integer FROM arcade_round.league_rounds AS l
             WHERE l.player_id = v_player AND l.game = g.game AND l.level = g.level AND l.competition_day = arcade_round.pool_day(p_now)),
           b.points, b.play_time_ms,
           (SELECT l.round_id FROM arcade_round.league_rounds AS l JOIN arcade_round.rounds AS r ON r.round_id = l.round_id
             WHERE l.player_id = v_player AND l.game = g.game AND l.level = g.level AND l.status = 'open' AND r.expires_at > pg_catalog.now())
      FROM (SELECT gg, ll FROM pg_catalog.unnest(ARRAY['robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake']) AS gg,
                               pg_catalog.unnest(ARRAY['trainee', 'engineer', 'expert', 'master', 'legend']) AS ll) AS g(game, level)
      LEFT JOIN arcade_round.league_bests AS b ON b.player_id = v_player AND b.game = g.game AND b.level = g.level;
END
$$;

-- ── Operator functions (no grant) ───────────────────────────────────────────────────────────────

-- Opens the competition (activation, C2) or changes its window. NULLs close it.
CREATE FUNCTION arcade_round.set_league_window(p_starts timestamptz, p_ends timestamptz) RETURNS void
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF p_starts IS NULL OR p_ends IS NULL THEN
        DELETE FROM arcade_round.league_window;
        RETURN;
    END IF;
    IF p_ends <= p_starts THEN PERFORM arcade_round.fail('bad_request'); END IF;
    INSERT INTO arcade_round.league_window (id, starts_at, ends_at) VALUES (true, p_starts, p_ends)
    ON CONFLICT (id) DO UPDATE SET starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at;
END
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA arcade_round FROM PUBLIC;

DO $runtime_access$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'robotactic_app') THEN
        GRANT EXECUTE ON FUNCTION
            arcade_round.open_league_round(text, uuid, text, text, smallint, bytea, bytea, text[], uuid, timestamptz),
            arcade_round.load_league_round(text, uuid),
            arcade_round.commit_league_batch(text, uuid, integer, bytea, bytea, jsonb, text[], boolean, jsonb, jsonb),
            arcade_round.league_status(text, timestamptz),
            arcade_round.reserve_league_board(text, uuid, text, bigint, text[], timestamptz),
            arcade_round.quarantine_league_board(text, uuid, text, uuid, text)
        TO robotactic_app;
    END IF;
END
$runtime_access$;

RESET ROLE;
