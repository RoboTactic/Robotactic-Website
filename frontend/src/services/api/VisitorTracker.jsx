import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { analyticsPage, recordVisit, visitSource } from './visitorAnalytics';
import { useSectionVisibility } from './SectionVisibility';

export function useShareablePage() {
  const { pathname } = useLocation();
  const { isPathVisible } = useSectionVisibility();
  const page = analyticsPage(pathname);
  return page && isPathVisible(page) ? page : null;
}

export default function VisitorTracker() {
  const { pathname, search } = useLocation();
  const page = useShareablePage();
  const canonical = analyticsPage(pathname);
  const navigation = useRef({ first: true, page: undefined, source: null });

  useEffect(() => {
    if (navigation.current.page === canonical) return;
    const referrer = navigation.current.first ? document.referrer : '';
    navigation.current = { first: false, page: canonical, source: visitSource(search, referrer, window.location.origin) };
  }, [canonical, search]);

  useEffect(() => {
    if (!page) return;
    const source = navigation.current.source;
    let timer;
    let cancelled = false;
    let sent = false;
    let attempt = 0;
    const schedule = () => {
      clearTimeout(timer);
      if (sent || document.visibilityState !== 'visible') return;
      timer = setTimeout(() => {
        if (document.visibilityState !== 'visible') return;
        sent = true;
        const current = ++attempt;
        void recordVisit(page, source, () => cancelled || current !== attempt);
      }, 1000);
    };
    const restore = event => {
      if (!event.persisted) return;
      sent = false;
      attempt++;
      schedule();
    };
    document.addEventListener('visibilitychange', schedule);
    window.addEventListener('pageshow', restore);
    schedule();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', schedule);
      window.removeEventListener('pageshow', restore);
    };
  }, [page]);
  return null;
}
