import { forwardRef } from 'react';
import { Link } from 'react-router-dom';
import { useSectionVisibility } from '../../../services/api/SectionVisibility';
import ArcadeControls from './ArcadeControls';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import './ArcadeBar.css';

/*
  The Arcade's own navigation strip on the game pages, under the shared site header: where you are
  inside the Arcade (breadcrumb) and the sound and settings controls. The Hub has no bar: its World
  Map fills the page and carries the same controls over the world (ArcadeWorld).
  On narrow screens the control words are visually hidden; their accessible names stay.
*/
const ArcadeBar = forwardRef(function ArcadeBar({ crumbs, onOpenSettings }, settingsButtonRef) {
  // The Arcade home crumb is plain text while the Games section is hidden (its page is not shown then).
  const { isPathVisible } = useSectionVisibility() ?? {};
  const { t } = useLanguage();
  return (
    <div className="arc-bar">
      <div className="container arc-bar__inner">
        <nav className="arc-bar__crumbs" aria-label={t('التنقل داخل الألعاب', 'Arcade navigation')}>
          <ol>
            {crumbs.map((crumb, index) => (
              <li key={crumb.label}>
                {index < crumbs.length - 1 && (!isPathVisible || isPathVisible(crumb.to))
                  ? <Link className="arc-bar__crumb" to={crumb.to}>{crumb.label}</Link>
                  : <span className="arc-bar__crumb" aria-current="page">{crumb.label}</span>}
              </li>
            ))}
          </ol>
        </nav>
        <ArcadeControls ref={settingsButtonRef} onOpenSettings={onOpenSettings} />
      </div>
    </div>
  );
});

export default ArcadeBar;
