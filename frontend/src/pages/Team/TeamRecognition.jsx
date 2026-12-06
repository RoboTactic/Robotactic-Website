import Button from '../../components/Button/Button';
import Icon from '../../components/Icon/Icon';
import { membersLabel, recognitionText } from '../../data/recognition';
import { useLanguage } from '../../services/api/publicContentLanguage';

/*
  The Team page's entry to Stars of the Month (/recognition), which stays a page of its own.
  It names the published period, its Department of the Month and how many members were recognized,
  and links to the page; the names themselves are shown there, not here.
  `current` is the latest published period from GET /api/public/recognition. Until one is
  published this section is not rendered, so it never leads to an empty page.
*/
export default function TeamRecognition({ current }) {
  const { language, t } = useLanguage();
  if (!current) return null;
  const department = recognitionText(current.featured_department, 'name', language);
  const facts = [
    { key: 'period', label: ['الفترة الحالية', 'Current period'], value: recognitionText(current, 'label', language) },
    department && { key: 'department', label: ['قسم الشهر', 'Department of the Month'], value: department },
    current.member_count > 0 && { key: 'members', label: ['المكرَّمون', 'Recognized'], value: membersLabel(current.member_count, language) },
  ].filter(Boolean);
  return (
    <section id="team-recognition" className="container team-section team-section--recognition" aria-labelledby="team-recognition-title">
      <div className="team-stars">
        <div className="team-stars__intro">
          <span className="team-stars__crest" aria-hidden="true"><Icon name="crown" size={28} /></span>
          <div className="team-stars__copy">
            <p className="team-stars__overline">{t(['تكريم الفريق', 'Team Recognition'])}</p>
            <h2 id="team-recognition-title" className="t-h2">{t(['نجوم الشهر', 'Stars of the Month'])}</h2>
            <p className="t-body">{t([
              'في كل فترة نكرّم أعضاء متميزين من كل قسم، ونختار قسم الشهر.',
              'Each period we recognize outstanding members from every department and name a Department of the Month.',
            ])}</p>
          </div>
        </div>
        <dl className="team-stars__facts">
          {facts.map((fact) => (
            <div key={fact.key} className={`team-stars__fact team-stars__fact--${fact.key}`}><dt>{t(fact.label)}</dt><dd>{fact.value}</dd></div>
          ))}
        </dl>
        <Button to="/recognition" size="medium" className="team-stars__action">{t(['عرض نجوم الشهر', 'View Stars of the Month'])}</Button>
      </div>
    </section>
  );
}
