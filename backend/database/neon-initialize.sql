-- GENERATED REVIEW COPY: npm --prefix backend run db:neon:prepare
-- Requires explicit approval. This file is NOT run by build/deploy/CI.
-- Target: a completely empty Neon public schema and an absent robotactic_app role.
-- Creates schema, existing project migration defaults, the arcade schemas' non-login owner roles,
-- and a NOLOGIN runtime role. The runtime role exists before the migrations, so each migration's own
-- reviewed GRANT list (arcade functions, EXECUTE only) applies exactly as written.
-- No passwords, participant records, sample users, or destructive reset commands.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
DO $empty_neon_guard$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'neon_superuser') THEN
        RAISE EXCEPTION 'This proposal is for Neon only.';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f','S')) THEN
        RAISE EXCEPTION 'public is not empty. Stop and review existing data; do not reset it.';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='robotactic_app') THEN
        RAISE EXCEPTION 'robotactic_app already exists. Review instead of recreating it.';
    END IF;
END
$empty_neon_guard$;

-- Current project schema; Supabase Storage setup is conditional and skipped on Neon.


CREATE TABLE admin_users (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    full_name TEXT NOT NULL,

    email VARCHAR(255) UNIQUE,
    login_name VARCHAR(40) NOT NULL UNIQUE,

    phone VARCHAR(30),

    role_code VARCHAR(50) NOT NULL,

    password_hash TEXT NOT NULL,

    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT admin_users_role_check
        CHECK (
            role_code IN (
                'super_admin',
                'competition_manager',
                'workshop_manager',
                'team_member'
            )
        )
);

ALTER TABLE admin_users ADD CONSTRAINT admin_users_login_name_check CHECK (login_name ~ '^[a-zA-Z0-9._-]{3,40}$');
CREATE TABLE admin_user_permissions (
    user_id INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
    scope VARCHAR(30) NOT NULL CHECK (scope IN ('competitions', 'teams', 'workshops', 'projects', 'announcements', 'visitor-analytics')),
    PRIMARY KEY (user_id, scope)
);
ALTER TABLE admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_user_permissions ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON admin_users, admin_user_permissions FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON admin_users, admin_user_permissions FROM authenticated;
    END IF;
END $$;



CREATE TABLE site_settings (
    id SMALLINT PRIMARY KEY DEFAULT 1,

    event_start_at TIMESTAMPTZ NOT NULL,
    event_end_at TIMESTAMPTZ,

    event_location_ar TEXT,
    event_location_en TEXT,

    general_registration_url TEXT NOT NULL,

    official_email VARCHAR(255) NOT NULL,

    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT site_settings_single_row
        CHECK (id = 1),

    CONSTRAINT site_settings_dates_check
        CHECK (
            event_end_at IS NULL
            OR event_end_at > event_start_at
        )
);



CREATE TABLE announcements (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    title_ar TEXT NOT NULL,
    title_en TEXT NOT NULL,

    description_ar TEXT,
    description_en TEXT,

    image_url TEXT,

    link_url TEXT,

    start_at TIMESTAMPTZ,
    end_at TIMESTAMPTZ,

    status VARCHAR(30) NOT NULL DEFAULT 'draft',

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT announcements_status_check
        CHECK (
            status IN (
                'draft',
                'published',
                'in_review',
                'expired'
            )
        ),

    CONSTRAINT announcements_dates_check
        CHECK (
            start_at IS NULL
            OR end_at IS NULL
            OR end_at > start_at
        )
);




CREATE TABLE competitions (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,

    description_ar TEXT NOT NULL,
    description_en TEXT NOT NULL,

    category_code VARCHAR(30) NOT NULL DEFAULT 'other',

    requirements_ar TEXT,
    requirements_en TEXT,

    audience_type VARCHAR(50),

    team_size_min INTEGER,
    team_size_max INTEGER,

    max_teams INTEGER,

    start_at TIMESTAMPTZ,
    end_at TIMESTAMPTZ,

    registration_status VARCHAR(30) NOT NULL DEFAULT 'coming_soon',

    registration_url TEXT,

    image_url TEXT,

    status VARCHAR(30) NOT NULL DEFAULT 'draft',

    is_featured BOOLEAN NOT NULL DEFAULT FALSE,
    featured_order INTEGER,

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT competitions_category_check
        CHECK (
            category_code IN (
                'drones',
                'controller',
                'combat',
                'simulation',
                'sensing',
                'other'
            )
        ),

    CONSTRAINT competitions_registration_status_check
        CHECK (
            registration_status IN (
                'open',
                'closed',
                'coming_soon'
            )
        ),

    CONSTRAINT competitions_status_check
        CHECK (
            status IN (
                'draft',
                'published',
                'hidden'
            )
        ),

    CONSTRAINT competitions_team_size_min_check
        CHECK (
            team_size_min IS NULL
            OR team_size_min > 0
        ),

    CONSTRAINT competitions_team_size_max_check
        CHECK (
            team_size_max IS NULL
            OR team_size_max > 0
        ),

    CONSTRAINT competitions_team_size_range_check
        CHECK (
            team_size_min IS NULL
            OR team_size_max IS NULL
            OR team_size_max >= team_size_min
        ),

    CONSTRAINT competitions_max_teams_check
        CHECK (
            max_teams IS NULL
            OR max_teams > 0
        ),

    CONSTRAINT competitions_dates_check
        CHECK (
            start_at IS NULL
            OR end_at IS NULL
            OR end_at > start_at
        ),

    CONSTRAINT competitions_featured_order_check
        CHECK (
            featured_order IS NULL
            OR featured_order > 0
        )
);



CREATE TABLE competition_teams (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    competition_id INTEGER NOT NULL,

    team_name TEXT NOT NULL,

    team_leader_name TEXT NOT NULL,

    leader_email VARCHAR(255) NOT NULL,

    leader_phone VARCHAR(30) NOT NULL,

    member_names TEXT NOT NULL,

    registered_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT competition_teams_competition_fk
        FOREIGN KEY (competition_id)
        REFERENCES competitions(id)
        ON DELETE CASCADE
);

CREATE INDEX competition_teams_competition_id_idx
    ON competition_teams (competition_id);



CREATE TABLE workshops (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    title_ar TEXT NOT NULL,
    title_en TEXT NOT NULL,

    description_ar TEXT NOT NULL,
    description_en TEXT NOT NULL,

    presenter_name TEXT,

    image_url TEXT,

    start_at TIMESTAMPTZ NOT NULL,
    end_at TIMESTAMPTZ,

    capacity INTEGER,

    available_seats INTEGER,

    registration_status VARCHAR(30) NOT NULL DEFAULT 'coming_soon',

    registration_url TEXT,

    meeting_url TEXT,

    status VARCHAR(30) NOT NULL DEFAULT 'draft',

    is_featured BOOLEAN NOT NULL DEFAULT FALSE,
    featured_order INTEGER,

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT workshops_registration_status_check
        CHECK (
            registration_status IN (
                'open',
                'closed',
                'coming_soon'
            )
        ),

    CONSTRAINT workshops_status_check
        CHECK (
            status IN (
                'draft',
                'published',
                'hidden'
            )
        ),

    CONSTRAINT workshops_capacity_check
        CHECK (
            capacity IS NULL
            OR capacity >= 0
        ),

    CONSTRAINT workshops_available_seats_check
        CHECK (
            available_seats IS NULL
            OR available_seats >= 0
        ),

    CONSTRAINT workshops_available_capacity_check
        CHECK (
            capacity IS NULL
            OR available_seats IS NULL
            OR available_seats <= capacity
        ),

    CONSTRAINT workshops_dates_check
        CHECK (
            end_at IS NULL
            OR end_at > start_at
        ),

    CONSTRAINT workshops_featured_order_check
        CHECK (
            featured_order IS NULL
            OR featured_order > 0
        )
);



CREATE TABLE IF NOT EXISTS workshop_presenters (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    workshop_id INTEGER NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (btrim(name) <> ''),
    is_public BOOLEAN NOT NULL DEFAULT FALSE,
    display_order INTEGER NOT NULL CHECK (display_order > 0)
);
CREATE INDEX IF NOT EXISTS workshop_presenters_workshop_idx ON workshop_presenters (workshop_id);
ALTER TABLE workshop_presenters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON workshop_presenters FROM PUBLIC;
DO $access$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON workshop_presenters FROM anon;
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON workshop_presenters FROM authenticated;
    END IF;
END
$access$;

-- Historical contact records retained after speaker editing moved into workshops.
CREATE TABLE speakers (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    full_name VARCHAR(255) NOT NULL,
    phone VARCHAR(30) NOT NULL,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE workshop_speakers (
    workshop_id INTEGER NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
    speaker_id INTEGER NOT NULL REFERENCES speakers(id) ON DELETE CASCADE,
    is_public BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (workshop_id, speaker_id)
);

CREATE INDEX workshop_speakers_speaker_id_idx ON workshop_speakers (speaker_id);

-- Storage schema is present on Supabase projects. Other PostgreSQL installs
-- can omit the bucket and configure an equivalent image store separately.
DO $$
BEGIN
    IF to_regclass('storage.buckets') IS NOT NULL THEN
        INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
        VALUES ('robotactic-images', 'robotactic-images', TRUE, 5242880,
                ARRAY['image/jpeg', 'image/png', 'image/webp']::TEXT[])
        ON CONFLICT (id) DO NOTHING;
    END IF;
END $$;

ALTER TABLE speakers ENABLE ROW LEVEL SECURITY;
ALTER TABLE workshop_speakers ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON speakers, workshop_speakers FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON speakers, workshop_speakers FROM authenticated;
    END IF;
END $$;



CREATE TABLE project_categories (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,

    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);



CREATE TABLE projects (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,

    description_ar TEXT NOT NULL,
    description_en TEXT NOT NULL,

    project_type VARCHAR(30) NOT NULL,

    category_id INTEGER,

    image_url TEXT,

    team_name TEXT NOT NULL,

    team_leader_name TEXT,

    project_url TEXT,

    video_url TEXT,

    technologies TEXT,

    stage_ar TEXT,
    stage_en TEXT,

    status VARCHAR(30) NOT NULL DEFAULT 'draft',

    is_featured BOOLEAN NOT NULL DEFAULT FALSE,
    featured_order INTEGER,

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT projects_category_fk
        FOREIGN KEY (category_id)
        REFERENCES project_categories(id)
        ON DELETE SET NULL,

    CONSTRAINT projects_type_check
        CHECK (
            project_type IN (
                'defense',
                'invention'
            )
        ),

    CONSTRAINT projects_status_check
        CHECK (
            status IN (
                'draft',
                'published',
                'hidden'
            )
        ),

    CONSTRAINT projects_featured_order_check
        CHECK (
            featured_order IS NULL
            OR featured_order > 0
        )
);




CREATE TABLE project_members (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    project_id INTEGER NOT NULL,

    name TEXT NOT NULL,

    linkedin_url TEXT,
    x_url TEXT,

    display_order INTEGER,

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT project_members_project_fk
        FOREIGN KEY (project_id)
        REFERENCES projects(id)
        ON DELETE CASCADE,

    CONSTRAINT project_members_display_order_check
        CHECK (
            display_order IS NULL
            OR display_order > 0
        )
);



CREATE TABLE timeline_events (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    title_ar TEXT NOT NULL,
    title_en TEXT NOT NULL,

    description_ar TEXT,
    description_en TEXT,

    start_at TIMESTAMPTZ NOT NULL,
    end_at TIMESTAMPTZ NOT NULL,

    location_ar TEXT,
    location_en TEXT,

    status VARCHAR(30) NOT NULL DEFAULT 'published',

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT timeline_events_status_check
        CHECK (
            status IN (
                'draft',
                'published',
                'hidden'
            )
        ),

    CONSTRAINT timeline_events_dates_check
        CHECK (
            end_at > start_at
        )
);




CREATE TABLE sponsors (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    name TEXT NOT NULL,

    description_ar TEXT,
    description_en TEXT,

    logo_url TEXT NOT NULL,

    sponsor_type VARCHAR(30) NOT NULL,

    level VARCHAR(50),

    website_url TEXT,

    display_order INTEGER,

    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT sponsors_type_check
        CHECK (
            sponsor_type IN (
                'sponsor',
                'partner'
            )
        ),

    CONSTRAINT sponsors_display_order_check
        CHECK (
            display_order IS NULL
            OR display_order > 0
        )
);




CREATE TABLE faqs (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    question_ar TEXT NOT NULL,
    question_en TEXT NOT NULL,

    answer_ar TEXT NOT NULL,
    answer_en TEXT NOT NULL,

    display_order INTEGER,

    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT faqs_display_order_check
        CHECK (
            display_order IS NULL
            OR display_order > 0
        )
);




CREATE TABLE contact_messages (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    name TEXT NOT NULL,

    email VARCHAR(255) NOT NULL,

    subject TEXT NOT NULL,

    message TEXT NOT NULL,

    status VARCHAR(30) NOT NULL DEFAULT 'unread',

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT contact_messages_status_check
        CHECK (
            status IN (
                'unread',
                'read',
                'resolved'
            )
        )
);


-- Editable public content; same additive definitions as migration 005.
CREATE TABLE IF NOT EXISTS about_page (
    id SMALLINT PRIMARY KEY CHECK (id = 1),
    title_ar TEXT NOT NULL, title_en TEXT NOT NULL,
    subtitle_ar TEXT, subtitle_en TEXT,
    body_ar TEXT NOT NULL, body_en TEXT NOT NULL,
    values_ar JSONB NOT NULL DEFAULT '[]', values_en JSONB NOT NULL DEFAULT '[]',
    image_url TEXT, image_alt_ar TEXT, image_alt_en TEXT,
    status VARCHAR(30) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','hidden')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (jsonb_typeof(values_ar) = 'array' AND jsonb_typeof(values_en) = 'array'),
    CHECK (image_url IS NULL OR (NULLIF(BTRIM(image_alt_ar), '') IS NOT NULL AND NULLIF(BTRIM(image_alt_en), '') IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS event_team_members (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,
    role_ar TEXT NOT NULL,
    role_en TEXT NOT NULL,
    bio_ar TEXT,
    bio_en TEXT,
    image_url TEXT,
    public_email VARCHAR(255),
    contact_url TEXT,
    linkedin_url TEXT,
    x_url TEXT,
    display_order INTEGER NOT NULL DEFAULT 1 CHECK (display_order > 0),
    status VARCHAR(30) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'hidden')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO about_page (id,title_ar,title_en,subtitle_ar,subtitle_en,body_ar,body_en,values_ar,values_en,status) VALUES (1,'من نحن','About Us','تجربة متكاملة تجمع بين التنافس والتعلّم واستعراض الابتكارات في بيئة تفاعلية ملهمة.','A robotics event bringing competition, learning and innovation together.','يرتكز الملتقى على مسابقات الروبوتات التي تستهدف طلاب وطالبات المرحلتين الثانوية والجامعية، بهدف تنمية مهارات التصميم والبرمجة وحل المشكلات والعمل الجماعي والتفكير الاستراتيجي من خلال تحديات عملية تحاكي مواقف واقعية. ويصاحب الملتقى معرض للمشاريع والابتكارات ذات العلاقة بالقطاعات الدفاعية في المملكة.','RoboTactic brings together robotics competitions for secondary-school and university students, developing design, programming, problem-solving, teamwork and strategic thinking. The event also features a showcase of projects and innovations related to defense sectors in Saudi Arabia.','["الابتكار والإبداع", "التفكير الاستراتيجي", "التميّز والجودة", "الاحترافية", "التعاون والعمل الجماعي"]'::jsonb,'["Innovation and creativity","Strategic thinking","Excellence and quality","Professionalism","Collaboration and teamwork"]'::jsonb,'published') ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public_section_visibility (
    section_key VARCHAR(30) PRIMARY KEY
        CHECK (section_key IN ('competitions', 'workshops', 'projects', 'announcements', 'about', 'team', 'timeline')),
    is_visible BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO public_section_visibility (section_key)
VALUES ('competitions'), ('workshops'), ('projects'), ('announcements'), ('about'), ('team'), ('timeline')
ON CONFLICT (section_key) DO NOTHING;


CREATE TABLE public.schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP);

-- Runtime login remains disabled until reviewed and a password is set privately.
-- REVIEWED PROPOSAL ONLY. Run manually as the database administrator AFTER approval.
-- No password, data changes, administrative role grants, or automatic migration hook.
-- Existing role => fail; never silently modify an existing identity.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE ROLE robotactic_app
    NOLOGIN
    NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT
    PASSWORD NULL;

ALTER ROLE robotactic_app SET search_path = public, pg_temp;

-- PostgreSQL 16+ gives a CREATEROLE creator ADMIN on its new role, but no SET
-- permission by default. Let that administrator verify the new role using SET
-- ROLE. Direction is runtime -> administrator, NEVER administrator -> runtime.
-- The application receives no membership in the administrator or neon_superuser.
DO $creator_access$
BEGIN
    IF current_setting('server_version_num')::integer >= 160000
       AND NOT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) THEN
        EXECUTE format('GRANT robotactic_app TO %I WITH SET TRUE', current_user);
        EXECUTE format('GRANT robotactic_app TO %I WITH INHERIT FALSE', current_user);
    END IF;
END
$creator_access$;

-- Keep NOLOGIN while grants and effective permissions are reviewed.
-- Then, in psql over verified TLS, use these interactively AFTER approval:
--   SET password_encryption = 'scram-sha-256';
--   \password robotactic_app
--   ALTER ROLE robotactic_app LOGIN;
-- Never put the password in a SQL statement, connection CLI argument, or Git.


-- Migration: 001_workshop_speakers.sql
-- Additive migration. Existing workshop and participant records are preserved.
ALTER TABLE workshops ALTER COLUMN presenter_name DROP NOT NULL;

CREATE TABLE IF NOT EXISTS speakers (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    full_name VARCHAR(255) NOT NULL,
    phone VARCHAR(30) NOT NULL,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS workshop_speakers (
    workshop_id INTEGER NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
    speaker_id INTEGER NOT NULL REFERENCES speakers(id) ON DELETE CASCADE,
    is_public BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (workshop_id, speaker_id)
);

CREATE INDEX IF NOT EXISTS workshop_speakers_speaker_id_idx ON workshop_speakers (speaker_id);

INSERT INTO public.schema_migrations(name) VALUES ('001_workshop_speakers.sql');

-- Migration: 002_protect_workshop_contacts.sql
-- Prevent Supabase Data API roles from reading speaker contact details.
ALTER TABLE speakers ENABLE ROW LEVEL SECURITY;
ALTER TABLE workshop_speakers ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON speakers, workshop_speakers FROM anon;
        IF to_regclass('public.workshop_participants') IS NOT NULL THEN
            REVOKE ALL ON workshop_participants FROM anon;
        END IF;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON speakers, workshop_speakers FROM authenticated;
        IF to_regclass('public.workshop_participants') IS NOT NULL THEN
            REVOKE ALL ON workshop_participants FROM authenticated;
        END IF;
    END IF;
    IF to_regclass('public.workshop_participants') IS NOT NULL THEN
        ALTER TABLE workshop_participants ENABLE ROW LEVEL SECURITY;
    END IF;
END $$;

INSERT INTO public.schema_migrations(name) VALUES ('002_protect_workshop_contacts.sql');

-- Migration: 003_public_image_bucket.sql
-- Supabase Storage bucket for public event images. Uploads still require
-- the server-only service role key and the authenticated admin endpoint.
DO $$
BEGIN
    IF to_regclass('storage.buckets') IS NOT NULL THEN
        INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
        VALUES (
            'robotactic-images',
            'robotactic-images',
            TRUE,
            5242880,
            ARRAY['image/jpeg', 'image/png', 'image/webp']::TEXT[]
        )
        ON CONFLICT (id) DO NOTHING;
    END IF;
END $$;

INSERT INTO public.schema_migrations(name) VALUES ('003_public_image_bucket.sql');

-- Migration: 004_admin_account_permissions.sql
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS login_name VARCHAR(40);
UPDATE admin_users
SET login_name = REPLACE(role_code, '_', '-') || '-' || id
WHERE login_name IS NULL;
ALTER TABLE admin_users ALTER COLUMN login_name SET NOT NULL;
ALTER TABLE admin_users ALTER COLUMN email DROP NOT NULL;
ALTER TABLE admin_users DROP CONSTRAINT IF EXISTS admin_users_login_name_key;
ALTER TABLE admin_users ADD CONSTRAINT admin_users_login_name_key UNIQUE (login_name);
ALTER TABLE admin_users DROP CONSTRAINT IF EXISTS admin_users_login_name_check;
ALTER TABLE admin_users ADD CONSTRAINT admin_users_login_name_check CHECK (login_name ~ '^[a-zA-Z0-9._-]{3,40}$');
ALTER TABLE admin_users DROP CONSTRAINT IF EXISTS admin_users_role_check;
ALTER TABLE admin_users ADD CONSTRAINT admin_users_role_check CHECK (role_code IN ('super_admin', 'competition_manager', 'workshop_manager', 'team_member'));

CREATE TABLE IF NOT EXISTS admin_user_permissions (
    user_id INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
    scope VARCHAR(30) NOT NULL CHECK (scope IN ('competitions', 'teams', 'workshops', 'speakers', 'projects', 'announcements')),
    PRIMARY KEY (user_id, scope)
);

INSERT INTO admin_user_permissions (user_id, scope)
SELECT id, scope FROM admin_users
CROSS JOIN LATERAL unnest(CASE role_code
    WHEN 'competition_manager' THEN ARRAY['competitions', 'teams']
    WHEN 'workshop_manager' THEN ARRAY['workshops', 'speakers']
    ELSE ARRAY[]::TEXT[] END) AS scope
ON CONFLICT DO NOTHING;

ALTER TABLE admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_user_permissions ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON admin_users, admin_user_permissions FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON admin_users, admin_user_permissions FROM authenticated;
    END IF;
END $$;

INSERT INTO public.schema_migrations(name) VALUES ('004_admin_account_permissions.sql');

-- Migration: 005_about_team_content.sql
CREATE TABLE IF NOT EXISTS about_page (
    id SMALLINT PRIMARY KEY CHECK (id = 1),
    title_ar TEXT NOT NULL, title_en TEXT NOT NULL,
    subtitle_ar TEXT, subtitle_en TEXT,
    body_ar TEXT NOT NULL, body_en TEXT NOT NULL,
    values_ar JSONB NOT NULL DEFAULT '[]', values_en JSONB NOT NULL DEFAULT '[]',
    image_url TEXT, image_alt_ar TEXT, image_alt_en TEXT,
    status VARCHAR(30) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','hidden')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (jsonb_typeof(values_ar) = 'array' AND jsonb_typeof(values_en) = 'array'),
    CHECK (image_url IS NULL OR (NULLIF(BTRIM(image_alt_ar), '') IS NOT NULL AND NULLIF(BTRIM(image_alt_en), '') IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS event_team_members (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,
    role_ar TEXT NOT NULL,
    role_en TEXT NOT NULL,
    bio_ar TEXT,
    bio_en TEXT,
    image_url TEXT,
    public_email VARCHAR(255),
    contact_url TEXT,
    linkedin_url TEXT,
    x_url TEXT,
    display_order INTEGER NOT NULL DEFAULT 1 CHECK (display_order > 0),
    status VARCHAR(30) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'hidden')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO about_page (id,title_ar,title_en,subtitle_ar,subtitle_en,body_ar,body_en,values_ar,values_en,status) VALUES (1,'عن الملتقى','About RoboTactic','تجربة متكاملة تجمع بين التنافس والتعلّم واستعراض الابتكارات في بيئة تفاعلية ملهمة.','A robotics event bringing competition, learning and innovation together.','يرتكز الملتقى على مسابقات الروبوتات التي تستهدف طلاب وطالبات المرحلتين الثانوية والجامعية، بهدف تنمية مهارات التصميم والبرمجة وحل المشكلات والعمل الجماعي والتفكير الاستراتيجي من خلال تحديات عملية تحاكي مواقف واقعية. ويصاحب الملتقى معرض للمشاريع والابتكارات ذات العلاقة بالقطاعات الدفاعية في المملكة.','RoboTactic brings together robotics competitions for secondary-school and university students, developing design, programming, problem-solving, teamwork and strategic thinking. The event also features a showcase of projects and innovations related to defense sectors in Saudi Arabia.','["الابتكار والإبداع", "التفكير الاستراتيجي", "التميّز والجودة", "الاحترافية", "التعاون والعمل الجماعي"]'::jsonb,'["Innovation and creativity","Strategic thinking","Excellence and quality","Professionalism","Collaboration and teamwork"]'::jsonb,'published') ON CONFLICT (id) DO NOTHING;

INSERT INTO public.schema_migrations(name) VALUES ('005_about_team_content.sql');

-- Migration: 006_competition_tracks.sql
-- Confirmed track names only. Descriptions, team sizes and dates remain editable
-- in the dashboard; no dates or participation requirements have been announced.
ALTER TABLE competitions DROP CONSTRAINT IF EXISTS competitions_category_check;
ALTER TABLE competitions ADD CONSTRAINT competitions_category_check
    CHECK (category_code IN ('drones', 'controller', 'sensing', 'combat', 'simulation', 'other'));

-- Preserve existing records, registration links and scheduling. Rename only
-- the previous official tracks, leaving unrelated and demo content untouched.
UPDATE competitions SET name_ar = 'Sensors', name_en = 'Sensors', category_code = 'sensing', updated_at = CURRENT_TIMESTAMP
WHERE name_en = 'University Robotics Competition' OR name_ar = 'مسابقة الروبوتات الجامعية';
UPDATE competitions SET name_ar = 'Controller', name_en = 'Controller', category_code = 'controller', updated_at = CURRENT_TIMESTAMP
WHERE name_en = 'Secondary and Beginners Competition' OR name_ar IN ('مسابقة الثانوي / المبتدئين', 'مسابقة الثانوي والمبتدئين');
UPDATE competitions SET name_ar = 'Drones', name_en = 'Drones', category_code = 'drones', updated_at = CURRENT_TIMESTAMP
WHERE name_en IN ('CanSat and Rockets Challenge', 'CanSat / Rockets') OR name_ar IN ('كانسات / الصواريخ', 'تحدي كانسات والصواريخ');

INSERT INTO competitions (name_ar, name_en, description_ar, description_en,
    category_code, registration_status, status, is_featured, featured_order)
SELECT track.name, track.name, 'سيُعلن وصف المسابقة وتفاصيلها لاحقًا.',
    'The competition description and details will be announced later.',
    track.category, 'coming_soon', 'published', TRUE, track.position
FROM (VALUES ('Drones', 'drones', 1), ('Controller', 'controller', 2), ('Sensors', 'sensing', 3))
    AS track(name, category, position)
WHERE NOT EXISTS (SELECT 1 FROM competitions c WHERE LOWER(c.name_en) = LOWER(track.name));

UPDATE about_page SET title_ar = 'من نحن', updated_at = CURRENT_TIMESTAMP WHERE title_ar = 'عن الملتقى';
UPDATE about_page SET title_en = 'About Us', updated_at = CURRENT_TIMESTAMP WHERE title_en IN ('About RoboTactic', 'About');

INSERT INTO public.schema_migrations(name) VALUES ('006_competition_tracks.sql');

-- Migration: 007_public_section_visibility.sql
CREATE TABLE IF NOT EXISTS public_section_visibility (
    section_key VARCHAR(30) PRIMARY KEY
        CHECK (section_key IN ('competitions', 'workshops', 'projects', 'announcements', 'about', 'team', 'timeline')),
    is_visible BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO public_section_visibility (section_key)
VALUES ('competitions'), ('workshops'), ('projects'), ('announcements'), ('about'), ('team'), ('timeline')
ON CONFLICT (section_key) DO NOTHING;

INSERT INTO public.schema_migrations(name) VALUES ('007_public_section_visibility.sql');

-- Migration: 008_competition_supervisors.sql
-- Additive migration. Public supervisor names and titles for each competition track.
-- No contact details are stored here: only what may be shown on the public site.
CREATE TABLE IF NOT EXISTS competition_supervisors (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    competition_id INTEGER NOT NULL REFERENCES competitions(id) ON DELETE CASCADE,
    name_ar TEXT NOT NULL,
    name_en TEXT,
    title_ar TEXT,
    title_en TEXT,
    linkedin_url TEXT,
    display_order INTEGER CHECK (display_order IS NULL OR display_order > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS competition_supervisors_competition_id_idx ON competition_supervisors (competition_id);

-- Reads go through the backend only; keep Supabase Data API roles out.
ALTER TABLE competition_supervisors ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON competition_supervisors FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON competition_supervisors FROM authenticated;
    END IF;
END $$;

INSERT INTO public.schema_migrations(name) VALUES ('008_competition_supervisors.sql');

-- Migration: 009_site_settings_row.sql
-- The dashboard edits the single site_settings row (id = 1) but never creates it.
-- Ensure it exists with no start time, so the team can set the date from the dashboard.
-- The public countdown already treats a missing start time as "not announced".
ALTER TABLE site_settings ALTER COLUMN event_start_at DROP NOT NULL;
ALTER TABLE site_settings ALTER COLUMN general_registration_url DROP NOT NULL;
ALTER TABLE site_settings ALTER COLUMN official_email DROP NOT NULL;

INSERT INTO site_settings (id) VALUES (1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.schema_migrations(name) VALUES ('009_site_settings_row.sql');

-- Migration: 010_team_structure.sql
-- Additive migration. The organizing team's departments, their leaders, committees and committee
-- members, managed from the dashboard (Super Admin only). Public names and titles only: no photos,
-- contact details or other personal data. Seeded once with the structure previously kept in
-- frontend/src/data/team.js; repeating the seed never overwrites dashboard edits.
CREATE TABLE IF NOT EXISTS team_departments (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    icon VARCHAR(30) NOT NULL,
    name_ar TEXT NOT NULL CHECK (char_length(BTRIM(name_ar)) BETWEEN 1 AND 200),
    name_en TEXT NOT NULL CHECK (char_length(BTRIM(name_en)) BETWEEN 1 AND 200),
    display_order INTEGER NOT NULL CHECK (display_order > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS team_department_leaders (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    department_id INTEGER NOT NULL REFERENCES team_departments(id) ON DELETE CASCADE,
    role_ar TEXT NOT NULL CHECK (char_length(BTRIM(role_ar)) BETWEEN 1 AND 100),
    role_en TEXT NOT NULL CHECK (char_length(BTRIM(role_en)) BETWEEN 1 AND 100),
    name_ar TEXT NOT NULL CHECK (char_length(BTRIM(name_ar)) BETWEEN 1 AND 200),
    name_en TEXT NOT NULL CHECK (char_length(BTRIM(name_en)) BETWEEN 1 AND 200),
    display_order INTEGER NOT NULL CHECK (display_order > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- is_general marks a department's members who belong to no committee (listed as «أعضاء القسم»).
CREATE TABLE IF NOT EXISTS team_committees (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    department_id INTEGER NOT NULL REFERENCES team_departments(id) ON DELETE CASCADE,
    name_ar TEXT NOT NULL CHECK (char_length(BTRIM(name_ar)) BETWEEN 1 AND 200),
    name_en TEXT NOT NULL CHECK (char_length(BTRIM(name_en)) BETWEEN 1 AND 200),
    is_general BOOLEAN NOT NULL DEFAULT FALSE,
    display_order INTEGER NOT NULL CHECK (display_order > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- is_lead rows (supervisors, vice supervisors, group leaders) are highlighted with their role.
CREATE TABLE IF NOT EXISTS team_committee_members (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    committee_id INTEGER NOT NULL REFERENCES team_committees(id) ON DELETE CASCADE,
    name_ar TEXT NOT NULL CHECK (char_length(BTRIM(name_ar)) BETWEEN 1 AND 200),
    name_en TEXT NOT NULL CHECK (char_length(BTRIM(name_en)) BETWEEN 1 AND 200),
    role_ar TEXT CHECK (role_ar IS NULL OR char_length(BTRIM(role_ar)) BETWEEN 1 AND 100),
    role_en TEXT CHECK (role_en IS NULL OR char_length(BTRIM(role_en)) BETWEEN 1 AND 100),
    is_lead BOOLEAN NOT NULL DEFAULT FALSE,
    display_order INTEGER NOT NULL CHECK (display_order > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK ((role_ar IS NULL) = (role_en IS NULL)),
    CHECK (NOT is_lead OR role_ar IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS team_department_leaders_department_id_idx ON team_department_leaders (department_id);
CREATE INDEX IF NOT EXISTS team_committees_department_id_idx ON team_committees (department_id);
CREATE INDEX IF NOT EXISTS team_committee_members_committee_id_idx ON team_committee_members (committee_id);

-- Reads go through the backend only; keep Supabase Data API roles out.
ALTER TABLE team_departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_department_leaders ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_committees ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_committee_members ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON team_departments, team_department_leaders, team_committees, team_committee_members FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON team_departments, team_department_leaders, team_committees, team_committee_members FROM authenticated;
    END IF;
END $$;

DO $seed$
DECLARE dept_id INTEGER; committee_id INTEGER;
BEGIN
    IF EXISTS (SELECT 1 FROM team_departments) THEN RETURN; END IF;

    -- Ambassadors Department
    INSERT INTO team_departments (icon, name_ar, name_en, display_order) VALUES ('globe', 'قسم السفراء', 'Ambassadors Department', 1) RETURNING id INTO dept_id;
    INSERT INTO team_department_leaders (department_id, role_ar, role_en, name_ar, name_en, display_order) VALUES
        (dept_id, 'القائد', 'Leader', 'عبدالعزيز الزهراني', 'Abdulaziz Alzahrani', 1),
        (dept_id, 'نائب القائد', 'Vice-Leader', 'حلا عسيري', 'Hala Asiri', 2);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'أعضاء القسم', 'Department Members', TRUE, 1) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'جنى زيد المالكي', 'Jana Zaid Almalki', NULL, NULL, FALSE, 1),
        (committee_id, 'لجين سامي الأحمدي', 'Lujain S Alahmadi', NULL, NULL, FALSE, 2),
        (committee_id, 'مهند عطيه اللحياني', 'Mohaned Ateya Allhyani', NULL, NULL, FALSE, 3);

    -- Media & Marketing
    INSERT INTO team_departments (icon, name_ar, name_en, display_order) VALUES ('megaphone', 'قسم التسويق', 'Media & Marketing', 2) RETURNING id INTO dept_id;
    INSERT INTO team_department_leaders (department_id, role_ar, role_en, name_ar, name_en, display_order) VALUES
        (dept_id, 'القائد', 'Leader', 'أسماء وهيب', 'Asmaa Waheeb', 1),
        (dept_id, 'نائب القائد', 'Vice-Leader', 'رزان السلمي', 'Razan Alsulami', 2);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'لجنة التصميم', 'Design', FALSE, 1) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'هديل مسلم الطويرقي', 'Hadeel Muslim Al Twairqi', NULL, NULL, FALSE, 1),
        (committee_id, 'خلود خالد الكريدمي', 'Khulud Khalid Alkraydmi', NULL, NULL, FALSE, 2),
        (committee_id, 'تهاني ماجد الغامدي', 'Tahani Majed Alghamdi', NULL, NULL, FALSE, 3),
        (committee_id, 'بيان عبدالله العتيبي', 'Bayan Abdullah Alotaibi', NULL, NULL, FALSE, 4),
        (committee_id, 'جنى غازي العتيبي', 'Jana Ghazi Alotaibi', NULL, NULL, FALSE, 5),
        (committee_id, 'يارا علي القرني', 'Yara Ali Alqarni', NULL, NULL, FALSE, 6),
        (committee_id, 'مها ماجد صدام', 'Maha Majed Saddam', NULL, NULL, FALSE, 7),
        (committee_id, 'رنيم هشام بامفلح', 'Raneem Hisham Bamufleh', NULL, NULL, FALSE, 8);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'لجنة التسويق', 'Marketing', FALSE, 2) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'ليندا صالح المنهالي', 'Linda Saleh Alminhali', 'المشرف', 'Supervisor', TRUE, 1),
        (committee_id, 'حنان عبدالحي محمد', 'Hanan Abdulhai Mohammed', NULL, NULL, FALSE, 2),
        (committee_id, 'طيف حافظ الجهوري', 'Taif Hafiz Aljahwari', NULL, NULL, FALSE, 3),
        (committee_id, 'نوره ياسر القحطاني', 'Noura Yaseer Alqatani', NULL, NULL, FALSE, 4),
        (committee_id, 'بيان عطيه المالكي', 'Bayan Atiah Almalki', NULL, NULL, FALSE, 5);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'لجنة الرصد الإعلامي', 'Media Monitoring', FALSE, 3) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'ضياء صالح دبيس', 'Deyya Saleh Dobais', 'المشرف', 'Supervisor', TRUE, 1),
        (committee_id, 'احمد انوار الحق رشيد', 'Ahmed Anwarulahq Rasheed', NULL, NULL, FALSE, 2),
        (committee_id, 'يارا محمد الغامدي', 'Yara Mohammed Alghamdi', NULL, NULL, FALSE, 3),
        (committee_id, 'دانة خالد الطاسان', 'Danah Khalid Altasan', NULL, NULL, FALSE, 4),
        (committee_id, 'ليان خالد القرني', 'Layan Khalid Alqarni', NULL, NULL, FALSE, 5),
        (committee_id, 'رغد عوض المرامحي', 'Raghad Awad Almramihi', NULL, NULL, FALSE, 6),
        (committee_id, 'ريفال خالد النفيسى', 'Refal Khalid Alnafisi', NULL, NULL, FALSE, 7);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'لجنة الإعلام', 'Media', FALSE, 4) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'ايناس سالم العتيبي', 'Enas Salem Alotaibi', NULL, NULL, FALSE, 1),
        (committee_id, 'الهام عاضه الحارثي', 'Elham Aaddh Alharthi', NULL, NULL, FALSE, 2),
        (committee_id, 'غسق عدنان بخش', 'Ghasaq Bakhsh', NULL, NULL, FALSE, 3),
        (committee_id, 'جوري عبدالله خلاف', 'Joury Abdullah Khallaf', NULL, NULL, FALSE, 4),
        (committee_id, 'تولين محمود تعباني', 'Tuleen Mahmoud Tabaani', NULL, NULL, FALSE, 5);

    -- Planning Department
    INSERT INTO team_departments (icon, name_ar, name_en, display_order) VALUES ('route', 'قسم التخطيط', 'Planning Department', 3) RETURNING id INTO dept_id;
    INSERT INTO team_department_leaders (department_id, role_ar, role_en, name_ar, name_en, display_order) VALUES
        (dept_id, 'القائد', 'Leader', 'زينب عبدالحليم', 'Zainab Abdulhalim', 1),
        (dept_id, 'نائب القائد', 'Vice-Leader', 'جوري الغامدي', 'Juri Alghamdi', 2);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'لجنة المسابقات الرئيسية', 'Main Competitions', FALSE, 1) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'حمزه عادل ابوعسكر', 'Hamzah Adel AbuAskar', 'المشرف', 'Supervisor', TRUE, 1),
        (committee_id, 'تولين فواز مريعاني', 'Toleen Fawaz Mereani', NULL, NULL, FALSE, 2),
        (committee_id, 'شادن حسين البارقي', 'Shaden Hussain Albargi', NULL, NULL, FALSE, 3),
        (committee_id, 'يوسف رائد باعشن', 'Yousef Raed Baeshen', NULL, NULL, FALSE, 4),
        (committee_id, 'لبنى محمد هديش', 'Lubna Mohmmed Hedeesh', NULL, NULL, FALSE, 5);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'لجنة الفصل بين الطلاب والطالبات', 'Male & Female Student Sections', FALSE, 2) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'تميم محمد المزروعي', 'Tamim Mohammed Almazrui', 'المشرف', 'Supervisor', TRUE, 1),
        (committee_id, 'أميره مناحي البقمي', 'Amirah Manahi Albuqami', NULL, NULL, FALSE, 2),
        (committee_id, 'ليان ابراهيم بهكلي', 'Layan Ibrahim Bahkali', NULL, NULL, FALSE, 3),
        (committee_id, 'سعد فهد الغامدي', 'Saad Fahd Alghamdi', NULL, NULL, FALSE, 4),
        (committee_id, 'وسن إبراهيم الحربي', 'Wasan Ibrahim Alharbi', NULL, NULL, FALSE, 5),
        (committee_id, 'رغد نايف العساف', 'Raghad Naif Alassaf', NULL, NULL, FALSE, 6);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'لجنة معرض المشاريع الدفاعية', 'Defense Projects Exhibition', FALSE, 3) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'عبدالعزيز سعيد القحطاني', 'Abdulaziz Saeed Alqahtani', NULL, NULL, FALSE, 1),
        (committee_id, 'منار عتقى الجهني', 'Manar Etga Aljehani', NULL, NULL, FALSE, 2),
        (committee_id, 'حنان علي الجهني', 'Hanan Ali Aljehani', NULL, NULL, FALSE, 3),
        (committee_id, 'شهد مديس المالكي', 'Shahad Mudays Almalki', NULL, NULL, FALSE, 4),
        (committee_id, 'نهى محمد الصابوني', 'Nuha Mohammed Sabouni', NULL, NULL, FALSE, 5);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'لجنة معرض الابتكارات والاختراعات', 'Innovations & Inventions Exhibition', FALSE, 4) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'بدر علي القحطاني', 'Bader Ali Alqahtani', 'المشرف', 'Supervisor', TRUE, 1),
        (committee_id, 'ريان مختار العريشي', 'Rayan Mukhtar Alarishi', 'المشرف', 'Supervisor', TRUE, 2),
        (committee_id, 'لينا سعيد الغامدي', 'Leena Saeed Alghamdi', NULL, NULL, FALSE, 3),
        (committee_id, 'ذكرى الغامدي', 'Thikra Alghamdi', NULL, NULL, FALSE, 4),
        (committee_id, 'رغد خالد الزهراني', 'Raghad Khaled Alzahrani', NULL, NULL, FALSE, 5),
        (committee_id, 'جمانة ابراهيم النهدي', 'Jumanah Ibrahim Alnahdi', NULL, NULL, FALSE, 6),
        (committee_id, 'جود سليمان ميمني', 'Jood Sulaiman Maimani', NULL, NULL, FALSE, 7);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'لجنة الحفل الختامي', 'Closing Ceremony', FALSE, 5) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'تولين محمود العطوي', 'Tulin Mahmoud Alatawe', 'المشرف', 'Supervisor', TRUE, 1),
        (committee_id, 'ريماس محمد مصلوف', 'Remas Muhmmad Mslwf', NULL, NULL, FALSE, 2),
        (committee_id, 'سارة القحطاني', 'Sara Alqahtani', NULL, NULL, FALSE, 3),
        (committee_id, 'لين لواء بخاري', 'Leen Lewaa Bukhari', NULL, NULL, FALSE, 4),
        (committee_id, 'انمار بندر باصمد', 'Anmar Bandar Basamad', NULL, NULL, FALSE, 5);

    -- Programs Department
    INSERT INTO team_departments (icon, name_ar, name_en, display_order) VALUES ('calendar', 'قسم البرامج', 'Programs Department', 4) RETURNING id INTO dept_id;
    INSERT INTO team_department_leaders (department_id, role_ar, role_en, name_ar, name_en, display_order) VALUES
        (dept_id, 'قائد', 'Program Leader', 'موضي القرعاوي', 'Moudi Algarawi', 1),
        (dept_id, 'قائد', 'Program Leader', 'عبدالله السلمي', 'Abdullah Alsulami', 2);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'لجنة الورش الحضورية', 'In-Person Workshops', FALSE, 1) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'بدر فهد الجعيد', 'Badr Fahad Aljuaid', 'المشرف', 'Supervisor', TRUE, 1),
        (committee_id, 'رغد عبدالكريم بن جحلان', 'Raghad Abdulkarim Bin Jahlan', NULL, NULL, FALSE, 2),
        (committee_id, 'شهد منصور هزازي', 'Shahad Mansour Hazzazi', NULL, NULL, FALSE, 3),
        (committee_id, 'جوري خالد الصبحي', 'Jury Khaled Alsubhi', NULL, NULL, FALSE, 4),
        (committee_id, 'غلا فيصل زميم', 'Ghala Faisal Zameem', NULL, NULL, FALSE, 5),
        (committee_id, 'ميرال سامر جاوي', 'Meral Samer Jawi', NULL, NULL, FALSE, 6),
        (committee_id, 'شذى عمر باعربي', 'Shatha Omar Baarabi', NULL, NULL, FALSE, 7),
        (committee_id, 'لارا خالد الحميدي', 'Lara Khaled Alhamidi', NULL, NULL, FALSE, 8);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'لجنة البرمجان', 'Hackathon', FALSE, 2) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'الهنوف فهد ابوعلي', 'Alhanouf Fahad AbuAli', 'المشرف', 'Supervisor', TRUE, 1),
        (committee_id, 'اصايل عبدالله اللحياني', 'Asayl Abdullah Allhyani', 'نائب المشرف', 'Vice Supervisor', TRUE, 2),
        (committee_id, 'داليا خضر فروان', 'Dalia Khader Farwan', NULL, NULL, FALSE, 3),
        (committee_id, 'شهد عبدالله الحربي', 'Shahad Abdullah Alharbi', NULL, NULL, FALSE, 4),
        (committee_id, 'دانه عبدالله القحطاني', 'Dana Abdullah Alqahtani', NULL, NULL, FALSE, 5),
        (committee_id, 'سيرين عبدالرحمن القرني', 'Seren Abdulrhman Alqarni', NULL, NULL, FALSE, 6),
        (committee_id, 'اسماء عبدالرحمن العطاس', 'Asma Abdulrahman Alattas', NULL, NULL, FALSE, 7),
        (committee_id, 'علي حسن الفار', 'Ali Hassan Alfar', NULL, NULL, FALSE, 8),
        (committee_id, 'جنى زامل الشمراني', 'Jana Zamil Alshamrani', NULL, NULL, FALSE, 9);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'لجنة الترفيه', 'Entertainment', FALSE, 3) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'جود محمد العتيبي', 'Joud Mohammad Altaibi', 'المشرف', 'Supervisor', TRUE, 1),
        (committee_id, 'رينا محمد ديان', 'Rina Mohammed Deyan', NULL, NULL, FALSE, 2),
        (committee_id, 'جوري خالد العمودي', 'Jori Khalid Alamoudi', NULL, NULL, FALSE, 3),
        (committee_id, 'غلا عبدالعزيز المطيري', 'Ghala Abdulaziz Al Mutairi', NULL, NULL, FALSE, 4),
        (committee_id, 'عبدالله خليف الحربي', 'Abdullah Khulaif Alharbi', NULL, NULL, FALSE, 5),
        (committee_id, 'جنا ناصر الظاهري', 'Jana Naser Aldhahery', NULL, NULL, FALSE, 6);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'لجنة المتحدثين', 'Speakers', FALSE, 4) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'دانه اديب الدوسري', 'Danah Adeeb Aldawsari', 'المشرف', 'Supervisor', TRUE, 1),
        (committee_id, 'تالا أحمد الغامدي', 'Tala Ahmed Alghamdi', NULL, NULL, FALSE, 2),
        (committee_id, 'رنا ياسر طاهر', 'Rana Yaser Taher', NULL, NULL, FALSE, 3),
        (committee_id, 'جنى علي الغامدي', 'Jana Ali Alghamdi', NULL, NULL, FALSE, 4),
        (committee_id, 'ريتاج عبدالله العدواني', 'Retaj Abdullah Aladwani', NULL, NULL, FALSE, 5);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'لجنة الورش عن بعد', 'Remote Workshops', FALSE, 5) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'مياس طلال الحربي', 'Mayas Talal Alharbi', 'المشرف', 'Supervisor', TRUE, 1),
        (committee_id, 'ميان عبدالله المزين', 'Mayan Abdullah Almuzayn', NULL, NULL, FALSE, 2),
        (committee_id, 'عائشة عيدروس شهاب', 'Aishah Aidarus Shihab', NULL, NULL, FALSE, 3),
        (committee_id, 'جمانة خالد النفيعي', 'Jumana Khaled Alnefaie', NULL, NULL, FALSE, 4),
        (committee_id, 'ديما عبدالهادي الجهني', 'Deema Abdulhadi Aljehani', NULL, NULL, FALSE, 5),
        (committee_id, 'دانه موسى المزروعي', 'Danah Moosa Almazroui', NULL, NULL, FALSE, 6);

    -- Human Resources
    INSERT INTO team_departments (icon, name_ar, name_en, display_order) VALUES ('users', 'قسم الموارد البشرية', 'Human Resources', 5) RETURNING id INTO dept_id;
    INSERT INTO team_department_leaders (department_id, role_ar, role_en, name_ar, name_en, display_order) VALUES
        (dept_id, 'القائد', 'Leader', 'رنده بخاري', 'Randa Bukhari', 1),
        (dept_id, 'نائب القائد', 'Vice-Leader', 'تالا جبريل', 'Tala Jabril', 2);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'لجنة الاستقطاب والتطوع', 'Recruitment & Volunteering', FALSE, 1) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'وسن محمد القحطاني', 'Wasan Mohammed Alqahtani', 'المشرف', 'Supervisor', TRUE, 1),
        (committee_id, 'حلا سعد المطيري', 'Hala Saad Almutairi', NULL, NULL, FALSE, 2),
        (committee_id, 'ريم موسى الامير', 'Reem Mousa Alamir', NULL, NULL, FALSE, 3),
        (committee_id, 'ساره فايز الجهني', 'Sara Fayez Aljehani', NULL, NULL, FALSE, 4);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'لجنة التدريب والتطوير', 'Training & Development', FALSE, 2) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'ليان احمد الغامدي', 'Layan Ahmed Alghamdi', 'المشرف', 'Supervisor', TRUE, 1),
        (committee_id, 'رميز فهد عشري', 'Rameez Fahad Ashri', NULL, NULL, FALSE, 2),
        (committee_id, 'رغد رشدي صقر', 'Raghad Rushdi Saqer', NULL, NULL, FALSE, 3),
        (committee_id, 'نواف عمر الغامدي', 'Nawaf Omar Alghamdi', NULL, NULL, FALSE, 4);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'لجنة الجدولة والمناوبات والحضور', 'Scheduling, Shifts & Attendance', FALSE, 3) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'ليان محمد صيقل', 'Layan Mohammed Saigal', 'المشرف', 'Supervisor', TRUE, 1),
        (committee_id, 'ليان فايق حناوي', 'Layan Faiq Hennawi', NULL, NULL, FALSE, 2),
        (committee_id, 'ميار اسامه منصوري', 'Mayar Osama Mansouri', NULL, NULL, FALSE, 3);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'لجنة الفرز والمقابلات والتوزيع', 'Screening, Interviews & Placement', FALSE, 4) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'الاء علي آل عيد', 'Alaa Ali Al Eid', 'المشرف', 'Supervisor', TRUE, 1),
        (committee_id, 'رانية عادل الزهراني', 'Raniah Adel Alzahrani', NULL, NULL, FALSE, 2),
        (committee_id, 'مها سامر سلطان', 'Maha Samer Sultan', NULL, NULL, FALSE, 3),
        (committee_id, 'رجاوي خالد الجلسي', 'Rajawi Khaled Aljalsi', NULL, NULL, FALSE, 4),
        (committee_id, 'رزان احمد الطيب', 'Razan Ahmad Altayyeb', NULL, NULL, FALSE, 5);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'لجنة التحفيز والتكريم', 'Motivation & Recognition', FALSE, 5) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'فهد بندر العوفي', 'Fahad Bandar AlOufi', 'المشرف', 'Supervisor', TRUE, 1),
        (committee_id, 'ريفان عبدالعزيز الحذيفي', 'Refan Abdulaziz Alhuzaifi', NULL, NULL, FALSE, 2),
        (committee_id, 'ريلام محمد كردي', 'Relam Mohammed Kurdi', NULL, NULL, FALSE, 3),
        (committee_id, 'ريم علي الروقي', 'Reem Ali Alruqi', NULL, NULL, FALSE, 4),
        (committee_id, 'نواف فهد ناصر الجعيد', 'Nawaf Fahad Nasser Aljuaid', NULL, NULL, FALSE, 5);

    -- Technical Department
    INSERT INTO team_departments (icon, name_ar, name_en, display_order) VALUES ('chip', 'القسم التقني', 'Technical Department', 6) RETURNING id INTO dept_id;
    INSERT INTO team_department_leaders (department_id, role_ar, role_en, name_ar, name_en, display_order) VALUES
        (dept_id, 'القائد', 'Leader', 'ريماس محمود', 'Rimas Mahmoud', 1),
        (dept_id, 'نائب القائد', 'Vice-Leader', 'ليان المتعب', 'Layan Al Meteb', 2);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'اللجنة الهندسية', 'Engineering Committee', FALSE, 1) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'المهدي محمد صيرفي', 'Almahdi Mohammed Sairafi', 'المشرف', 'Supervisor', TRUE, 1),
        (committee_id, 'وسام محمد حلواني', 'Wesam Mohammed Halawani', NULL, NULL, FALSE, 2),
        (committee_id, 'معتز عمرو الحجازي', 'Motaz Amro Alhejazi', NULL, NULL, FALSE, 3),
        (committee_id, 'ليان عايض القرني', 'Layan Ayed Alqarni', NULL, NULL, FALSE, 4),
        (committee_id, 'فاطمه سراج الزهراني', 'Fatima Siraj Alzahrani', NULL, NULL, FALSE, 5),
        (committee_id, 'جنى فيصل النشيري', 'Jana Faisal Alnushayri', NULL, NULL, FALSE, 6),
        (committee_id, 'جوري باسم مصلي', 'Jory Basim Musalli', NULL, NULL, FALSE, 7),
        (committee_id, 'راشد ياسر الدوسري', 'Rashed Yasser Al Dosari', NULL, NULL, FALSE, 8),
        (committee_id, 'ريوف حاتم الجعيد', 'Reoof Hatem Aljuaid', NULL, NULL, FALSE, 9);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'لجنة مسابقة المتقدمين', 'Advanced Competition', FALSE, 2) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'رنا ماهر المصباحي', 'Rana Maher Almisbahi', 'المشرف', 'Supervisor', TRUE, 1),
        (committee_id, 'براءة ايمن احمد', 'Braah Aymen Ahmed', NULL, NULL, FALSE, 2),
        (committee_id, 'ريتال جابر الجعيد', 'Retal Jaber Aljuaid', NULL, NULL, FALSE, 3),
        (committee_id, 'عبدالاله علي بن حمد', 'Abdulelah Ali Binhimd', NULL, NULL, FALSE, 4),
        (committee_id, 'عبدالرحمن صالح الحربي', 'Abdulrahman Saleh Alharbi', NULL, NULL, FALSE, 5),
        (committee_id, 'دانة احمد الجدعاني', 'Danah Ahmed Algdaani', NULL, NULL, FALSE, 6),
        (committee_id, 'هاشم اسامه سيت', 'Hashim Osama Sait', NULL, NULL, FALSE, 7),
        (committee_id, 'محمد علي سلت', 'Mohammed Ali Salat', NULL, NULL, FALSE, 8),
        (committee_id, 'ضي فهد الغامدي', 'Daee Fahad Alghamdi', NULL, NULL, FALSE, 9);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'لجنة مسابقة المبتدئين', 'Beginner Competition', FALSE, 3) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'كرم عصام مغربل', 'Karam Essam Mugharbel', 'المشرف', 'Supervisor', TRUE, 1),
        (committee_id, 'فارس بكر فلاته', 'Faris Bakr Fallatah', NULL, NULL, FALSE, 2),
        (committee_id, 'سلاف عادل الأحمدي', 'Solaf Adel Alahmadi', NULL, NULL, FALSE, 3),
        (committee_id, 'صالح احمد اللهيب', 'Saleh Ahmed Allhieb', NULL, NULL, FALSE, 4),
        (committee_id, 'نواف وائل خضري', 'Nawaf Wael Khudary', NULL, NULL, FALSE, 5),
        (committee_id, 'ليان علي الشهري', 'Layan Ali Alshehri', NULL, NULL, FALSE, 6),
        (committee_id, 'رهف عبد العزيز المغربي', 'Rahaf Abdulaziz Almghrabi', NULL, NULL, FALSE, 7),
        (committee_id, 'لارا خالد التميمي', 'Lara Khalid Altamimi', NULL, NULL, FALSE, 8),
        (committee_id, 'محمد ايمن السيد', 'Muhammed Ayman Alsayed', NULL, NULL, FALSE, 9),
        (committee_id, 'ليان عبدالملك الزهراني', 'Layan Abdulmalik Alzhrani', NULL, NULL, FALSE, 10);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'لجنة الموقع', 'Website Committee', FALSE, 4) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'عبد الله السيروان', 'Abdullah Alseyrawan', 'القائد · الباك إند', 'Leader · Back-end', TRUE, 1),
        (committee_id, 'صالح باحكيم', 'Saleh Bahakim', NULL, NULL, FALSE, 2),
        (committee_id, 'ليان الحربي', 'Layan Alharbi', 'القائد · الفرونت إند', 'Leader · Front-end', TRUE, 3),
        (committee_id, 'معتز السيد', 'Motaz Alsayed', NULL, NULL, FALSE, 4),
        (committee_id, 'شيماء وهيب', 'Shaima Waheeb', NULL, NULL, FALSE, 5);

    -- Public Relations
    INSERT INTO team_departments (icon, name_ar, name_en, display_order) VALUES ('chat', 'قسم العلاقات العامة', 'Public Relations', 7) RETURNING id INTO dept_id;
    INSERT INTO team_department_leaders (department_id, role_ar, role_en, name_ar, name_en, display_order) VALUES
        (dept_id, 'القائد', 'Leader', 'عبدالرحمن رجب', 'Abdulrahman Rajab', 1),
        (dept_id, 'نائب القائد', 'Vice-Leader', 'وليد زكي', 'Waleed Zaki', 2);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'لجنة الرعايات', 'Sponsorships', FALSE, 1) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'شهد عبداللطيف الصبحي', 'Shahad Abdullatif Alsubhi', 'المشرف', 'Supervisor', TRUE, 1),
        (committee_id, 'مها حسين اليامي', 'Maha Hussain Alyami', NULL, NULL, FALSE, 2),
        (committee_id, 'عمر محمد الغامدي', 'Omar Mohammed Alghamdi', NULL, NULL, FALSE, 3),
        (committee_id, 'مهنا خالد السلمي', 'Muhanna Khaled Alsulami', NULL, NULL, FALSE, 4),
        (committee_id, 'جمانه احمد عويضه', 'Jomana Ahmad Owaida', NULL, NULL, FALSE, 5),
        (committee_id, 'احلام محمد حدادي', 'Ahlam Mohammed Haddadi', NULL, NULL, FALSE, 6),
        (committee_id, 'فارس صديق نورالهي', 'Faris Saddiq Noor Elahi', NULL, NULL, FALSE, 7),
        (committee_id, 'رهام صالح عثمان', 'Reham Saleh Othman', NULL, NULL, FALSE, 8),
        (committee_id, 'لورا خالد الحريري', 'Laura Khaled Alhariri', NULL, NULL, FALSE, 9);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'لجنة الضيوف والدعوات', 'Guests & Invitations', FALSE, 2) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'ليان عمر البقمي', 'Layan Omar Albuqami', 'المشرف', 'Supervisor', TRUE, 1),
        (committee_id, 'لين حامد الشطيري', 'Leen Hamed Alshatiri', NULL, NULL, FALSE, 2),
        (committee_id, 'سعود عبدالله ال الحارث', 'Saud Abdullah Al Alhareth', NULL, NULL, FALSE, 3),
        (committee_id, 'رحمت الله عبدالقهار مولاداد الرحماني', 'Rahmatullah AbdulQahar Mouladad Rahmani', NULL, NULL, FALSE, 4),
        (committee_id, 'شروق حسن حكمي', 'Shroog Hasan Hakami', NULL, NULL, FALSE, 5);
    INSERT INTO team_committees (department_id, name_ar, name_en, is_general, display_order) VALUES (dept_id, 'لجنة التصاريح', 'Permits', FALSE, 3) RETURNING id INTO committee_id;
    INSERT INTO team_committee_members (committee_id, name_ar, name_en, role_ar, role_en, is_lead, display_order) VALUES
        (committee_id, 'محمد احمد جستنيه', 'Mohammed Ahmad Justanieah', 'المشرف', 'Supervisor', TRUE, 1),
        (committee_id, 'شادي محمد برناوي', 'Shadi Mohammed Brnawi', NULL, NULL, FALSE, 2),
        (committee_id, 'غلا عادل الجحدلي', 'Ghala Adel Aljahdali', NULL, NULL, FALSE, 3),
        (committee_id, 'أحمد علي أحمد الزبيدي', 'Ahmed Ali Ahmed Alzubaidi', NULL, NULL, FALSE, 4);
END
$seed$;

INSERT INTO public.schema_migrations(name) VALUES ('010_team_structure.sql');

-- Migration: 011_visitor_analytics.sql
CREATE TABLE IF NOT EXISTS public.analytics_dedup (
    page_key text NOT NULL CHECK (page_key IN ('/', '/contact', '/about', '/competitions', '/workshops', '/projects', '/team', '/timeline')),
    page_browser_key text NOT NULL CHECK (page_browser_key ~ '^[0-9a-f]{64}$'),
    last_counted_at timestamptz NOT NULL,
    PRIMARY KEY (page_key, page_browser_key)
);
CREATE INDEX IF NOT EXISTS analytics_dedup_expiry_idx ON public.analytics_dedup (last_counted_at);

CREATE TABLE IF NOT EXISTS public.analytics_visits (
    bucket_start timestamptz NOT NULL,
    page_key text NOT NULL CHECK (page_key IN ('/', '/contact', '/about', '/competitions', '/workshops', '/projects', '/team', '/timeline')),
    source text NOT NULL CHECK (source IN ('tracked', 'search', 'referral', 'direct')),
    device text NOT NULL CHECK (device IN ('mobile', 'tablet', 'desktop', 'unknown')),
    browser text NOT NULL CHECK (browser IN ('chrome', 'safari', 'edge', 'firefox', 'samsung', 'opera', 'other')),
    visits bigint NOT NULL CHECK (visits > 0),
    PRIMARY KEY (bucket_start, page_key, source, device, browser)
);
CREATE INDEX IF NOT EXISTS analytics_visits_page_time_idx ON public.analytics_visits (page_key, bucket_start);

CREATE TABLE IF NOT EXISTS public.analytics_coverage (
    singleton boolean PRIMARY KEY CHECK (singleton),
    started_at timestamptz,
    started_bucket timestamptz,
    pruned_through timestamptz,
    CHECK ((started_at IS NULL) = (started_bucket IS NULL))
);
INSERT INTO public.analytics_coverage(singleton) VALUES (true) ON CONFLICT DO NOTHING;

DO $analytics_privacy$
DECLARE
    table_name text;
    restricted_role text;
BEGIN
    FOREACH table_name IN ARRAY ARRAY['analytics_dedup', 'analytics_visits', 'analytics_coverage'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
        EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', table_name);
        FOREACH restricted_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = restricted_role) THEN
                EXECUTE format('REVOKE ALL ON public.%I FROM %I', table_name, restricted_role);
            END IF;
        END LOOP;
    END LOOP;
END
$analytics_privacy$;

INSERT INTO public.schema_migrations(name) VALUES ('011_visitor_analytics.sql');

-- Migration: 012_visitor_analytics_permission.sql
ALTER TABLE public.admin_user_permissions
    DROP CONSTRAINT IF EXISTS admin_user_permissions_scope_check,
    ADD CONSTRAINT admin_user_permissions_scope_check
        CHECK (scope IN ('competitions', 'teams', 'workshops', 'speakers', 'projects', 'announcements', 'visitor-analytics'));

INSERT INTO public.schema_migrations(name) VALUES ('012_visitor_analytics_permission.sql');

-- Owner role: createArcadeFaceLabOwner.sql
-- REVIEWED PROPOSAL (D20). Run manually as the database administrator BEFORE migration 013,
-- and only on a database where that step has been approved (approved so far: the local playtest database).
-- Creates the non-login owner of the Face Lab objects and the `arcade` schema it owns.
-- No password, no data, no runtime grants. An existing role or schema makes the script fail.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE ROLE arcade_facelab_owner
    NOLOGIN
    NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT
    PASSWORD NULL;

-- PostgreSQL 16+ gives a CREATEROLE creator ADMIN on its new role, but no SET permission by default.
-- Let that administrator act as the owner when it applies migration 013 (SET ROLE), without
-- inheriting the owner's rights. Direction is administrator -> owner, never the reverse.
DO $creator_access$
BEGIN
    IF current_setting('server_version_num')::integer >= 160000
       AND NOT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) THEN
        EXECUTE format('GRANT arcade_facelab_owner TO %I WITH SET TRUE', current_user);
        EXECUTE format('GRANT arcade_facelab_owner TO %I WITH INHERIT FALSE', current_user);
    END IF;
END
$creator_access$;

CREATE SCHEMA arcade AUTHORIZATION arcade_facelab_owner;
-- As the owner: a non-superuser administrator (Neon) may not revoke on a schema it does not own.
SET LOCAL ROLE arcade_facelab_owner;
REVOKE ALL ON SCHEMA arcade FROM PUBLIC;
RESET ROLE;

-- Migration: 013_arcade_face_lab.sql
-- Face Lab server-side scanner (approved design D12, D12a–m).
-- The hidden robot is generated, stored and compared only inside PostgreSQL. The application
-- (robotactic_app) can only EXECUTE the four functions below; it has no table privileges.
-- Requires the owner role and schema from database/createArcadeFaceLabOwner.sql (D20).
DO $require_owner$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'arcade_facelab_owner')
       OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'arcade') THEN
        RAISE EXCEPTION 'Run database/createArcadeFaceLabOwner.sql (D20) before migration 013.';
    END IF;
END
$require_owner$;

-- Everything below is created as, and owned by, the non-login owner role.
SET LOCAL ROLE arcade_facelab_owner;

CREATE TABLE arcade.facelab_rounds (
    round_id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    session_hash text NOT NULL CHECK (session_hash ~ '^[0-9a-f]{64}$'),
    level text NOT NULL CHECK (level IN ('trainee', 'engineer', 'expert')),
    answer smallint[] NOT NULL,
    start_robot smallint[] NOT NULL,
    history jsonb NOT NULL DEFAULT '[]'::jsonb,
    checks_used integer NOT NULL DEFAULT 0 CHECK (checks_used BETWEEN 0 AND 60),
    solved boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
    expires_at timestamptz NOT NULL DEFAULT pg_catalog.now() + interval '2 hours',
    last_check_at timestamptz
);
CREATE INDEX facelab_rounds_session_idx ON arcade.facelab_rounds (session_hash, created_at);
CREATE INDEX facelab_rounds_expiry_idx ON arcade.facelab_rounds (expires_at);
ALTER TABLE arcade.facelab_rounds ENABLE ROW LEVEL SECURITY; -- no policies: only the owner's functions reach rows
REVOKE ALL ON TABLE arcade.facelab_rounds FROM PUBLIC;

-- Options per part, in part order (must match backend/config/faceLabLevels.js and the game).
CREATE FUNCTION arcade.facelab_option_counts(p_level text) RETURNS smallint[]
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT CASE p_level
        WHEN 'trainee' THEN ARRAY[3, 3, 3]::smallint[]
        WHEN 'engineer' THEN ARRAY[4, 4, 4, 4]::smallint[]
        WHEN 'expert' THEN ARRAY[5, 5, 5, 5, 5]::smallint[]
    END
$$;

-- One uniformly random option per part. Bytes come from gen_random_uuid(); bytes 6 and 8 carry the
-- UUID version and variant bits, so only the other 14 bytes are used, with rejection sampling.
CREATE FUNCTION arcade.facelab_random_robot(p_counts smallint[]) RETURNS smallint[]
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_bytes bytea := ''::bytea;
    v_pos integer := 16;
    v_result smallint[] := '{}';
    v_count integer;
    v_byte integer;
    v_limit integer;
BEGIN
    FOREACH v_count IN ARRAY p_counts LOOP
        v_limit := 256 - (256 % v_count);
        LOOP
            IF v_pos >= 16 THEN
                v_bytes := pg_catalog.uuid_send(pg_catalog.gen_random_uuid());
                v_pos := 0;
            END IF;
            IF v_pos IN (6, 8) THEN
                v_pos := v_pos + 1;
                CONTINUE;
            END IF;
            v_byte := pg_catalog.get_byte(v_bytes, v_pos);
            v_pos := v_pos + 1;
            EXIT WHEN v_byte < v_limit;
        END LOOP;
        v_result := pg_catalog.array_append(v_result, (v_byte % v_count)::smallint);
    END LOOP;
    RETURN v_result;
END
$$;

-- POST /rounds. At most 5 active rounds per session [Proposed default]: older active rounds are retired.
CREATE FUNCTION arcade.facelab_create_round(p_session_hash text, p_level text)
RETURNS TABLE (new_round_id uuid, start_choice smallint[])
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_counts smallint[];
    v_answer smallint[];
    v_start smallint[];
    v_id uuid;
BEGIN
    IF p_session_hash IS NULL OR p_session_hash !~ '^[0-9a-f]{64}$' THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'bad_request';
    END IF;
    v_counts := arcade.facelab_option_counts(p_level);
    IF v_counts IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'bad_request';
    END IF;
    UPDATE arcade.facelab_rounds AS old SET expires_at = pg_catalog.now()
     WHERE old.round_id IN (
        SELECT active.round_id FROM arcade.facelab_rounds AS active
         WHERE active.session_hash = p_session_hash AND active.expires_at > pg_catalog.now() AND NOT active.solved
         ORDER BY active.created_at DESC OFFSET 4);
    v_answer := arcade.facelab_random_robot(v_counts);
    LOOP
        v_start := arcade.facelab_random_robot(v_counts);
        EXIT WHEN v_start IS DISTINCT FROM v_answer; -- the start robot never equals the answer
    END LOOP;
    INSERT INTO arcade.facelab_rounds AS fresh (session_hash, level, answer, start_robot)
    VALUES (p_session_hash, p_level, v_answer, v_start)
    RETURNING fresh.round_id INTO v_id;
    new_round_id := v_id;
    start_choice := v_start;
    RETURN NEXT;
END
$$;

-- POST /rounds/:id/checks. Answers only the count. Atomic per round (row lock).
CREATE FUNCTION arcade.facelab_check(p_session_hash text, p_round_id uuid, p_check_number integer, p_robot smallint[])
RETURNS smallint
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_round arcade.facelab_rounds%ROWTYPE;
    v_counts smallint[];
    v_parts integer;
    v_existing jsonb;
    v_correct smallint := 0;
    i integer;
BEGIN
    SELECT * INTO v_round FROM arcade.facelab_rounds AS r WHERE r.round_id = p_round_id FOR UPDATE;
    IF NOT FOUND OR v_round.session_hash IS DISTINCT FROM p_session_hash THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'round_not_found';
    END IF;
    IF v_round.expires_at <= pg_catalog.now() THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'round_expired';
    END IF;
    v_counts := arcade.facelab_option_counts(v_round.level);
    v_parts := pg_catalog.array_length(v_counts, 1);
    IF p_check_number IS NULL OR p_check_number < 1 OR p_robot IS NULL
       OR pg_catalog.array_length(p_robot, 1) IS DISTINCT FROM v_parts THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'bad_request';
    END IF;
    FOR i IN 1 .. v_parts LOOP
        IF p_robot[i] IS NULL OR p_robot[i] < 0 OR p_robot[i] >= v_counts[i] THEN
            RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'bad_request';
        END IF;
    END LOOP;
    -- A retry of a recorded check: exactly the same robot gets the stored answer; any other robot is a conflict.
    SELECT entry INTO v_existing FROM pg_catalog.jsonb_array_elements(v_round.history) AS entry
     WHERE (entry ->> 'n')::integer = p_check_number;
    IF FOUND THEN
        IF v_existing -> 'robot' = pg_catalog.to_jsonb(p_robot) THEN
            RETURN (v_existing ->> 'correct')::smallint;
        END IF;
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'check_conflict';
    END IF;
    IF v_round.solved THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'round_solved';
    END IF;
    IF v_round.checks_used >= 60 THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'check_limit';
    END IF;
    IF p_check_number <> v_round.checks_used + 1 THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'out_of_order';
    END IF;
    IF v_round.last_check_at IS NOT NULL
       AND v_round.last_check_at > pg_catalog.clock_timestamp() - interval '300 milliseconds' THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'too_fast';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(v_round.history) AS entry
                WHERE entry -> 'robot' = pg_catalog.to_jsonb(p_robot)) THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'repeat_robot';
    END IF;
    FOR i IN 1 .. v_parts LOOP
        IF p_robot[i] = v_round.answer[i] THEN
            v_correct := v_correct + 1;
        END IF;
    END LOOP;
    UPDATE arcade.facelab_rounds AS r
       SET checks_used = v_round.checks_used + 1,
           last_check_at = pg_catalog.clock_timestamp(),
           solved = (v_correct = v_parts),
           history = v_round.history || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
               'n', p_check_number, 'robot', pg_catalog.to_jsonb(p_robot), 'correct', v_correct))
     WHERE r.round_id = p_round_id;
    RETURN v_correct;
END
$$;

-- GET /rounds/:id?level=… (resume after a reload): the start robot and the checks so far, never the answer.
CREATE FUNCTION arcade.facelab_get_round(p_session_hash text, p_round_id uuid, p_level text)
RETURNS TABLE (start_choice smallint[], check_history jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_round arcade.facelab_rounds%ROWTYPE;
BEGIN
    SELECT * INTO v_round FROM arcade.facelab_rounds AS r WHERE r.round_id = p_round_id;
    IF NOT FOUND OR v_round.session_hash IS DISTINCT FROM p_session_hash OR v_round.level IS DISTINCT FROM p_level THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'round_not_found';
    END IF;
    IF v_round.expires_at <= pg_catalog.now() THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'round_expired';
    END IF;
    start_choice := v_round.start_robot;
    SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('robot', entry -> 'robot', 'correct', entry -> 'correct')
                                         ORDER BY (entry ->> 'n')::integer), '[]'::jsonb)
      INTO check_history
      FROM pg_catalog.jsonb_array_elements(v_round.history) AS entry;
    RETURN NEXT;
END
$$;

-- Deletes rounds past their expiry. Scheduling it is D19 (not needed for the local playtest).
CREATE FUNCTION arcade.facelab_cleanup() RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_deleted integer;
BEGIN
    DELETE FROM arcade.facelab_rounds AS r WHERE r.expires_at < pg_catalog.now();
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    RETURN v_deleted;
END
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA arcade FROM PUBLIC;
-- Global (not per-schema) default: a per-schema REVOKE cannot remove PUBLIC's built-in EXECUTE.
ALTER DEFAULT PRIVILEGES FOR ROLE arcade_facelab_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- The runtime role may call the four entry points and nothing else (it exists wherever the API runs).
DO $runtime_access$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'robotactic_app') THEN
        GRANT USAGE ON SCHEMA arcade TO robotactic_app;
        GRANT EXECUTE ON FUNCTION
            arcade.facelab_create_round(text, text),
            arcade.facelab_check(text, uuid, integer, smallint[]),
            arcade.facelab_get_round(text, uuid, text),
            arcade.facelab_cleanup()
        TO robotactic_app;
    END IF;
END
$runtime_access$;

RESET ROLE;

INSERT INTO public.schema_migrations(name) VALUES ('013_arcade_face_lab.sql');

-- Migration: 013_workshop_presenters.sql
CREATE TABLE IF NOT EXISTS workshop_presenters (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    workshop_id INTEGER NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (btrim(name) <> ''),
    is_public BOOLEAN NOT NULL DEFAULT FALSE,
    display_order INTEGER NOT NULL CHECK (display_order > 0)
);
CREATE INDEX IF NOT EXISTS workshop_presenters_workshop_idx ON workshop_presenters (workshop_id);
ALTER TABLE workshop_presenters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON workshop_presenters FROM PUBLIC;
DO $access$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON workshop_presenters FROM anon;
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON workshop_presenters FROM authenticated;
    END IF;
END
$access$;

-- Copy names and the visibility of each assignment. Contacts remain in the old tables.
INSERT INTO workshop_presenters (workshop_id, name, is_public, display_order)
SELECT ws.workshop_id, s.full_name, ws.is_public,
       row_number() OVER (PARTITION BY ws.workshop_id ORDER BY s.full_name, s.id)
FROM workshop_speakers ws JOIN speakers s ON s.id = ws.speaker_id
WHERE btrim(s.full_name) <> '';

-- Older free-text names did not have publication consent.
INSERT INTO workshop_presenters (workshop_id, name, is_public, display_order)
SELECT w.id, w.presenter_name, FALSE,
       1 + (SELECT COUNT(*) FROM workshop_presenters p WHERE p.workshop_id = w.id)
FROM workshops w
WHERE NULLIF(btrim(w.presenter_name), '') IS NOT NULL
  AND NOT EXISTS (SELECT FROM workshop_presenters p
                  WHERE p.workshop_id = w.id AND btrim(p.name) = btrim(w.presenter_name));

DELETE FROM admin_user_permissions WHERE scope = 'speakers';
ALTER TABLE admin_user_permissions DROP CONSTRAINT IF EXISTS admin_user_permissions_scope_check,
    ADD CONSTRAINT admin_user_permissions_scope_check
        CHECK (scope IN ('competitions', 'teams', 'workshops', 'projects', 'announcements', 'visitor-analytics'));

DO $retire$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'robotactic_app') THEN
        REVOKE ALL ON speakers, workshop_speakers FROM robotactic_app;
    END IF;
END
$retire$;

INSERT INTO public.schema_migrations(name) VALUES ('013_workshop_presenters.sql');

-- Migration: 014_sponsors_partners.sql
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

INSERT INTO public.schema_migrations(name) VALUES ('014_sponsors_partners.sql');

-- Migration: 015_sponsors_page_visibility.sql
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

INSERT INTO public.schema_migrations(name) VALUES ('015_sponsors_page_visibility.sql');

-- Migration: 016_member_recognition.sql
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

INSERT INTO public.schema_migrations(name) VALUES ('016_member_recognition.sql');

-- Migration: 017_arcade_facelab_five_levels.sql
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

INSERT INTO public.schema_migrations(name) VALUES ('017_arcade_facelab_five_levels.sql');

-- Owner role: createArcadeRoundOwner.sql
-- Run manually as the database administrator BEFORE migration 018, and only on a database where
-- that step has been approved (approved so far: local databases; production needs its own approval,
-- RELEASE-PLAN.md decision 16).
-- Creates the non-login owner of the competitive round storage and the `arcade_round` schema it owns.
-- Separate from arcade_facelab_owner, so a fault in one feature cannot reach the other's data.
-- No password, no data, no runtime grants. An existing role or schema makes the script fail.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE ROLE arcade_round_owner
    NOLOGIN
    NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT
    PASSWORD NULL;

-- PostgreSQL 16+ gives a CREATEROLE creator ADMIN on its new role, but no SET permission by default.
-- Let that administrator act as the owner when it applies migrations and operator functions
-- (SET ROLE), without inheriting the owner's rights. Direction is administrator -> owner, never the reverse.
DO $creator_access$
BEGIN
    IF current_setting('server_version_num')::integer >= 160000
       AND NOT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) THEN
        EXECUTE format('GRANT arcade_round_owner TO %I WITH SET TRUE', current_user);
        EXECUTE format('GRANT arcade_round_owner TO %I WITH INHERIT FALSE', current_user);
    END IF;
END
$creator_access$;

CREATE SCHEMA arcade_round AUTHORIZATION arcade_round_owner;
-- As the owner: a non-superuser administrator (Neon) may not revoke on a schema it does not own.
SET LOCAL ROLE arcade_round_owner;
REVOKE ALL ON SCHEMA arcade_round FROM PUBLIC;
RESET ROLE;

-- Migration: 018_arcade_round_storage.sql
-- Competitive round storage (RELEASE-PLAN.md stage A; STAGE-3-TECHNICAL-DESIGN.md revision 4, §3).
-- A round's rules run in the API (the games' own modules); the database stores what the API computed and
-- guards ownership, order (compare-and-set on the action number), expiry and size. The round's state is
-- stored encrypted: the database never holds a round key or readable hidden content.
-- The application (robotactic_app) can only EXECUTE the four functions granted at the end; it has no
-- table privileges. Requires the owner role and schema from database/createArcadeRoundOwner.sql.
-- This migration knows nothing about Circuit boards; the board pool is a later migration.
DO $require_owner$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'arcade_round_owner')
       OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'arcade_round') THEN
        RAISE EXCEPTION 'Run database/createArcadeRoundOwner.sql before migration 018.';
    END IF;
END
$require_owner$;

-- Everything below is created as, and owned by, the non-login owner role.
SET LOCAL ROLE arcade_round_owner;

-- Operating values. No row is inserted here: each value is set by an operator (set_limit), and a
-- function that needs a missing value answers 'not_configured'.
CREATE TABLE arcade_round.limits (
    name text PRIMARY KEY CHECK (name ~ '^[a-z][a-z_]{2,39}$'),
    value bigint NOT NULL CHECK (value >= 0)
);

-- Counters. 'stored_rounds' is the number of rows in arcade_round.rounds.
CREATE TABLE arcade_round.usage (
    name text PRIMARY KEY CHECK (pg_catalog.char_length(name) BETWEEN 1 AND 60),
    value bigint NOT NULL CHECK (value >= 0)
);
INSERT INTO arcade_round.usage (name, value) VALUES ('stored_rounds', 0);

CREATE TABLE arcade_round.rounds (
    round_id uuid PRIMARY KEY,
    owner_hash text NOT NULL CHECK (owner_hash ~ '^[0-9a-f]{64}$'),
    game text NOT NULL CHECK (game IN ('robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake')),
    level text NOT NULL CHECK (level IN ('trainee', 'engineer', 'expert', 'master', 'legend')),
    key_version smallint NOT NULL CHECK (key_version BETWEEN 1 AND 32767),
    n integer NOT NULL DEFAULT 0 CHECK (n BETWEEN 0 AND 20000),
    log_hash bytea NOT NULL CHECK (pg_catalog.octet_length(log_hash) = 32),
    state_enc bytea NOT NULL CHECK (pg_catalog.octet_length(state_enc) BETWEEN 29 AND 16384),
    done boolean NOT NULL DEFAULT false,
    result jsonb CHECK (result IS NULL OR (pg_catalog.jsonb_typeof(result) = 'object' AND pg_catalog.octet_length(result::text) <= 2048)),
    created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
    updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
    expires_at timestamptz NOT NULL,
    CHECK (done = (result IS NOT NULL))
);
CREATE INDEX rounds_owner_idx ON arcade_round.rounds (owner_hash, created_at);
CREATE INDEX rounds_expiry_idx ON arcade_round.rounds (expires_at);

-- The action log, one row per batch (500 is the outer bound; limits('batch_actions_max') applies inside it).
CREATE TABLE arcade_round.batches (
    round_id uuid NOT NULL REFERENCES arcade_round.rounds ON DELETE CASCADE,
    first_n integer NOT NULL,
    last_n integer NOT NULL,
    actions jsonb NOT NULL,
    received_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
    PRIMARY KEY (round_id, first_n),
    CHECK (first_n >= 1 AND last_n >= first_n AND last_n - first_n < 500)
);

-- The reveal log: which content items went out, after which action, when. Item names only, never values.
CREATE TABLE arcade_round.reveals (
    round_id uuid NOT NULL REFERENCES arcade_round.rounds ON DELETE CASCADE,
    after_n integer NOT NULL CHECK (after_n >= 0),
    items text[] NOT NULL,
    revealed_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
    PRIMARY KEY (round_id, after_n)
);

ALTER TABLE arcade_round.limits ENABLE ROW LEVEL SECURITY;  -- no policies: only the owner's functions reach rows
ALTER TABLE arcade_round.usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE arcade_round.rounds ENABLE ROW LEVEL SECURITY;
ALTER TABLE arcade_round.batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE arcade_round.reveals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA arcade_round FROM PUBLIC;

-- ── Internal helpers (never granted) ────────────────────────────────────────────────────────────

-- A fixed-code error, as Face Lab raises them: SQLSTATE P0001 with the code as the message.
CREATE FUNCTION arcade_round.fail(p_code text) RETURNS void
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = p_code;
END
$$;

-- An operating value, share-locked until the transaction ends (so it cannot change under the caller),
-- or 'not_configured' when no operator has set it.
CREATE FUNCTION arcade_round.require_limit(p_name text) RETURNS bigint
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_value bigint;
BEGIN
    SELECT l.value INTO v_value FROM arcade_round.limits AS l WHERE l.name = p_name FOR SHARE;
    IF NOT FOUND THEN
        PERFORM arcade_round.fail('not_configured');
    END IF;
    RETURN v_value;
END
$$;

-- Reveal item names: at most 32, each like 'orbSeeds:7' or 'orders:4', no duplicates.
CREATE FUNCTION arcade_round.reveals_ok(p_items text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT p_items IS NOT NULL
       AND pg_catalog.array_ndims(p_items) IS NOT DISTINCT FROM (CASE WHEN pg_catalog.cardinality(p_items) = 0 THEN NULL ELSE 1 END)
       AND pg_catalog.cardinality(p_items) <= 32
       AND NOT EXISTS (SELECT 1 FROM pg_catalog.unnest(p_items) AS item
                        WHERE item IS NULL OR pg_catalog.char_length(item) > 32 OR item !~ '^(orbSeeds|orders):[0-9]{1,5}$')
       AND (SELECT pg_catalog.count(DISTINCT item) FROM pg_catalog.unnest(p_items) AS item) = pg_catalog.cardinality(p_items)
$$;

CREATE FUNCTION arcade_round.round_args_ok(p_owner text, p_round uuid) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT p_owner IS NOT NULL AND p_owner ~ '^[0-9a-f]{64}$'
       AND p_round IS NOT NULL AND p_round::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
$$;

-- ── Runtime functions ───────────────────────────────────────────────────────────────────────────
-- Lock order in every function: owner advisory lock, limits rows (by name), rounds rows, usage rows.

-- Opens a round. One transaction: the owner's cap (the oldest live rounds beyond it are ended), the
-- insert and the stored-rounds ceiling. → the round's expiry.
CREATE FUNCTION arcade_round.open_round(p_owner text, p_round uuid, p_game text, p_level text,
    p_key_version smallint, p_state bytea, p_log_hash bytea, p_reveals text[])
RETURNS timestamptz
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s' AS $$
DECLARE
    v_cap bigint;
    v_lifetime bigint;
    v_ceiling bigint;
    v_expires timestamptz;
BEGIN
    IF NOT arcade_round.round_args_ok(p_owner, p_round)
       OR p_game IS NULL OR p_game NOT IN ('robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake')
       OR p_level IS NULL OR p_level NOT IN ('trainee', 'engineer', 'expert', 'master', 'legend')
       OR p_key_version IS NULL OR p_key_version < 1
       OR p_state IS NULL OR pg_catalog.octet_length(p_state) NOT BETWEEN 29 AND 16384
       OR p_log_hash IS NULL OR pg_catalog.octet_length(p_log_hash) <> 32
       OR NOT arcade_round.reveals_ok(p_reveals) THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('arcade_round.owner:' || p_owner, 0));

    v_cap := arcade_round.require_limit('owner_live_rounds_max');
    v_lifetime := arcade_round.require_limit('round_lifetime_seconds');
    v_ceiling := arcade_round.require_limit('stored_rounds_max');
    IF v_cap < 1 OR v_lifetime < 1 THEN
        PERFORM arcade_round.fail('not_configured');
    END IF;

    -- Keep the newest (cap − 1) live rounds; the new one makes the cap.
    UPDATE arcade_round.rounds AS r SET expires_at = pg_catalog.now(), updated_at = pg_catalog.now()
     WHERE r.round_id IN (
        SELECT live.round_id FROM arcade_round.rounds AS live
         WHERE live.owner_hash = p_owner AND live.expires_at > pg_catalog.now() AND NOT live.done
         ORDER BY live.created_at DESC, live.round_id DESC OFFSET (v_cap - 1));

    v_expires := pg_catalog.now() + pg_catalog.make_interval(secs => v_lifetime);
    BEGIN
        INSERT INTO arcade_round.rounds (round_id, owner_hash, game, level, key_version, n, log_hash, state_enc, expires_at)
        VALUES (p_round, p_owner, p_game, p_level, p_key_version, 0, p_log_hash, p_state, v_expires);
    EXCEPTION WHEN unique_violation THEN
        PERFORM arcade_round.fail('bad_request');
    END;
    IF pg_catalog.cardinality(p_reveals) > 0 THEN
        INSERT INTO arcade_round.reveals (round_id, after_n, items) VALUES (p_round, 0, p_reveals);
    END IF;

    -- The ceiling, last. A waiting caller re-checks the committed value, so the store never passes it.
    UPDATE arcade_round.usage AS u SET value = u.value + 1 WHERE u.name = 'stored_rounds' AND u.value < v_ceiling;
    IF NOT FOUND THEN
        PERFORM 1 FROM arcade_round.usage AS u WHERE u.name = 'stored_rounds';
        IF NOT FOUND THEN
            PERFORM arcade_round.fail('counter_missing');
        END IF;
        PERFORM arcade_round.fail('storage_full');
    END IF;
    RETURN v_expires;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'storage_busy';
END
$$;

-- The owner's live round, as stored (the state is ciphertext). Another owner's round is 'round_not_found'.
CREATE FUNCTION arcade_round.load_round(p_owner text, p_round uuid)
RETURNS TABLE (game text, level text, n integer, key_version smallint, log_hash bytea, state_enc bytea,
               done boolean, result jsonb, expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_round arcade_round.rounds%ROWTYPE;
BEGIN
    IF NOT arcade_round.round_args_ok(p_owner, p_round) THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    SELECT * INTO v_round FROM arcade_round.rounds AS r WHERE r.round_id = p_round;
    IF NOT FOUND OR v_round.owner_hash IS DISTINCT FROM p_owner THEN
        PERFORM arcade_round.fail('round_not_found');
    END IF;
    IF v_round.expires_at <= pg_catalog.clock_timestamp() THEN
        PERFORM arcade_round.fail('round_expired');
    END IF;
    game := v_round.game; level := v_round.level; n := v_round.n; key_version := v_round.key_version;
    log_hash := v_round.log_hash; state_enc := v_round.state_enc; done := v_round.done; result := v_round.result;
    expires_at := v_round.expires_at;
    RETURN NEXT;
END
$$;

-- Writes the next state, only if the round is still at p_expected_n (compare-and-set), with the batch's
-- actions and the names of the content it revealed. → the new action number.
CREATE FUNCTION arcade_round.commit_batch(p_owner text, p_round uuid, p_expected_n integer, p_state bytea,
    p_log_hash bytea, p_actions jsonb, p_reveals text[], p_done boolean, p_result jsonb)
RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s' AS $$
DECLARE
    v_max_actions bigint;
    v_max_bytes bigint;
    v_count integer;
    v_new_n integer;
    v_round arcade_round.rounds%ROWTYPE;
BEGIN
    IF NOT arcade_round.round_args_ok(p_owner, p_round)
       OR p_expected_n IS NULL OR p_expected_n < 0
       OR p_state IS NULL OR pg_catalog.octet_length(p_state) NOT BETWEEN 29 AND 16384
       OR p_log_hash IS NULL OR pg_catalog.octet_length(p_log_hash) <> 32
       OR p_actions IS NULL OR pg_catalog.jsonb_typeof(p_actions) <> 'array'
       OR NOT arcade_round.reveals_ok(p_reveals)
       OR p_done IS NULL OR p_done <> (p_result IS NOT NULL)
       OR (p_result IS NOT NULL AND (pg_catalog.jsonb_typeof(p_result) <> 'object' OR pg_catalog.octet_length(p_result::text) > 2048)) THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;

    -- Read without a lock: this is the busiest call, and a changed batch limit may apply from the next call.
    SELECT l.value INTO v_max_actions FROM arcade_round.limits AS l WHERE l.name = 'batch_actions_max';
    SELECT l.value INTO v_max_bytes FROM arcade_round.limits AS l WHERE l.name = 'batch_bytes_max';
    IF v_max_actions IS NULL OR v_max_bytes IS NULL THEN
        PERFORM arcade_round.fail('not_configured');
    END IF;

    v_count := pg_catalog.jsonb_array_length(p_actions);
    IF v_count < 1 OR v_count > LEAST(v_max_actions, 500) OR pg_catalog.octet_length(p_actions::text) > v_max_bytes
       OR p_expected_n + v_count > 20000
       OR EXISTS (
            SELECT 1 FROM pg_catalog.jsonb_array_elements(p_actions) WITH ORDINALITY AS a(item, ord)
             WHERE pg_catalog.jsonb_typeof(a.item) <> 'object'
                OR pg_catalog.jsonb_typeof(a.item -> 'n') IS DISTINCT FROM 'number'
                OR (a.item ->> 'n') IS DISTINCT FROM (p_expected_n + a.ord)::text
                OR pg_catalog.jsonb_typeof(a.item -> 'type') IS DISTINCT FROM 'string'
                OR pg_catalog.char_length(a.item ->> 'type') NOT BETWEEN 1 AND 16) THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    v_new_n := p_expected_n + v_count;

    UPDATE arcade_round.rounds AS r
       SET n = v_new_n, state_enc = p_state, log_hash = p_log_hash, done = p_done, result = p_result,
           updated_at = pg_catalog.now()
     WHERE r.round_id = p_round AND r.owner_hash = p_owner AND r.n = p_expected_n
       AND NOT r.done AND r.expires_at > pg_catalog.clock_timestamp();
    IF NOT FOUND THEN
        SELECT * INTO v_round FROM arcade_round.rounds AS r WHERE r.round_id = p_round;
        IF NOT FOUND OR v_round.owner_hash IS DISTINCT FROM p_owner THEN
            PERFORM arcade_round.fail('round_not_found');
        ELSIF v_round.expires_at <= pg_catalog.clock_timestamp() THEN
            PERFORM arcade_round.fail('round_expired');
        ELSIF v_round.done THEN
            PERFORM arcade_round.fail('round_complete');
        END IF;
        PERFORM arcade_round.fail('out_of_order');
    END IF;

    INSERT INTO arcade_round.batches (round_id, first_n, last_n, actions) VALUES (p_round, p_expected_n + 1, v_new_n, p_actions);
    IF pg_catalog.cardinality(p_reveals) > 0 THEN
        INSERT INTO arcade_round.reveals (round_id, after_n, items) VALUES (p_round, v_new_n, p_reveals);
    END IF;
    RETURN v_new_n;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'storage_busy';
END
$$;

-- Deletes rounds past expiry + retention, at most p_limit, and lowers the stored-rounds counter.
-- No advisory lock; busy rows are skipped. → how many were deleted, and whether the counter had drifted.
CREATE FUNCTION arcade_round.cleanup_rounds(p_limit integer)
RETURNS TABLE (deleted integer, drift boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s' AS $$
DECLARE
    v_retention bigint;
    v_deleted integer;
    v_counter bigint;
BEGIN
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 1000 THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    v_retention := arcade_round.require_limit('retention_seconds');

    WITH victims AS (
        SELECT r.round_id FROM arcade_round.rounds AS r
         WHERE r.expires_at < pg_catalog.now() - pg_catalog.make_interval(secs => v_retention)
         ORDER BY r.expires_at LIMIT p_limit FOR UPDATE SKIP LOCKED)
    DELETE FROM arcade_round.rounds AS r USING victims WHERE r.round_id = victims.round_id;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;

    drift := false;
    IF v_deleted > 0 THEN
        SELECT u.value INTO v_counter FROM arcade_round.usage AS u WHERE u.name = 'stored_rounds' FOR UPDATE;
        IF NOT FOUND THEN
            drift := true;
        ELSE
            drift := v_counter < v_deleted;  -- never below zero: the counter was wrong, say so
            UPDATE arcade_round.usage AS u SET value = GREATEST(v_counter - v_deleted, 0) WHERE u.name = 'stored_rounds';
        END IF;
        IF drift THEN
            INSERT INTO arcade_round.usage (name, value) VALUES ('stored_rounds_drift', 1)
            ON CONFLICT (name) DO UPDATE SET value = 1;
        END IF;
    END IF;
    deleted := v_deleted;
    RETURN NEXT;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'storage_busy';
END
$$;

-- ── Operator functions (no grant: an administrator runs them after SET ROLE arcade_round_owner) ──

-- Sets an operating value; NULL removes it (the functions that need it then answer 'not_configured').
CREATE FUNCTION arcade_round.set_limit(p_name text, p_value bigint) RETURNS void
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF p_name IS NULL OR p_name !~ '^[a-z][a-z_]{2,39}$' OR p_value < 0 THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    IF p_value IS NULL THEN
        DELETE FROM arcade_round.limits AS l WHERE l.name = p_name;
    ELSE
        INSERT INTO arcade_round.limits (name, value) VALUES (p_name, p_value)
        ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value;
    END IF;
END
$$;

-- The stored-rounds counter beside the real number of rows, without changing anything.
CREATE FUNCTION arcade_round.usage_report()
RETURNS TABLE (counter bigint, actual bigint, drift_flag boolean)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT (SELECT u.value FROM arcade_round.usage AS u WHERE u.name = 'stored_rounds'),
           (SELECT pg_catalog.count(*) FROM arcade_round.rounds),
           EXISTS (SELECT 1 FROM arcade_round.usage AS u WHERE u.name = 'stored_rounds_drift' AND u.value > 0)
$$;

-- Sets the stored-rounds counter from a count of the table (after direct edits or a restore). → the count.
CREATE FUNCTION arcade_round.recount_usage() RETURNS bigint
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_actual bigint;
BEGIN
    LOCK TABLE arcade_round.rounds IN SHARE MODE;  -- no open or cleanup can change the count meanwhile
    SELECT pg_catalog.count(*) INTO v_actual FROM arcade_round.rounds;
    INSERT INTO arcade_round.usage (name, value) VALUES ('stored_rounds', v_actual)
    ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value;
    DELETE FROM arcade_round.usage AS u WHERE u.name = 'stored_rounds_drift';
    RETURN v_actual;
END
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA arcade_round FROM PUBLIC;
-- Global (not per-schema) default: a per-schema REVOKE cannot remove PUBLIC's built-in EXECUTE.
ALTER DEFAULT PRIVILEGES FOR ROLE arcade_round_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- The runtime role may call the four entry points and nothing else (it exists wherever the API runs).
DO $runtime_access$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'robotactic_app') THEN
        GRANT USAGE ON SCHEMA arcade_round TO robotactic_app;
        GRANT EXECUTE ON FUNCTION
            arcade_round.open_round(text, uuid, text, text, smallint, bytea, bytea, text[]),
            arcade_round.load_round(text, uuid),
            arcade_round.commit_batch(text, uuid, integer, bytea, bytea, jsonb, text[], boolean, jsonb),
            arcade_round.cleanup_rounds(integer)
        TO robotactic_app;
    END IF;
END
$runtime_access$;

RESET ROLE;

INSERT INTO public.schema_migrations(name) VALUES ('018_arcade_round_storage.sql');

-- Migration: 019_arcade_circuit_board_pool.sql
-- Circuit Rush board pool for Master and Legend (RELEASE-PLAN.md stage B and decision 2;
-- STAGE-3-TECHNICAL-DESIGN.md §5, with the symmetric pool key of decision 2).
-- Boards are generated offline, validated, and encrypted with the pool key before they reach the
-- database; the database stores ciphertext only and never sees a board or the key. Each board is
-- played by one round at most (single use). Requires migration 018.
DO $require_018$
BEGIN
    -- Catalog lookups, not to_regclass: the administrator applying this need not have USAGE on the owner's schema (Neon).
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'arcade_round_owner')
       OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'arcade_round' AND c.relname = 'rounds') THEN
        RAISE EXCEPTION 'Run database/createArcadeRoundOwner.sql and migration 018 before migration 019.';
    END IF;
END
$require_018$;

SET LOCAL ROLE arcade_round_owner;

-- The pool keys by id and state; never key material. Only 'active' keys' boards can be reserved.
CREATE TABLE arcade_round.pool_keys (
    key_id text PRIMARY KEY CHECK (key_id ~ '^p[0-9]{1,4}$'),
    status text NOT NULL CHECK (status IN ('pending', 'active', 'retired')),
    retired_reason text CHECK (retired_reason IN ('rotated', 'compromised', 'lost')),
    registered_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
    activated_at timestamptz,
    retired_at timestamptz,
    CHECK ((status = 'retired') = (retired_reason IS NOT NULL))
);

-- One row per imported file: a file can be imported once.
CREATE TABLE arcade_round.pool_batches (
    batch_id text PRIMARY KEY CHECK (batch_id ~ '^[a-z0-9-]{1,40}$'),
    key_id text NOT NULL REFERENCES arcade_round.pool_keys,
    record_count integer NOT NULL CHECK (record_count BETWEEN 1 AND 500),
    imported_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

CREATE TABLE arcade_round.circuit_boards (
    board_id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    level text NOT NULL CHECK (level IN ('master', 'legend')),
    pick_key bigint NOT NULL CHECK (pick_key BETWEEN 0 AND 4294967295),
    batch_id text NOT NULL REFERENCES arcade_round.pool_batches,
    key_id text NOT NULL REFERENCES arcade_round.pool_keys,
    dedup_tag bytea NOT NULL CHECK (pg_catalog.octet_length(dedup_tag) = 32),
    iv bytea NOT NULL CHECK (pg_catalog.octet_length(iv) = 12),
    ct bytea NOT NULL CHECK (pg_catalog.octet_length(ct) BETWEEN 216 AND 4112),
    imported_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
    reserved_round uuid UNIQUE,
    reserved_owner text CHECK (reserved_owner ~ '^[0-9a-f]{64}$'),
    reserved_at timestamptz,
    opened_at timestamptz,
    quarantined_at timestamptz,
    quarantined_round uuid,
    quarantine_reason text CHECK (quarantine_reason IN ('decrypt', 'format', 'rules', 'key')),
    retired_at timestamptz,
    retired_reason text CHECK (pg_catalog.char_length(retired_reason) <= 40),
    UNIQUE (key_id, dedup_tag),
    CHECK ((reserved_round IS NULL) = (reserved_owner IS NULL) AND (reserved_round IS NULL) = (reserved_at IS NULL)),
    CHECK (opened_at IS NULL OR reserved_round IS NOT NULL),
    CHECK ((quarantined_at IS NULL) = (quarantine_reason IS NULL))
);
CREATE INDEX circuit_boards_pick_idx ON arcade_round.circuit_boards (level, pick_key, board_id)
    WHERE reserved_round IS NULL AND retired_at IS NULL AND quarantined_at IS NULL;
CREATE INDEX circuit_boards_owner_idx ON arcade_round.circuit_boards (reserved_owner)
    WHERE reserved_round IS NOT NULL AND opened_at IS NULL;
CREATE INDEX circuit_boards_reserved_idx ON arcade_round.circuit_boards (level, reserved_at)
    WHERE reserved_round IS NOT NULL;

-- A round may carry the board it was opened with; a board belongs to one round at most.
ALTER TABLE arcade_round.rounds ADD COLUMN board_id uuid;
ALTER TABLE arcade_round.rounds ADD CONSTRAINT rounds_board_fk
    FOREIGN KEY (board_id) REFERENCES arcade_round.circuit_boards (board_id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX rounds_board_once ON arcade_round.rounds (board_id) WHERE board_id IS NOT NULL;

ALTER TABLE arcade_round.pool_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE arcade_round.pool_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE arcade_round.circuit_boards ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON arcade_round.pool_keys, arcade_round.pool_batches, arcade_round.circuit_boards FROM PUBLIC;

-- ── Internal helpers (never granted) ────────────────────────────────────────────────────────────

-- The competition's day for daily pool limits: the calendar day in Riyadh (UTC+3, no daylight saving).
CREATE FUNCTION arcade_round.pool_day(p_at timestamptz) RETURNS date
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT (p_at AT TIME ZONE 'Asia/Riyadh')::date
$$;

-- Level advisory locks. Callers that need both take 'legend' first, then 'master' (lock rank 2).
CREATE FUNCTION arcade_round.lock_level(p_level text) RETURNS void
LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
    SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('arcade_round.pool:' || p_level, 0))
$$;
CREATE FUNCTION arcade_round.lock_both_levels() RETURNS void
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM arcade_round.lock_level('legend');
    PERFORM arcade_round.lock_level('master');
END
$$;

CREATE FUNCTION arcade_round.key_ids_ok(p_key_ids text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT p_key_ids IS NOT NULL AND pg_catalog.cardinality(p_key_ids) BETWEEN 1 AND 4
       AND pg_catalog.array_ndims(p_key_ids) = 1
       AND NOT EXISTS (SELECT 1 FROM pg_catalog.unnest(p_key_ids) AS k WHERE k IS NULL OR k !~ '^p[0-9]{1,4}$')
$$;

-- ── Runtime functions ───────────────────────────────────────────────────────────────────────────
-- Lock order: owner advisory lock, level advisory lock(s), limits rows (by name), pool_keys,
-- circuit_boards rows, rounds rows, usage rows. No function takes a lock of a lower rank after a higher one.

-- Reserves one board for a round about to be opened and returns its encrypted record.
-- p_pick: the round's own sub-seed (the caller cannot choose a board); p_key_ids: the pool keys the
-- caller can decrypt. The same round asking again gets the same board.
CREATE FUNCTION arcade_round.reserve_circuit_board(p_owner text, p_round uuid, p_level text, p_pick bigint, p_key_ids text[])
RETURNS TABLE (board_id uuid, key_id text, dedup_tag bytea, iv bytea, ct bytea, low_water boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s' AS $$
DECLARE
    v_owner_max bigint;
    v_low_water bigint;
    v_outstanding_max bigint;
    v_day_max bigint;
    v_minute_max bigint;
    v_board arcade_round.circuit_boards%ROWTYPE;
    v_id uuid;
    v_counter text;
BEGIN
    IF NOT arcade_round.round_args_ok(p_owner, p_round)
       OR p_level IS NULL OR p_level NOT IN ('master', 'legend')
       OR p_pick IS NULL OR p_pick NOT BETWEEN 0 AND 4294967295
       OR NOT arcade_round.key_ids_ok(p_key_ids) THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('arcade_round.owner:' || p_owner, 0));
    PERFORM arcade_round.lock_level(p_level);

    -- By name, ascending.
    v_owner_max := arcade_round.require_limit('owner_unopened_reservations_max');
    v_low_water := arcade_round.require_limit('pool_low_water');
    v_outstanding_max := arcade_round.require_limit('pool_outstanding_max');
    v_day_max := arcade_round.require_limit('pool_per_day_max');
    v_minute_max := arcade_round.require_limit('pool_per_minute_max');

    -- Retry-safe: the same round asking again gets the same board (no new count).
    SELECT * INTO v_board FROM arcade_round.circuit_boards AS b
     WHERE b.reserved_round = p_round AND b.reserved_owner = p_owner AND b.opened_at IS NULL
       AND b.quarantined_at IS NULL AND b.retired_at IS NULL AND b.level = p_level;
    IF FOUND THEN
        board_id := v_board.board_id; key_id := v_board.key_id; dedup_tag := v_board.dedup_tag;
        iv := v_board.iv; ct := v_board.ct; low_water := false;
        RETURN NEXT;
        RETURN;
    END IF;

    -- The owner's unopened reservations, across both levels (serialised by the owner lock).
    IF (SELECT pg_catalog.count(*) FROM arcade_round.circuit_boards AS b
         WHERE b.reserved_owner = p_owner AND b.opened_at IS NULL AND b.retired_at IS NULL) >= v_owner_max THEN
        PERFORM arcade_round.fail('too_many_rounds');
    END IF;
    -- The level's ceilings (serialised by the level lock).
    IF (SELECT pg_catalog.count(*) FROM arcade_round.circuit_boards AS b
         WHERE b.level = p_level AND b.reserved_round IS NOT NULL AND b.opened_at IS NULL AND b.retired_at IS NULL) >= v_outstanding_max
       OR (SELECT pg_catalog.count(*) FROM arcade_round.circuit_boards AS b
         WHERE b.level = p_level AND b.reserved_at > pg_catalog.now() - interval '60 seconds') >= v_minute_max THEN
        PERFORM arcade_round.fail('pool_busy');
    END IF;

    -- The first eligible board at or after the round's pick, wrapping round to the smallest.
    SELECT b.board_id INTO v_id FROM arcade_round.circuit_boards AS b
      JOIN arcade_round.pool_keys AS k ON k.key_id = b.key_id
     WHERE b.level = p_level AND b.reserved_round IS NULL AND b.retired_at IS NULL AND b.quarantined_at IS NULL
       AND k.status = 'active' AND b.key_id = ANY (p_key_ids)
     ORDER BY (b.pick_key < p_pick), b.pick_key, b.board_id
     LIMIT 1;
    IF v_id IS NULL THEN
        IF EXISTS (SELECT 1 FROM arcade_round.circuit_boards AS b JOIN arcade_round.pool_keys AS k ON k.key_id = b.key_id
                    WHERE b.level = p_level AND b.reserved_round IS NULL AND b.retired_at IS NULL AND b.quarantined_at IS NULL
                      AND k.status = 'active') THEN
            PERFORM arcade_round.fail('pool_key_unavailable');
        END IF;
        PERFORM arcade_round.fail('pool_exhausted');
    END IF;

    UPDATE arcade_round.circuit_boards AS b
       SET reserved_round = p_round, reserved_owner = p_owner, reserved_at = pg_catalog.now()
     WHERE b.board_id = v_id AND b.reserved_round IS NULL
    RETURNING * INTO v_board;
    IF NOT FOUND THEN
        PERFORM arcade_round.fail('pool_busy');  -- cannot happen under the level lock; kept as a guard
    END IF;

    -- The day's counter, last (Riyadh day).
    v_counter := 'pool:' || p_level || ':' || arcade_round.pool_day(pg_catalog.now())::text;
    INSERT INTO arcade_round.usage (name, value) VALUES (v_counter, 0) ON CONFLICT (name) DO NOTHING;
    UPDATE arcade_round.usage AS u SET value = u.value + 1 WHERE u.name = v_counter AND u.value < v_day_max;
    IF NOT FOUND THEN
        PERFORM arcade_round.fail('pool_day_limit');
    END IF;

    board_id := v_board.board_id; key_id := v_board.key_id; dedup_tag := v_board.dedup_tag;
    iv := v_board.iv; ct := v_board.ct;
    low_water := (SELECT pg_catalog.count(*) FROM arcade_round.circuit_boards AS b
                    JOIN arcade_round.pool_keys AS k ON k.key_id = b.key_id
                   WHERE b.level = p_level AND b.reserved_round IS NULL AND b.retired_at IS NULL
                     AND b.quarantined_at IS NULL AND k.status = 'active') < v_low_water;
    RETURN NEXT;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'pool_busy';
END
$$;

-- Opens the Circuit round on the board reserved for exactly this owner and round, and marks the board
-- used. Admission (owner cap, stored-rounds ceiling) is migration 018's open_round, in the same transaction.
CREATE FUNCTION arcade_round.open_circuit_round(p_owner text, p_round uuid, p_level text, p_key_version smallint,
    p_state bytea, p_log_hash bytea, p_reveals text[], p_board uuid)
RETURNS timestamptz
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s' AS $$
DECLARE
    v_board arcade_round.circuit_boards%ROWTYPE;
    v_expires timestamptz;
BEGIN
    IF NOT arcade_round.round_args_ok(p_owner, p_round) OR p_level IS NULL OR p_level NOT IN ('master', 'legend') OR p_board IS NULL THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('arcade_round.owner:' || p_owner, 0));
    PERFORM arcade_round.lock_level(p_level);
    -- The limits open_round needs, share-locked here so that no lock of a lower rank follows the board row.
    PERFORM arcade_round.require_limit('owner_live_rounds_max');
    PERFORM arcade_round.require_limit('round_lifetime_seconds');
    PERFORM arcade_round.require_limit('stored_rounds_max');

    SELECT b.* INTO v_board FROM arcade_round.circuit_boards AS b
      JOIN arcade_round.pool_keys AS k ON k.key_id = b.key_id
     WHERE b.board_id = p_board AND b.level = p_level AND b.reserved_round = p_round AND b.reserved_owner = p_owner
       AND b.opened_at IS NULL AND b.quarantined_at IS NULL AND b.retired_at IS NULL AND k.status = 'active'
       FOR UPDATE OF b;
    IF NOT FOUND THEN
        PERFORM arcade_round.fail('round_not_found');  -- the caller starts again from a new reservation
    END IF;

    v_expires := arcade_round.open_round(p_owner, p_round, 'circuit-rush', p_level, p_key_version, p_state, p_log_hash, p_reveals);
    UPDATE arcade_round.rounds AS r SET board_id = p_board WHERE r.round_id = p_round;
    UPDATE arcade_round.circuit_boards AS b SET opened_at = pg_catalog.now() WHERE b.board_id = p_board;
    RETURN v_expires;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'storage_busy';
END
$$;

-- Sets aside the board reserved for this owner and round when its record could not be used (it could
-- not be decrypted, or the board breaks the rules). Only that board; reversible by the operator.
CREATE FUNCTION arcade_round.quarantine_reserved_board(p_owner text, p_round uuid, p_level text, p_board uuid, p_reason text)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s' AS $$
BEGIN
    IF NOT arcade_round.round_args_ok(p_owner, p_round) OR p_level IS NULL OR p_level NOT IN ('master', 'legend')
       OR p_board IS NULL OR p_reason IS NULL OR p_reason NOT IN ('decrypt', 'format', 'rules', 'key') THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('arcade_round.owner:' || p_owner, 0));
    PERFORM arcade_round.lock_level(p_level);
    UPDATE arcade_round.circuit_boards AS b
       SET quarantined_at = pg_catalog.now(), quarantine_reason = p_reason, quarantined_round = p_round,
           reserved_round = NULL, reserved_owner = NULL, reserved_at = NULL
     WHERE b.board_id = p_board AND b.level = p_level AND b.reserved_round = p_round AND b.reserved_owner = p_owner
       AND b.opened_at IS NULL AND b.quarantined_at IS NULL AND b.retired_at IS NULL;
    IF NOT FOUND THEN
        PERFORM arcade_round.fail('round_not_found');
    END IF;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'pool_busy';
END
$$;

-- Returns to the pool reservations that were never opened and are older than reservation_stale_seconds.
-- Nothing was ever shown for such a board, so single use is kept. → how many were released.
CREATE FUNCTION arcade_round.release_stale_reservations(p_limit integer) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s' AS $$
DECLARE
    v_stale bigint;
    v_released integer;
BEGIN
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 1000 THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    PERFORM arcade_round.lock_both_levels();
    v_stale := arcade_round.require_limit('reservation_stale_seconds');
    UPDATE arcade_round.circuit_boards AS b SET reserved_round = NULL, reserved_owner = NULL, reserved_at = NULL
     WHERE b.board_id IN (
        SELECT s.board_id FROM arcade_round.circuit_boards AS s
         WHERE s.reserved_round IS NOT NULL AND s.opened_at IS NULL AND s.quarantined_at IS NULL AND s.retired_at IS NULL
           AND s.reserved_at < pg_catalog.now() - pg_catalog.make_interval(secs => v_stale)
         ORDER BY s.reserved_at LIMIT p_limit FOR UPDATE);
    GET DIAGNOSTICS v_released = ROW_COUNT;
    RETURN v_released;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'pool_busy';
END
$$;

-- ── Operator functions (no grant: an administrator runs them after SET ROLE arcade_round_owner) ──

CREATE FUNCTION arcade_round.register_pool_key(p_key_id text) RETURNS void
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF p_key_id IS NULL OR p_key_id !~ '^p[0-9]{1,4}$' THEN PERFORM arcade_round.fail('bad_request'); END IF;
    PERFORM arcade_round.lock_both_levels();
    INSERT INTO arcade_round.pool_keys (key_id, status) VALUES (p_key_id, 'pending');
EXCEPTION WHEN unique_violation THEN
    PERFORM arcade_round.fail('bad_request');
END
$$;

CREATE FUNCTION arcade_round.activate_pool_key(p_key_id text) RETURNS void
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    PERFORM arcade_round.lock_both_levels();
    UPDATE arcade_round.pool_keys AS k SET status = 'active', activated_at = pg_catalog.now()
     WHERE k.key_id = p_key_id AND k.status = 'pending';
    IF NOT FOUND THEN PERFORM arcade_round.fail('bad_request'); END IF;
END
$$;

-- Retires a key for good: no import, no reservation, and every board under it that was not opened
-- (unreserved or reserved) is retired. Opened rounds keep their board in their own state.
-- → how many boards were retired.
CREATE FUNCTION arcade_round.retire_pool_key(p_key_id text, p_reason text) RETURNS integer
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_retired integer;
BEGIN
    IF p_reason IS NULL OR p_reason NOT IN ('rotated', 'compromised', 'lost') THEN PERFORM arcade_round.fail('bad_request'); END IF;
    PERFORM arcade_round.lock_both_levels();
    UPDATE arcade_round.pool_keys AS k SET status = 'retired', retired_reason = p_reason, retired_at = pg_catalog.now()
     WHERE k.key_id = p_key_id AND k.status <> 'retired';
    IF NOT FOUND THEN PERFORM arcade_round.fail('bad_request'); END IF;
    UPDATE arcade_round.circuit_boards AS b SET retired_at = pg_catalog.now(), retired_reason = 'key_' || p_reason
     WHERE b.key_id = p_key_id AND b.opened_at IS NULL AND b.retired_at IS NULL;
    GET DIAGNOSTICS v_retired = ROW_COUNT;
    RETURN v_retired;
END
$$;

-- Imports one file: { "batchId", "keyId", "records": [{ "level", "dedupTag", "iv", "ct" }] } with binary
-- fields in base64. Only ciphertext arrives; the database checks the shape and lengths, not the content
-- (the API decrypts and re-validates every board before use). Duplicates (same key, same tag) are skipped.
-- → (inserted, duplicates).
CREATE FUNCTION arcade_round.import_circuit_boards(p_batch jsonb)
RETURNS TABLE (inserted integer, duplicates integer)
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_batch text;
    v_key text;
    v_count integer;
    v_inserted integer;
BEGIN
    IF p_batch IS NULL OR pg_catalog.jsonb_typeof(p_batch) <> 'object' OR pg_catalog.octet_length(p_batch::text) > 2097152
       OR pg_catalog.jsonb_typeof(p_batch -> 'records') IS DISTINCT FROM 'array' THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    v_batch := p_batch ->> 'batchId';
    v_key := p_batch ->> 'keyId';
    v_count := pg_catalog.jsonb_array_length(p_batch -> 'records');
    IF v_batch IS NULL OR v_batch !~ '^[a-z0-9-]{1,40}$' OR v_key IS NULL OR v_count NOT BETWEEN 1 AND 500 THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    PERFORM arcade_round.lock_both_levels();
    IF NOT EXISTS (SELECT 1 FROM arcade_round.pool_keys AS k WHERE k.key_id = v_key AND k.status IN ('pending', 'active')) THEN
        PERFORM arcade_round.fail('bad_request');  -- unknown or retired key
    END IF;
    BEGIN
        INSERT INTO arcade_round.pool_batches (batch_id, key_id, record_count) VALUES (v_batch, v_key, v_count);
    EXCEPTION WHEN unique_violation THEN
        PERFORM arcade_round.fail('bad_request');  -- this file was already imported
    END;
    BEGIN
        WITH incoming AS (
            SELECT r.item ->> 'level' AS level,
                   pg_catalog.decode(r.item ->> 'dedupTag', 'base64') AS dedup_tag,
                   pg_catalog.decode(r.item ->> 'iv', 'base64') AS iv,
                   pg_catalog.decode(r.item ->> 'ct', 'base64') AS ct
              FROM pg_catalog.jsonb_array_elements(p_batch -> 'records') AS r(item))
        INSERT INTO arcade_round.circuit_boards (level, pick_key, batch_id, key_id, dedup_tag, iv, ct)
        SELECT i.level, pg_catalog.floor(pg_catalog.random() * 4294967296)::bigint, v_batch, v_key, i.dedup_tag, i.iv, i.ct
          FROM incoming AS i
        ON CONFLICT (key_id, dedup_tag) DO NOTHING;
        GET DIAGNOSTICS v_inserted = ROW_COUNT;
    EXCEPTION WHEN invalid_parameter_value OR check_violation OR not_null_violation OR invalid_text_representation THEN
        PERFORM arcade_round.fail('bad_request');  -- a field is missing, not base64, or of the wrong length
    END;
    IF EXISTS (SELECT 1 FROM pg_catalog.jsonb_array_elements(p_batch -> 'records') AS r(item)
                WHERE pg_catalog.jsonb_typeof(r.item) <> 'object'
                   OR (SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(r.item)) <> 4) THEN
        PERFORM arcade_round.fail('bad_request');  -- unknown fields
    END IF;
    inserted := v_inserted;
    duplicates := v_count - v_inserted;
    RETURN NEXT;
END
$$;

-- A board set aside by quarantine: 'retire' it for good, or 'restore' it to the pool.
CREATE FUNCTION arcade_round.review_quarantine(p_board uuid, p_action text) RETURNS void
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF p_action IS NULL OR p_action NOT IN ('retire', 'restore') THEN PERFORM arcade_round.fail('bad_request'); END IF;
    PERFORM arcade_round.lock_both_levels();
    UPDATE arcade_round.circuit_boards AS b
       SET retired_at = CASE WHEN p_action = 'retire' THEN pg_catalog.now() END,
           retired_reason = CASE WHEN p_action = 'retire' THEN 'quarantine_' || b.quarantine_reason END,
           quarantined_at = NULL, quarantine_reason = NULL
     WHERE b.board_id = p_board AND b.quarantined_at IS NOT NULL AND b.retired_at IS NULL;
    IF NOT FOUND THEN PERFORM arcade_round.fail('bad_request'); END IF;
END
$$;

-- Counts per level and key, never boards.
CREATE FUNCTION arcade_round.pool_status()
RETURNS TABLE (level text, key_id text, key_status text, eligible bigint, reserved bigint, opened bigint, quarantined bigint, retired bigint)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT b.level, b.key_id, k.status,
           pg_catalog.count(*) FILTER (WHERE b.reserved_round IS NULL AND b.retired_at IS NULL AND b.quarantined_at IS NULL),
           pg_catalog.count(*) FILTER (WHERE b.reserved_round IS NOT NULL AND b.opened_at IS NULL AND b.retired_at IS NULL),
           pg_catalog.count(*) FILTER (WHERE b.opened_at IS NOT NULL),
           pg_catalog.count(*) FILTER (WHERE b.quarantined_at IS NOT NULL),
           pg_catalog.count(*) FILTER (WHERE b.retired_at IS NOT NULL)
      FROM arcade_round.circuit_boards AS b JOIN arcade_round.pool_keys AS k ON k.key_id = b.key_id
     GROUP BY b.level, b.key_id, k.status
     ORDER BY b.level, b.key_id
$$;

-- Removes daily pool counters of Riyadh days before p_before. → how many rows.
CREATE FUNCTION arcade_round.prune_usage(p_before date) RETURNS integer
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_deleted integer;
BEGIN
    IF p_before IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    DELETE FROM arcade_round.usage AS u
     WHERE u.name ~ '^pool:(master|legend):[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       AND pg_catalog.substring(u.name, '[0-9]{4}-[0-9]{2}-[0-9]{2}$')::date < p_before;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    RETURN v_deleted;
END
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA arcade_round FROM PUBLIC;

-- The runtime role gains four entry points (migration 018 granted the other four).
DO $runtime_access$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'robotactic_app') THEN
        GRANT EXECUTE ON FUNCTION
            arcade_round.reserve_circuit_board(text, uuid, text, bigint, text[]),
            arcade_round.open_circuit_round(text, uuid, text, smallint, bytea, bytea, text[], uuid),
            arcade_round.quarantine_reserved_board(text, uuid, text, uuid, text),
            arcade_round.release_stale_reservations(integer)
        TO robotactic_app;
    END IF;
END
$runtime_access$;

RESET ROLE;

INSERT INTO public.schema_migrations(name) VALUES ('019_arcade_circuit_board_pool.sql');

-- Migration: 020_arcade_league_players.sql
-- League players: guest identity with a nickname and a Player Code (RELEASE-PLAN.md stage C;
-- COMPETITIVE-LEAGUE-DESIGN.md C37, C79, C82; DECISION-LOG D30; release decision 5).
-- The Player Code is generated and shown by the API once; the database stores only its keyed hash
-- (HMAC with a server secret the database never sees). No function returns the hash, and nothing
-- here can show or re-issue a code. A device is bound by the SHA-256 of its signed cookie id only.
-- Attempt limits are counted here, so they hold across every Worker isolate. Requires migration 018.
DO $require_018$
BEGIN
    -- Catalog lookups, not to_regclass: the administrator applying this need not have USAGE on the owner's schema (Neon).
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'arcade_round_owner')
       OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'arcade_round' AND c.relname = 'limits') THEN
        RAISE EXCEPTION 'Run database/createArcadeRoundOwner.sql and migration 018 before migration 020.';
    END IF;
END
$require_018$;

SET LOCAL ROLE arcade_round_owner;

-- The comparison key of a nickname: the same name in another case, or with another form of the same
-- Arabic letter, is the same name. Used for uniqueness and reserved names.
CREATE FUNCTION arcade_round.nickname_key(p_nickname text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT pg_catalog.lower(pg_catalog.translate(p_nickname, 'أإآٱىةؤئ٠١٢٣٤٥٦٧٨٩', 'اااايهوي0123456789'))
$$;

-- C37: Arabic letters or English letters, plus digits and underscore, 3–16 characters, the two scripts
-- not mixed. At least one letter.
CREATE FUNCTION arcade_round.nickname_ok(p_nickname text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT p_nickname IS NOT NULL AND (
        (p_nickname ~ '^[A-Za-z0-9_٠-٩]{3,16}$' AND p_nickname ~ '[A-Za-z]')
     OR (p_nickname ~ '^[ء-غف-ي0-9_٠-٩]{3,16}$' AND p_nickname ~ '[ء-غف-ي]'))
$$;

CREATE TABLE arcade_round.players (
    player_id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    nickname text NOT NULL CHECK (arcade_round.nickname_ok(nickname)),
    nickname_key text NOT NULL UNIQUE CHECK (nickname_key = arcade_round.nickname_key(nickname)),
    code_hash bytea NOT NULL UNIQUE CHECK (pg_catalog.octet_length(code_hash) = 32),
    device_hash text UNIQUE CHECK (device_hash ~ '^[0-9a-f]{64}$'),
    created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
    device_bound_at timestamptz,
    restored_count integer NOT NULL DEFAULT 0
);

-- Names no player may take (compared by nickname_key). Operators may add more.
CREATE TABLE arcade_round.reserved_nicknames (
    nickname_key text PRIMARY KEY CHECK (pg_catalog.char_length(nickname_key) BETWEEN 1 AND 16)
);
INSERT INTO arcade_round.reserved_nicknames (nickname_key)
SELECT arcade_round.nickname_key(name) FROM pg_catalog.unnest(ARRAY[
    'admin', 'administrator', 'moderator', 'mod', 'support', 'system', 'official', 'staff', 'owner', 'root',
    'robotactic', 'robo_tactic', 'null', 'undefined', 'anonymous', 'guest',
    'مشرف', 'ادمن', 'الادارة', 'الإدارة', 'روبوتاكتيك', 'الدعم', 'المنظم', 'المنظمون']) AS name
ON CONFLICT DO NOTHING;

-- Attempt counters per fixed window. Names carry only HMAC network keys and nickname keys, never an IP.
CREATE TABLE arcade_round.rate_counters (
    name text NOT NULL CHECK (pg_catalog.char_length(name) BETWEEN 1 AND 120),
    window_start timestamptz NOT NULL,
    value integer NOT NULL CHECK (value >= 0),
    PRIMARY KEY (name, window_start)
);
CREATE INDEX rate_counters_window_idx ON arcade_round.rate_counters (window_start);

ALTER TABLE arcade_round.players ENABLE ROW LEVEL SECURITY;
ALTER TABLE arcade_round.reserved_nicknames ENABLE ROW LEVEL SECURITY;
ALTER TABLE arcade_round.rate_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON arcade_round.players, arcade_round.reserved_nicknames, arcade_round.rate_counters FROM PUBLIC;

-- ── Internal helpers (never granted) ────────────────────────────────────────────────────────────

-- Counts one attempt in the current window and says whether it is within the limit. The count is kept
-- even when the attempt is then refused, so a caller cannot reset its count by failing.
CREATE FUNCTION arcade_round.within_limit(p_name text, p_window text, p_limit bigint) RETURNS boolean
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_value integer;
BEGIN
    INSERT INTO arcade_round.rate_counters AS c (name, window_start, value)
    VALUES (p_name, pg_catalog.date_trunc(p_window, pg_catalog.now()), 1)
    ON CONFLICT (name, window_start) DO UPDATE SET value = c.value + 1
    RETURNING c.value INTO v_value;
    RETURN v_value <= p_limit;
END
$$;

CREATE FUNCTION arcade_round.hex64_ok(p_value text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT p_value IS NOT NULL AND p_value ~ '^[0-9a-f]{64}$'
$$;

-- ── Runtime functions ───────────────────────────────────────────────────────────────────────────
-- Lock order: limits rows (by name), rate_counters rows, players rows.
-- Expected refusals are returned as a status (not raised), so the attempt counters they used are kept.

-- Creates the player bound to this device. Status: created | nickname_invalid | nickname_taken (also
-- for reserved names) | already_registered (the device has a player) | rate_limited.
CREATE FUNCTION arcade_round.create_player(p_device text, p_nickname text, p_code_hash bytea, p_network text)
RETURNS TABLE (status text, nickname text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s' AS $$
DECLARE
    v_global bigint;
    v_network bigint;
    v_constraint text;
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) OR NOT arcade_round.hex64_ok(p_network)
       OR p_code_hash IS NULL OR pg_catalog.octet_length(p_code_hash) <> 32
       OR p_nickname IS NULL OR pg_catalog.char_length(p_nickname) > 64 THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    v_global := arcade_round.require_limit('player_create_global_per_minute');
    v_network := arcade_round.require_limit('player_create_per_network_hour');

    IF NOT arcade_round.within_limit('create:all', 'minute', v_global)
       OR NOT arcade_round.within_limit('create:net:' || p_network, 'hour', v_network) THEN
        status := 'rate_limited'; RETURN NEXT; RETURN;
    END IF;
    IF NOT arcade_round.nickname_ok(p_nickname) THEN
        status := 'nickname_invalid'; RETURN NEXT; RETURN;
    END IF;
    IF EXISTS (SELECT 1 FROM arcade_round.reserved_nicknames AS r WHERE r.nickname_key = arcade_round.nickname_key(p_nickname)) THEN
        status := 'nickname_taken'; RETURN NEXT; RETURN;
    END IF;
    IF EXISTS (SELECT 1 FROM arcade_round.players AS p WHERE p.device_hash = p_device) THEN
        status := 'already_registered'; RETURN NEXT; RETURN;
    END IF;

    BEGIN
        INSERT INTO arcade_round.players (nickname, nickname_key, code_hash, device_hash, device_bound_at)
        VALUES (p_nickname, arcade_round.nickname_key(p_nickname), p_code_hash, p_device, pg_catalog.now());
    EXCEPTION WHEN unique_violation THEN
        GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
        IF v_constraint = 'players_nickname_key_key' THEN status := 'nickname_taken';
        ELSIF v_constraint = 'players_device_hash_key' THEN status := 'already_registered';
        ELSE PERFORM arcade_round.fail('code_collision');  -- the API draws a new code and tries again
        END IF;
        RETURN NEXT; RETURN;
    END;
    status := 'created';
    nickname := p_nickname;
    RETURN NEXT;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'storage_busy';
END
$$;

-- The player bound to this device: (player_id, nickname), or no row.
CREATE FUNCTION arcade_round.current_player(p_device text)
RETURNS TABLE (player_id uuid, nickname text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) THEN PERFORM arcade_round.fail('bad_request'); END IF;
    RETURN QUERY SELECT p.player_id, p.nickname FROM arcade_round.players AS p WHERE p.device_hash = p_device;
END
$$;

-- Moves a player to this device with nickname + Player Code (decision 5). The old device is unbound.
-- Status: restored | failed (unknown nickname or wrong code: the same answer for both) |
-- device_has_player (this device already holds a player; forget it first) | rate_limited.
-- Every attempt is counted, per network, per network and nickname, and in total.
CREATE FUNCTION arcade_round.restore_player(p_device text, p_nickname text, p_code_hash bytea, p_network text)
RETURNS TABLE (status text, nickname text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s' AS $$
DECLARE
    v_global bigint;
    v_network bigint;
    v_pair bigint;
    v_key text;
    v_player arcade_round.players%ROWTYPE;
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) OR NOT arcade_round.hex64_ok(p_network)
       OR p_code_hash IS NULL OR pg_catalog.octet_length(p_code_hash) <> 32
       OR p_nickname IS NULL OR pg_catalog.char_length(p_nickname) > 64 THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    v_global := arcade_round.require_limit('player_restore_global_per_minute');
    v_network := arcade_round.require_limit('player_restore_per_network_hour');
    v_pair := arcade_round.require_limit('player_restore_per_pair_hour');
    v_key := pg_catalog.left(arcade_round.nickname_key(p_nickname), 32);

    IF NOT arcade_round.within_limit('restore:all', 'minute', v_global)
       OR NOT arcade_round.within_limit('restore:net:' || p_network, 'hour', v_network)
       OR NOT arcade_round.within_limit('restore:pair:' || p_network || ':' || v_key, 'hour', v_pair) THEN
        status := 'rate_limited'; RETURN NEXT; RETURN;
    END IF;
    IF EXISTS (SELECT 1 FROM arcade_round.players AS p WHERE p.device_hash = p_device) THEN
        status := 'device_has_player'; RETURN NEXT; RETURN;
    END IF;

    SELECT * INTO v_player FROM arcade_round.players AS p WHERE p.nickname_key = v_key FOR UPDATE;
    IF NOT FOUND OR v_player.code_hash <> p_code_hash THEN
        status := 'failed'; RETURN NEXT; RETURN;
    END IF;
    BEGIN
        UPDATE arcade_round.players AS p
           SET device_hash = p_device, device_bound_at = pg_catalog.now(), restored_count = p.restored_count + 1
         WHERE p.player_id = v_player.player_id;
    EXCEPTION WHEN unique_violation THEN
        status := 'device_has_player'; RETURN NEXT; RETURN;  -- another player was bound to this device meanwhile
    END;
    status := 'restored';
    nickname := v_player.nickname;
    RETURN NEXT;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'storage_busy';
END
$$;

-- Unbinds this device from its player (the player can be restored later with nickname + Player Code).
-- → whether a player was unbound.
CREATE FUNCTION arcade_round.forget_device(p_device text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) THEN PERFORM arcade_round.fail('bad_request'); END IF;
    UPDATE arcade_round.players AS p SET device_hash = NULL, device_bound_at = NULL WHERE p.device_hash = p_device;
    RETURN FOUND;
END
$$;

-- Deletes attempt counters of windows that ended more than a day ago (at most p_limit). → how many.
CREATE FUNCTION arcade_round.cleanup_rate_counters(p_limit integer) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_deleted integer;
BEGIN
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 10000 THEN PERFORM arcade_round.fail('bad_request'); END IF;
    DELETE FROM arcade_round.rate_counters AS c
     WHERE (c.name, c.window_start) IN (
        SELECT o.name, o.window_start FROM arcade_round.rate_counters AS o
         WHERE o.window_start < pg_catalog.now() - interval '1 day 1 hour'
         LIMIT p_limit);
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    RETURN v_deleted;
END
$$;

-- ── Operator functions (no grant) ───────────────────────────────────────────────────────────────

CREATE FUNCTION arcade_round.reserve_nickname(p_nickname text) RETURNS void
LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
    INSERT INTO arcade_round.reserved_nicknames (nickname_key) VALUES (arcade_round.nickname_key(p_nickname)) ON CONFLICT DO NOTHING
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA arcade_round FROM PUBLIC;

DO $runtime_access$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'robotactic_app') THEN
        GRANT EXECUTE ON FUNCTION
            arcade_round.create_player(text, text, bytea, text),
            arcade_round.current_player(text),
            arcade_round.restore_player(text, text, bytea, text),
            arcade_round.forget_device(text),
            arcade_round.cleanup_rate_counters(integer)
        TO robotactic_app;
    END IF;
END
$runtime_access$;

RESET ROLE;

INSERT INTO public.schema_migrations(name) VALUES ('020_arcade_league_players.sql');

-- Migration: 021_arcade_league_rounds.sql
-- Competitive League rounds (RELEASE-PLAN.md stage D; COMPETITIVE-LEAGUE-DESIGN.md C13, C26, C59, C73,
-- C75–C77; release decisions 7–11). A League round is a round of migration 018 owned by a player
-- (migration 020): its owner key is derived from the player, so only that player's device can play it.
-- The API replays every action, measures time with its own clock and computes the points; the client
-- only ever sends actions. Opening a round, counting the day's attempt and ending the player's other
-- open round happen in one transaction; so do applying a batch and recording a result and a best.
-- Requires migrations 018, 019 and 020.
DO $require$
BEGIN
    -- Catalog lookups, not to_regclass: the administrator applying this need not have USAGE on the owner's schema (Neon).
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'arcade_round_owner')
       OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'arcade_round' AND c.relname = 'players')
       OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'arcade_round' AND c.relname = 'circuit_boards') THEN
        RAISE EXCEPTION 'Run migrations 018, 019 and 020 before migration 021.';
    END IF;
END
$require$;

SET LOCAL ROLE arcade_round_owner;

-- The competition: the half-open interval [starts_at, ends_at) (C13). No row: the League is closed.
CREATE TABLE arcade_round.league_window (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL,
    CHECK (ends_at > starts_at)
);

CREATE TABLE arcade_round.league_rounds (
    round_id uuid PRIMARY KEY,                  -- the round of arcade_round.rounds (kept after that row is cleaned up)
    player_id uuid NOT NULL REFERENCES arcade_round.players ON DELETE CASCADE,
    game text NOT NULL CHECK (game IN ('robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake')),
    level text NOT NULL CHECK (level IN ('trainee', 'engineer', 'expert', 'master', 'legend')),
    competition_day date NOT NULL,              -- the Riyadh day the round was opened (C59)
    status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'completed', 'no_result', 'rejected', 'replaced')),
    issued_at timestamptz NOT NULL,             -- league-v1's start of elapsed time
    started_at timestamptz,                     -- S: first playable content (C76)
    last_contact_at timestamptz,
    ended_at timestamptz,                       -- E for a finished round
    paused_ms bigint NOT NULL DEFAULT 0 CHECK (paused_ms >= 0),
    paused_since timestamptz,
    min_rtt_ms integer CHECK (min_rtt_ms BETWEEN 0 AND 60000),
    shown_ms bigint NOT NULL DEFAULT 0 CHECK (shown_ms >= 0),     -- Recall: time the game spent showing
    mech_ms bigint NOT NULL DEFAULT 0 CHECK (mech_ms >= 0),       -- the replay's mechanical minimum so far
    points integer CHECK (points BETWEEN 0 AND 1000),
    play_time_ms integer CHECK (play_time_ms >= 0),
    elapsed_ms integer CHECK (elapsed_ms >= 0),
    metrics jsonb CHECK (metrics IS NULL OR pg_catalog.octet_length(metrics::text) <= 1024),
    flags text[] NOT NULL DEFAULT '{}' CHECK (pg_catalog.cardinality(flags) <= 16),
    reason text CHECK (pg_catalog.char_length(reason) <= 40),
    scoring_version text CHECK (scoring_version IN ('league-v1')),
    CHECK ((status = 'completed') = (points IS NOT NULL))
);
CREATE INDEX league_rounds_attempts_idx ON arcade_round.league_rounds (player_id, game, level, competition_day);
CREATE UNIQUE INDEX league_rounds_one_open ON arcade_round.league_rounds (player_id) WHERE status = 'open';

-- A player's best result per game and level (C26): more points, or the same points in a shorter play
-- time compared to 0.1 s.
CREATE TABLE arcade_round.league_bests (
    player_id uuid NOT NULL REFERENCES arcade_round.players ON DELETE CASCADE,
    game text NOT NULL,
    level text NOT NULL,
    points integer NOT NULL CHECK (points BETWEEN 0 AND 1000),
    play_time_ms integer NOT NULL CHECK (play_time_ms >= 0),
    round_id uuid NOT NULL REFERENCES arcade_round.league_rounds,
    achieved_at timestamptz NOT NULL,
    PRIMARY KEY (player_id, game, level)
);

ALTER TABLE arcade_round.league_window ENABLE ROW LEVEL SECURITY;
ALTER TABLE arcade_round.league_rounds ENABLE ROW LEVEL SECURITY;
ALTER TABLE arcade_round.league_bests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON arcade_round.league_window, arcade_round.league_rounds, arcade_round.league_bests FROM PUBLIC;

-- ── Internal helpers (never granted) ────────────────────────────────────────────────────────────

-- The rounds owner key of a player: only the player's device reaches the player's rounds.
CREATE FUNCTION arcade_round.league_owner(p_player uuid) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('rt-league-owner|' || p_player::text, 'UTF8')), 'hex')
$$;

CREATE FUNCTION arcade_round.player_of_device(p_device text) RETURNS uuid
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT p.player_id FROM arcade_round.players AS p WHERE p.device_hash = p_device
$$;

-- ── Runtime functions ───────────────────────────────────────────────────────────────────────────
-- Lock order: owner advisory lock, level advisory lock, limits rows, rate_counters rows, rounds rows,
-- league_rounds rows, (inside 018/019: boards, new round, usage), league_bests rows.

-- Opens a League round for the player of this device. p_board: the Circuit pool board reserved for it
-- (Master and Legend), else NULL. p_now: the API's clock. → status: opened | no_player | rate_limited |
-- competition_closed | attempts_exhausted, the round's expiry and the attempts left today at this level.
CREATE FUNCTION arcade_round.open_league_round(p_device text, p_round uuid, p_game text, p_level text, p_key_version smallint,
    p_state bytea, p_log_hash bytea, p_reveals text[], p_board uuid, p_now timestamptz)
RETURNS TABLE (status text, expires_at timestamptz, attempts_left integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s' AS $$
DECLARE
    v_player uuid;
    v_owner text;
    v_rate bigint;
    v_window arcade_round.league_window%ROWTYPE;
    v_day date;
    v_used integer;
    v_old uuid[];
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) OR p_round IS NULL OR p_now IS NULL
       OR p_game IS NULL OR p_game NOT IN ('robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake')
       OR p_level IS NULL OR p_level NOT IN ('trainee', 'engineer', 'expert', 'master', 'legend')
       OR (p_board IS NOT NULL AND (p_game <> 'circuit-rush' OR p_level NOT IN ('master', 'legend')))
       OR (p_board IS NULL AND p_game = 'circuit-rush' AND p_level IN ('master', 'legend')) THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    v_player := arcade_round.player_of_device(p_device);
    IF v_player IS NULL THEN status := 'no_player'; RETURN NEXT; RETURN; END IF;
    v_owner := arcade_round.league_owner(v_player);

    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('arcade_round.owner:' || v_owner, 0));
    IF p_board IS NOT NULL THEN PERFORM arcade_round.lock_level(p_level); END IF;
    v_rate := arcade_round.require_limit('league_open_per_minute');
    PERFORM arcade_round.require_limit('owner_live_rounds_max');
    PERFORM arcade_round.require_limit('round_lifetime_seconds');
    PERFORM arcade_round.require_limit('stored_rounds_max');
    IF NOT arcade_round.within_limit('league:open:' || v_player::text, 'minute', v_rate) THEN
        status := 'rate_limited'; RETURN NEXT; RETURN;
    END IF;

    SELECT * INTO v_window FROM arcade_round.league_window;
    IF NOT FOUND OR p_now < v_window.starts_at OR p_now >= v_window.ends_at THEN
        status := 'competition_closed'; RETURN NEXT; RETURN;
    END IF;

    -- C59: at most 5 competitive rounds per level per Riyadh day; every opened round counts.
    v_day := arcade_round.pool_day(p_now);
    SELECT pg_catalog.count(*) INTO v_used FROM arcade_round.league_rounds AS l
     WHERE l.player_id = v_player AND l.game = p_game AND l.level = p_level AND l.competition_day = v_day;
    IF v_used >= 5 THEN status := 'attempts_exhausted'; attempts_left := 0; RETURN NEXT; RETURN; END IF;

    -- Decision 9: one open round per player; opening another ends it (it has used its attempt).
    SELECT pg_catalog.array_agg(l.round_id) INTO v_old FROM arcade_round.league_rounds AS l WHERE l.player_id = v_player AND l.status = 'open';
    IF v_old IS NOT NULL THEN
        -- A round already past its lifetime ended as expired; a live one is ended now as replaced.
        UPDATE arcade_round.league_rounds AS l
           SET status = CASE WHEN r.expires_at IS NULL OR r.expires_at <= pg_catalog.now() THEN 'no_result' ELSE 'replaced' END,
               reason = CASE WHEN r.expires_at IS NULL OR r.expires_at <= pg_catalog.now() THEN 'expired' ELSE 'replaced' END,
               ended_at = p_now
          FROM (SELECT o.id, rr.expires_at FROM pg_catalog.unnest(v_old) AS o(id)
                  LEFT JOIN arcade_round.rounds AS rr ON rr.round_id = o.id) AS r
         WHERE l.round_id = r.id;
        UPDATE arcade_round.rounds AS rr SET expires_at = LEAST(rr.expires_at, pg_catalog.now()), updated_at = pg_catalog.now()
         WHERE rr.round_id = ANY (v_old);
    END IF;

    IF p_board IS NULL THEN
        expires_at := arcade_round.open_round(v_owner, p_round, p_game, p_level, p_key_version, p_state, p_log_hash, p_reveals);
    ELSE
        expires_at := arcade_round.open_circuit_round(v_owner, p_round, p_level, p_key_version, p_state, p_log_hash, p_reveals, p_board);
    END IF;
    INSERT INTO arcade_round.league_rounds (round_id, player_id, game, level, competition_day, issued_at, started_at, last_contact_at)
    VALUES (p_round, v_player, p_game, p_level, v_day, p_now, CASE WHEN p_game = 'robo-recall' THEN NULL ELSE p_now END, p_now);
    status := 'opened';
    attempts_left := 4 - v_used;
    RETURN NEXT;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'storage_busy';
END
$$;

-- Circuit Rush Master and Legend: reserves the pool board for a League round about to open, under the
-- player's owner key (migration 019). Refused early when the round could not open anyway.
CREATE FUNCTION arcade_round.reserve_league_board(p_device text, p_round uuid, p_level text, p_pick bigint, p_key_ids text[], p_now timestamptz)
RETURNS TABLE (status text, board_id uuid, key_id text, dedup_tag bytea, iv bytea, ct bytea, low_water boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_player uuid;
    v_window arcade_round.league_window%ROWTYPE;
    v_used integer;
    v_board record;
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) OR p_now IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    v_player := arcade_round.player_of_device(p_device);
    IF v_player IS NULL THEN status := 'no_player'; RETURN NEXT; RETURN; END IF;
    SELECT * INTO v_window FROM arcade_round.league_window;
    IF NOT FOUND OR p_now < v_window.starts_at OR p_now >= v_window.ends_at THEN status := 'competition_closed'; RETURN NEXT; RETURN; END IF;
    SELECT pg_catalog.count(*) INTO v_used FROM arcade_round.league_rounds AS l
     WHERE l.player_id = v_player AND l.game = 'circuit-rush' AND l.level = p_level AND l.competition_day = arcade_round.pool_day(p_now);
    IF v_used >= 5 THEN status := 'attempts_exhausted'; RETURN NEXT; RETURN; END IF;
    SELECT * INTO v_board FROM arcade_round.reserve_circuit_board(arcade_round.league_owner(v_player), p_round, p_level, p_pick, p_key_ids);
    status := 'reserved'; board_id := v_board.board_id; key_id := v_board.key_id; dedup_tag := v_board.dedup_tag;
    iv := v_board.iv; ct := v_board.ct; low_water := v_board.low_water;
    RETURN NEXT;
END
$$;

CREATE FUNCTION arcade_round.quarantine_league_board(p_device text, p_round uuid, p_level text, p_board uuid, p_reason text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_player uuid;
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) THEN PERFORM arcade_round.fail('bad_request'); END IF;
    v_player := arcade_round.player_of_device(p_device);
    IF v_player IS NULL THEN PERFORM arcade_round.fail('round_not_found'); END IF;
    PERFORM arcade_round.quarantine_reserved_board(arcade_round.league_owner(v_player), p_round, p_level, p_board, p_reason);
END
$$;

-- The player's League round as stored, with its timing so far. Another player's round is round_not_found.
CREATE FUNCTION arcade_round.load_league_round(p_device text, p_round uuid)
RETURNS TABLE (game text, level text, n integer, key_version smallint, log_hash bytea, state_enc bytea, done boolean, result jsonb,
               round_expires_at timestamptz, league_status text, issued_at timestamptz, started_at timestamptz, last_contact_at timestamptz,
               paused_ms bigint, paused_since timestamptz, min_rtt_ms integer, shown_ms bigint, mech_ms bigint,
               points integer, play_time_ms integer, reason text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_player uuid;
    v_league arcade_round.league_rounds%ROWTYPE;
    v_round record;
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) OR p_round IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    v_player := arcade_round.player_of_device(p_device);
    SELECT * INTO v_league FROM arcade_round.league_rounds AS l WHERE l.round_id = p_round;
    IF v_player IS NULL OR NOT FOUND OR v_league.player_id <> v_player THEN PERFORM arcade_round.fail('round_not_found'); END IF;
    SELECT * INTO v_round FROM arcade_round.load_round(arcade_round.league_owner(v_player), p_round);
    game := v_round.game; level := v_round.level; n := v_round.n; key_version := v_round.key_version; log_hash := v_round.log_hash;
    state_enc := v_round.state_enc; done := v_round.done; result := v_round.result; round_expires_at := v_round.expires_at;
    league_status := v_league.status; issued_at := v_league.issued_at; started_at := v_league.started_at;
    last_contact_at := v_league.last_contact_at; paused_ms := v_league.paused_ms; paused_since := v_league.paused_since;
    min_rtt_ms := v_league.min_rtt_ms; shown_ms := v_league.shown_ms; mech_ms := v_league.mech_ms;
    points := v_league.points; play_time_ms := v_league.play_time_ms; reason := v_league.reason;
    RETURN NEXT;
END
$$;

-- Applies a batch (migration 018's compare-and-set) and records the round's timing, and its result when
-- the batch ends it, in one transaction. p_league: the timing and, at the end, the result the API
-- computed by replaying the round. → status: applied | rate_limited, the new action number and, for the
-- batch that ends the round, the result's status and reason as recorded.
CREATE FUNCTION arcade_round.commit_league_batch(p_device text, p_round uuid, p_expected_n integer, p_state bytea, p_log_hash bytea,
    p_actions jsonb, p_reveals text[], p_done boolean, p_result jsonb, p_league jsonb)
RETURNS TABLE (status text, n integer, result_status text, result_reason text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s' AS $$
DECLARE
    v_player uuid;
    v_rate bigint;
    v_league arcade_round.league_rounds%ROWTYPE;
    v_window arcade_round.league_window%ROWTYPE;
    v_final jsonb;
    v_status text;
    v_points integer;
    v_play integer;
    v_ended timestamptz;
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) OR p_round IS NULL OR p_league IS NULL OR pg_catalog.jsonb_typeof(p_league) <> 'object'
       OR pg_catalog.octet_length(p_league::text) > 4096 OR (p_done AND pg_catalog.jsonb_typeof(p_league -> 'final') IS DISTINCT FROM 'object') THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    v_player := arcade_round.player_of_device(p_device);
    IF v_player IS NULL THEN PERFORM arcade_round.fail('round_not_found'); END IF;
    v_rate := arcade_round.require_limit('league_play_per_minute');
    IF NOT arcade_round.within_limit('league:play:' || v_player::text, 'minute', v_rate) THEN
        status := 'rate_limited'; RETURN NEXT; RETURN;
    END IF;

    n := arcade_round.commit_batch(arcade_round.league_owner(v_player), p_round, p_expected_n, p_state, p_log_hash, p_actions, p_reveals, p_done, p_result);

    SELECT * INTO v_league FROM arcade_round.league_rounds AS l WHERE l.round_id = p_round FOR UPDATE;
    IF NOT FOUND OR v_league.player_id <> v_player OR v_league.status <> 'open' THEN PERFORM arcade_round.fail('round_not_found'); END IF;
    UPDATE arcade_round.league_rounds AS l SET
        started_at = COALESCE(l.started_at, (p_league ->> 'startedAt')::timestamptz),
        last_contact_at = (p_league ->> 'contactAt')::timestamptz,
        paused_ms = (p_league ->> 'pausedMs')::bigint,
        paused_since = (p_league ->> 'pausedSince')::timestamptz,
        min_rtt_ms = (p_league ->> 'minRttMs')::integer,
        shown_ms = (p_league ->> 'shownMs')::bigint,
        mech_ms = (p_league ->> 'mechMs')::bigint,
        flags = ARRAY(SELECT DISTINCT f FROM pg_catalog.unnest(l.flags || ARRAY(SELECT pg_catalog.jsonb_array_elements_text(COALESCE(p_league -> 'flags', '[]'::jsonb)))) AS f)
     WHERE l.round_id = p_round;

    IF p_done THEN
        v_final := p_league -> 'final';
        v_status := v_final ->> 'status';
        v_ended := (v_final ->> 'endedAt')::timestamptz;
        IF v_status NOT IN ('completed', 'no_result', 'rejected') OR v_ended IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
        -- C13: a round that ends at or after the close does not count.
        SELECT * INTO v_window FROM arcade_round.league_window;
        IF v_status = 'completed' AND (NOT FOUND OR v_ended >= v_window.ends_at) THEN
            v_status := 'no_result';
            v_final := v_final || '{"reason": "after_close"}'::jsonb;
        END IF;
        v_points := CASE WHEN v_status = 'completed' THEN (v_final ->> 'points')::integer END;
        v_play := (v_final ->> 'playTimeMs')::integer;
        UPDATE arcade_round.league_rounds AS l SET status = v_status, ended_at = v_ended, points = v_points, play_time_ms = v_play,
               elapsed_ms = (v_final ->> 'elapsedMs')::integer, metrics = v_final -> 'metrics', reason = v_final ->> 'reason',
               scoring_version = 'league-v1'
         WHERE l.round_id = p_round;
        -- C26: the best stays unless the new result has more points, or the same points in a shorter play time (0.1 s).
        IF v_status = 'completed' THEN
            INSERT INTO arcade_round.league_bests AS b (player_id, game, level, points, play_time_ms, round_id, achieved_at)
            VALUES (v_player, v_league.game, v_league.level, v_points, v_play, p_round, v_ended)
            ON CONFLICT (player_id, game, level) DO UPDATE
               SET points = EXCLUDED.points, play_time_ms = EXCLUDED.play_time_ms, round_id = EXCLUDED.round_id, achieved_at = EXCLUDED.achieved_at
             WHERE EXCLUDED.points > b.points
                OR (EXCLUDED.points = b.points AND EXCLUDED.play_time_ms / 100 < b.play_time_ms / 100);
        END IF;
        result_status := v_status;
        result_reason := v_final ->> 'reason';
    END IF;
    status := 'applied';
    RETURN NEXT;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'storage_busy';
    WHEN invalid_text_representation OR invalid_datetime_format OR numeric_value_out_of_range OR check_violation THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'bad_request';
END
$$;

-- Today's attempts (Riyadh day) and best results of the player of this device; the open round, if any.
CREATE FUNCTION arcade_round.league_status(p_device text, p_now timestamptz)
RETURNS TABLE (game text, level text, used integer, best_points integer, best_play_time_ms integer, open_round uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_player uuid;
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) OR p_now IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    v_player := arcade_round.player_of_device(p_device);
    IF v_player IS NULL THEN RETURN; END IF;
    RETURN QUERY
    SELECT g.game, g.level,
           (SELECT pg_catalog.count(*)::integer FROM arcade_round.league_rounds AS l
             WHERE l.player_id = v_player AND l.game = g.game AND l.level = g.level AND l.competition_day = arcade_round.pool_day(p_now)),
           b.points, b.play_time_ms,
           (SELECT l.round_id FROM arcade_round.league_rounds AS l JOIN arcade_round.rounds AS r ON r.round_id = l.round_id
             WHERE l.player_id = v_player AND l.game = g.game AND l.level = g.level AND l.status = 'open' AND r.expires_at > pg_catalog.now())
      FROM (SELECT gg, ll FROM pg_catalog.unnest(ARRAY['robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake']) AS gg,
                               pg_catalog.unnest(ARRAY['trainee', 'engineer', 'expert', 'master', 'legend']) AS ll) AS g(game, level)
      LEFT JOIN arcade_round.league_bests AS b ON b.player_id = v_player AND b.game = g.game AND b.level = g.level;
END
$$;

-- ── Operator functions (no grant) ───────────────────────────────────────────────────────────────

-- Opens the competition (activation, C2) or changes its window. NULLs close it.
CREATE FUNCTION arcade_round.set_league_window(p_starts timestamptz, p_ends timestamptz) RETURNS void
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF p_starts IS NULL OR p_ends IS NULL THEN
        DELETE FROM arcade_round.league_window;
        RETURN;
    END IF;
    IF p_ends <= p_starts THEN PERFORM arcade_round.fail('bad_request'); END IF;
    INSERT INTO arcade_round.league_window (id, starts_at, ends_at) VALUES (true, p_starts, p_ends)
    ON CONFLICT (id) DO UPDATE SET starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at;
END
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA arcade_round FROM PUBLIC;

DO $runtime_access$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'robotactic_app') THEN
        GRANT EXECUTE ON FUNCTION
            arcade_round.open_league_round(text, uuid, text, text, smallint, bytea, bytea, text[], uuid, timestamptz),
            arcade_round.load_league_round(text, uuid),
            arcade_round.commit_league_batch(text, uuid, integer, bytea, bytea, jsonb, text[], boolean, jsonb, jsonb),
            arcade_round.league_status(text, timestamptz),
            arcade_round.reserve_league_board(text, uuid, text, bigint, text[], timestamptz),
            arcade_round.quarantine_league_board(text, uuid, text, uuid, text)
        TO robotactic_app;
    END IF;
END
$runtime_access$;

RESET ROLE;

INSERT INTO public.schema_migrations(name) VALUES ('021_arcade_league_rounds.sql');

-- Migration: 022_arcade_league_boards_admin.sql
-- League leaderboards and essential admin tools (RELEASE-PLAN.md stage F; COMPETITIVE-LEAGUE-DESIGN.md
-- C26, C49, C55, C75, C76; release decisions 6 and 11).
--   Boards: the Top 10 per game and level from each player's level best (C26), and per game from the sum
--   of the level bests (L17; its play time is the sum behind those bests, C76). Ranked by points, then
--   play time compared in 0.1 s (the same comparison the bests use, migration 021); equal on both is the
--   same place. Only results above 0 points from completed, not excluded rounds count (C55, decision 11).
--   Boards carry nicknames only; a hidden player keeps their place with no name shown (decision 6).
--   Admin: hide or rename a nickname (never see a code), list flagged and rejected results, exclude a
--   result with a reason (the player's best at that level is then taken again from their other rounds).
--   Every admin action is written to an audit table: the admin's own account id, the action, the round or
--   player id it touched and what changed. Never a device, a code, a network key or an IP.
-- The API checks the admin's role before calling the admin functions (scope "league").
-- Requires migration 021.
DO $require$
BEGIN
    -- Catalog lookups, not to_regclass: the administrator applying this need not have USAGE on the owner's schema (Neon).
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'arcade_round' AND c.relname = 'league_bests') THEN
        RAISE EXCEPTION 'Run migration 021 before migration 022.';
    END IF;
END
$require$;

SET LOCAL ROLE arcade_round_owner;

ALTER TABLE arcade_round.players ADD COLUMN hidden boolean NOT NULL DEFAULT false;
ALTER TABLE arcade_round.league_rounds
    ADD COLUMN excluded_at timestamptz,
    ADD COLUMN excluded_reason text CHECK (excluded_reason IS NULL OR pg_catalog.char_length(excluded_reason) BETWEEN 5 AND 300),
    ADD CONSTRAINT league_rounds_excluded_check CHECK ((excluded_at IS NULL) = (excluded_reason IS NULL));
CREATE INDEX league_rounds_review_idx ON arcade_round.league_rounds (ended_at DESC) WHERE status IN ('completed', 'rejected');

CREATE TABLE arcade_round.league_admin_audit (
    audit_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    at timestamptz NOT NULL DEFAULT pg_catalog.now(),
    admin_ref text NOT NULL CHECK (pg_catalog.char_length(admin_ref) BETWEEN 1 AND 64),
    action text NOT NULL CHECK (action IN ('hide_player', 'show_player', 'rename_player', 'exclude_result')),
    player_id uuid,
    round_id uuid,
    detail jsonb NOT NULL DEFAULT '{}' CHECK (pg_catalog.octet_length(detail::text) <= 1024)
);
CREATE INDEX league_admin_audit_at_idx ON arcade_round.league_admin_audit (at DESC);
ALTER TABLE arcade_round.league_admin_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON arcade_round.league_admin_audit FROM PUBLIC;

-- The play-time comparison of C26/C75: whole tenths of a second (as commit_league_batch compares bests).
CREATE FUNCTION arcade_round.play_tenths(p_ms bigint) RETURNS bigint
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$ SELECT p_ms / 100 $$;

-- ── Public boards ───────────────────────────────────────────────────────────────────────────────

-- The Top p_limit of one game, at one level (p_level) or over all five (p_level NULL), and the requesting
-- device's own place (is_you) even when it is below the Top. No ids: place, nickname (NULL when
-- hidden), hidden, points, play time, is_you. p_device may be NULL (no player on this device).
CREATE FUNCTION arcade_round.league_board(p_game text, p_level text, p_device text, p_limit integer)
RETURNS TABLE (place bigint, nickname text, hidden boolean, points bigint, play_time_ms bigint, is_you boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_you uuid;
BEGIN
    IF p_game IS NULL OR p_game NOT IN ('robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake')
       OR (p_level IS NOT NULL AND p_level NOT IN ('trainee', 'engineer', 'expert', 'master', 'legend'))
       OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50
       OR (p_device IS NOT NULL AND NOT arcade_round.hex64_ok(p_device)) THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    IF p_device IS NOT NULL THEN v_you := arcade_round.player_of_device(p_device); END IF;
    RETURN QUERY
    WITH entries AS (
        SELECT b.player_id, pg_catalog.sum(b.points)::bigint AS points, pg_catalog.sum(b.play_time_ms)::bigint AS play_time_ms
          FROM arcade_round.league_bests AS b
         WHERE b.game = p_game AND (p_level IS NULL OR b.level = p_level) AND b.points > 0
         GROUP BY b.player_id
    ), ranked AS (
        SELECT e.*, pg_catalog.rank() OVER (ORDER BY e.points DESC, arcade_round.play_tenths(e.play_time_ms)) AS place
          FROM entries AS e
    )
    SELECT r.place, CASE WHEN p.hidden THEN NULL ELSE p.nickname END, p.hidden, r.points, r.play_time_ms, (r.player_id = v_you)
      FROM ranked AS r JOIN arcade_round.players AS p ON p.player_id = r.player_id
     WHERE r.place <= p_limit OR r.player_id = v_you
     ORDER BY r.place, p.nickname_key;
END
$$;

-- ── Admin (the API checks the admin's role first; p_admin is the admin's account id) ────────────

-- Players by nickname (or the newest), for hide and rename: never a device, a code or a network key.
CREATE FUNCTION arcade_round.league_admin_players(p_query text, p_limit integer)
RETURNS TABLE (player_id uuid, nickname text, hidden boolean, created_at timestamptz, results bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT p.player_id, p.nickname, p.hidden, p.created_at,
           (SELECT pg_catalog.count(*) FROM arcade_round.league_rounds AS l WHERE l.player_id = p.player_id AND l.status = 'completed')
      FROM arcade_round.players AS p
     WHERE p_query IS NULL OR p_query = '' OR p.nickname_key LIKE '%' || pg_catalog.replace(pg_catalog.replace(arcade_round.nickname_key(p_query), '%', ''), '_', '\_') || '%'
     ORDER BY p.created_at DESC
     LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100)
$$;

-- Results to review: flagged, rejected or excluded rounds (p_filter 'flagged' | 'rejected' | 'excluded'), or
-- every finished round ('all'), newest first.
CREATE FUNCTION arcade_round.league_admin_results(p_filter text, p_limit integer)
RETURNS TABLE (round_id uuid, nickname text, game text, level text, status text, points integer, play_time_ms integer,
               flags text[], reason text, ended_at timestamptz, excluded_at timestamptz, excluded_reason text, is_best boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF p_filter IS NULL OR p_filter NOT IN ('flagged', 'rejected', 'excluded', 'all') THEN PERFORM arcade_round.fail('bad_request'); END IF;
    RETURN QUERY
    SELECT l.round_id, p.nickname, l.game, l.level, l.status, l.points, l.play_time_ms, l.flags, l.reason, l.ended_at,
           l.excluded_at, l.excluded_reason,
           EXISTS (SELECT 1 FROM arcade_round.league_bests AS b WHERE b.round_id = l.round_id)
      FROM arcade_round.league_rounds AS l JOIN arcade_round.players AS p ON p.player_id = l.player_id
     WHERE l.status IN ('completed', 'rejected', 'no_result')
       AND CASE p_filter
             WHEN 'flagged' THEN pg_catalog.cardinality(l.flags) > 0 AND l.excluded_at IS NULL
             WHEN 'rejected' THEN l.status = 'rejected'
             WHEN 'excluded' THEN l.excluded_at IS NOT NULL
             ELSE true END
     ORDER BY l.ended_at DESC NULLS LAST
     LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
END
$$;

CREATE FUNCTION arcade_round.league_admin_set_hidden(p_admin text, p_player uuid, p_hidden boolean)
RETURNS TABLE (status text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s' AS $$
DECLARE
    v_was boolean;
BEGIN
    IF p_admin IS NULL OR pg_catalog.char_length(p_admin) NOT BETWEEN 1 AND 64 OR p_player IS NULL OR p_hidden IS NULL THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    SELECT p.hidden INTO v_was FROM arcade_round.players AS p WHERE p.player_id = p_player FOR UPDATE;
    IF NOT FOUND THEN status := 'player_not_found'; RETURN NEXT; RETURN; END IF;
    IF v_was IS DISTINCT FROM p_hidden THEN
        UPDATE arcade_round.players AS p SET hidden = p_hidden WHERE p.player_id = p_player;
        INSERT INTO arcade_round.league_admin_audit (admin_ref, action, player_id)
        VALUES (p_admin, CASE WHEN p_hidden THEN 'hide_player' ELSE 'show_player' END, p_player);
    END IF;
    status := 'done'; RETURN NEXT;
END
$$;

-- A new nickname under the same rules as joining (C37, reserved names, unique by nickname key).
CREATE FUNCTION arcade_round.league_admin_rename(p_admin text, p_player uuid, p_nickname text)
RETURNS TABLE (status text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s' AS $$
DECLARE
    v_old text;
BEGIN
    IF p_admin IS NULL OR pg_catalog.char_length(p_admin) NOT BETWEEN 1 AND 64 OR p_player IS NULL
       OR p_nickname IS NULL OR pg_catalog.char_length(p_nickname) > 64 THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    IF NOT arcade_round.nickname_ok(p_nickname) THEN status := 'nickname_invalid'; RETURN NEXT; RETURN; END IF;
    IF EXISTS (SELECT 1 FROM arcade_round.reserved_nicknames AS r WHERE r.nickname_key = arcade_round.nickname_key(p_nickname)) THEN
        status := 'nickname_taken'; RETURN NEXT; RETURN;
    END IF;
    SELECT p.nickname INTO v_old FROM arcade_round.players AS p WHERE p.player_id = p_player FOR UPDATE;
    IF NOT FOUND THEN status := 'player_not_found'; RETURN NEXT; RETURN; END IF;
    BEGIN
        UPDATE arcade_round.players AS p SET nickname = p_nickname, nickname_key = arcade_round.nickname_key(p_nickname) WHERE p.player_id = p_player;
    EXCEPTION WHEN unique_violation THEN
        status := 'nickname_taken'; RETURN NEXT; RETURN;
    END;
    INSERT INTO arcade_round.league_admin_audit (admin_ref, action, player_id, detail)
    VALUES (p_admin, 'rename_player', p_player, pg_catalog.jsonb_build_object('from', v_old, 'to', p_nickname));
    status := 'done'; RETURN NEXT;
END
$$;

-- Excludes a completed result (decision 11). The player's best at that game and level is taken again from
-- their other completed, not excluded rounds, by the C26 order (more points; then a shorter play time in
-- 0.1 s; then the earlier). The best row is locked first, so a result arriving at the same time is
-- compared with the new best.
CREATE FUNCTION arcade_round.league_admin_exclude(p_admin text, p_round uuid, p_reason text)
RETURNS TABLE (status text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s' AS $$
DECLARE
    v_round arcade_round.league_rounds%ROWTYPE;
    v_best record;
BEGIN
    IF p_admin IS NULL OR pg_catalog.char_length(p_admin) NOT BETWEEN 1 AND 64 OR p_round IS NULL THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    IF p_reason IS NULL OR pg_catalog.char_length(pg_catalog.btrim(p_reason)) NOT BETWEEN 5 AND 300 THEN
        status := 'reason_required'; RETURN NEXT; RETURN;
    END IF;
    SELECT * INTO v_round FROM arcade_round.league_rounds AS l WHERE l.round_id = p_round;
    IF NOT FOUND THEN status := 'round_not_found'; RETURN NEXT; RETURN; END IF;
    PERFORM 1 FROM arcade_round.league_bests AS b
     WHERE b.player_id = v_round.player_id AND b.game = v_round.game AND b.level = v_round.level FOR UPDATE;
    SELECT * INTO v_round FROM arcade_round.league_rounds AS l WHERE l.round_id = p_round FOR UPDATE;
    IF v_round.excluded_at IS NOT NULL THEN status := 'already_excluded'; RETURN NEXT; RETURN; END IF;
    IF v_round.status <> 'completed' THEN status := 'not_completed'; RETURN NEXT; RETURN; END IF;

    UPDATE arcade_round.league_rounds AS l SET excluded_at = pg_catalog.now(), excluded_reason = pg_catalog.btrim(p_reason)
     WHERE l.round_id = p_round;
    SELECT l.round_id, l.points, l.play_time_ms, l.ended_at INTO v_best
      FROM arcade_round.league_rounds AS l
     WHERE l.player_id = v_round.player_id AND l.game = v_round.game AND l.level = v_round.level
       AND l.status = 'completed' AND l.excluded_at IS NULL
     ORDER BY l.points DESC, arcade_round.play_tenths(l.play_time_ms), l.ended_at
     LIMIT 1;
    IF v_best.round_id IS NULL THEN
        DELETE FROM arcade_round.league_bests AS b WHERE b.player_id = v_round.player_id AND b.game = v_round.game AND b.level = v_round.level;
    ELSE
        INSERT INTO arcade_round.league_bests AS b (player_id, game, level, points, play_time_ms, round_id, achieved_at)
        VALUES (v_round.player_id, v_round.game, v_round.level, v_best.points, v_best.play_time_ms, v_best.round_id, v_best.ended_at)
        ON CONFLICT (player_id, game, level) DO UPDATE
           SET points = EXCLUDED.points, play_time_ms = EXCLUDED.play_time_ms, round_id = EXCLUDED.round_id, achieved_at = EXCLUDED.achieved_at;
    END IF;
    INSERT INTO arcade_round.league_admin_audit (admin_ref, action, player_id, round_id, detail)
    VALUES (p_admin, 'exclude_result', v_round.player_id, p_round,
            pg_catalog.jsonb_build_object('reason', pg_catalog.btrim(p_reason), 'game', v_round.game, 'level', v_round.level, 'points', v_round.points));
    status := 'done'; RETURN NEXT;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'storage_busy';
END
$$;

-- The latest admin actions, with the player's current nickname (never an id beyond the round's).
CREATE FUNCTION arcade_round.league_admin_audit_list(p_limit integer)
RETURNS TABLE (at timestamptz, admin_ref text, action text, nickname text, round_id uuid, detail jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT a.at, a.admin_ref, a.action, p.nickname, a.round_id, a.detail
      FROM arcade_round.league_admin_audit AS a LEFT JOIN arcade_round.players AS p ON p.player_id = a.player_id
     ORDER BY a.at DESC, a.audit_id DESC
     LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200)
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA arcade_round FROM PUBLIC;

DO $runtime_access$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'robotactic_app') THEN
        GRANT EXECUTE ON FUNCTION
            arcade_round.league_board(text, text, text, integer),
            arcade_round.league_admin_players(text, integer),
            arcade_round.league_admin_results(text, integer),
            arcade_round.league_admin_set_hidden(text, uuid, boolean),
            arcade_round.league_admin_rename(text, uuid, text),
            arcade_round.league_admin_exclude(text, uuid, text),
            arcade_round.league_admin_audit_list(integer)
        TO robotactic_app;
    END IF;
END
$runtime_access$;

RESET ROLE;

INSERT INTO public.schema_migrations(name) VALUES ('022_arcade_league_boards_admin.sql');

-- Migration: 023_league_daily_publication.sql
-- League daily publication (Stage F-1; COMPETITIVE-LEAGUE-DESIGN.md C26–C28, C32, C49, C51, C55, C63, C66,
-- C74–C78; owner decisions OD-1 to OD-5, RD-1, RD-5, TQ-1 to TQ-4, P-3).
--   The public leaderboards change once a day: at 00:00 Riyadh time an immutable copy is taken of
--     (1) every game and level's ranking of level bests above 0 points: the public per-level boards, and
--     (2) every game's ranking of game totals (the sum of the five level bests, a missing level counting 0;
--         play time the sum behind them; C55: eligible with any result above 0): internal only. It is shown
--         to a player as their own standing and never as a public list. Final standings and prizes (F-2) are
--         recomputed from league_bests and never taken from these copies (C63).
--   Both rank by points, then play time compared in whole tenths of a second (C75; play_tenths, migration 022),
--   equal on both sharing the place ("1, 2, 2, 4", C27, C28).
--   One copy per Riyadh date, never replaced or changed (trigger). A missed midnight is published once by the
--   next successful hourly upkeep, stamped with its real time (RD-5); a day is never back-filled.
--   Copies hold a player id, never a nickname: names are read at display time, so moderation applies at once
--   and a deleted player's rows show as deleted without changing any place (TQ-1, TQ-2). No foreign key to
--   players, for the same reason.
--   Nothing here deletes a copy: snapshot deletion is F-2 (RD-1, RD-4), manual and checked.
--   The live ranking function league_board (migration 022) is removed (TQ-4): no route may show live or
--   all-levels rankings.
-- Requires migration 022.
DO $require$
BEGIN
    -- Catalog lookups, not to_regclass: the administrator applying this need not have USAGE on the owner's schema (Neon).
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'arcade_round' AND c.relname = 'league_admin_audit') THEN
        RAISE EXCEPTION 'Run migration 022 before migration 023.';
    END IF;
END
$require$;

SET LOCAL ROLE arcade_round_owner;

DROP FUNCTION arcade_round.league_board(text, text, text, integer);

CREATE TABLE arcade_round.league_publications (
    pub_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    riyadh_date date NOT NULL UNIQUE,                 -- the Riyadh day this copy opens: one per day
    published_at timestamptz NOT NULL,                -- the real time it was taken (RD-5)
    source text NOT NULL CHECK (source IN ('midnight', 'catch_up'))
);

-- (1) The per-level public boards.
CREATE TABLE arcade_round.league_daily_level (
    pub_id bigint NOT NULL REFERENCES arcade_round.league_publications ON DELETE RESTRICT,
    game text NOT NULL,
    level text NOT NULL,
    player_id uuid NOT NULL,                          -- no foreign key to players (TQ-1)
    place bigint NOT NULL CHECK (place >= 1),
    points integer NOT NULL CHECK (points BETWEEN 1 AND 1000),
    play_time_ms integer NOT NULL CHECK (play_time_ms >= 0),
    prev_place bigint CHECK (prev_place >= 1),
    PRIMARY KEY (pub_id, game, level, player_id)
);
CREATE INDEX league_daily_level_board_idx ON arcade_round.league_daily_level (pub_id, game, level, place);

-- (2) The internal game-total standings.
CREATE TABLE arcade_round.league_daily_game (
    pub_id bigint NOT NULL REFERENCES arcade_round.league_publications ON DELETE RESTRICT,
    game text NOT NULL,
    player_id uuid NOT NULL,
    place bigint NOT NULL CHECK (place >= 1),
    total_points integer NOT NULL CHECK (total_points BETWEEN 1 AND 5000),
    play_time_ms bigint NOT NULL CHECK (play_time_ms >= 0),
    levels_played smallint NOT NULL CHECK (levels_played BETWEEN 1 AND 5),
    prev_place bigint CHECK (prev_place >= 1),
    PRIMARY KEY (pub_id, game, player_id)
);

ALTER TABLE arcade_round.league_publications ENABLE ROW LEVEL SECURITY;
ALTER TABLE arcade_round.league_daily_level ENABLE ROW LEVEL SECURITY;
ALTER TABLE arcade_round.league_daily_game ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON arcade_round.league_publications, arcade_round.league_daily_level, arcade_round.league_daily_game FROM PUBLIC;

-- Published copies are never changed or removed, by any role (RD-5). F-2 adds the one checked deletion (RD-4).
CREATE FUNCTION arcade_round.league_snapshot_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'snapshot_immutable';
END
$$;
CREATE TRIGGER league_publications_immutable BEFORE UPDATE OR DELETE ON arcade_round.league_publications
    FOR EACH ROW EXECUTE FUNCTION arcade_round.league_snapshot_immutable();
CREATE TRIGGER league_publications_no_truncate BEFORE TRUNCATE ON arcade_round.league_publications
    FOR EACH STATEMENT EXECUTE FUNCTION arcade_round.league_snapshot_immutable();
CREATE TRIGGER league_daily_level_immutable BEFORE UPDATE OR DELETE ON arcade_round.league_daily_level
    FOR EACH ROW EXECUTE FUNCTION arcade_round.league_snapshot_immutable();
CREATE TRIGGER league_daily_level_no_truncate BEFORE TRUNCATE ON arcade_round.league_daily_level
    FOR EACH STATEMENT EXECUTE FUNCTION arcade_round.league_snapshot_immutable();
CREATE TRIGGER league_daily_game_immutable BEFORE UPDATE OR DELETE ON arcade_round.league_daily_game
    FOR EACH ROW EXECUTE FUNCTION arcade_round.league_snapshot_immutable();
CREATE TRIGGER league_daily_game_no_truncate BEFORE TRUNCATE ON arcade_round.league_daily_game
    FOR EACH STATEMENT EXECUTE FUNCTION arcade_round.league_snapshot_immutable();

-- The bytes the copies take (tables and indexes), for the 15 GB alert and 20 GB ceiling (P-3).
CREATE FUNCTION arcade_round.league_snapshot_bytes() RETURNS bigint
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT pg_catalog.pg_total_relation_size('arcade_round.league_publications'::regclass)
         + pg_catalog.pg_total_relation_size('arcade_round.league_daily_level'::regclass)
         + pg_catalog.pg_total_relation_size('arcade_round.league_daily_game'::regclass)
$$;

-- ── Publication ─────────────────────────────────────────────────────────────────────────────────

-- Takes the copy of the Riyadh day of p_at, stamped p_at. Owner and tests only (never granted): the runtime
-- role goes through league_publish, which uses the database's own clock, so no caller chooses the time.
-- Publishes only when a midnight publication was due: the window [starts_at, ends_at) holds both that
-- day's 00:00 Riyadh and p_at. Otherwise, or when the day already has its copy: created = false.
CREATE FUNCTION arcade_round.league_publish_at(p_source text, p_at timestamptz)
RETURNS TABLE (riyadh_date date, published_at timestamptz, created boolean, snapshot_bytes bigint)
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_day date;
    v_midnight timestamptz;
    v_window arcade_round.league_window%ROWTYPE;
    v_prev bigint;
    v_pub bigint;
BEGIN
    IF p_source IS NULL OR p_source NOT IN ('midnight', 'catch_up') OR p_at IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    -- One publisher at a time: a late midnight run and the hourly catch-up never both write a day.
    PERFORM pg_catalog.pg_advisory_xact_lock(7302302301);
    v_day := arcade_round.pool_day(p_at);
    v_midnight := v_day::timestamp AT TIME ZONE 'Asia/Riyadh';
    riyadh_date := v_day;
    SELECT * INTO v_window FROM arcade_round.league_window;
    IF NOT FOUND OR NOT (v_window.starts_at <= v_midnight AND v_midnight < v_window.ends_at
                         AND v_window.starts_at <= p_at AND p_at < v_window.ends_at)
       OR EXISTS (SELECT 1 FROM arcade_round.league_publications AS p WHERE p.riyadh_date = v_day) THEN
        published_at := (SELECT p.published_at FROM arcade_round.league_publications AS p WHERE p.riyadh_date = v_day);
        created := false;
        snapshot_bytes := arcade_round.league_snapshot_bytes();
        RETURN NEXT; RETURN;
    END IF;
    SELECT p.pub_id INTO v_prev FROM arcade_round.league_publications AS p ORDER BY p.riyadh_date DESC LIMIT 1;
    INSERT INTO arcade_round.league_publications (riyadh_date, published_at, source)
    VALUES (v_day, p_at, p_source) RETURNING pub_id INTO v_pub;

    INSERT INTO arcade_round.league_daily_level (pub_id, game, level, player_id, place, points, play_time_ms, prev_place)
    -- The previous place by primary key, one lookup per row: never a join the planner could get wrong on a
    -- table whose statistics lag behind its daily growth.
    SELECT v_pub, r.game, r.level, r.player_id, r.place, r.points, r.play_time_ms,
           (SELECT prev.place FROM arcade_round.league_daily_level AS prev
             WHERE prev.pub_id = v_prev AND prev.game = r.game AND prev.level = r.level AND prev.player_id = r.player_id)
      FROM (SELECT b.game, b.level, b.player_id, b.points, b.play_time_ms,
                   pg_catalog.rank() OVER (PARTITION BY b.game, b.level
                                           ORDER BY b.points DESC, arcade_round.play_tenths(b.play_time_ms)) AS place
              FROM arcade_round.league_bests AS b
             WHERE b.points > 0) AS r;

    INSERT INTO arcade_round.league_daily_game (pub_id, game, player_id, place, total_points, play_time_ms, levels_played, prev_place)
    SELECT v_pub, r.game, r.player_id, r.place, r.total, r.play_time_ms, r.levels,
           (SELECT prev.place FROM arcade_round.league_daily_game AS prev
             WHERE prev.pub_id = v_prev AND prev.game = r.game AND prev.player_id = r.player_id)
      FROM (SELECT t.*, pg_catalog.rank() OVER (PARTITION BY t.game
                                                ORDER BY t.total DESC, arcade_round.play_tenths(t.play_time_ms)) AS place
              FROM (SELECT b.game, b.player_id, pg_catalog.sum(b.points)::integer AS total,
                           pg_catalog.sum(b.play_time_ms)::bigint AS play_time_ms, pg_catalog.count(*)::smallint AS levels
                      FROM arcade_round.league_bests AS b
                     WHERE b.points > 0
                     GROUP BY b.game, b.player_id) AS t) AS r;
    -- Fresh statistics for tomorrow's previous-place lookups: the tables grow by a whole copy a day, faster
    -- than autovacuum may notice, and a planner that believes them empty scans them once per row.
    ANALYZE arcade_round.league_daily_level;
    ANALYZE arcade_round.league_daily_game;
    published_at := p_at;
    created := true;
    snapshot_bytes := arcade_round.league_snapshot_bytes();
    RETURN NEXT;
END
$$;

-- ── Runtime functions ───────────────────────────────────────────────────────────────────────────

-- The scheduled publication: source 'midnight' (the 00:00 Riyadh trigger) or 'catch_up' (hourly upkeep, RD-5),
-- always at the database's own time.
CREATE FUNCTION arcade_round.league_publish(p_source text)
RETURNS TABLE (riyadh_date date, published_at timestamptz, created boolean, snapshot_bytes bigint)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT * FROM arcade_round.league_publish_at(p_source, pg_catalog.now())
$$;

-- The latest copy (none: all NULL) and where the competition stands now: upcoming | open | ended | closed.
CREATE FUNCTION arcade_round.league_publication_latest()
RETURNS TABLE (riyadh_date date, published_at timestamptz, source text, window_state text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT p.riyadh_date, p.published_at, p.source,
           CASE WHEN w.id IS NULL THEN 'closed'
                WHEN pg_catalog.now() < w.starts_at THEN 'upcoming'
                WHEN pg_catalog.now() < w.ends_at THEN 'open'
                ELSE 'ended' END
      FROM (SELECT 1) AS one
      LEFT JOIN LATERAL (SELECT * FROM arcade_round.league_publications ORDER BY riyadh_date DESC LIMIT 1) AS p ON true
      LEFT JOIN arcade_round.league_window AS w ON true
$$;

-- One game and level of the latest copy: every place up to 10 (so all players tied at 10th, C51) and the
-- requesting device's own row (is_you) even below. Names come from the current profile: NULL when hidden
-- (decision 6) or when the player no longer exists (deleted, TQ-1); places and points never change.
-- No ids. p_device may be NULL (no player on this device).
CREATE FUNCTION arcade_round.league_published_board(p_game text, p_level text, p_device text)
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
    SELECT p.pub_id INTO v_pub FROM arcade_round.league_publications AS p ORDER BY p.riyadh_date DESC LIMIT 1;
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

-- The requesting player's own overall standing in one game, from the latest copy (OD-2, C32, C66): never
-- another player's. status: ok | no_player (no player on this device) | not_published | no_result.
CREATE FUNCTION arcade_round.league_published_standing(p_game text, p_device text)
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
    SELECT p.pub_id INTO v_pub FROM arcade_round.league_publications AS p ORDER BY p.riyadh_date DESC LIMIT 1;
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

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA arcade_round FROM PUBLIC;

DO $runtime_access$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'robotactic_app') THEN
        GRANT EXECUTE ON FUNCTION
            arcade_round.league_publish(text),
            arcade_round.league_publication_latest(),
            arcade_round.league_published_board(text, text, text),
            arcade_round.league_published_standing(text, text)
        TO robotactic_app;
    END IF;
END
$runtime_access$;

RESET ROLE;

INSERT INTO public.schema_migrations(name) VALUES ('023_league_daily_publication.sql');

-- Migration: 024_feature_visibility_and_admin_audit.sql
-- Game and Hacker Mode visibility (Private Preview, revision 5, final decisions D-A to D-G) and the general
-- admin audit log.
--   Visibility controls DISCOVERY on the public website only, never access: a game's direct URL works for
--   anyone in every state, its files stay public, and opening it needs no database lookup. Public is listed;
--   Private Preview and Hidden are not listed (Private Preview shows a small notice when opened by link).
--   Every feature starts Public, so applying this changes nothing.
--   admin_audit_log: append-only (no UPDATE, DELETE or TRUNCATE by anyone) record of visibility changes and admin
--   account permission changes, written in the same transaction as the change. Actor and target are stored as
--   ids and snapshots without foreign keys, so deleting an account never changes or blocks an audit row.
CREATE TABLE IF NOT EXISTS feature_visibility (
    feature_key VARCHAR(30) PRIMARY KEY
        CHECK (feature_key IN ('robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake', 'hidden-protocol')),
    kind VARCHAR(10) NOT NULL CHECK (kind IN ('game', 'special')),
    state VARCHAR(20) NOT NULL DEFAULT 'public' CHECK (state IN ('public', 'private_preview', 'hidden')),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_by INTEGER
);

INSERT INTO feature_visibility (feature_key, kind) VALUES
    ('robo-factory', 'game'), ('robo-pairs', 'game'), ('face-lab', 'game'), ('circuit-rush', 'game'),
    ('robo-recall', 'game'), ('robo-snake', 'game'), ('hidden-protocol', 'special')
ON CONFLICT (feature_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS admin_audit_log (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actor_id INTEGER NOT NULL,
    actor_login VARCHAR(40) NOT NULL,
    action VARCHAR(40) NOT NULL CHECK (action IN (
        'visibility_changed',
        'admin_created', 'admin_deleted', 'admin_role_changed', 'admin_permission_granted', 'admin_permission_revoked',
        'admin_activated', 'admin_deactivated', 'admin_password_reset')),
    target_type VARCHAR(20) NOT NULL CHECK (target_type IN ('feature', 'admin_user')),
    target_id VARCHAR(40) NOT NULL,
    target_label VARCHAR(80),
    detail JSONB NOT NULL DEFAULT '{}' CHECK (octet_length(detail::text) <= 2048)
);
CREATE INDEX IF NOT EXISTS admin_audit_log_at_idx ON admin_audit_log (at DESC, id DESC);

CREATE OR REPLACE FUNCTION admin_audit_log_append_only() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'audit_append_only';
END
$$;
DROP TRIGGER IF EXISTS admin_audit_log_no_change ON admin_audit_log;
CREATE TRIGGER admin_audit_log_no_change BEFORE UPDATE OR DELETE ON admin_audit_log
    FOR EACH ROW EXECUTE FUNCTION admin_audit_log_append_only();
DROP TRIGGER IF EXISTS admin_audit_log_no_truncate ON admin_audit_log;
CREATE TRIGGER admin_audit_log_no_truncate BEFORE TRUNCATE ON admin_audit_log
    FOR EACH STATEMENT EXECUTE FUNCTION admin_audit_log_append_only();
REVOKE ALL ON FUNCTION admin_audit_log_append_only() FROM PUBLIC;

-- Reads and writes go through the backend only; keep Supabase Data API roles out.
ALTER TABLE feature_visibility ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON feature_visibility, admin_audit_log FROM PUBLIC;
DO $access$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON feature_visibility, admin_audit_log FROM anon;
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON feature_visibility, admin_audit_log FROM authenticated;
    END IF;
END
$access$;

INSERT INTO public.schema_migrations(name) VALUES ('024_feature_visibility_and_admin_audit.sql');

-- Migration: 025_league_schedule_and_read_protection.sql
-- G.2 decisions 3 and 7 and the competition schedule (owner approvals of 2026-12-13; v1.28).
--   Decision 7: index league_bests (round_id) for the admin results list and exclusion (no duplicate: IF NOT EXISTS).
--   Schedule: the competition window gains a daily publication time (minutes after 00:00 Riyadh; default 0, C66).
--     Copies are taken only when due: on or after that day's publication time, inside the window. A periodic
--     trigger asks every 5 minutes; a copy within 10 minutes of the due time is 'scheduled', later 'catch_up'
--     (stamped with its real time, RD-5); one copy per Riyadh date, never back-filled, never changed.
--   league_admin_set_schedule: the Dashboard's schedule change (Super Admin, checked by the API), under the
--     publication lock, so a change and a publication never interleave. A start cannot change once the
--     competition has started (C2); an end cannot change once it has passed (C42), nor move into the past.
--   The general audit log (migration 024) gains the schedule change and the League exclusion (decision 3).
-- Requires migrations 023 and 024.
DO $require$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'arcade_round' AND c.relname = 'league_publications')
       OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'admin_audit_log') THEN
        RAISE EXCEPTION 'Run migrations 023 and 024 before migration 025.';
    END IF;
END
$require$;

ALTER TABLE public.admin_audit_log DROP CONSTRAINT IF EXISTS admin_audit_log_action_check;
ALTER TABLE public.admin_audit_log ADD CONSTRAINT admin_audit_log_action_check CHECK (action IN (
    'visibility_changed',
    'admin_created', 'admin_deleted', 'admin_role_changed', 'admin_permission_granted', 'admin_permission_revoked',
    'admin_activated', 'admin_deactivated', 'admin_password_reset',
    'league_schedule_changed', 'league_result_excluded'));
ALTER TABLE public.admin_audit_log DROP CONSTRAINT IF EXISTS admin_audit_log_target_type_check;
ALTER TABLE public.admin_audit_log ADD CONSTRAINT admin_audit_log_target_type_check CHECK (target_type IN ('feature', 'admin_user', 'league_schedule', 'league_result'));

SET LOCAL ROLE arcade_round_owner;

CREATE INDEX IF NOT EXISTS league_bests_round_idx ON arcade_round.league_bests (round_id);

ALTER TABLE arcade_round.league_window
    ADD COLUMN IF NOT EXISTS publish_minute smallint NOT NULL DEFAULT 0 CHECK (publish_minute BETWEEN 0 AND 1439);

ALTER TABLE arcade_round.league_publications DROP CONSTRAINT IF EXISTS league_publications_source_check;
ALTER TABLE arcade_round.league_publications ADD CONSTRAINT league_publications_source_check
    CHECK (source IN ('midnight', 'scheduled', 'catch_up'));

-- Publication: as migration 023, but due at the configured time, and the stored source decided from the schedule.
CREATE OR REPLACE FUNCTION arcade_round.league_publish_at(p_source text, p_at timestamptz)
RETURNS TABLE (riyadh_date date, published_at timestamptz, created boolean, snapshot_bytes bigint)
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_day date;
    v_due timestamptz;
    v_window arcade_round.league_window%ROWTYPE;
    v_prev bigint;
    v_pub bigint;
BEGIN
    -- p_source names the trigger that asked; the stored source is decided here from the schedule alone.
    IF p_source IS NULL OR p_source NOT IN ('midnight', 'scheduled', 'catch_up') OR p_at IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    -- One publisher at a time, and never while the schedule is being changed (league_admin_set_schedule takes
    -- the same lock): a scheduled run, the hourly catch-up and a schedule change are strictly ordered.
    PERFORM pg_catalog.pg_advisory_xact_lock(7302302301);
    v_day := arcade_round.pool_day(p_at);
    riyadh_date := v_day;
    SELECT * INTO v_window FROM arcade_round.league_window;
    -- Today's copy is due at today's publication time (Riyadh; default 00:00, migration 025). Before it, nothing.
    IF FOUND THEN v_due := (v_day::timestamp AT TIME ZONE 'Asia/Riyadh') + pg_catalog.make_interval(mins => v_window.publish_minute); END IF;
    IF NOT FOUND OR p_at < v_due
       OR NOT (v_window.starts_at <= v_due AND v_due < v_window.ends_at
               AND v_window.starts_at <= p_at AND p_at < v_window.ends_at)
       OR EXISTS (SELECT 1 FROM arcade_round.league_publications AS p WHERE p.riyadh_date = v_day) THEN
        published_at := (SELECT p.published_at FROM arcade_round.league_publications AS p WHERE p.riyadh_date = v_day);
        created := false;
        snapshot_bytes := arcade_round.league_snapshot_bytes();
        RETURN NEXT; RETURN;
    END IF;
    SELECT p.pub_id INTO v_prev FROM arcade_round.league_publications AS p ORDER BY p.riyadh_date DESC LIMIT 1;
    -- 'scheduled' within 10 minutes of the due time (two periodic runs), else 'catch_up' (RD-5): always the real time.
    INSERT INTO arcade_round.league_publications (riyadh_date, published_at, source)
    VALUES (v_day, p_at, CASE WHEN p_at < v_due + interval '10 minutes' THEN 'scheduled' ELSE 'catch_up' END) RETURNING pub_id INTO v_pub;

    INSERT INTO arcade_round.league_daily_level (pub_id, game, level, player_id, place, points, play_time_ms, prev_place)
    -- The previous place by primary key, one lookup per row: never a join the planner could get wrong on a
    -- table whose statistics lag behind its daily growth.
    SELECT v_pub, r.game, r.level, r.player_id, r.place, r.points, r.play_time_ms,
           (SELECT prev.place FROM arcade_round.league_daily_level AS prev
             WHERE prev.pub_id = v_prev AND prev.game = r.game AND prev.level = r.level AND prev.player_id = r.player_id)
      FROM (SELECT b.game, b.level, b.player_id, b.points, b.play_time_ms,
                   pg_catalog.rank() OVER (PARTITION BY b.game, b.level
                                           ORDER BY b.points DESC, arcade_round.play_tenths(b.play_time_ms)) AS place
              FROM arcade_round.league_bests AS b
             WHERE b.points > 0) AS r;

    INSERT INTO arcade_round.league_daily_game (pub_id, game, player_id, place, total_points, play_time_ms, levels_played, prev_place)
    SELECT v_pub, r.game, r.player_id, r.place, r.total, r.play_time_ms, r.levels,
           (SELECT prev.place FROM arcade_round.league_daily_game AS prev
             WHERE prev.pub_id = v_prev AND prev.game = r.game AND prev.player_id = r.player_id)
      FROM (SELECT t.*, pg_catalog.rank() OVER (PARTITION BY t.game
                                                ORDER BY t.total DESC, arcade_round.play_tenths(t.play_time_ms)) AS place
              FROM (SELECT b.game, b.player_id, pg_catalog.sum(b.points)::integer AS total,
                           pg_catalog.sum(b.play_time_ms)::bigint AS play_time_ms, pg_catalog.count(*)::smallint AS levels
                      FROM arcade_round.league_bests AS b
                     WHERE b.points > 0
                     GROUP BY b.game, b.player_id) AS t) AS r;
    -- Fresh statistics for tomorrow's previous-place lookups: the tables grow by a whole copy a day, faster
    -- than autovacuum may notice, and a planner that believes them empty scans them once per row.
    ANALYZE arcade_round.league_daily_level;
    ANALYZE arcade_round.league_daily_game;
    published_at := p_at;
    created := true;
    snapshot_bytes := arcade_round.league_snapshot_bytes();
    RETURN NEXT;
END
$$;

-- The schedule as stored (no row: not configured; the competition is closed).
CREATE FUNCTION arcade_round.league_admin_schedule()
RETURNS TABLE (starts_at timestamptz, ends_at timestamptz, publish_minute smallint, configured boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT w.starts_at, w.ends_at, w.publish_minute, w.id IS NOT NULL
      FROM (SELECT 1) AS one LEFT JOIN arcade_round.league_window AS w ON true
$$;

-- Sets the competition window and the daily publication time, at the database's own time. The API checks the
-- admin's role (Super Admin) first and writes the audit row in the same transaction. Returns the old values.
-- status: done | unchanged | bad_window (end not after start) | start_locked (the competition has started)
--         | end_locked (the end has passed, C42) | end_in_past
CREATE FUNCTION arcade_round.league_admin_set_schedule(p_starts timestamptz, p_ends timestamptz, p_publish_minute integer)
RETURNS TABLE (status text, old_starts timestamptz, old_ends timestamptz, old_publish_minute smallint)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '5s' AS $$
DECLARE
    v_old arcade_round.league_window%ROWTYPE;
    v_now timestamptz := pg_catalog.now();
    v_same_start boolean;
    v_same_end boolean;
BEGIN
    IF p_starts IS NULL OR p_ends IS NULL OR p_publish_minute IS NULL OR p_publish_minute NOT BETWEEN 0 AND 1439 THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    PERFORM pg_catalog.pg_advisory_xact_lock(7302302301);
    SELECT * INTO v_old FROM arcade_round.league_window FOR UPDATE;
    IF FOUND THEN old_starts := v_old.starts_at; old_ends := v_old.ends_at; old_publish_minute := v_old.publish_minute; END IF;
    IF p_ends <= p_starts THEN status := 'bad_window'; RETURN NEXT; RETURN; END IF;
    -- Compared to the millisecond, the precision a browser sends back: a value shown and returned unchanged is
    -- the same value, and is kept exactly as stored.
    v_same_start := FOUND AND pg_catalog.date_trunc('milliseconds', p_starts) = pg_catalog.date_trunc('milliseconds', v_old.starts_at);
    v_same_end := FOUND AND pg_catalog.date_trunc('milliseconds', p_ends) = pg_catalog.date_trunc('milliseconds', v_old.ends_at);
    IF v_same_start AND v_same_end AND p_publish_minute = v_old.publish_minute THEN
        status := 'unchanged'; RETURN NEXT; RETURN;
    END IF;
    IF FOUND AND NOT v_same_start AND v_now >= v_old.starts_at THEN status := 'start_locked'; RETURN NEXT; RETURN; END IF;
    IF FOUND AND NOT v_same_end AND v_now >= v_old.ends_at THEN status := 'end_locked'; RETURN NEXT; RETURN; END IF;
    IF NOT v_same_end AND p_ends <= v_now THEN status := 'end_in_past'; RETURN NEXT; RETURN; END IF;
    INSERT INTO arcade_round.league_window (id, starts_at, ends_at, publish_minute)
    VALUES (true, CASE WHEN v_same_start THEN v_old.starts_at ELSE p_starts END, CASE WHEN v_same_end THEN v_old.ends_at ELSE p_ends END, p_publish_minute)
    ON CONFLICT (id) DO UPDATE SET starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at, publish_minute = EXCLUDED.publish_minute;
    status := 'done'; RETURN NEXT;
END
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA arcade_round FROM PUBLIC;

DO $runtime_access$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'robotactic_app') THEN
        GRANT EXECUTE ON FUNCTION arcade_round.league_admin_schedule(), arcade_round.league_admin_set_schedule(timestamptz, timestamptz, integer)
        TO robotactic_app;
    END IF;
END
$runtime_access$;

RESET ROLE;

INSERT INTO public.schema_migrations(name) VALUES ('025_league_schedule_and_read_protection.sql');

-- Migration: 026_league_schedule_publish_steps.sql
-- Competition schedule corrections (specification v1.29; owner decisions of 2026-12-13, DECISION-LOG D38-D40).
--   C66 (amended): the daily publication time is configurable in 5-minute steps (the Worker's publication check runs
--   every 5 minutes), so a saved time is always met by a check; default 00:00 Riyadh. Enforced here as well as in
--   the API. The end boundary (C41 amended: 00:00 Riyadh after the final day) needs no schema change: the window is
--   [starts_at, ends_at) as before, and the API sets ends_at to that instant.
-- Requires migration 025.
DO $require$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute AS a JOIN pg_catalog.pg_class AS c ON c.oid = a.attrelid
                     JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
                    WHERE n.nspname = 'arcade_round' AND c.relname = 'league_window' AND a.attname = 'publish_minute' AND NOT a.attisdropped) THEN
        RAISE EXCEPTION 'Run migration 025 before migration 026.';
    END IF;
END
$require$;

SET LOCAL ROLE arcade_round_owner;

ALTER TABLE arcade_round.league_window DROP CONSTRAINT IF EXISTS league_window_publish_step_check;
ALTER TABLE arcade_round.league_window ADD CONSTRAINT league_window_publish_step_check CHECK (publish_minute % 5 = 0);

-- As migration 025, refusing a publication time that is not in 5-minute steps.
CREATE OR REPLACE FUNCTION arcade_round.league_admin_set_schedule(p_starts timestamptz, p_ends timestamptz, p_publish_minute integer)
RETURNS TABLE (status text, old_starts timestamptz, old_ends timestamptz, old_publish_minute smallint)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '5s' AS $$
DECLARE
    v_old arcade_round.league_window%ROWTYPE;
    v_now timestamptz := pg_catalog.now();
    v_same_start boolean;
    v_same_end boolean;
BEGIN
    IF p_starts IS NULL OR p_ends IS NULL OR p_publish_minute IS NULL OR p_publish_minute NOT BETWEEN 0 AND 1439
       OR p_publish_minute % 5 <> 0 THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    PERFORM pg_catalog.pg_advisory_xact_lock(7302302301);
    SELECT * INTO v_old FROM arcade_round.league_window FOR UPDATE;
    IF FOUND THEN old_starts := v_old.starts_at; old_ends := v_old.ends_at; old_publish_minute := v_old.publish_minute; END IF;
    IF p_ends <= p_starts THEN status := 'bad_window'; RETURN NEXT; RETURN; END IF;
    -- Compared to the millisecond, the precision a browser sends back: a value shown and returned unchanged is
    -- the same value, and is kept exactly as stored.
    v_same_start := FOUND AND pg_catalog.date_trunc('milliseconds', p_starts) = pg_catalog.date_trunc('milliseconds', v_old.starts_at);
    v_same_end := FOUND AND pg_catalog.date_trunc('milliseconds', p_ends) = pg_catalog.date_trunc('milliseconds', v_old.ends_at);
    IF v_same_start AND v_same_end AND p_publish_minute = v_old.publish_minute THEN
        status := 'unchanged'; RETURN NEXT; RETURN;
    END IF;
    IF FOUND AND NOT v_same_start AND v_now >= v_old.starts_at THEN status := 'start_locked'; RETURN NEXT; RETURN; END IF;
    IF FOUND AND NOT v_same_end AND v_now >= v_old.ends_at THEN status := 'end_locked'; RETURN NEXT; RETURN; END IF;
    IF NOT v_same_end AND p_ends <= v_now THEN status := 'end_in_past'; RETURN NEXT; RETURN; END IF;
    INSERT INTO arcade_round.league_window (id, starts_at, ends_at, publish_minute)
    VALUES (true, CASE WHEN v_same_start THEN v_old.starts_at ELSE p_starts END, CASE WHEN v_same_end THEN v_old.ends_at ELSE p_ends END, p_publish_minute)
    ON CONFLICT (id) DO UPDATE SET starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at, publish_minute = EXCLUDED.publish_minute;
    status := 'done'; RETURN NEXT;
END
$$;


-- The latest copy and the competition's state, now with the configured publication time (minutes after 00:00
-- Riyadh), so the public pages show the real time instead of assuming midnight. A new result column needs a new
-- function: dropped and created again with the same signature and grant.
DROP FUNCTION arcade_round.league_publication_latest();
CREATE FUNCTION arcade_round.league_publication_latest()
RETURNS TABLE (riyadh_date date, published_at timestamptz, source text, window_state text, publish_minute smallint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT p.riyadh_date, p.published_at, p.source,
           CASE WHEN w.id IS NULL THEN 'closed'
                WHEN pg_catalog.now() < w.starts_at THEN 'upcoming'
                WHEN pg_catalog.now() < w.ends_at THEN 'open'
                ELSE 'ended' END,
           w.publish_minute
      FROM (SELECT 1) AS one
      LEFT JOIN LATERAL (SELECT * FROM arcade_round.league_publications ORDER BY riyadh_date DESC LIMIT 1) AS p ON true
      LEFT JOIN arcade_round.league_window AS w ON true
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA arcade_round FROM PUBLIC;

DO $runtime_access$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'robotactic_app') THEN
        GRANT EXECUTE ON FUNCTION arcade_round.league_admin_set_schedule(timestamptz, timestamptz, integer),
            arcade_round.league_publication_latest() TO robotactic_app;
    END IF;
END
$runtime_access$;

RESET ROLE;

INSERT INTO public.schema_migrations(name) VALUES ('026_league_schedule_publish_steps.sql');

-- Migration: 027_games_section_visibility.sql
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

INSERT INTO public.schema_migrations(name) VALUES ('027_games_section_visibility.sql');

-- Migration: 028_hidden_protocol_section_visibility.sql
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

INSERT INTO public.schema_migrations(name) VALUES ('028_hidden_protocol_section_visibility.sql');

-- Migration: 029_league_closing_and_finalization.sql
-- League closing and official results (F-2a; docs/league-f2a-decisions.md D41–D49; COMPETITIVE-LEAGUE-DESIGN.md
-- C13, C14, C21, C22, C27, C28, C32, C38, C40, C63, §9; owner approval of 2026-12-14).
--   C14 (D41): a round opened before the end may finish during a 5-minute grace period; its result counts only if
--     it arrives before ends_at + 5 minutes (the server's clock), and the round is no longer valid from that
--     instant (load and commit refuse it: round_expired). Nothing opens at or after ends_at (unchanged).
--   Copies gain a kind (D44): 'daily' (every existing copy, unchanged), 'closing' and 'final'. Daily copies stay one
--     per Riyadh date; at most one closing and one final copy exist. Adding the column rewrites no row and fires no
--     trigger: the immutability triggers of migration 023 stay in force for every copy.
--   Closing (D43): at the first publication check at or after ends_at + 10 minutes (grace + drain), one provisional
--     copy, taken after every result still being written has committed (SHARE lock on league_bests).
--   Official results (D43, D45–D48): league_admin_finalize, Super Admin (checked by the API, scope league-finalize),
--     bound to the expected closing copy, recomputes from league_bests in one transaction with its finalisation
--     record (who, when, input checksum, reconciliation against the closing copy) and a League audit row; the API
--     writes the general audit row in the same transaction. Finalising again returns the first record. Names in
--     the official copy are frozen (C38); C40 anonymisation is the only later change (league_final_anonymise).
--   After finalisation, exclusions are refused; nothing recomputes the official copy.
--   Every ranking (daily, closing, final, preview) comes from the same two functions: points, then play time in
--   whole tenths of a second, equal on both sharing the place (C26–C28, C75; unchanged from migration 023).
-- Requires migrations 026 and 027.
DO $require$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute AS a JOIN pg_catalog.pg_class AS c ON c.oid = a.attrelid
                     JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
                    WHERE n.nspname = 'arcade_round' AND c.relname = 'league_window' AND a.attname = 'publish_minute' AND NOT a.attisdropped)
       OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conname = 'league_window_publish_step_check')
       OR NOT EXISTS (SELECT 1 FROM public.public_section_visibility WHERE section_key = 'games') THEN
        RAISE EXCEPTION 'Run migrations 026 and 027 before migration 029.';
    END IF;
END
$require$;

-- The general audit log (migration 024) gains the official finalisation (the lists of migration 027, plus one).
ALTER TABLE public.admin_audit_log DROP CONSTRAINT IF EXISTS admin_audit_log_action_check;
ALTER TABLE public.admin_audit_log ADD CONSTRAINT admin_audit_log_action_check CHECK (action IN (
    'visibility_changed',
    'admin_created', 'admin_deleted', 'admin_role_changed', 'admin_permission_granted', 'admin_permission_revoked',
    'admin_activated', 'admin_deactivated', 'admin_password_reset',
    'league_schedule_changed', 'league_result_excluded',
    'section_visibility_changed',
    'league_results_finalized'));
ALTER TABLE public.admin_audit_log DROP CONSTRAINT IF EXISTS admin_audit_log_target_type_check;
ALTER TABLE public.admin_audit_log ADD CONSTRAINT admin_audit_log_target_type_check
    CHECK (target_type IN ('feature', 'admin_user', 'league_schedule', 'league_result', 'section', 'league_results'));

SET LOCAL ROLE arcade_round_owner;

-- ── Copies: kind, uniqueness ────────────────────────────────────────────────────────────────────

ALTER TABLE arcade_round.league_publications
    ADD COLUMN kind text NOT NULL DEFAULT 'daily' CHECK (kind IN ('daily', 'closing', 'final'));
ALTER TABLE arcade_round.league_publications DROP CONSTRAINT league_publications_source_check;
ALTER TABLE arcade_round.league_publications ADD CONSTRAINT league_publications_source_check
    CHECK (source IN ('midnight', 'scheduled', 'catch_up', 'admin') AND ((kind = 'final') = (source = 'admin')));
-- One daily copy per Riyadh date (as before); the closing and the final copy have their own date and are unique.
ALTER TABLE arcade_round.league_publications DROP CONSTRAINT league_publications_riyadh_date_key;
CREATE UNIQUE INDEX league_publications_daily_date ON arcade_round.league_publications (riyadh_date) WHERE kind = 'daily';
CREATE UNIQUE INDEX league_publications_one_closing_final ON arcade_round.league_publications (kind) WHERE kind IN ('closing', 'final');

-- The League audit gains the official finalisation.
ALTER TABLE arcade_round.league_admin_audit DROP CONSTRAINT league_admin_audit_action_check;
ALTER TABLE arcade_round.league_admin_audit ADD CONSTRAINT league_admin_audit_action_check
    CHECK (action IN ('hide_player', 'show_player', 'rename_player', 'exclude_result', 'finalize_results'));

-- ── The finalisation record and the frozen names ────────────────────────────────────────────────

-- One row: created with the closing copy, completed once by the official finalisation, then never changed.
CREATE TABLE arcade_round.league_finalization (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    ends_at timestamptz NOT NULL,                     -- the competition end the closing copy was taken for
    closing_pub_id bigint NOT NULL UNIQUE REFERENCES arcade_round.league_publications ON DELETE RESTRICT,
    closed_at timestamptz NOT NULL,                   -- the closing copy's time (its published_at)
    recorded_at timestamptz NOT NULL DEFAULT pg_catalog.now(),   -- when the database wrote it (exclusions are counted from here)
    final_pub_id bigint UNIQUE REFERENCES arcade_round.league_publications ON DELETE RESTRICT,
    finalized_at timestamptz,
    finalized_by text CHECK (pg_catalog.char_length(finalized_by) BETWEEN 1 AND 64),   -- the admin account id
    inputs_checksum text CHECK (inputs_checksum ~ '^[0-9a-f]{64}$'),
    note text CHECK (pg_catalog.char_length(note) <= 500),
    reconciliation jsonb CHECK (pg_catalog.octet_length(reconciliation::text) <= 16384),
    CHECK ((final_pub_id IS NULL) = (finalized_at IS NULL) AND (finalized_at IS NULL) = (finalized_by IS NULL)
           AND (finalized_at IS NULL) = (inputs_checksum IS NULL) AND (finalized_at IS NULL) = (reconciliation IS NULL))
);

-- The official copy's names as they were at finalisation (C38): nickname and hidden state. Only C40 changes them.
CREATE TABLE arcade_round.league_final_names (
    pub_id bigint NOT NULL REFERENCES arcade_round.league_publications ON DELETE RESTRICT,
    player_id uuid NOT NULL,                          -- no foreign key to players (TQ-1): a deletion keeps the row
    nickname text CHECK (pg_catalog.char_length(nickname) BETWEEN 1 AND 32),
    hidden boolean NOT NULL,
    anonymised_at timestamptz,
    PRIMARY KEY (pub_id, player_id),
    CHECK ((anonymised_at IS NULL) = (nickname IS NOT NULL))
);

ALTER TABLE arcade_round.league_finalization ENABLE ROW LEVEL SECURITY;
ALTER TABLE arcade_round.league_final_names ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON arcade_round.league_finalization, arcade_round.league_final_names FROM PUBLIC;

-- The record is completed once (closing → official) and never changed or removed afterwards, by any role.
CREATE FUNCTION arcade_round.league_finalization_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND OLD.final_pub_id IS NULL AND NEW.final_pub_id IS NOT NULL
       AND NEW.id = OLD.id AND NEW.ends_at = OLD.ends_at AND NEW.closing_pub_id = OLD.closing_pub_id AND NEW.closed_at = OLD.closed_at
       AND NEW.recorded_at = OLD.recorded_at THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'finalization_immutable';
END
$$;
CREATE TRIGGER league_finalization_guard BEFORE UPDATE OR DELETE ON arcade_round.league_finalization
    FOR EACH ROW EXECUTE FUNCTION arcade_round.league_finalization_guard();
CREATE TRIGGER league_finalization_no_truncate BEFORE TRUNCATE ON arcade_round.league_finalization
    FOR EACH STATEMENT EXECUTE FUNCTION arcade_round.league_snapshot_immutable();

-- A frozen name changes only by C40 anonymisation (nickname removed, time recorded); nothing else, by any role.
CREATE FUNCTION arcade_round.league_final_names_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND OLD.anonymised_at IS NULL AND NEW.anonymised_at IS NOT NULL AND NEW.nickname IS NULL
       AND NEW.pub_id = OLD.pub_id AND NEW.player_id = OLD.player_id AND NEW.hidden = OLD.hidden THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'snapshot_immutable';
END
$$;
CREATE TRIGGER league_final_names_guard BEFORE UPDATE OR DELETE ON arcade_round.league_final_names
    FOR EACH ROW EXECUTE FUNCTION arcade_round.league_final_names_guard();
CREATE TRIGGER league_final_names_no_truncate BEFORE TRUNCATE ON arcade_round.league_final_names
    FOR EACH STATEMENT EXECUTE FUNCTION arcade_round.league_snapshot_immutable();

-- ── Internal helpers (never granted) ────────────────────────────────────────────────────────────

-- C14: the end of the grace period, ends_at + 5 minutes; NULL when there is no window.
CREATE FUNCTION arcade_round.league_grace_end() RETURNS timestamptz
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT w.ends_at + interval '5 minutes' FROM arcade_round.league_window AS w
$$;

-- The current ranking of every game and level (the per-level boards), exactly as migration 023 ranks them.
CREATE FUNCTION arcade_round.league_rank_levels()
RETURNS TABLE (game text, level text, player_id uuid, place bigint, points integer, play_time_ms integer)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT b.game, b.level, b.player_id,
           pg_catalog.rank() OVER (PARTITION BY b.game, b.level ORDER BY b.points DESC, arcade_round.play_tenths(b.play_time_ms)),
           b.points, b.play_time_ms
      FROM arcade_round.league_bests AS b
     WHERE b.points > 0
$$;

-- The current ranking of every game by its total (the sum of the five level bests above 0), as migration 023.
CREATE FUNCTION arcade_round.league_rank_games()
RETURNS TABLE (game text, player_id uuid, place bigint, total_points integer, play_time_ms bigint, levels_played smallint)
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT t.game, t.player_id,
           pg_catalog.rank() OVER (PARTITION BY t.game ORDER BY t.total DESC, arcade_round.play_tenths(t.play_time_ms)),
           t.total, t.play_time_ms, t.levels
      FROM (SELECT b.game, b.player_id, pg_catalog.sum(b.points)::integer AS total,
                   pg_catalog.sum(b.play_time_ms)::bigint AS play_time_ms, pg_catalog.count(*)::smallint AS levels
              FROM arcade_round.league_bests AS b
             WHERE b.points > 0
             GROUP BY b.game, b.player_id) AS t
$$;

-- Takes one copy of the current rankings: its publication row, every level row and every game row, with the
-- previous place from the latest copy before it (movement). The caller holds the publication lock.
CREATE FUNCTION arcade_round.league_take_copy(p_day date, p_at timestamptz, p_source text, p_kind text) RETURNS bigint
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_prev bigint;
    v_pub bigint;
BEGIN
    SELECT p.pub_id INTO v_prev FROM arcade_round.league_publications AS p ORDER BY p.pub_id DESC LIMIT 1;
    INSERT INTO arcade_round.league_publications (riyadh_date, published_at, source, kind)
    VALUES (p_day, p_at, p_source, p_kind) RETURNING pub_id INTO v_pub;

    INSERT INTO arcade_round.league_daily_level (pub_id, game, level, player_id, place, points, play_time_ms, prev_place)
    -- The previous place by primary key, one lookup per row: never a join the planner could get wrong on a
    -- table whose statistics lag behind its daily growth.
    SELECT v_pub, r.game, r.level, r.player_id, r.place, r.points, r.play_time_ms,
           (SELECT prev.place FROM arcade_round.league_daily_level AS prev
             WHERE prev.pub_id = v_prev AND prev.game = r.game AND prev.level = r.level AND prev.player_id = r.player_id)
      FROM arcade_round.league_rank_levels() AS r;

    INSERT INTO arcade_round.league_daily_game (pub_id, game, player_id, place, total_points, play_time_ms, levels_played, prev_place)
    SELECT v_pub, r.game, r.player_id, r.place, r.total_points, r.play_time_ms, r.levels_played,
           (SELECT prev.place FROM arcade_round.league_daily_game AS prev
             WHERE prev.pub_id = v_prev AND prev.game = r.game AND prev.player_id = r.player_id)
      FROM arcade_round.league_rank_games() AS r;
    -- Fresh statistics for the next copy's previous-place lookups (as migration 023).
    ANALYZE arcade_round.league_daily_level;
    ANALYZE arcade_round.league_daily_game;
    RETURN v_pub;
END
$$;

-- The checksum of the official inputs: every level best above 0, in a fixed order (sha256, hex).
CREATE FUNCTION arcade_round.league_inputs_checksum() RETURNS text
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(COALESCE(pg_catalog.string_agg(
               pg_catalog.format('%s|%s|%s|%s|%s|%s', b.player_id, b.game, b.level, b.points, b.play_time_ms, b.round_id), ','
               ORDER BY b.player_id, b.game, b.level), ''), 'UTF8')), 'hex')
      FROM arcade_round.league_bests AS b
     WHERE b.points > 0
$$;

-- The differences between the closing copy and the rankings as they stand now (exclusions counted from p_since, the
-- time the database wrote the closing copy) (or as the official copy took
-- them): per game, the players whose game place or total changed, entered or left, and whether the podium
-- changed; per level board, the rows that differ. Counts and places only, for the review and the record.
CREATE FUNCTION arcade_round.league_reconciliation(p_closing bigint, p_since timestamptz) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    WITH closing_games AS (SELECT g.game, g.player_id, g.place, g.total_points FROM arcade_round.league_daily_game AS g WHERE g.pub_id = p_closing),
         now_games AS (SELECT r.game, r.player_id, r.place, r.total_points FROM arcade_round.league_rank_games() AS r),
         games AS (SELECT gm.game FROM pg_catalog.unnest(ARRAY['robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake']) AS gm(game)),
         per_game AS (
            SELECT gm.game,
                   (SELECT pg_catalog.count(*) FROM closing_games AS c WHERE c.game = gm.game) AS closing_players,
                   (SELECT pg_catalog.count(*) FROM now_games AS n WHERE n.game = gm.game) AS final_players,
                   (SELECT pg_catalog.count(*) FROM closing_games AS c JOIN now_games AS n USING (game, player_id)
                     WHERE c.game = gm.game AND (c.place <> n.place OR c.total_points <> n.total_points)) AS changed,
                   (SELECT pg_catalog.count(*) FROM closing_games AS c WHERE c.game = gm.game
                       AND NOT EXISTS (SELECT 1 FROM now_games AS n WHERE n.game = c.game AND n.player_id = c.player_id)) AS removed,
                   (SELECT pg_catalog.count(*) FROM now_games AS n WHERE n.game = gm.game
                       AND NOT EXISTS (SELECT 1 FROM closing_games AS c WHERE c.game = n.game AND c.player_id = n.player_id)) AS added,
                   (SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(c.place, c.total_points) ORDER BY c.place, c.total_points DESC), '[]'::jsonb)
                      FROM closing_games AS c WHERE c.game = gm.game AND c.place <= 3) AS closing_podium,
                   (SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(n.place, n.total_points) ORDER BY n.place, n.total_points DESC), '[]'::jsonb)
                      FROM now_games AS n WHERE n.game = gm.game AND n.place <= 3) AS final_podium,
                   (SELECT COALESCE(pg_catalog.array_agg(c.player_id ORDER BY c.place, c.player_id), '{}') FROM closing_games AS c WHERE c.game = gm.game AND c.place <= 3)
                     IS DISTINCT FROM
                   (SELECT COALESCE(pg_catalog.array_agg(n.player_id ORDER BY n.place, n.player_id), '{}') FROM now_games AS n WHERE n.game = gm.game AND n.place <= 3) AS podium_players_changed
              FROM games AS gm)
    SELECT pg_catalog.jsonb_build_object(
        'excludedSinceClosing', (SELECT pg_catalog.count(*) FROM arcade_round.league_rounds AS l WHERE l.excluded_at >= p_since),
        'levelRowsChanged', (SELECT pg_catalog.count(*) FROM (
            (SELECT d.game, d.level, d.player_id, d.place, d.points, d.play_time_ms FROM arcade_round.league_daily_level AS d WHERE d.pub_id = p_closing
             EXCEPT SELECT r.game, r.level, r.player_id, r.place, r.points, r.play_time_ms FROM arcade_round.league_rank_levels() AS r)
            UNION ALL
            (SELECT r.game, r.level, r.player_id, r.place, r.points, r.play_time_ms FROM arcade_round.league_rank_levels() AS r
             EXCEPT SELECT d.game, d.level, d.player_id, d.place, d.points, d.play_time_ms FROM arcade_round.league_daily_level AS d WHERE d.pub_id = p_closing)) AS diff),
        'games', (SELECT pg_catalog.jsonb_object_agg(pg.game, pg_catalog.jsonb_build_object(
                      'closingPlayers', pg.closing_players, 'finalPlayers', pg.final_players, 'changed', pg.changed,
                      'removed', pg.removed, 'added', pg.added, 'closingPodium', pg.closing_podium, 'finalPodium', pg.final_podium,
                      'podiumChanged', pg.podium_players_changed OR pg.closing_podium IS DISTINCT FROM pg.final_podium))
                    FROM per_game AS pg))
$$;

-- ── Publication: daily copies as before, and the closing copy ───────────────────────────────────

-- A new result column (kind) needs new functions: dropped and created again, with the same grant.
DROP FUNCTION arcade_round.league_publish(text);
DROP FUNCTION arcade_round.league_publish_at(text, timestamptz);

-- Takes the copy that is due at p_at, stamped p_at. Owner and tests only (never granted); the runtime role goes
-- through league_publish, which uses the database's own clock.
--   Before the end: the daily copy, exactly as migration 025 (due at the day's publication time, inside the
--     window; one per Riyadh date; scheduled within 10 minutes of the due time, else catch_up).
--   From the end: nothing until ends_at + 10 minutes (the C14 grace and a drain margin); then, once, the closing
--     copy, taken after every result still being written has committed (SHARE lock on league_bests), with the
--     finalisation record. Never a daily copy after the end, never a second closing copy.
CREATE FUNCTION arcade_round.league_publish_at(p_source text, p_at timestamptz)
RETURNS TABLE (riyadh_date date, published_at timestamptz, created boolean, snapshot_bytes bigint, kind text)
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp SET lock_timeout = '30s' AS $$
DECLARE
    v_day date;
    v_due timestamptz;
    v_window arcade_round.league_window%ROWTYPE;
    v_pub bigint;
    v_closing_due timestamptz;
BEGIN
    -- p_source names the trigger that asked; the stored source is decided here from the schedule alone.
    IF p_source IS NULL OR p_source NOT IN ('midnight', 'scheduled', 'catch_up') OR p_at IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    -- One publisher at a time, and never while the schedule is being changed or results are being finalised
    -- (league_admin_set_schedule and league_admin_finalize take the same lock).
    PERFORM pg_catalog.pg_advisory_xact_lock(7302302301);
    v_day := arcade_round.pool_day(p_at);
    riyadh_date := v_day;
    SELECT * INTO v_window FROM arcade_round.league_window;

    IF FOUND AND p_at >= v_window.ends_at THEN
        v_closing_due := v_window.ends_at + interval '10 minutes';
        IF p_at >= v_closing_due AND NOT EXISTS (SELECT 1 FROM arcade_round.league_finalization) THEN
            -- Waits for every result being written (C14 grace, §9.3): they hold ROW EXCLUSIVE on league_bests.
            LOCK TABLE arcade_round.league_bests IN SHARE MODE;
            v_pub := arcade_round.league_take_copy(v_day, p_at,
                CASE WHEN p_at < v_closing_due + interval '10 minutes' THEN 'scheduled' ELSE 'catch_up' END, 'closing');
            INSERT INTO arcade_round.league_finalization (ends_at, closing_pub_id, closed_at) VALUES (v_window.ends_at, v_pub, p_at);
            published_at := p_at; created := true; kind := 'closing';
            snapshot_bytes := arcade_round.league_snapshot_bytes();
            RETURN NEXT; RETURN;
        END IF;
        SELECT p.published_at, p.kind INTO published_at, kind FROM arcade_round.league_publications AS p
          JOIN arcade_round.league_finalization AS f ON f.closing_pub_id = p.pub_id;
        created := false;
        snapshot_bytes := arcade_round.league_snapshot_bytes();
        RETURN NEXT; RETURN;
    END IF;

    -- Today's copy is due at today's publication time (Riyadh; default 00:00, migration 025). Before it, nothing.
    IF FOUND THEN v_due := (v_day::timestamp AT TIME ZONE 'Asia/Riyadh') + pg_catalog.make_interval(mins => v_window.publish_minute); END IF;
    IF NOT FOUND OR p_at < v_due
       OR NOT (v_window.starts_at <= v_due AND v_due < v_window.ends_at
               AND v_window.starts_at <= p_at AND p_at < v_window.ends_at)
       OR EXISTS (SELECT 1 FROM arcade_round.league_publications AS p WHERE p.riyadh_date = v_day AND p.kind = 'daily') THEN
        published_at := (SELECT p.published_at FROM arcade_round.league_publications AS p WHERE p.riyadh_date = v_day AND p.kind = 'daily');
        created := false;
        kind := 'daily';
        snapshot_bytes := arcade_round.league_snapshot_bytes();
        RETURN NEXT; RETURN;
    END IF;
    -- 'scheduled' within 10 minutes of the due time (two periodic runs), else 'catch_up' (RD-5): always the real time.
    PERFORM arcade_round.league_take_copy(v_day, p_at, CASE WHEN p_at < v_due + interval '10 minutes' THEN 'scheduled' ELSE 'catch_up' END, 'daily');
    published_at := p_at;
    created := true;
    kind := 'daily';
    snapshot_bytes := arcade_round.league_snapshot_bytes();
    RETURN NEXT;
END
$$;

-- The scheduled publication, always at the database's own time (migration 023).
CREATE FUNCTION arcade_round.league_publish(p_source text)
RETURNS TABLE (riyadh_date date, published_at timestamptz, created boolean, snapshot_bytes bigint, kind text)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT * FROM arcade_round.league_publish_at(p_source, pg_catalog.now())
$$;

-- ── Reading the copies ──────────────────────────────────────────────────────────────────────────

-- The copy the per-level boards show (the latest that is not the official copy: open decision 1 keeps the level
-- boards on the closing copy after finalisation), where the competition stands now, and the results' state:
--   live | closing_pending (ended, no closing copy yet) | provisional (closing copy) | final (official results).
DROP FUNCTION arcade_round.league_publication_latest();
CREATE FUNCTION arcade_round.league_publication_latest()
RETURNS TABLE (riyadh_date date, published_at timestamptz, source text, window_state text, publish_minute smallint,
               kind text, results text, finalized_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT p.riyadh_date, p.published_at, p.source,
           CASE WHEN w.id IS NULL THEN 'closed'
                WHEN pg_catalog.now() < w.starts_at THEN 'upcoming'
                WHEN pg_catalog.now() < w.ends_at THEN 'open'
                ELSE 'ended' END,
           w.publish_minute,
           p.kind,
           CASE WHEN f.final_pub_id IS NOT NULL THEN 'final'
                WHEN f.closing_pub_id IS NOT NULL THEN 'provisional'
                WHEN w.id IS NOT NULL AND pg_catalog.now() >= w.ends_at THEN 'closing_pending'
                ELSE 'live' END,
           f.finalized_at
      FROM (SELECT 1) AS one
      LEFT JOIN LATERAL (SELECT * FROM arcade_round.league_publications AS x WHERE x.kind <> 'final' ORDER BY x.pub_id DESC LIMIT 1) AS p ON true
      LEFT JOIN arcade_round.league_window AS w ON true
      LEFT JOIN arcade_round.league_finalization AS f ON true
$$;

-- As migration 023, from the copy the level boards show (latest that is not the official copy, by creation order).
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

-- As migration 023, from the latest copy by creation order: after finalisation, the player's official place.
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

-- The official podium of one game (D45; §9.4 step 6): places 1–3 by game total, ties shared, empty places left
-- empty; frozen names (C38): NULL when hidden at finalisation, deleted after C40 or the player's deletion.
-- Nothing before finalisation. No ids.
CREATE FUNCTION arcade_round.league_final_podium(p_game text)
RETURNS TABLE (place bigint, nickname text, hidden boolean, deleted boolean, total_points integer, play_time_ms bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_final bigint;
BEGIN
    IF p_game IS NULL OR p_game NOT IN ('robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake') THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    SELECT f.final_pub_id INTO v_final FROM arcade_round.league_finalization AS f;
    IF v_final IS NULL THEN RETURN; END IF;
    RETURN QUERY
    SELECT g.place,
           CASE WHEN n.hidden OR n.anonymised_at IS NOT NULL OR p.player_id IS NULL THEN NULL ELSE n.nickname END,
           n.hidden AND n.anonymised_at IS NULL AND p.player_id IS NOT NULL,
           n.anonymised_at IS NOT NULL OR p.player_id IS NULL,
           g.total_points, g.play_time_ms
      FROM arcade_round.league_daily_game AS g
      JOIN arcade_round.league_final_names AS n ON n.pub_id = g.pub_id AND n.player_id = g.player_id
      LEFT JOIN arcade_round.players AS p ON p.player_id = g.player_id
     WHERE g.pub_id = v_final AND g.game = p_game AND g.place <= 3
     ORDER BY g.place, n.nickname NULLS LAST, g.player_id;
END
$$;

-- ── Review and official finalisation ────────────────────────────────────────────────────────────

-- Where closing and finalisation stand, for the Dashboard and the hourly reminder: the state, the times, the
-- record once final, and (while provisional) the review preview against the closing copy. Counts only.
CREATE FUNCTION arcade_round.league_finalization_status()
RETURNS TABLE (results text, ends_at timestamptz, grace_end timestamptz, closing_due_at timestamptz, closing_pub_id bigint,
               closed_at timestamptz, final_pub_id bigint, finalized_at timestamptz, finalized_by text, inputs_checksum text,
               note text, preview jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_window arcade_round.league_window%ROWTYPE;
    v_final arcade_round.league_finalization%ROWTYPE;
BEGIN
    SELECT * INTO v_window FROM arcade_round.league_window;
    IF FOUND THEN
        ends_at := v_window.ends_at; grace_end := v_window.ends_at + interval '5 minutes'; closing_due_at := v_window.ends_at + interval '10 minutes';
    END IF;
    SELECT * INTO v_final FROM arcade_round.league_finalization;
    IF FOUND THEN
        ends_at := v_final.ends_at; grace_end := v_final.ends_at + interval '5 minutes'; closing_due_at := v_final.ends_at + interval '10 minutes';
        closing_pub_id := v_final.closing_pub_id; closed_at := v_final.closed_at;
        final_pub_id := v_final.final_pub_id; finalized_at := v_final.finalized_at; finalized_by := v_final.finalized_by;
        inputs_checksum := v_final.inputs_checksum; note := v_final.note;
        IF v_final.final_pub_id IS NULL THEN
            results := 'provisional';
            preview := arcade_round.league_reconciliation(v_final.closing_pub_id, v_final.recorded_at);
        ELSE
            results := 'final';
            preview := v_final.reconciliation;
        END IF;
    ELSIF v_window.id IS NOT NULL AND pg_catalog.now() >= v_window.ends_at THEN
        results := 'closing_pending';
    ELSE
        results := 'live';
    END IF;
    RETURN NEXT;
END
$$;

-- The official finalisation (D43, D45–D48), by a Super Admin (the API checks scope league-finalize):
--   refused before the closing copy (not_closed) and when p_expected_closing is not the closing copy (stale);
--   a second call returns the first record (already_finalized) and writes nothing;
--   otherwise, in one transaction under the publication lock and after every result being written: the official
--   copy recomputed from league_bests, the frozen names, the checksum of the inputs, the reconciliation against
--   the closing copy, the record (who, when) and a League audit row. The API adds the general audit row.
CREATE FUNCTION arcade_round.league_admin_finalize(p_admin text, p_expected_closing bigint, p_note text)
RETURNS TABLE (status text, closing_pub_id bigint, final_pub_id bigint, finalized_at timestamptz, finalized_by text,
               inputs_checksum text, reconciliation jsonb)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '30s' AS $$
DECLARE
    v_final arcade_round.league_finalization%ROWTYPE;
    v_pub bigint;
    v_checksum text;
    v_reconciliation jsonb;
    v_note text := NULLIF(pg_catalog.btrim(p_note), '');
BEGIN
    IF p_admin IS NULL OR pg_catalog.char_length(p_admin) NOT BETWEEN 1 AND 64 OR p_expected_closing IS NULL
       OR (v_note IS NOT NULL AND pg_catalog.char_length(v_note) > 500) THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    PERFORM pg_catalog.pg_advisory_xact_lock(7302302301);
    SELECT * INTO v_final FROM arcade_round.league_finalization FOR UPDATE;
    IF NOT FOUND THEN status := 'not_closed'; RETURN NEXT; RETURN; END IF;
    closing_pub_id := v_final.closing_pub_id;
    IF p_expected_closing <> v_final.closing_pub_id THEN status := 'stale'; RETURN NEXT; RETURN; END IF;
    IF v_final.final_pub_id IS NOT NULL THEN
        status := 'already_finalized'; final_pub_id := v_final.final_pub_id; finalized_at := v_final.finalized_at;
        finalized_by := v_final.finalized_by; inputs_checksum := v_final.inputs_checksum; reconciliation := v_final.reconciliation;
        RETURN NEXT; RETURN;
    END IF;

    LOCK TABLE arcade_round.league_bests IN SHARE MODE;
    v_reconciliation := arcade_round.league_reconciliation(v_final.closing_pub_id, v_final.recorded_at);
    v_checksum := arcade_round.league_inputs_checksum();
    v_pub := arcade_round.league_take_copy(arcade_round.pool_day(pg_catalog.now()), pg_catalog.now(), 'admin', 'final');
    INSERT INTO arcade_round.league_final_names (pub_id, player_id, nickname, hidden)
    SELECT v_pub, p.player_id, p.nickname, p.hidden
      FROM (SELECT g.player_id FROM arcade_round.league_daily_game AS g WHERE g.pub_id = v_pub
            UNION SELECT l.player_id FROM arcade_round.league_daily_level AS l WHERE l.pub_id = v_pub) AS ids
      JOIN arcade_round.players AS p ON p.player_id = ids.player_id;
    UPDATE arcade_round.league_finalization AS f
       SET final_pub_id = v_pub, finalized_at = pg_catalog.now(), finalized_by = p_admin, inputs_checksum = v_checksum,
           note = v_note, reconciliation = v_reconciliation
     WHERE f.id;
    INSERT INTO arcade_round.league_admin_audit (admin_ref, action, detail)
    VALUES (p_admin, 'finalize_results', pg_catalog.jsonb_build_object('closingPublication', v_final.closing_pub_id,
            'finalPublication', v_pub, 'checksum', v_checksum));
    status := 'done'; final_pub_id := v_pub; finalized_at := pg_catalog.now(); finalized_by := p_admin;
    inputs_checksum := v_checksum; reconciliation := v_reconciliation;
    RETURN NEXT;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'storage_busy';
END
$$;

-- C40 after finalisation (operator procedure, never granted): a player's data deletion request replaces their
-- frozen name in the official copy with the neutral label; places and points stay. → rows changed.
CREATE FUNCTION arcade_round.league_final_anonymise(p_player uuid) RETURNS integer
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_count integer;
BEGIN
    IF p_player IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    UPDATE arcade_round.league_final_names AS n SET nickname = NULL, anonymised_at = pg_catalog.now()
     WHERE n.player_id = p_player AND n.anonymised_at IS NULL;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END
$$;

-- ── Rounds: the C14 grace period ────────────────────────────────────────────────────────────────

-- As migration 021, with the round's expiry reported no later than the end of the grace period (C14).
CREATE OR REPLACE FUNCTION arcade_round.open_league_round(p_device text, p_round uuid, p_game text, p_level text, p_key_version smallint,
    p_state bytea, p_log_hash bytea, p_reveals text[], p_board uuid, p_now timestamptz)
RETURNS TABLE (status text, expires_at timestamptz, attempts_left integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s' AS $$
DECLARE
    v_player uuid;
    v_owner text;
    v_rate bigint;
    v_window arcade_round.league_window%ROWTYPE;
    v_day date;
    v_used integer;
    v_old uuid[];
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) OR p_round IS NULL OR p_now IS NULL
       OR p_game IS NULL OR p_game NOT IN ('robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake')
       OR p_level IS NULL OR p_level NOT IN ('trainee', 'engineer', 'expert', 'master', 'legend')
       OR (p_board IS NOT NULL AND (p_game <> 'circuit-rush' OR p_level NOT IN ('master', 'legend')))
       OR (p_board IS NULL AND p_game = 'circuit-rush' AND p_level IN ('master', 'legend')) THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    v_player := arcade_round.player_of_device(p_device);
    IF v_player IS NULL THEN status := 'no_player'; RETURN NEXT; RETURN; END IF;
    v_owner := arcade_round.league_owner(v_player);

    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('arcade_round.owner:' || v_owner, 0));
    IF p_board IS NOT NULL THEN PERFORM arcade_round.lock_level(p_level); END IF;
    v_rate := arcade_round.require_limit('league_open_per_minute');
    PERFORM arcade_round.require_limit('owner_live_rounds_max');
    PERFORM arcade_round.require_limit('round_lifetime_seconds');
    PERFORM arcade_round.require_limit('stored_rounds_max');
    IF NOT arcade_round.within_limit('league:open:' || v_player::text, 'minute', v_rate) THEN
        status := 'rate_limited'; RETURN NEXT; RETURN;
    END IF;

    SELECT * INTO v_window FROM arcade_round.league_window;
    IF NOT FOUND OR p_now < v_window.starts_at OR p_now >= v_window.ends_at THEN
        status := 'competition_closed'; RETURN NEXT; RETURN;
    END IF;

    -- C59: at most 5 competitive rounds per level per Riyadh day; every opened round counts.
    v_day := arcade_round.pool_day(p_now);
    SELECT pg_catalog.count(*) INTO v_used FROM arcade_round.league_rounds AS l
     WHERE l.player_id = v_player AND l.game = p_game AND l.level = p_level AND l.competition_day = v_day;
    IF v_used >= 5 THEN status := 'attempts_exhausted'; attempts_left := 0; RETURN NEXT; RETURN; END IF;

    -- Decision 9: one open round per player; opening another ends it (it has used its attempt).
    SELECT pg_catalog.array_agg(l.round_id) INTO v_old FROM arcade_round.league_rounds AS l WHERE l.player_id = v_player AND l.status = 'open';
    IF v_old IS NOT NULL THEN
        -- A round already past its lifetime ended as expired; a live one is ended now as replaced.
        UPDATE arcade_round.league_rounds AS l
           SET status = CASE WHEN r.expires_at IS NULL OR r.expires_at <= pg_catalog.now() THEN 'no_result' ELSE 'replaced' END,
               reason = CASE WHEN r.expires_at IS NULL OR r.expires_at <= pg_catalog.now() THEN 'expired' ELSE 'replaced' END,
               ended_at = p_now
          FROM (SELECT o.id, rr.expires_at FROM pg_catalog.unnest(v_old) AS o(id)
                  LEFT JOIN arcade_round.rounds AS rr ON rr.round_id = o.id) AS r
         WHERE l.round_id = r.id;
        UPDATE arcade_round.rounds AS rr SET expires_at = LEAST(rr.expires_at, pg_catalog.now()), updated_at = pg_catalog.now()
         WHERE rr.round_id = ANY (v_old);
    END IF;

    IF p_board IS NULL THEN
        expires_at := arcade_round.open_round(v_owner, p_round, p_game, p_level, p_key_version, p_state, p_log_hash, p_reveals);
    ELSE
        expires_at := arcade_round.open_circuit_round(v_owner, p_round, p_level, p_key_version, p_state, p_log_hash, p_reveals, p_board);
    END IF;
    -- C14: no round outlives the grace period (computed from the window, so a later change of the end applies too).
    expires_at := LEAST(expires_at, v_window.ends_at + interval '5 minutes');
    INSERT INTO arcade_round.league_rounds (round_id, player_id, game, level, competition_day, issued_at, started_at, last_contact_at)
    VALUES (p_round, v_player, p_game, p_level, v_day, p_now, CASE WHEN p_game = 'robo-recall' THEN NULL ELSE p_now END, p_now);
    status := 'opened';
    attempts_left := 4 - v_used;
    RETURN NEXT;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'storage_busy';
END
$$;

-- As migration 021, with C14: an open round is no longer valid from the end of the grace period (round_expired),
-- and its reported expiry is never later than that instant.
CREATE OR REPLACE FUNCTION arcade_round.load_league_round(p_device text, p_round uuid)
RETURNS TABLE (game text, level text, n integer, key_version smallint, log_hash bytea, state_enc bytea, done boolean, result jsonb,
               round_expires_at timestamptz, league_status text, issued_at timestamptz, started_at timestamptz, last_contact_at timestamptz,
               paused_ms bigint, paused_since timestamptz, min_rtt_ms integer, shown_ms bigint, mech_ms bigint,
               points integer, play_time_ms integer, reason text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_player uuid;
    v_league arcade_round.league_rounds%ROWTYPE;
    v_round record;
    v_grace timestamptz;
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) OR p_round IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    v_player := arcade_round.player_of_device(p_device);
    SELECT * INTO v_league FROM arcade_round.league_rounds AS l WHERE l.round_id = p_round;
    IF v_player IS NULL OR NOT FOUND OR v_league.player_id <> v_player THEN PERFORM arcade_round.fail('round_not_found'); END IF;
    v_grace := arcade_round.league_grace_end();
    IF v_league.status = 'open' AND v_grace IS NOT NULL AND v_grace <= pg_catalog.clock_timestamp() THEN PERFORM arcade_round.fail('round_expired'); END IF;
    SELECT * INTO v_round FROM arcade_round.load_round(arcade_round.league_owner(v_player), p_round);
    game := v_round.game; level := v_round.level; n := v_round.n; key_version := v_round.key_version; log_hash := v_round.log_hash;
    state_enc := v_round.state_enc; done := v_round.done; result := v_round.result; round_expires_at := LEAST(v_round.expires_at, v_grace);
    league_status := v_league.status; issued_at := v_league.issued_at; started_at := v_league.started_at;
    last_contact_at := v_league.last_contact_at; paused_ms := v_league.paused_ms; paused_since := v_league.paused_since;
    min_rtt_ms := v_league.min_rtt_ms; shown_ms := v_league.shown_ms; mech_ms := v_league.mech_ms;
    points := v_league.points; play_time_ms := v_league.play_time_ms; reason := v_league.reason;
    RETURN NEXT;
END
$$;

-- As migration 021, with C14: no batch is applied from the end of the grace period by the database's clock
-- (round_expired), and a result counts only if the round was opened before the end and ended (the API's clock at
-- the request's arrival, C76) before the end of the grace period; otherwise it is no_result 'after_close'.
CREATE OR REPLACE FUNCTION arcade_round.commit_league_batch(p_device text, p_round uuid, p_expected_n integer, p_state bytea, p_log_hash bytea,
    p_actions jsonb, p_reveals text[], p_done boolean, p_result jsonb, p_league jsonb)
RETURNS TABLE (status text, n integer, result_status text, result_reason text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s' AS $$
DECLARE
    v_player uuid;
    v_rate bigint;
    v_league arcade_round.league_rounds%ROWTYPE;
    v_window arcade_round.league_window%ROWTYPE;
    v_final jsonb;
    v_status text;
    v_points integer;
    v_play integer;
    v_ended timestamptz;
    v_grace timestamptz;
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) OR p_round IS NULL OR p_league IS NULL OR pg_catalog.jsonb_typeof(p_league) <> 'object'
       OR pg_catalog.octet_length(p_league::text) > 4096 OR (p_done AND pg_catalog.jsonb_typeof(p_league -> 'final') IS DISTINCT FROM 'object') THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    v_player := arcade_round.player_of_device(p_device);
    IF v_player IS NULL THEN PERFORM arcade_round.fail('round_not_found'); END IF;
    v_rate := arcade_round.require_limit('league_play_per_minute');
    IF NOT arcade_round.within_limit('league:play:' || v_player::text, 'minute', v_rate) THEN
        status := 'rate_limited'; RETURN NEXT; RETURN;
    END IF;
    -- C14: from the end of the grace period no round of the competition is valid any more.
    v_grace := arcade_round.league_grace_end();
    IF v_grace IS NOT NULL AND v_grace <= pg_catalog.clock_timestamp() THEN PERFORM arcade_round.fail('round_expired'); END IF;

    n := arcade_round.commit_batch(arcade_round.league_owner(v_player), p_round, p_expected_n, p_state, p_log_hash, p_actions, p_reveals, p_done, p_result);

    SELECT * INTO v_league FROM arcade_round.league_rounds AS l WHERE l.round_id = p_round FOR UPDATE;
    IF NOT FOUND OR v_league.player_id <> v_player OR v_league.status <> 'open' THEN PERFORM arcade_round.fail('round_not_found'); END IF;
    UPDATE arcade_round.league_rounds AS l SET
        started_at = COALESCE(l.started_at, (p_league ->> 'startedAt')::timestamptz),
        last_contact_at = (p_league ->> 'contactAt')::timestamptz,
        paused_ms = (p_league ->> 'pausedMs')::bigint,
        paused_since = (p_league ->> 'pausedSince')::timestamptz,
        min_rtt_ms = (p_league ->> 'minRttMs')::integer,
        shown_ms = (p_league ->> 'shownMs')::bigint,
        mech_ms = (p_league ->> 'mechMs')::bigint,
        flags = ARRAY(SELECT DISTINCT f FROM pg_catalog.unnest(l.flags || ARRAY(SELECT pg_catalog.jsonb_array_elements_text(COALESCE(p_league -> 'flags', '[]'::jsonb)))) AS f)
     WHERE l.round_id = p_round;

    IF p_done THEN
        v_final := p_league -> 'final';
        v_status := v_final ->> 'status';
        v_ended := (v_final ->> 'endedAt')::timestamptz;
        IF v_status NOT IN ('completed', 'no_result', 'rejected') OR v_ended IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
        -- C13, C14: a round opened at or after the end, or ending at or after the end of the grace period, does not count.
        SELECT * INTO v_window FROM arcade_round.league_window;
        IF v_status = 'completed' AND (NOT FOUND OR v_league.issued_at >= v_window.ends_at
                                       OR v_ended >= v_window.ends_at + interval '5 minutes') THEN
            v_status := 'no_result';
            v_final := v_final || '{"reason": "after_close"}'::jsonb;
        END IF;
        v_points := CASE WHEN v_status = 'completed' THEN (v_final ->> 'points')::integer END;
        v_play := (v_final ->> 'playTimeMs')::integer;
        UPDATE arcade_round.league_rounds AS l SET status = v_status, ended_at = v_ended, points = v_points, play_time_ms = v_play,
               elapsed_ms = (v_final ->> 'elapsedMs')::integer, metrics = v_final -> 'metrics', reason = v_final ->> 'reason',
               scoring_version = 'league-v1'
         WHERE l.round_id = p_round;
        -- C26: the best stays unless the new result has more points, or the same points in a shorter play time (0.1 s).
        IF v_status = 'completed' THEN
            INSERT INTO arcade_round.league_bests AS b (player_id, game, level, points, play_time_ms, round_id, achieved_at)
            VALUES (v_player, v_league.game, v_league.level, v_points, v_play, p_round, v_ended)
            ON CONFLICT (player_id, game, level) DO UPDATE
               SET points = EXCLUDED.points, play_time_ms = EXCLUDED.play_time_ms, round_id = EXCLUDED.round_id, achieved_at = EXCLUDED.achieved_at
             WHERE EXCLUDED.points > b.points
                OR (EXCLUDED.points = b.points AND EXCLUDED.play_time_ms / 100 < b.play_time_ms / 100);
        END IF;
        result_status := v_status;
        result_reason := v_final ->> 'reason';
    END IF;
    status := 'applied';
    RETURN NEXT;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'storage_busy';
    WHEN invalid_text_representation OR invalid_datetime_format OR numeric_value_out_of_range OR check_violation THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'bad_request';
END
$$;

-- As migration 021, with C14: a round whose open round is past the grace period is no longer listed as open.
CREATE OR REPLACE FUNCTION arcade_round.league_status(p_device text, p_now timestamptz)
RETURNS TABLE (game text, level text, used integer, best_points integer, best_play_time_ms integer, open_round uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_player uuid;
    v_grace timestamptz;
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) OR p_now IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    v_player := arcade_round.player_of_device(p_device);
    IF v_player IS NULL THEN RETURN; END IF;
    v_grace := arcade_round.league_grace_end();
    RETURN QUERY
    SELECT g.game, g.level,
           (SELECT pg_catalog.count(*)::integer FROM arcade_round.league_rounds AS l
             WHERE l.player_id = v_player AND l.game = g.game AND l.level = g.level AND l.competition_day = arcade_round.pool_day(p_now)),
           b.points, b.play_time_ms,
           (SELECT l.round_id FROM arcade_round.league_rounds AS l JOIN arcade_round.rounds AS r ON r.round_id = l.round_id
             WHERE l.player_id = v_player AND l.game = g.game AND l.level = g.level AND l.status = 'open'
               AND LEAST(r.expires_at, v_grace) > pg_catalog.now())
      FROM (SELECT gg, ll FROM pg_catalog.unnest(ARRAY['robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake']) AS gg,
                               pg_catalog.unnest(ARRAY['trainee', 'engineer', 'expert', 'master', 'legend']) AS ll) AS g(game, level)
      LEFT JOIN arcade_round.league_bests AS b ON b.player_id = v_player AND b.game = g.game AND b.level = g.level;
END
$$;

-- As migration 022, refused once the results are official (D48): nothing that feeds them may change.
CREATE OR REPLACE FUNCTION arcade_round.league_admin_exclude(p_admin text, p_round uuid, p_reason text)
RETURNS TABLE (status text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s' AS $$
DECLARE
    v_round arcade_round.league_rounds%ROWTYPE;
    v_best record;
BEGIN
    IF p_admin IS NULL OR pg_catalog.char_length(p_admin) NOT BETWEEN 1 AND 64 OR p_round IS NULL THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    IF p_reason IS NULL OR pg_catalog.char_length(pg_catalog.btrim(p_reason)) NOT BETWEEN 5 AND 300 THEN
        status := 'reason_required'; RETURN NEXT; RETURN;
    END IF;
    -- After the official results: refused. The finalisation row (once the closing copy exists) is locked first,
    -- whatever its state, so an exclusion and a finalisation never interleave: one waits for the other, and an
    -- exclusion that waited for a finalisation sees it and is refused.
    PERFORM 1 FROM arcade_round.league_finalization AS f FOR SHARE;
    IF EXISTS (SELECT 1 FROM arcade_round.league_finalization AS f WHERE f.final_pub_id IS NOT NULL) THEN
        status := 'finalized'; RETURN NEXT; RETURN;
    END IF;
    SELECT * INTO v_round FROM arcade_round.league_rounds AS l WHERE l.round_id = p_round;
    IF NOT FOUND THEN status := 'round_not_found'; RETURN NEXT; RETURN; END IF;
    PERFORM 1 FROM arcade_round.league_bests AS b
     WHERE b.player_id = v_round.player_id AND b.game = v_round.game AND b.level = v_round.level FOR UPDATE;
    SELECT * INTO v_round FROM arcade_round.league_rounds AS l WHERE l.round_id = p_round FOR UPDATE;
    IF v_round.excluded_at IS NOT NULL THEN status := 'already_excluded'; RETURN NEXT; RETURN; END IF;
    IF v_round.status <> 'completed' THEN status := 'not_completed'; RETURN NEXT; RETURN; END IF;

    UPDATE arcade_round.league_rounds AS l SET excluded_at = pg_catalog.now(), excluded_reason = pg_catalog.btrim(p_reason)
     WHERE l.round_id = p_round;
    SELECT l.round_id, l.points, l.play_time_ms, l.ended_at INTO v_best
      FROM arcade_round.league_rounds AS l
     WHERE l.player_id = v_round.player_id AND l.game = v_round.game AND l.level = v_round.level
       AND l.status = 'completed' AND l.excluded_at IS NULL
     ORDER BY l.points DESC, arcade_round.play_tenths(l.play_time_ms), l.ended_at
     LIMIT 1;
    IF v_best.round_id IS NULL THEN
        DELETE FROM arcade_round.league_bests AS b WHERE b.player_id = v_round.player_id AND b.game = v_round.game AND b.level = v_round.level;
    ELSE
        INSERT INTO arcade_round.league_bests AS b (player_id, game, level, points, play_time_ms, round_id, achieved_at)
        VALUES (v_round.player_id, v_round.game, v_round.level, v_best.points, v_best.play_time_ms, v_best.round_id, v_best.ended_at)
        ON CONFLICT (player_id, game, level) DO UPDATE
           SET points = EXCLUDED.points, play_time_ms = EXCLUDED.play_time_ms, round_id = EXCLUDED.round_id, achieved_at = EXCLUDED.achieved_at;
    END IF;
    INSERT INTO arcade_round.league_admin_audit (admin_ref, action, player_id, round_id, detail)
    VALUES (p_admin, 'exclude_result', v_round.player_id, p_round,
            pg_catalog.jsonb_build_object('reason', pg_catalog.btrim(p_reason), 'game', v_round.game, 'level', v_round.level, 'points', v_round.points));
    status := 'done'; RETURN NEXT;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'storage_busy';
END
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA arcade_round FROM PUBLIC;

DO $runtime_access$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'robotactic_app') THEN
        GRANT EXECUTE ON FUNCTION
            arcade_round.league_publish(text),
            arcade_round.league_publication_latest(),
            arcade_round.league_final_podium(text),
            arcade_round.league_finalization_status(),
            arcade_round.league_admin_finalize(text, bigint, text)
        TO robotactic_app;
    END IF;
END
$runtime_access$;

RESET ROLE;

INSERT INTO public.schema_migrations(name) VALUES ('029_league_closing_and_finalization.sql');

-- Migration: 030_league_resets.sql
-- League resets and their undo (owner requests of 2026-12-20), Super Admin only (checked by the API, scope league-reset).
--   league_admin_reset_player: one player's rounds, results and bests leave the League; the player, their nickname and
--     their Player Code stay, and today's attempts are given back. Published copies do not change (RD-5).
--   league_admin_reset: every player, round, result and daily copy leaves the League; the schedule, the limits, the
--     Circuit boards (used ones stay used) and both audit logs stay. The only path that removes a published copy.
--   league_admin_undo_reset: everything a reset took out is kept in league_reset_rows and comes back, next to what was
--     played since: nobody who joined or scored after the reset loses anything, and every best is worked out again.
--     Only the newest reset that still stands can be undone. An unfinished round does not come back (its sealed state
--     is not kept): it returns as 'replaced'.
--   All are refused from the closing copy on: those results are kept, and changed only by exclusion (F-2a).
-- Requires migration 029.
DO $require$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'arcade_round' AND c.relname = 'league_finalization') THEN
        RAISE EXCEPTION 'Run migration 029 before migration 030.';
    END IF;
END
$require$;

-- The general audit log gains the resets and their undo (the list of migration 029, plus three); their target is 'league_results'.
ALTER TABLE public.admin_audit_log DROP CONSTRAINT IF EXISTS admin_audit_log_action_check;
ALTER TABLE public.admin_audit_log ADD CONSTRAINT admin_audit_log_action_check CHECK (action IN (
    'visibility_changed',
    'admin_created', 'admin_deleted', 'admin_role_changed', 'admin_permission_granted', 'admin_permission_revoked',
    'admin_activated', 'admin_deactivated', 'admin_password_reset',
    'league_schedule_changed', 'league_result_excluded',
    'section_visibility_changed',
    'league_results_finalized',
    'league_player_reset', 'league_reset', 'league_reset_undone'));

SET LOCAL ROLE arcade_round_owner;

ALTER TABLE arcade_round.league_admin_audit DROP CONSTRAINT league_admin_audit_action_check;
ALTER TABLE arcade_round.league_admin_audit ADD CONSTRAINT league_admin_audit_action_check
    CHECK (action IN ('hide_player', 'show_player', 'rename_player', 'exclude_result', 'finalize_results', 'reset_player', 'reset_league', 'undo_reset'));

-- One row per reset, and the rows it took out (as JSON, by table), kept until the reset is undone.
CREATE TABLE arcade_round.league_resets (
    reset_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind text NOT NULL CHECK (kind IN ('player', 'league')),
    player_id uuid CHECK ((kind = 'player') = (player_id IS NOT NULL)),
    admin_ref text NOT NULL CHECK (pg_catalog.char_length(admin_ref) BETWEEN 1 AND 64),
    detail jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
    undone_at timestamptz,
    undone_by text CHECK (pg_catalog.char_length(undone_by) BETWEEN 1 AND 64),
    CHECK ((undone_at IS NULL) = (undone_by IS NULL))
);
CREATE TABLE arcade_round.league_reset_rows (
    reset_id bigint NOT NULL REFERENCES arcade_round.league_resets ON DELETE CASCADE,
    source text NOT NULL CHECK (source IN ('players', 'league_rounds', 'league_publications', 'league_daily_level', 'league_daily_game')),
    data jsonb NOT NULL
);
CREATE INDEX league_reset_rows_idx ON arcade_round.league_reset_rows (reset_id, source);
ALTER TABLE arcade_round.league_resets ENABLE ROW LEVEL SECURITY;
ALTER TABLE arcade_round.league_reset_rows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON arcade_round.league_resets, arcade_round.league_reset_rows FROM PUBLIC;

-- Works out every level best again from the completed, not excluded rounds (the choice of league_admin_exclude).
CREATE FUNCTION arcade_round.league_rebuild_bests() RETURNS void
LANGUAGE sql VOLATILE SET search_path = pg_catalog, pg_temp AS $$
    DELETE FROM arcade_round.league_bests;
    INSERT INTO arcade_round.league_bests (player_id, game, level, points, play_time_ms, round_id, achieved_at)
    SELECT DISTINCT ON (l.player_id, l.game, l.level) l.player_id, l.game, l.level, l.points, l.play_time_ms, l.round_id, l.ended_at
      FROM arcade_round.league_rounds AS l
     WHERE l.status = 'completed' AND l.excluded_at IS NULL
     ORDER BY l.player_id, l.game, l.level, l.points DESC, arcade_round.play_tenths(l.play_time_ms), l.ended_at, l.round_id;
$$;

-- → status: done | player_not_found | results_closed; results: the completed results taken out.
CREATE FUNCTION arcade_round.league_admin_reset_player(p_admin text, p_player uuid)
RETURNS TABLE (status text, results bigint)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '5s' AS $$
DECLARE
    v_reset bigint;
BEGIN
    IF p_admin IS NULL OR pg_catalog.char_length(p_admin) NOT BETWEEN 1 AND 64 OR p_player IS NULL THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    -- Never while a copy is being taken or the results are being finalised.
    PERFORM pg_catalog.pg_advisory_xact_lock(7302302301);
    IF EXISTS (SELECT 1 FROM arcade_round.league_finalization) THEN status := 'results_closed'; RETURN NEXT; RETURN; END IF;
    IF NOT EXISTS (SELECT 1 FROM arcade_round.players AS p WHERE p.player_id = p_player) THEN
        status := 'player_not_found'; RETURN NEXT; RETURN;
    END IF;
    -- Waits for rounds being written, so none can leave a result behind.
    LOCK TABLE arcade_round.rounds, arcade_round.league_rounds, arcade_round.league_bests IN SHARE ROW EXCLUSIVE MODE;
    SELECT pg_catalog.count(*) INTO results FROM arcade_round.league_rounds AS l WHERE l.player_id = p_player AND l.status = 'completed';
    INSERT INTO arcade_round.league_resets (kind, player_id, admin_ref, detail)
    VALUES ('player', p_player, p_admin, pg_catalog.jsonb_build_object('results', results)) RETURNING reset_id INTO v_reset;
    INSERT INTO arcade_round.league_reset_rows (reset_id, source, data)
    SELECT v_reset, 'league_rounds', pg_catalog.to_jsonb(l) FROM arcade_round.league_rounds AS l WHERE l.player_id = p_player;

    DELETE FROM arcade_round.rounds AS r USING arcade_round.league_rounds AS l WHERE l.round_id = r.round_id AND l.player_id = p_player;
    PERFORM arcade_round.recount_usage();
    DELETE FROM arcade_round.league_bests AS b WHERE b.player_id = p_player;
    DELETE FROM arcade_round.league_rounds AS l WHERE l.player_id = p_player;
    INSERT INTO arcade_round.league_admin_audit (admin_ref, action, player_id, detail)
    VALUES (p_admin, 'reset_player', p_player, pg_catalog.jsonb_build_object('results', results));
    status := 'done'; RETURN NEXT;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'storage_busy';
END
$$;

-- → status: done | results_closed; what was taken out: players, completed results, daily copies.
CREATE FUNCTION arcade_round.league_admin_reset(p_admin text)
RETURNS TABLE (status text, players bigint, results bigint, copies bigint)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '5s' AS $$
DECLARE
    v_reset bigint;
BEGIN
    IF p_admin IS NULL OR pg_catalog.char_length(p_admin) NOT BETWEEN 1 AND 64 THEN PERFORM arcade_round.fail('bad_request'); END IF;
    PERFORM pg_catalog.pg_advisory_xact_lock(7302302301);
    IF EXISTS (SELECT 1 FROM arcade_round.league_finalization) THEN status := 'results_closed'; RETURN NEXT; RETURN; END IF;
    LOCK TABLE arcade_round.rounds, arcade_round.league_rounds, arcade_round.league_bests, arcade_round.players IN SHARE ROW EXCLUSIVE MODE;
    SELECT pg_catalog.count(*) INTO players FROM arcade_round.players;
    SELECT pg_catalog.count(*) INTO results FROM arcade_round.league_rounds AS l WHERE l.status = 'completed';
    SELECT pg_catalog.count(*) INTO copies FROM arcade_round.league_publications;
    INSERT INTO arcade_round.league_resets (kind, admin_ref, detail)
    VALUES ('league', p_admin, pg_catalog.jsonb_build_object('players', players, 'results', results, 'copies', copies)) RETURNING reset_id INTO v_reset;
    INSERT INTO arcade_round.league_reset_rows (reset_id, source, data)
    SELECT v_reset, 'players', pg_catalog.to_jsonb(p) FROM arcade_round.players AS p
    UNION ALL SELECT v_reset, 'league_rounds', pg_catalog.to_jsonb(l) FROM arcade_round.league_rounds AS l
    UNION ALL SELECT v_reset, 'league_publications', pg_catalog.to_jsonb(c) FROM arcade_round.league_publications AS c
    UNION ALL SELECT v_reset, 'league_daily_level', pg_catalog.to_jsonb(d) FROM arcade_round.league_daily_level AS d
    UNION ALL SELECT v_reset, 'league_daily_game', pg_catalog.to_jsonb(g) FROM arcade_round.league_daily_game AS g;

    DELETE FROM arcade_round.rounds AS r USING arcade_round.league_rounds AS l WHERE l.round_id = r.round_id;
    PERFORM arcade_round.recount_usage();
    DELETE FROM arcade_round.league_bests;
    DELETE FROM arcade_round.league_rounds;
    DELETE FROM arcade_round.players;

    -- The copies are immutable for everyone else: the guard is lifted only inside this transaction, whose table
    -- locks keep every other writer out, and is back before it commits.
    ALTER TABLE arcade_round.league_daily_level DISABLE TRIGGER league_daily_level_immutable;
    ALTER TABLE arcade_round.league_daily_game DISABLE TRIGGER league_daily_game_immutable;
    ALTER TABLE arcade_round.league_publications DISABLE TRIGGER league_publications_immutable;
    DELETE FROM arcade_round.league_daily_level;
    DELETE FROM arcade_round.league_daily_game;
    DELETE FROM arcade_round.league_publications;
    ALTER TABLE arcade_round.league_daily_level ENABLE TRIGGER league_daily_level_immutable;
    ALTER TABLE arcade_round.league_daily_game ENABLE TRIGGER league_daily_game_immutable;
    ALTER TABLE arcade_round.league_publications ENABLE TRIGGER league_publications_immutable;

    INSERT INTO arcade_round.league_admin_audit (admin_ref, action, detail)
    VALUES (p_admin, 'reset_league', pg_catalog.jsonb_build_object('players', players, 'results', results, 'copies', copies));
    status := 'done'; RETURN NEXT;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'storage_busy';
END
$$;

-- Undoes a reset. → status: done | reset_not_found | already_undone | newer_reset | player_not_found | results_closed;
-- what came back: players, completed results; renamed: players whose nickname someone took meanwhile.
--   A player of the League reset who joined again on the same device under the same nickname is the same person: they
--   keep the player they have now (and its newer Player Code) and get their old results added. Anyone else comes back
--   as they were; a nickname now in use gets a number after it, and a device that now has another player stays with
--   that player (the returning one signs in with their nickname and Player Code).
CREATE FUNCTION arcade_round.league_admin_undo_reset(p_admin text, p_reset bigint)
RETURNS TABLE (status text, players bigint, results bigint, renamed bigint)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '5s' AS $$
DECLARE
    v_reset arcade_round.league_resets%ROWTYPE;
    v_old arcade_round.players%ROWTYPE;
    v_now arcade_round.players%ROWTYPE;
    v_map jsonb := '{}';            -- archived player id → the player they are now, when it is another one
    v_name text;
    v_try integer;
BEGIN
    IF p_admin IS NULL OR pg_catalog.char_length(p_admin) NOT BETWEEN 1 AND 64 OR p_reset IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    PERFORM pg_catalog.pg_advisory_xact_lock(7302302301);
    IF EXISTS (SELECT 1 FROM arcade_round.league_finalization) THEN status := 'results_closed'; RETURN NEXT; RETURN; END IF;
    SELECT * INTO v_reset FROM arcade_round.league_resets AS r WHERE r.reset_id = p_reset FOR UPDATE;
    IF NOT FOUND THEN status := 'reset_not_found'; RETURN NEXT; RETURN; END IF;
    IF v_reset.undone_at IS NOT NULL THEN status := 'already_undone'; RETURN NEXT; RETURN; END IF;
    IF EXISTS (SELECT 1 FROM arcade_round.league_resets AS r WHERE r.reset_id > p_reset AND r.undone_at IS NULL) THEN
        status := 'newer_reset'; RETURN NEXT; RETURN;
    END IF;
    IF v_reset.kind = 'player' AND NOT EXISTS (SELECT 1 FROM arcade_round.players AS p WHERE p.player_id = v_reset.player_id) THEN
        status := 'player_not_found'; RETURN NEXT; RETURN;
    END IF;
    LOCK TABLE arcade_round.rounds, arcade_round.league_rounds, arcade_round.league_bests, arcade_round.players IN SHARE ROW EXCLUSIVE MODE;
    players := 0; renamed := 0;

    FOR v_old IN SELECT p.* FROM arcade_round.league_reset_rows AS a, pg_catalog.jsonb_populate_record(NULL::arcade_round.players, a.data) AS p
                  WHERE a.reset_id = p_reset AND a.source = 'players' ORDER BY p.created_at, p.player_id LOOP
        players := players + 1;
        SELECT * INTO v_now FROM arcade_round.players AS p WHERE p.device_hash = v_old.device_hash;
        IF FOUND AND v_now.nickname_key = v_old.nickname_key THEN
            v_map := v_map || pg_catalog.jsonb_build_object(v_old.player_id::text, v_now.player_id);
            UPDATE arcade_round.players AS p SET hidden = p.hidden OR v_old.hidden WHERE p.player_id = v_now.player_id;
            CONTINUE;
        ELSIF FOUND THEN
            v_old.device_hash := NULL;
        END IF;
        v_name := v_old.nickname; v_try := 1;
        WHILE EXISTS (SELECT 1 FROM arcade_round.players AS p WHERE p.nickname_key = arcade_round.nickname_key(v_name))
           OR (v_try > 1 AND EXISTS (SELECT 1 FROM arcade_round.reserved_nicknames AS n WHERE n.nickname_key = arcade_round.nickname_key(v_name)))
           OR (v_try > 1 AND EXISTS (SELECT 1 FROM arcade_round.league_reset_rows AS a WHERE a.reset_id = p_reset AND a.source = 'players'
                                        AND a.data ->> 'nickname_key' = arcade_round.nickname_key(v_name))) LOOP
            v_try := v_try + 1;
            v_name := pg_catalog.left(v_old.nickname, 15 - pg_catalog.char_length(v_try::text)) || '_' || v_try::text;
            -- Cutting a 16-character nickname can drop its only letter.
            IF NOT arcade_round.nickname_ok(v_name) THEN v_name := 'Player_' || v_try::text; END IF;
        END LOOP;
        IF v_try > 1 THEN
            renamed := renamed + 1;
            INSERT INTO arcade_round.league_admin_audit (admin_ref, action, player_id, detail)
            VALUES (p_admin, 'rename_player', v_old.player_id, pg_catalog.jsonb_build_object('from', v_old.nickname, 'to', v_name));
            v_old.nickname := v_name; v_old.nickname_key := arcade_round.nickname_key(v_name);
        END IF;
        INSERT INTO arcade_round.players SELECT v_old.*;
    END LOOP;

    INSERT INTO arcade_round.league_rounds
    SELECT l.* FROM arcade_round.league_reset_rows AS a,
           pg_catalog.jsonb_populate_record(NULL::arcade_round.league_rounds, a.data
               || pg_catalog.jsonb_build_object('player_id', COALESCE(v_map -> (a.data ->> 'player_id'), a.data -> 'player_id'))
               || CASE WHEN a.data ->> 'status' = 'open'
                       THEN pg_catalog.jsonb_build_object('status', 'replaced', 'reason', 'replaced', 'ended_at', v_reset.created_at) ELSE '{}' END) AS l
     WHERE a.reset_id = p_reset AND a.source = 'league_rounds';
    SELECT pg_catalog.count(*) INTO results FROM arcade_round.league_reset_rows AS a
     WHERE a.reset_id = p_reset AND a.source = 'league_rounds' AND a.data ->> 'status' = 'completed';
    PERFORM arcade_round.league_rebuild_bests();

    -- The daily copies, unless a copy of the same day was taken since: that one stays, and the old one stays here.
    INSERT INTO arcade_round.league_publications OVERRIDING SYSTEM VALUE
    SELECT c.* FROM arcade_round.league_reset_rows AS a, pg_catalog.jsonb_populate_record(NULL::arcade_round.league_publications, a.data) AS c
     WHERE a.reset_id = p_reset AND a.source = 'league_publications'
       AND NOT EXISTS (SELECT 1 FROM arcade_round.league_publications AS x WHERE x.riyadh_date = c.riyadh_date);
    INSERT INTO arcade_round.league_daily_level
    SELECT d.* FROM arcade_round.league_reset_rows AS a, pg_catalog.jsonb_populate_record(NULL::arcade_round.league_daily_level, a.data
               || pg_catalog.jsonb_build_object('player_id', COALESCE(v_map -> (a.data ->> 'player_id'), a.data -> 'player_id'))) AS d
     WHERE a.reset_id = p_reset AND a.source = 'league_daily_level' AND EXISTS (SELECT 1 FROM arcade_round.league_publications AS x WHERE x.pub_id = d.pub_id);
    INSERT INTO arcade_round.league_daily_game
    SELECT d.* FROM arcade_round.league_reset_rows AS a, pg_catalog.jsonb_populate_record(NULL::arcade_round.league_daily_game, a.data
               || pg_catalog.jsonb_build_object('player_id', COALESCE(v_map -> (a.data ->> 'player_id'), a.data -> 'player_id'))) AS d
     WHERE a.reset_id = p_reset AND a.source = 'league_daily_game' AND EXISTS (SELECT 1 FROM arcade_round.league_publications AS x WHERE x.pub_id = d.pub_id);

    DELETE FROM arcade_round.league_reset_rows AS a WHERE a.reset_id = p_reset
       AND (a.source IN ('players', 'league_rounds') OR EXISTS (SELECT 1 FROM arcade_round.league_publications AS x WHERE x.pub_id = (a.data ->> 'pub_id')::bigint));
    UPDATE arcade_round.league_resets AS r SET undone_at = pg_catalog.now(), undone_by = p_admin WHERE r.reset_id = p_reset;
    INSERT INTO arcade_round.league_admin_audit (admin_ref, action, player_id, detail)
    VALUES (p_admin, 'undo_reset', v_reset.player_id, pg_catalog.jsonb_build_object('reset', p_reset, 'players', players, 'results', results, 'renamed', renamed));
    status := 'done'; RETURN NEXT;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'storage_busy';
END
$$;

-- The latest resets for the Dashboard, newest first; can_undo: the newest one that still stands, before the closing copy.
CREATE FUNCTION arcade_round.league_admin_resets()
RETURNS TABLE (reset_id bigint, kind text, nickname text, admin_ref text, detail jsonb, created_at timestamptz, undone_at timestamptz, can_undo boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
    SELECT r.reset_id, r.kind, p.nickname, r.admin_ref, r.detail, r.created_at, r.undone_at,
           r.undone_at IS NULL AND NOT EXISTS (SELECT 1 FROM arcade_round.league_finalization)
             AND NOT EXISTS (SELECT 1 FROM arcade_round.league_resets AS n WHERE n.reset_id > r.reset_id AND n.undone_at IS NULL)
      FROM arcade_round.league_resets AS r LEFT JOIN arcade_round.players AS p ON p.player_id = r.player_id
     ORDER BY r.reset_id DESC LIMIT 20
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA arcade_round FROM PUBLIC;

DO $runtime_access$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'robotactic_app') THEN
        GRANT EXECUTE ON FUNCTION arcade_round.league_admin_reset_player(text, uuid), arcade_round.league_admin_reset(text),
            arcade_round.league_admin_undo_reset(text, bigint), arcade_round.league_admin_resets() TO robotactic_app;
    END IF;
END
$runtime_access$;

RESET ROLE;

INSERT INTO public.schema_migrations(name) VALUES ('030_league_resets.sql');

-- Migration: 031_league_live_boards.sql
-- Live leaderboards (owner request of 2026-12-20; replaces the once-a-day boards of RD-5 and C63 while the competition runs).
--   Until the closing copy, the level boards and the player's own standing are ranked from the bests as they are now, by
--   the same rule as the copies (league_rank_levels, league_rank_games): a new best shows at once. Movement compares with
--   the latest daily copy. The daily copies are still taken, unchanged, as history.
--   From the closing copy on, nothing changes: the boards show it, and the official standing the official copy (F-2a).
-- Requires migration 029. Same signatures, so the grants stay.
DO $require$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'arcade_round' AND c.relname = 'league_finalization') THEN
        RAISE EXCEPTION 'Run migration 029 before migration 031.';
    END IF;
END
$require$;

SET LOCAL ROLE arcade_round_owner;

CREATE INDEX league_bests_board_idx ON arcade_round.league_bests (game, level, points DESC);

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
    IF NOT EXISTS (SELECT 1 FROM arcade_round.league_finalization) THEN
        RETURN QUERY
        SELECT r.place, CASE WHEN p.hidden THEN NULL ELSE p.nickname END, p.hidden, false, r.points, r.play_time_ms,
               CASE WHEN v_pub IS NULL THEN NULL WHEN d.place IS NULL THEN 'new' WHEN d.place > r.place THEN 'up'
                    WHEN d.place < r.place THEN 'down' ELSE 'same' END,
               (v_you IS NOT NULL AND r.player_id = v_you)
          FROM (SELECT b.player_id, b.points, b.play_time_ms,
                       pg_catalog.rank() OVER (ORDER BY b.points DESC, arcade_round.play_tenths(b.play_time_ms)) AS place
                  FROM arcade_round.league_bests AS b WHERE b.game = p_game AND b.level = p_level AND b.points > 0) AS r
          JOIN arcade_round.players AS p ON p.player_id = r.player_id
          LEFT JOIN arcade_round.league_daily_level AS d ON d.pub_id = v_pub AND d.game = p_game AND d.level = p_level AND d.player_id = r.player_id
         WHERE r.place <= 10 OR (v_you IS NOT NULL AND r.player_id = v_you)
         ORDER BY r.place, p.nickname_key, r.player_id;
        RETURN;
    END IF;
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
    v_prev bigint;
BEGIN
    IF p_game IS NULL OR p_game NOT IN ('robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake')
       OR (p_device IS NOT NULL AND NOT arcade_round.hex64_ok(p_device)) THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    IF p_device IS NOT NULL THEN v_you := arcade_round.player_of_device(p_device); END IF;
    IF v_you IS NULL THEN status := 'no_player'; RETURN NEXT; RETURN; END IF;
    SELECT p.pub_id INTO v_pub FROM arcade_round.league_publications AS p ORDER BY p.pub_id DESC LIMIT 1;
    IF NOT EXISTS (SELECT 1 FROM arcade_round.league_finalization) THEN
        SELECT r.place, r.total, r.ms, r.levels INTO place, total_points, play_time_ms, levels_played
          FROM (SELECT t.player_id, t.total, t.ms, t.levels, pg_catalog.rank() OVER (ORDER BY t.total DESC, arcade_round.play_tenths(t.ms)) AS place
                  FROM (SELECT b.player_id, pg_catalog.sum(b.points)::integer AS total, pg_catalog.sum(b.play_time_ms)::bigint AS ms,
                               pg_catalog.count(*)::smallint AS levels
                          FROM arcade_round.league_bests AS b WHERE b.game = p_game AND b.points > 0 GROUP BY b.player_id) AS t) AS r
         WHERE r.player_id = v_you;
        IF NOT FOUND THEN status := 'no_result'; RETURN NEXT; RETURN; END IF;
        SELECT g.place INTO v_prev FROM arcade_round.league_daily_game AS g WHERE g.pub_id = v_pub AND g.game = p_game AND g.player_id = v_you;
        status := 'ok';
        movement := CASE WHEN v_pub IS NULL THEN NULL WHEN v_prev IS NULL THEN 'new' WHEN v_prev > place THEN 'up' WHEN v_prev < place THEN 'down' ELSE 'same' END;
        RETURN NEXT; RETURN;
    END IF;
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

INSERT INTO public.schema_migrations(name) VALUES ('031_league_live_boards.sql');

-- Migration: 032_league_player_summary.sql
-- The player's card in the Arcade (owner request of 2026-12-20): this device's player's own nickname, best place, today's
-- rounds and best per game, days in a row and perfect rounds (the badges). Read only; never another player's.
-- Excluded results (migration 022) count for nothing here. After the closing copy the place is that copy's, as on the boards.
-- Requires migration 031.
DO $require$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname = 'arcade_round' AND c.relname = 'league_bests_board_idx') THEN
        RAISE EXCEPTION 'Run migration 031 before migration 032.';
    END IF;
END
$require$;

SET LOCAL ROLE arcade_round_owner;

-- No row: this device has no player. today: { game: { used, best } }. streak: days in a row with a finished round, up to
-- today or yesterday (today is not over yet); best_streak: the longest ever.
CREATE FUNCTION arcade_round.league_player_summary(p_device text, p_now timestamptz)
RETURNS TABLE (nickname text, best_place bigint, best_game text, best_level text, today jsonb, streak integer, best_streak integer, perfect_rounds integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_player uuid;
    v_day date;
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) OR p_now IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    v_player := arcade_round.player_of_device(p_device);
    IF v_player IS NULL THEN RETURN; END IF;
    v_day := arcade_round.pool_day(p_now);
    SELECT p.nickname INTO nickname FROM arcade_round.players AS p WHERE p.player_id = v_player;

    IF EXISTS (SELECT 1 FROM arcade_round.league_finalization) THEN
        SELECT d.place, d.game, d.level INTO best_place, best_game, best_level
          FROM arcade_round.league_daily_level AS d
         WHERE d.player_id = v_player AND d.pub_id = (SELECT max(p.pub_id) FROM arcade_round.league_publications AS p WHERE p.kind <> 'final')
         ORDER BY d.place, d.points DESC, d.game, d.level LIMIT 1;
    ELSE
        -- The boards' rule (migration 031): more points first, then less play time in tenths; equal on both, the same place.
        SELECT r.place, r.game, r.level INTO best_place, best_game, best_level
          FROM (SELECT b.game, b.level, b.points,
                       1 + (SELECT pg_catalog.count(*) FROM arcade_round.league_bests AS o
                             WHERE o.game = b.game AND o.level = b.level AND o.points >= b.points
                               AND (o.points > b.points OR arcade_round.play_tenths(o.play_time_ms) < arcade_round.play_tenths(b.play_time_ms))) AS place
                  FROM arcade_round.league_bests AS b WHERE b.player_id = v_player AND b.points > 0) AS r
         ORDER BY r.place, r.points DESC, r.game, r.level LIMIT 1;
    END IF;

    SELECT COALESCE(pg_catalog.jsonb_object_agg(g.game, pg_catalog.jsonb_build_object('used', g.used, 'best', g.best)), '{}') INTO today
      FROM (SELECT l.game, pg_catalog.count(*) AS used, max(l.points) FILTER (WHERE l.status = 'completed' AND l.excluded_at IS NULL) AS best
              FROM arcade_round.league_rounds AS l WHERE l.player_id = v_player AND l.competition_day = v_day GROUP BY l.game) AS g;

    SELECT COALESCE(max(s.days) FILTER (WHERE s.last_day >= v_day - 1), 0), COALESCE(max(s.days), 0) INTO streak, best_streak
      FROM (SELECT pg_catalog.count(*)::integer AS days, max(x.competition_day) AS last_day
              FROM (SELECT d.competition_day, d.competition_day - pg_catalog.row_number() OVER (ORDER BY d.competition_day)::integer AS run
                      FROM (SELECT DISTINCT l.competition_day FROM arcade_round.league_rounds AS l
                             WHERE l.player_id = v_player AND l.status = 'completed' AND l.excluded_at IS NULL) AS d) AS x
             GROUP BY x.run) AS s;

    SELECT pg_catalog.count(*)::integer INTO perfect_rounds FROM arcade_round.league_rounds AS l
     WHERE l.player_id = v_player AND l.status = 'completed' AND l.excluded_at IS NULL AND l.points = 1000;
    RETURN NEXT;
END
$$;

REVOKE ALL ON FUNCTION arcade_round.league_player_summary(text, timestamptz) FROM PUBLIC;

DO $runtime_access$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'robotactic_app') THEN
        GRANT EXECUTE ON FUNCTION arcade_round.league_player_summary(text, timestamptz) TO robotactic_app;
    END IF;
END
$runtime_access$;

RESET ROLE;

INSERT INTO public.schema_migrations(name) VALUES ('032_league_player_summary.sql');

-- Migration: 033_league_game_boards.sql
-- Game boards (owner request of 2026-12-22; replaces OD-1's per-level public boards and OD-2's private game total on the website).
--   The public leaderboard is one board per game, ranked by the game total: the sum of each player's best result at each
--   level, then total play time in tenths, exactly as league_rank_games and the official results rank it. Nicknames only.
--   The level boards' reader (league_published_board) stays, unchanged; the website no longer shows it.
--   The player's card (migration 032) gives the best place on a game board; best_level is the strongest level in that game.
-- Requires migration 032.
DO $require$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS f JOIN pg_catalog.pg_namespace AS n ON n.oid = f.pronamespace WHERE n.nspname = 'arcade_round' AND f.proname = 'league_player_summary') THEN
        RAISE EXCEPTION 'Run migration 032 before migration 033.';
    END IF;
END
$require$;

SET LOCAL ROLE arcade_round_owner;

-- One game, ranked by its total (the sum of each player's best result above 0 at each of the five levels), then by
-- total play time in tenths: places up to 10 (ties at 10th included) and this device's player's own row.
-- Live until the closing copy; then that copy (provisional), and once final the official copy with its frozen names.
CREATE FUNCTION arcade_round.league_published_game_board(p_game text, p_device text)
RETURNS TABLE (place bigint, nickname text, hidden boolean, deleted boolean, total_points integer, play_time_ms bigint,
               levels_played smallint, movement text, is_you boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_you uuid;
    v_pub bigint;
    v_final boolean;
BEGIN
    IF p_game IS NULL OR p_game NOT IN ('robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake')
       OR (p_device IS NOT NULL AND NOT arcade_round.hex64_ok(p_device)) THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    IF p_device IS NOT NULL THEN v_you := arcade_round.player_of_device(p_device); END IF;
    IF NOT EXISTS (SELECT 1 FROM arcade_round.league_finalization) THEN
        SELECT p.pub_id INTO v_pub FROM arcade_round.league_publications AS p ORDER BY p.pub_id DESC LIMIT 1;
        RETURN QUERY
        SELECT r.place, CASE WHEN p.hidden THEN NULL ELSE p.nickname END, p.hidden, false, r.total, r.ms, r.levels,
               CASE WHEN v_pub IS NULL THEN NULL WHEN d.place IS NULL THEN 'new' WHEN d.place > r.place THEN 'up'
                    WHEN d.place < r.place THEN 'down' ELSE 'same' END,
               (v_you IS NOT NULL AND r.player_id = v_you)
          FROM (SELECT t.player_id, t.total, t.ms, t.levels,
                       pg_catalog.rank() OVER (ORDER BY t.total DESC, arcade_round.play_tenths(t.ms)) AS place
                  FROM (SELECT b.player_id, pg_catalog.sum(b.points)::integer AS total, pg_catalog.sum(b.play_time_ms)::bigint AS ms,
                               pg_catalog.count(*)::smallint AS levels
                          FROM arcade_round.league_bests AS b WHERE b.game = p_game AND b.points > 0 GROUP BY b.player_id) AS t) AS r
          JOIN arcade_round.players AS p ON p.player_id = r.player_id
          LEFT JOIN arcade_round.league_daily_game AS d ON d.pub_id = v_pub AND d.game = p_game AND d.player_id = r.player_id
         WHERE r.place <= 10 OR (v_you IS NOT NULL AND r.player_id = v_you)
         ORDER BY r.place, p.nickname_key, r.player_id;
        RETURN;
    END IF;
    SELECT COALESCE(f.final_pub_id, f.closing_pub_id), f.final_pub_id IS NOT NULL INTO v_pub, v_final FROM arcade_round.league_finalization AS f;
    RETURN QUERY
    SELECT g.place,
           CASE WHEN v_final THEN CASE WHEN n.hidden OR n.anonymised_at IS NOT NULL OR p.player_id IS NULL THEN NULL ELSE n.nickname END
                WHEN p.hidden THEN NULL ELSE p.nickname END,
           CASE WHEN v_final THEN COALESCE(n.hidden AND n.anonymised_at IS NULL AND p.player_id IS NOT NULL, false) ELSE COALESCE(p.hidden, false) END,
           CASE WHEN v_final THEN COALESCE(n.anonymised_at IS NOT NULL OR p.player_id IS NULL, true) ELSE p.player_id IS NULL END,
           g.total_points, g.play_time_ms, g.levels_played,
           CASE WHEN g.prev_place IS NULL THEN 'new' WHEN g.prev_place > g.place THEN 'up'
                WHEN g.prev_place < g.place THEN 'down' ELSE 'same' END,
           (v_you IS NOT NULL AND g.player_id = v_you)
      FROM arcade_round.league_daily_game AS g
      LEFT JOIN arcade_round.league_final_names AS n ON n.pub_id = g.pub_id AND n.player_id = g.player_id
      LEFT JOIN arcade_round.players AS p ON p.player_id = g.player_id
     WHERE g.pub_id = v_pub AND g.game = p_game
       AND (g.place <= 10 OR (v_you IS NOT NULL AND g.player_id = v_you))
     ORDER BY g.place, CASE WHEN v_final THEN n.nickname ELSE p.nickname_key END NULLS LAST, g.player_id;
END
$$;

-- The player's card (migration 032), with the best place now a game board's. No row: this device has no player. today: { game: { used, best } }. streak: days in a row with a finished round, up to
-- today or yesterday (today is not over yet); best_streak: the longest ever.
CREATE OR REPLACE FUNCTION arcade_round.league_player_summary(p_device text, p_now timestamptz)
RETURNS TABLE (nickname text, best_place bigint, best_game text, best_level text, today jsonb, streak integer, best_streak integer, perfect_rounds integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_player uuid;
    v_day date;
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) OR p_now IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    v_player := arcade_round.player_of_device(p_device);
    IF v_player IS NULL THEN RETURN; END IF;
    v_day := arcade_round.pool_day(p_now);
    SELECT p.nickname INTO nickname FROM arcade_round.players AS p WHERE p.player_id = v_player;

    -- The place on a game board (migration 033): the game total, by the boards' rule. best_level: the player's strongest
    -- level in that game (a website still on the level boards reads it as a level's name).
    IF EXISTS (SELECT 1 FROM arcade_round.league_finalization) THEN
        SELECT g.place, g.game INTO best_place, best_game
          FROM arcade_round.league_daily_game AS g
         WHERE g.player_id = v_player
           AND g.pub_id = (SELECT COALESCE(f.final_pub_id, f.closing_pub_id) FROM arcade_round.league_finalization AS f)
         ORDER BY g.place, g.total_points DESC, g.game LIMIT 1;
    ELSE
        SELECT r.place, r.game INTO best_place, best_game
          FROM arcade_round.league_rank_games() AS r
         WHERE r.player_id = v_player
         ORDER BY r.place, r.total_points DESC, r.game LIMIT 1;
    END IF;
    IF best_game IS NOT NULL THEN
        best_level := COALESCE((SELECT b.level FROM arcade_round.league_bests AS b
                                 WHERE b.player_id = v_player AND b.game = best_game AND b.points > 0
                                 ORDER BY b.points DESC, b.play_time_ms, b.level LIMIT 1), 'trainee');
    END IF;

    SELECT COALESCE(pg_catalog.jsonb_object_agg(g.game, pg_catalog.jsonb_build_object('used', g.used, 'best', g.best)), '{}') INTO today
      FROM (SELECT l.game, pg_catalog.count(*) AS used, max(l.points) FILTER (WHERE l.status = 'completed' AND l.excluded_at IS NULL) AS best
              FROM arcade_round.league_rounds AS l WHERE l.player_id = v_player AND l.competition_day = v_day GROUP BY l.game) AS g;

    SELECT COALESCE(max(s.days) FILTER (WHERE s.last_day >= v_day - 1), 0), COALESCE(max(s.days), 0) INTO streak, best_streak
      FROM (SELECT pg_catalog.count(*)::integer AS days, max(x.competition_day) AS last_day
              FROM (SELECT d.competition_day, d.competition_day - pg_catalog.row_number() OVER (ORDER BY d.competition_day)::integer AS run
                      FROM (SELECT DISTINCT l.competition_day FROM arcade_round.league_rounds AS l
                             WHERE l.player_id = v_player AND l.status = 'completed' AND l.excluded_at IS NULL) AS d) AS x
             GROUP BY x.run) AS s;

    SELECT pg_catalog.count(*)::integer INTO perfect_rounds FROM arcade_round.league_rounds AS l
     WHERE l.player_id = v_player AND l.status = 'completed' AND l.excluded_at IS NULL AND l.points = 1000;
    RETURN NEXT;
END
$$;

REVOKE ALL ON FUNCTION arcade_round.league_published_game_board(text, text) FROM PUBLIC;

DO $runtime_access$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'robotactic_app') THEN
        GRANT EXECUTE ON FUNCTION arcade_round.league_published_game_board(text, text) TO robotactic_app;
    END IF;
END
$runtime_access$;

RESET ROLE;

INSERT INTO public.schema_migrations(name) VALUES ('033_league_game_boards.sql');

-- Migration: 034_league_weekly_rounds.sql
-- Weekly rounds (owner request of 2026-12-23; replaces C59's five rounds a day).
--   At each level of each game a player starts with five rounds. One more comes every Sunday at 00:00 Riyadh time, and
--   unused ones are kept, up to five at a time. Every opened round is one of them, as before.
--   Worked out from the rounds themselves, so resets, their undo and new players need nothing extra.
--   Rounds opened before this migration are not counted: everyone has five from now on. Results do not change.
--   The functions keep their arguments and columns. league_status.used is now 5 minus the rounds left, so a website
--   deployed before this migration shows the right number at each level; only its total on the map is off until the deploy.
-- Requires migration 033.
DO $require$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc AS f JOIN pg_catalog.pg_namespace AS n ON n.oid = f.pronamespace WHERE n.nspname = 'arcade_round' AND f.proname = 'league_published_game_board') THEN
        RAISE EXCEPTION 'Run migration 033 before migration 034.';
    END IF;
END
$require$;

SET LOCAL ROLE arcade_round_owner;

-- When the weekly rule began: rounds opened earlier belong to the daily rule. One row, read by the functions only.
CREATE TABLE arcade_round.league_rounds_rule (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    starts_at timestamptz NOT NULL
);
ALTER TABLE arcade_round.league_rounds_rule ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON arcade_round.league_rounds_rule FROM PUBLIC;
-- A database without rounds has no daily rule to leave behind; rounds a reset removed count too, as an undo brings them back.
INSERT INTO arcade_round.league_rounds_rule (starts_at)
SELECT CASE WHEN EXISTS (SELECT 1 FROM arcade_round.league_rounds)
              OR EXISTS (SELECT 1 FROM arcade_round.league_reset_rows AS a WHERE a.source = 'league_rounds') THEN pg_catalog.now() ELSE '-infinity'::timestamptz END;

-- The week of a Riyadh day, counted from a Sunday (2000-01-02): it changes on Sunday at 00:00 Riyadh time.
CREATE FUNCTION arcade_round.league_week(p_day date) RETURNS integer
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT pg_catalog.floor((p_day - DATE '2000-01-02') / 7.0)::integer
$$;

-- Rounds left at a level: five, plus one for each new week, minus the rounds opened, never above five on the way.
-- With that ceiling the balance is the smallest, over every week with rounds, of: five, plus the weeks since that
-- week, minus the rounds opened from it on. Not below 0 (an undone reset may bring back more rounds than five);
-- a round of a week that p_now has not reached (two servers' clocks at midnight) is simply one opened.
CREATE FUNCTION arcade_round.league_rounds_left(p_player uuid, p_game text, p_level text, p_now timestamptz) RETURNS integer
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
    SELECT GREATEST(0, LEAST(5, pg_catalog.min(5 + GREATEST(0, arcade_round.league_week(arcade_round.pool_day(p_now)) - w.week) - w.used_since)))::integer
      FROM (SELECT u.week, pg_catalog.sum(u.used) OVER (ORDER BY u.week DESC) AS used_since
              FROM (SELECT arcade_round.league_week(l.competition_day) AS week, pg_catalog.count(*) AS used
                      FROM arcade_round.league_rounds AS l
                     WHERE l.player_id = p_player AND l.game = p_game AND l.level = p_level
                       AND l.issued_at >= (SELECT r.starts_at FROM arcade_round.league_rounds_rule AS r)
                     GROUP BY 1) AS u) AS w
$$;

-- As migration 029, with the weekly rule.
CREATE OR REPLACE FUNCTION arcade_round.open_league_round(p_device text, p_round uuid, p_game text, p_level text, p_key_version smallint,
    p_state bytea, p_log_hash bytea, p_reveals text[], p_board uuid, p_now timestamptz)
RETURNS TABLE (status text, expires_at timestamptz, attempts_left integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '2s' AS $$
DECLARE
    v_player uuid;
    v_owner text;
    v_rate bigint;
    v_window arcade_round.league_window%ROWTYPE;
    v_day date;
    v_left integer;
    v_old uuid[];
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) OR p_round IS NULL OR p_now IS NULL
       OR p_game IS NULL OR p_game NOT IN ('robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake')
       OR p_level IS NULL OR p_level NOT IN ('trainee', 'engineer', 'expert', 'master', 'legend')
       OR (p_board IS NOT NULL AND (p_game <> 'circuit-rush' OR p_level NOT IN ('master', 'legend')))
       OR (p_board IS NULL AND p_game = 'circuit-rush' AND p_level IN ('master', 'legend')) THEN
        PERFORM arcade_round.fail('bad_request');
    END IF;
    v_player := arcade_round.player_of_device(p_device);
    IF v_player IS NULL THEN status := 'no_player'; RETURN NEXT; RETURN; END IF;
    v_owner := arcade_round.league_owner(v_player);

    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('arcade_round.owner:' || v_owner, 0));
    IF p_board IS NOT NULL THEN PERFORM arcade_round.lock_level(p_level); END IF;
    v_rate := arcade_round.require_limit('league_open_per_minute');
    PERFORM arcade_round.require_limit('owner_live_rounds_max');
    PERFORM arcade_round.require_limit('round_lifetime_seconds');
    PERFORM arcade_round.require_limit('stored_rounds_max');
    IF NOT arcade_round.within_limit('league:open:' || v_player::text, 'minute', v_rate) THEN
        status := 'rate_limited'; RETURN NEXT; RETURN;
    END IF;

    SELECT * INTO v_window FROM arcade_round.league_window;
    IF NOT FOUND OR p_now < v_window.starts_at OR p_now >= v_window.ends_at THEN
        status := 'competition_closed'; RETURN NEXT; RETURN;
    END IF;

    -- Five rounds per level to start with, one more every Sunday, never more than five; every opened round counts.
    v_day := arcade_round.pool_day(p_now);
    v_left := arcade_round.league_rounds_left(v_player, p_game, p_level, p_now);
    IF v_left <= 0 THEN status := 'attempts_exhausted'; attempts_left := 0; RETURN NEXT; RETURN; END IF;

    -- Decision 9: one open round per player; opening another ends it (it has used its attempt).
    SELECT pg_catalog.array_agg(l.round_id) INTO v_old FROM arcade_round.league_rounds AS l WHERE l.player_id = v_player AND l.status = 'open';
    IF v_old IS NOT NULL THEN
        -- A round already past its lifetime ended as expired; a live one is ended now as replaced.
        UPDATE arcade_round.league_rounds AS l
           SET status = CASE WHEN r.expires_at IS NULL OR r.expires_at <= pg_catalog.now() THEN 'no_result' ELSE 'replaced' END,
               reason = CASE WHEN r.expires_at IS NULL OR r.expires_at <= pg_catalog.now() THEN 'expired' ELSE 'replaced' END,
               ended_at = p_now
          FROM (SELECT o.id, rr.expires_at FROM pg_catalog.unnest(v_old) AS o(id)
                  LEFT JOIN arcade_round.rounds AS rr ON rr.round_id = o.id) AS r
         WHERE l.round_id = r.id;
        UPDATE arcade_round.rounds AS rr SET expires_at = LEAST(rr.expires_at, pg_catalog.now()), updated_at = pg_catalog.now()
         WHERE rr.round_id = ANY (v_old);
    END IF;

    IF p_board IS NULL THEN
        expires_at := arcade_round.open_round(v_owner, p_round, p_game, p_level, p_key_version, p_state, p_log_hash, p_reveals);
    ELSE
        expires_at := arcade_round.open_circuit_round(v_owner, p_round, p_level, p_key_version, p_state, p_log_hash, p_reveals, p_board);
    END IF;
    -- C14: no round outlives the grace period (computed from the window, so a later change of the end applies too).
    expires_at := LEAST(expires_at, v_window.ends_at + interval '5 minutes');
    INSERT INTO arcade_round.league_rounds (round_id, player_id, game, level, competition_day, issued_at, started_at, last_contact_at)
    VALUES (p_round, v_player, p_game, p_level, v_day, p_now, CASE WHEN p_game = 'robo-recall' THEN NULL ELSE p_now END, p_now);
    status := 'opened';
    attempts_left := v_left - 1;
    RETURN NEXT;
EXCEPTION
    WHEN lock_not_available OR deadlock_detected OR serialization_failure THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'storage_busy';
END
$$;

-- As migration 021, with the weekly rule.
CREATE OR REPLACE FUNCTION arcade_round.reserve_league_board(p_device text, p_round uuid, p_level text, p_pick bigint, p_key_ids text[], p_now timestamptz)
RETURNS TABLE (status text, board_id uuid, key_id text, dedup_tag bytea, iv bytea, ct bytea, low_water boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_player uuid;
    v_window arcade_round.league_window%ROWTYPE;
    v_board record;
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) OR p_now IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    v_player := arcade_round.player_of_device(p_device);
    IF v_player IS NULL THEN status := 'no_player'; RETURN NEXT; RETURN; END IF;
    SELECT * INTO v_window FROM arcade_round.league_window;
    IF NOT FOUND OR p_now < v_window.starts_at OR p_now >= v_window.ends_at THEN status := 'competition_closed'; RETURN NEXT; RETURN; END IF;
    IF arcade_round.league_rounds_left(v_player, 'circuit-rush', p_level, p_now) <= 0 THEN status := 'attempts_exhausted'; RETURN NEXT; RETURN; END IF;
    SELECT * INTO v_board FROM arcade_round.reserve_circuit_board(arcade_round.league_owner(v_player), p_round, p_level, p_pick, p_key_ids);
    status := 'reserved'; board_id := v_board.board_id; key_id := v_board.key_id; dedup_tag := v_board.dedup_tag;
    iv := v_board.iv; ct := v_board.ct; low_water := v_board.low_water;
    RETURN NEXT;
END
$$;

-- As migration 029; used: 5 minus the rounds left now.
CREATE OR REPLACE FUNCTION arcade_round.league_status(p_device text, p_now timestamptz)
RETURNS TABLE (game text, level text, used integer, best_points integer, best_play_time_ms integer, open_round uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
    v_player uuid;
    v_grace timestamptz;
BEGIN
    IF NOT arcade_round.hex64_ok(p_device) OR p_now IS NULL THEN PERFORM arcade_round.fail('bad_request'); END IF;
    v_player := arcade_round.player_of_device(p_device);
    IF v_player IS NULL THEN RETURN; END IF;
    v_grace := arcade_round.league_grace_end();
    RETURN QUERY
    SELECT g.game, g.level,
           5 - arcade_round.league_rounds_left(v_player, g.game, g.level, p_now),
           b.points, b.play_time_ms,
           (SELECT l.round_id FROM arcade_round.league_rounds AS l JOIN arcade_round.rounds AS r ON r.round_id = l.round_id
             WHERE l.player_id = v_player AND l.game = g.game AND l.level = g.level AND l.status = 'open'
               AND LEAST(r.expires_at, v_grace) > pg_catalog.now())
      FROM (SELECT gg, ll FROM pg_catalog.unnest(ARRAY['robo-factory', 'robo-pairs', 'face-lab', 'circuit-rush', 'robo-recall', 'robo-snake']) AS gg,
                               pg_catalog.unnest(ARRAY['trainee', 'engineer', 'expert', 'master', 'legend']) AS ll) AS g(game, level)
      LEFT JOIN arcade_round.league_bests AS b ON b.player_id = v_player AND b.game = g.game AND b.level = g.level;
END
$$;

REVOKE ALL ON FUNCTION arcade_round.league_week(date), arcade_round.league_rounds_left(uuid, text, text, timestamptz) FROM PUBLIC;

RESET ROLE;

INSERT INTO public.schema_migrations(name) VALUES ('034_league_weekly_rounds.sql');

-- REVIEWED PROPOSAL ONLY: execute manually AFTER approval and createRuntimeRole.sql.
-- Explicit tables/columns only. No default grants, role memberships or data changes.
-- Keep robotactic_app NOLOGIN until the separate read-only audit passes.

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

DO $guard$
DECLARE app_oid oid;
BEGIN
    SELECT oid INTO app_oid FROM pg_roles
    WHERE rolname = 'robotactic_app'
      AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls OR rolinherit);
    IF app_oid IS NULL THEN
        RAISE EXCEPTION 'robotactic_app must exist without administrative attributes or inheritance.';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles administrator ON administrator.oid = m.member
        WHERE m.member = app_oid OR (m.roleid = app_oid AND NOT (administrator.rolcreaterole
            AND EXISTS (SELECT 1 FROM pg_auth_members authority WHERE authority.roleid=app_oid
                AND authority.member=m.member AND authority.admin_option)
            AND NOT coalesce((to_jsonb(m)->>'inherit_option')::boolean,false)))) THEN
        RAISE EXCEPTION 'Unexpected role membership: review before granting application access.';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_class WHERE relowner = app_oid)
       OR EXISTS (SELECT 1 FROM pg_namespace WHERE nspowner = app_oid)
       OR EXISTS (SELECT 1 FROM pg_proc WHERE proowner = app_oid)
       OR EXISTS (SELECT 1 FROM pg_type WHERE typowner = app_oid)
       OR EXISTS (SELECT 1 FROM pg_database WHERE datdba = app_oid) THEN
        RAISE EXCEPTION 'The runtime role must not own database objects.';
    END IF;
    IF has_schema_privilege(app_oid, 'public', 'CREATE') THEN
        RAISE EXCEPTION 'Effective CREATE on public is unsafe; review PUBLIC grants separately.';
    END IF;
    EXECUTE format('GRANT CONNECT ON DATABASE %I TO robotactic_app', current_database());
END
$guard$;

GRANT USAGE ON SCHEMA public TO robotactic_app;

GRANT SELECT ON TABLE public."event_team_members" TO robotactic_app;
GRANT INSERT ("name_ar", "name_en", "role_ar", "role_en", "bio_ar", "bio_en", "image_url", "public_email", "contact_url", "linkedin_url", "x_url", "display_order", "status") ON TABLE public."event_team_members" TO robotactic_app;
GRANT UPDATE ("name_ar", "name_en", "role_ar", "role_en", "bio_ar", "bio_en", "image_url", "public_email", "contact_url", "linkedin_url", "x_url", "display_order", "status", "updated_at") ON TABLE public."event_team_members" TO robotactic_app;
GRANT DELETE ON TABLE public."event_team_members" TO robotactic_app;

GRANT SELECT ON TABLE public."competitions" TO robotactic_app;
GRANT INSERT ("name_ar", "name_en", "description_ar", "description_en", "category_code", "requirements_ar", "requirements_en", "audience_type", "team_size_min", "team_size_max", "max_teams", "start_at", "end_at", "registration_status", "registration_url", "image_url", "status", "is_featured", "featured_order") ON TABLE public."competitions" TO robotactic_app;
GRANT UPDATE ("name_ar", "name_en", "description_ar", "description_en", "category_code", "requirements_ar", "requirements_en", "audience_type", "team_size_min", "team_size_max", "max_teams", "start_at", "end_at", "registration_status", "registration_url", "image_url", "status", "is_featured", "featured_order", "updated_at") ON TABLE public."competitions" TO robotactic_app;
GRANT DELETE ON TABLE public."competitions" TO robotactic_app;

GRANT SELECT ON TABLE public."workshops" TO robotactic_app;
GRANT INSERT ("title_ar", "title_en", "description_ar", "description_en", "image_url", "start_at", "end_at", "capacity", "available_seats", "registration_status", "registration_url", "meeting_url", "status", "is_featured", "featured_order") ON TABLE public."workshops" TO robotactic_app;
GRANT UPDATE ("title_ar", "title_en", "description_ar", "description_en", "image_url", "start_at", "end_at", "capacity", "available_seats", "registration_status", "registration_url", "meeting_url", "status", "is_featured", "featured_order", "updated_at") ON TABLE public."workshops" TO robotactic_app;
GRANT DELETE ON TABLE public."workshops" TO robotactic_app;

GRANT SELECT ON TABLE public."projects" TO robotactic_app;
GRANT INSERT ("name_ar", "name_en", "description_ar", "description_en", "project_type", "category_id", "image_url", "team_name", "team_leader_name", "project_url", "video_url", "technologies", "stage_ar", "stage_en", "status", "is_featured", "featured_order") ON TABLE public."projects" TO robotactic_app;
GRANT UPDATE ("name_ar", "name_en", "description_ar", "description_en", "project_type", "category_id", "image_url", "team_name", "team_leader_name", "project_url", "video_url", "technologies", "stage_ar", "stage_en", "status", "is_featured", "featured_order", "updated_at") ON TABLE public."projects" TO robotactic_app;
GRANT DELETE ON TABLE public."projects" TO robotactic_app;

GRANT SELECT ON TABLE public."announcements" TO robotactic_app;
GRANT INSERT ("title_ar", "title_en", "description_ar", "description_en", "image_url", "link_url", "start_at", "end_at", "status") ON TABLE public."announcements" TO robotactic_app;
GRANT UPDATE ("title_ar", "title_en", "description_ar", "description_en", "image_url", "link_url", "start_at", "end_at", "status", "updated_at") ON TABLE public."announcements" TO robotactic_app;
GRANT DELETE ON TABLE public."announcements" TO robotactic_app;

GRANT SELECT ON TABLE public."competition_teams" TO robotactic_app;
GRANT INSERT ("competition_id", "team_name", "team_leader_name", "leader_email", "leader_phone", "member_names") ON TABLE public."competition_teams" TO robotactic_app;
GRANT UPDATE ("competition_id", "team_name", "team_leader_name", "leader_email", "leader_phone", "member_names", "updated_at") ON TABLE public."competition_teams" TO robotactic_app;
GRANT DELETE ON TABLE public."competition_teams" TO robotactic_app;

GRANT SELECT ON TABLE public."admin_users" TO robotactic_app;
GRANT INSERT ("full_name", "login_name", "email", "phone", "role_code", "password_hash") ON TABLE public."admin_users" TO robotactic_app;
GRANT UPDATE ("full_name", "login_name", "email", "phone", "role_code", "password_hash", "is_active", "updated_at") ON TABLE public."admin_users" TO robotactic_app;
GRANT DELETE ON TABLE public."admin_users" TO robotactic_app;

GRANT SELECT ON TABLE public."admin_user_permissions" TO robotactic_app;
GRANT INSERT ("user_id", "scope") ON TABLE public."admin_user_permissions" TO robotactic_app;
GRANT DELETE ON TABLE public."admin_user_permissions" TO robotactic_app;



GRANT SELECT ON TABLE public."project_members" TO robotactic_app;
GRANT INSERT ("project_id", "name", "linkedin_url", "x_url", "display_order") ON TABLE public."project_members" TO robotactic_app;
GRANT DELETE ON TABLE public."project_members" TO robotactic_app;

GRANT SELECT ON TABLE public."workshop_presenters" TO robotactic_app;
GRANT INSERT ("workshop_id", "name", "is_public", "display_order") ON TABLE public."workshop_presenters" TO robotactic_app;
GRANT DELETE ON TABLE public."workshop_presenters" TO robotactic_app;

GRANT SELECT ON TABLE public."competition_supervisors" TO robotactic_app;
GRANT INSERT ("competition_id", "name_ar", "name_en", "title_ar", "title_en", "linkedin_url", "display_order") ON TABLE public."competition_supervisors" TO robotactic_app;
GRANT DELETE ON TABLE public."competition_supervisors" TO robotactic_app;

GRANT SELECT ON TABLE public."site_settings" TO robotactic_app;
GRANT UPDATE ("event_start_at", "updated_at") ON TABLE public."site_settings" TO robotactic_app;

GRANT SELECT ON TABLE public."about_page" TO robotactic_app;
GRANT UPDATE ("title_ar", "title_en", "subtitle_ar", "subtitle_en", "body_ar", "body_en", "values_ar", "values_en", "image_url", "image_alt_ar", "image_alt_en", "status", "updated_at") ON TABLE public."about_page" TO robotactic_app;

GRANT SELECT ON TABLE public."team_departments" TO robotactic_app;
GRANT INSERT ("icon", "name_ar", "name_en", "display_order") ON TABLE public."team_departments" TO robotactic_app;
GRANT UPDATE ("icon", "name_ar", "name_en", "display_order", "updated_at") ON TABLE public."team_departments" TO robotactic_app;
GRANT DELETE ON TABLE public."team_departments" TO robotactic_app;

GRANT SELECT ON TABLE public."team_department_leaders" TO robotactic_app;
GRANT INSERT ("department_id", "role_ar", "role_en", "name_ar", "name_en", "display_order") ON TABLE public."team_department_leaders" TO robotactic_app;
GRANT UPDATE ("role_ar", "role_en", "name_ar", "name_en", "display_order", "updated_at") ON TABLE public."team_department_leaders" TO robotactic_app;
GRANT DELETE ON TABLE public."team_department_leaders" TO robotactic_app;

GRANT SELECT ON TABLE public."team_committees" TO robotactic_app;
GRANT INSERT ("department_id", "name_ar", "name_en", "is_general", "display_order") ON TABLE public."team_committees" TO robotactic_app;
GRANT UPDATE ("name_ar", "name_en", "is_general", "display_order", "updated_at") ON TABLE public."team_committees" TO robotactic_app;
GRANT DELETE ON TABLE public."team_committees" TO robotactic_app;

GRANT SELECT ON TABLE public."team_committee_members" TO robotactic_app;
GRANT INSERT ("committee_id", "name_ar", "name_en", "role_ar", "role_en", "is_lead", "display_order") ON TABLE public."team_committee_members" TO robotactic_app;
GRANT UPDATE ("name_ar", "name_en", "role_ar", "role_en", "is_lead", "display_order", "updated_at") ON TABLE public."team_committee_members" TO robotactic_app;
GRANT DELETE ON TABLE public."team_committee_members" TO robotactic_app;

GRANT SELECT ON TABLE public."public_section_visibility" TO robotactic_app;
GRANT INSERT ("section_key", "is_visible") ON TABLE public."public_section_visibility" TO robotactic_app;
GRANT UPDATE ("is_visible", "updated_at") ON TABLE public."public_section_visibility" TO robotactic_app;

GRANT SELECT ON TABLE public."feature_visibility" TO robotactic_app;
GRANT UPDATE ("state", "updated_at", "updated_by") ON TABLE public."feature_visibility" TO robotactic_app;

-- Append-only: the runtime role reads and adds audit rows, never changes or removes them.
GRANT SELECT ON TABLE public."admin_audit_log" TO robotactic_app;
GRANT INSERT ("actor_id", "actor_login", "action", "target_type", "target_id", "target_label", "detail") ON TABLE public."admin_audit_log" TO robotactic_app;

GRANT SELECT ON TABLE public."project_categories" TO robotactic_app;

GRANT SELECT ON TABLE public."timeline_events" TO robotactic_app;

GRANT SELECT ON TABLE public."sponsors" TO robotactic_app;
GRANT INSERT ("name_ar", "name_en", "description_ar", "description_en", "logo_url", "website_url", "category", "sponsorship_tier_ar", "sponsorship_tier_en", "display_order", "is_published", "is_featured", "is_demo") ON TABLE public."sponsors" TO robotactic_app;
GRANT UPDATE ("name_ar", "name_en", "description_ar", "description_en", "logo_url", "website_url", "category", "sponsorship_tier_ar", "sponsorship_tier_en", "display_order", "is_published", "is_featured", "is_demo", "updated_at") ON TABLE public."sponsors" TO robotactic_app;
GRANT DELETE ON TABLE public."sponsors" TO robotactic_app;

GRANT SELECT ON TABLE public."recognition_periods" TO robotactic_app;
GRANT INSERT ("slug", "period_start", "period_end", "label_ar", "label_en", "message_ar", "message_en", "featured_department_id") ON TABLE public."recognition_periods" TO robotactic_app;
GRANT UPDATE ("slug", "period_start", "period_end", "label_ar", "label_en", "message_ar", "message_en", "featured_department_id", "status", "published_at", "snapshot", "updated_at") ON TABLE public."recognition_periods" TO robotactic_app;
GRANT DELETE ON TABLE public."recognition_periods" TO robotactic_app;

GRANT SELECT ON TABLE public."recognition_period_members" TO robotactic_app;
GRANT INSERT ("period_id", "member_id", "department_id", "display_order") ON TABLE public."recognition_period_members" TO robotactic_app;
GRANT DELETE ON TABLE public."recognition_period_members" TO robotactic_app;

GRANT SELECT ON TABLE public."recognition_department_rules" TO robotactic_app;

GRANT SELECT ON TABLE public."faqs" TO robotactic_app;

GRANT SELECT, DELETE ON TABLE public.analytics_dedup TO robotactic_app;
GRANT INSERT (page_key, page_browser_key, last_counted_at), UPDATE (last_counted_at) ON TABLE public.analytics_dedup TO robotactic_app;
GRANT SELECT, DELETE ON TABLE public.analytics_visits TO robotactic_app;
GRANT INSERT (bucket_start, page_key, source, device, browser, visits), UPDATE (visits) ON TABLE public.analytics_visits TO robotactic_app;
GRANT SELECT ON TABLE public.analytics_coverage TO robotactic_app;
GRANT UPDATE (started_at, started_bucket, pruned_through) ON TABLE public.analytics_coverage TO robotactic_app;

-- Identity columns do not need standalone sequence access for INSERT.
-- For legacy SERIAL columns, grant USAGE only on their associated sequences.
-- Never grant UPDATE (setval), SELECT, or privileges on every sequence.
DO $policies$
DECLARE
    item record;
    command text;
    column_name text;
    sequence_name text;
    policy_name text;
    command_code "char";
    predicate text;
    table_oid oid;
    app_oid oid := (SELECT oid FROM pg_roles WHERE rolname = 'robotactic_app');
BEGIN
    FOR item IN SELECT * FROM jsonb_to_recordset($matrix$[
        {"table":"event_team_members","commands":["SELECT","INSERT","UPDATE","DELETE"],"insert":["name_ar","name_en","role_ar","role_en","bio_ar","bio_en","image_url","public_email","contact_url","linkedin_url","x_url","display_order","status"]},
        {"table":"competitions","commands":["SELECT","INSERT","UPDATE","DELETE"],"insert":["name_ar","name_en","description_ar","description_en","category_code","requirements_ar","requirements_en","audience_type","team_size_min","team_size_max","max_teams","start_at","end_at","registration_status","registration_url","image_url","status","is_featured","featured_order"]},
        {"table":"workshops","commands":["SELECT","INSERT","UPDATE","DELETE"],"insert":["title_ar","title_en","description_ar","description_en","image_url","start_at","end_at","capacity","available_seats","registration_status","registration_url","meeting_url","status","is_featured","featured_order"]},
        {"table":"projects","commands":["SELECT","INSERT","UPDATE","DELETE"],"insert":["name_ar","name_en","description_ar","description_en","project_type","category_id","image_url","team_name","team_leader_name","project_url","video_url","technologies","stage_ar","stage_en","status","is_featured","featured_order"]},
        {"table":"announcements","commands":["SELECT","INSERT","UPDATE","DELETE"],"insert":["title_ar","title_en","description_ar","description_en","image_url","link_url","start_at","end_at","status"]},
        {"table":"competition_teams","commands":["SELECT","INSERT","UPDATE","DELETE"],"insert":["competition_id","team_name","team_leader_name","leader_email","leader_phone","member_names"]},
        {"table":"admin_users","commands":["SELECT","INSERT","UPDATE","DELETE"],"insert":["full_name","login_name","email","phone","role_code","password_hash"]},
        {"table":"admin_user_permissions","commands":["SELECT","INSERT","DELETE"],"insert":["user_id","scope"]},
        {"table":"project_members","commands":["SELECT","INSERT","DELETE"],"insert":["project_id","name","linkedin_url","x_url","display_order"]},
        {"table":"workshop_presenters","commands":["SELECT","INSERT","DELETE"],"insert":["workshop_id","name","is_public","display_order"]},
        {"table":"competition_supervisors","commands":["SELECT","INSERT","DELETE"],"insert":["competition_id","name_ar","name_en","title_ar","title_en","linkedin_url","display_order"]},
        {"table":"site_settings","commands":["SELECT","UPDATE"],"insert":[]},
        {"table":"about_page","commands":["SELECT","UPDATE"],"insert":[]},
        {"table":"team_departments","commands":["SELECT","INSERT","UPDATE","DELETE"],"insert":["icon","name_ar","name_en","display_order"]},
        {"table":"team_department_leaders","commands":["SELECT","INSERT","UPDATE","DELETE"],"insert":["department_id","role_ar","role_en","name_ar","name_en","display_order"]},
        {"table":"team_committees","commands":["SELECT","INSERT","UPDATE","DELETE"],"insert":["department_id","name_ar","name_en","is_general","display_order"]},
        {"table":"team_committee_members","commands":["SELECT","INSERT","UPDATE","DELETE"],"insert":["committee_id","name_ar","name_en","role_ar","role_en","is_lead","display_order"]},
        {"table":"public_section_visibility","commands":["SELECT","INSERT","UPDATE"],"insert":["section_key","is_visible"]},
        {"table":"feature_visibility","commands":["SELECT","UPDATE"],"insert":[]},
        {"table":"admin_audit_log","commands":["SELECT","INSERT"],"insert":["actor_id","actor_login","action","target_type","target_id","target_label","detail"]},
        {"table":"project_categories","commands":["SELECT"],"insert":[]},
        {"table":"timeline_events","commands":["SELECT"],"insert":[]},
        {"table":"sponsors","commands":["SELECT","INSERT","UPDATE","DELETE"],"insert":["name_ar","name_en","description_ar","description_en","logo_url","website_url","category","sponsorship_tier_ar","sponsorship_tier_en","display_order","is_published","is_featured","is_demo"]},
        {"table":"recognition_periods","commands":["SELECT","INSERT","UPDATE","DELETE"],"insert":["slug","period_start","period_end","label_ar","label_en","message_ar","message_en","featured_department_id"]},
        {"table":"recognition_period_members","commands":["SELECT","INSERT","DELETE"],"insert":["period_id","member_id","department_id","display_order"]},
        {"table":"recognition_department_rules","commands":["SELECT"],"insert":[]},
        {"table":"faqs","commands":["SELECT"],"insert":[]},
        {"table":"analytics_dedup","commands":["SELECT","INSERT","UPDATE","DELETE"],"insert":["page_key","page_browser_key","last_counted_at"]},
        {"table":"analytics_visits","commands":["SELECT","INSERT","UPDATE","DELETE"],"insert":["bucket_start","page_key","source","device","browser","visits"]},
        {"table":"analytics_coverage","commands":["SELECT","UPDATE"],"insert":[]}
    ]$matrix$::jsonb)
        AS m("table" text, commands text[], "insert" text[])
    LOOP
        table_oid := to_regclass(format('public.%I', item."table"));
        IF table_oid IS NULL OR NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = table_oid AND relkind IN ('r','p')) THEN
            RAISE EXCEPTION 'Required application table is missing or is not a table: %', item."table";
        END IF;
        IF cardinality(item."insert") > 0 THEN
        FOR column_name IN SELECT attname FROM pg_attribute
            WHERE attrelid = table_oid AND attnum > 0 AND attidentity = '' AND NOT attisdropped
        LOOP
                sequence_name := pg_get_serial_sequence(format('public.%I', item."table"), column_name);
                IF sequence_name IS NOT NULL THEN
                    EXECUTE format('GRANT USAGE ON SEQUENCE %s TO robotactic_app', sequence_name::regclass);
                END IF;
        END LOOP;
        END IF;
        -- Preserve whether RLS is enabled and all existing policies.
        -- Each policy applies only to this backend role and one required command.
        IF (SELECT relrowsecurity FROM pg_class WHERE oid = table_oid) THEN
            FOREACH command IN ARRAY item.commands LOOP
                policy_name := 'robotactic_app_' || lower(command);
                command_code := CASE command WHEN 'SELECT' THEN 'r' WHEN 'INSERT' THEN 'a'
                    WHEN 'UPDATE' THEN 'w' WHEN 'DELETE' THEN 'd' END;
                IF EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = table_oid AND polname = policy_name) THEN
                    IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = table_oid AND polname = policy_name
                        AND polroles = ARRAY[app_oid] AND polcmd = command_code AND polpermissive
                        AND (command = 'INSERT' OR pg_get_expr(polqual, polrelid) = 'true')
                        AND (command IN ('SELECT','DELETE') OR pg_get_expr(polwithcheck, polrelid) = 'true')) THEN
                        RAISE EXCEPTION 'Existing policy requires review: %.%', item."table", policy_name;
                    END IF;
                ELSE
                    predicate := CASE command WHEN 'INSERT' THEN 'WITH CHECK (true)'
                        WHEN 'UPDATE' THEN 'USING (true) WITH CHECK (true)' ELSE 'USING (true)' END;
                    EXECUTE format('CREATE POLICY %I ON public.%I FOR %s TO robotactic_app %s',
                        policy_name, item."table", command, predicate);
                END IF;
            END LOOP;
        END IF;
    END LOOP;
END
$policies$;

COMMIT;
