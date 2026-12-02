const { pages } = require("../../shared/visitorAnalytics.json");

// Shift the epoch grid by the local offset so half-hour buckets stay aligned even
// in zones whose offsets are not multiples of 30 minutes.
const halfHour = (time, zone) => `to_timestamp(
  floor((extract(epoch FROM ${time}) + extract(epoch FROM ((${time} AT TIME ZONE ${zone}) -
    (${time} AT TIME ZONE 'UTC')))) / 1800) * 1800 -
    extract(epoch FROM ((${time} AT TIME ZONE ${zone}) - (${time} AT TIME ZONE 'UTC')))
)`;

async function record(pool, { page, key, source, device, browser }, timezone) {
  const result = await pool.query(`
    WITH accepted AS (
      INSERT INTO public.analytics_dedup AS existing (page_key, page_browser_key, last_counted_at)
      SELECT $1, $2, statement_timestamp()
      WHERE CASE WHEN $7::text IS NULL THEN true ELSE EXISTS (
        SELECT 1 FROM public.public_section_visibility WHERE section_key = $7 AND is_visible
      ) END
      ON CONFLICT (page_key, page_browser_key) DO UPDATE
        SET last_counted_at = EXCLUDED.last_counted_at
        WHERE existing.last_counted_at <= EXCLUDED.last_counted_at - INTERVAL '30 minutes'
      RETURNING last_counted_at
    ), bucket AS (
      SELECT last_counted_at, ${halfHour("last_counted_at", "$6")} AS bucket_start FROM accepted
    ), initialize AS (
      UPDATE public.analytics_coverage
      SET started_at = bucket.last_counted_at, started_bucket = bucket.bucket_start
      FROM bucket WHERE singleton AND (started_at IS NULL OR started_at > bucket.last_counted_at)
    )
    INSERT INTO public.analytics_visits AS counter (bucket_start, page_key, source, device, browser, visits)
    SELECT bucket_start, $1, $3, $4, $5, 1 FROM bucket
    ON CONFLICT (bucket_start, page_key, source, device, browser) DO UPDATE
      SET visits = counter.visits + EXCLUDED.visits
  `, [page, key, source, device, browser, timezone, pages[page]]);
  return result.rowCount === 1;
}

async function read(pool, { range, start, end }, { timezone, aggregateDays }) {
  const { rows } = await pool.query(`
    WITH settings AS (
      SELECT $1::text AS zone, $2::text AS preset, statement_timestamp() AS now,
        started_at, started_bucket, pruned_through
      FROM public.analytics_coverage WHERE singleton
    ), clock AS (
      SELECT *, (now AT TIME ZONE zone)::date AS today,
        ${halfHour("now", "zone")} AS cutoff,
        ${halfHour("(now - make_interval(hours => $5::int * 24))", "zone")} AS retention_floor
      FROM settings
    ), calendar AS (
      SELECT *, GREATEST(started_bucket, retention_floor, pruned_through) AS available_from,
        CASE preset
          WHEN 'today' THEN today WHEN 'last7' THEN today - 6 WHEN 'last28' THEN today - 27
          WHEN 'all' THEN COALESCE((GREATEST(started_bucket, retention_floor, pruned_through) AT TIME ZONE zone)::date, today)
          ELSE $3::date
        END AS first_day,
        CASE WHEN preset = 'custom' THEN $4::date ELSE today END AS last_day
      FROM clock
    ), bounds AS (
      SELECT *,
        first_day::timestamp AT TIME ZONE zone AS current_start,
        LEAST((last_day + 1)::timestamp AT TIME ZONE zone, cutoff) AS current_end,
        (first_day - (last_day - first_day + 1))::timestamp AT TIME ZONE zone AS previous_start,
        (CASE WHEN today BETWEEN first_day AND last_day
          THEN (cutoff AT TIME ZONE zone) - make_interval(days => last_day - first_day + 1)
          ELSE first_day::timestamp END) AT TIME ZONE zone AS previous_end
      FROM calendar
    ), current_visits AS (
      SELECT CASE WHEN last_day - first_day < 2 THEN bucket_start END AS period_bucket,
        (bucket_start AT TIME ZONE zone)::date AS local_day,
        extract(hour FROM bucket_start AT TIME ZONE zone)::int AS local_hour,
        page_key, source, device, browser, visits
      FROM public.analytics_visits, bounds
      WHERE bucket_start >= GREATEST(current_start, available_from) AND bucket_start < current_end
    ), summaries AS (
      SELECT
        CASE WHEN GROUPING(local_day) = 0 THEN 'time' WHEN GROUPING(local_hour) = 0 THEN 'hour'
          WHEN GROUPING(page_key) = 0 THEN 'page' WHEN GROUPING(device) = 0 THEN 'device' ELSE 'browser' END AS category,
        period_bucket, local_day::text, local_hour, page_key, source, device, browser, SUM(visits)::bigint AS visits
      FROM current_visits GROUP BY GROUPING SETS ((period_bucket, local_day), (local_hour), (page_key, source), (device), (browser))
    ), previous AS (
      SELECT COALESCE(SUM(visits), 0)::bigint AS total,
        COALESCE(SUM(visits) FILTER (WHERE source = 'tracked'), 0)::bigint AS tracked,
        COALESCE(SUM(visits) FILTER (WHERE source = 'search'), 0)::bigint AS search
      FROM public.analytics_visits, bounds
      WHERE preset <> 'all' AND started_at IS NOT NULL
        AND previous_start >= GREATEST(started_at, available_from) AND previous_end > previous_start
        AND bucket_start >= previous_start AND bucket_start < previous_end
    ), intervals AS (
      SELECT point AS start, (point AT TIME ZONE zone)::date::text AS local_day,
        to_char(point AT TIME ZONE zone, 'HH24:MI') AS local_time
      FROM bounds CROSS JOIN LATERAL generate_series(
        current_start, ((last_day + 1)::timestamp AT TIME ZONE zone) - interval '30 minutes', interval '30 minutes'
      ) AS point
      WHERE last_day - first_day < 2
    ), days AS (
      SELECT (first_day + i)::text AS day, (first_day + i)::timestamp AT TIME ZONE zone AS start,
        (first_day + i + 1)::timestamp AT TIME ZONE zone AS end
      FROM bounds CROSS JOIN LATERAL generate_series(0, last_day - first_day) AS i
    )
    SELECT first_day::text, last_day::text, today::text, current_start, current_end, previous_start, previous_end,
      started_at, started_bucket, available_from, cutoff,
      (preset <> 'all' AND started_at IS NOT NULL AND previous_start >= GREATEST(started_at, available_from)
        AND previous_end > previous_start AND previous_end <= cutoff) AS comparable,
      (SELECT to_jsonb(previous) FROM previous) AS previous,
      COALESCE((SELECT jsonb_agg(to_jsonb(summaries)) FROM summaries), '[]'::jsonb) AS summaries,
      COALESCE((SELECT jsonb_agg(to_jsonb(intervals) ORDER BY start) FROM intervals), '[]'::jsonb) AS intervals,
      (SELECT jsonb_agg(to_jsonb(days) ORDER BY day) FROM days) AS days
    FROM bounds
  `, [timezone, range, start, end, aggregateDays]);
  return rows[0];
}

async function cleanup(pool, { timezone, dedupDays, aggregateDays }) {
  const batchSize = 2000;
  for (let batch = 0; batch < 8; batch++) {
    const { rows: [result] } = await pool.query(`
      WITH cutoff AS (
        SELECT ${halfHour("(statement_timestamp() - make_interval(hours => $3::int * 24))", "$4")} AS visits_before
      ), old_keys AS (
        SELECT page_key, page_browser_key FROM public.analytics_dedup
        WHERE last_counted_at < statement_timestamp() - make_interval(hours => $2::int * 24)
        ORDER BY last_counted_at LIMIT $1 FOR UPDATE SKIP LOCKED
      ), keys_deleted AS (
        DELETE FROM public.analytics_dedup USING old_keys
        WHERE analytics_dedup.page_key = old_keys.page_key AND analytics_dedup.page_browser_key = old_keys.page_browser_key
        RETURNING 1
      ), old_counters AS (
        SELECT bucket_start, page_key, source, device, browser FROM public.analytics_visits, cutoff
        WHERE bucket_start < visits_before ORDER BY bucket_start LIMIT $1 FOR UPDATE SKIP LOCKED
      ), counters_deleted AS (
        DELETE FROM public.analytics_visits USING old_counters
        WHERE (analytics_visits.bucket_start, analytics_visits.page_key, analytics_visits.source,
          analytics_visits.device, analytics_visits.browser)
          = (old_counters.bucket_start, old_counters.page_key, old_counters.source, old_counters.device, old_counters.browser)
        RETURNING 1
      ), watermark AS (
        UPDATE public.analytics_coverage SET pruned_through = cutoff.visits_before FROM cutoff
        WHERE singleton AND (pruned_through IS NULL OR pruned_through < cutoff.visits_before)
      )
      SELECT (SELECT COUNT(*)::int FROM keys_deleted) AS keys, (SELECT COUNT(*)::int FROM counters_deleted) AS counters
    `, [batchSize, dedupDays, aggregateDays, timezone]);
    if (result.keys < batchSize && result.counters < batchSize) break;
  }
}

module.exports = { record, read, cleanup };
