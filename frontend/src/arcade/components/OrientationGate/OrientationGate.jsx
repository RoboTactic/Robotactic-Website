import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import Logo from '../../../components/Logo/Logo';
import Mascot from '../Mascot/Mascot';
import { useReducedMotion } from '../../state/useArcade';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import './OrientationGate.css';

/* In-app browsers (social apps) often lock the orientation; D13e suggests the phone's own browser there. */
const IN_APP_BROWSER = /FBAN|FBAV|Instagram|Line\/|Snapchat|TikTok|musical_ly|; wv\)/i;

/* The phone, drawn for this screen: its screen shows a tiny Arcade game, laid out for landscape, so
   it reads upright once the phone has turned. */
function TurningPhone() {
  return (
    <svg className="arc-rotate__phone-art" viewBox="0 0 132 236" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="arc-rotate-body" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2B4256" /><stop offset=".5" stopColor="#14222F" /><stop offset="1" stopColor="#0A131C" />
        </linearGradient>
        <linearGradient id="arc-rotate-screen" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0E3A2B" /><stop offset="1" stopColor="#08151F" />
        </linearGradient>
      </defs>
      <rect x="3" y="3" width="126" height="230" rx="22" fill="url(#arc-rotate-body)" stroke="#3E5A70" strokeWidth="2" />
      <rect className="arc-rotate__rim" x="3" y="3" width="126" height="230" rx="22" fill="none" strokeWidth="2.5" />
      <rect x="11" y="13" width="110" height="210" rx="14" fill="url(#arc-rotate-screen)" />
      <rect x="52" y="17" width="28" height="6" rx="3" fill="#05090D" />
      {/* The game on the screen, turned a quarter so it is upright in landscape. */}
      <g transform="rotate(90 66 118)">
        <g transform="translate(-34 74)">
          <rect x="0" y="0" width="200" height="88" rx="10" fill="#0B1E2B" opacity=".55" />
          <rect x="8" y="58" width="184" height="12" rx="6" fill="#132536" />
          <path d="M22 64l6-4v8zM52 64l6-4v8zM82 64l6-4v8zM112 64l6-4v8zM142 64l6-4v8zM172 64l6-4v8z" fill="#B6F23A" opacity=".55" />
          <g className="arc-rotate__bot">
            <rect x="84" y="18" width="32" height="26" rx="10" fill="#EEF3F1" />
            <rect x="88" y="23" width="24" height="14" rx="6" fill="#06090B" />
            <path d="M93 31l3-3 3 3M101 31l3-3 3 3" stroke="#7CFC9A" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            <rect x="90" y="44" width="20" height="12" rx="4" fill="#DCE5E1" />
            <circle cx="100" cy="14" r="3" fill="#B6F23A" /><path d="M100 17v2" stroke="#9AA5B1" strokeWidth="2" />
          </g>
          <circle cx="26" cy="30" r="9" fill="none" stroke="#16A66A" strokeWidth="2" />
          <path d="M23 25.5v9l7.5-4.5z" fill="#B6F23A" />
          <rect x="146" y="20" width="36" height="8" rx="4" fill="#16A66A" opacity=".8" />
          <rect x="146" y="32" width="24" height="6" rx="3" fill="#2E4A61" />
        </g>
      </g>
      <rect x="54" y="215" width="24" height="4" rx="2" fill="#2E4A61" />
    </svg>
  );
}

/*
  The rotate screen (D13): a full-screen RoboTactic screen shown while a phone is held in portrait
  during a game. It is a modal dialog, so the game behind it is inert (no taps, no keys) and it
  sits above any other window, including Pause or Settings opened behind it. Escape does not close
  it. Turning the phone sideways hides it with a short fade; "Play in portrait instead" (D13a)
  dismisses it for the rest of the visit. Reduced motion: the phone is shown already sideways, with
  no animation. Text follows the Arcade language (Arabic RTL, English LTR).
*/
export default function OrientationGate({ active, mission, onPlayInPortrait }) {
  const { t, dir } = useLanguage();
  const reduceMotion = useReducedMotion();
  const dialogRef = useRef(null);
  const titleId = useId();
  const textId = useId();
  const [shown, setShown] = useState(active);
  const [leaving, setLeaving] = useState(false);
  const inApp = typeof navigator !== 'undefined' && IN_APP_BROWSER.test(navigator.userAgent);

  // Show at once; on hide, fade out first (instant with reduced motion).
  useEffect(() => {
    if (active) { setShown(true); setLeaving(false); return undefined; }
    if (!shown) return undefined;
    setLeaving(true);
    const timer = window.setTimeout(() => { setShown(false); setLeaving(false); }, reduceMotion ? 0 : 320);
    return () => window.clearTimeout(timer);
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps -- reacts to the gate turning on or off

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !shown) return undefined;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      // A window still open underneath (Pause, D13b) gets the focus back: its first button (Resume).
      const below = [...document.querySelectorAll('dialog[open]')].filter((other) => other !== dialog).at(-1);
      below?.querySelector('button:not([disabled])')?.focus({ preventScroll: true });
    };
  }, [shown]);

  // Stay on top: a window opened while the gate shows (Pause from a hidden tab, Settings) is
  // brought behind it again by re-opening the gate last.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !shown || leaving) return undefined;
    const observer = new MutationObserver((records) => {
      const other = records.some((record) => record.target !== dialog && record.target.tagName === 'DIALOG' && record.target.open);
      if (other && dialog.open) { dialog.close(); dialog.showModal(); }
    });
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
    return () => observer.disconnect();
  }, [shown, leaving]);

  if (!shown) return null;
  return (
    <dialog ref={dialogRef} className="arc-rotate" dir={dir} data-leaving={leaving || undefined} data-motion={reduceMotion ? 'reduce' : undefined}
      aria-labelledby={titleId} aria-describedby={textId}
      onCancel={(event) => event.preventDefault()}
      onKeyDown={(event) => { if (event.key === 'Escape') event.preventDefault(); }}>
      <div className="arc-rotate__inner">
        <header className="arc-rotate__top">
          <Logo markHeight={26} className="arc-rotate__logo" />
          {mission && (
            <p className="arc-rotate__mission">
              <span className="arc-rotate__mission-dot" aria-hidden="true" />
              <span className="arc-rotate__mission-label">{t('المهمة التالية', 'Next mission')}</span>
              <b>{mission}</b>
            </p>
          )}
        </header>

        <div className="arc-rotate__main">
        <div className="arc-rotate__stage" aria-hidden="true">
          <div className="arc-rotate__halo" />
          <svg className="arc-rotate__arrow" viewBox="0 0 220 220" focusable="false">
            <path d="M44 132a72 72 0 0 1 112-86" fill="none" strokeWidth="4" strokeLinecap="round" strokeDasharray="10 9" />
            <path d="M146 30l14 18-22 4z" />
          </svg>
          <div className="arc-rotate__phone"><TurningPhone /></div>
          <Mascot className="arc-rotate__mascot" expression="calm" greet={!reduceMotion} glow />
        </div>

        <div className="arc-rotate__copy">
          <h2 id={titleId} className="arc-rotate__title">{t('جاهز للتحدّي؟', 'Ready to play?')}</h2>
          <p id={textId} className="arc-rotate__lead">{t('لفّ جوالك وابدأ اللعب!', 'Rotate your device to start the challenge.')}</p>
          <p className="arc-rotate__support">{t('هذه اللعبة مصممة للوضع الأفقي لتحصل على أفضل تجربة لعب.', 'Your next mission awaits.')}</p>
        </div>
        </div>

        <footer className="arc-rotate__foot">
          <p className="arc-rotate__help">
            {t('قفل التدوير مفعّل؟ أوقفه من الإعدادات السريعة في جوالك.', 'Rotation lock on? Turn it off in your phone’s quick settings.')}
            {inApp && <> {t('وإن لم تدُر الشاشة، افتح الرابط في متصفح جوالك.', 'If the screen still won’t turn, open this page in your phone’s browser.')}</>}
          </p>
          <button type="button" className="arc-rotate__portrait" onClick={onPlayInPortrait}>
            {t('العب بالوضع العمودي بدلًا من ذلك', 'Play in portrait instead')}
          </button>
        </footer>
      </div>
    </dialog>
  );
}
