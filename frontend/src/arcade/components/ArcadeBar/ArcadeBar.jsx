import { forwardRef } from 'react';
import { Link } from 'react-router-dom';
import ArcadeIcon from '../ArcadeIcon/ArcadeIcon';
import { useArcade } from '../../state/useArcade';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import './ArcadeBar.css';

/*
  The Arcade's own navigation strip, under the shared site header: where you are inside the
  Arcade (breadcrumb) and the two controls every Arcade screen needs, sound and settings.
  On narrow screens the control words are visually hidden; their accessible names stay.
*/
const ArcadeBar = forwardRef(function ArcadeBar({ crumbs, onOpenSettings }, settingsButtonRef) {
  const { t } = useLanguage();
  const { record, actions } = useArcade();
  const sound = record.settings.sound;
  return (
    <div className="arc-bar">
      <div className="container arc-bar__inner">
        <nav className="arc-bar__crumbs" aria-label={t('التنقل داخل الألعاب', 'Arcade navigation')}>
          <ol>
            {crumbs.map((crumb, index) => (
              <li key={crumb.label}>
                {index < crumbs.length - 1
                  ? <Link className="arc-bar__crumb" to={crumb.to}>{crumb.label}</Link>
                  : <span className="arc-bar__crumb" aria-current="page">{crumb.label}</span>}
              </li>
            ))}
          </ol>
        </nav>
        <div className="arc-bar__controls">
          <button type="button" role="switch" aria-checked={sound} className="arc-bar__control" onClick={() => actions.setSound(!sound)}>
            <ArcadeIcon name={sound ? 'soundOn' : 'soundOff'} size={20} />
            <span className="arc-bar__control-text">
              {t('الصوت', 'Sound')}
              <span aria-hidden="true">{sound ? t(': مفعّل', ': on') : t(': مغلق', ': off')}</span>
            </span>
          </button>
          <button type="button" ref={settingsButtonRef} className="arc-bar__control" aria-haspopup="dialog" onClick={onOpenSettings}>
            <ArcadeIcon name="settings" size={20} />
            <span className="arc-bar__control-text">{t('الإعدادات', 'Settings')}</span>
          </button>
        </div>
      </div>
    </div>
  );
});

export default ArcadeBar;
