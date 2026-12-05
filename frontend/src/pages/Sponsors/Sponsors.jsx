import { useId, useMemo, useRef } from 'react';
import ApiState from '../../components/ApiState/ApiState';
import Button from '../../components/Button/Button';
import ComingSoon from '../../components/ComingSoon/ComingSoon';
import Icon from '../../components/Icon/Icon';
import { CommunityNode, ShowcaseCard, StrategicFeature, SupportRow } from '../../components/SponsorCard/SponsorCard';
import { useApiData } from '../../services/api/useApiData';
import { useLanguage } from '../../services/api/publicContentLanguage';
import { groupSponsors } from '../../data/sponsors';
import { contact } from '../../data/site';
import EcosystemBoard from './EcosystemBoard';
import SponsorsCircuit from './SponsorsCircuit';
import './Sponsors.css';

/*
  Sponsors & Success Partners (/sponsors). Everything below the hero comes from
  GET /api/public/sponsors (published records only), managed by Super Admin in the dashboard.
  Each kind of partnership has its own presentation (strategic editorial split, main showcase,
  a tier ladder from platinum to bronze, the community network, the supporting directory); a
  section appears only when it has published records, and with none at all an editorial
  "partnership opportunities" state replaces them. Fictional demo records are announced once, in the
  notice above the list (their cards show name, category and tier only), so they are never read as
  real partners.
*/

const TIERS = { platinum: 4, gold: 3, silver: 2, bronze: 1 }; // rank: bars on the tier medal
const TIER_COLUMNS = { platinum: 2, gold: 3 }; // silver and bronze fill rows by width

const JOIN_PATHS = [
  { icon: 'competition', title: ['المسابقات', 'Competitions'], text: ['ادعم تحديات الروبوتات التي تتنافس فيها الفرق على أرض الحدث.', 'Back the robotics challenges teams compete in at the event.'] },
  { icon: 'workshop', title: ['الورش', 'Workshops'], text: ['مكّن جلسات عملية تبني المهارات وتفتح الطريق للمبتدئين.', 'Enable hands-on sessions that build skills and open the door to beginners.'] },
  { icon: 'users', title: ['المجتمع', 'Community'], text: ['اصنع أثرًا مستدامًا في مجتمع الروبوتات والابتكار.', 'Create lasting impact in the robotics and innovation community.'] },
];

const recordsOf = (section) => section.groups.flatMap((group) => group.records);

function sponsorCount(n, language) {
  if (language === 'en') return `${n} ${n === 1 ? 'sponsor' : 'sponsors'}`;
  if (n === 1) return 'راعٍ واحد';
  if (n === 2) return 'راعيان';
  return n <= 10 ? `${n} رعاة` : `${n} راعيًا`;
}

// Tier medal: a hexagon in the tier's metal with one bar per rank (platinum four … bronze one).
function TierMedal({ tier }) {
  const id = useId().replace(/:/g, '');
  const rank = TIERS[tier];
  return (
    <svg className="sponsors-medal" viewBox="0 0 56 56" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}-metal`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" className="sponsors-medal__stop-a" /><stop offset=".5" className="sponsors-medal__stop-b" /><stop offset="1" className="sponsors-medal__stop-a" />
        </linearGradient>
      </defs>
      <path d="M28 3 50 15.5v25L28 53 6 40.5v-25Z" className="sponsors-medal__body" />
      <path d="M28 3 50 15.5v25L28 53 6 40.5v-25Z" fill="none" stroke={`url(#${id}-metal)`} strokeWidth="2" />
      {Array.from({ length: rank }, (_, i) => (
        <rect key={i} x="18" y={23.5 + 3 * rank - i * 6} width="20" height="3" rx="1.5" fill={`url(#${id}-metal)`} />
      ))}
    </svg>
  );
}

function SectionHead({ index, section, titleId, t }) {
  return (
    <header className="sponsors-head">
      <p className="sponsors-head__eyebrow">
        <span className="sponsors-head__index" lang="en">{String(index).padStart(2, '0')}</span>
        <i aria-hidden="true" />
        <span lang="en">{section.overline}</span>
      </p>
      <h2 id={titleId} className="sponsors-head__title">{t(...section.title)}</h2>
      <p className="sponsors-head__intro">{t(...section.intro)}</p>
    </header>
  );
}

function SectionBody({ section, language, t }) {
  const records = recordsOf(section);
  if (section.id === 'strategic') {
    return (
      <ol className="sponsors-strategic" role="list">
        {records.map((record, i) => (
          <li key={record.id} className="partner-cq" data-reveal><StrategicFeature record={record} language={language} index={i + 1} /></li>
        ))}
      </ol>
    );
  }
  if (section.id === 'main') {
    return (
      <ul className="sponsors-showcase" role="list" style={{ '--cols': Math.min(records.length, 3) }}>
        {records.map((record) => (
          <li key={record.id} className={`partner-cq${records.length === 1 ? ' is-solo' : record.is_featured && records.length > 2 ? ' is-wide' : ''}`} data-reveal>
            <ShowcaseCard record={record} language={language} tone="main" />
          </li>
        ))}
      </ul>
    );
  }
  if (section.id === 'tiers') {
    return (
      <div className="sponsors-ladder">
        {section.groups.map(({ category, records: list }) => (
          <div key={category.key} className={`sponsors-tier sponsors-tier--${category.tier}`} data-reveal>
            <header className="sponsors-tier__rail">
              <TierMedal tier={category.tier} />
              <div>
                <h3 className="sponsors-tier__title">{t(...category.plural)}</h3>
                <p className="sponsors-tier__count">{sponsorCount(list.length, language)}</p>
              </div>
            </header>
            <ul className={`sponsors-tier__grid sponsors-tier__grid--${category.tier}`} role="list"
              style={TIER_COLUMNS[category.tier] ? { '--cols': Math.min(list.length, TIER_COLUMNS[category.tier]) } : undefined}>
              {list.map((record) => (
                <li key={record.id} className="partner-cq"><ShowcaseCard record={record} language={language} tone={category.tier} headingLevel={4} /></li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    );
  }
  if (section.id === 'community') {
    return (
      <ul className="sponsors-network" role="list" style={{ '--cols': Math.min(records.length, 4), '--cols-md': Math.min(records.length, 2) }}>
        {records.map((record) => <li key={record.id} data-reveal><CommunityNode record={record} language={language} /></li>)}
      </ul>
    );
  }
  return (
    <ul className="sponsors-directory" role="list" style={{ '--cols': Math.min(records.length, 2) }}>
      {records.map((record) => <li key={record.id} data-reveal><SupportRow record={record} language={language} /></li>)}
    </ul>
  );
}

// The closing section's art: target arcs and a crosshair, quiet in a corner of the panel.
function JoinArt() {
  return (
    <svg className="sponsors-join__art" viewBox="0 0 400 400" aria-hidden="true" focusable="false">
      <circle cx="200" cy="200" r="190" className="sponsors-join__ring" />
      <circle cx="200" cy="200" r="132" className="sponsors-join__ring" strokeDasharray="3 9" />
      <path d="M200 68a132 132 0 0 1 132 132M200 332A132 132 0 0 1 68 200" className="sponsors-join__arc" />
      <path d="M200 150v28M200 222v28M150 200h28M222 200h28" className="sponsors-join__cross" />
      <circle cx="200" cy="200" r="7" className="sponsors-join__core" />
    </svg>
  );
}

export default function Sponsors() {
  const { data, loading, error, reload } = useApiData('sponsors');
  const { language, dir, t } = useLanguage();
  const rootRef = useRef(null);
  const sections = useMemo(() => groupSponsors(data), [data]);
  const countOf = (...ids) => sections.filter((section) => ids.includes(section.id)).reduce((sum, section) => sum + recordsOf(section).length, 0);
  const counts = { strategic: countOf('strategic'), sponsors: countOf('main', 'tiers'), community: countOf('community'), support: countOf('supporting') };
  const total = counts.strategic + counts.sponsors + counts.community + counts.support;
  const records = Array.isArray(data) ? data : [];
  const hasDemo = records.some((record) => record.is_demo);
  const empty = !loading && !error && Array.isArray(data) && total === 0;
  const email = contact.channels.find((channel) => channel.key === 'email');
  const mailto = email ? `${email.href}?subject=${encodeURIComponent(t('طلب شراكة مع RoboTactic', 'RoboTactic partnership enquiry'))}` : null;
  const format = new Intl.NumberFormat(language === 'en' ? 'en-US' : 'ar-SA-u-nu-latn');
  const signature = sections.map((section) => `${section.id}:${recordsOf(section).map((record) => record.id).join('.')}`).join('|');
  const brand = <bdi lang="en" className="sponsors-latin">RoboTactic</bdi>;

  return (
    <div ref={rootRef} className="sponsors-page" dir={dir}>
      <SponsorsCircuit rootRef={rootRef} signature={signature} />

      <header className="sponsors-hero">
        <div className="container sponsors-hero__inner">
          <div className="sponsors-hero__copy">
            <p className="sponsors-eyebrow"><i aria-hidden="true" /><span lang="en">OUR ECOSYSTEM</span></p>
            <h1 className="sponsors-hero__title">
              {language === 'en'
                ? <>Sponsors &amp; <span className="sponsors-hero__accent">Success Partners</span></>
                : <>الرعاة و<span className="sponsors-hero__accent">شركاء النجاح</span></>}
            </h1>
            <p className="sponsors-hero__lead">{t(
              'منظومة من الجهات التي تؤمن بأن الابتكار يقوده التفكير؛ تدعم المسابقات والورش وتمنح المواهب الشابة مساحة للتجربة والمنافسة العادلة.',
              'An ecosystem of organizations that believe innovation is driven by thinking: they support the competitions and workshops, and give young talent room to experiment and compete fairly.')}</p>
            <div className="sponsors-hero__actions">
              <Button href="#become-partner">{t('كن شريكًا', 'Become a partner')}</Button>
              {sections[0] && (
                <a className="sponsors-hero__explore" href={`#sponsors-${sections[0].id}-title`}>
                  {t('استكشف المنظومة', 'Explore the ecosystem')}<Icon name="chevronLeft" size={18} className="sponsors-hero__explore-icon" />
                </a>
              )}
            </div>
          </div>
          <div className="sponsors-hero__visual"><EcosystemBoard counts={counts} /></div>
        </div>
        {total > 0 && (
          <div className="container">
            <dl className="sponsors-index" style={{ '--cols': sections.length + 1 }}>
              <div className="sponsors-index__total"><dt>{t('جهة في المنظومة', 'Organizations in the ecosystem')}</dt><dd>{format.format(total)}</dd></div>
              {sections.map((section) => (
                <div key={section.id}><dt>{t(...section.title)}</dt><dd>{format.format(recordsOf(section).length)}</dd></div>
              ))}
            </dl>
          </div>
        )}
      </header>

      {(hasDemo || loading || error || empty) && (
        <div className="container sponsors-notices">
          {hasDemo && (
            <aside className="sponsors-demo" role="note">
              <Icon name="eye" size={18} />
              <p><strong>{t('محتوى تجريبي', 'Demo content')}</strong>{' '}
                {t('الجهات المعروضة هنا خيالية لأغراض معاينة الصفحة فقط، وليست رعاة أو شركاء حقيقيين لـ RoboTactic.',
                  'The organizations shown here are fictional, for previewing this page only. They are not real RoboTactic sponsors or partners.')}</p>
            </aside>
          )}
          <ApiState loading={loading} error={error} onRetry={reload} />
          {empty && (
            <ComingSoon variant="sponsors" art={<EcosystemBoard counts={counts} />}
              title={['فرص الشراكة مفتوحة', 'Partnership opportunities are open']}
              description={['نعمل حاليًا مع الجهات المهتمة بدعم RoboTactic. ستظهر هنا الجهات المؤكدة فور الإعلان عنها.', 'We are talking with organizations interested in supporting RoboTactic. Confirmed partners will appear here once announced.']}
              action={{ to: '/contact', label: ['تواصل معنا', 'Contact us'] }} />
          )}
        </div>
      )}

      {sections.map((section, i) => (
        <section key={section.id} className={`sponsors-section sponsors-section--${section.id}`} aria-labelledby={`sponsors-${section.id}-title`}>
          <div className="container">
            <SectionHead index={i + 1} section={section} titleId={`sponsors-${section.id}-title`} t={t} />
            <SectionBody section={section} language={language} t={t} />
          </div>
        </section>
      ))}

      <section id="become-partner" className="sponsors-join" aria-labelledby="sponsors-join-title">
        <div className="container">
          <div className="sponsors-join__panel">
            <JoinArt />
            <div className="sponsors-join__copy">
              <p className="sponsors-eyebrow"><i aria-hidden="true" /><span lang="en">PARTNER WITH US</span></p>
              <h2 id="sponsors-join-title" className="sponsors-join__title">
                {language === 'en' ? <>Become a {brand} partner</> : <>كن شريكًا في {brand}</>}
              </h2>
              <p className="sponsors-join__lead">{t(
                'ادعم جيلًا يبني الروبوتات ويتنافس بشغف. نصمّم معك شراكة تناسب أهداف جهتك، من رعاية المسابقات إلى الورش والمجتمع.',
                'Support a generation that builds robots and competes with passion. We will shape a partnership that fits your goals, from competitions to workshops and community.')}</p>
              <div className="sponsors-join__actions">
                {mailto && <Button href={mailto}>{t('راسلنا للشراكة', 'Email us about partnering')}</Button>}
                <Button to="/contact" variant="outline">{t('قنوات التواصل', 'Contact channels')}</Button>
              </div>
            </div>
            <ul className="sponsors-join__paths" role="list">
              {JOIN_PATHS.map((path) => (
                <li key={path.icon}>
                  <span className="sponsors-join__icon" aria-hidden="true"><Icon name={path.icon} size={22} /></span>
                  <div><h3>{t(...path.title)}</h3><p>{t(...path.text)}</p></div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
      <div className="rt-end" aria-hidden="true" />
    </div>
  );
}
