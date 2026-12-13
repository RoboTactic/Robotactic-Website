import { Link, useLocation } from 'react-router-dom';
import { useLanguage } from '../../services/api/publicContentLanguage';
import { HIDDEN_PROTOCOL_HASH } from './hiddenProtocolLink';
import { useFeatureVisibility } from '../../services/api/FeatureVisibility';
import './HiddenProtocolEntry.css';

/* The way in to the hidden game: a line of terminal text in the footer that does not look like
   the site's other links. It keeps the visitor on the page they are on and opens the game over it.
   The game is an Easter egg: its name is not shown or announced here, and it is in no menu or list.
   Shown only while Hacker Mode is Public (Private Preview, revision 5): its #hidden-protocol and /hidden-protocol
   links keep working in every state. */
export default function HiddenProtocolEntry() {
  const { pathname, search } = useLocation();
  const { t } = useLanguage();
  const { isListed } = useFeatureVisibility();
  if (!isListed('hidden-protocol')) return null;
  return (
    <Link className="hp-entry" to={{ pathname, search, hash: HIDDEN_PROTOCOL_HASH }} state={{ fromSite: true }}
      aria-label={t('مدخل سري', 'Secret entry')}>
      <span className="hp-entry__prompt" aria-hidden="true">&gt;_</span>
      <span className="hp-entry__text" aria-hidden="true">???</span>
    </Link>
  );
}
