-- REVIEWED PROPOSAL (D20). Run manually as the database administrator BEFORE migration 013,
-- and only on a database where that step has been approved (approved so far: the local playtest database).
-- Creates the non-login owner of the Face Lab objects and the `arcade` schema it owns.
-- No password, no data, no runtime grants. An existing role or schema makes the script fail.
BEGIN;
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

COMMIT;
