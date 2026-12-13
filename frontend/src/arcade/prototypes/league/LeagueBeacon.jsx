import { useEffect, useRef, useState } from 'react';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeDialog from '../../components/ArcadeDialog/ArcadeDialog';
import Badge from '../../components/Badge/Badge';
import { useReducedMotion } from '../../state/useArcade';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import { COMPETITION, LEAGUE_GAMES } from './mockData';
import { NICK_MAX, NICK_MIN, cleanNick } from './localEntry';
import { Glyph, LeagueBoard } from './LeaguePreview';
import './league.css';

/*
  PROTOTYPE — the competition leaderboard as an object of the Arcade world (dev server only, mock data).
  Minimised: a tiny holo-trophy standing on the round pond in the middle of the World Map. Expanded: the
  leaderboard in a modal over the map, growing out of the trophy and shrinking back into it.

  The pond's centre comes from the ground render (robotactic-arcade-qa/world-3d/ground5.py, LAND[kind].pond),
  in the same layout units as worldGeometry.js, so the trophy moves and scales with the map like the mascot.
  On the narrow 'trail' map (phones) the pond is at the very end of the road, out of sight, so there the
  trophy stands on the grass at the top, beside the mascot's welcome: below the bubble, clear of the first
  building and its tap area, and visible as soon as the map opens.
*/
const POND = Object.freeze({
  wide: Object.freeze({ cx: 720, cy: 640 }),
  tall: Object.freeze({ cx: 280, cy: 720 }),
  trail: Object.freeze({ cx: 350, cy: 152 }), // checked clear of the bubble and Robo Factory from 320 to 767px
});
const pct = (value, total) => `${((value / total) * 100).toFixed(3)}%`;
// The tester's nickname for the sample board: this device only (dev prototype), never sent anywhere.
const NICK_KEY = 'robotactic-league-preview-nick';
const readNick = () => { try { return cleanNick(window.localStorage.getItem(NICK_KEY)) ?? ''; } catch { return ''; } };
const saveNick = (nick) => { try { if (nick) window.localStorage.setItem(NICK_KEY, nick); else window.localStorage.removeItem(NICK_KEY); } catch { /* storage blocked: the nickname lasts for this visit */ } };

export default function LeagueBeacon({ kind, composition, view }) {
  const { t } = useLanguage();
  const reduceMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [gameId, setGameId] = useState(LEAGUE_GAMES[0].id);
  const [draft, setDraft] = useState(readNick);
  const nick = cleanNick(draft);
  const nickInvalid = draft.trim() !== '' && !nick;
  useEffect(() => { saveNick(nick); }, [nick]);
  const beaconRef = useRef(null);
  const closeRef = useRef(null);
  const sheetRef = useRef(null); // inside the shared <dialog>, which keeps its own ref
  const getDialog = () => sheetRef.current?.closest('dialog') ?? null;
  const pond = POND[kind];
  const style = { left: pct(pond.cx, composition.width), top: pct(pond.cy - view.y, view.h) };

  /*
    Grow out of the trophy and shrink back into it. A modal dialog is centred in the viewport, so the
    trophy's offset from the viewport centre is where the animation starts and ends. Measured on open
    and again on close, since a resize while it is open moves the trophy.
  */
  const aimAtBeacon = () => {
    const dialog = getDialog();
    const from = beaconRef.current?.getBoundingClientRect();
    if (!dialog || !from) return;
    dialog.style.setProperty('--from-x', `${Math.round(from.left + from.width / 2 - window.innerWidth / 2)}px`);
    dialog.style.setProperty('--from-y', `${Math.round(from.top + from.height / 2 - window.innerHeight / 2)}px`);
  };
  const expand = () => {
    aimAtBeacon();
    setOpen(true);
  };

  const close = () => {
    if (reduceMotion) { setOpen(false); return; }
    aimAtBeacon();
    setClosing(true); // the dialog shrinks back into the trophy, then closes (effect below)
  };

  useEffect(() => {
    if (!closing) return undefined;
    const dialog = getDialog();
    const done = () => { setClosing(false); setOpen(false); beaconRef.current?.focus({ preventScroll: true }); };
    if (!dialog) { done(); return undefined; }
    const onEnd = (event) => { if (event.target === dialog && event.animationName === 'arc-league-collapse') done(); };
    const fallback = setTimeout(done, 600); // never leave the dialog half-closed
    dialog.addEventListener('animationend', onEnd);
    return () => { dialog.removeEventListener('animationend', onEnd); clearTimeout(fallback); };
  }, [closing]);

  return (
    <>
      <button
        ref={beaconRef}
        type="button"
        className="arc-league-beacon"
        data-kind={kind}
        style={style}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t('لوحة صدارة البطولة: أفضل ١٠ في كل لعبة', 'Championship leaderboard: Top 10 in each game')}
        onClick={expand}
        data-open={open || undefined}
      >
        <span className="arc-league-beacon__pad" aria-hidden="true" />
        <span className="arc-league-beacon__core" aria-hidden="true"><Glyph name="trophy" size={22} /></span>
        <span className="arc-league-beacon__tag" aria-hidden="true">{t('أفضل ١٠', 'TOP 10')}</span>
      </button>

      <ArcadeDialog open={open} onCancel={close} labelledBy="arc-league-map-title" initialFocus={closeRef} className={`arc-league-dialog${closing ? ' arc-league-dialog--closing' : ''}`}>
        <div ref={sheetRef} className="holo-screen">
          <span className="holo-screen__frame" aria-hidden="true"><i /><i /><i /><i /></span>
          <header className="holo-screen__head">
            <span className="holo-emblem" aria-hidden="true"><Glyph name="trophy" size={22} /></span>
            <div className="holo-screen__titles">
              <p className="holo-screen__kicker">{t('لوحة الصدارة · أفضل ١٠', 'Leaderboard · Top 10')}</p>
              <h2 id="arc-league-map-title" className="holo-screen__title">{t(COMPETITION.name)}</h2>
              <p className="holo-screen__meta">
                <span className="holo-live"><i aria-hidden="true" />{t('مباشر', 'Live')}</span>
                <span>{t(`باقي ${COMPETITION.daysLeft} أيام`, `${COMPETITION.daysLeft} days left`)}</span>
                <span>{t('تحديث يومي', 'Updated daily')}: {t(COMPETITION.lastUpdate)}</span>
              </p>
            </div>
            <ArcadeButton ref={closeRef} variant="quiet" icon="close" label={t('تصغير لوحة الصدارة', 'Minimise the leaderboard')} onClick={close} className="holo-screen__close" />
          </header>
          <LeagueBoard view="live" gameId={gameId} onSelectGame={setGameId} idPrefix="arc-league-map" compact playerNick={nick} />
          <footer className="holo-screen__foot">
            <form className="holo-nick" onSubmit={(event) => event.preventDefault()}>
              <label htmlFor="arc-league-nick">{t('اسمك في اللوحة (للتجربة)', 'Your name on the board (to try it)')}</label>
              <input
                id="arc-league-nick" type="text" value={draft} onChange={(event) => setDraft(event.target.value)}
                maxLength={NICK_MAX + 4} autoComplete="nickname" spellCheck="false" dir="auto"
                placeholder={t('اكتب اسمًا مستعارًا', 'Type a nickname')}
                aria-invalid={nickInvalid || undefined} aria-describedby="arc-league-nick-hint"
              />
              <span id="arc-league-nick-hint" className="holo-nick__hint" data-error={nickInvalid || undefined}>
                {nickInvalid
                  ? t(`من ${NICK_MIN} إلى ${NICK_MAX} حرفًا: حروف وأرقام و _ فقط.`, `${NICK_MIN}–${NICK_MAX} characters: letters, digits and _ only.`)
                  : t('يُحفظ على هذا الجهاز فقط.', 'Saved on this device only.')}
              </span>
            </form>
            <Badge tone="dev" icon="flask">{t('نموذج أولي · بيانات تجريبية', 'Prototype · sample data')}</Badge>
          </footer>
        </div>
      </ArcadeDialog>
    </>
  );
}
