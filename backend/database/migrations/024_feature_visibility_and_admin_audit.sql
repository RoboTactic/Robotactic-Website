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
