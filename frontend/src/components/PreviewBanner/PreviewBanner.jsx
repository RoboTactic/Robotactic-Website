import { useId } from 'react';
import Icon from '../Icon/Icon';
import './PreviewBanner.css';

/*
  A notice that the page being looked at is a preview and its content is illustrative.
  Presentational and reusable: the caller passes the three texts as [Arabic, English] pairs and
  decides when it is shown. The recognition view shows it for a period that is not published yet and
  never for a published one, where the content is real.

  It reads the page's own palette when it sits inside the recognition page and falls back to the
  site's shared tokens anywhere else. Direction follows `language`, so it can be placed in a page of
  the other direction. The icon is decorative; the three lines are read as one note.
*/
const pick = (pair, language) => pair[language === 'en' ? 1 : 0];

export default function PreviewBanner({ language, label, title, description, icon = 'eye', className = '' }) {
  const id = useId();
  const en = language === 'en';
  return (
    <aside className={`preview-banner ${className}`.trim()} role="note" lang={language} dir={en ? 'ltr' : 'rtl'} aria-labelledby={`${id}-label ${id}-title`} aria-describedby={`${id}-text`}>
      <span className="preview-banner__icon" aria-hidden="true"><Icon name={icon} size={20} /></span>
      <div className="preview-banner__body">
        <p id={`${id}-label`} className="preview-banner__label"><i aria-hidden="true" />{pick(label, language)}</p>
        <p id={`${id}-title`} className="preview-banner__title">{pick(title, language)}</p>
        <p id={`${id}-text`} className="preview-banner__text">{pick(description, language)}</p>
      </div>
    </aside>
  );
}
