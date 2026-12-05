-- Sponsors & Success Partners managed from the dashboard (Super Admin).
-- Extends the existing sponsors table; every existing row is kept:
--   name        -> name_ar (also copied to name_en, to be translated in the dashboard)
--   sponsor_type -> category ('partner' -> community_partner, 'sponsor' -> main_sponsor)
--   level       -> sponsorship_tier_ar (an optional label such as «راعٍ تقني»)
--   is_active   -> is_published
-- Logos become optional: the public page draws a name mark when a record has no logo.
-- is_demo marks fictional demo records so they are never presented as real partners.

ALTER TABLE public.sponsors RENAME COLUMN name TO name_ar;
ALTER TABLE public.sponsors RENAME COLUMN is_active TO is_published;

ALTER TABLE public.sponsors
    ADD COLUMN name_en TEXT,
    ADD COLUMN category VARCHAR(40),
    ADD COLUMN sponsorship_tier_ar TEXT,
    ADD COLUMN sponsorship_tier_en TEXT,
    ADD COLUMN is_featured BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN is_demo BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE public.sponsors SET
    name_en = name_ar,
    category = CASE sponsor_type WHEN 'partner' THEN 'community_partner' ELSE 'main_sponsor' END,
    sponsorship_tier_ar = NULLIF(btrim(level), '');

ALTER TABLE public.sponsors
    DROP CONSTRAINT IF EXISTS sponsors_type_check,
    DROP COLUMN sponsor_type,
    DROP COLUMN level,
    ALTER COLUMN name_en SET NOT NULL,
    ALTER COLUMN category SET NOT NULL,
    ALTER COLUMN logo_url DROP NOT NULL,
    ALTER COLUMN is_published SET DEFAULT FALSE,
    ADD CONSTRAINT sponsors_category_check CHECK (category IN (
        'strategic_partner', 'main_sponsor', 'platinum_sponsor', 'gold_sponsor',
        'silver_sponsor', 'bronze_sponsor', 'community_partner', 'supporting_entity'
    )),
    ADD CONSTRAINT sponsors_names_check CHECK (
        char_length(btrim(name_ar)) BETWEEN 1 AND 200 AND char_length(btrim(name_en)) BETWEEN 1 AND 200
    );

-- The public page reads published records by category and display order.
CREATE INDEX sponsors_published_order_idx ON public.sponsors (category, display_order, id) WHERE is_published;
