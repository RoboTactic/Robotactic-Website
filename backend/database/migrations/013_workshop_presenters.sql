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
