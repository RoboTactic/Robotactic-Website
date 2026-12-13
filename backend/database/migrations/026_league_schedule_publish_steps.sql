-- Competition schedule corrections (specification v1.29; owner decisions of 2026-12-13, DECISION-LOG D38-D40).
--   C66 (amended): the daily publication time is configurable in 5-minute steps (the Worker's publication check runs
--   every 5 minutes), so a saved time is always met by a check; default 00:00 Riyadh. Enforced here as well as in
--   the API. The end boundary (C41 amended: 00:00 Riyadh after the final day) needs no schema change: the window is
--   [starts_at, ends_at) as before, and the API sets ends_at to that instant.
-- Requires migration 025.
DO $require$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute AS a JOIN pg_catalog.pg_class AS c ON c.oid = a.attrelid
                     JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
                    WHERE n.nspname = 'arcade_round' AND c.relname = 'league_window' AND a.attname = 'publish_minute' AND NOT a.attisdropped) THEN
        RAISE EXCEPTION 'Run migration 025 before migration 026.';
    END IF;
END
$require$;

SET LOCAL ROLE arcade_round_owner;

ALTER TABLE arcade_round.league_window DROP CONSTRAINT IF EXISTS league_window_publish_step_check;
ALTER TABLE arcade_round.league_window ADD CONSTRAINT league_window_publish_step_check CHECK (publish_minute % 5 = 0);

-- As migration 025, refusing a publication time that is not in 5-minute steps.
CREATE OR REPLACE FUNCTION arcade_round.league_admin_set_schedule(p_starts timestamptz, p_ends timestamptz, p_publish_minute integer)
RETURNS TABLE (status text, old_starts timestamptz, old_ends timestamptz, old_publish_minute smallint)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '5s' AS $$
DECLARE
    v_old arcade_round.league_window%ROWTYPE;
    v_now timestamptz := pg_catalog.now();
    v_same_start boolean;
    v_same_end boolean;
BEGIN
    IF p_starts IS NULL OR p_ends IS NULL OR p_publish_minute IS NULL OR p_publish_minute NOT BETWEEN 0 AND 1439
       OR p_publish_minute % 5 <> 0 THEN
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


-- The latest copy and the competition's state, now with the configured publication time (minutes after 00:00
-- Riyadh), so the public pages show the real time instead of assuming midnight. A new result column needs a new
-- function: dropped and created again with the same signature and grant.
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

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA arcade_round FROM PUBLIC;

DO $runtime_access$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'robotactic_app') THEN
        GRANT EXECUTE ON FUNCTION arcade_round.league_admin_set_schedule(timestamptz, timestamptz, integer),
            arcade_round.league_publication_latest() TO robotactic_app;
    END IF;
END
$runtime_access$;

RESET ROLE;
