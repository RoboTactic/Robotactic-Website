-- The player's card in the Arcade (owner request of 2026-12-20): this device's player's own nickname, best place, today's
-- rounds and best per game, days in a row and perfect rounds (the badges). Read only; never another player's.
-- Excluded results (migration 022) count for nothing here. After the closing copy the place is that copy's, as on the boards.
-- Requires migration 031.
DO $require$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'arcade_round' AND c.relname = 'league_bests_board_idx') THEN
        RAISE EXCEPTION 'Run migration 031 before migration 032.';
    END IF;
END
$require$;

SET LOCAL ROLE arcade_round_owner;

-- No row: this device has no player. today: { game: { used, best } }. streak: days in a row with a finished round, up to
-- today or yesterday (today is not over yet); best_streak: the longest ever.
CREATE FUNCTION arcade_round.league_player_summary(p_device text, p_now timestamptz)
RETURNS TABLE (nickname text, best_place bigint, best_game text, best_level text, today jsonb, streak integer, best_streak integer, perfect_rounds integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_player uuid;
    v_day date;
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) OR p_now IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    v_player := arcade_round.player_of_device(p_device);
    IF v_player IS NULL THEN RETURN; END IF;
    v_day := arcade_round.pool_day(p_now);
    SELECT p.nickname INTO nickname FROM arcade_round.players AS p WHERE p.player_id = v_player;

    IF EXISTS (SELECT 1 FROM arcade_round.league_finalization) THEN
        SELECT d.place, d.game, d.level INTO best_place, best_game, best_level
          FROM arcade_round.league_daily_level AS d
         WHERE d.player_id = v_player AND d.pub_id = (SELECT max(p.pub_id) FROM arcade_round.league_publications AS p WHERE p.kind <> 'final')
         ORDER BY d.place, d.points DESC, d.game, d.level LIMIT 1;
    ELSE
        -- The boards' rule (migration 031): more points first, then less play time in tenths; equal on both, the same place.
        SELECT r.place, r.game, r.level INTO best_place, best_game, best_level
          FROM (SELECT b.game, b.level, b.points,
                       1 + (SELECT pg_catalog.count(*) FROM arcade_round.league_bests AS o
                             WHERE o.game = b.game AND o.level = b.level AND o.points >= b.points
                               AND (o.points > b.points OR arcade_round.play_tenths(o.play_time_ms) < arcade_round.play_tenths(b.play_time_ms))) AS place
                  FROM arcade_round.league_bests AS b WHERE b.player_id = v_player AND b.points > 0) AS r
         ORDER BY r.place, r.points DESC, r.game, r.level LIMIT 1;
    END IF;

    SELECT COALESCE(pg_catalog.jsonb_object_agg(g.game, pg_catalog.jsonb_build_object('used', g.used, 'best', g.best)), '{}') INTO today
      FROM (SELECT l.game, pg_catalog.count(*) AS used, max(l.points) FILTER (WHERE l.status = 'completed' AND l.excluded_at IS NULL) AS best
              FROM arcade_round.league_rounds AS l WHERE l.player_id = v_player AND l.competition_day = v_day GROUP BY l.game) AS g;

    SELECT COALESCE(max(s.days) FILTER (WHERE s.last_day >= v_day - 1), 0), COALESCE(max(s.days), 0) INTO streak, best_streak
      FROM (SELECT pg_catalog.count(*)::integer AS days, max(x.competition_day) AS last_day
              FROM (SELECT d.competition_day, d.competition_day - pg_catalog.row_number() OVER (ORDER BY d.competition_day)::integer AS run
                      FROM (SELECT DISTINCT l.competition_day FROM arcade_round.league_rounds AS l
                             WHERE l.player_id = v_player AND l.status = 'completed' AND l.excluded_at IS NULL) AS d) AS x
             GROUP BY x.run) AS s;

    SELECT pg_catalog.count(*)::integer INTO perfect_rounds FROM arcade_round.league_rounds AS l
     WHERE l.player_id = v_player AND l.status = 'completed' AND l.excluded_at IS NULL AND l.points = 1000;
    RETURN NEXT;
END
$$;

REVOKE ALL ON FUNCTION arcade_round.league_player_summary(text, timestamptz) FROM PUBLIC;

DO $runtime_access$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'robotactic_app') THEN
        GRANT EXECUTE ON FUNCTION arcade_round.league_player_summary(text, timestamptz) TO robotactic_app;
    END IF;
END
$runtime_access$;

RESET ROLE;
