-- League resets and their undo (owner requests of 2026-12-20), Super Admin only (checked by the API, scope league-reset).
--   league_admin_reset_player: one player's rounds, results and bests leave the League; the player, their nickname and
--     their Player Code stay, and today's attempts are given back. Published copies do not change (RD-5).
--   league_admin_reset: every player, round, result and daily copy leaves the League; the schedule, the limits, the
--     Circuit boards (used ones stay used) and both audit logs stay. The only path that removes a published copy.
--   league_admin_undo_reset: everything a reset took out is kept in league_reset_rows and comes back, next to what was
--     played since: nobody who joined or scored after the reset loses anything, and every best is worked out again.
--     Only the newest reset that still stands can be undone. An unfinished round does not come back (its sealed state
--     is not kept): it returns as 'replaced'.
--   All are refused from the closing copy on: those results are kept, and changed only by exclusion (F-2a).
-- Requires migration 029.
DO $require$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'arcade_round' AND c.relname = 'league_finalization') THEN
        RAISE EXCEPTION 'Run migration 029 before migration 030.';
    END IF;
END
$require$;

-- The general audit log gains the resets and their undo (the list of migration 029, plus three); their target is 'league_results'.
ALTER TABLE public.admin_audit_log DROP CONSTRAINT IF EXISTS admin_audit_log_action_check;
ALTER TABLE public.admin_audit_log ADD CONSTRAINT admin_audit_log_action_check CHECK (action IN (
    'visibility_changed',
    'admin_created', 'admin_deleted', 'admin_role_changed', 'admin_permission_granted', 'admin_permission_revoked',
    'admin_activated', 'admin_deactivated', 'admin_password_reset',
    'league_schedule_changed', 'league_result_excluded',
    'section_visibility_changed',
    'league_results_finalized',
    'league_player_reset', 'league_reset', 'league_reset_undone'));

SET LOCAL ROLE arcade_round_owner;

ALTER TABLE arcade_round.league_admin_audit DROP CONSTRAINT league_admin_audit_action_check;
ALTER TABLE arcade_round.league_admin_audit ADD CONSTRAINT league_admin_audit_action_check
    CHECK (action IN ('hide_player', 'show_player', 'rename_player', 'exclude_result', 'finalize_results', 'reset_player', 'reset_league', 'undo_reset'));

-- One row per reset, and the rows it took out (as JSON, by table), kept until the reset is undone.
CREATE TABLE arcade_round.league_resets (
    reset_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind text NOT NULL CHECK (kind IN ('player', 'league')),
    player_id uuid CHECK ((kind = 'player') = (player_id IS NOT NULL)),
    admin_ref text NOT NULL CHECK (pg_catalog.char_length(admin_ref) BETWEEN 1 AND 64),
    detail jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
    undone_at timestamptz,
    undone_by text CHECK (pg_catalog.char_length(undone_by) BETWEEN 1 AND 64),
    CHECK ((undone_at IS NULL) = (undone_by IS NULL))
);
CREATE TABLE arcade_round.league_reset_rows (
    reset_id bigint NOT NULL REFERENCES arcade_round.league_resets ON DELETE CASCADE,
    source text NOT NULL CHECK (source IN ('players', 'league_rounds', 'league_publications', 'league_daily_level', 'league_daily_game')),
    data jsonb NOT NULL
);
CREATE INDEX league_reset_rows_idx ON arcade_round.league_reset_rows (reset_id, source);
ALTER TABLE arcade_round.league_resets ENABLE ROW LEVEL SECURITY;
ALTER TABLE arcade_round.league_reset_rows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON arcade_round.league_resets, arcade_round.league_reset_rows FROM PUBLIC;

-- Works out every level best again from the completed, not excluded rounds (the choice of league_admin_exclude).
CREATE FUNCTION arcade_round.league_rebuild_bests() RETURNS void
LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
    DELETE FROM arcade_round.league_bests;
    INSERT INTO arcade_round.league_bests (player_id, game, level, points, play_time_ms, round_id, achieved_at)
    SELECT DISTINCT ON (l.player_id, l.game, l.level) l.player_id, l.game, l.level, l.points, l.play_time_ms, l.round_id, l.ended_at
      FROM arcade_round.league_rounds AS l
     WHERE l.status = 'completed' AND l.excluded_at IS NULL
     ORDER BY l.player_id, l.game, l.level, l.points DESC, arcade_round.play_tenths(l.play_time_ms), l.ended_at, l.round_id;
$$;

-- → status: done | player_not_found | results_closed; results: the completed results taken out.
CREATE FUNCTION arcade_round.league_admin_reset_player(p_admin text, p_player uuid)
RETURNS TABLE (status text, results bigint)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '5s' AS $$
DECLARE
    v_reset bigint;
BEGIN
    IF p_admin IS NULL OR pg_catalog.char_length(p_admin) NOT BETWEEN 1 AND 64 OR p_player IS NULL THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    -- Never while a copy is being taken or the results are being finalised.
    PERFORM pg_catalog.pg_advisory_xact_lock(7302302301);
    IF EXISTS (SELECT 1 FROM arcade_round.league_finalization) THEN status := 'results_closed'; RETURN NEXT; RETURN; END IF;
    IF NOT EXISTS (SELECT 1 FROM arcade_round.players AS p WHERE p.player_id = p_player) THEN
        status := 'player_not_found'; RETURN NEXT; RETURN;
    END IF;
    -- Waits for rounds being written, so none can leave a result behind.
    LOCK TABLE arcade_round.rounds, arcade_round.league_rounds, arcade_round.league_bests IN SHARE ROW EXCLUSIVE MODE;
    SELECT pg_catalog.count(*) INTO results FROM arcade_round.league_rounds AS l WHERE l.player_id = p_player AND l.status = 'completed';
    INSERT INTO arcade_round.league_resets (kind, player_id, admin_ref, detail)
    VALUES ('player', p_player, p_admin, pg_catalog.jsonb_build_object('results', results)) RETURNING reset_id INTO v_reset;
    INSERT INTO arcade_round.league_reset_rows (reset_id, source, data)
    SELECT v_reset, 'league_rounds', pg_catalog.to_jsonb(l) FROM arcade_round.league_rounds AS l WHERE l.player_id = p_player;

    DELETE FROM arcade_round.rounds AS r USING arcade_round.league_rounds AS l WHERE l.round_id = r.round_id AND l.player_id = p_player;
    PERFORM arcade_round.recount_usage();
    DELETE FROM arcade_round.league_bests AS b WHERE b.player_id = p_player;
    DELETE FROM arcade_round.league_rounds AS l WHERE l.player_id = p_player;
    INSERT INTO arcade_round.league_admin_audit (admin_ref, action, player_id, detail)
    VALUES (p_admin, 'reset_player', p_player, pg_catalog.jsonb_build_object('results', results));
    status := 'done'; RETURN NEXT;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'storage_busy';
END
$$;

-- → status: done | results_closed; what was taken out: players, completed results, daily copies.
CREATE FUNCTION arcade_round.league_admin_reset(p_admin text)
RETURNS TABLE (status text, players bigint, results bigint, copies bigint)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '5s' AS $$
DECLARE
    v_reset bigint;
BEGIN
    IF p_admin IS NULL OR pg_catalog.char_length(p_admin) NOT BETWEEN 1 AND 64 THEN PERFORM arcade_round.fail('bad_request'); END IF;
    PERFORM pg_catalog.pg_advisory_xact_lock(7302302301);
    IF EXISTS (SELECT 1 FROM arcade_round.league_finalization) THEN status := 'results_closed'; RETURN NEXT; RETURN; END IF;
    LOCK TABLE arcade_round.rounds, arcade_round.league_rounds, arcade_round.league_bests, arcade_round.players IN SHARE ROW EXCLUSIVE MODE;
    SELECT pg_catalog.count(*) INTO players FROM arcade_round.players;
    SELECT pg_catalog.count(*) INTO results FROM arcade_round.league_rounds AS l WHERE l.status = 'completed';
    SELECT pg_catalog.count(*) INTO copies FROM arcade_round.league_publications;
    INSERT INTO arcade_round.league_resets (kind, admin_ref, detail)
    VALUES ('league', p_admin, pg_catalog.jsonb_build_object('players', players, 'results', results, 'copies', copies)) RETURNING reset_id INTO v_reset;
    INSERT INTO arcade_round.league_reset_rows (reset_id, source, data)
    SELECT v_reset, 'players', pg_catalog.to_jsonb(p) FROM arcade_round.players AS p
    UNION ALL SELECT v_reset, 'league_rounds', pg_catalog.to_jsonb(l) FROM arcade_round.league_rounds AS l
    UNION ALL SELECT v_reset, 'league_publications', pg_catalog.to_jsonb(c) FROM arcade_round.league_publications AS c
    UNION ALL SELECT v_reset, 'league_daily_level', pg_catalog.to_jsonb(d) FROM arcade_round.league_daily_level AS d
    UNION ALL SELECT v_reset, 'league_daily_game', pg_catalog.to_jsonb(g) FROM arcade_round.league_daily_game AS g;

    DELETE FROM arcade_round.rounds AS r USING arcade_round.league_rounds AS l WHERE l.round_id = r.round_id;
    PERFORM arcade_round.recount_usage();
    DELETE FROM arcade_round.league_bests;
    DELETE FROM arcade_round.league_rounds;
    DELETE FROM arcade_round.players;

    -- The copies are immutable for everyone else: the guard is lifted only inside this transaction, whose table
    -- locks keep every other writer out, and is back before it commits.
    ALTER TABLE arcade_round.league_daily_level DISABLE TRIGGER league_daily_level_immutable;
    ALTER TABLE arcade_round.league_daily_game DISABLE TRIGGER league_daily_game_immutable;
    ALTER TABLE arcade_round.league_publications DISABLE TRIGGER league_publications_immutable;
    DELETE FROM arcade_round.league_daily_level;
    DELETE FROM arcade_round.league_daily_game;
    DELETE FROM arcade_round.league_publications;
    ALTER TABLE arcade_round.league_daily_level ENABLE TRIGGER league_daily_level_immutable;
    ALTER TABLE arcade_round.league_daily_game ENABLE TRIGGER league_daily_game_immutable;
    ALTER TABLE arcade_round.league_publications ENABLE TRIGGER league_publications_immutable;

    INSERT INTO arcade_round.league_admin_audit (admin_ref, action, detail)
    VALUES (p_admin, 'reset_league', pg_catalog.jsonb_build_object('players', players, 'results', results, 'copies', copies));
    status := 'done'; RETURN NEXT;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'storage_busy';
END
$$;

-- Undoes a reset. → status: done | reset_not_found | already_undone | newer_reset | player_not_found | results_closed;
-- what came back: players, completed results; renamed: players whose nickname someone took meanwhile.
--   A player of the League reset who joined again on the same device under the same nickname is the same person: they
--   keep the player they have now (and its newer Player Code) and get their old results added. Anyone else comes back
--   as they were; a nickname now in use gets a number after it, and a device that now has another player stays with
--   that player (the returning one signs in with their nickname and Player Code).
CREATE FUNCTION arcade_round.league_admin_undo_reset(p_admin text, p_reset bigint)
RETURNS TABLE (status text, players bigint, results bigint, renamed bigint)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '5s' AS $$
DECLARE
    v_reset arcade_round.league_resets%ROWTYPE;
    v_old arcade_round.players%ROWTYPE;
    v_now arcade_round.players%ROWTYPE;
    v_map jsonb := '{}';            -- archived player id → the player they are now, when it is another one
    v_name text;
    v_try integer;
BEGIN
    IF p_admin IS NULL OR pg_catalog.char_length(p_admin) NOT BETWEEN 1 AND 64 OR p_reset IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    PERFORM pg_catalog.pg_advisory_xact_lock(7302302301);
    IF EXISTS (SELECT 1 FROM arcade_round.league_finalization) THEN status := 'results_closed'; RETURN NEXT; RETURN; END IF;
    SELECT * INTO v_reset FROM arcade_round.league_resets AS r WHERE r.reset_id = p_reset FOR UPDATE;
    IF NOT FOUND THEN status := 'reset_not_found'; RETURN NEXT; RETURN; END IF;
    IF v_reset.undone_at IS NOT NULL THEN status := 'already_undone'; RETURN NEXT; RETURN; END IF;
    IF EXISTS (SELECT 1 FROM arcade_round.league_resets AS r WHERE r.reset_id > p_reset AND r.undone_at IS NULL) THEN
        status := 'newer_reset'; RETURN NEXT; RETURN;
    END IF;
    IF v_reset.kind = 'player' AND NOT EXISTS (SELECT 1 FROM arcade_round.players AS p WHERE p.player_id = v_reset.player_id) THEN
        status := 'player_not_found'; RETURN NEXT; RETURN;
    END IF;
    LOCK TABLE arcade_round.rounds, arcade_round.league_rounds, arcade_round.league_bests, arcade_round.players IN SHARE ROW EXCLUSIVE MODE;
    players := 0; renamed := 0;

    FOR v_old IN SELECT p.* FROM arcade_round.league_reset_rows AS a, pg_catalog.jsonb_populate_record(NULL::arcade_round.players, a.data) AS p
                  WHERE a.reset_id = p_reset AND a.source = 'players' ORDER BY p.created_at, p.player_id LOOP
        players := players + 1;
        SELECT * INTO v_now FROM arcade_round.players AS p WHERE p.device_hash = v_old.device_hash;
        IF FOUND AND v_now.nickname_key = v_old.nickname_key THEN
            v_map := v_map || pg_catalog.jsonb_build_object(v_old.player_id::text, v_now.player_id);
            UPDATE arcade_round.players AS p SET hidden = p.hidden OR v_old.hidden WHERE p.player_id = v_now.player_id;
            CONTINUE;
        ELSIF FOUND THEN
            v_old.device_hash := NULL;
        END IF;
        v_name := v_old.nickname; v_try := 1;
        WHILE EXISTS (SELECT 1 FROM arcade_round.players AS p WHERE p.nickname_key = arcade_round.nickname_key(v_name))
           OR (v_try > 1 AND EXISTS (SELECT 1 FROM arcade_round.reserved_nicknames AS n WHERE n.nickname_key = arcade_round.nickname_key(v_name)))
           OR (v_try > 1 AND EXISTS (SELECT 1 FROM arcade_round.league_reset_rows AS a WHERE a.reset_id = p_reset AND a.source = 'players'
                                        AND a.data ->> 'nickname_key' = arcade_round.nickname_key(v_name))) LOOP
            v_try := v_try + 1;
            v_name := pg_catalog.left(v_old.nickname, 15 - pg_catalog.char_length(v_try::text)) || '_' || v_try::text;
            -- Cutting a 16-character nickname can drop its only letter.
            IF NOT arcade_round.nickname_ok(v_name) THEN v_name := 'Player_' || v_try::text; END IF;
        END LOOP;
        IF v_try > 1 THEN
            renamed := renamed + 1;
            INSERT INTO arcade_round.league_admin_audit (admin_ref, action, player_id, detail)
            VALUES (p_admin, 'rename_player', v_old.player_id, pg_catalog.jsonb_build_object('from', v_old.nickname, 'to', v_name));
            v_old.nickname := v_name; v_old.nickname_key := arcade_round.nickname_key(v_name);
        END IF;
        INSERT INTO arcade_round.players SELECT v_old.*;
    END LOOP;

    INSERT INTO arcade_round.league_rounds
    SELECT l.* FROM arcade_round.league_reset_rows AS a,
           pg_catalog.jsonb_populate_record(NULL::arcade_round.league_rounds, a.data
               || pg_catalog.jsonb_build_object('player_id', COALESCE(v_map -> (a.data ->> 'player_id'), a.data -> 'player_id'))
               || CASE WHEN a.data ->> 'status' = 'open'
                       THEN pg_catalog.jsonb_build_object('status', 'replaced', 'reason', 'replaced', 'ended_at', v_reset.created_at) ELSE '{}' END) AS l
     WHERE a.reset_id = p_reset AND a.source = 'league_rounds';
    SELECT pg_catalog.count(*) INTO results FROM arcade_round.league_reset_rows AS a
     WHERE a.reset_id = p_reset AND a.source = 'league_rounds' AND a.data ->> 'status' = 'completed';
    PERFORM arcade_round.league_rebuild_bests();

    -- The daily copies, unless a copy of the same day was taken since: that one stays, and the old one stays here.
    INSERT INTO arcade_round.league_publications OVERRIDING SYSTEM VALUE
    SELECT c.* FROM arcade_round.league_reset_rows AS a, pg_catalog.jsonb_populate_record(NULL::arcade_round.league_publications, a.data) AS c
     WHERE a.reset_id = p_reset AND a.source = 'league_publications'
       AND NOT EXISTS (SELECT 1 FROM arcade_round.league_publications AS x WHERE x.riyadh_date = c.riyadh_date);
    INSERT INTO arcade_round.league_daily_level
    SELECT d.* FROM arcade_round.league_reset_rows AS a, pg_catalog.jsonb_populate_record(NULL::arcade_round.league_daily_level, a.data
               || pg_catalog.jsonb_build_object('player_id', COALESCE(v_map -> (a.data ->> 'player_id'), a.data -> 'player_id'))) AS d
     WHERE a.reset_id = p_reset AND a.source = 'league_daily_level' AND EXISTS (SELECT 1 FROM arcade_round.league_publications AS x WHERE x.pub_id = d.pub_id);
    INSERT INTO arcade_round.league_daily_game
    SELECT d.* FROM arcade_round.league_reset_rows AS a, pg_catalog.jsonb_populate_record(NULL::arcade_round.league_daily_game, a.data
               || pg_catalog.jsonb_build_object('player_id', COALESCE(v_map -> (a.data ->> 'player_id'), a.data -> 'player_id'))) AS d
     WHERE a.reset_id = p_reset AND a.source = 'league_daily_game' AND EXISTS (SELECT 1 FROM arcade_round.league_publications AS x WHERE x.pub_id = d.pub_id);

    DELETE FROM arcade_round.league_reset_rows AS a WHERE a.reset_id = p_reset
       AND (a.source IN ('players', 'league_rounds') OR EXISTS (SELECT 1 FROM arcade_round.league_publications AS x WHERE x.pub_id = (a.data ->> 'pub_id')::bigint));
    UPDATE arcade_round.league_resets AS r SET undone_at = pg_catalog.now(), undone_by = p_admin WHERE r.reset_id = p_reset;
    INSERT INTO arcade_round.league_admin_audit (admin_ref, action, player_id, detail)
    VALUES (p_admin, 'undo_reset', v_reset.player_id, pg_catalog.jsonb_build_object('reset', p_reset, 'players', players, 'results', results, 'renamed', renamed));
    status := 'done'; RETURN NEXT;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'storage_busy';
END
$$;

-- The latest resets for the Dashboard, newest first; can_undo: the newest one that still stands, before the closing copy.
CREATE FUNCTION arcade_round.league_admin_resets()
RETURNS TABLE (reset_id bigint, kind text, nickname text, admin_ref text, detail jsonb, created_at timestamptz, undone_at timestamptz, can_undo boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT r.reset_id, r.kind, p.nickname, r.admin_ref, r.detail, r.created_at, r.undone_at,
           r.undone_at IS NULL AND NOT EXISTS (SELECT 1 FROM arcade_round.league_finalization)
             AND NOT EXISTS (SELECT 1 FROM arcade_round.league_resets AS n WHERE n.reset_id > r.reset_id AND n.undone_at IS NULL)
      FROM arcade_round.league_resets AS r LEFT JOIN arcade_round.players AS p ON p.player_id = r.player_id
     ORDER BY r.reset_id DESC LIMIT 20
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA arcade_round FROM PUBLIC;

DO $runtime_access$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'robotactic_app') THEN
        GRANT EXECUTE ON FUNCTION arcade_round.league_admin_reset_player(text, uuid), arcade_round.league_admin_reset(text),
            arcade_round.league_admin_undo_reset(text, bigint), arcade_round.league_admin_resets() TO robotactic_app;
    END IF;
END
$runtime_access$;

RESET ROLE;
