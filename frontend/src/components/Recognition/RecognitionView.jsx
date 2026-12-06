import { useId, useRef } from 'react';
import Icon from '../Icon/Icon';
import PreviewBanner from '../PreviewBanner/PreviewBanner';
import { RECOGNITION_PREVIEW_NOTICE, recognitionCount, recognitionText, shownDepartments } from '../../data/recognition';
import { usePauseOffscreen, useStaggeredReveal } from './useReveal';
import './RecognitionView.css';

/*
  Stars of the Month («نجوم الشهر»): one recognition period as the public sees it. The hero carries
  the page's signature (a geometric crown inside thin rings and orbits, under a few small stars)
  with the period and the announcement. Below it the Department of the Month has its own spotlight,
  then there is one card per department with its recognized members. The public page draws
  published periods with it; the dashboard draws the same view as a preview before publishing
  (`preview`), where what is not chosen yet is shown as empty instead of being left out.

  Every department uses the same card and every member the same line, whatever the department's
  size, and the motion is the same for all. The one difference is the period's Department of the
  Month, whichever department that is: its card keeps the same structure and gains a slightly
  stronger border and a small crown mark that ties it to the spotlight. Nothing is shown as a winner
  unless the period really has one.
  Names only: the team records hold no photos. No plant or laurel decoration: the crown is the symbol.
*/
const pick = (pair, language) => pair[language === 'en' ? 1 : 0];
const TITLE = ['نجوم الشهر', 'Stars of the Month'];
// Heading levels under the title: the page uses h1; the dashboard preview sits under its own headings.
const LEVELS = { h1: ['h2', 'h3'], h2: ['h3', 'h4'], h3: ['h4', 'h5'] };

// A few small stars, each twinkling on its own slow rhythm. The ones marked `wide` sit in the side
// margins and only appear on wide screens, where the text leaves that space free.
const STARS = [
  { x: '9%', y: '18%', size: 12, pace: 4.2, wait: 0.2 }, { x: '87%', y: '14%', size: 15, pace: 5.4, wait: 1.1 },
  { x: '21%', y: '9%', size: 7, pace: 3.6, wait: 2.0 }, { x: '76%', y: '30%', size: 8, pace: 4.8, wait: 0.7 },
  { x: '5%', y: '62%', size: 10, pace: 5.0, wait: 1.6, wide: true }, { x: '94%', y: '56%', size: 11, pace: 4.4, wait: 2.6, wide: true },
  { x: '14%', y: '84%', size: 6, pace: 3.9, wait: 0.9, wide: true }, { x: '83%', y: '80%', size: 7, pace: 5.8, wait: 3.1, wide: true },
];
const STAR_PATH = 'M12 1c.8 6.4 4.6 10.2 11 11-6.4.8-10.2 4.6-11 11-.8-6.4-4.6-10.2-11-11 6.4-.8 10.2-4.6 11-11Z';

// The crown: a lime outline with an inner echo line, a jewelled band and a star on its centre point.
// A second copy of the outline carries the light that travels along it.
const CROWN_OUTLINE = 'M32 92 20 40l32 22 28-42 28 42 32-22-12 52Z';
function Crown({ medal = false }) {
  const id = `${useId().replace(/:/g, '')}-lime`;
  const lime = `url(#${id})`;
  return (
    <svg className={`recog-crown${medal ? ' recog-crown--medal' : ''}`} viewBox="0 -4 160 124" fill="none" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id} x1="80" y1="0" x2="80" y2="112" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#E9FF9A" /><stop offset=".5" stopColor="#B8F52B" /><stop offset="1" stopColor="#86D94E" />
        </linearGradient>
      </defs>
      <path d={CROWN_OUTLINE} stroke={lime} strokeWidth="3" strokeLinejoin="round" />
      <path d="M41 84 32.5 51l22 15.5L80 37l25.5 29.5 22-15.5L119 84Z" stroke={lime} strokeWidth="1.2" strokeLinejoin="round" opacity=".5" />
      <rect x="30" y="99" width="100" height="11" rx="5.5" stroke={lime} strokeWidth="3" />
      <circle cx="60" cy="104.5" r="1.9" fill={lime} /><circle cx="80" cy="104.5" r="1.9" fill={lime} /><circle cx="100" cy="104.5" r="1.9" fill={lime} />
      <circle cx="20" cy="33" r="4" fill={lime} /><circle cx="140" cy="33" r="4" fill={lime} />
      <path d="M80 0c.9 5.6 3.4 8.1 9 9-5.6.9-8.1 3.4-9 9-.9-5.6-3.4-8.1-9-9 5.6-.9 8.1-3.4 9-9Z" fill={lime} />
      {!medal && <path className="recog-crown__sweep" d={CROWN_OUTLINE} pathLength="100" stroke="#F8FFDF" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />}
    </svg>
  );
}

// Thin rings and orbits around the crown (RoboTactic's instrument-like detail). The two circles turn
// very slowly in opposite directions, each carrying a small node; the tilted orbit stays still.
function Rings() {
  return (
    <svg className="recog-crest__rings" viewBox="-112 -112 224 224" fill="none" aria-hidden="true" focusable="false">
      <g transform="rotate(-18)">
        <ellipse rx="108" ry="36" stroke="currentColor" strokeWidth="1" opacity=".7" />
        <circle className="recog-crest__node" cx="108" r="2.6" /><circle className="recog-crest__node" cx="-108" r="1.6" opacity=".7" />
      </g>
      <g className="recog-crest__ring recog-crest__ring--dots">
        <circle r="70" stroke="currentColor" strokeWidth="1.2" strokeDasharray="1.2 10" strokeLinecap="round" />
        <circle className="recog-crest__node" cx="-70" r="2" />
      </g>
      <g className="recog-crest__ring recog-crest__ring--arcs">
        <circle r="90" pathLength="360" stroke="currentColor" strokeWidth="1" strokeDasharray="64 56 18 222" strokeLinecap="round" />
        <circle className="recog-crest__node" cx="90" r="3" />
      </g>
      <path d="M0-104v8M0 96v8M-104 0h8M96 0h8" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
    </svg>
  );
}

// `preview`: the period is not published yet (the dashboard's preview of a draft). Only then does the
// "preview mode" banner show under the hero. A published period is real recognition and never
// carries it, in any build: the notice follows the period's own status, not a site-wide setting.
export default function RecognitionView({ period, language, preview = false, as: Title = 'h1' }) {
  const en = language === 'en';
  const other = en ? 'ar' : 'en';
  const t = (pair) => pick(pair, language);
  const [Section, Group] = LEVELS[Title] || LEVELS.h1;
  const label = recognitionText(period, 'label', language);
  const message = recognitionText(period, 'message', language);
  const featured = period.featured_department;
  const departments = shownDepartments(period.departments, { includeEmpty: preview });
  const withMembers = departments.filter((department) => department.members.length > 0).length;
  const hero = useRef(null);
  const spotlight = useRef(null);
  const grid = useRef(null);
  usePauseOffscreen(hero);
  usePauseOffscreen(spotlight, Boolean(featured || preview));
  useStaggeredReveal(grid, '.recog-card', departments.length);

  return (
    <article className="recog" lang={language} dir={en ? 'ltr' : 'rtl'}>
      <header ref={hero} className="recog-hero">
        <div className="recog-hero__glow" aria-hidden="true" />
        <div className="recog-hero__stars" aria-hidden="true">
          {STARS.map((star) => (
            <svg key={star.x} className={`recog-star${star.wide ? ' recog-star--wide' : ''}`} viewBox="0 0 24 24" width={star.size} height={star.size}
              style={{ insetInlineStart: star.x, insetBlockStart: star.y, '--pace': `${star.pace}s`, '--wait': `${star.wait}s` }}>
              <path d={STAR_PATH} fill="currentColor" />
            </svg>
          ))}
        </div>
        <div className="recog-hero__inner">
          <div className="recog-crest" aria-hidden="true">
            <span className="recog-crest__halo" />
            <Rings />
            <span className="recog-crest__crown"><Crown /></span>
          </div>
          <p className="recog-hero__overline"><span lang="en" dir="ltr">RoboTactic</span><i aria-hidden="true" />{t(['تكريم الفريق', 'Team Recognition'])}</p>
          <Title className="recog-hero__title">{t(TITLE)}</Title>
          <p className="recog-hero__alt" lang={other} dir={en ? 'rtl' : 'ltr'}>{pick(TITLE, other)}</p>
          {label && <p className="recog-hero__period"><i aria-hidden="true" /><span>{label}</span><i aria-hidden="true" /></p>}
          {message && <div className="recog-hero__message">{message.split(/\n+/).map((line, index) => <p key={index}>{line}</p>)}</div>}
        </div>
      </header>

      {preview && <PreviewBanner language={language} {...RECOGNITION_PREVIEW_NOTICE} className="recog-preview-banner" />}

      {(featured || preview) && (
        <section ref={spotlight} className={`recog-spotlight${featured ? '' : ' recog-spotlight--pending'}`} aria-label={t(['قسم الشهر', 'Department of the Month'])}>
          <span className="recog-spotlight__medal" aria-hidden="true"><i className="recog-spotlight__halo" /><Crown medal /></span>
          <div className="recog-spotlight__text">
            <Section className="recog-spotlight__label">
              <Icon name="sparkle" size={12} /><span>{t(['قسم الشهر', 'Department of the Month'])}</span><Icon name="sparkle" size={12} />
            </Section>
            {featured
              ? <p className="recog-spotlight__name">{recognitionText(featured, 'name', language)}</p>
              : <p className="recog-spotlight__pending">{t(['لم يُحدَّد بعد. يُختار من لوحة التحكم قبل النشر.', 'Not chosen yet. It is selected in the dashboard before publishing.'])}</p>}
            {featured && label && <p className="recog-spotlight__period">{label}</p>}
          </div>
          {featured && <Icon name={featured.icon} size={148} strokeWidth={0.8} className="recog-spotlight__mark" />}
        </section>
      )}

      <section className="recog-roster" aria-label={t(['الأعضاء المكرَّمون', 'Recognized Members'])}>
        <header className="recog-roster__head">
          <Section className="recog-roster__title">{t(['المكرَّمون', 'Recognized Members'])}</Section>
          {period.member_count > 0 && <p className="recog-roster__count">{recognitionCount(period.member_count, withMembers, language)}</p>}
        </header>
        <ul ref={grid} className="recog-grid">
          {departments.map((department) => {
            const open = preview ? Math.max(0, department.slots - department.members.length) : 0;
            const winner = featured?.id === department.id; // whichever department the period names; never assumed
            return (
              <li key={department.id} className={`recog-card${winner ? ' is-winner' : ''}`}>
                <div className="recog-card__head">
                  <span className="recog-card__icon" aria-hidden="true"><Icon name={department.icon} size={20} /></span>
                  <Group className="recog-card__name">{recognitionText(department, 'name', language)}</Group>
                  {winner && <span className="recog-card__winner"><Icon name="crown" size={16} /><span className="recog-sr">{t(['قسم الشهر', 'Department of the Month'])}</span></span>}
                </div>
                <i className="recog-card__rule" aria-hidden="true" />
                <ul className="recog-card__members">
                  {department.members.map((member, index) => (
                    <li key={member.id} className="recog-member" style={{ '--line': index }}>
                      <Icon name="sparkle" size={14} className="recog-member__spark" />
                      <span className="recog-member__name" dir="auto">{recognitionText(member, 'name', language)}</span>
                    </li>
                  ))}
                  {Array.from({ length: open }, (_, index) => (
                    <li key={`open-${index}`} className="recog-member recog-member--open" style={{ '--line': department.members.length + index }}>
                      <span className="recog-member__name">{t(['لم يُختَر بعد', 'Not chosen yet'])}</span>
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
      </section>
    </article>
  );
}
