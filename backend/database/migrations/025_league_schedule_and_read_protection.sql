-- G.2 decisions 3 and 7 and the competition schedule (owner approvals of 2026-12-13; v1.28).
--   Decision 7: index league_bests (round_id) for the admin results list and exclusion (no duplicate: IF NOT EXISTS).
--   Schedule: the competition window gains a daily publication time (minutes after 00:00 Riyadh; default 0, C66).
--     Copies are taken only when due: on or after that day's publication time, inside the window. A periodic
--     trigger asks every 5 minutes; a copy within 10 minutes of the due time is 'scheduled', later 'catch_up'
--     (stamped with its real time, RD-5); one copy per Riyadh date, never back-filled, never changed.
--   league_admin_set_schedule: the Dashboard's schedule change (Super Admin, checked by the API), under the
--     publication lock, so a change and a publication never interleave. A start cannot change once the
--     competition has started (C2); an end cannot change once it has passed (C42), nor move into the past.
--   The general audit log (migration 024) gains the schedule change and the League exclusion (decision 3).
-- Requires migrations 023 and 024.
DO $require$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'arcade_round' AND c.relname = 'league_publications')
       OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'admin_audit_log') THEN
        RAISE EXCEPTION 'Run migrations 023 and 024 before migration 025.';
    END IF;
END
$require$;

ALTER TABLE public.admin_audit_log DROP CONSTRAINT IF EXISTS admin_audit_log_action_check;
ALTER TABLE public.admin_audit_log ADD CONSTRAINT admin_audit_log_action_check CHECK (action IN (
    'visibility_changed',
    'admin_created', 'admin_deleted', 'admin_role_changed', 'admin_permission_granted', 'admin_permission_revoked',
    'admin_activated', 'admin_deactivated', 'admin_password_reset',
    'league_schedule_changed', 'league_result_excluded'));
ALTER TABLE public.admin_audit_log DROP CONSTRAINT IF EXISTS admin_audit_log_target_type_check;
ALTER TABLE public.admin_audit_log ADD CONSTRAINT admin_audit_log_target_type_check CHECK (target_type IN ('feature', 'admin_user', 'league_schedule', 'league_result'));

SET LOCAL ROLE arcade_round_owner;

CREATE INDEX IF NOT EXISTS league_bests_round_idx ON arcade_round.league_bests (round_id);

ALTER TABLE arcade_round.league_window
    ADD COLUMN IF NOT EXISTS publish_minute smallint NOT NULL DEFAULT 0 CHECK (publish_minute BETWEEN 0 AND 1439);

ALTER TABLE arcade_round.league_publications DROP CONSTRAINT IF EXISTS league_publications_source_check;
ALTER TABLE arcade_round.league_publications ADD CONSTRAINT league_publications_source_check
    CHECK (source IN ('midnight', 'scheduled', 'catch_up'));

-- Publication: as migration 023, but due at the configured time, and the stored source decided from the schedule.
CREATE OR REPLACE FUNCTION arcade_round.league_publish_at(p_source text, p_at timestamptz)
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

-- The schedule as stored (no row: not configured; the competition is closed).
CREATE FUNCTION arcade_round.league_admin_schedule()
RETURNS TABLE (starts_at timestamptz, ends_at timestamptz, publish_minute smallint, configured boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT w.starts_at, w.ends_at, w.publish_minute, w.id IS NOT NULL
      FROM (SELECT 1) AS one LEFT JOIN arcade_round.league_window AS w ON true
$$;

-- Sets the competition window and the daily publication time, at the database's own time. The API checks the
-- admin's role (Super Admin) first and writes the audit row in the same transaction. Returns the old values.
-- status: done | unchanged | bad_window (end not after start) | start_locked (the competition has started)
--         | end_locked (the end has passed, C42) | end_in_past
CREATE FUNCTION arcade_round.league_admin_set_schedule(p_starts timestamptz, p_ends timestamptz, p_publish_minute integer)
RETURNS TABLE (status text, old_starts timestamptz, old_ends timestamptz, old_publish_minute smallint)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '5s' AS $$
DECLARE
    v_old arcade_round.league_window%ROWTYPE;
    v_now timestamptz := pg_catalog.now();
    v_same_start boolean;
    v_same_end boolean;
BEGIN
    IF p_starts IS NULL OR p_ends IS NULL OR p_publish_minute IS NULL OR p_publish_minute NOT BETWEEN 0 AND 1439 THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    PERFORM pg_catalog.pg_advisory_xact_lock(7302302301);
    SELECT * INTO v_old FROM arcade_round.league_window FOR UPDATE;
    IF FOUND THEN old_starts := v_old.starts_at; old_ends := v_old.ends_at; old_publish_minute := v_old.publish_minute; END IF;
    IF p_ends <= p_starts THEN status := 'bad_window'; RETURN NEXT; RETURN; END IF;
    -- Compared to the millisecond, the precision a browser sends back: a value shown and returned unchanged is
    -- the same value, and is kept exactly as stored.
    v_same_start := FOUND AND pg_catalog.date_trunc('milliseconds', p_starts) = pg_catalog.date_trunc('milliseconds', v_old.starts_at);
    v_same_end := FOUND AND pg_catalog.date_trunc('milliseconds', p_ends) = pg_catalog.date_trunc('milliseconds', v_old.ends_at);
    IF v_same_start AND v_same_end AND p_publish_minute = v_old.publish_minute THEN
        status := 'unchanged'; RETURN NEXT; RETURN;
    END IF;
    IF FOUND AND NOT v_same_start AND v_now >= v_old.starts_at THEN status := 'start_locked'; RETURN NEXT; RETURN; END IF;
    IF FOUND AND NOT v_same_end AND v_now >= v_old.ends_at THEN status := 'end_locked'; RETURN NEXT; RETURN; END IF;
    IF NOT v_same_end AND p_ends <= v_now THEN status := 'end_in_past'; RETURN NEXT; RETURN; END IF;
    INSERT INTO arcade_round.league_window (id, starts_at, ends_at, publish_minute)
    VALUES (true, CASE WHEN v_same_start THEN v_old.starts_at ELSE p_starts END, CASE WHEN v_same_end THEN v_old.ends_at ELSE p_ends END, p_publish_minute)
    ON CONFLICT (id) DO UPDATE SET starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at, publish_minute = EXCLUDED.publish_minute;
    status := 'done'; RETURN NEXT;
END
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA arcade_round FROM PUBLIC;

DO $runtime_access$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'robotactic_app') THEN
        GRANT EXECUTE ON FUNCTION arcade_round.league_admin_schedule(), arcade_round.league_admin_set_schedule(timestamptz, timestamptz, integer)
        TO robotactic_app;
    END IF;
END
$runtime_access$;

RESET ROLE;
