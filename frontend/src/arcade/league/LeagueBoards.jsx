import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import ArcadeButton from '../components/ArcadeButton/ArcadeButton';
import ArcadeIcon from '../components/ArcadeIcon/ArcadeIcon';
import { ARCADE_GAMES } from '../data/games';
import { useArcadeTitle } from '../hooks/useArcadeTitle';
import { useLanguage } from '../../services/api/publicContentLanguage';
import { useFeatureVisibility } from '../../services/api/FeatureVisibility';
import { leagueBoard, leagueFinal, leagueStanding } from './leagueApi';
import { BOARD_LEVELS, formatPlaySeconds, movementOf, pickLevel, resultsNotice, rowName, standingLine, updateLine } from './boardView';
import { LEAGUE, problemText } from './leagueText';
import factoryIcon from '../assets/world3d/factory-base.webp';
import pairsIcon from '../assets/world3d/pairs-base.webp';
import labIcon from '../assets/world3d/lab-base.webp';
import circuitIcon from '../assets/world3d/circuit-base.webp';
import recallIcon from '../assets/world3d/recall-base.webp';
import snakeIcon from '../assets/world3d/snake-base.webp';

/*
  League leaderboards (Stage F-1), /arcade/league: one leaderboard per game, with a level selector (the five
  levels, Trainee first) and the Top 10 of the chosen level, all players tied at 10th included (OD-1, C49,
  C51). The board is live (migration 031), ranked by the server: points, then play time in 0.1 s; equal on both is the
  same place. Each row shows its movement since the latest daily copy.
  Nicknames only; a hidden or deleted player shows a neutral label. The player on this device is marked "You",
  with their place below the Top 10 when they are not in it, and sees their own overall standing and game
  total ranked the same way (OD-2): never anyone else's. There is no all-levels board.
  The layout follows the leaderboard prototype (prototypes/league/LeaguePreview.jsx): the World Map's
  buildings as game choices and gold, silver and bronze for the first three; its sample data is not used.
  F-2a (docs/league-f2a-decisions.md): after the end the page says where the results stand (closing pending,
  provisional, official). Once official, each game shows its official podium (places 1–3 by game total, ties
  shared, names as they were when confirmed; D45, D46); the level boards keep the closing copy, labelled. The
  closing copy never shows a podium.
*/
export const GAME_ICONS = Object.freeze({ 'robo-factory': factoryIcon, 'robo-pairs': pairsIcon, 'face-lab': labIcon, 'circuit-rush': circuitIcon, 'robo-recall': recallIcon, 'robo-snake': snakeIcon });
const GAMES = ARCADE_GAMES.filter((game) => Object.hasOwn(GAME_ICONS, game.id));
const TONES = ['gold', 'silver', 'bronze'];

function Movement({ value }) {
  const { t } = useLanguage();
  const movement = movementOf(value);
  if (!movement) return null;
  return <span className="lg-board__move" data-move={value} title={t(movement.label)}><span aria-hidden="true">{movement.sign}</span><span className="sr-only">{t(movement.label)}</span></span>;
}

function BoardRow({ row }) {
  const { t } = useLanguage();
  const name = rowName(row);
  return (
    <li className="lg-board__row" data-tone={TONES[row.place - 1]} data-you={row.you || undefined}>
      <span className="lg-board__place"><span className="sr-only">{t('المركز', 'Place')} </span><bdi>{row.place}</bdi></span>
      <span className="lg-board__name">
        {name.nickname ? <bdi>{name.nickname}</bdi> : <em>{t(name.label)}</em>}
        {row.you && <span className="lg-board__you">{t('أنت', 'You')}</span>}
        <Movement value={row.movement} />
      </span>
      <span className="lg-board__points"><bdi dir="ltr">{row.points.toLocaleString('en-US')}</bdi><span className="sr-only"> {t('نقطة', 'points')}</span></span>
      <span className="lg-board__time"><bdi dir="ltr">{formatPlaySeconds(row.playTimeMs)}</bdi> {t('ث', 's')}<span className="sr-only"> {t('زمن اللعب', 'play time')}</span></span>
    </li>
  );
}

// The official podium of this game (F-2a, D45): places 1–3, ties shared; empty places are simply absent (C21).
function Podium({ podium, gameInfo }) {
  const { t } = useLanguage();
  if (!podium) return null;
  return (
    <section className="lg-board lg-podium" aria-labelledby="lg-podium-title">
      <h2 id="lg-podium-title" className="lg-board__title">{t(`النتائج الرسمية · ${t(gameInfo.name)}`, `Official results · ${t(gameInfo.name)}`)}</h2>
      <p className="lg-board__note">{t('المراكز الثلاثة الأولى بمجموع اللعبة (أفضل نتيجة في كل مستوى). عند التعادل في النقاط والزمن يتقاسم اللاعبون المركز.', 'The top three by game total (the best result at each level). Players equal on points and play time share the place.')}</p>
      {podium.length === 0 ? <p className="lg-board__empty">{t('لا يوجد لاعبون مؤهلون في هذه اللعبة.', 'No eligible players in this game.')}</p> : (
        <ol className="lg-board__list">
          {podium.map((row, index) => {
            const name = rowName(row);
            return (
              <li key={`${row.place}-${index}`} className="lg-board__row" data-tone={TONES[row.place - 1]}>
                <span className="lg-board__place"><span className="sr-only">{t('المركز', 'Place')} </span><bdi>{row.place}</bdi></span>
                <span className="lg-board__name">{name.nickname ? <bdi>{name.nickname}</bdi> : <em>{t(name.label)}</em>}</span>
                <span className="lg-board__points"><bdi dir="ltr">{row.totalPoints.toLocaleString('en-US')} / 5,000</bdi><span className="sr-only"> {t('نقطة', 'points')}</span></span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

// The player's own overall standing in this game (OD-2): only shown to a player on this device.
function Standing({ standing, gameInfo }) {
  const { t } = useLanguage();
  const line = standingLine(standing, gameInfo.name);
  if (!line) return null;
  return (
    <section className="lg-standing" aria-labelledby="lg-standing-title">
      <h2 id="lg-standing-title" className="lg-standing__title">{t(`ترتيبك في «${t(gameInfo.name)}»`, `Your standing in ${t(gameInfo.name)}`)}</h2>
      {line.text ? <p className="lg-standing__text">{t(line.text)}</p> : (
        <dl className="lg-standing__facts">
          <div><dt>{t('المركز', 'Place')}</dt><dd><bdi dir="ltr">{line.place.toLocaleString('en-US')}</bdi> <Movement value={standing.movement} /></dd></div>
          <div><dt>{t('مجموع اللعبة', 'Game total')}</dt><dd><bdi dir="ltr">{line.total.toLocaleString('en-US')} / 5,000</bdi></dd></div>
          <div><dt>{t('زمن اللعب', 'Play time')}</dt><dd><bdi dir="ltr">{line.seconds}</bdi> {t('ث', 's')}</dd></div>
          <div><dt>{t('المستويات', 'Levels')}</dt><dd><bdi dir="ltr">{line.levels} / 5</bdi></dd></div>
        </dl>
      )}
      <p className="lg-standing__note">{standing?.results === 'final'
        ? t('ترتيبك الرسمي النهائي في اللعبة: مجموع أفضل نتيجة لك في المستويات الخمسة. يظهر لك وحدك.', 'Your official final standing in the game: the sum of your best result at each of the five levels. Only you see it.')
        : standing?.results === 'provisional'
          ? t('ترتيبك في نسخة الإغلاق المؤقتة، بانتظار التحقق.', 'Your standing in the provisional closing copy, pending verification.')
          : t('مجموع أفضل نتيجة لك في المستويات الخمسة. يحدّد المجموع الترتيب النهائي في اللعبة.', 'The sum of your best result at each of the five levels. The game total decides the final standings.')}</p>
    </section>
  );
}

const REFRESH_MS = 60_000;

/*
  The leaderboard itself, on its own page and in the city's cup (LeagueTrophy.jsx). choice: { game, level }, either may
  be missing or unknown; onChoose gets the next pair. It reads the server again every minute while the page is visible,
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
  const level = pickLevel(choice.level);
  const [state, setState] = useState({ key: null, board: null, problem: null });
  const [standing, setStanding] = useState({ game: null, value: null });
  const [podium, setPodium] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const choose = (next) => onChoose({ game, level, ...next });

  useEffect(() => {
    const again = () => { if (!document.hidden) setRefresh((value) => value + 1); };
    const timer = window.setInterval(again, REFRESH_MS);
    document.addEventListener('visibilitychange', again);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', again); };
  }, []);

  useEffect(() => {
    if (!game) return undefined;
    let active = true;
    const key = `${game}/${level}`;
    setState((current) => (current.key === key && current.board ? current : { key, board: null, problem: null }));
    leagueBoard(game, level).then((board) => { if (active) setState({ key, board, problem: null }); },
      // A refresh that fails keeps the rows; their time says how old they are, and the next one tries again.
      (error) => { if (active) setState((current) => (current.board ? current : { key, board: null, problem: error.code })); });
    return () => { active = false; };
  }, [game, level, refresh]);

  useEffect(() => {
    if (!game) return undefined;
    let active = true;
    // A standing that cannot load is simply not shown: the board stays usable.
    leagueStanding(game).then((value) => { if (active) setStanding({ game, value }); }, () => {});
    return () => { active = false; };
  }, [game, refresh]);

  // The official podium, only once the results are final (the board says so). A podium that cannot load is not shown.
  const final = state.board?.results === 'final';
  useEffect(() => {
    if (!game || !final) { setPodium(null); return undefined; }
    let active = true;
    leagueFinal(game).then((value) => { if (active) setPodium(value.podium ?? null); }, () => { if (active) setPodium(null); });
    return () => { active = false; };
  }, [game, final, refresh]);

  const gameInfo = GAMES.find((item) => item.id === game);
  if (!gameInfo) {
    return <p className="lg-wait" role="status">{status === 'loading' ? t('جارٍ التحميل…', 'Loading…') : t('لا توجد ألعاب معروضة الآن.', 'No games are listed right now.')}</p>;
  }
  const youBelow = state.board?.you && !state.board.rows.some((row) => row.you) ? state.board.you : null;
  const update = updateLine(state.board, language);
  const notice = resultsNotice(state.board, language);

  return (
    <div className="lg-boards__view">
      {notice && <p className="lg-results" data-state={notice.state} role="status"><ArcadeIcon name="info" size={20} /><span>{t(notice.text)}</span></p>}
      <nav className="lg-boards__games" aria-label={t('اختر لعبة', 'Choose a game')}>
        {listedGames.map((item) => (
          <button key={item.id} type="button" className="lg-boards__game" aria-pressed={item.id === game} onClick={() => choose({ game: item.id })}>
            <img src={GAME_ICONS[item.id]} alt="" width="44" height="44" loading="lazy" />
            <span>{t(item.name)}</span>
          </button>
        ))}
      </nav>
      <div className="lg-boards__levels" role="group" aria-label={t('المستوى', 'Level')}>
        {BOARD_LEVELS.map((item) => (
          <button key={item.id} type="button" className="lg-boards__level" aria-pressed={item.id === level} onClick={() => choose({ level: item.id })}>{t(item.name)}</button>
        ))}
      </div>

      {final && <Podium podium={podium} gameInfo={gameInfo} />}
      <section className="lg-board" aria-labelledby="lg-board-title" aria-busy={!state.board && !state.problem}>
        <h2 id="lg-board-title" className="lg-board__title">
          {t(gameInfo.name)} · {t(BOARD_LEVELS.find((item) => item.id === level).name)} · {t('أفضل 10', 'Top 10')}
        </h2>
        {update && <p className="lg-board__update">{state.board.results === 'live' && state.board.windowState === 'open' ? <i className="lg-live-dot" aria-hidden="true" /> : <ArcadeIcon name="clock" size={16} />}<span>{t(update)}</span></p>}
        <p className="lg-board__note">
          {t('أفضل نتيجة لكل لاعب في هذا المستوى (حتى 1000 نقطة). عند التعادل يتقدّم الأقل زمن لعب.', 'Each player’s best result at this level (up to 1000 points). On equal points, the shorter play time goes first.')}
        </p>
        {state.problem && (
          <div className="lg-problem lg-problem--block" role="alert">
            <ArcadeIcon name="info" size={20} /><span>{t(problemText(state.problem))}</span>
            <ArcadeButton variant="secondary" onClick={() => setRefresh((value) => value + 1)}>{t('إعادة المحاولة', 'Try again')}</ArcadeButton>
          </div>
        )}
        {!state.board && !state.problem && <p className="lg-wait" role="status">{t('جارٍ التحميل…', 'Loading…')}</p>}
        {state.board && state.board.rows.length === 0 && (
          <p className="lg-board__empty">{t('لا نتائج في هذا المستوى بعد. كن أول من يدخل اللوحة!', 'No results at this level yet. Be the first on the board!')}</p>
        )}
        {state.board && state.board.rows.length > 0 && (
          <>
            <div className="lg-board__cols" aria-hidden="true">
              <span>#</span><span>{t('اللاعب', 'Player')}</span><span>{t('النقاط', 'Points')}</span><span>{t('زمن اللعب', 'Play time')}</span>
            </div>
            <ol className="lg-board__list">{state.board.rows.map((row, index) => <BoardRow key={`${row.place}-${index}`} row={row} />)}</ol>
          </>
        )}
        {youBelow && (
          <div className="lg-board__mine">
            <p>{t('ترتيبك', 'Your place')}</p>
            <ol className="lg-board__list" start={youBelow.place}><BoardRow row={youBelow} /></ol>
          </div>
        )}
      </section>
      <Standing standing={standing.game === game ? standing.value : null} gameInfo={gameInfo} />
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
      <LeagueBoardView choice={{ game: params.get('game'), level: params.get('level') }} onChoose={(next) => setParams(next, { replace: true })} />
    </div>
  );
}
