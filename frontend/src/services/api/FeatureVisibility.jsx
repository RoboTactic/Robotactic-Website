import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { apiRequest } from './client';

/*
  Which games (and Hacker Mode) the public website LISTS (Private Preview, revision 5). Discovery only: the World
  Map, the Arcade home text, the leaderboard chooser and the footer entry ask isListed(); no route, game file or
  direct URL ever depends on it.
  - The list comes from GET /api/public/feature-visibility (Public features only), never from a browser cache.
  - Until it loads, and whenever it cannot load, nothing is listed (D-D): the website never shows all six by
    mistake. A failed refresh drops the last list rather than keep a stale one.
  - It reloads on navigation, window focus and tab visibility, and every 30 s while the page stays open; the
    lists render as soon as a request succeeds, with no page reload.
*/
const FeatureVisibilityContext = createContext({ status: 'loading', isListed: () => false });

export function FeatureVisibilityProvider({ children }) {
  const [state, setState] = useState({ status: 'loading', listed: new Set() });
  const active = useRef(false);
  const pending = useRef(null);
  const lastSuccess = useRef(-Infinity);
  const { pathname } = useLocation();

  const reload = useCallback(({ force = false } = {}) => {
    if (pending.current) return pending.current;
    if (!force && Date.now() - lastSuccess.current < 5_000) return Promise.resolve();
    const promise = apiRequest('/public/feature-visibility', { cache: 'no-store' })
      .then((data) => {
        if (!active.current) return;
        const keys = Array.isArray(data?.public) ? data.public.filter((key) => typeof key === 'string') : null;
        if (!keys) throw new Error('invalid');
        lastSuccess.current = Date.now();
        setState({ status: 'ready', listed: new Set(keys) });
      })
      .catch(() => {
        if (!active.current) return;
        lastSuccess.current = -Infinity;
        setState({ status: 'failed', listed: new Set() });
      })
      .finally(() => { pending.current = null; });
    pending.current = promise;
    return promise;
  }, []);

  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => { reload(); }, [pathname, reload]);
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') reload(); };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    const timer = window.setInterval(refresh, 30_000);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [reload]);

  const value = useMemo(() => ({
    status: state.status,
    isListed: (key) => state.listed.has(key),
    reload: () => reload({ force: true }),
  }), [state, reload]);
  return <FeatureVisibilityContext.Provider value={value}>{children}</FeatureVisibilityContext.Provider>;
}

export const useFeatureVisibility = () => useContext(FeatureVisibilityContext);

/*
  One feature's own state, for its page (decisions D-B, D-C; technical answers T1, T2): `private_preview` shows the
  small notice, any state but `public` asks search engines not to index. Unknown (not loaded or failed): no
  notice, noindex. The page itself always works.
*/
export function useFeatureState(feature) {
  const [state, setState] = useState(null);
  useEffect(() => {
    if (!feature) { setState(null); return undefined; }
    let current = true;
    setState(null);
    apiRequest(`/public/feature-visibility/${encodeURIComponent(feature)}`, { cache: 'no-store' })
      .then((data) => { if (current) setState(typeof data?.state === 'string' ? data.state : 'unknown'); }, () => { if (current) setState('unknown'); });
    return () => { current = false; };
  }, [feature]);
  return state;
}

// While mounted, asks search engines not to index the page: discovery only, never access control (D-C).
export function useNoIndex(enabled) {
  useEffect(() => {
    if (!enabled) return undefined;
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex';
    meta.dataset.featureVisibility = 'true';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, [enabled]);
}
