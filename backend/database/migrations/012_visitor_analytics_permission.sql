ALTER TABLE public.admin_user_permissions
    DROP CONSTRAINT IF EXISTS admin_user_permissions_scope_check,
    ADD CONSTRAINT admin_user_permissions_scope_check
        CHECK (scope IN ('competitions', 'teams', 'workshops', 'speakers', 'projects', 'announcements', 'visitor-analytics'));
