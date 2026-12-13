import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import { useLanguage } from '../../../services/api/publicContentLanguage';

/* Scan icon: a scanner frame around an eye, on the 24 px stroke grid of ArcadeIcon. */
function ScanIcon() {
  return (
    <svg className="pairs-scan__icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8 M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8 M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16 M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" />
      <path d="M6.5 12s2.2-3.8 5.5-3.8 5.5 3.8 5.5 3.8-2.2 3.8-5.5 3.8S6.5 12 6.5 12Z" />
      <circle cx="12" cy="12" r="1.5" />
    </svg>
  );
}

/* What the button says in each state: text and an icon, never colour alone. */
const STATUS = {
  ready: { icon: null, text: ['مرة واحدة', '1 use'] },
  revealing: { icon: 'clock', text: ['يكشف الآن', 'Scanning'] },
  used: { icon: 'check', text: ['استُخدم', 'Used'] },
  busy: { icon: 'clock', text: ['انتظر', 'Wait'] },
  paused: { icon: 'pause', text: ['متوقف', 'Paused'] },
  over: { icon: 'check', text: ['انتهت الجولة', 'Round over'] },
};

/*
  Scan (D7, D27): a HUD button, never a tile. One use per round; it costs one turn and shows every
  face-down tile for 2 seconds. status: ready | revealing | used | busy (Shuffle) | paused | over.
  When it can't be used it stays focusable with aria-disabled (so focus is never lost) and says why.
*/
export default function PairsScanButton({ status, onScan, className = '' }) {
  const { t } = useLanguage();
  const { icon, text } = STATUS[status] ?? STATUS.used;
  const disabled = status !== 'ready';
  return (
    <>
      <button
        type="button"
        className={`arc-button arc-button--secondary pairs-scan ${className}`.trim()}
        data-status={status}
        aria-disabled={disabled || undefined}
        aria-describedby="pairs-scan-help"
        onClick={() => { if (!disabled) onScan(); }}
      >
        <ScanIcon />
        <span className="pairs-scan__label">{t('مسح', 'Scan')}</span>
        <span className="pairs-scan__status">
          {icon && <ArcadeIcon name={icon} size={14} />}
          <span>{t(text)}</span>
        </span>
      </button>
      <span id="pairs-scan-help" className="sr-only">
        {t('يكشف كل البطاقات المقلوبة لمدة ثانيتين ويُحسب حركة واحدة. مرة واحدة في كل جولة.', 'Shows every face-down tile for 2 seconds and counts as 1 turn. One use per round.')}
      </span>
    </>
  );
}
