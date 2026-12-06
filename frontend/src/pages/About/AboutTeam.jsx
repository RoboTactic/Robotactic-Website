import Button from '../../components/Button/Button';
import Icon from '../../components/Icon/Icon';
import RecognitionLink from '../../components/Recognition/RecognitionLink';
import SectionHeading from '../../components/SectionHeading/SectionHeading';
import { leadershipTiers, presentTeam } from '../../data/team';
import { useLanguage } from '../../services/api/publicContentLanguage';

/*
  The About page's "Team & Organizational Structure" section: the structure at a glance, not a
  second Team page. Executive leadership (data/team.js) as a small three-tier chart, then the
  department names (`data`: the same GET /api/public/team the Team page reads), then a link to /team, which
  stays the full chart with every committee and member. If the departments cannot be loaded the
  leadership and the link still show; the Team page carries the retry.
*/
export default function AboutTeam({ data }) {
  const { t } = useLanguage();
  const departments = presentTeam(data);
  return (
    <section id="team" className="container about-section about-team" aria-labelledby="about-team-title">
      <SectionHeading overline="TEAM" id="about-team-title"
        title={t('الفريق والهيكل التنظيمي', 'Team & Organizational Structure')}
        description={t('إدارة واحدة وأقسام مترابطة، تعمل معًا لتصنع تجربة RoboTactic.', 'One leadership team and connected departments, working together to bring RoboTactic to life.')} />
      <div className="about-org">
        <ol className="about-org__tiers" aria-label={t('الإدارة', 'Leadership')}>
          {leadershipTiers.map((tier) => (
            <li key={tier.key} className={`about-org__tier about-org__tier--${tier.key}`}>
              <ul className="about-org__members">
                {tier.members.map((member) => (
                  <li key={member.name[1]} className="about-org__person">
                    <span className="about-org__role">{t(member.role)}</span>
                    <span className="about-org__name">{t(member.name)}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
        {departments.length > 0 && (
          <div className="about-org__departments">
            <h3 className="about-org__label">{t('الأقسام', 'Departments')}</h3>
            <ul className="about-org__chips">
              {departments.map((dept) => (
                <li key={dept.key}><Icon name={dept.icon} size={18} /><span>{t(dept.name)}</span></li>
              ))}
            </ul>
          </div>
        )}
        <div className="about-org__actions">
          <Button to="/team" variant="secondary" size="medium">{t('عرض الفريق كاملًا', 'View the full team')}</Button>
          <RecognitionLink />
        </div>
      </div>
    </section>
  );
}
