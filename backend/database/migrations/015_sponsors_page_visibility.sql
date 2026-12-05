-- Sponsors & Success Partners: a visibility switch for the whole public page.
-- The page stays hidden until a Super Admin turns it on from the dashboard, so it starts OFF.
-- This is separate from each sponsor record's own published/draft state (sponsors.is_published).
-- No sponsor record is touched.

ALTER TABLE public.public_section_visibility
    DROP CONSTRAINT IF EXISTS public_section_visibility_section_key_check;

ALTER TABLE public.public_section_visibility
    ADD CONSTRAINT public_section_visibility_section_key_check
    CHECK (section_key IN ('competitions', 'workshops', 'projects', 'announcements', 'about', 'team', 'timeline', 'sponsors'));

INSERT INTO public.public_section_visibility (section_key, is_visible)
VALUES ('sponsors', FALSE)
ON CONFLICT (section_key) DO NOTHING;
