import { forwardRef } from 'react';
import ArcadeIcon from '../ArcadeIcon/ArcadeIcon';
import { useArcade } from '../../state/useArcade';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import './ArcadeBar.css';

/*
  The two controls every Arcade screen needs: sound (a switch) and settings (opens the dialog).
  Shared by the Arcade bar on the game pages and by the World Map on the Hub, where they float over
  the world. The settings button's ref is forwarded so focus can return to it when the dialog closes.
*/
const ArcadeControls = forwardRef(function ArcadeControls({ onOpenSettings, className = '' }, settingsButtonRef) {
  const { t } = useLanguage();
  const { record, actions } = useArcade();
  const sound = record.settings.sound;
  return (
    <div className={`arc-bar__controls ${className}`.trim()}>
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
  );
});

export default ArcadeControls;
