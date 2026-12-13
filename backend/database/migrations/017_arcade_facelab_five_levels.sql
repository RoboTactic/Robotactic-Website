-- Face Lab: Master and Legend, the two levels after Expert (COMPETITIVE-LEAGUE-DESIGN.md C74; DECISION-LOG D29).
-- Master is 5 parts × 6 options and Legend 5 parts × 7 options, as FACELAB_LEVELS in the game and
-- backend/config/faceLab.js. Trainee, Engineer and Expert are unchanged.
-- A forward migration rather than an edit of 013, so a database that already ran 013 also gets the levels.
-- Requires migration 013 (and therefore the owner role from database/createArcadeFaceLabOwner.sql, D20).
DO $require_013$
BEGIN
    -- Catalog lookups, not to_regclass: the administrator applying this need not have USAGE on the owner's schema (Neon).
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'arcade_facelab_owner')
       OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'arcade' AND c.relname = 'facelab_rounds') THEN
        RAISE EXCEPTION 'Run migration 013 (and database/createArcadeFaceLabOwner.sql, D20) before migration 017.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint
                    WHERE conrelid = (SELECT c.oid FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
                                      WHERE n.nspname = 'arcade' AND c.relname = 'facelab_rounds') AND conname = 'facelab_rounds_level_check') THEN
        RAISE EXCEPTION 'Migration 017 expected the level check facelab_rounds_level_check from migration 013.';
    END IF;
END
$require_013$;

SET LOCAL ROLE arcade_facelab_owner;

-- Options per part, in part order. CREATE OR REPLACE keeps the function's owner and grants.
CREATE OR REPLACE FUNCTION arcade.facelab_option_counts(p_level text) RETURNS smallint[]
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE p_level
        WHEN 'trainee' THEN ARRAY[3, 3, 3]::smallint[]
        WHEN 'engineer' THEN ARRAY[4, 4, 4, 4]::smallint[]
        WHEN 'expert' THEN ARRAY[5, 5, 5, 5, 5]::smallint[]
        WHEN 'master' THEN ARRAY[6, 6, 6, 6, 6]::smallint[]
        WHEN 'legend' THEN ARRAY[7, 7, 7, 7, 7]::smallint[]
    END
$$;

ALTER TABLE arcade.facelab_rounds DROP CONSTRAINT facelab_rounds_level_check;
ALTER TABLE arcade.facelab_rounds ADD CONSTRAINT facelab_rounds_level_check
    CHECK (level IN ('trainee', 'engineer', 'expert', 'master', 'legend'));

RESET ROLE;
