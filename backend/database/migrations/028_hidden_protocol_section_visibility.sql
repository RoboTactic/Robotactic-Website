-- Hidden Protocol as its own website section (Dashboard → website section visibility), independent of Games.
-- Seeded visible, so applying this changes nothing; no other section or game state is touched.
--   It controls discovery of the footer Easter egg only: the footer entry is shown while this section is visible AND
--   Hacker Mode's own state (feature_visibility 'hidden-protocol', migration 024) is Public. Hiding it never hides
--   Games, and hiding Games never hides it. Super Admin only (scope "feature-visibility"); every change is written to
--   the append-only admin audit log by the existing section update (migration 027).
-- Requires migration 027.
DO $require$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.public_section_visibility WHERE section_key = 'games') THEN
        RAISE EXCEPTION 'Run migration 027 before migration 028.';
    END IF;
END
$require$;

ALTER TABLE public.public_section_visibility DROP CONSTRAINT IF EXISTS public_section_visibility_section_key_check;
ALTER TABLE public.public_section_visibility ADD CONSTRAINT public_section_visibility_section_key_check
    CHECK (section_key IN ('competitions', 'workshops', 'projects', 'announcements', 'about', 'team', 'timeline', 'sponsors', 'games', 'hidden_protocol'));

INSERT INTO public.public_section_visibility (section_key, is_visible) VALUES ('hidden_protocol', TRUE)
ON CONFLICT (section_key) DO NOTHING;
