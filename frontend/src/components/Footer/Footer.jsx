import { useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../Icon/Icon';
import { brand } from '../../data/site';
import { useLanguage } from '../../services/api/publicContentLanguage';
import './Footer.css';
import WebsiteCredits from './WebsiteCredits';
import { useShareablePage } from '../../services/api/VisitorTracker';
import { trackedShareLink } from '../../services/api/visitorAnalytics';

function SharePage({ page }) {
  const { t } = useLanguage();
  const [state, setState] = useState('');
  const url = trackedShareLink(window.location.origin, page);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setState('copied');
    } catch { setState('manual'); }
  }
  return <div className="footer__share">
    <button type="button" className="footer__contact-link" onClick={copy}>
      {t('نسخ رابط المشاركة', 'Copy share link')}
    </button>
    {state === 'copied' && <span role="status">{t('تم نسخ الرابط.', 'Link copied.')}</span>}
    {state === 'manual' && <label>
      {t('انسخ رابط المشاركة من الحقل.', 'Copy the share link from the field.')}
      <input ref={input => { input?.focus(); input?.select(); }} value={url} dir="ltr" readOnly />
    </label>}
  </div>;
}

export default function Footer() {
  const [creditsOpen, setCreditsOpen] = useState(false);
  const { t } = useLanguage();
  const page = useShareablePage();
  return (
    <footer className="footer">
      <div className="container footer__inner">
        <div className="footer__links">
          <Link className="footer__contact-link" to="/contact">
            {t('التواصل والأسئلة الشائعة', 'Contact & FAQ')}
          </Link>
          {page && <SharePage key={page} page={page} />}
        </div>
        <div className="footer__bottom">
          <p className="footer__copyright t-label" lang="en">{brand.copyright}</p>
          <button
            type="button"
            className="footer__credits t-caption"
            aria-haspopup="dialog"
            aria-controls="website-credits-dialog"
            onClick={() => setCreditsOpen(true)}
          >
            <span className="footer__credits-chip" aria-hidden="true"><Icon name="chip" size={24} /></span>
            <span className="footer__credits-label">{t('لجنة الموقع', 'Website Committee')}</span>
            <span className="footer__credits-trace" aria-hidden="true" />
          </button>
        </div>
      </div>
      <WebsiteCredits open={creditsOpen} onClose={() => setCreditsOpen(false)} />
    </footer>
  );
}
