import ArcadeIcon from '../ArcadeIcon/ArcadeIcon';
import { useArcade } from '../../state/useArcade';
import { useLanguage } from '../../../services/api/publicContentLanguage';

/* Tells the visitor when progress is not being saved, or when saved progress had to be discarded. */
export default function PersistenceNotice() {
  const { t } = useLanguage();
  const { persistent, recovered } = useArcade();
  if (persistent && !recovered) return null;
  return (
    <div className="arc-notice" role="status">
      <ArcadeIcon name="info" size={18} />
      <p>
        {!persistent
          ? t('لا يستطيع هذا المتصفح حفظ تقدّمك الآن، لذا تبقى نجومك حتى تغادر الصفحة فقط.', 'This browser can’t save your progress right now, so your stars last only until you leave the page.')
          : t('تعذّرت قراءة تقدّمك المحفوظ، فبدأت الألعاب من جديد.', 'Your saved progress couldn’t be read, so the Arcade started fresh.')}
      </p>
    </div>
  );
}
