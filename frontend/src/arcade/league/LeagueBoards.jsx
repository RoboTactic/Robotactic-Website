import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import ArcadeButton from '../components/ArcadeButton/ArcadeButton';
import ArcadeIcon from '../components/ArcadeIcon/ArcadeIcon';
import { ARCADE_GAMES, ARCADE_LEVELS } from '../data/games';
import { formatDuration } from '../services/stopwatch';
import { useArcadeTitle } from '../hooks/useArcadeTitle';
import { useLanguage } from '../../services/api/publicContentLanguage';
import { leagueBoard } from './leagueApi';
import { LEAGUE, problemText } from './leagueText';
import factoryIcon from '../assets/world3d/factory-base.webp';
import pairsIcon from '../assets/world3d/pairs-base.webp';
import labIcon from '../assets/world3d/lab-base.webp';
import circuitIcon from '../assets/world3d/circuit-base.webp';
import recallIcon from '../assets/world3d/recall-base.webp';
import snakeIcon from '../assets/world3d/snake-base.webp';

/*
  League leaderboards (RELEASE-PLAN.md stage F), /arcade/league: the Top 10 of each game, at one level or
  over all five (the sum of each player's level bests). Ranked by the server: points, then play time in
  0.1 s; equal on both is the same place. Nicknames only; a hidden nickname shows as hidden. The player on
  this device is marked "You", with their place below the Top 10 when they are not in it.
  The layout follows the leaderboard prototype (prototypes/league/LeaguePreview.jsx): the World Map's
  buildings as game choices and gold, silver and bronze for the first three; its sample data is not used.
*/
const GAME_ICONS = Object.freeze({ 'robo-factory': factoryIcon, 'robo-pairs': pairsIcon, 'face-lab': labIcon, 'circuit-rush': circuitIcon, 'robo-recall': recallIcon, 'robo-snake': snakeIcon });
const GAMES = ARCADE_GAMES.filter((game) => Object.hasOwn(GAME_ICONS, game.id));
const LEVEL_CHOICES = [{ id: 'all', name: ['كل المستويات', 'All levels'] }, ...ARCADE_LEVELS];
const TONES = ['gold', 'silver', 'bronze'];

function BoardRow({ row }) {
  const { t } = useLanguage();
  return (
    <li className="lg-board__row" data-tone={TONES[row.place - 1]} data-you={row.you || undefined}>
      <span className="lg-board__place"><span className="sr-only">{t('المركز', 'Place')} </span><bdi>{row.place}</bdi></span>
      <span className="lg-board__name">
        {row.hidden ? <em>{t('اسم مخفي', 'Hidden name')}</em> : <bdi>{row.nickname}</bdi>}
        {row.you && <span className="lg-board__you">{t('أنت', 'You')}</span>}
      </span>
      <span className="lg-board__points"><bdi dir="ltr">{row.points.toLocaleString('en-US')}</bdi><span className="sr-only"> {t('نقطة', 'points')}</span></span>
      <span className="lg-board__time"><bdi>{formatDuration(row.playTimeMs)}</bdi></span>
    </li>
  );
}

export default function LeagueBoards() {
  const { t } = useLanguage();
  useArcadeTitle(['لوحة الصدارة · الدوري | RoboTactic', 'Leaderboards · League | RoboTactic']);
  const [params, setParams] = useSearchParams();
  const game = GAMES.some((item) => item.id === params.get('game')) ? params.get('game') : GAMES[0].id;
  const level = LEVEL_CHOICES.some((item) => item.id === params.get('level')) ? params.get('level') : 'all';
  const [state, setState] = useState({ board: null, problem: null });
  const [attempt, setAttempt] = useState(0);
  const choose = (next) => setParams({ game, level, ...next }, { replace: true });

  useEffect(() => {
    let active = true;
    setState({ board: null, problem: null });
    leagueBoard(game, level).then((board) => { if (active) setState({ board, problem: null }); },
      (error) => { if (active) setState({ board: null, problem: error.code }); });
    return () => { active = false; };
  }, [game, level, attempt]);

  const gameInfo = GAMES.find((item) => item.id === game);
  const youBelow = state.board?.you && !state.board.rows.some((row) => row.you) ? state.board.you : null;
  const maxPoints = level === 'all' ? 5000 : 1000;

  return (
    <div className="container lg-boards">
      <header className="lg-boards__head">
        <ArcadeButton to="/arcade" variant="quiet" icon="back" iconClassName="arc-flip-rtl" label={t('العودة إلى الألعاب', 'Back to the Arcade')} />
        <div>
          <p className="lg-gate__kicker"><ArcadeIcon name="clock" size={16} /> {t(LEAGUE)}</p>
          <h1 className="lg-boards__title">{t('لوحة الصدارة', 'Leaderboards')}</h1>
        </div>
      </header>

      <nav className="lg-boards__games" aria-label={t('اختر لعبة', 'Choose a game')}>
        {GAMES.map((item) => (
          <button key={item.id} type="button" className="lg-boards__game" aria-pressed={item.id === game} onClick={() => choose({ game: item.id })}>
            <img src={GAME_ICONS[item.id]} alt="" width="44" height="44" loading="lazy" />
            <span>{t(item.name)}</span>
          </button>
        ))}
      </nav>
      <div className="lg-boards__levels" role="group" aria-label={t('المستوى', 'Level')}>
        {LEVEL_CHOICES.map((item) => (
          <button key={item.id} type="button" className="lg-boards__level" aria-pressed={item.id === level} onClick={() => choose({ level: item.id })}>{t(item.name)}</button>
        ))}
      </div>

      <section className="lg-board" aria-labelledby="lg-board-title" aria-busy={!state.board && !state.problem}>
        <h2 id="lg-board-title" className="lg-board__title">
          {t(gameInfo.name)} · {t(LEVEL_CHOICES.find((item) => item.id === level).name)} · {t('أفضل 10', 'Top 10')}
        </h2>
        <p className="lg-board__note">
          {level === 'all'
            ? t(`مجموع أفضل نتيجة في كل مستوى (حتى ${maxPoints.toLocaleString('en-US')} نقطة). عند التعادل يتقدّم الأقل زمن لعب.`, `The sum of each level’s best result (up to ${maxPoints.toLocaleString('en-US')} points). On equal points, the shorter play time goes first.`)
            : t('أفضل نتيجة لكل لاعب في هذا المستوى (حتى 1000 نقطة). عند التعادل يتقدّم الأقل زمن لعب.', 'Each player’s best result at this level (up to 1000 points). On equal points, the shorter play time goes first.')}
        </p>
        {state.problem && (
          <div className="lg-problem lg-problem--block" role="alert">
            <ArcadeIcon name="info" size={20} /><span>{t(problemText(state.problem))}</span>
            <ArcadeButton variant="secondary" onClick={() => setAttempt((value) => value + 1)}>{t('إعادة المحاولة', 'Try again')}</ArcadeButton>
          </div>
        )}
        {!state.board && !state.problem && <p className="lg-wait" role="status">{t('جارٍ التحميل…', 'Loading…')}</p>}
        {state.board && state.board.rows.length === 0 && (
          <p className="lg-board__empty">{t('لا نتائج بعد. كن أول من يدخل اللوحة!', 'No results yet. Be the first on the board!')}</p>
        )}
        {state.board && state.board.rows.length > 0 && (
          <>
            <div className="lg-board__cols" aria-hidden="true">
              <span>#</span><span>{t('اللاعب', 'Player')}</span><span>{t('النقاط', 'Points')}</span><span>{t('زمن اللعب', 'Play time')}</span>
            </div>
            <ol className="lg-board__list">{state.board.rows.map((row) => <BoardRow key={`${row.place}-${row.nickname ?? 'hidden'}-${row.points}`} row={row} />)}</ol>
          </>
        )}
        {youBelow && (
          <div className="lg-board__mine">
            <p>{t('ترتيبك', 'Your place')}</p>
            <ol className="lg-board__list" start={youBelow.place}><BoardRow row={youBelow} /></ol>
          </div>
        )}
      </section>
      <p className="lg-boards__play">
        <Link to={`/arcade/${game}?mode=league`} className="lg-boards__link">{t(`العب ${t(gameInfo.name)} في الدوري`, `Play ${t(gameInfo.name)} in the League`)}</Link>
      </p>
    </div>
  );
}
