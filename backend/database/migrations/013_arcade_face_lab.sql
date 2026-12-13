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
