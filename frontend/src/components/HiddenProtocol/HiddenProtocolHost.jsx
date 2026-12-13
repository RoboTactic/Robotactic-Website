import { Suspense, lazy } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { HIDDEN_PROTOCOL_HASH } from './hiddenProtocolLink';

// The game is its own chunk: nothing of it is downloaded until someone finds the way in.
const HiddenProtocol = lazy(() => import('../../pages/HiddenProtocol/HiddenProtocol'));
const loadingStyle = { position: 'fixed', inset: 0, zIndex: 1000, background: '#050A0F' };

/*
  Opens ROBOTACTIC // HIDDEN PROTOCOL over the current page whenever the address carries its
  fragment, and closes it when the fragment goes (the game's exit button, or the browser's Back).
  The page underneath is never unmounted, so the visitor returns to it exactly as they left it.
*/
export default function HiddenProtocolHost() {
  const location = useLocation();
  const navigate = useNavigate();
  if (location.hash !== HIDDEN_PROTOCOL_HASH || location.pathname.toLowerCase().startsWith('/dashboard')) return null;
  const exit = () => {
    // Opened from the site: step back to where the visitor was. Opened by address: just drop the fragment.
    if (location.state?.fromSite) navigate(-1);
    else navigate({ pathname: location.pathname, search: location.search, hash: '' }, { replace: true });
  };
  return (
    <Suspense fallback={<div style={loadingStyle} role="status" aria-label="Loading" />}>
      <HiddenProtocol onExit={exit} />
    </Suspense>
  );
}
