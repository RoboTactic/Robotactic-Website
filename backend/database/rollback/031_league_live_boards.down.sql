-- ROLLBACK of migration 031 (live leaderboards). Prepared for review; NOT run by any build, deploy or migration runner.
-- Run it only as the database administrator, in one transaction. Safe at any time: it removes no data, and puts back the
-- two readers of migration 029 (the boards show the latest daily copy again).
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL ROLE arcade_round_owner;
DROP INDEX arcade_round.league_bests_board_idx;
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
RESET ROLE;
DELETE FROM public.schema_migrations WHERE name = '031_league_live_boards.sql';
COMMIT;
