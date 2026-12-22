-- Game boards (owner request of 2026-12-22; replaces OD-1's per-level public boards and OD-2's private game total on the website).
--   The public leaderboard is one board per game, ranked by the game total: the sum of each player's best result at each
--   level, then total play time in tenths, exactly as league_rank_games and the official results rank it. Nicknames only.
--   The level boards' reader (league_published_board) stays, unchanged; the website no longer shows it.
--   The player's card (migration 032) gives the best place on a game board; best_level is the strongest level in that game.
-- Requires migration 032.
DO $require$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS f JOIN pg_catalog.pg_namespace AS n ON n.oid = f.pronamespace WHERE n.nspname = 'arcade_round' AND f.proname = 'league_player_summary') THEN
        RAISE EXCEPTION 'Run migration 032 before migration 033.';
    END IF;
END
$require$;

SET LOCAL ROLE arcade_round_owner;

-- One game, ranked by its total (the sum of each player's best result above 0 at each of the five levels), then by
-- total play time in tenths: places up to 10 (ties at 10th included) and this device's player's own row.
-- Live until the closing copy; then that copy (provisional), and once final the official copy with its frozen names.
CREATE FUNCTION arcade_round.league_published_game_board(p_game text, p_device text)
RETURNS TABLE (place bigint, nickname text, hidden boolean, deleted boolean, total_points integer, play_time_ms bigint,
               levels_played smallint, movement text, is_you boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_you uuid;
    v_pub bigint;
    v_final boolean;
BEGIN
    IF p_game IS NULL OR p_game NOT IN ('robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake')
       OR (p_device IS NOT NULL AND NOT arcade_round.hex64_ok(p_device)) THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    IF p_device IS NOT NULL THEN v_you := arcade_round.player_of_device(p_device); END IF;
    IF NOT EXISTS (SELECT 1 FROM arcade_round.league_finalization) THEN
        SELECT p.pub_id INTO v_pub FROM arcade_round.league_publications AS p ORDER BY p.pub_id DESC LIMIT 1;
        RETURN QUERY
        SELECT r.place, CASE WHEN p.hidden THEN NULL ELSE p.nickname END, p.hidden, false, r.total, r.ms, r.levels,
               CASE WHEN v_pub IS NULL THEN NULL WHEN d.place IS NULL THEN 'new' WHEN d.place > r.place THEN 'up'
                    WHEN d.place < r.place THEN 'down' ELSE 'same' END,
               (v_you IS NOT NULL AND r.player_id = v_you)
          FROM (SELECT t.player_id, t.total, t.ms, t.levels,
                       pg_catalog.rank() OVER (ORDER BY t.total DESC, arcade_round.play_tenths(t.ms)) AS place
                  FROM (SELECT b.player_id, pg_catalog.sum(b.points)::integer AS total, pg_catalog.sum(b.play_time_ms)::bigint AS ms,
                               pg_catalog.count(*)::smallint AS levels
                          FROM arcade_round.league_bests AS b WHERE b.game = p_game AND b.points > 0 GROUP BY b.player_id) AS t) AS r
          JOIN arcade_round.players AS p ON p.player_id = r.player_id
          LEFT JOIN arcade_round.league_daily_game AS d ON d.pub_id = v_pub AND d.game = p_game AND d.player_id = r.player_id
         WHERE r.place <= 10 OR (v_you IS NOT NULL AND r.player_id = v_you)
         ORDER BY r.place, p.nickname_key, r.player_id;
        RETURN;
    END IF;
    SELECT COALESCE(f.final_pub_id, f.closing_pub_id), f.final_pub_id IS NOT NULL INTO v_pub, v_final FROM arcade_round.league_finalization AS f;
    RETURN QUERY
    SELECT g.place,
           CASE WHEN v_final THEN CASE WHEN n.hidden OR n.anonymised_at IS NOT NULL OR p.player_id IS NULL THEN NULL ELSE n.nickname END
                WHEN p.hidden THEN NULL ELSE p.nickname END,
           CASE WHEN v_final THEN COALESCE(n.hidden AND n.anonymised_at IS NULL AND p.player_id IS NOT NULL, false) ELSE COALESCE(p.hidden, false) END,
           CASE WHEN v_final THEN COALESCE(n.anonymised_at IS NOT NULL OR p.player_id IS NULL, true) ELSE p.player_id IS NULL END,
           g.total_points, g.play_time_ms, g.levels_played,
           CASE WHEN g.prev_place IS NULL THEN 'new' WHEN g.prev_place > g.place THEN 'up'
                WHEN g.prev_place < g.place THEN 'down' ELSE 'same' END,
           (v_you IS NOT NULL AND g.player_id = v_you)
      FROM arcade_round.league_daily_game AS g
      LEFT JOIN arcade_round.league_final_names AS n ON n.pub_id = g.pub_id AND n.player_id = g.player_id
      LEFT JOIN arcade_round.players AS p ON p.player_id = g.player_id
     WHERE g.pub_id = v_pub AND g.game = p_game
       AND (g.place <= 10 OR (v_you IS NOT NULL AND g.player_id = v_you))
     ORDER BY g.place, CASE WHEN v_final THEN n.nickname ELSE p.nickname_key END NULLS LAST, g.player_id;
END
$$;

-- The player's card (migration 032), with the best place now a game board's. No row: this device has no player. today: { game: { used, best } }. streak: days in a row with a finished round, up to
-- today or yesterday (today is not over yet); best_streak: the longest ever.
CREATE OR REPLACE FUNCTION arcade_round.league_player_summary(p_device text, p_now timestamptz)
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

    -- The place on a game board (migration 033): the game total, by the boards' rule. best_level: the player's strongest
    -- level in that game (a website still on the level boards reads it as a level's name).
    IF EXISTS (SELECT 1 FROM arcade_round.league_finalization) THEN
        SELECT g.place, g.game INTO best_place, best_game
          FROM arcade_round.league_daily_game AS g
         WHERE g.player_id = v_player
           AND g.pub_id = (SELECT COALESCE(f.final_pub_id, f.closing_pub_id) FROM arcade_round.league_finalization AS f)
         ORDER BY g.place, g.total_points DESC, g.game LIMIT 1;
    ELSE
        SELECT r.place, r.game INTO best_place, best_game
          FROM arcade_round.league_rank_games() AS r
         WHERE r.player_id = v_player
         ORDER BY r.place, r.total_points DESC, r.game LIMIT 1;
    END IF;
    IF best_game IS NOT NULL THEN
        best_level := COALESCE((SELECT b.level FROM arcade_round.league_bests AS b
                                 WHERE b.player_id = v_player AND b.game = best_game AND b.points > 0
                                 ORDER BY b.points DESC, b.play_time_ms, b.level LIMIT 1), 'trainee');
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

REVOKE ALL ON FUNCTION arcade_round.league_published_game_board(text, text) FROM PUBLIC;

DO $runtime_access$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'robotactic_app') THEN
        GRANT EXECUTE ON FUNCTION arcade_round.league_published_game_board(text, text) TO robotactic_app;
    END IF;
END
$runtime_access$;

RESET ROLE;
