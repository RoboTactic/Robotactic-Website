-- League daily publication (Stage F-1; COMPETITIVE-LEAGUE-DESIGN.md C26–C28, C32, C49, C51, C55, C63, C66,
-- C74–C78; owner decisions OD-1 to OD-5, RD-1, RD-5, TQ-1 to TQ-4, P-3).
--   The public leaderboards change once a day: at 00:00 Riyadh time an immutable copy is taken of
--     (1) every game and level's ranking of level bests above 0 points: the public per-level boards, and
--     (2) every game's ranking of game totals (the sum of the five level bests, a missing level counting 0;
--         play time the sum behind them; C55: eligible with any result above 0): internal only. It is shown
--         to a player as their own standing and never as a public list. Final standings and prizes (F-2) are
--         recomputed from league_bests and never taken from these copies (C63).
--   Both rank by points, then play time compared in whole tenths of a second (C75; play_tenths, migration 022),
--   equal on both sharing the place ("1, 2, 2, 4", C27, C28).
--   One copy per Riyadh date, never replaced or changed (trigger). A missed midnight is published once by the
--   next successful hourly upkeep, stamped with its real time (RD-5); a day is never back-filled.
--   Copies hold a player id, never a nickname: names are read at display time, so moderation applies at once
--   and a deleted player's rows show as deleted without changing any place (TQ-1, TQ-2). No foreign key to
--   players, for the same reason.
--   Nothing here deletes a copy: snapshot deletion is F-2 (RD-1, RD-4), manual and checked.
--   The live ranking function league_board (migration 022) is removed (TQ-4): no route may show live or
--   all-levels rankings.
-- Requires migration 022.
DO $require$
BEGIN
    -- Catalog lookups, not to_regclass: the administrator applying this need not have USAGE on the owner's schema (Neon).
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'arcade_round' AND c.relname = 'league_admin_audit') THEN
        RAISE EXCEPTION 'Run migration 022 before migration 023.';
    END IF;
END
$require$;

SET LOCAL ROLE arcade_round_owner;

DROP FUNCTION arcade_round.league_board(text, text, text, integer);

CREATE TABLE arcade_round.league_publications (
    pub_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    riyadh_date date NOT NULL UNIQUE,                 -- the Riyadh day this copy opens: one per day
    published_at timestamptz NOT NULL,                -- the real time it was taken (RD-5)
    source text NOT NULL CHECK (source IN ('midnight', 'catch_up'))
);

-- (1) The per-level public boards.
CREATE TABLE arcade_round.league_daily_level (
    pub_id bigint NOT NULL REFERENCES arcade_round.league_publications ON DELETE RESTRICT,
    game text NOT NULL,
    level text NOT NULL,
    player_id uuid NOT NULL,                          -- no foreign key to players (TQ-1)
    place bigint NOT NULL CHECK (place >= 1),
    points integer NOT NULL CHECK (points BETWEEN 1 AND 1000),
    play_time_ms integer NOT NULL CHECK (play_time_ms >= 0),
    prev_place bigint CHECK (prev_place >= 1),
    PRIMARY KEY (pub_id, game, level, player_id)
);
CREATE INDEX league_daily_level_board_idx ON arcade_round.league_daily_level (pub_id, game, level, place);

-- (2) The internal game-total standings.
CREATE TABLE arcade_round.league_daily_game (
    pub_id bigint NOT NULL REFERENCES arcade_round.league_publications ON DELETE RESTRICT,
    game text NOT NULL,
    player_id uuid NOT NULL,
    place bigint NOT NULL CHECK (place >= 1),
    total_points integer NOT NULL CHECK (total_points BETWEEN 1 AND 5000),
    play_time_ms bigint NOT NULL CHECK (play_time_ms >= 0),
    levels_played smallint NOT NULL CHECK (levels_played BETWEEN 1 AND 5),
    prev_place bigint CHECK (prev_place >= 1),
    PRIMARY KEY (pub_id, game, player_id)
);

ALTER TABLE arcade_round.league_publications ENABLE ROW LEVEL SECURITY;
ALTER TABLE arcade_round.league_daily_level ENABLE ROW LEVEL SECURITY;
ALTER TABLE arcade_round.league_daily_game ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON arcade_round.league_publications, arcade_round.league_daily_level, arcade_round.league_daily_game FROM PUBLIC;

-- Published copies are never changed or removed, by any role (RD-5). F-2 adds the one checked deletion (RD-4).
CREATE FUNCTION arcade_round.league_snapshot_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'snapshot_immutable';
END
$$;
CREATE TRIGGER league_publications_immutable BEFORE UPDATE OR DELETE ON arcade_round.league_publications
    FOR EACH ROW EXECUTE FUNCTION arcade_round.league_snapshot_immutable();
CREATE TRIGGER league_publications_no_truncate BEFORE TRUNCATE ON arcade_round.league_publications
    FOR EACH STATEMENT EXECUTE FUNCTION arcade_round.league_snapshot_immutable();
CREATE TRIGGER league_daily_level_immutable BEFORE UPDATE OR DELETE ON arcade_round.league_daily_level
    FOR EACH ROW EXECUTE FUNCTION arcade_round.league_snapshot_immutable();
CREATE TRIGGER league_daily_level_no_truncate BEFORE TRUNCATE ON arcade_round.league_daily_level
    FOR EACH STATEMENT EXECUTE FUNCTION arcade_round.league_snapshot_immutable();
CREATE TRIGGER league_daily_game_immutable BEFORE UPDATE OR DELETE ON arcade_round.league_daily_game
    FOR EACH ROW EXECUTE FUNCTION arcade_round.league_snapshot_immutable();
CREATE TRIGGER league_daily_game_no_truncate BEFORE TRUNCATE ON arcade_round.league_daily_game
    FOR EACH STATEMENT EXECUTE FUNCTION arcade_round.league_snapshot_immutable();

-- The bytes the copies take (tables and indexes), for the 15 GB alert and 20 GB ceiling (P-3).
CREATE FUNCTION arcade_round.league_snapshot_bytes() RETURNS bigint
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT pg_catalog.pg_total_relation_size('arcade_round.league_publications'::regclass)
         + pg_catalog.pg_total_relation_size('arcade_round.league_daily_level'::regclass)
         + pg_catalog.pg_total_relation_size('arcade_round.league_daily_game'::regclass)
$$;

-- ── Publication ─────────────────────────────────────────────────────────────────────────────────

-- Takes the copy of the Riyadh day of p_at, stamped p_at. Owner and tests only (never granted): the runtime
-- role goes through league_publish, which uses the database's own clock, so no caller chooses the time.
-- Publishes only when a midnight publication was due: the window [starts_at, ends_at) holds both that
-- day's 00:00 Riyadh and p_at. Otherwise, or when the day already has its copy: created = false.
CREATE FUNCTION arcade_round.league_publish_at(p_source text, p_at timestamptz)
RETURNS TABLE (riyadh_date date, published_at timestamptz, created boolean, snapshot_bytes bigint)
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_day date;
    v_midnight timestamptz;
    v_window arcade_round.league_window%ROWTYPE;
    v_prev bigint;
    v_pub bigint;
BEGIN
    IF p_source IS NULL OR p_source NOT IN ('midnight', 'catch_up') OR p_at IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    -- One publisher at a time: a late midnight run and the hourly catch-up never both write a day.
    PERFORM pg_catalog.pg_advisory_xact_lock(7302302301);
    v_day := arcade_round.pool_day(p_at);
    v_midnight := v_day::timestamp AT TIME ZONE 'Asia/Riyadh';
    riyadh_date := v_day;
    SELECT * INTO v_window FROM arcade_round.league_window;
    IF NOT FOUND OR NOT (v_window.starts_at <= v_midnight AND v_midnight < v_window.ends_at
                         AND v_window.starts_at <= p_at AND p_at < v_window.ends_at)
       OR EXISTS (SELECT 1 FROM arcade_round.league_publications AS p WHERE p.riyadh_date = v_day) THEN
        published_at := (SELECT p.published_at FROM arcade_round.league_publications AS p WHERE p.riyadh_date = v_day);
        created := false;
        snapshot_bytes := arcade_round.league_snapshot_bytes();
        RETURN NEXT; RETURN;
    END IF;
    SELECT p.pub_id INTO v_prev FROM arcade_round.league_publications AS p ORDER BY p.riyadh_date DESC LIMIT 1;
    INSERT INTO arcade_round.league_publications (riyadh_date, published_at, source)
    VALUES (v_day, p_at, p_source) RETURNING pub_id INTO v_pub;

    INSERT INTO arcade_round.league_daily_level (pub_id, game, level, player_id, place, points, play_time_ms, prev_place)
    -- The previous place by primary key, one lookup per row: never a join the planner could get wrong on a
    -- table whose statistics lag behind its daily growth.
    SELECT v_pub, r.game, r.level, r.player_id, r.place, r.points, r.play_time_ms,
           (SELECT prev.place FROM arcade_round.league_daily_level AS prev
             WHERE prev.pub_id = v_prev AND prev.game = r.game AND prev.level = r.level AND prev.player_id = r.player_id)
      FROM (SELECT b.game, b.level, b.player_id, b.points, b.play_time_ms,
                   pg_catalog.rank() OVER (PARTITION BY b.game, b.level
                                           ORDER BY b.points DESC, arcade_round.play_tenths(b.play_time_ms)) AS place
              FROM arcade_round.league_bests AS b
             WHERE b.points > 0) AS r;

    INSERT INTO arcade_round.league_daily_game (pub_id, game, player_id, place, total_points, play_time_ms, levels_played, prev_place)
    SELECT v_pub, r.game, r.player_id, r.place, r.total, r.play_time_ms, r.levels,
           (SELECT prev.place FROM arcade_round.league_daily_game AS prev
             WHERE prev.pub_id = v_prev AND prev.game = r.game AND prev.player_id = r.player_id)
      FROM (SELECT t.*, pg_catalog.rank() OVER (PARTITION BY t.game
                                                ORDER BY t.total DESC, arcade_round.play_tenths(t.play_time_ms)) AS place
              FROM (SELECT b.game, b.player_id, pg_catalog.sum(b.points)::integer AS total,
                           pg_catalog.sum(b.play_time_ms)::bigint AS play_time_ms, pg_catalog.count(*)::smallint AS levels
                      FROM arcade_round.league_bests AS b
                     WHERE b.points > 0
                     GROUP BY b.game, b.player_id) AS t) AS r;
    -- Fresh statistics for tomorrow's previous-place lookups: the tables grow by a whole copy a day, faster
    -- than autovacuum may notice, and a planner that believes them empty scans them once per row.
    ANALYZE arcade_round.league_daily_level;
    ANALYZE arcade_round.league_daily_game;
    published_at := p_at;
    created := true;
    snapshot_bytes := arcade_round.league_snapshot_bytes();
    RETURN NEXT;
END
$$;

-- ── Runtime functions ───────────────────────────────────────────────────────────────────────────

-- The scheduled publication: source 'midnight' (the 00:00 Riyadh trigger) or 'catch_up' (hourly upkeep, RD-5),
-- always at the database's own time.
CREATE FUNCTION arcade_round.league_publish(p_source text)
RETURNS TABLE (riyadh_date date, published_at timestamptz, created boolean, snapshot_bytes bigint)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT * FROM arcade_round.league_publish_at(p_source, pg_catalog.now())
$$;

-- The latest copy (none: all NULL) and where the competition stands now: upcoming | open | ended | closed.
CREATE FUNCTION arcade_round.league_publication_latest()
RETURNS TABLE (riyadh_date date, published_at timestamptz, source text, window_state text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT p.riyadh_date, p.published_at, p.source,
           CASE WHEN w.id IS NULL THEN 'closed'
                WHEN pg_catalog.now() < w.starts_at THEN 'upcoming'
                WHEN pg_catalog.now() < w.ends_at THEN 'open'
                ELSE 'ended' END
      FROM (SELECT 1) AS one
      LEFT JOIN LATERAL (SELECT * FROM arcade_round.league_publications ORDER BY riyadh_date DESC LIMIT 1) AS p ON true
      LEFT JOIN arcade_round.league_window AS w ON true
$$;

-- One game and level of the latest copy: every place up to 10 (so all players tied at 10th, C51) and the
-- requesting device's own row (is_you) even below. Names come from the current profile: NULL when hidden
-- (decision 6) or when the player no longer exists (deleted, TQ-1); places and points never change.
-- No ids. p_device may be NULL (no player on this device).
CREATE FUNCTION arcade_round.league_published_board(p_game text, p_level text, p_device text)
RETURNS TABLE (place bigint, nickname text, hidden boolean, deleted boolean, points integer, play_time_ms integer,
               movement text, is_you boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_you uuid;
    v_pub bigint;
BEGIN
    IF p_game IS NULL OR p_game NOT IN ('robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake')
       OR p_level IS NULL OR p_level NOT IN ('trainee', 'engineer', 'expert', 'master', 'legend')
       OR (p_device IS NOT NULL AND NOT arcade_round.hex64_ok(p_device)) THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    IF p_device IS NOT NULL THEN v_you := arcade_round.player_of_device(p_device); END IF;
    SELECT p.pub_id INTO v_pub FROM arcade_round.league_publications AS p ORDER BY p.riyadh_date DESC LIMIT 1;
    IF v_pub IS NULL THEN RETURN; END IF;
    RETURN QUERY
    SELECT d.place, CASE WHEN p.hidden THEN NULL ELSE p.nickname END, COALESCE(p.hidden, false), p.player_id IS NULL,
           d.points, d.play_time_ms,
           CASE WHEN d.prev_place IS NULL THEN 'new' WHEN d.prev_place > d.place THEN 'up'
                WHEN d.prev_place < d.place THEN 'down' ELSE 'same' END,
           (v_you IS NOT NULL AND d.player_id = v_you)
      FROM arcade_round.league_daily_level AS d
      LEFT JOIN arcade_round.players AS p ON p.player_id = d.player_id
     WHERE d.pub_id = v_pub AND d.game = p_game AND d.level = p_level
       AND (d.place <= 10 OR (v_you IS NOT NULL AND d.player_id = v_you))
     ORDER BY d.place, p.nickname_key NULLS LAST, d.player_id;
END
$$;

-- The requesting player's own overall standing in one game, from the latest copy (OD-2, C32, C66): never
-- another player's. status: ok | no_player (no player on this device) | not_published | no_result.
CREATE FUNCTION arcade_round.league_published_standing(p_game text, p_device text)
RETURNS TABLE (status text, place bigint, total_points integer, play_time_ms bigint, levels_played smallint, movement text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_you uuid;
    v_pub bigint;
    v_row arcade_round.league_daily_game%ROWTYPE;
BEGIN
    IF p_game IS NULL OR p_game NOT IN ('robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake')
       OR (p_device IS NOT NULL AND NOT arcade_round.hex64_ok(p_device)) THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    IF p_device IS NOT NULL THEN v_you := arcade_round.player_of_device(p_device); END IF;
    IF v_you IS NULL THEN status := 'no_player'; RETURN NEXT; RETURN; END IF;
    SELECT p.pub_id INTO v_pub FROM arcade_round.league_publications AS p ORDER BY p.riyadh_date DESC LIMIT 1;
    IF v_pub IS NULL THEN status := 'not_published'; RETURN NEXT; RETURN; END IF;
    SELECT * INTO v_row FROM arcade_round.league_daily_game AS g WHERE g.pub_id = v_pub AND g.game = p_game AND g.player_id = v_you;
    IF NOT FOUND THEN status := 'no_result'; RETURN NEXT; RETURN; END IF;
    status := 'ok';
    place := v_row.place; total_points := v_row.total_points; play_time_ms := v_row.play_time_ms; levels_played := v_row.levels_played;
    movement := CASE WHEN v_row.prev_place IS NULL THEN 'new' WHEN v_row.prev_place > v_row.place THEN 'up'
                     WHEN v_row.prev_place < v_row.place THEN 'down' ELSE 'same' END;
    RETURN NEXT;
END
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA arcade_round FROM PUBLIC;

DO $runtime_access$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'robotactic_app') THEN
        GRANT EXECUTE ON FUNCTION
            arcade_round.league_publish(text),
            arcade_round.league_publication_latest(),
            arcade_round.league_published_board(text, text, text),
            arcade_round.league_published_standing(text, text)
        TO robotactic_app;
    END IF;
END
$runtime_access$;

RESET ROLE;
