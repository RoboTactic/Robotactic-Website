import { Suspense, lazy } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { HIDDEN_PROTOCOL_HASH } from './hiddenProtocolLink';
import { useFeatureState } from '../../services/api/FeatureVisibility';
import { useLanguage } from '../../services/api/publicContentLanguage';
import './HiddenProtocolPreview.css';

// The game is its own chunk: nothing of it is downloaded until someone finds the way in.
const HiddenProtocol = lazy(() => import('../../pages/HiddenProtocol/HiddenProtocol'));
const loadingStyle = { position: 'fixed', inset: 0, zIndex: 1000, background: '#050A0F' };

/*
  Opens ROBOTACTIC // HIDDEN PROTOCOL over the current page whenever the address carries its
  fragment, and closes it when the fragment goes (the game's exit button, or the browser's Back).
  The page underneath is never unmounted, so the visitor returns to it exactly as they left it.
*/
// Private Preview (D-B, T3): a small notice over the game while Hacker Mode is in Private Preview. It never takes
// a click, so it cannot get in the way of play; Hacker Mode opens for anyone with the link in every state.
function PreviewBadge() {
  const state = useFeatureState('hidden-protocol');
  const { t } = useLanguage();
  if (state !== 'private_preview') return null;
  // On <body>, like the game itself, so it shows over it.
  return createPortal(<p className="hp-preview-badge" role="note">{t('معاينة — هذه اللعبة غير مدرجة في الموقع العام بعد.', 'Preview — this game is not listed on the public website yet.')}</p>, document.body);
}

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
      <PreviewBadge />
    </Suspense>
  );
}
