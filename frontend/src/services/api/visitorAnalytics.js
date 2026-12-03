import definition from '../../../../shared/visitorAnalytics.json' with { type: 'json' };
import { apiBaseUrl } from './client.js';

const storageKey = 'robotactic-visitor-id';

export function analyticsPage(pathname) {
  const page = pathname.toLowerCase().replace(/\/+$/, '') || '/';
  return Object.hasOwn(definition.pages, page) ? page : null;
}

export function trackedShareLink(origin, page) {
  const url = new URL(page, origin);
  for (const [key, value] of Object.entries(definition.campaign)) url.searchParams.set(key, value);
  return url.href;
}

const searchHosts = /^(?:google\.(?:com|[a-z]{2}|(?:co|com)\.[a-z]{2})|(?:m\.)?bing\.com|(?:[a-z]{2}\.)?search\.yahoo\.com|duckduckgo\.com|(?:m\.)?baidu\.com|yandex\.(?:com|ru)|ecosia\.org|search\.brave\.com|qwant\.com|startpage\.com|search\.naver\.com)$/i;
export function visitSource(search, referrer, origin) {
  const params = new URLSearchParams(search);
  if (Object.entries(definition.campaign).every(([name, value]) =>
    params.getAll(name).length === 1 && params.get(name) === value)) {
    return { campaign: definition.campaign.utm_campaign, referral: 'direct' };
  }
  if (referrer) {
    try {
      const { protocol, hostname } = new URL(referrer);
      const host = hostname.replace(/^www\./, '');
      if (['http:', 'https:'].includes(protocol) && host !== new URL(origin).hostname.replace(/^www\./, '')) {
        return { referral: searchHosts.test(host) ? 'search' : 'referral' };
      }
    } catch { /* A missing or invalid referrer is direct or unknown. */ }
  }
  return { referral: 'direct' };
}

async function pageKey(page) {
  function browserId() {
    const saved = localStorage.getItem(storageKey);
    if (saved && /^[0-9a-f-]{36}$/.test(saved)) return saved;
    const id = crypto.randomUUID();
    localStorage.setItem(storageKey, id);
    return id;
  }
  // Serialize creation across tabs where Web Locks are available.
  const id = navigator.locks ? await navigator.locks.request(storageKey, browserId) : browserId();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`robotactic:${page}:${id}`));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function recordVisit(page, source, cancelled) {
  try {
    const key = await pageKey(page);
    if (cancelled()) return;
    await fetch(`${apiBaseUrl}/public/analytics/visits`, {
      method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', keepalive: true,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ page, key, ...source }),
    });
  } catch { /* Tracking must never interfere with the public page. */ }
}
