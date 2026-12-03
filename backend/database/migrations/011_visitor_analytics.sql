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
