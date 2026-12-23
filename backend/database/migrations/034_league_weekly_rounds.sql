-- Weekly rounds (owner request of 2026-12-23; replaces C59's five rounds a day).
--   At each level of each game a player starts with five rounds. One more comes every Sunday at 00:00 Riyadh time, and
--   unused ones are kept, up to five at a time. Every opened round is one of them, as before.
--   Worked out from the rounds themselves, so resets, their undo and new players need nothing extra.
--   Rounds opened before this migration are not counted: everyone has five from now on. Results do not change.
--   The functions keep their arguments and columns. league_status.used is now 5 minus the rounds left, so a website
--   deployed before this migration shows the right number at each level; only its total on the map is off until the deploy.
-- Requires migration 033.
DO $require$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS f JOIN pg_catalog.pg_namespace AS n ON n.oid = f.pronamespace WHERE n.nspname = 'arcade_round' AND f.proname = 'league_published_game_board') THEN
        RAISE EXCEPTION 'Run migration 033 before migration 034.';
    END IF;
END
$require$;

SET LOCAL ROLE arcade_round_owner;

-- When the weekly rule began: rounds opened earlier belong to the daily rule. One row, read by the functions only.
CREATE TABLE arcade_round.league_rounds_rule (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    starts_at timestamptz NOT NULL
);
ALTER TABLE arcade_round.league_rounds_rule ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON arcade_round.league_rounds_rule FROM PUBLIC;
-- A database without rounds has no daily rule to leave behind; rounds a reset removed count too, as an undo brings them back.
INSERT INTO arcade_round.league_rounds_rule (starts_at)
SELECT CASE WHEN EXISTS (SELECT 1 FROM arcade_round.league_rounds)
              OR EXISTS (SELECT 1 FROM arcade_round.league_reset_rows AS a WHERE a.source = 'league_rounds') THEN pg_catalog.now() ELSE '-infinity'::timestamptz END;

-- The week of a Riyadh day, counted from a Sunday (2000-01-02): it changes on Sunday at 00:00 Riyadh time.
CREATE FUNCTION arcade_round.league_week(p_day date) RETURNS integer
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT pg_catalog.floor((p_day - DATE '2000-01-02') / 7.0)::integer
$$;

-- Rounds left at a level: five, plus one for each new week, minus the rounds opened, never above five on the way.
-- With that ceiling the balance is the smallest, over every week with rounds, of: five, plus the weeks since that
-- week, minus the rounds opened from it on. Not below 0 (an undone reset may bring back more rounds than five);
-- a round of a week that p_now has not reached (two servers' clocks at midnight) is simply one opened.
CREATE FUNCTION arcade_round.league_rounds_left(p_player uuid, p_game text, p_level text, p_now timestamptz) RETURNS integer
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT GREATEST(0, LEAST(5, pg_catalog.min(5 + GREATEST(0, arcade_round.league_week(arcade_round.pool_day(p_now)) - w.week) - w.used_since)))::integer
      FROM (SELECT u.week, pg_catalog.sum(u.used) OVER (ORDER BY u.week DESC) AS used_since
              FROM (SELECT arcade_round.league_week(l.competition_day) AS week, pg_catalog.count(*) AS used
                      FROM arcade_round.league_rounds AS l
                     WHERE l.player_id = p_player AND l.game = p_game AND l.level = p_level
                       AND l.issued_at >= (SELECT r.starts_at FROM arcade_round.league_rounds_rule AS r)
                     GROUP BY 1) AS u) AS w
$$;

-- As migration 029, with the weekly rule.
CREATE OR REPLACE FUNCTION arcade_round.open_league_round(p_device text, p_round uuid, p_game text, p_level text, p_key_version smallint,
    p_state bytea, p_log_hash bytea, p_reveals text[], p_board uuid, p_now timestamptz)
RETURNS TABLE (status text, expires_at timestamptz, attempts_left integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s' AS $$
DECLARE
    v_player uuid;
    v_owner text;
    v_rate bigint;
    v_window arcade_round.league_window%ROWTYPE;
    v_day date;
    v_left integer;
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

    -- Five rounds per level to start with, one more every Sunday, never more than five; every opened round counts.
    v_day := arcade_round.pool_day(p_now);
    v_left := arcade_round.league_rounds_left(v_player, p_game, p_level, p_now);
    IF v_left <= 0 THEN status := 'attempts_exhausted'; attempts_left := 0; RETURN NEXT; RETURN; END IF;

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
    -- C14: no round outlives the grace period (computed from the window, so a later change of the end applies too).
    expires_at := LEAST(expires_at, v_window.ends_at + interval '5 minutes');
    INSERT INTO arcade_round.league_rounds (round_id, player_id, game, level, competition_day, issued_at, started_at, last_contact_at)
    VALUES (p_round, v_player, p_game, p_level, v_day, p_now, CASE WHEN p_game = 'robo-recall' THEN NULL ELSE p_now END, p_now);
    status := 'opened';
    attempts_left := v_left - 1;
    RETURN NEXT;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'storage_busy';
END
$$;

-- As migration 021, with the weekly rule.
CREATE OR REPLACE FUNCTION arcade_round.reserve_league_board(p_device text, p_round uuid, p_level text, p_pick bigint, p_key_ids text[], p_now timestamptz)
RETURNS TABLE (status text, board_id uuid, key_id text, dedup_tag bytea, iv bytea, ct bytea, low_water boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_player uuid;
    v_window arcade_round.league_window%ROWTYPE;
    v_board record;
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) OR p_now IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    v_player := arcade_round.player_of_device(p_device);
    IF v_player IS NULL THEN status := 'no_player'; RETURN NEXT; RETURN; END IF;
    SELECT * INTO v_window FROM arcade_round.league_window;
    IF NOT FOUND OR p_now < v_window.starts_at OR p_now >= v_window.ends_at THEN status := 'competition_closed'; RETURN NEXT; RETURN; END IF;
    IF arcade_round.league_rounds_left(v_player, 'circuit-rush', p_level, p_now) <= 0 THEN status := 'attempts_exhausted'; RETURN NEXT; RETURN; END IF;
    SELECT * INTO v_board FROM arcade_round.reserve_circuit_board(arcade_round.league_owner(v_player), p_round, p_level, p_pick, p_key_ids);
    status := 'reserved'; board_id := v_board.board_id; key_id := v_board.key_id; dedup_tag := v_board.dedup_tag;
    iv := v_board.iv; ct := v_board.ct; low_water := v_board.low_water;
    RETURN NEXT;
END
$$;

-- As migration 029; used: 5 minus the rounds left now.
CREATE OR REPLACE FUNCTION arcade_round.league_status(p_device text, p_now timestamptz)
RETURNS TABLE (game text, level text, used integer, best_points integer, best_play_time_ms integer, open_round uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_player uuid;
    v_grace timestamptz;
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) OR p_now IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    v_player := arcade_round.player_of_device(p_device);
    IF v_player IS NULL THEN RETURN; END IF;
    v_grace := arcade_round.league_grace_end();
    RETURN QUERY
    SELECT g.game, g.level,
           5 - arcade_round.league_rounds_left(v_player, g.game, g.level, p_now),
           b.points, b.play_time_ms,
           (SELECT l.round_id FROM arcade_round.league_rounds AS l JOIN arcade_round.rounds AS r ON r.round_id = l.round_id
             WHERE l.player_id = v_player AND l.game = g.game AND l.level = g.level AND l.status = 'open'
               AND LEAST(r.expires_at, v_grace) > pg_catalog.now())
      FROM (SELECT gg, ll FROM pg_catalog.unnest(ARRAY['robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake']) AS gg,
                               pg_catalog.unnest(ARRAY['trainee', 'engineer', 'expert', 'master', 'legend']) AS ll) AS g(game, level)
      LEFT JOIN arcade_round.league_bests AS b ON b.player_id = v_player AND b.game = g.game AND b.level = g.level;
END
$$;

REVOKE ALL ON FUNCTION arcade_round.league_week(date), arcade_round.league_rounds_left(uuid, text, text, timestamptz) FROM PUBLIC;

RESET ROLE;
