-- League leaderboards and essential admin tools (RELEASE-PLAN.md stage F; COMPETITIVE-LEAGUE-DESIGN.md
-- C26, C49, C55, C75, C76; release decisions 6 and 11).
--   Boards: the Top 10 per game and level from each player's level best (C26), and per game from the sum
--   of the level bests (L17; its play time is the sum behind those bests, C76). Ranked by points, then
--   play time compared in 0.1 s (the same comparison the bests use, migration 021); equal on both is the
--   same place. Only results above 0 points from completed, not excluded rounds count (C55, decision 11).
--   Boards carry nicknames only; a hidden player keeps their place with no name shown (decision 6).
--   Admin: hide or rename a nickname (never see a code), list flagged and rejected results, exclude a
--   result with a reason (the player's best at that level is then taken again from their other rounds).
--   Every admin action is written to an audit table: the admin's own account id, the action, the round or
--   player id it touched and what changed. Never a device, a code, a network key or an IP.
-- The API checks the admin's role before calling the admin functions (scope "league").
-- Requires migration 021.
DO $require$
BEGIN
    -- Catalog lookups, not to_regclass: the administrator applying this need not have USAGE on the owner's schema (Neon).
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'arcade_round' AND c.relname = 'league_bests') THEN
        RAISE EXCEPTION 'Run migration 021 before migration 022.';
    END IF;
END
$require$;

SET LOCAL ROLE arcade_round_owner;

ALTER TABLE arcade_round.players ADD COLUMN hidden boolean NOT NULL DEFAULT false;
ALTER TABLE arcade_round.league_rounds
    ADD COLUMN excluded_at timestamptz,
    ADD COLUMN excluded_reason text CHECK (excluded_reason IS NULL OR pg_catalog.char_length(excluded_reason) BETWEEN 5 AND 300),
    ADD CONSTRAINT league_rounds_excluded_check CHECK ((excluded_at IS NULL) = (excluded_reason IS NULL));
CREATE INDEX league_rounds_review_idx ON arcade_round.league_rounds (ended_at DESC) WHERE status IN ('completed', 'rejected');

CREATE TABLE arcade_round.league_admin_audit (
    audit_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    at timestamptz NOT NULL DEFAULT pg_catalog.now(),
    admin_ref text NOT NULL CHECK (pg_catalog.char_length(admin_ref) BETWEEN 1 AND 64),
    action text NOT NULL CHECK (action IN ('hide_player', 'show_player', 'rename_player', 'exclude_result')),
    player_id uuid,
    round_id uuid,
    detail jsonb NOT NULL DEFAULT '{}' CHECK (pg_catalog.octet_length(detail::text) <= 1024)
);
CREATE INDEX league_admin_audit_at_idx ON arcade_round.league_admin_audit (at DESC);
ALTER TABLE arcade_round.league_admin_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON arcade_round.league_admin_audit FROM PUBLIC;

-- The play-time comparison of C26/C75: whole tenths of a second (as commit_league_batch compares bests).
CREATE FUNCTION arcade_round.play_tenths(p_ms bigint) RETURNS bigint
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$ SELECT p_ms / 100 $$;

-- ── Public boards ───────────────────────────────────────────────────────────────────────────────

-- The Top p_limit of one game, at one level (p_level) or over all five (p_level NULL), and the requesting
-- device's own place (is_you) even when it is below the Top. No ids: place, nickname (NULL when
-- hidden), hidden, points, play time, is_you. p_device may be NULL (no player on this device).
CREATE FUNCTION arcade_round.league_board(p_game text, p_level text, p_device text, p_limit integer)
RETURNS TABLE (place bigint, nickname text, hidden boolean, points bigint, play_time_ms bigint, is_you boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_you uuid;
BEGIN
    IF p_game IS NULL OR p_game NOT IN ('robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake')
       OR (p_level IS NOT NULL AND p_level NOT IN ('trainee', 'engineer', 'expert', 'master', 'legend'))
       OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50
       OR (p_device IS NOT NULL AND NOT arcade_round.hex64_ok(p_device)) THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    IF p_device IS NOT NULL THEN v_you := arcade_round.player_of_device(p_device); END IF;
    RETURN QUERY
    WITH entries AS (
        SELECT b.player_id, pg_catalog.sum(b.points)::bigint AS points, pg_catalog.sum(b.play_time_ms)::bigint AS play_time_ms
          FROM arcade_round.league_bests AS b
         WHERE b.game = p_game AND (p_level IS NULL OR b.level = p_level) AND b.points > 0
         GROUP BY b.player_id
    ), ranked AS (
        SELECT e.*, pg_catalog.rank() OVER (ORDER BY e.points DESC, arcade_round.play_tenths(e.play_time_ms)) AS place
          FROM entries AS e
    )
    SELECT r.place, CASE WHEN p.hidden THEN NULL ELSE p.nickname END, p.hidden, r.points, r.play_time_ms, (r.player_id = v_you)
      FROM ranked AS r JOIN arcade_round.players AS p ON p.player_id = r.player_id
     WHERE r.place <= p_limit OR r.player_id = v_you
     ORDER BY r.place, p.nickname_key;
END
$$;

-- ── Admin (the API checks the admin's role first; p_admin is the admin's account id) ────────────

-- Players by nickname (or the newest), for hide and rename: never a device, a code or a network key.
CREATE FUNCTION arcade_round.league_admin_players(p_query text, p_limit integer)
RETURNS TABLE (player_id uuid, nickname text, hidden boolean, created_at timestamptz, results bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT p.player_id, p.nickname, p.hidden, p.created_at,
           (SELECT pg_catalog.count(*) FROM arcade_round.league_rounds AS l WHERE l.player_id = p.player_id AND l.status = 'completed')
      FROM arcade_round.players AS p
     WHERE p_query IS NULL OR p_query = '' OR p.nickname_key LIKE '%' || pg_catalog.replace(pg_catalog.replace(arcade_round.nickname_key(p_query), '%', ''), '_', '\_') || '%'
     ORDER BY p.created_at DESC
     LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100)
$$;

-- Results to review: flagged, rejected or excluded rounds (p_filter 'flagged' | 'rejected' | 'excluded'), or
-- every finished round ('all'), newest first.
CREATE FUNCTION arcade_round.league_admin_results(p_filter text, p_limit integer)
RETURNS TABLE (round_id uuid, nickname text, game text, level text, status text, points integer, play_time_ms integer,
               flags text[], reason text, ended_at timestamptz, excluded_at timestamptz, excluded_reason text, is_best boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF p_filter IS NULL OR p_filter NOT IN ('flagged', 'rejected', 'excluded', 'all') THEN PERFORM arcade_round.fail('bad_request'); END IF;
    RETURN QUERY
    SELECT l.round_id, p.nickname, l.game, l.level, l.status, l.points, l.play_time_ms, l.flags, l.reason, l.ended_at,
           l.excluded_at, l.excluded_reason,
           EXISTS (SELECT 1 FROM arcade_round.league_bests AS b WHERE b.round_id = l.round_id)
      FROM arcade_round.league_rounds AS l JOIN arcade_round.players AS p ON p.player_id = l.player_id
     WHERE l.status IN ('completed', 'rejected', 'no_result')
       AND CASE p_filter
             WHEN 'flagged' THEN pg_catalog.cardinality(l.flags) > 0 AND l.excluded_at IS NULL
             WHEN 'rejected' THEN l.status = 'rejected'
             WHEN 'excluded' THEN l.excluded_at IS NOT NULL
             ELSE true END
     ORDER BY l.ended_at DESC NULLS LAST
     LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
END
$$;

CREATE FUNCTION arcade_round.league_admin_set_hidden(p_admin text, p_player uuid, p_hidden boolean)
RETURNS TABLE (status text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s' AS $$
DECLARE
    v_was boolean;
BEGIN
    IF p_admin IS NULL OR pg_catalog.char_length(p_admin) NOT BETWEEN 1 AND 64 OR p_player IS NULL OR p_hidden IS NULL THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    SELECT p.hidden INTO v_was FROM arcade_round.players AS p WHERE p.player_id = p_player FOR UPDATE;
    IF NOT FOUND THEN status := 'player_not_found'; RETURN NEXT; RETURN; END IF;
    IF v_was IS DISTINCT FROM p_hidden THEN
        UPDATE arcade_round.players AS p SET hidden = p_hidden WHERE p.player_id = p_player;
        INSERT INTO arcade_round.league_admin_audit (admin_ref, action, player_id)
        VALUES (p_admin, CASE WHEN p_hidden THEN 'hide_player' ELSE 'show_player' END, p_player);
    END IF;
    status := 'done'; RETURN NEXT;
END
$$;

-- A new nickname under the same rules as joining (C37, reserved names, unique by nickname key).
CREATE FUNCTION arcade_round.league_admin_rename(p_admin text, p_player uuid, p_nickname text)
RETURNS TABLE (status text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s' AS $$
DECLARE
    v_old text;
BEGIN
    IF p_admin IS NULL OR pg_catalog.char_length(p_admin) NOT BETWEEN 1 AND 64 OR p_player IS NULL
       OR p_nickname IS NULL OR pg_catalog.char_length(p_nickname) > 64 THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    IF NOT arcade_round.nickname_ok(p_nickname) THEN status := 'nickname_invalid'; RETURN NEXT; RETURN; END IF;
    IF EXISTS (SELECT 1 FROM arcade_round.reserved_nicknames AS r WHERE r.nickname_key = arcade_round.nickname_key(p_nickname)) THEN
        status := 'nickname_taken'; RETURN NEXT; RETURN;
    END IF;
    SELECT p.nickname INTO v_old FROM arcade_round.players AS p WHERE p.player_id = p_player FOR UPDATE;
    IF NOT FOUND THEN status := 'player_not_found'; RETURN NEXT; RETURN; END IF;
    BEGIN
        UPDATE arcade_round.players AS p SET nickname = p_nickname, nickname_key = arcade_round.nickname_key(p_nickname) WHERE p.player_id = p_player;
    EXCEPTION WHEN unique_violation THEN
        status := 'nickname_taken'; RETURN NEXT; RETURN;
    END;
    INSERT INTO arcade_round.league_admin_audit (admin_ref, action, player_id, detail)
    VALUES (p_admin, 'rename_player', p_player, pg_catalog.jsonb_build_object('from', v_old, 'to', p_nickname));
    status := 'done'; RETURN NEXT;
END
$$;

-- Excludes a completed result (decision 11). The player's best at that game and level is taken again from
-- their other completed, not excluded rounds, by the C26 order (more points; then a shorter play time in
-- 0.1 s; then the earlier). The best row is locked first, so a result arriving at the same time is
-- compared with the new best.
CREATE FUNCTION arcade_round.league_admin_exclude(p_admin text, p_round uuid, p_reason text)
RETURNS TABLE (status text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s' AS $$
DECLARE
    v_round arcade_round.league_rounds%ROWTYPE;
    v_best record;
BEGIN
    IF p_admin IS NULL OR pg_catalog.char_length(p_admin) NOT BETWEEN 1 AND 64 OR p_round IS NULL THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    IF p_reason IS NULL OR pg_catalog.char_length(pg_catalog.btrim(p_reason)) NOT BETWEEN 5 AND 300 THEN
        status := 'reason_required'; RETURN NEXT; RETURN;
    END IF;
    SELECT * INTO v_round FROM arcade_round.league_rounds AS l WHERE l.round_id = p_round;
    IF NOT FOUND THEN status := 'round_not_found'; RETURN NEXT; RETURN; END IF;
    PERFORM 1 FROM arcade_round.league_bests AS b
     WHERE b.player_id = v_round.player_id AND b.game = v_round.game AND b.level = v_round.level FOR UPDATE;
    SELECT * INTO v_round FROM arcade_round.league_rounds AS l WHERE l.round_id = p_round FOR UPDATE;
    IF v_round.excluded_at IS NOT NULL THEN status := 'already_excluded'; RETURN NEXT; RETURN; END IF;
    IF v_round.status <> 'completed' THEN status := 'not_completed'; RETURN NEXT; RETURN; END IF;

    UPDATE arcade_round.league_rounds AS l SET excluded_at = pg_catalog.now(), excluded_reason = pg_catalog.btrim(p_reason)
     WHERE l.round_id = p_round;
    SELECT l.round_id, l.points, l.play_time_ms, l.ended_at INTO v_best
      FROM arcade_round.league_rounds AS l
     WHERE l.player_id = v_round.player_id AND l.game = v_round.game AND l.level = v_round.level
       AND l.status = 'completed' AND l.excluded_at IS NULL
     ORDER BY l.points DESC, arcade_round.play_tenths(l.play_time_ms), l.ended_at
     LIMIT 1;
    IF v_best.round_id IS NULL THEN
        DELETE FROM arcade_round.league_bests AS b WHERE b.player_id = v_round.player_id AND b.game = v_round.game AND b.level = v_round.level;
    ELSE
        INSERT INTO arcade_round.league_bests AS b (player_id, game, level, points, play_time_ms, round_id, achieved_at)
        VALUES (v_round.player_id, v_round.game, v_round.level, v_best.points, v_best.play_time_ms, v_best.round_id, v_best.ended_at)
        ON CONFLICT (player_id, game, level) DO UPDATE
           SET points = EXCLUDED.points, play_time_ms = EXCLUDED.play_time_ms, round_id = EXCLUDED.round_id, achieved_at = EXCLUDED.achieved_at;
    END IF;
    INSERT INTO arcade_round.league_admin_audit (admin_ref, action, player_id, round_id, detail)
    VALUES (p_admin, 'exclude_result', v_round.player_id, p_round,
            pg_catalog.jsonb_build_object('reason', pg_catalog.btrim(p_reason), 'game', v_round.game, 'level', v_round.level, 'points', v_round.points));
    status := 'done'; RETURN NEXT;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'storage_busy';
END
$$;

-- The latest admin actions, with the player's current nickname (never an id beyond the round's).
CREATE FUNCTION arcade_round.league_admin_audit_list(p_limit integer)
RETURNS TABLE (at timestamptz, admin_ref text, action text, nickname text, round_id uuid, detail jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT a.at, a.admin_ref, a.action, p.nickname, a.round_id, a.detail
      FROM arcade_round.league_admin_audit AS a LEFT JOIN arcade_round.players AS p ON p.player_id = a.player_id
     ORDER BY a.at DESC, a.audit_id DESC
     LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200)
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA arcade_round FROM PUBLIC;

DO $runtime_access$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'robotactic_app') THEN
        GRANT EXECUTE ON FUNCTION
            arcade_round.league_board(text, text, text, integer),
            arcade_round.league_admin_players(text, integer),
            arcade_round.league_admin_results(text, integer),
            arcade_round.league_admin_set_hidden(text, uuid, boolean),
            arcade_round.league_admin_rename(text, uuid, text),
            arcade_round.league_admin_exclude(text, uuid, text),
            arcade_round.league_admin_audit_list(integer)
        TO robotactic_app;
    END IF;
END
$runtime_access$;

RESET ROLE;
