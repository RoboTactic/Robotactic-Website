import { Link } from 'react-router-dom';
import Icon from '../Icon/Icon';
import { recognitionText } from '../../data/recognition';
import { useApiData } from '../../services/api/useApiData';
import { useLanguage } from '../../services/api/publicContentLanguage';
import '../../pages/Recognition/Recognition.css';

// A link to the Stars of the Month page. It appears only while a period is published, so it
// never leads to an empty page.
export default function RecognitionLink({ className = '' }) {
  const { language, t } = useLanguage();
  const { data } = useApiData('recognition');
  if (!data?.current) return null;
  return (
    <Link className={`recognition-link ${className}`.trim()} to="/recognition">
      <Icon name="crown" size={20} className="recognition-link__crown" />
      <span>{t(['نجوم الشهر', 'Stars of the Month'])}</span>
      <span className="recognition-link__period">{recognitionText(data.current, 'label', language)}</span>
      <Icon name="chevronLeft" size={18} className="recognition-link__arrow" />
    </Link>
  );
}
