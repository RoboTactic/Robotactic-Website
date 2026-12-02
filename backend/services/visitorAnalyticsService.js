const { createHmac } = require("node:crypto");
const { pages, campaign } = require("../../shared/visitorAnalytics.json");
const { HALF_HOUR } = require("../config/visitorAnalytics");
const repository = require("../database/visitorAnalyticsRepository");
const { httpError } = require("../utils/httpError");

const SOURCES = ["tracked", "search", "referral", "direct"];
const DEVICES = ["mobile", "tablet", "desktop", "unknown"];
const BROWSERS = ["chrome", "safari", "edge", "firefox", "samsung", "opera", "other"];
const DAY = 86_400_000;
const BOT = /bot\b|crawler|spider|headless|lighthouse|pagespeed|prerender|preview|slurp|facebookexternalhit|curl\/|wget\/|python-requests|whatsapp/i;

function classifyAgent(agent) {
  if (!agent || BOT.test(agent)) return null;
  let browser = "other";
  if (/Edg(?:e|A|iOS)?\//i.test(agent)) browser = "edge";
  else if (/SamsungBrowser\//i.test(agent)) browser = "samsung";
  else if (/(?:Opera|OPR|OPiOS)\//i.test(agent)) browser = "opera";
  else if (/(?:Firefox|FxiOS)\//i.test(agent)) browser = "firefox";
  else if (/(?:Chrome|Chromium|CriOS)\//i.test(agent)) browser = "chrome";
  else if (/Version\/.*Safari\//i.test(agent)) browser = "safari";
  let device = "unknown";
  if (/iPad|Tablet|Kindle|Silk\/|PlayBook|Android(?!.*Mobile)|Macintosh.*Mobile/i.test(agent)) device = "tablet";
  else if (/Mobi|iPhone|iPod|Android/i.test(agent)) device = "mobile";
  else if (/Windows (?:NT|XP)|Macintosh|X11|CrOS|Linux/i.test(agent)) device = "desktop";
  return { device, browser };
}

function normalizeVisit(body, agent, secret) {
  const valid = body && typeof body === "object" && !Array.isArray(body)
    && Object.keys(body).every(key => ["page", "key", "referral", "campaign"].includes(key))
    && typeof body.page === "string" && Object.hasOwn(pages, body.page)
    && typeof body.key === "string" && /^[0-9a-f]{64}$/.test(body.key)
    && ["search", "referral", "direct"].includes(body.referral)
    && (body.campaign === undefined || body.campaign === campaign.utm_campaign);
  if (!valid) throw httpError(400, "Invalid visit data.");
  const dimensions = classifyAgent(agent);
  if (!dimensions) return null;
  // Re-key a page-specific value with an existing server secret and a separate purpose.
  const key = createHmac("sha256", secret).update(`analytics-page:${body.page}:${body.key}`).digest("hex");
  return { ...dimensions, page: body.page, key, source: body.campaign ? "tracked" : body.referral };
}

function validDate(value) {
  if (typeof value !== "string" || !/^[2-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

function parseRange(query) {
  const { range = "last28", start, end } = query;
  if (!["today", "last7", "last28", "all", "custom"].includes(range)
    || Object.keys(query).some(key => !["range", "start", "end"].includes(key))
    || (range !== "custom" && (start !== undefined || end !== undefined))) {
    throw httpError(400, "Invalid report range.");
  }
  if (range === "custom" && (!validDate(start) || !validDate(end) || end < start
      || Date.parse(end) - Date.parse(start) >= 3660 * DAY)) {
    throw httpError(400, "Choose a valid date range of up to 3660 days.");
  }
  return { range, start: start || null, end: end || null };
}

function change(current, previous) {
  if (previous === null) return { status: "insufficient" };
  if (current === previous) return { status: "same", difference: 0, percent: 0 };
  if (previous === 0) return { status: "new", difference: current, percent: null };
  return { status: current > previous ? "up" : "down",
    difference: current - previous, percent: (current - previous) / previous * 100 };
}

const zeros = keys => Object.fromEntries(keys.map(key => [key, 0]));
const iso = value => new Date(value).toISOString();
function coverage(start, end, available, closed, visits) {
  if (available === null || (visits === 0 && (available >= closed || end <= available || start >= closed))) {
    return "unavailable";
  }
  return start >= available && end <= closed ? "covered" : "partial";
}

function point(start, end, count, available, closed) {
  const state = coverage(start, end, available, closed, count);
  return { start: iso(start), end: iso(end), state, visits: state === "unavailable" ? null : count };
}

function highest(items) {
  return items.reduce((best, item) => item.visits > (best?.visits || 0) ? item : best, null);
}

function buildReport(row, { timezone }, range) {
  const firstVisit = row.started_at ? +new Date(row.started_at) : null;
  const available = firstVisit === null ? null : Math.max(firstVisit, +new Date(row.available_from));
  const closed = +new Date(row.current_end);
  const sources = zeros(SOURCES);
  const devices = zeros(DEVICES);
  const browsers = zeros(BROWSERS);
  const pagesByKey = new Map();
  const buckets = new Map();
  const dates = new Map();
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, visits: 0 }));
  for (const item of row.summaries) {
    const count = Number(item.visits);
    if (item.category === "time") {
      if (item.period_bucket) buckets.set(+new Date(item.period_bucket), count);
      dates.set(item.local_day, (dates.get(item.local_day) || 0) + count);
    } else if (item.category === "hour") hours[item.local_hour].visits = count;
    else if (item.category === "page") {
      if (!pagesByKey.has(item.page_key)) pagesByKey.set(item.page_key, {
        page: item.page_key, visits: 0, sources: zeros(SOURCES),
      });
      const entry = pagesByKey.get(item.page_key);
      entry.visits += count;
      entry.sources[item.source] += count;
      sources[item.source] += count;
    } else if (item.category === "device") devices[item.device] = count;
    else browsers[item.browser] = count;
  }

  const total = Object.values(sources).reduce((sum, count) => sum + count, 0);
  const daily = row.days.map(({ day, start, end }) => ({
    day, ...point(+new Date(start), +new Date(end), dates.get(day) || 0, available, closed),
  }));
  const granularity = daily.length <= 2 ? "hour" : daily.length <= 62 ? "day" : "week";
  let points = daily;
  if (granularity === "hour") {
    const groups = [];
    const sortedBuckets = [...buckets.entries()].sort(([a], [b]) => a - b);
    let bucketIndex = 0;
    for (const interval of row.intervals) {
      const start = +new Date(interval.start);
      const hour = interval.local_time.slice(0, 2);
      const previous = groups.at(-1);
      let count = 0;
      while (bucketIndex < sortedBuckets.length && sortedBuckets[bucketIndex][0] < start + HALF_HOUR) {
        const [bucket, visits] = sortedBuckets[bucketIndex++];
        if (bucket >= start) count += visits;
      }
      if (previous?.day === interval.local_day && previous.hour === hour && previous.time < interval.local_time) {
        previous.end = start + HALF_HOUR;
        previous.count += count;
      } else groups.push({ day: interval.local_day, hour, time: interval.local_time, start,
        end: start + HALF_HOUR, count });
    }
    points = groups.map(({ start, end, count }) => point(start, end, count, available, closed));
  } else if (granularity === "week") {
    const groups = [];
    for (const day of daily) {
      if (!groups.length || new Date(day.day).getUTCDay() === 1) {
        groups.push({ start: +new Date(day.start), end: +new Date(day.end), count: day.visits || 0 });
      } else {
        const week = groups.at(-1);
        week.end = +new Date(day.end);
        week.count += day.visits || 0;
      }
    }
    points = groups.map(({ start, end, count }) => point(start, end, count, available, closed));
  }
  const metrics = { total, tracked: sources.tracked, search: sources.search };
  return {
    timezone, range, firstDay: row.first_day, lastDay: row.last_day, today: row.today,
    hasStarted: firstVisit !== null,
    through: iso(closed), previous: range === "all" ? null : {
      start: iso(row.previous_start), end: iso(row.previous_end), comparable: row.comparable,
    },
    metrics: Object.fromEntries(Object.entries(metrics).map(([key, visits]) => [key, {
      visits, change: change(visits, row.comparable ? Number(row.previous[key]) : null),
    }])),
    series: { granularity, points, peak: highest(points) },
    hourly: { points: hours, peak: highest(hours) }, daily,
    sources, devices, browsers,
    pages: [...pagesByKey.values()].sort((a, b) => b.visits - a.visits || a.page.localeCompare(b.page)),
  };
}

async function report(pool, query, config) {
  const selection = parseRange(query);
  const row = await repository.read(pool, selection, config);
  if (selection.end && selection.end > row.today) throw httpError(400, "The range cannot extend past today.");
  return buildReport(row, config, selection.range);
}

module.exports = { normalizeVisit, report, buildReport, parseRange, change, classifyAgent };
