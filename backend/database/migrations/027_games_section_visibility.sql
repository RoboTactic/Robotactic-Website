-- Games as a website section (Dashboard → website section visibility), alongside Competitions, Workshops, Projects,
-- Announcements and About Us. Seeded visible, so applying this changes nothing.
--   It works with each game's own state (feature_visibility, migration 024; Public / Private Preview / Hidden):
--   a game is listed on the public website only while the Games section is visible AND the game is Public.
--   Hiding the section removes the Games navigation link, the /arcade home page and every game listing; it never
--   disables a game's direct URL. Super Admin only (scope "feature-visibility"). Hacker Mode keeps its own state.
--   Every section visibility change is now written to the append-only admin audit log (old and new value, who, when).
-- Requires migration 024.
DO $require$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'admin_audit_log') THEN
        RAISE EXCEPTION 'Run migration 024 before migration 027.';
    END IF;
END
$require$;

ALTER TABLE public.public_section_visibility DROP CONSTRAINT IF EXISTS public_section_visibility_section_key_check;
ALTER TABLE public.public_section_visibility ADD CONSTRAINT public_section_visibility_section_key_check
    CHECK (section_key IN ('competitions', 'workshops', 'projects', 'announcements', 'about', 'team', 'timeline', 'sponsors', 'games'));

INSERT INTO public.public_section_visibility (section_key, is_visible) VALUES ('games', TRUE)
ON CONFLICT (section_key) DO NOTHING;

ALTER TABLE public.admin_audit_log DROP CONSTRAINT IF EXISTS admin_audit_log_action_check;
ALTER TABLE public.admin_audit_log ADD CONSTRAINT admin_audit_log_action_check CHECK (action IN (
    'visibility_changed',
    'admin_created', 'admin_deleted', 'admin_role_changed', 'admin_permission_granted', 'admin_permission_revoked',
    'admin_activated', 'admin_deactivated', 'admin_password_reset',
    'league_schedule_changed', 'league_result_excluded',
    'section_visibility_changed'));
ALTER TABLE public.admin_audit_log DROP CONSTRAINT IF EXISTS admin_audit_log_target_type_check;
ALTER TABLE public.admin_audit_log ADD CONSTRAINT admin_audit_log_target_type_check
    CHECK (target_type IN ('feature', 'admin_user', 'league_schedule', 'league_result', 'section'));
