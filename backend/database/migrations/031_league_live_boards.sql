-- Live leaderboards (owner request of 2026-12-20; replaces the once-a-day boards of RD-5 and C63 while the competition runs).
--   Until the closing copy, the level boards and the player's own standing are ranked from the bests as they are now, by
--   the same rule as the copies (league_rank_levels, league_rank_games): a new best shows at once. Movement compares with
--   the latest daily copy. The daily copies are still taken, unchanged, as history.
--   From the closing copy on, nothing changes: the boards show it, and the official standing the official copy (F-2a).
-- Requires migration 029. Same signatures, so the grants stay.
DO $require$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'arcade_round' AND c.relname = 'league_finalization') THEN
        RAISE EXCEPTION 'Run migration 029 before migration 031.';
    END IF;
END
$require$;

SET LOCAL ROLE arcade_round_owner;

CREATE INDEX league_bests_board_idx ON arcade_round.league_bests (game, level, points DESC);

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
    IF NOT EXISTS (SELECT 1 FROM arcade_round.league_finalization) THEN
        RETURN QUERY
        SELECT r.place, CASE WHEN p.hidden THEN NULL ELSE p.nickname END, p.hidden, false, r.points, r.play_time_ms,
               CASE WHEN v_pub IS NULL THEN NULL WHEN d.place IS NULL THEN 'new' WHEN d.place > r.place THEN 'up'
                    WHEN d.place < r.place THEN 'down' ELSE 'same' END,
               (v_you IS NOT NULL AND r.player_id = v_you)
          FROM (SELECT b.player_id, b.points, b.play_time_ms,
                       pg_catalog.rank() OVER (ORDER BY b.points DESC, arcade_round.play_tenths(b.play_time_ms)) AS place
                  FROM arcade_round.league_bests AS b WHERE b.game = p_game AND b.level = p_level AND b.points > 0) AS r
          JOIN arcade_round.players AS p ON p.player_id = r.player_id
          LEFT JOIN arcade_round.league_daily_level AS d ON d.pub_id = v_pub AND d.game = p_game AND d.level = p_level AND d.player_id = r.player_id
         WHERE r.place <= 10 OR (v_you IS NOT NULL AND r.player_id = v_you)
         ORDER BY r.place, p.nickname_key, r.player_id;
        RETURN;
    END IF;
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
    v_prev bigint;
BEGIN
    IF p_game IS NULL OR p_game NOT IN ('robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake')
       OR (p_device IS NOT NULL AND NOT arcade_round.hex64_ok(p_device)) THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    IF p_device IS NOT NULL THEN v_you := arcade_round.player_of_device(p_device); END IF;
    IF v_you IS NULL THEN status := 'no_player'; RETURN NEXT; RETURN; END IF;
    SELECT p.pub_id INTO v_pub FROM arcade_round.league_publications AS p ORDER BY p.pub_id DESC LIMIT 1;
    IF NOT EXISTS (SELECT 1 FROM arcade_round.league_finalization) THEN
        SELECT r.place, r.total, r.ms, r.levels INTO place, total_points, play_time_ms, levels_played
          FROM (SELECT t.player_id, t.total, t.ms, t.levels, pg_catalog.rank() OVER (ORDER BY t.total DESC, arcade_round.play_tenths(t.ms)) AS place
                  FROM (SELECT b.player_id, pg_catalog.sum(b.points)::integer AS total, pg_catalog.sum(b.play_time_ms)::bigint AS ms,
                               pg_catalog.count(*)::smallint AS levels
                          FROM arcade_round.league_bests AS b WHERE b.game = p_game AND b.points > 0 GROUP BY b.player_id) AS t) AS r
         WHERE r.player_id = v_you;
        IF NOT FOUND THEN status := 'no_result'; RETURN NEXT; RETURN; END IF;
        SELECT g.place INTO v_prev FROM arcade_round.league_daily_game AS g WHERE g.pub_id = v_pub AND g.game = p_game AND g.player_id = v_you;
        status := 'ok';
        movement := CASE WHEN v_pub IS NULL THEN NULL WHEN v_prev IS NULL THEN 'new' WHEN v_prev > place THEN 'up' WHEN v_prev < place THEN 'down' ELSE 'same' END;
        RETURN NEXT; RETURN;
    END IF;
    SELECT * INTO v_row FROM arcade_round.league_daily_game AS g WHERE g.pub_id = v_pub AND g.game = p_game AND g.player_id = v_you;
    IF NOT FOUND THEN status := 'no_result'; RETURN NEXT; RETURN; END IF;
    status := 'ok';
    place := v_row.place; total_points := v_row.total_points; play_time_ms := v_row.play_time_ms; levels_played := v_row.levels_played;
    movement := CASE WHEN v_row.prev_place IS NULL THEN 'new' WHEN v_row.prev_place > v_row.place THEN 'up'
                     WHEN v_row.prev_place < v_row.place THEN 'down' ELSE 'same' END;
    RETURN NEXT;
END
$$;

RESET ROLE;
