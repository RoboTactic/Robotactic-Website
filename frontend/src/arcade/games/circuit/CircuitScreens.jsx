import { useCallback, useRef, useState } from 'react';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeDialog from '../../components/ArcadeDialog/ArcadeDialog';
import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import Stars from '../../components/Stars/Stars';
import CircuitGame from './CircuitGame';
import { CIRCUIT_LEVELS, CLEAR_POINTS, MOVE_PENALTY, MOVE_POINTS, STAR_SCORES, TIME_POINTS, TIME_TARGETS, nextBoardIndex } from './rules';
import { ARCADE_LEVELS, findGame } from '../../data/games';
import { MAX_STARS_PER_LEVEL, getGameStars, getLevelStates } from '../../domain/progress';
import { SECONDS, plural } from '../../services/plural';
import { formatDuration } from '../../services/stopwatch';
import { createRng, randomSeed } from '../../services/rng';
import { useArcade } from '../../state/useArcade';
import { useArcadeTitle } from '../../hooks/useArcadeTitle';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import { LeagueLevels, ModeSwitch, useArcadeMode } from '../../league/LeagueScreens';

const GAME_ID = 'circuit-rush';
const game = findGame(GAME_ID);

const STEPS = [
  ['على حافة اللوحة مصدر طاقة أخضر، وعلى حافة أخرى نواة الطاقة.', 'A green power source sits on one edge of the board, and the energy core on another.'],
  ['انقر قطعة لتديرها ربع دورة باتجاه عقارب الساعة. كل نقرة حركة.', 'Tap a tile to turn it a quarter turn clockwise. Every tap is a move.'],
  ['يمرّ التيار من قطعة إلى جارتها فقط إذا التقى طرفاهما. القطع التي عليها طاقة تتوهّج، والشرارة تُظهر أين يقف التيار.', 'Current passes from a tile to its neighbour only where their ends meet. Powered tiles glow, and a spark shows where the current stops.'],
  ['صِل التيار إلى النواة لتكمل الدائرة. التقاطع لا يحتاج إلى تدوير، والشريحة المحترقة لا تمرّر التيار.', 'Reach the core to complete the circuit. A cross needs no turning, and a burnt-out chip carries no current.'],
];

/* What a level adds, in a word each. */
const EXTRAS = {
  trainee: ['قطع مستقيمة وزوايا', 'straights and corners'],
  engineer: ['تفرّعات وتقاطعات', 'branches and crossings'],
  expert: ['تفرّعات خادعة وشرائح محترقة', 'misleading branches and burnt-out chips'],
  master: ['لوحة ٦×٦ ومسارات أطول', 'a 6×6 board and longer routes'],
  legend: ['أطول المسارات وأكثر الشرائح المحترقة', 'the longest routes and the most burnt-out chips'],
};

/* The level's board in miniature: its real size, with a lit route from one side across. A picture only. */
function MiniBoard({ levelId }) {
  const { size } = CIRCUIT_LEVELS[levelId];
  const lit = new Set(Array.from({ length: size }, (_, i) => Math.floor(size / 2) * size + i).concat(levelId === 'trainee' ? [] : [size + 1]));
  const block = ['expert', 'master', 'legend'].includes(levelId) ? new Set([size - 1, size * size - 2]) : new Set();
  return (
    <span className="circuit-mini" style={{ '--size': size }} aria-hidden="true">
      {Array.from({ length: size * size }, (_, i) => <i key={i} data-lit={lit.has(i) || undefined} data-block={block.has(i) || undefined} />)}
    </span>
  );
}

/* Game sheet: the name, one line of what to do, the stars, and the five levels to choose from. */
export function CircuitSheet() {
  const mode = useArcadeMode();
  const { t, language } = useLanguage();
  const { record } = useArcade();
  const [help, setHelp] = useState(false);
  const closeRef = useRef(null);
  useArcadeTitle([`${game.name[0]} — ألعاب روبوتاكتيك | RoboTactic`, `${game.name[1]} — RoboTactic Arcade | RoboTactic`]);
  const levels = getLevelStates(record, GAME_ID);
  const stars = getGameStars(record, GAME_ID);
  const total = ARCADE_LEVELS.length * MAX_STARS_PER_LEVEL;
  const next = levels.find((level) => level.unlocked && level.stars === 0) ?? [...levels].reverse().find((level) => level.unlocked);
  const seconds = (ms) => plural(language, ms / 1000, SECONDS);

  return (
    <div className="container circuit-sheet">
      <header className="circuit-sheet__head">
        <ArcadeButton to="/arcade" variant="quiet" icon="back" iconClassName="arc-flip-rtl" label={t('العودة إلى الألعاب', 'Back to the Arcade')} />
        <div className="circuit-sheet__intro">
          <h1 className="circuit-sheet__title">{t(game.name)}</h1>
          <p className="circuit-sheet__summary">{t(game.summary)}</p>
        </div>
        <p className="circuit-sheet__stars">
          <Stars count={1} max={1} size={18} />
          <span className="sr-only">{t('نجوم هذه اللعبة', 'Stars in this game')}</span>
          <strong><bdi>{stars} / {total}</bdi></strong>
        </p>
        <ArcadeButton variant="quiet" icon="info" className="circuit-sheet__help" onClick={() => setHelp(true)}>{t('كيف ألعب؟', 'How to play')}</ArcadeButton>
      </header>

      <ModeSwitch gameId={GAME_ID} />

      {mode === 'league' ? <LeagueLevels gameId={GAME_ID} /> : (
        <ul className="circuit-sheet__levels" aria-label={t('اختر مستوى', 'Choose a level')}>
          {levels.map((level) => {
            const name = t(level.name);
            const { size } = CIRCUIT_LEVELS[level.id];
            return (
              <li key={level.id}>
                <article className={`circuit-level circuit-level--${level.status}`} data-next={level === next || undefined} aria-labelledby={`circuit-level-${level.id}`}>
                  <div className="circuit-level__head">
                    <h2 id={`circuit-level-${level.id}`} className="circuit-level__name">{name}</h2>
                    {level.unlocked
                      ? <Stars count={level.stars} size={20} label={t(`${level.stars} من ${MAX_STARS_PER_LEVEL} نجوم`, `${level.stars} of ${MAX_STARS_PER_LEVEL} stars`)} />
                      : <ArcadeIcon name="lock" size={20} label={t('مقفل', 'Locked')} />}
                  </div>
                  <MiniBoard levelId={level.id} />
                  <p className="circuit-level__size"><bdi>{size} × {size}</bdi> · {t(EXTRAS[level.id])}</p>
                  <p className="circuit-level__meta">
                    {!level.unlocked
                      ? t(`نجمة واحدة في «${t(level.requires.name)}» لفتحه`, `1 star in ${t(level.requires.name)} to unlock`)
                      : level.best.score
                        ? <>{t('أفضل نتيجة', 'Best')}: <bdi>{level.best.score}</bdi> · <bdi>{formatDuration(level.best.timeMs ?? 0)}</bdi></>
                        : t(`3 نجوم من ${STAR_SCORES.three} نقطة`, `3 stars from ${STAR_SCORES.three} points`)}
                  </p>
                  {level.unlocked && (
                    <ArcadeButton to={`/arcade/${GAME_ID}/${level.id}`} variant={level === next ? 'primary' : 'secondary'} icon="play" className="circuit-level__play"
                      label={level.stars > 0 ? t(`العب «${name}» مرة أخرى`, `Play ${name} again`) : t(`العب مستوى «${name}»`, `Play ${name}`)}>
                      {level.stars > 0 ? t('العب مرة أخرى', 'Play again') : t('العب', 'Play')}
                    </ArcadeButton>
                  )}
                </article>
              </li>
            );
          })}
        </ul>
      )}

      <ArcadeDialog open={help} onCancel={() => setHelp(false)} labelledBy="circuit-help-title" initialFocus={closeRef} className="circuit-dialog circuit-help">
        <h2 id="circuit-help-title" className="arc-dialog__title">{t('طريقة اللعب', 'How to play')}</h2>
        <ol className="circuit-help__steps">{STEPS.map((step) => <li key={step[1]}>{t(step)}</li>)}</ol>
        <h3 className="arc-dialog__subtitle">{t('النقاط والنجوم', 'Score and stars')}</h3>
        <ul className="circuit-help__score">
          <li>{t(`${CLEAR_POINTS} نقطة لتوصيل النواة.`, `${CLEAR_POINTS} points for powering the core.`)}</li>
          <li>{t(`حتى ${MOVE_POINTS} للحركات: تنقص ${MOVE_PENALTY} عن كل حركة زائدة على أقل عدد ممكن للوحة.`, `Up to ${MOVE_POINTS} for moves: ${MOVE_PENALTY} off for every move beyond the board’s fewest.`)}</li>
          <li>{t(`حتى ${TIME_POINTS} للوقت.`, `Up to ${TIME_POINTS} for time.`)}</li>
          <li>{t(`3 نجوم من ${STAR_SCORES.three} نقطة، ونجمتان من ${STAR_SCORES.two}، ونجمة لكل دائرة مكتملة.`, `3 stars from ${STAR_SCORES.three} points, 2 from ${STAR_SCORES.two}, and 1 for every completed circuit.`)}</li>
        </ul>
        <dl className="circuit-help__targets">
          {levels.map((level) => (
            <div key={level.id}>
              <dt>{t(level.name)} · <bdi>{CIRCUIT_LEVELS[level.id].size} × {CIRCUIT_LEVELS[level.id].size}</bdi></dt>
              <dd>{t(`كامل نقاط الوقت خلال ${seconds(TIME_TARGETS[level.id])}.`, `Full time points within ${seconds(TIME_TARGETS[level.id])}.`)}</dd>
            </div>
          ))}
        </dl>
        <div className="arc-dialog__actions">
          <ArcadeButton ref={closeRef} variant="primary" onClick={() => setHelp(false)}>{t('فهمت', 'Got it')}</ArcadeButton>
        </div>
      </ArcadeDialog>
    </div>
  );
}

/* /arcade/circuit-rush/:level — a locked level explains how to open it instead of starting. */
export function CircuitLevelRoute({ levelId }) {
  const { t } = useLanguage();
  const { record } = useArcade();
  // round: a new key remounts the game (all its timers stop). board: the board being played, so
  // Restart replays it; null lets the round draw one; New board draws a different one.
  const [round, setRound] = useState({ count: 0, board: null });
  const current = useRef(null);
  const level = getLevelStates(record, GAME_ID).find((item) => item.id === levelId);
  const name = t(level.name);
  useArcadeTitle([`${level.name[0]} · ${game.name[0]} | RoboTactic`, `${level.name[1]} · ${game.name[1]} | RoboTactic`]);
  const onNewBoard = useCallback((index) => { current.current = index; }, []);
  const restart = useCallback((options) => {
    const board = options?.newBoard ? nextBoardIndex(levelId, current.current, createRng(randomSeed())) : current.current;
    setRound((value) => ({ count: value.count + 1, board }));
  }, [levelId]);

  if (!level.unlocked) {
    return (
      <div className="container circuit-locked">
        <ArcadeIcon name="lock" size={32} />
        <h1 className="circuit-sheet__title">{t(`مستوى «${name}» مقفل`, `${name} is locked`)}</h1>
        <p>{t(`اجمع نجمة واحدة في «${t(level.requires.name)}» لفتحه.`, `Earn 1 star in ${t(level.requires.name)} to unlock it.`)}</p>
        <ArcadeButton to={`/arcade/${GAME_ID}`} variant="primary" icon="back" iconClassName="arc-flip-rtl">{t('اختر مستوى', 'Choose a level')}</ArcadeButton>
      </div>
    );
  }
  return <CircuitGame key={`${levelId}-${round.count}`} levelId={levelId} boardIndex={round.board} onRestart={restart} onNewBoard={onNewBoard} />;
}
