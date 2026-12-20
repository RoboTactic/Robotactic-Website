import { useRef, useState } from 'react';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import Badge from '../../components/Badge/Badge';
import Mascot from '../../components/Mascot/Mascot';
import { useArcadeTitle } from '../../hooks/useArcadeTitle';
import { useArcade, useReducedMotion } from '../../state/useArcade';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import { BOARDS, COMPETITION, LEAGUE_GAMES } from './mockData';
import { isRankable, placePlayer, playerPoints } from './localEntry';
import factoryIcon from '../../assets/world3d/factory-base.webp';
import pairsIcon from '../../assets/world3d/pairs-base.webp';
import labIcon from '../../assets/world3d/lab-base.webp';
import circuitIcon from '../../assets/world3d/circuit-base.webp';
import recallIcon from '../../assets/world3d/recall-base.webp';
import snakeIcon from '../../assets/world3d/snake-base.webp';
import './league.css';
import './tournament.css';

/*
  PROTOTYPE — Competition leaderboard (visual design validation only).
  Route: /arcade/league-preview, registered only on the dev server (ArcadeApp.jsx). Mock data only
  (mockData.js): no backend, no scoring, no saved progress. Not linked from the Arcade.
  Six games, Robo Snake included (C71). Prizes are never shown on this player-facing screen; the one-prize-per-
  player allocation (C62) is computed for organisers in prizes.js.
*/

const DISPLAY_LIMIT = 10; // how many players a leaderboard shows (C49)
const PLACE_NAMES = [['الأول', '1st'], ['الثاني', '2nd'], ['الثالث', '3rd']];
const PLACE_TONES = ['gold', 'silver', 'bronze'];
const formatPoints = (value) => value.toLocaleString('en-US');
/* Each competition game's building from the World Map, as its selector icon. */
const GAME_ICONS = Object.freeze({ 'robo-factory': factoryIcon, 'robo-pairs': pairsIcon, 'face-lab': labIcon, 'circuit-rush': circuitIcon, 'robo-recall': recallIcon, 'robo-snake': snakeIcon });

/* Small pictograms used only here (drawn on the Arcade's 24 px stroke grid). */
function Glyph({ name, size = 20 }) {
  const paths = {
    trophy: 'M8 4h8v5a4 4 0 0 1-8 0Z M8 6H5.5a2.5 2.5 0 0 0 2.6 3.6 M16 6h2.5a2.5 2.5 0 0 1-2.6 3.6 M12 13v4 M8.5 20h7 M9.5 17h5v3h-5Z',
    one: 'M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18Z M10.5 8.5 12.5 7v10 M10 17h5',
    booth: 'M4 10h16 M5 10l1.5-5h11L19 10 M6 10v10h12V10 M10 20v-5h4v5',
    pulse: 'M3 12h4l2-5 4 10 2-5h6',
    flag: 'M5 21V4 M5 4h11l-2 3.5L16 11H5',
    crown: 'M4 17 5.5 8l4.5 4 2-6.5 2 6.5 4.5-4L20 17Z M4.5 20.5h15',
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={paths[name]} />
    </svg>
  );
}

/* Rank change since the previous daily update: text first, arrow as support. */
function Movement({ rank, prev }) {
  const { t } = useLanguage();
  if (prev == null) return <span className="arc-league-move arc-league-move--new">{t('جديد', 'New')}</span>;
  const diff = prev - rank;
  if (diff === 0) {
    return (
      <span className="arc-league-move arc-league-move--same">
        <span aria-hidden="true">–</span>
        <span className="sr-only">{t('بلا تغيير منذ أمس', 'No change since yesterday')}</span>
      </span>
    );
  }
  const up = diff > 0;
  return (
    <span className={`arc-league-move arc-league-move--${up ? 'up' : 'down'}`}>
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" focusable="false"><path d={up ? 'M5 1.5 9 8H1Z' : 'M5 8.5 1 2h8Z'} fill="currentColor" /></svg>
      <bdi aria-hidden="true">{Math.abs(diff)}</bdi>
      <span className="sr-only">{up ? t(`صعد ${diff} منذ أمس`, `Up ${diff} since yesterday`) : t(`نزل ${-diff} منذ أمس`, `Down ${-diff} since yesterday`)}</span>
    </span>
  );
}

function YouTag() {
  const { t } = useLanguage();
  return <span className="holo-you">{t('أنت', 'You')}</span>;
}

function Avatar({ nick, tone }) {
  return <span className={`holo-avatar holo-avatar--${tone}`} aria-hidden="true"><span>{Array.from(nick)[0]}</span></span>;
}

/*
  The Top 3 as floating holographic cards over a beam of light: 2nd, 1st, 3rd from the reading start,
  1st raised and a little larger. DOM order is 1, 2, 3 for reading; CSS places them. Each place keeps
  its number, its name and its metal, so colour is never the only signal.
*/
function Podium({ entries, final }) {
  const { t } = useLanguage();
  return (
    <ol className="holo-podium" aria-label={final ? t('المراكز الثلاثة الأولى النهائية', 'Final Top 3') : t('المراكز الثلاثة الأولى حتى الآن', 'Top 3 so far')}>
      {entries.map((entry, index) => {
        const tone = PLACE_TONES[index];
        return (
          <li key={entry.nick} className={`holo-place holo-place--${tone}`} data-you={entry.you || undefined}>
            <div className="holo-card">
              <span className="holo-card__rank" aria-hidden="true"><bdi>{index + 1}</bdi></span>
              {index === 0 && <span className="holo-card__crown" aria-hidden="true"><Glyph name="crown" size={18} /></span>}
              <Avatar nick={entry.nick} tone={tone} />
              <span className="holo-card__place">{t(PLACE_NAMES[index])}</span>
              <bdi className="holo-card__nick" dir="auto">{entry.nick}</bdi>
              {entry.you && <YouTag />}
              <span className="holo-card__points"><bdi>{formatPoints(entry.points)}</bdi><small>{t('نقطة', 'pts')}</small></span>
              {!final && <Movement rank={index + 1} prev={entry.prev} />}
            </div>
            <span className="holo-place__beam" aria-hidden="true" />
          </li>
        );
      })}
    </ol>
  );
}

/* Positions 4–10: one compact line each, with aligned columns for rank, player, points and change. */
function RankList({ entries, final }) {
  const { t } = useLanguage();
  return (
    <div className="holo-list" data-final={final || undefined}>
      <div className="holo-list__head" aria-hidden="true">
        <span>#</span>
        <span>{t('اللاعب', 'Player')}</span>
        <span>{t('النقاط', 'Points')}</span>
        {!final && <span>{t('التغيّر', 'Change')}</span>}
      </div>
      <ol className="holo-list__rows" start={4} aria-label={t('المراكز من ٤ إلى ١٠', 'Positions 4 to 10')}>
        {entries.map((entry, index) => {
          const rank = index + 4;
          return (
            <li key={entry.nick} className="holo-row" data-you={entry.you || undefined}>
              <span className="holo-row__rank"><bdi>{rank}</bdi></span>
              <span className="holo-row__player">
                <Avatar nick={entry.nick} tone="plain" />
                <span className="holo-row__nick"><bdi dir="auto">{entry.nick}</bdi></span>
                {entry.you && <YouTag />}
              </span>
              <span className="holo-row__points"><bdi>{formatPoints(entry.points)}</bdi></span>
              {!final && <span className="holo-row__move"><Movement rank={rank} prev={entry.prev} /></span>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/*
  The six competition games and the selected game's board: the Top 3 cards and positions 4–10, side by
  side on wide screens so the whole Top 10 reads at once. Shared by the preview page and the map overlay
  of the journey prototype; `idPrefix` keeps their element ids apart. Each game is shown by its own building from
  the World Map, so the selectors are recognisable at a glance.
*/
export function LeagueBoard({ view = 'live', gameId, onSelectGame, tabRefs: outerRefs, idPrefix = 'arc-league', compact = false, playerNick = null }) {
  const { t, dir } = useLanguage();
  const { record } = useArcade();
  const ownRefs = useRef([]);
  const tabRefs = outerRefs ?? ownRefs;
  const final = view === 'final';
  const game = LEAGUE_GAMES.find((item) => item.id === gameId);
  // A tester with a nickname is placed by their own best scores on this device (live view only).
  const points = playerNick && !final ? playerPoints(record, gameId) : null;
  const placed = placePlayer(BOARDS[gameId], playerNick && !final ? { nick: playerNick, points } : null, DISPLAY_LIMIT);
  const board = placed.entries;
  const youLine = !playerNick || final ? null
    : !isRankable(gameId) ? t(`لا تُحسب نقاط «${game.name[0]}» في هذا النموذج بعد، فلا يظهر فيها ترتيبك.`, `${game.name[1]} has no points in this prototype yet, so your rank can’t show here.`)
      : !points ? t(`العب «${game.name[0]}» وأكمل مستوى واحدًا على الأقل لتظهر هنا.`, `Play ${game.name[1]} and complete at least one level to appear here.`)
        : placed.rank <= DISPLAY_LIMIT ? t(`أنت في المركز ${placed.rank} بـ ${formatPoints(points)} نقطة.`, `You are in place ${placed.rank} with ${formatPoints(points)} points.`)
          : t(`ترتيبك الآن ${placed.rank} بـ ${formatPoints(points)} نقطة. ادخل أفضل ١٠ لتظهر في اللوحة.`, `You are in place ${placed.rank} with ${formatPoints(points)} points. Reach the Top 10 to appear on the board.`);
  const panelId = `${idPrefix}-panel`;

  // Tabs: arrow keys follow the reading direction; Home/End jump to the ends.
  const onTabKey = (event, index) => {
    const step = { ArrowRight: dir === 'rtl' ? -1 : 1, ArrowLeft: dir === 'rtl' ? 1 : -1 }[event.key];
    let next = null;
    if (step) next = (index + step + LEAGUE_GAMES.length) % LEAGUE_GAMES.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = LEAGUE_GAMES.length - 1;
    if (next === null) return;
    event.preventDefault();
    onSelectGame(LEAGUE_GAMES[next].id);
    tabRefs.current[next]?.focus();
  };

  return (
    <div className="holo-board" data-compact={compact || undefined}>
      <div className="holo-games" role="tablist" aria-label={t('لوحات الألعاب', 'Game leaderboards')}>
        {LEAGUE_GAMES.map((item, index) => {
          const selected = item.id === gameId;
          return (
            <button
              key={item.id}
              ref={(node) => { tabRefs.current[index] = node; }}
              type="button"
              role="tab"
              id={`${idPrefix}-tab-${item.id}`}
              aria-selected={selected}
              aria-controls={panelId}
              tabIndex={selected ? 0 : -1}
              className="holo-game"
              onClick={() => onSelectGame(item.id)}
              onKeyDown={(event) => onTabKey(event, index)}
            >
              <span className="holo-game__icon" aria-hidden="true"><img src={GAME_ICONS[item.id]} alt="" width="64" height="51" decoding="async" /></span>
              <span className="holo-game__name">{t(item.name)}</span>
            </button>
          );
        })}
      </div>

      <section id={panelId} role="tabpanel" aria-labelledby={`${idPrefix}-tab-${gameId}`} className="holo-stage" key={`${gameId}-${view}`}>
        <header className="holo-stage__head">
          <h2 className="holo-stage__title">{t(game.name)}</h2>
          <span className="holo-stage__state" data-final={final || undefined}>
            {final ? <><Glyph name="flag" size={14} />{t('الترتيب النهائي', 'Final standings')}</> : t('الثلاثة الأوائل مؤقتون حتى النهاية', 'Top 3 are provisional until the end')}
          </span>
        </header>
        <div className="holo-stage__body">
          <div className="holo-stage__top">
            <Podium entries={board.slice(0, 3)} final={final} />
          </div>
          <RankList entries={board.slice(3)} final={final} />
        </div>
        {youLine && <p className="holo-stage__you" role="status">{youLine}</p>}
        <p className="holo-stage__foot">
          {final
            ? t('الترتيب النهائي لأفضل ١٠ في هذه اللعبة، ثابت منذ نهاية البطولة.', 'The final Top 10 for this game, fixed since the championship ended.')
            : <>{t('تُعرض أفضل ١٠ مراكز', 'The Top 10 are shown')} · {t('الأسهم: التغيّر منذ تحديث أمس', 'Arrows: change since yesterday’s update')}</>}
        </p>
      </section>
    </div>
  );
}

export { GAME_ICONS, Glyph, Movement, Podium, RankList };

export default function LeaguePreview() {
  const { t } = useLanguage();
  const reduceMotion = useReducedMotion();
  const [view, setView] = useState('live');
  const [gameId, setGameId] = useState(LEAGUE_GAMES[0].id);
  const tabRefs = useRef([]);
  useArcadeTitle(['معاينة البطولة — ألعاب روبوتاكتيك | RoboTactic', 'Championship preview — RoboTactic Arcade | RoboTactic']);

  const final = view === 'final';

  return (
    <div className="container arc-league" data-view={view}>
      <header className="arc-league-hero">
        <ArcadeButton to="/arcade" variant="quiet" icon="back" iconClassName="arc-flip-rtl" label={t('العودة إلى الألعاب', 'Back to the Arcade')} className="arc-league-hero__back" />
        <div className="arc-league-hero__text">
          <p className="arc-overline">{t('دوري الأركيد · ٦ ألعاب', 'Arcade League · 6 games')}</p>
          <h1 className="arc-league-hero__title">{t(COMPETITION.name)}</h1>
          <p className="arc-league-hero__summary">
            {t('منافسة واحدة تجمع الألعاب الست، ولكل لعبة لوحتها الخاصة. العب، تقدّم، وتابع ترتيبك في كل لعبة.', 'One competition across all six games, each with its own leaderboard. Play, climb, and follow your position in every game.')}
          </p>
          <div className="arc-league-hero__proto">
            <Badge tone="dev" icon="flask">{t('نموذج أولي · بيانات تجريبية', 'Prototype · sample data')}</Badge>
            <fieldset className="arc-league-switch">
              <legend>{t('معاينة الحالة', 'Preview state')}</legend>
              {[['live', ['أثناء البطولة', 'During the championship']], ['final', ['بعد النهاية', 'After it ends']]].map(([value, label]) => (
                <label key={value} className="arc-league-switch__option">
                  <input type="radio" name="arc-league-view" value={value} checked={view === value} onChange={() => setView(value)} />
                  <span>{t(label)}</span>
                </label>
              ))}
            </fieldset>
          </div>
        </div>
        <div className="arc-league-hero__mascot">
          <Mascot greet={!reduceMotion} label={t('روبوت روبوتاكتيك', 'The RoboTactic robot')} />
        </div>
      </header>

      <section className="arc-league-status" aria-label={t('حالة البطولة', 'Championship status')}>
        <p className={`arc-league-status__state arc-league-status__state--${view}`}>
          {final ? <ArcadeIcon name="check" size={18} /> : <span className="arc-league-dot" aria-hidden="true" />}
          <strong>{final ? t('انتهت البطولة · النتائج النهائية', 'Championship ended · Final results') : t('البطولة جارية', 'Championship live')}</strong>
          {!final && <span>{t(`باقي ${COMPETITION.daysLeft} أيام`, `${COMPETITION.daysLeft} days left`)}</span>}
        </p>
        <dl className="arc-league-facts">
          <div><dt>{t('البداية', 'Starts')}</dt><dd>{t(COMPETITION.starts)}</dd></div>
          <div><dt>{t('النهاية', 'Ends')}</dt><dd>{t(COMPETITION.ends)}</dd></div>
          <div>
            <dt>{final ? t('الترتيب', 'Standings') : t('تحديث يومي', 'Updated daily')}</dt>
            <dd>{final ? t('نهائي في الألعاب الست', 'Final in all six games') : <>{t('آخر تحديث', 'Last update')}: {t(COMPETITION.lastUpdate)}</>}</dd>
          </div>
        </dl>
        <p className="arc-league-sample">{t('التواريخ والأسماء والنقاط بيانات تجريبية لهذا النموذج.', 'Dates, names and points are sample data for this prototype.')}</p>
      </section>

      {final && (
        <section className="arc-league-final" aria-labelledby="arc-league-final-title">
          <div className="arc-league-final__icon" aria-hidden="true"><Glyph name="trophy" size={28} /></div>
          <div>
            <h2 id="arc-league-final-title" className="arc-league-final__title">{t('انتهت البطولة', 'The championship is over')}</h2>
            <p>{t('الترتيب النهائي ثابت الآن في الألعاب الست. شكرًا لكل من لعب وتنافس.', 'The final standings are now fixed in all six games. Thanks to everyone who played and competed.')}</p>
          </div>
        </section>
      )}

      <LeagueBoard view={view} gameId={gameId} onSelectGame={setGameId} tabRefs={tabRefs} />

      <section className="arc-league-rules" aria-labelledby="arc-league-rules-title">
        <h2 id="arc-league-rules-title" className="arc-league-rules__title">{t('كيف تعمل البطولة', 'How the championship works')}</h2>
        <ul>
          <li><Glyph name="trophy" /><span><strong>{t('ست لوحات', 'Six leaderboards')}</strong>{t('لكل لعبة لوحتها: أفضل ١٠ لاعبين، والثلاثة الأوائل في الصدارة.', 'Each game has its own: the Top 10 players, with the Top 3 on the podium.')}</span></li>
          <li><Glyph name="pulse" /><span><strong>{t('أفضل ما لديك يُحتسب', 'Your best counts')}</strong>{t('نقاطك في لعبة هي مجموع أفضل نتيجة لك في مستوياتها الثلاثة.', 'Your points in a game are the sum of your best result in its three levels.')}</span></li>
          <li><Glyph name="flag" /><span><strong>{t('تحديث يومي', 'Daily update')}</strong>{t('تتحدّث اللوحات مرة يوميًا عند منتصف الليل بتوقيت الرياض.', 'Leaderboards update once a day, at midnight Riyadh time.')}</span></li>
        </ul>
      </section>
    </div>
  );
}
