-- Undoes migration 032: the player's card. No data is stored by it, so nothing is lost.
BEGIN;
SET LOCAL ROLE arcade_round_owner;
DROP FUNCTION arcade_round.league_player_summary(text, timestamptz);
RESET ROLE;
DELETE FROM public.schema_migrations WHERE name = '032_league_player_summary.sql';
COMMIT;
