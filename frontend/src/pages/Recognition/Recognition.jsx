import { useEffect, useRef } from 'react';
import { Link, useParams } from 'react-router-dom';
import ApiState from '../../components/ApiState/ApiState';
import Button from '../../components/Button/Button';
import Icon from '../../components/Icon/Icon';
import RecognitionView from '../../components/Recognition/RecognitionView';
import { useStaggeredReveal } from '../../components/Recognition/useReveal';
import NotFound from '../NotFound/NotFound';
import { archiveEntries, membersLabel, recognitionText } from '../../data/recognition';
import { useApiData } from '../../services/api/useApiData';
import { useLanguage } from '../../services/api/publicContentLanguage';
import './Recognition.css';

/*
  Stars of the Month (/recognition) and its archive (/recognition/:slug).
  GET /api/public/recognition returns the latest published period in full plus one entry per
  published period. The archive section is shown only once there are at least two published
  periods; an archived period is read on its own address and shows exactly what was published for it. Drafts never reach this page: periods are prepared and published by a Super
  Admin in the dashboard.
*/
const SLUG = /^\d{4}-\d{2}(-\d{2}|-\d{4}-\d{2})?$/;
const TITLE = ['نجوم الشهر', 'Stars of the Month'];

function usePageTitle(label) {
  const { en } = useLanguage();
  useEffect(() => { document.title = `${label ? `${label} · ` : ''}${TITLE[en ? 1 : 0]} | RoboTactic`; }, [label, en]);
}

// The archive appears once a second period has been published; a first period stands alone.
function Archive({ published, shownSlug, currentSlug }) {
  const { language, t } = useLanguage();
  const list = useRef(null);
  const entries = archiveEntries(published);
  useStaggeredReveal(list, '.recognition-archive__item', entries.length);
  if (!entries.length) return null;
  return (
    <section className="recognition-archive" aria-labelledby="recognition-archive-title">
      <header className="recognition-archive__head">
        <h2 id="recognition-archive-title">{t(['أرشيف التكريم', 'Recognition Archive'])}</h2>
        <p>{t(['سجلّ إنجازات الفريق: كل فترة محفوظة كما أُعلنت.', 'A record of the team’s achievements: every period is kept as it was announced.'])}</p>
      </header>
      <ol ref={list} className="recognition-archive__list">
        {entries.map((entry) => {
          const shown = entry.slug === shownSlug;
          return (
            <li key={entry.slug} className="recognition-archive__item">
              <Link className="recognition-archive__row" to={entry.slug === currentSlug ? '/recognition' : `/recognition/${entry.slug}`} aria-current={shown ? 'page' : undefined}>
                <i className="recognition-archive__node" aria-hidden="true" />
                <span className="recognition-archive__period">{recognitionText(entry, 'label', language)}</span>
                <span className="recognition-archive__meta">
                  {entry.featured_department && (
                    <span className="recognition-archive__featured">
                      <Icon name="crown" size={16} /><span className="recognition-archive__key">{t(['قسم الشهر', 'Department of the Month'])}</span>
                      <span className="recognition-archive__value">{recognitionText(entry.featured_department, 'name', language)}</span>
                    </span>
                  )}
                  <span className="recognition-archive__count"><Icon name="sparkle" size={12} />{membersLabel(entry.member_count, language)}</span>
                </span>
                {shown
                  ? <span className="recognition-archive__state">{t(['المعروضة الآن', 'Showing now'])}</span>
                  : <Icon name="chevronLeft" size={20} className="recognition-archive__arrow" />}
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// Every state of the page (loading and errors included) sets the browser title; a period adds its label.
// The page belongs to the Team section: the trail at the top leads back to the Team page (and, from
// an archived period, to the latest one).
function Shell({ label = '', trail = true, children }) {
  const { language, dir, t } = useLanguage();
  const { slug } = useParams();
  usePageTitle(label);
  return (
    <div className="recognition-page" lang={language} dir={dir}>
      {trail && (
        <nav className="recognition-trail" aria-label={t(['مسار الصفحة', 'Breadcrumb'])}>
          <ol>
            <li><Link to="/team">{t(['الفريق', 'Team'])}</Link></li>
            <li>{slug ? <Link to="/recognition">{t(TITLE)}</Link> : <span aria-current="page">{t(TITLE)}</span>}</li>
          </ol>
        </nav>
      )}
      {children}
    </div>
  );
}

// Nothing published yet: say so plainly instead of showing an empty roster.
function NothingYet() {
  const { t } = useLanguage();
  return (
    <Shell trail={false}>
      <section className="recognition-empty">
        <Icon name="crown" size={44} className="recognition-empty__crown" />
        <h1>{t(TITLE)}</h1>
        <p>{t(['تُعلن أسماء المكرَّمين هنا فور اعتمادها.', 'Recognized members will be announced here once confirmed.'])}</p>
        <Button to="/team" variant="secondary" size="medium">{t(['تعرّف على الفريق', 'Meet the team'])}</Button>
      </section>
    </Shell>
  );
}

function Period({ period, index }) {
  const { language, t } = useLanguage();
  const currentSlug = index?.current?.slug;
  return (
    <Shell label={recognitionText(period, 'label', language)}>
      {currentSlug && period.slug !== currentSlug && (
        <p className="recognition-notice">
          <span>{t(['تعرض الآن فترة من الأرشيف.', 'You are viewing a period from the archive.'])}</span>
          <Link to="/recognition">{t(['عرض أحدث فترة', 'See the latest period'])}</Link>
        </p>
      )}
      <RecognitionView period={period} language={language} />
      <Archive published={index?.archive} shownSlug={period.slug} currentSlug={currentSlug} />
    </Shell>
  );
}

function LatestPeriod() {
  const { data, loading, error, reload } = useApiData('recognition');
  if (!data) return <Shell><div className="recognition-state"><ApiState loading={loading} error={error} onRetry={reload} /></div></Shell>;
  return data.current ? <Period period={data.current} index={data} /> : <NothingYet />;
}

function ArchivedPeriod({ slug }) {
  const index = useApiData('recognition');
  const { data, loading, error, reload } = useApiData(`recognition/${slug}`);
  if (error?.status === 404) return <NotFound />;
  if (!data) return <Shell><div className="recognition-state"><ApiState loading={loading} error={error} onRetry={reload} /></div></Shell>;
  return <Period period={data} index={index.data} />;
}

export default function Recognition() {
  const { slug } = useParams();
  if (!slug) return <LatestPeriod />;
  return SLUG.test(slug) ? <ArchivedPeriod key={slug} slug={slug} /> : <NotFound />;
}
