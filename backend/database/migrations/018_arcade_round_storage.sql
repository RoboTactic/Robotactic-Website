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
