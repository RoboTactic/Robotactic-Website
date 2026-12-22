import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import ArcadeButton from '../components/ArcadeButton/ArcadeButton';
import ArcadeIcon from '../components/ArcadeIcon/ArcadeIcon';
import Mascot from '../components/Mascot/Mascot';
import { ARCADE_GAMES } from '../data/games';
import { useArcadeTitle } from '../hooks/useArcadeTitle';
import { useLanguage } from '../../services/api/publicContentLanguage';
import { useFeatureVisibility } from '../../services/api/FeatureVisibility';
import { leagueBoard, leagueStanding } from './leagueApi';
import { GAME_TOTAL_MAX, LEVEL_COUNT, formatPlaySeconds, movementOf, resultsNotice, rowName, standingLine, updateLine } from './boardView';
import { LEAGUE, problemText } from './leagueText';
import { MID, SLIM, TALL, WIDE, WIDE_MOST, WIDE_ROAD_PATH, mascotLine, raceOver, roadRows, rowKey, tallHeight, tallRoadPath, tallSpots, wideSpots } from './roadBoard';
import factoryIcon from '../assets/world3d/factory-base.webp';
import pairsIcon from '../assets/world3d/pairs-base.webp';
import labIcon from '../assets/world3d/lab-base.webp';
import circuitIcon from '../assets/world3d/circuit-base.webp';
import recallIcon from '../assets/world3d/recall-base.webp';
import snakeIcon from '../assets/world3d/snake-base.webp';
import factoryLit from '../assets/world3d/factory-lit.webp';
import pairsLit from '../assets/world3d/pairs-lit.webp';
import labLit from '../assets/world3d/lab-lit.webp';
import circuitLit from '../assets/world3d/circuit-lit.webp';
import recallLit from '../assets/world3d/recall-lit.webp';
import snakeLit from '../assets/world3d/snake-lit.webp';
import treeArt from '../assets/world3d/tree.webp';
import bushArt from '../assets/world3d/bush.webp';

/*
  League leaderboards, /arcade/league: one leaderboard per game, ranked by the game total (owner request of
  2026-12-22, migration 033): each player's best result at each of the five levels, added up (up to 5000), then total
  play time in 0.1 s; equal on both is the same place. The Top 10, all players tied at 10th included.
  The board is a road in the Arcade world (owner direction of 2026-12-22; roadBoard.js): the places stand along a road
  that ends at the chosen game's building, first place nearest to it, each with a sign for the name and points. The
  order, places and points are the server's; the road only places them. Wide: a winding road, a picture like the World
  Map (it never mirrors). Tablet: the road down the centre, signs on either side. Phone: the road down the reading
  side, one place a row. The mascot beside the road
  speaks about the player on this device, from the board's own numbers.
  The board is live; each sign shows the movement since the latest daily copy. Nicknames only; a hidden or deleted
  player shows a neutral label. The player on this device is marked "You" in lime, and stands after the list when
  below it.
  F-2a (docs/league-f2a-decisions.md): after the end the page says where the results stand (closing pending,
  provisional, official). Provisional: the closing copy, without gold, silver and bronze. Official: the official
  copy's places 1–3, names as they were when confirmed (D45, D46), and the player's own row.
*/
export const GAME_ICONS = Object.freeze({ 'robo-factory': factoryIcon, 'robo-pairs': pairsIcon, 'face-lab': labIcon, 'circuit-rush': circuitIcon, 'robo-recall': recallIcon, 'robo-snake': snakeIcon });
const GAMES = ARCADE_GAMES.filter((game) => Object.hasOwn(GAME_ICONS, game.id));
const GAME_BUILDINGS = Object.freeze({ 'robo-factory': factoryLit, 'robo-pairs': pairsLit, 'face-lab': labLit, 'circuit-rush': circuitLit, 'robo-recall': recallLit, 'robo-snake': snakeLit });
const TONES = ['gold', 'silver', 'bronze'];

function Movement({ value }) {
  const { t } = useLanguage();
  const movement = movementOf(value);
  if (!movement) return null;
  return <span className="lg-board__move" data-move={value} title={t(movement.label)}><span aria-hidden="true">{movement.sign}</span><span className="sr-only">{t(movement.label)}</span></span>;
}

/*
  A nickname in its own direction (bdi). When the sign is too narrow for it, it becomes a button that opens the whole
  name over the sign: on hover, on keyboard focus and on a tap; Escape or a tap elsewhere closes it. The whole name is
  always in the text, so a screen reader never depends on this.
*/
function Nickname({ children }) {
  const ref = useRef(null);
  const [cut, setCut] = useState(false);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const element = ref.current;
    const measure = () => setCut(element.scrollWidth > element.clientWidth + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [children, cut]);
  useEffect(() => {
    if (!open) return undefined;
    // Escape closes the name only, not the cup's dialog around it.
    const onKey = (event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); } };
    const onPress = (event) => { if (!ref.current?.parentElement.contains(event.target)) setOpen(false); };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPress);
    return () => { document.removeEventListener('keydown', onKey, true); document.removeEventListener('pointerdown', onPress); };
  }, [open]);
  // The sign grew and the name fits again: nothing is left open behind it.
  useEffect(() => { if (!cut) setOpen(false); }, [cut]);
  if (!cut) return <bdi ref={ref}>{children}</bdi>;
  return (
    <button type="button" className="lg-name" data-open={open || undefined} onClick={() => setOpen(true)}
      onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onPointerEnter={(event) => { if (event.pointerType === 'mouse') setOpen(true); }}
      onPointerLeave={(event) => { if (event.pointerType === 'mouse' && document.activeElement !== event.currentTarget) setOpen(false); }}>
      <bdi ref={ref}>{children}</bdi>
      <bdi className="lg-name__full" aria-hidden="true">{children}</bdi>
    </button>
  );
}

// The player on a row: the nickname or a neutral label, the "You" mark and the movement since the daily copy.
function RowName({ row, className }) {
  const { t } = useLanguage();
  const name = rowName(row);
  return (
    <span className={className}>
      {name.nickname ? <Nickname>{name.nickname}</Nickname> : <em>{t(name.label)}</em>}
      {row.you && <span className="lg-board__you">{t('أنت', 'You')}</span>}
      <Movement value={row.movement} />
    </span>
  );
}

// One place on the road: the marker with its number, and its sign (name, points, levels and play time, as the server gave them).
function Marker({ row, index, plain, side, style }) {
  const { t } = useLanguage();
  return (
    <li className="lg-road__bot" data-tone={plain ? undefined : TONES[row.place - 1]} data-you={row.you || undefined} data-below={row.below || undefined} data-side={side} style={{ ...style, '--lg-i': index }}>
      <span className="lg-road__face"><span className="sr-only">{t('المركز', 'Place')} </span><bdi>{row.place}</bdi></span>
      <span className="lg-road__sign">
        <RowName row={row} className="lg-board__name" />
        <span className="lg-road__points"><bdi dir="ltr">{row.points.toLocaleString('en-US')}</bdi> <small>{t('نقطة', 'pts')}</small></span>
        <span className="lg-road__meta">
          <span><bdi dir="ltr">{row.levelsPlayed} / {LEVEL_COUNT}</bdi> {t('مستويات', 'levels')}</span>
          <span><bdi dir="ltr">{formatPlaySeconds(row.playTimeMs)}</bdi> {t('ث', 's')}<span className="sr-only"> {t('زمن اللعب', 'play time')}</span></span>
        </span>
      </span>
    </li>
  );
}

/*
  Which road fits the board's own width, so the page and the cup's dialog each get their own:
  wide (a desktop): the winding road; mid (a tablet, the dialog): the road down the centre, signs on either side;
  tall (a phone): the road down the reading side, signs beside it; slim (the narrowest phones): the same, taller rows.
*/
const WIDE_FROM = 880;
const MID_FROM = 560;
const TALL_FROM = 310;
function useRoadLayout(ref) {
  const [layout, setLayout] = useState(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const measure = () => {
      const width = element.clientWidth;
      setLayout(width >= WIDE_FROM ? 'wide' : width >= MID_FROM ? 'mid' : width >= TALL_FROM ? 'tall' : 'slim');
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return layout;
}

// The scenery beside the road, the World Map's own trees and bushes. Percentages of the scene; decoration only.
const WIDE_PROPS = [
  { art: treeArt, left: '1.5%', top: '1.5%', width: '6%' },
  { art: treeArt, left: '4%', top: '59%', width: '6.5%' },
  { art: treeArt, left: '56%', top: '56%', width: '5%' },
  { art: treeArt, left: '92%', top: '38%', width: '6%' },
  { art: bushArt, left: '15.5%', top: '34%', width: '4.6%' },
  { art: bushArt, left: '39%', top: '90%', width: '5.5%' },
  { art: bushArt, left: '1%', top: '86%', width: '5%' },
];
const MID_PROPS = [
  { art: treeArt, left: '4%', top: '3%', width: '64px' },
  { art: bushArt, right: '6%', top: '8%', width: '56px' },
  { art: treeArt, right: '3px', top: '37%', width: '46px' },
  { art: bushArt, left: '4px', top: '57%', width: '42px' },
  { art: treeArt, left: '3px', top: '77%', width: '46px' },
  { art: bushArt, right: '4px', top: '93%', width: '42px' },
];

// The road, the building it leads to, the places on it, and the mascot standing beside it.
function RoadScene({ board, standing, game, gameInfo, plain }) {
  const { t } = useLanguage();
  const ref = useRef(null);
  const fits = useRoadLayout(ref);
  const rows = roadRows(board);
  // While the next game's rows are on their way the scene keeps its height, so the page below it does not jump.
  const [lastCount, setLastCount] = useState(0);
  const count = board ? rows.length : lastCount;
  useEffect(() => { if (board) setLastCount(rows.length); }, [board, rows.length]);
  const layout = fits === 'wide' && count > WIDE_MOST ? 'mid' : fits;
  const wide = layout === 'wide';
  const spec = layout === 'mid' ? MID : layout === 'slim' ? SLIM : TALL;
  const line = mascotLine(board, standing);
  const said = t(line.text);
  const spots = wide ? wideSpots(rows.length) : tallSpots(rows.length, spec);
  const height = tallHeight(count, spec);
  const path = wide ? WIDE_ROAD_PATH : tallRoadPath(count, spec);
  const place = (index) => {
    if (wide) return { left: `${spots[index].left}%`, top: `${spots[index].top}%` };
    const sway = `${(spots[index].x - spec.lane / 2).toFixed(1)}px`;
    const at = { '--lg-dx': sway, top: spots[index].y };
    return layout === 'mid' ? { ...at, left: `calc(50% + ${sway})` } : { ...at, insetInlineStart: spots[index].x };
  };
  return (
    <div ref={ref} className="lg-road" data-layout={layout === 'slim' ? 'tall' : layout ?? undefined} data-slim={layout === 'slim' || undefined}>
      {layout && (
        <div className="lg-road__scene">
          <div className="lg-road__stage" style={wide ? undefined : { blockSize: height }}>
            <svg className="lg-road__way" aria-hidden="true" {...(wide ? { viewBox: `0 0 ${WIDE.width} ${WIDE.height}` } : { viewBox: `0 0 ${spec.lane} ${height}`, width: spec.lane, height })}>
              <path className="lg-road__shade" d={path} /><path className="lg-road__edge" d={path} /><path className="lg-road__tar" d={path} /><path className="lg-road__dash" d={path} />
            </svg>
            {(wide ? WIDE_PROPS : layout === 'mid' ? MID_PROPS : []).map(({ art, ...at }, index) => <img key={index} className="lg-road__prop" src={art} alt="" style={at} />)}
            <span className="lg-road__light" aria-hidden="true" />
            <img className="lg-road__building" src={GAME_BUILDINGS[game]} alt="" key={game} />
            <ol className="lg-road__list" aria-label={t(`ترتيب اللاعبين في «${t(gameInfo.name)}»، من الأول`, `The places in ${t(gameInfo.name)}, first place first`)}>
              {rows.map((row, index) => (
                <Marker key={rowKey(row, index)} row={row} index={index} plain={plain} side={wide ? (spots[index].beside ? 'right' : undefined) : layout === 'mid' ? (index % 2 ? 'b' : 'a') : undefined} style={place(index)} />
              ))}
            </ol>
          </div>
          <div className="lg-road__guide">
            <Mascot expression={line.mood} glow={false} greet className="lg-road__mascot" />
            <p className="lg-road__say" key={said}>{said}</p>
          </div>
        </div>
      )}
    </div>
  );
}

// The player's own standing in this game: their row on the board, with the levels still to play. Only for a player on this device.
// While the next game's standing is on its way the panel keeps its space, unseen (pending). Once the race is over nothing here asks to play.
function Standing({ standing, gameInfo, over, pending }) {
  const { t } = useLanguage();
  const line = standingLine(standing, gameInfo.name);
  if (!line || (over && line.text)) return null;
  return (
    <section className="lg-standing" aria-labelledby="lg-standing-title" style={pending ? { visibility: 'hidden' } : undefined}>
      <h2 id="lg-standing-title" className="lg-standing__title">{t(`ترتيبك في «${t(gameInfo.name)}»`, `Your standing in ${t(gameInfo.name)}`)}</h2>
      {line.text ? <p className="lg-standing__text">{t(line.text)}</p> : (
        <dl className="lg-standing__facts">
          <div><dt>{t('المركز', 'Place')}</dt><dd><bdi dir="ltr">{line.place.toLocaleString('en-US')}</bdi> <Movement value={standing.movement} /></dd></div>
          <div><dt>{t('مجموع اللعبة', 'Game total')}</dt><dd><bdi dir="ltr">{line.total.toLocaleString('en-US')} / {GAME_TOTAL_MAX.toLocaleString('en-US')}</bdi></dd></div>
          <div><dt>{t('زمن اللعب', 'Play time')}</dt><dd><bdi dir="ltr">{line.seconds}</bdi> {t('ث', 's')}</dd></div>
          <div><dt>{t('المستويات', 'Levels')}</dt><dd><bdi dir="ltr">{line.levels} / {LEVEL_COUNT}</bdi></dd></div>
        </dl>
      )}
      <p className="lg-standing__note">{standing?.results === 'final'
        ? t('ترتيبك الرسمي النهائي في اللعبة: مجموع أفضل نتيجة لك في المستويات الخمسة.', 'Your official final standing in the game: the sum of your best result at each of the five levels.')
        : standing?.results === 'provisional'
          ? t('ترتيبك في نسخة الإغلاق المؤقتة، بانتظار التحقق.', 'Your standing in the provisional closing copy, pending verification.')
          : over ? t('مجموع أفضل نتيجة لك في المستويات الخمسة.', 'The sum of your best result at each of the five levels.')
          : t('مجموع أفضل نتيجة لك في المستويات الخمسة. العب المستويات الباقية أو حسّن نتيجتك لترفع مجموعك.', 'The sum of your best result at each of the five levels. Play the remaining levels or beat your result to raise your total.')}</p>
    </section>
  );
}

const REFRESH_MS = 60_000;

/*
  The leaderboard itself, on its own page and in the city's cup (LeagueTrophy.jsx). choice: { game }, which may be
  missing or unknown; onChoose gets the next one. It reads the server again every minute while the page is visible,
  and at once when the visitor comes back to it; the rows on screen stay until the new ones are here.
*/
export function LeagueBoardView({ choice, onChoose }) {
  const { t, language } = useLanguage();
  // The chooser offers the games the website lists (Private Preview: discovery only). A board reached by its
  // direct link (?game=) works for any game, listed or not; with no game in the link, the first listed one.
  const { isListed, status } = useFeatureVisibility();
  const linked = GAMES.some((item) => item.id === choice.game) ? choice.game : null;
  const listedGames = GAMES.filter((item) => isListed(item.id) || item.id === linked);
  const game = linked ?? listedGames[0]?.id ?? null;
  const [state, setState] = useState({ key: null, board: null, problem: null });
  const [standing, setStanding] = useState({ game: null, value: null });
  const [refresh, setRefresh] = useState(0);
  const choose = (next) => onChoose({ game, ...next });

  useEffect(() => {
    const again = () => { if (!document.hidden) setRefresh((value) => value + 1); };
    const timer = window.setInterval(again, REFRESH_MS);
    document.addEventListener('visibilitychange', again);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', again); };
  }, []);

  useEffect(() => {
    if (!game) return undefined;
    let active = true;
    const key = game;
    setState((current) => (current.key === key && current.board ? current : { key, board: null, problem: null }));
    leagueBoard(game).then((board) => { if (active) setState({ key, board, problem: null }); },
      // A refresh that fails keeps the rows; their time says how old they are, and the next one tries again.
      (error) => { if (active) setState((current) => (current.board ? current : { key, board: null, problem: error.code })); });
    return () => { active = false; };
  }, [game, refresh]);

  useEffect(() => {
    if (!game) return undefined;
    let active = true;
    // A standing that cannot load is simply not shown: the board stays usable.
    leagueStanding(game).then((value) => { if (active) setStanding({ game, value }); },
      () => { if (active) setStanding((current) => (current.game === game ? current : { game, value: null })); });
    return () => { active = false; };
  }, [game, refresh]);

  const gameInfo = GAMES.find((item) => item.id === game);
  if (!gameInfo) {
    return <p className="lg-wait" role="status">{status === 'loading' ? t('جارٍ التحميل…', 'Loading…') : t('لا توجد ألعاب معروضة الآن.', 'No games are listed right now.')}</p>;
  }
  const update = updateLine(state.board, language);
  // The closing copy is provisional: no gold, silver and bronze, so it never reads as a winners' podium (F-2a).
  const provisional = state.board?.results === 'provisional';
  const official = state.board?.results === 'final';
  const notice = resultsNotice(state.board, language);
  const live = state.board?.results === 'live' && state.board.windowState === 'open';

  return (
    <div className="lg-boards__view">
      {notice && <p className="lg-results" data-state={notice.state} role="status"><ArcadeIcon name="info" size={20} /><span>{t(notice.text)}</span></p>}
      <nav className="lg-boards__games" aria-label={t('اختر لعبة', 'Choose a game')}>
        {listedGames.map((item) => (
          <button key={item.id} type="button" className="lg-boards__game" aria-pressed={item.id === game} onClick={() => choose({ game: item.id })}>
            <img src={GAME_ICONS[item.id]} alt="" width="40" height="40" loading="lazy" />
            <span>{t(item.name)}</span>
          </button>
        ))}
      </nav>
      <section className="lg-board" aria-labelledby="lg-board-title" aria-busy={!state.board && !state.problem}>
        <header className="lg-board__head">
          <img className="lg-board__icon" src={GAME_ICONS[game]} alt="" width="48" height="48" />
          <div className="lg-board__heading">
            <h2 id="lg-board-title" className="lg-board__title">{t(gameInfo.name)}</h2>
            <p className="lg-board__kind">{official ? t('النتائج الرسمية', 'Official results') : t('أفضل 10', 'Top 10')}</p>
          </div>
          {update && (
            <p className="lg-board__update" data-live={live || undefined}>
              {live ? <i className="lg-live-dot" aria-hidden="true" /> : <ArcadeIcon name="clock" size={16} />}<span>{t(update)}</span>
            </p>
          )}
        </header>
        <p className="lg-board__note">
          {t(`مجموع أفضل نتيجة لكل لاعب في المستويات الخمسة (حتى ${GAME_TOTAL_MAX.toLocaleString('en-US')} نقطة). عند التعادل يتقدّم الأقل زمن لعب.`, `The sum of each player’s best result at the five levels (up to ${GAME_TOTAL_MAX.toLocaleString('en-US')} points). On equal points, the shorter play time goes first.`)}
          {official && ` ${t('تُنشر المراكز الثلاثة الأولى؛ عند التعادل يتقاسم اللاعبون المركز.', 'The top three places are published; players equal on both share the place.')}`}
        </p>
        {state.problem && (
          <div className="lg-problem lg-problem--block" role="alert">
            <ArcadeIcon name="info" size={20} /><span>{t(problemText(state.problem))}</span>
            <ArcadeButton variant="secondary" onClick={() => setRefresh((value) => value + 1)}>{t('إعادة المحاولة', 'Try again')}</ArcadeButton>
          </div>
        )}
        {/* While a game's rows are on their way the scene stays, empty, and the mascot says so; the words here are for a screen reader. */}
        {!state.board && !state.problem && <p className="sr-only" role="status">{t('جارٍ التحميل…', 'Loading…')}</p>}
        {state.board && state.board.rows.length === 0 && (
          <p className="lg-board__empty">{raceOver(state.board)
            ? t('لا نتائج في هذه اللعبة.', 'No results in this game.')
            : t('لا نتائج في هذه اللعبة بعد. كن أول من يدخل اللوحة!', 'No results in this game yet. Be the first on the board!')}</p>
        )}
        {!state.problem && <RoadScene board={state.board} standing={standing.game === game ? standing.value : null} game={game} gameInfo={gameInfo} plain={provisional} />}
      </section>
      <Standing standing={standing.value} gameInfo={gameInfo} over={raceOver(state.board)} pending={standing.game !== game} />
      <p className="lg-boards__play">
        <Link to={`/arcade/${game}?mode=league`} className="lg-boards__link">{t(`العب «${t(gameInfo.name)}» الآن`, `Play ${t(gameInfo.name)} now`)}</Link>
      </p>
    </div>
  );
}

export default function LeagueBoards() {
  const { t } = useLanguage();
  useArcadeTitle(['لوحة الصدارة · الدوري | RoboTactic', 'Leaderboards · League | RoboTactic']);
  const [params, setParams] = useSearchParams();
  return (
    <div className="container lg-boards">
      <header className="lg-boards__head">
        <ArcadeButton to="/arcade" variant="quiet" icon="back" iconClassName="arc-flip-rtl" label={t('العودة إلى الألعاب', 'Back to the Arcade')} />
        <div>
          <p className="lg-gate__kicker"><ArcadeIcon name="clock" size={16} /> {t(LEAGUE)}</p>
          <h1 className="lg-boards__title">{t('لوحة الصدارة', 'Leaderboards')}</h1>
        </div>
      </header>
      <LeagueBoardView choice={{ game: params.get('game') }} onChoose={(next) => setParams(next, { replace: true })} />
    </div>
  );
}
