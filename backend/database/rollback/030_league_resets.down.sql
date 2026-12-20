-- ROLLBACK of migration 030 (League resets). Prepared for review; NOT run by any build, deploy or migration runner.
-- Run it only as the database administrator, in one transaction. It removes the functions and the (empty) archive, and restores the audit
-- lists of migration 029. It refuses once a reset was made: the audit rows are permanent and need the longer lists
-- (then only revoke EXECUTE on the functions from robotactic_app). The archive may hold the only copy of a reset's data.
BEGIN;
SET LOCAL lock_timeout = '5s';

SET LOCAL ROLE arcade_round_owner;
DO $guard$
BEGIN
    IF EXISTS (SELECT 1 FROM arcade_round.league_admin_audit WHERE action IN ('reset_player', 'reset_league', 'undo_reset')) OR EXISTS (SELECT 1 FROM arcade_round.league_resets) THEN
        RAISE EXCEPTION 'A League reset was made: migration 030 must not be rolled back. Fix forward.';
    END IF;
END
$guard$;
DROP FUNCTION arcade_round.league_admin_reset_player(text, uuid);
DROP FUNCTION arcade_round.league_admin_reset(text);
DROP FUNCTION arcade_round.league_admin_undo_reset(text, bigint);
DROP FUNCTION arcade_round.league_admin_resets();
DROP FUNCTION arcade_round.league_rebuild_bests();
DROP TABLE arcade_round.league_reset_rows;
DROP TABLE arcade_round.league_resets;
ALTER TABLE arcade_round.league_admin_audit DROP CONSTRAINT league_admin_audit_action_check;
ALTER TABLE arcade_round.league_admin_audit ADD CONSTRAINT league_admin_audit_action_check
    CHECK (action IN ('hide_player', 'show_player', 'rename_player', 'exclude_result', 'finalize_results'));
RESET ROLE;

ALTER TABLE public.admin_audit_log DROP CONSTRAINT IF EXISTS admin_audit_log_action_check;
ALTER TABLE public.admin_audit_log ADD CONSTRAINT admin_audit_log_action_check CHECK (action IN (
    'visibility_changed',
    'admin_created', 'admin_deleted', 'admin_role_changed', 'admin_permission_granted', 'admin_permission_revoked',
    'admin_activated', 'admin_deactivated', 'admin_password_reset',
    'league_schedule_changed', 'league_result_excluded',
    'section_visibility_changed',
    'league_results_finalized'));

DELETE FROM public.schema_migrations WHERE name = '030_league_resets.sql';
COMMIT;
