import { useState } from 'react';
import definition from '../../../../shared/visitorAnalytics.json' with { type: 'json' };
import { trackedShareLink } from '../../services/api/visitorAnalytics';
import { useSectionVisibility } from '../../services/api/SectionVisibility';
import './TrackedShareLinks.css';

/*
  Tracked share links — dashboard only.
  This is the "Copy share link" control that used to sit in the public footer, moved here unchanged
  in behaviour: the same link builder (trackedShareLink, with the campaign parameters from
  shared/visitorAnalytics.json), the same clipboard copy, and the same fallback field when the
  browser refuses clipboard access. The footer made the link for the page being viewed; here there
  is one row per page the visitor analytics counts, limited (as before) to pages currently shown on
  the public site. Nothing is stored and no endpoint is involved: a link is only built and copied.
  Visits that arrive through one are recorded by the existing tracker as "tracked".
*/
function ShareLink({ page, name, t }) {
  const [state, setState] = useState('');
  const url = trackedShareLink(window.location.origin, page);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setState('copied');
    } catch { setState('manual'); }
  }
  return <li className="visitor-share__row">
    <div className="visitor-share__page">
      <strong>{name}</strong>
      <bdi className="visitor-share__url" dir="ltr">{url}</bdi>
    </div>
    <button type="button" className="dash-action" onClick={copy} aria-label={`${t('نسخ رابط المشاركة', 'Copy share link')}: ${name}`}>
      {t('نسخ رابط المشاركة', 'Copy share link')}
    </button>
    {state === 'copied' && <span className="visitor-share__status" role="status">{t('تم نسخ الرابط.', 'Link copied.')}</span>}
    {state === 'manual' && <label className="visitor-share__manual">
      {t('انسخ رابط المشاركة من الحقل.', 'Copy the share link from the field.')}
      <input ref={input => { input?.focus(); input?.select(); }} value={url} dir="ltr" readOnly />
    </label>}
  </li>;
}

export default function TrackedShareLinks({ t, pageNames }) {
  const { isPathVisible } = useSectionVisibility();
  const pages = Object.keys(definition.pages).filter(page => isPathVisible(page));
  return <section className="dash-card visitor-share" aria-labelledby="visitor-share-title">
    <h2 id="visitor-share-title">{t('روابط المشاركة المتتبّعة', 'Tracked share links')}</h2>
    <p className="dash-secondary">{t(
      'انسخ رابط الصفحة وشاركه. تُحتسب الزيارات القادمة منه ضمن «رابط مشاركة متتبّع» في هذا التقرير. تظهر هنا الصفحات المعروضة حاليًا في الموقع فقط.',
      'Copy a page link and share it. Visits that arrive through it are counted as “Tracked share link” in this report. Only pages currently shown on the website are listed.')}</p>
    <ul className="visitor-share__list">
      {pages.map(page => <ShareLink key={page} page={page} name={t(...(pageNames[page] || [page, page]))} t={t} />)}
    </ul>
  </section>;
}
