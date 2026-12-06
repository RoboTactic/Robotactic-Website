-- Members of the Month and Department of the Month.
-- A recognition period covers one or more whole months (for example October–November 2026 as one
-- combined edition). Recognized members are references to existing team_committee_members rows;
-- no member record is created or copied while a period is a draft. When a period is published its
-- public content is frozen in `snapshot`, so the archive stays accurate if a member is later
-- renamed, moved to another department or removed.

CREATE TABLE IF NOT EXISTS recognition_periods (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    slug VARCHAR(40) NOT NULL UNIQUE CHECK (slug ~ '^[0-9]{4}-[0-9]{2}(-[0-9]{2}|-[0-9]{4}-[0-9]{2})?$'),
    period_start DATE NOT NULL CHECK (EXTRACT(DAY FROM period_start) = 1),
    period_end DATE NOT NULL,
    label_ar TEXT NOT NULL CHECK (char_length(BTRIM(label_ar)) BETWEEN 1 AND 100),
    label_en TEXT NOT NULL CHECK (char_length(BTRIM(label_en)) BETWEEN 1 AND 100),
    message_ar TEXT CHECK (message_ar IS NULL OR char_length(message_ar) BETWEEN 1 AND 1000),
    message_en TEXT CHECK (message_en IS NULL OR char_length(message_en) BETWEEN 1 AND 1000),
    -- Department of the Month: at most one per period (a single column), empty until chosen.
    featured_department_id INTEGER REFERENCES team_departments(id) ON DELETE SET NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
    published_at TIMESTAMPTZ,
    snapshot JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (period_end > period_start),
    CHECK (period_end = (date_trunc('month', period_end) + INTERVAL '1 month - 1 day')::date),
    CHECK ((status = 'published') = (snapshot IS NOT NULL AND published_at IS NOT NULL)),
    CHECK ((snapshot IS NULL) = (published_at IS NULL)),
    -- No two periods may cover the same month: prevents duplicates and overlaps.
    CONSTRAINT recognition_periods_no_overlap EXCLUDE USING gist (daterange(period_start, period_end, '[]') WITH &&)
);

CREATE TABLE IF NOT EXISTS recognition_period_members (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    period_id INTEGER NOT NULL REFERENCES recognition_periods(id) ON DELETE CASCADE,
    member_id INTEGER NOT NULL REFERENCES team_committee_members(id) ON DELETE CASCADE,
    department_id INTEGER NOT NULL REFERENCES team_departments(id) ON DELETE CASCADE,
    display_order INTEGER NOT NULL CHECK (display_order > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    -- A member is recognized at most once in a period.
    UNIQUE (period_id, member_id)
);

-- How many members each department recognizes per period. A department without a row uses the
-- default of two; Ambassadors recognizes one.
CREATE TABLE IF NOT EXISTS recognition_department_rules (
    department_id INTEGER PRIMARY KEY REFERENCES team_departments(id) ON DELETE CASCADE,
    member_slots SMALLINT NOT NULL CHECK (member_slots BETWEEN 1 AND 5)
);

INSERT INTO recognition_department_rules (department_id, member_slots)
SELECT id, 1 FROM team_departments
WHERE name_en ILIKE '%ambassador%' OR name_ar LIKE '%السفراء%'
ON CONFLICT (department_id) DO NOTHING;

CREATE INDEX IF NOT EXISTS recognition_period_members_period_idx ON recognition_period_members (period_id);
CREATE INDEX IF NOT EXISTS recognition_period_members_member_idx ON recognition_period_members (member_id);
CREATE INDEX IF NOT EXISTS recognition_periods_published_idx ON recognition_periods (period_start DESC) WHERE status = 'published';

-- Reads go through the backend only; keep Supabase Data API roles out.
ALTER TABLE recognition_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE recognition_period_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE recognition_department_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON recognition_periods, recognition_period_members, recognition_department_rules FROM PUBLIC;
DO $access$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON recognition_periods, recognition_period_members, recognition_department_rules FROM anon;
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON recognition_periods, recognition_period_members, recognition_department_rules FROM authenticated;
    END IF;
END
$access$;
