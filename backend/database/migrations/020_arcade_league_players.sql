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
