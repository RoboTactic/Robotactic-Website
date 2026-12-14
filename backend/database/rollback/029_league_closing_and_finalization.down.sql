-- ROLLBACK of migration 029 (League closing and official results, F-2a). Prepared for review; NOT run by any build,
-- deploy or migration runner. Run it only as the database administrator, in one transaction, and only while NO
-- closing or official copy exists: it refuses otherwise (then fix forward; never delete a published copy).
-- It restores every function, constraint and grant exactly as migrations 021–028 left them (the bodies below are
-- generated from those migrations, not rewritten), removes what 029 added, and forgets 029 in schema_migrations so
-- it can be applied again. Daily copies are untouched (the kind column is dropped without rewriting any row).
BEGIN;
SET LOCAL lock_timeout = '5s';

SET LOCAL ROLE arcade_round_owner;
DO $guard$
BEGIN
    IF EXISTS (SELECT 1 FROM arcade_round.league_publications WHERE kind <> 'daily') OR EXISTS (SELECT 1 FROM arcade_round.league_finalization) THEN
        RAISE EXCEPTION 'A closing or official copy exists: migration 029 must not be rolled back. Fix forward.';
    END IF;
END
$guard$;
RESET ROLE;

-- The general audit log: the lists of migration 027 (no row uses the finalisation action: there is no finalisation).
ALTER TABLE public.admin_audit_log DROP CONSTRAINT IF EXISTS admin_audit_log_action_check;
ALTER TABLE public.admin_audit_log ADD CONSTRAINT admin_audit_log_action_check CHECK (action IN (
    'visibility_changed',
    'admin_created', 'admin_deleted', 'admin_role_changed', 'admin_permission_granted', 'admin_permission_revoked',
    'admin_activated', 'admin_deactivated', 'admin_password_reset',
    'league_schedule_changed', 'league_result_excluded',
    'section_visibility_changed'));
ALTER TABLE public.admin_audit_log DROP CONSTRAINT IF EXISTS admin_audit_log_target_type_check;
ALTER TABLE public.admin_audit_log ADD CONSTRAINT admin_audit_log_target_type_check
    CHECK (target_type IN ('feature', 'admin_user', 'league_schedule', 'league_result', 'section'));

SET LOCAL ROLE arcade_round_owner;

-- Functions of 021–023 that 029 replaced, restored first (they no longer call the 029 helpers).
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
CREATE OR REPLACE FUNCTION arcade_round.load_league_round(p_device text, p_round uuid)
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
CREATE OR REPLACE FUNCTION arcade_round.commit_league_batch(p_device text, p_round uuid, p_expected_n integer, p_state bytea, p_log_hash bytea,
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
CREATE OR REPLACE FUNCTION arcade_round.league_status(p_device text, p_now timestamptz)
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
CREATE OR REPLACE FUNCTION arcade_round.league_admin_exclude(p_admin text, p_round uuid, p_reason text)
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
CREATE OR REPLACE FUNCTION arcade_round.league_published_board(p_game text, p_level text, p_device text)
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
CREATE OR REPLACE FUNCTION arcade_round.league_published_standing(p_game text, p_device text)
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

-- Publication: the functions of migrations 025 (league_publish_at), 023 (league_publish) and 026 (latest).
DROP FUNCTION arcade_round.league_publish(text);
DROP FUNCTION arcade_round.league_publish_at(text, timestamptz);
CREATE FUNCTION arcade_round.league_publish_at(p_source text, p_at timestamptz)
RETURNS TABLE (riyadh_date date, published_at timestamptz, created boolean, snapshot_bytes bigint)
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_day date;
    v_due timestamptz;
    v_window arcade_round.league_window%ROWTYPE;
    v_prev bigint;
    v_pub bigint;
BEGIN
    -- p_source names the trigger that asked; the stored source is decided here from the schedule alone.
    IF p_source IS NULL OR p_source NOT IN ('midnight', 'scheduled', 'catch_up') OR p_at IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    -- One publisher at a time, and never while the schedule is being changed (league_admin_set_schedule takes
    -- the same lock): a scheduled run, the hourly catch-up and a schedule change are strictly ordered.
    PERFORM pg_catalog.pg_advisory_xact_lock(7302302301);
    v_day := arcade_round.pool_day(p_at);
    riyadh_date := v_day;
    SELECT * INTO v_window FROM arcade_round.league_window;
    -- Today's copy is due at today's publication time (Riyadh; default 00:00, migration 025). Before it, nothing.
    IF FOUND THEN v_due := (v_day::timestamp AT TIME ZONE 'Asia/Riyadh') + pg_catalog.make_interval(mins => v_window.publish_minute); END IF;
    IF NOT FOUND OR p_at < v_due
       OR NOT (v_window.starts_at <= v_due AND v_due < v_window.ends_at
               AND v_window.starts_at <= p_at AND p_at < v_window.ends_at)
       OR EXISTS (SELECT 1 FROM arcade_round.league_publications AS p WHERE p.riyadh_date = v_day) THEN
        published_at := (SELECT p.published_at FROM arcade_round.league_publications AS p WHERE p.riyadh_date = v_day);
        created := false;
        snapshot_bytes := arcade_round.league_snapshot_bytes();
        RETURN NEXT; RETURN;
    END IF;
    SELECT p.pub_id INTO v_prev FROM arcade_round.league_publications AS p ORDER BY p.riyadh_date DESC LIMIT 1;
    -- 'scheduled' within 10 minutes of the due time (two periodic runs), else 'catch_up' (RD-5): always the real time.
    INSERT INTO arcade_round.league_publications (riyadh_date, published_at, source)
    VALUES (v_day, p_at, CASE WHEN p_at < v_due + interval '10 minutes' THEN 'scheduled' ELSE 'catch_up' END) RETURNING pub_id INTO v_pub;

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

CREATE FUNCTION arcade_round.league_publish(p_source text)
RETURNS TABLE (riyadh_date date, published_at timestamptz, created boolean, snapshot_bytes bigint)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT * FROM arcade_round.league_publish_at(p_source, pg_catalog.now())
$$;

DROP FUNCTION arcade_round.league_publication_latest();
CREATE FUNCTION arcade_round.league_publication_latest()
RETURNS TABLE (riyadh_date date, published_at timestamptz, source text, window_state text, publish_minute smallint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT p.riyadh_date, p.published_at, p.source,
           CASE WHEN w.id IS NULL THEN 'closed'
                WHEN pg_catalog.now() < w.starts_at THEN 'upcoming'
                WHEN pg_catalog.now() < w.ends_at THEN 'open'
                ELSE 'ended' END,
           w.publish_minute
      FROM (SELECT 1) AS one
      LEFT JOIN LATERAL (SELECT * FROM arcade_round.league_publications ORDER BY riyadh_date DESC LIMIT 1) AS p ON true
      LEFT JOIN arcade_round.league_window AS w ON true
$$;

-- What 029 added.
DROP FUNCTION arcade_round.league_admin_finalize(text, bigint, text);
DROP FUNCTION arcade_round.league_finalization_status();
DROP FUNCTION arcade_round.league_final_podium(text);
DROP FUNCTION arcade_round.league_final_anonymise(uuid);
DROP FUNCTION arcade_round.league_reconciliation(bigint, timestamptz);
DROP FUNCTION arcade_round.league_inputs_checksum();
DROP FUNCTION arcade_round.league_take_copy(date, timestamptz, text, text);
DROP FUNCTION arcade_round.league_rank_games();
DROP FUNCTION arcade_round.league_rank_levels();
DROP FUNCTION arcade_round.league_grace_end();
DROP TABLE arcade_round.league_final_names;
DROP TABLE arcade_round.league_finalization;
DROP FUNCTION arcade_round.league_final_names_guard();
DROP FUNCTION arcade_round.league_finalization_guard();

ALTER TABLE arcade_round.league_admin_audit DROP CONSTRAINT league_admin_audit_action_check;
ALTER TABLE arcade_round.league_admin_audit ADD CONSTRAINT league_admin_audit_action_check
    CHECK (action IN ('hide_player', 'show_player', 'rename_player', 'exclude_result'));

DROP INDEX arcade_round.league_publications_one_closing_final;
DROP INDEX arcade_round.league_publications_daily_date;
ALTER TABLE arcade_round.league_publications ADD CONSTRAINT league_publications_riyadh_date_key UNIQUE (riyadh_date);
ALTER TABLE arcade_round.league_publications DROP CONSTRAINT league_publications_source_check;
ALTER TABLE arcade_round.league_publications DROP COLUMN kind;
ALTER TABLE arcade_round.league_publications ADD CONSTRAINT league_publications_source_check
    CHECK (source IN ('midnight', 'scheduled', 'catch_up'));

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA arcade_round FROM PUBLIC;
DO $runtime_access$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'robotactic_app') THEN
        GRANT EXECUTE ON FUNCTION arcade_round.league_publish(text), arcade_round.league_publication_latest() TO robotactic_app;
    END IF;
END
$runtime_access$;
RESET ROLE;

DELETE FROM public.schema_migrations WHERE name = '029_league_closing_and_finalization.sql';
COMMIT;
