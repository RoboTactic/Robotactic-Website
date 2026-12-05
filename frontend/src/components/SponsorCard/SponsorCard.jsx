import { useState } from 'react';
import Icon from '../Icon/Icon';
import { categoryOf, sponsorDescription, sponsorMark, sponsorName, sponsorText } from '../../data/sponsors';
import './SponsorCard.css';

/*
  Sponsor and partner presentations, one per kind of partnership, shared by the public /sponsors
  page and the dashboard preview (the default export picks the presentation from the category,
  so the preview always shows a record the way the public page will):
    StrategicFeature  strategic partners: an editorial split with a large logo stage
    ShowcaseCard      main sponsors and the four tiers (tone: main | platinum | gold | silver | bronze)
    CommunityNode     community partners: a node on the community network line
    SupportRow        supporting entities: a compact directory row
  Logos: the uploaded or linked logo on a light mount (logos are drawn for light backgrounds), or,
  without one (or if it fails to load), an original name mark, never a borrowed logo. Fictional
  demo records (is_demo) are sample entries: a card shows their name, category and tier only, with
  no description and no per-card tag; the page announces them once in its "Demo content" notice.
  Each presentation sits in a `partner-cq` container, so it adapts to the width it is given (page
  grid or the 360px dashboard preview).
*/

// Six simple geometric glyphs drawn from the RoboTactic language (nodes, orbits, target arcs).
const GLYPHS = [
  <g key="hex"><path d="M20 4 34 12v16L20 36 6 28V12Z" /><circle cx="20" cy="20" r="4" /></g>,
  <g key="orbit"><circle cx="20" cy="20" r="6" /><ellipse cx="20" cy="20" rx="15" ry="7" transform="rotate(-25 20 20)" /></g>,
  <g key="chevrons"><path d="M8 12 20 20 8 28M18 12 30 20 18 28" /></g>,
  <g key="circuit"><path d="M6 20h9l5-8h14M20 12v16h8" /><circle cx="6" cy="20" r="2.5" /><circle cx="34" cy="12" r="2.5" /><circle cx="28" cy="28" r="2.5" /></g>,
  <g key="target"><circle cx="20" cy="20" r="12" /><path d="M20 4v8M20 28v8M4 20h8M28 20h8" /><circle cx="20" cy="20" r="3" /></g>,
  <g key="diamond"><path d="M20 5 35 20 20 35 5 20Z" /><path d="M20 13 27 20 20 27 13 20Z" /></g>,
];

export function SponsorMark({ record }) {
  const { initials, glyph } = sponsorMark(record);
  return (
    <svg className="sponsor-mark" viewBox="0 0 160 80" role="presentation" aria-hidden="true" focusable="false">
      <g className="sponsor-mark__glyph" transform="translate(24 20)">{GLYPHS[glyph]}</g>
      <text className="sponsor-mark__initials" x="74" y="49">{initials}</text>
    </svg>
  );
}

/* The logo stage's content: the record's logo, or its name mark. */
export function SponsorLogo({ record }) {
  const [failed, setFailed] = useState('');
  const src = record.logo_url && failed !== record.logo_url ? record.logo_url : '';
  return (
    <div className={`partner-logo ${src ? 'partner-logo--image' : 'partner-logo--mark'}`}>
      {src
        ? <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(record.logo_url)} />
        : <SponsorMark record={record} />}
    </div>
  );
}

function Tags({ record, language, kind }) {
  const tier = sponsorText(record, 'sponsorship_tier', language);
  if (!kind && !tier) return null;
  return (
    <p className="partner-tags">
      {kind && <span className="partner-tag partner-tag--kind">{kind}</span>}
      {tier && <span className="partner-tag">{tier}</span>}
    </p>
  );
}

function SiteLink({ record, language, preview, compact = false }) {
  if (!record.website_url) return null;
  const en = language === 'en';
  const name = sponsorName(record, language);
  const className = `partner-link${compact ? ' partner-link--compact' : ''}`;
  const content = <>{!compact && <span>{en ? 'Visit website' : 'زيارة الموقع'}</span>}<Icon name="externalLink" size={16} /></>;
  if (preview) return <span className={className} aria-hidden="true">{content}</span>;
  return (
    <a className={className} href={record.website_url} target="_blank" rel="noopener noreferrer"
      aria-label={en ? `Visit the ${name} website (opens in a new tab)` : `زيارة موقع ${name} (يفتح في تبويب جديد)`}>
      {content}
    </a>
  );
}

const Corners = () => <span className="partner-corners" aria-hidden="true" />;

export function StrategicFeature({ record, language, index = 1, headingLevel = 3, preview = false }) {
  const Heading = `h${headingLevel}`;
  const kind = categoryOf(record.category)?.label[language === 'en' ? 1 : 0];
  const description = sponsorDescription(record, language);
  return (
    <article className={`partner-feature${record.is_featured ? ' is-featured' : ''}`}>
      <div className="partner-feature__stage">
        <span className="partner-feature__index" aria-hidden="true">{String(index).padStart(2, '0')}</span>
        <SponsorLogo record={record} />
        <Corners />
      </div>
      <div className="partner-feature__body">
        <Tags record={record} language={language} kind={kind} />
        <Heading className="partner-feature__name"><bdi>{sponsorName(record, language)}</bdi></Heading>
        {description && <p className="partner-feature__text">{description}</p>}
        <SiteLink record={record} language={language} preview={preview} />
      </div>
    </article>
  );
}

export function ShowcaseCard({ record, language, tone = 'main', headingLevel = 3, preview = false }) {
  const Heading = `h${headingLevel}`;
  const description = tone === 'bronze' ? '' : sponsorDescription(record, language);
  return (
    <article className={`partner-card partner-card--${tone}${record.is_featured ? ' is-featured' : ''}`}>
      <div className="partner-card__stage">
        <SponsorLogo record={record} />
        <Corners />
      </div>
      <div className="partner-card__body">
        <Tags record={record} language={language} />
        <Heading className="partner-card__name"><bdi>{sponsorName(record, language)}</bdi></Heading>
        {description && <p className="partner-card__text">{description}</p>}
        <SiteLink record={record} language={language} preview={preview} compact={tone === 'bronze'} />
      </div>
    </article>
  );
}

export function CommunityNode({ record, language, headingLevel = 3, preview = false }) {
  const Heading = `h${headingLevel}`;
  const description = sponsorDescription(record, language);
  return (
    <article className={`partner-node${record.is_featured ? ' is-featured' : ''}`}>
      <div className="partner-node__mark"><SponsorLogo record={record} /></div>
      <div className="partner-node__body">
        <Tags record={record} language={language} />
        <Heading className="partner-node__name"><bdi>{sponsorName(record, language)}</bdi></Heading>
        {description && <p className="partner-node__text">{description}</p>}
        <SiteLink record={record} language={language} preview={preview} />
      </div>
    </article>
  );
}

export function SupportRow({ record, language, headingLevel = 3, preview = false }) {
  const Heading = `h${headingLevel}`;
  const description = sponsorDescription(record, language);
  return (
    <article className={`partner-row${record.is_featured ? ' is-featured' : ''}`}>
      <div className="partner-row__mark"><SponsorLogo record={record} /></div>
      <div className="partner-row__body">
        <Heading className="partner-row__name"><bdi>{sponsorName(record, language)}</bdi></Heading>
        {description && <p className="partner-row__text">{description}</p>}
        <Tags record={record} language={language} />
      </div>
      <SiteLink record={record} language={language} preview={preview} compact />
    </article>
  );
}

/* The presentation the public page uses for this record's category (the dashboard preview uses this). */
export default function SponsorCard({ record, language, headingLevel = 3, preview = false, index = 1 }) {
  const category = categoryOf(record.category);
  const props = { record, language, headingLevel, preview };
  let body;
  if (category?.key === 'strategic_partner') body = <StrategicFeature {...props} index={index} />;
  else if (category?.key === 'community_partner') body = <CommunityNode {...props} />;
  else if (category?.key === 'supporting_entity') body = <SupportRow {...props} />;
  else body = <ShowcaseCard {...props} tone={category?.tier || 'main'} />;
  return <div className="partner-cq">{body}</div>;
}
