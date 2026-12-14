-- League closing and official results (F-2a; docs/league-f2a-decisions.md D41–D49; COMPETITIVE-LEAGUE-DESIGN.md
-- C13, C14, C21, C22, C27, C28, C32, C38, C40, C63, §9; owner approval of 2026-12-14).
--   C14 (D41): a round opened before the end may finish during a 5-minute grace period; its result counts only if
--     it arrives before ends_at + 5 minutes (the server's clock), and the round is no longer valid from that
--     instant (load and commit refuse it: round_expired). Nothing opens at or after ends_at (unchanged).
--   Copies gain a kind (D44): 'daily' (every existing copy, unchanged), 'closing' and 'final'. Daily copies stay one
--     per Riyadh date; at most one closing and one final copy exist. Adding the column rewrites no row and fires no
--     trigger: the immutability triggers of migration 023 stay in force for every copy.
--   Closing (D43): at the first publication check at or after ends_at + 10 minutes (grace + drain), one provisional
--     copy, taken after every result still being written has committed (SHARE lock on league_bests).
--   Official results (D43, D45–D48): league_admin_finalize, Super Admin (checked by the API, scope league-finalize),
--     bound to the expected closing copy, recomputes from league_bests in one transaction with its finalisation
--     record (who, when, input checksum, reconciliation against the closing copy) and a League audit row; the API
--     writes the general audit row in the same transaction. Finalising again returns the first record. Names in
--     the official copy are frozen (C38); C40 anonymisation is the only later change (league_final_anonymise).
--   After finalisation, exclusions are refused; nothing recomputes the official copy.
--   Every ranking (daily, closing, final, preview) comes from the same two functions: points, then play time in
--   whole tenths of a second, equal on both sharing the place (C26–C28, C75; unchanged from migration 023).
-- Requires migrations 026 and 027.
DO $require$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute AS a JOIN pg_catalog.pg_class AS c ON c.oid = a.attrelid
                     JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
                    WHERE n.nspname = 'arcade_round' AND c.relname = 'league_window' AND a.attname = 'publish_minute' AND NOT a.attisdropped)
       OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conname = 'league_window_publish_step_check')
       OR NOT EXISTS (SELECT 1 FROM public.public_section_visibility WHERE section_key = 'games') THEN
        RAISE EXCEPTION 'Run migrations 026 and 027 before migration 029.';
    END IF;
END
$require$;

-- The general audit log (migration 024) gains the official finalisation (the lists of migration 027, plus one).
ALTER TABLE public.admin_audit_log DROP CONSTRAINT IF EXISTS admin_audit_log_action_check;
ALTER TABLE public.admin_audit_log ADD CONSTRAINT admin_audit_log_action_check CHECK (action IN (
    'visibility_changed',
    'admin_created', 'admin_deleted', 'admin_role_changed', 'admin_permission_granted', 'admin_permission_revoked',
    'admin_activated', 'admin_deactivated', 'admin_password_reset',
    'league_schedule_changed', 'league_result_excluded',
    'section_visibility_changed',
    'league_results_finalized'));
ALTER TABLE public.admin_audit_log DROP CONSTRAINT IF EXISTS admin_audit_log_target_type_check;
ALTER TABLE public.admin_audit_log ADD CONSTRAINT admin_audit_log_target_type_check
    CHECK (target_type IN ('feature', 'admin_user', 'league_schedule', 'league_result', 'section', 'league_results'));

SET LOCAL ROLE arcade_round_owner;

-- ── Copies: kind, uniqueness ────────────────────────────────────────────────────────────────────

ALTER TABLE arcade_round.league_publications
    ADD COLUMN kind text NOT NULL DEFAULT 'daily' CHECK (kind IN ('daily', 'closing', 'final'));
ALTER TABLE arcade_round.league_publications DROP CONSTRAINT league_publications_source_check;
ALTER TABLE arcade_round.league_publications ADD CONSTRAINT league_publications_source_check
    CHECK (source IN ('midnight', 'scheduled', 'catch_up', 'admin') AND ((kind = 'final') = (source = 'admin')));
-- One daily copy per Riyadh date (as before); the closing and the final copy have their own date and are unique.
ALTER TABLE arcade_round.league_publications DROP CONSTRAINT league_publications_riyadh_date_key;
CREATE UNIQUE INDEX league_publications_daily_date ON arcade_round.league_publications (riyadh_date) WHERE kind = 'daily';
CREATE UNIQUE INDEX league_publications_one_closing_final ON arcade_round.league_publications (kind) WHERE kind IN ('closing', 'final');

-- The League audit gains the official finalisation.
ALTER TABLE arcade_round.league_admin_audit DROP CONSTRAINT league_admin_audit_action_check;
ALTER TABLE arcade_round.league_admin_audit ADD CONSTRAINT league_admin_audit_action_check
    CHECK (action IN ('hide_player', 'show_player', 'rename_player', 'exclude_result', 'finalize_results'));

-- ── The finalisation record and the frozen names ────────────────────────────────────────────────

-- One row: created with the closing copy, completed once by the official finalisation, then never changed.
CREATE TABLE arcade_round.league_finalization (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    ends_at timestamptz NOT NULL,                     -- the competition end the closing copy was taken for
    closing_pub_id bigint NOT NULL UNIQUE REFERENCES arcade_round.league_publications ON DELETE RESTRICT,
    closed_at timestamptz NOT NULL,                   -- the closing copy's time (its published_at)
    recorded_at timestamptz NOT NULL DEFAULT pg_catalog.now(),   -- when the database wrote it (exclusions are counted from here)
    final_pub_id bigint UNIQUE REFERENCES arcade_round.league_publications ON DELETE RESTRICT,
    finalized_at timestamptz,
    finalized_by text CHECK (pg_catalog.char_length(finalized_by) BETWEEN 1 AND 64),   -- the admin account id
    inputs_checksum text CHECK (inputs_checksum ~ '^[0-9a-f]{64}$'),
    note text CHECK (pg_catalog.char_length(note) <= 500),
    reconciliation jsonb CHECK (pg_catalog.octet_length(reconciliation::text) <= 16384),
    CHECK ((final_pub_id IS NULL) = (finalized_at IS NULL) AND (finalized_at IS NULL) = (finalized_by IS NULL)
           AND (finalized_at IS NULL) = (inputs_checksum IS NULL) AND (finalized_at IS NULL) = (reconciliation IS NULL))
);

-- The official copy's names as they were at finalisation (C38): nickname and hidden state. Only C40 changes them.
CREATE TABLE arcade_round.league_final_names (
    pub_id bigint NOT NULL REFERENCES arcade_round.league_publications ON DELETE RESTRICT,
    player_id uuid NOT NULL,                          -- no foreign key to players (TQ-1): a deletion keeps the row
    nickname text CHECK (pg_catalog.char_length(nickname) BETWEEN 1 AND 32),
    hidden boolean NOT NULL,
    anonymised_at timestamptz,
    PRIMARY KEY (pub_id, player_id),
    CHECK ((anonymised_at IS NULL) = (nickname IS NOT NULL))
);

ALTER TABLE arcade_round.league_finalization ENABLE ROW LEVEL SECURITY;
ALTER TABLE arcade_round.league_final_names ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON arcade_round.league_finalization, arcade_round.league_final_names FROM PUBLIC;

-- The record is completed once (closing → official) and never changed or removed afterwards, by any role.
CREATE FUNCTION arcade_round.league_finalization_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND OLD.final_pub_id IS NULL AND NEW.final_pub_id IS NOT NULL
       AND NEW.id = OLD.id AND NEW.ends_at = OLD.ends_at AND NEW.closing_pub_id = OLD.closing_pub_id AND NEW.closed_at = OLD.closed_at
       AND NEW.recorded_at = OLD.recorded_at THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'finalization_immutable';
END
$$;
CREATE TRIGGER league_finalization_guard BEFORE UPDATE OR DELETE ON arcade_round.league_finalization
    FOR EACH ROW EXECUTE FUNCTION arcade_round.league_finalization_guard();
CREATE TRIGGER league_finalization_no_truncate BEFORE TRUNCATE ON arcade_round.league_finalization
    FOR EACH STATEMENT EXECUTE FUNCTION arcade_round.league_snapshot_immutable();

-- A frozen name changes only by C40 anonymisation (nickname removed, time recorded); nothing else, by any role.
CREATE FUNCTION arcade_round.league_final_names_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND OLD.anonymised_at IS NULL AND NEW.anonymised_at IS NOT NULL AND NEW.nickname IS NULL
       AND NEW.pub_id = OLD.pub_id AND NEW.player_id = OLD.player_id AND NEW.hidden = OLD.hidden THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'snapshot_immutable';
END
$$;
CREATE TRIGGER league_final_names_guard BEFORE UPDATE OR DELETE ON arcade_round.league_final_names
    FOR EACH ROW EXECUTE FUNCTION arcade_round.league_final_names_guard();
CREATE TRIGGER league_final_names_no_truncate BEFORE TRUNCATE ON arcade_round.league_final_names
    FOR EACH STATEMENT EXECUTE FUNCTION arcade_round.league_snapshot_immutable();

-- ── Internal helpers (never granted) ────────────────────────────────────────────────────────────

-- C14: the end of the grace period, ends_at + 5 minutes; NULL when there is no window.
CREATE FUNCTION arcade_round.league_grace_end() RETURNS timestamptz
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT w.ends_at + interval '5 minutes' FROM arcade_round.league_window AS w
$$;

-- The current ranking of every game and level (the per-level boards), exactly as migration 023 ranks them.
CREATE FUNCTION arcade_round.league_rank_levels()
RETURNS TABLE (game text, level text, player_id uuid, place bigint, points integer, play_time_ms integer)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT b.game, b.level, b.player_id,
           pg_catalog.rank() OVER (PARTITION BY b.game, b.level ORDER BY b.points DESC, arcade_round.play_tenths(b.play_time_ms)),
           b.points, b.play_time_ms
      FROM arcade_round.league_bests AS b
     WHERE b.points > 0
$$;

-- The current ranking of every game by its total (the sum of the five level bests above 0), as migration 023.
CREATE FUNCTION arcade_round.league_rank_games()
RETURNS TABLE (game text, player_id uuid, place bigint, total_points integer, play_time_ms bigint, levels_played smallint)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT t.game, t.player_id,
           pg_catalog.rank() OVER (PARTITION BY t.game ORDER BY t.total DESC, arcade_round.play_tenths(t.play_time_ms)),
           t.total, t.play_time_ms, t.levels
      FROM (SELECT b.game, b.player_id, pg_catalog.sum(b.points)::integer AS total,
                   pg_catalog.sum(b.play_time_ms)::bigint AS play_time_ms, pg_catalog.count(*)::smallint AS levels
              FROM arcade_round.league_bests AS b
             WHERE b.points > 0
             GROUP BY b.game, b.player_id) AS t
$$;

-- Takes one copy of the current rankings: its publication row, every level row and every game row, with the
-- previous place from the latest copy before it (movement). The caller holds the publication lock.
CREATE FUNCTION arcade_round.league_take_copy(p_day date, p_at timestamptz, p_source text, p_kind text) RETURNS bigint
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_prev bigint;
    v_pub bigint;
BEGIN
    SELECT p.pub_id INTO v_prev FROM arcade_round.league_publications AS p ORDER BY p.pub_id DESC LIMIT 1;
    INSERT INTO arcade_round.league_publications (riyadh_date, published_at, source, kind)
    VALUES (p_day, p_at, p_source, p_kind) RETURNING pub_id INTO v_pub;

    INSERT INTO arcade_round.league_daily_level (pub_id, game, level, player_id, place, points, play_time_ms, prev_place)
    -- The previous place by primary key, one lookup per row: never a join the planner could get wrong on a
    -- table whose statistics lag behind its daily growth.
    SELECT v_pub, r.game, r.level, r.player_id, r.place, r.points, r.play_time_ms,
           (SELECT prev.place FROM arcade_round.league_daily_level AS prev
             WHERE prev.pub_id = v_prev AND prev.game = r.game AND prev.level = r.level AND prev.player_id = r.player_id)
      FROM arcade_round.league_rank_levels() AS r;

    INSERT INTO arcade_round.league_daily_game (pub_id, game, player_id, place, total_points, play_time_ms, levels_played, prev_place)
    SELECT v_pub, r.game, r.player_id, r.place, r.total_points, r.play_time_ms, r.levels_played,
           (SELECT prev.place FROM arcade_round.league_daily_game AS prev
             WHERE prev.pub_id = v_prev AND prev.game = r.game AND prev.player_id = r.player_id)
      FROM arcade_round.league_rank_games() AS r;
    -- Fresh statistics for the next copy's previous-place lookups (as migration 023).
    ANALYZE arcade_round.league_daily_level;
    ANALYZE arcade_round.league_daily_game;
    RETURN v_pub;
END
$$;

-- The checksum of the official inputs: every level best above 0, in a fixed order (sha256, hex).
CREATE FUNCTION arcade_round.league_inputs_checksum() RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(COALESCE(pg_catalog.string_agg(
               pg_catalog.format('%s|%s|%s|%s|%s|%s', b.player_id, b.game, b.level, b.points, b.play_time_ms, b.round_id), ','
               ORDER BY b.player_id, b.game, b.level), ''), 'UTF8')), 'hex')
      FROM arcade_round.league_bests AS b
     WHERE b.points > 0
$$;

-- The differences between the closing copy and the rankings as they stand now (exclusions counted from p_since, the
-- time the database wrote the closing copy) (or as the official copy took
-- them): per game, the players whose game place or total changed, entered or left, and whether the podium
-- changed; per level board, the rows that differ. Counts and places only, for the review and the record.
CREATE FUNCTION arcade_round.league_reconciliation(p_closing bigint, p_since timestamptz) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    WITH closing_games AS (SELECT g.game, g.player_id, g.place, g.total_points FROM arcade_round.league_daily_game AS g WHERE g.pub_id = p_closing),
         now_games AS (SELECT r.game, r.player_id, r.place, r.total_points FROM arcade_round.league_rank_games() AS r),
         games AS (SELECT gm.game FROM pg_catalog.unnest(ARRAY['robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake']) AS gm(game)),
         per_game AS (
            SELECT gm.game,
                   (SELECT pg_catalog.count(*) FROM closing_games AS c WHERE c.game = gm.game) AS closing_players,
                   (SELECT pg_catalog.count(*) FROM now_games AS n WHERE n.game = gm.game) AS final_players,
                   (SELECT pg_catalog.count(*) FROM closing_games AS c JOIN now_games AS n USING (game, player_id)
                     WHERE c.game = gm.game AND (c.place <> n.place OR c.total_points <> n.total_points)) AS changed,
                   (SELECT pg_catalog.count(*) FROM closing_games AS c WHERE c.game = gm.game
                       AND NOT EXISTS (SELECT 1 FROM now_games AS n WHERE n.game = c.game AND n.player_id = c.player_id)) AS removed,
                   (SELECT pg_catalog.count(*) FROM now_games AS n WHERE n.game = gm.game
                       AND NOT EXISTS (SELECT 1 FROM closing_games AS c WHERE c.game = n.game AND c.player_id = n.player_id)) AS added,
                   (SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(c.place, c.total_points) ORDER BY c.place, c.total_points DESC), '[]'::jsonb)
                      FROM closing_games AS c WHERE c.game = gm.game AND c.place <= 3) AS closing_podium,
                   (SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(n.place, n.total_points) ORDER BY n.place, n.total_points DESC), '[]'::jsonb)
                      FROM now_games AS n WHERE n.game = gm.game AND n.place <= 3) AS final_podium,
                   (SELECT COALESCE(pg_catalog.array_agg(c.player_id ORDER BY c.place, c.player_id), '{}') FROM closing_games AS c WHERE c.game = gm.game AND c.place <= 3)
                     IS DISTINCT FROM
                   (SELECT COALESCE(pg_catalog.array_agg(n.player_id ORDER BY n.place, n.player_id), '{}') FROM now_games AS n WHERE n.game = gm.game AND n.place <= 3) AS podium_players_changed
              FROM games AS gm)
    SELECT pg_catalog.jsonb_build_object(
        'excludedSinceClosing', (SELECT pg_catalog.count(*) FROM arcade_round.league_rounds AS l WHERE l.excluded_at >= p_since),
        'levelRowsChanged', (SELECT pg_catalog.count(*) FROM (
            (SELECT d.game, d.level, d.player_id, d.place, d.points, d.play_time_ms FROM arcade_round.league_daily_level AS d WHERE d.pub_id = p_closing
             EXCEPT SELECT r.game, r.level, r.player_id, r.place, r.points, r.play_time_ms FROM arcade_round.league_rank_levels() AS r)
            UNION ALL
            (SELECT r.game, r.level, r.player_id, r.place, r.points, r.play_time_ms FROM arcade_round.league_rank_levels() AS r
             EXCEPT SELECT d.game, d.level, d.player_id, d.place, d.points, d.play_time_ms FROM arcade_round.league_daily_level AS d WHERE d.pub_id = p_closing)) AS diff),
        'games', (SELECT pg_catalog.jsonb_object_agg(pg.game, pg_catalog.jsonb_build_object(
                      'closingPlayers', pg.closing_players, 'finalPlayers', pg.final_players, 'changed', pg.changed,
                      'removed', pg.removed, 'added', pg.added, 'closingPodium', pg.closing_podium, 'finalPodium', pg.final_podium,
                      'podiumChanged', pg.podium_players_changed OR pg.closing_podium IS DISTINCT FROM pg.final_podium))
                    FROM per_game AS pg))
$$;

-- ── Publication: daily copies as before, and the closing copy ───────────────────────────────────

-- A new result column (kind) needs new functions: dropped and created again, with the same grant.
DROP FUNCTION arcade_round.league_publish(text);
DROP FUNCTION arcade_round.league_publish_at(text, timestamptz);

-- Takes the copy that is due at p_at, stamped p_at. Owner and tests only (never granted); the runtime role goes
-- through league_publish, which uses the database's own clock.
--   Before the end: the daily copy, exactly as migration 025 (due at the day's publication time, inside the
--     window; one per Riyadh date; scheduled within 10 minutes of the due time, else catch_up).
--   From the end: nothing until ends_at + 10 minutes (the C14 grace and a drain margin); then, once, the closing
--     copy, taken after every result still being written has committed (SHARE lock on league_bests), with the
--     finalisation record. Never a daily copy after the end, never a second closing copy.
CREATE FUNCTION arcade_round.league_publish_at(p_source text, p_at timestamptz)
RETURNS TABLE (riyadh_date date, published_at timestamptz, created boolean, snapshot_bytes bigint, kind text)
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp SET lock_timeout = '30s' AS $$
DECLARE
    v_day date;
    v_due timestamptz;
    v_window arcade_round.league_window%ROWTYPE;
    v_pub bigint;
    v_closing_due timestamptz;
BEGIN
    -- p_source names the trigger that asked; the stored source is decided here from the schedule alone.
    IF p_source IS NULL OR p_source NOT IN ('midnight', 'scheduled', 'catch_up') OR p_at IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    -- One publisher at a time, and never while the schedule is being changed or results are being finalised
    -- (league_admin_set_schedule and league_admin_finalize take the same lock).
    PERFORM pg_catalog.pg_advisory_xact_lock(7302302301);
    v_day := arcade_round.pool_day(p_at);
    riyadh_date := v_day;
    SELECT * INTO v_window FROM arcade_round.league_window;

    IF FOUND AND p_at >= v_window.ends_at THEN
        v_closing_due := v_window.ends_at + interval '10 minutes';
        IF p_at >= v_closing_due AND NOT EXISTS (SELECT 1 FROM arcade_round.league_finalization) THEN
            -- Waits for every result being written (C14 grace, §9.3): they hold ROW EXCLUSIVE on league_bests.
            LOCK TABLE arcade_round.league_bests IN SHARE MODE;
            v_pub := arcade_round.league_take_copy(v_day, p_at,
                CASE WHEN p_at < v_closing_due + interval '10 minutes' THEN 'scheduled' ELSE 'catch_up' END, 'closing');
            INSERT INTO arcade_round.league_finalization (ends_at, closing_pub_id, closed_at) VALUES (v_window.ends_at, v_pub, p_at);
            published_at := p_at; created := true; kind := 'closing';
            snapshot_bytes := arcade_round.league_snapshot_bytes();
            RETURN NEXT; RETURN;
        END IF;
        SELECT p.published_at, p.kind INTO published_at, kind FROM arcade_round.league_publications AS p
          JOIN arcade_round.league_finalization AS f ON f.closing_pub_id = p.pub_id;
        created := false;
        snapshot_bytes := arcade_round.league_snapshot_bytes();
        RETURN NEXT; RETURN;
    END IF;

    -- Today's copy is due at today's publication time (Riyadh; default 00:00, migration 025). Before it, nothing.
    IF FOUND THEN v_due := (v_day::timestamp AT TIME ZONE 'Asia/Riyadh') + pg_catalog.make_interval(mins => v_window.publish_minute); END IF;
    IF NOT FOUND OR p_at < v_due
       OR NOT (v_window.starts_at <= v_due AND v_due < v_window.ends_at
               AND v_window.starts_at <= p_at AND p_at < v_window.ends_at)
       OR EXISTS (SELECT 1 FROM arcade_round.league_publications AS p WHERE p.riyadh_date = v_day AND p.kind = 'daily') THEN
        published_at := (SELECT p.published_at FROM arcade_round.league_publications AS p WHERE p.riyadh_date = v_day AND p.kind = 'daily');
        created := false;
        kind := 'daily';
        snapshot_bytes := arcade_round.league_snapshot_bytes();
        RETURN NEXT; RETURN;
    END IF;
    -- 'scheduled' within 10 minutes of the due time (two periodic runs), else 'catch_up' (RD-5): always the real time.
    PERFORM arcade_round.league_take_copy(v_day, p_at, CASE WHEN p_at < v_due + interval '10 minutes' THEN 'scheduled' ELSE 'catch_up' END, 'daily');
    published_at := p_at;
    created := true;
    kind := 'daily';
    snapshot_bytes := arcade_round.league_snapshot_bytes();
    RETURN NEXT;
END
$$;

-- The scheduled publication, always at the database's own time (migration 023).
CREATE FUNCTION arcade_round.league_publish(p_source text)
RETURNS TABLE (riyadh_date date, published_at timestamptz, created boolean, snapshot_bytes bigint, kind text)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT * FROM arcade_round.league_publish_at(p_source, pg_catalog.now())
$$;

-- ── Reading the copies ──────────────────────────────────────────────────────────────────────────

-- The copy the per-level boards show (the latest that is not the official copy: open decision 1 keeps the level
-- boards on the closing copy after finalisation), where the competition stands now, and the results' state:
--   live | closing_pending (ended, no closing copy yet) | provisional (closing copy) | final (official results).
DROP FUNCTION arcade_round.league_publication_latest();
CREATE FUNCTION arcade_round.league_publication_latest()
RETURNS TABLE (riyadh_date date, published_at timestamptz, source text, window_state text, publish_minute smallint,
               kind text, results text, finalized_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT p.riyadh_date, p.published_at, p.source,
           CASE WHEN w.id IS NULL THEN 'closed'
                WHEN pg_catalog.now() < w.starts_at THEN 'upcoming'
                WHEN pg_catalog.now() < w.ends_at THEN 'open'
                ELSE 'ended' END,
           w.publish_minute,
           p.kind,
           CASE WHEN f.final_pub_id IS NOT NULL THEN 'final'
                WHEN f.closing_pub_id IS NOT NULL THEN 'provisional'
                WHEN w.id IS NOT NULL AND pg_catalog.now() >= w.ends_at THEN 'closing_pending'
                ELSE 'live' END,
           f.finalized_at
      FROM (SELECT 1) AS one
      LEFT JOIN LATERAL (SELECT * FROM arcade_round.league_publications AS x WHERE x.kind <> 'final' ORDER BY x.pub_id DESC LIMIT 1) AS p ON true
      LEFT JOIN arcade_round.league_window AS w ON true
      LEFT JOIN arcade_round.league_finalization AS f ON true
$$;

-- As migration 023, from the copy the level boards show (latest that is not the official copy, by creation order).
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
    SELECT p.pub_id INTO v_pub FROM arcade_round.league_publications AS p WHERE p.kind <> 'final' ORDER BY p.pub_id DESC LIMIT 1;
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

-- As migration 023, from the latest copy by creation order: after finalisation, the player's official place.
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
    SELECT p.pub_id INTO v_pub FROM arcade_round.league_publications AS p ORDER BY p.pub_id DESC LIMIT 1;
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

-- The official podium of one game (D45; §9.4 step 6): places 1–3 by game total, ties shared, empty places left
-- empty; frozen names (C38): NULL when hidden at finalisation, deleted after C40 or the player's deletion.
-- Nothing before finalisation. No ids.
CREATE FUNCTION arcade_round.league_final_podium(p_game text)
RETURNS TABLE (place bigint, nickname text, hidden boolean, deleted boolean, total_points integer, play_time_ms bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_final bigint;
BEGIN
    IF p_game IS NULL OR p_game NOT IN ('robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake') THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    SELECT f.final_pub_id INTO v_final FROM arcade_round.league_finalization AS f;
    IF v_final IS NULL THEN RETURN; END IF;
    RETURN QUERY
    SELECT g.place,
           CASE WHEN n.hidden OR n.anonymised_at IS NOT NULL OR p.player_id IS NULL THEN NULL ELSE n.nickname END,
           n.hidden AND n.anonymised_at IS NULL AND p.player_id IS NOT NULL,
           n.anonymised_at IS NOT NULL OR p.player_id IS NULL,
           g.total_points, g.play_time_ms
      FROM arcade_round.league_daily_game AS g
      JOIN arcade_round.league_final_names AS n ON n.pub_id = g.pub_id AND n.player_id = g.player_id
      LEFT JOIN arcade_round.players AS p ON p.player_id = g.player_id
     WHERE g.pub_id = v_final AND g.game = p_game AND g.place <= 3
     ORDER BY g.place, n.nickname NULLS LAST, g.player_id;
END
$$;

-- ── Review and official finalisation ────────────────────────────────────────────────────────────

-- Where closing and finalisation stand, for the Dashboard and the hourly reminder: the state, the times, the
-- record once final, and (while provisional) the review preview against the closing copy. Counts only.
CREATE FUNCTION arcade_round.league_finalization_status()
RETURNS TABLE (results text, ends_at timestamptz, grace_end timestamptz, closing_due_at timestamptz, closing_pub_id bigint,
               closed_at timestamptz, final_pub_id bigint, finalized_at timestamptz, finalized_by text, inputs_checksum text,
               note text, preview jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_window arcade_round.league_window%ROWTYPE;
    v_final arcade_round.league_finalization%ROWTYPE;
BEGIN
    SELECT * INTO v_window FROM arcade_round.league_window;
    IF FOUND THEN
        ends_at := v_window.ends_at; grace_end := v_window.ends_at + interval '5 minutes'; closing_due_at := v_window.ends_at + interval '10 minutes';
    END IF;
    SELECT * INTO v_final FROM arcade_round.league_finalization;
    IF FOUND THEN
        ends_at := v_final.ends_at; grace_end := v_final.ends_at + interval '5 minutes'; closing_due_at := v_final.ends_at + interval '10 minutes';
        closing_pub_id := v_final.closing_pub_id; closed_at := v_final.closed_at;
        final_pub_id := v_final.final_pub_id; finalized_at := v_final.finalized_at; finalized_by := v_final.finalized_by;
        inputs_checksum := v_final.inputs_checksum; note := v_final.note;
        IF v_final.final_pub_id IS NULL THEN
            results := 'provisional';
            preview := arcade_round.league_reconciliation(v_final.closing_pub_id, v_final.recorded_at);
        ELSE
            results := 'final';
            preview := v_final.reconciliation;
        END IF;
    ELSIF v_window.id IS NOT NULL AND pg_catalog.now() >= v_window.ends_at THEN
        results := 'closing_pending';
    ELSE
        results := 'live';
    END IF;
    RETURN NEXT;
END
$$;

-- The official finalisation (D43, D45–D48), by a Super Admin (the API checks scope league-finalize):
--   refused before the closing copy (not_closed) and when p_expected_closing is not the closing copy (stale);
--   a second call returns the first record (already_finalized) and writes nothing;
--   otherwise, in one transaction under the publication lock and after every result being written: the official
--   copy recomputed from league_bests, the frozen names, the checksum of the inputs, the reconciliation against
--   the closing copy, the record (who, when) and a League audit row. The API adds the general audit row.
CREATE FUNCTION arcade_round.league_admin_finalize(p_admin text, p_expected_closing bigint, p_note text)
RETURNS TABLE (status text, closing_pub_id bigint, final_pub_id bigint, finalized_at timestamptz, finalized_by text,
               inputs_checksum text, reconciliation jsonb)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '30s' AS $$
DECLARE
    v_final arcade_round.league_finalization%ROWTYPE;
    v_pub bigint;
    v_checksum text;
    v_reconciliation jsonb;
    v_note text := NULLIF(pg_catalog.btrim(p_note), '');
BEGIN
    IF p_admin IS NULL OR pg_catalog.char_length(p_admin) NOT BETWEEN 1 AND 64 OR p_expected_closing IS NULL
       OR (v_note IS NOT NULL AND pg_catalog.char_length(v_note) > 500) THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    PERFORM pg_catalog.pg_advisory_xact_lock(7302302301);
    SELECT * INTO v_final FROM arcade_round.league_finalization FOR UPDATE;
    IF NOT FOUND THEN status := 'not_closed'; RETURN NEXT; RETURN; END IF;
    closing_pub_id := v_final.closing_pub_id;
    IF p_expected_closing <> v_final.closing_pub_id THEN status := 'stale'; RETURN NEXT; RETURN; END IF;
    IF v_final.final_pub_id IS NOT NULL THEN
        status := 'already_finalized'; final_pub_id := v_final.final_pub_id; finalized_at := v_final.finalized_at;
        finalized_by := v_final.finalized_by; inputs_checksum := v_final.inputs_checksum; reconciliation := v_final.reconciliation;
        RETURN NEXT; RETURN;
    END IF;

    LOCK TABLE arcade_round.league_bests IN SHARE MODE;
    v_reconciliation := arcade_round.league_reconciliation(v_final.closing_pub_id, v_final.recorded_at);
    v_checksum := arcade_round.league_inputs_checksum();
    v_pub := arcade_round.league_take_copy(arcade_round.pool_day(pg_catalog.now()), pg_catalog.now(), 'admin', 'final');
    INSERT INTO arcade_round.league_final_names (pub_id, player_id, nickname, hidden)
    SELECT v_pub, p.player_id, p.nickname, p.hidden
      FROM (SELECT g.player_id FROM arcade_round.league_daily_game AS g WHERE g.pub_id = v_pub
            UNION SELECT l.player_id FROM arcade_round.league_daily_level AS l WHERE l.pub_id = v_pub) AS ids
      JOIN arcade_round.players AS p ON p.player_id = ids.player_id;
    UPDATE arcade_round.league_finalization AS f
       SET final_pub_id = v_pub, finalized_at = pg_catalog.now(), finalized_by = p_admin, inputs_checksum = v_checksum,
           note = v_note, reconciliation = v_reconciliation
     WHERE f.id;
    INSERT INTO arcade_round.league_admin_audit (admin_ref, action, detail)
    VALUES (p_admin, 'finalize_results', pg_catalog.jsonb_build_object('closingPublication', v_final.closing_pub_id,
            'finalPublication', v_pub, 'checksum', v_checksum));
    status := 'done'; final_pub_id := v_pub; finalized_at := pg_catalog.now(); finalized_by := p_admin;
    inputs_checksum := v_checksum; reconciliation := v_reconciliation;
    RETURN NEXT;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'storage_busy';
END
$$;

-- C40 after finalisation (operator procedure, never granted): a player's data deletion request replaces their
-- frozen name in the official copy with the neutral label; places and points stay. → rows changed.
CREATE FUNCTION arcade_round.league_final_anonymise(p_player uuid) RETURNS integer
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_count integer;
BEGIN
    IF p_player IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    UPDATE arcade_round.league_final_names AS n SET nickname = NULL, anonymised_at = pg_catalog.now()
     WHERE n.player_id = p_player AND n.anonymised_at IS NULL;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END
$$;

-- ── Rounds: the C14 grace period ────────────────────────────────────────────────────────────────

-- As migration 021, with the round's expiry reported no later than the end of the grace period (C14).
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
    -- C14: no round outlives the grace period (computed from the window, so a later change of the end applies too).
    expires_at := LEAST(expires_at, v_window.ends_at + interval '5 minutes');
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

-- As migration 021, with C14: an open round is no longer valid from the end of the grace period (round_expired),
-- and its reported expiry is never later than that instant.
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
    v_grace timestamptz;
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) OR p_round IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    v_player := arcade_round.player_of_device(p_device);
    SELECT * INTO v_league FROM arcade_round.league_rounds AS l WHERE l.round_id = p_round;
    IF v_player IS NULL OR NOT FOUND OR v_league.player_id <> v_player THEN PERFORM arcade_round.fail('round_not_found'); END IF;
    v_grace := arcade_round.league_grace_end();
    IF v_league.status = 'open' AND v_grace IS NOT NULL AND v_grace <= pg_catalog.clock_timestamp() THEN PERFORM arcade_round.fail('round_expired'); END IF;
    SELECT * INTO v_round FROM arcade_round.load_round(arcade_round.league_owner(v_player), p_round);
    game := v_round.game; level := v_round.level; n := v_round.n; key_version := v_round.key_version; log_hash := v_round.log_hash;
    state_enc := v_round.state_enc; done := v_round.done; result := v_round.result; round_expires_at := LEAST(v_round.expires_at, v_grace);
    league_status := v_league.status; issued_at := v_league.issued_at; started_at := v_league.started_at;
    last_contact_at := v_league.last_contact_at; paused_ms := v_league.paused_ms; paused_since := v_league.paused_since;
    min_rtt_ms := v_league.min_rtt_ms; shown_ms := v_league.shown_ms; mech_ms := v_league.mech_ms;
    points := v_league.points; play_time_ms := v_league.play_time_ms; reason := v_league.reason;
    RETURN NEXT;
END
$$;

-- As migration 021, with C14: no batch is applied from the end of the grace period by the database's clock
-- (round_expired), and a result counts only if the round was opened before the end and ended (the API's clock at
-- the request's arrival, C76) before the end of the grace period; otherwise it is no_result 'after_close'.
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
    v_grace timestamptz;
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
    -- C14: from the end of the grace period no round of the competition is valid any more.
    v_grace := arcade_round.league_grace_end();
    IF v_grace IS NOT NULL AND v_grace <= pg_catalog.clock_timestamp() THEN PERFORM arcade_round.fail('round_expired'); END IF;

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
        -- C13, C14: a round opened at or after the end, or ending at or after the end of the grace period, does not count.
        SELECT * INTO v_window FROM arcade_round.league_window;
        IF v_status = 'completed' AND (NOT FOUND OR v_league.issued_at >= v_window.ends_at
                                       OR v_ended >= v_window.ends_at + interval '5 minutes') THEN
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

-- As migration 021, with C14: a round whose open round is past the grace period is no longer listed as open.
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
           (SELECT pg_catalog.count(*)::integer FROM arcade_round.league_rounds AS l
             WHERE l.player_id = v_player AND l.game = g.game AND l.level = g.level AND l.competition_day = arcade_round.pool_day(p_now)),
           b.points, b.play_time_ms,
           (SELECT l.round_id FROM arcade_round.league_rounds AS l JOIN arcade_round.rounds AS r ON r.round_id = l.round_id
             WHERE l.player_id = v_player AND l.game = g.game AND l.level = g.level AND l.status = 'open'
               AND LEAST(r.expires_at, v_grace) > pg_catalog.now())
      FROM (SELECT gg, ll FROM pg_catalog.unnest(ARRAY['robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake']) AS gg,
                               pg_catalog.unnest(ARRAY['trainee', 'engineer', 'expert', 'master', 'legend']) AS ll) AS g(game, level)
      LEFT JOIN arcade_round.league_bests AS b ON b.player_id = v_player AND b.game = g.game AND b.level = g.level;
END
$$;

-- As migration 022, refused once the results are official (D48): nothing that feeds them may change.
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
    -- After the official results: refused. The finalisation row (once the closing copy exists) is locked first,
    -- whatever its state, so an exclusion and a finalisation never interleave: one waits for the other, and an
    -- exclusion that waited for a finalisation sees it and is refused.
    PERFORM 1 FROM arcade_round.league_finalization AS f FOR SHARE;
    IF EXISTS (SELECT 1 FROM arcade_round.league_finalization AS f WHERE f.final_pub_id IS NOT NULL) THEN
        status := 'finalized'; RETURN NEXT; RETURN;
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

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA arcade_round FROM PUBLIC;

DO $runtime_access$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'robotactic_app') THEN
        GRANT EXECUTE ON FUNCTION
            arcade_round.league_publish(text),
            arcade_round.league_publication_latest(),
            arcade_round.league_final_podium(text),
            arcade_round.league_finalization_status(),
            arcade_round.league_admin_finalize(text, bigint, text)
        TO robotactic_app;
    END IF;
END
$runtime_access$;

RESET ROLE;
