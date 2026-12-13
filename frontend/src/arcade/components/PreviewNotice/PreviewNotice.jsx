import ArcadeIcon from '../ArcadeIcon/ArcadeIcon';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import { useFeatureState, useNoIndex } from '../../../services/api/FeatureVisibility';
import './PreviewNotice.css';

/*
  On a game's own pages (opened by direct link): the small Private Preview notice (D-B) and, for any game not
  Public, a request to search engines not to index the page (D-C). Neither blocks or changes the game, and the
  notice is not shown for Public or Hidden games. Private Preview is not confidential: anyone with the link plays.
  `standalone` is for Hacker Mode, which opens over another page and is never marked noindex (T3).
*/
export function PreviewNoticeText() {
  const { t } = useLanguage();
  return (
    <p className="arc-preview-notice" role="note">
      <ArcadeIcon name="info" size={16} />
      <span>{t('معاينة — هذه اللعبة غير مدرجة في الموقع العام بعد.', 'Preview — this game is not listed on the public website yet.')}</span>
    </p>
  );
}

export default function PreviewNotice({ feature, noIndex = true, showNotice = true }) {
  const state = useFeatureState(feature);
  useNoIndex(Boolean(feature) && noIndex && state !== 'public');
  return showNotice && state === 'private_preview' ? <PreviewNoticeText /> : null;
}
