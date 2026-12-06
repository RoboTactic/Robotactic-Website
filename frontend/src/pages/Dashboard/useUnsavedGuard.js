import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

/*
  Warns before pending edits are lost. While `dirty` is true:
  - reloading, closing the tab or typing another address shows the browser's own leave prompt;
  - following a link inside the site (the sidebar, "back to the list", the logo…) is held and
    reported as `pending`, for the page to ask "stay or leave?" in its own dialog;
  - the browser's Back/Forward buttons are held the same way: the address is put back first, then
    the page asks.
  `stay()` drops the held navigation; `leave()` carries it out. Navigation the page starts itself
  (after saving or deleting) is not held. Signing out is a button, not a navigation, and is not
  covered. The app uses BrowserRouter, which has no built-in blocker, hence this hook.
*/

/*
  Back/Forward can only be held by a listener that runs before the router's own, and listeners on
  window run in the order they were added. This one is added when the module is first imported,
  which is before the app renders and the router starts listening; it does nothing unless an editor
  with pending edits has registered itself in `heldBy`. (If the dashboard were ever loaded lazily,
  this would be added after the router's listener and Back would no longer be held.)
*/
let heldBy = null;
const onHistoryMove = (event) => heldBy?.(event);
if (typeof window !== 'undefined') {
  window.addEventListener('popstate', onHistoryMove, true);
  if (import.meta.hot) import.meta.hot.dispose(() => window.removeEventListener('popstate', onHistoryMove, true));
}

export function useUnsavedGuard(dirty) {
  const navigate = useNavigate();
  const [pending, setPending] = useState(null); // { to } for a link, { delta } for Back/Forward
  const leaving = useRef(false);

  useEffect(() => {
    if (!dirty) return undefined;
    leaving.current = false;
    const historyIndex = () => window.history.state?.idx; // kept by React Router on every entry
    let index = historyIndex();
    let restoring = false;

    const onBeforeUnload = (event) => { if (leaving.current) return; event.preventDefault(); event.returnValue = ''; };
    const onClick = (event) => {
      if (leaving.current || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) return; // leaving the site: the browser's prompt covers it
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      event.preventDefault();
      event.stopPropagation();
      setPending({ to: url.pathname + url.search + url.hash });
    };
    // Called by the module's listener above, ahead of the router, so the move can be held.
    const onPopState = (event) => {
      if (leaving.current) return;
      event.stopImmediatePropagation();
      if (restoring) { restoring = false; return; } // our own step back to the editor
      const now = historyIndex();
      const delta = Number.isInteger(now) && Number.isInteger(index) ? now - index : -1;
      if (delta === 0) return;
      restoring = true;
      window.history.go(-delta);
      setPending({ delta });
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    heldBy = onPopState;
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
      if (heldBy === onPopState) heldBy = null;
    };
  }, [dirty]);

  // Nothing is pending any more once the edits are saved.
  useEffect(() => { if (!dirty) setPending(null); }, [dirty]);

  const stay = useCallback(() => setPending(null), []);
  const leave = useCallback(() => {
    const held = pending;
    if (!held) return;
    leaving.current = true;
    setPending(null);
    if (held.to) navigate(held.to); else window.history.go(held.delta);
  }, [pending, navigate]);

  return { pending, stay, leave };
}
