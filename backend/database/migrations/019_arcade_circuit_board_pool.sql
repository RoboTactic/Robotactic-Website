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
