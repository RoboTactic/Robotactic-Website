import { useCallback, useRef, useState } from 'react';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeDialog from '../../components/ArcadeDialog/ArcadeDialog';
import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import Stars from '../../components/Stars/Stars';
import SnakeGame from './SnakeGame';
import { COMPLETION_BONUS, ENERGY_POINTS, QUICK_BONUS, SNAKE_LEVELS, STAR_SHARES, maxScore } from './rules';
import { ARCADE_LEVELS, findGame } from '../../data/games';
import { MAX_STARS_PER_LEVEL, getGameStars, getLevelStates } from '../../domain/progress';
import { formatDuration } from '../../services/stopwatch';
import { randomSeed } from '../../services/rng';
import { useArcade } from '../../state/useArcade';
import { useArcadeTitle } from '../../hooks/useArcadeTitle';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import { LeagueLevels, ModeSwitch, useArcadeMode } from '../../league/LeagueScreens';

const GAME_ID = 'robo-snake';
const game = findGame(GAME_ID);
const percent = (share) => Math.round(share * 100);

const STEPS = [
  ['وجّه الأفعى الآلية بالأسهم أو بمفاتيح WASD، أو اسحب على الساحة، أو استخدم أزرار الاتجاه على الشاشات اللمسية.', 'Steer the robotic snake with the arrow keys or WASD, swipe on the arena, or use the direction buttons on touch screens.'],
  ['اجمع كرات الطاقة. كل كرة تمنحك نقاطًا وتضيف قطعة إلى الأفعى، وتزيد سرعتها قليلًا.', 'Collect energy orbs. Each orb scores points, adds a segment to the snake and makes it a little faster.'],
  ['تجنّب حافة الساحة والعوائق وجسم الأفعى: أي اصطدام ينهي الجولة. لا تستطيع الأفعى الرجوع إلى الخلف مباشرة.', 'Avoid the arena’s edge, the obstacles and the snake’s own body: any crash ends the round. The snake can’t turn straight back.'],
  ['حول كل كرة حلقة تنطفئ مع الوقت. اجمع الكرة قبل أن تنطفئ لتحصل على مكافأة السرعة.', 'Each orb has a ring that runs down. Grab the orb before it runs out for the quick bonus.'],
  ['اجمع العدد المطلوب من الكرات لتكمل المستوى وتفتح التالي. Esc أو P للإيقاف المؤقت.', 'Collect the target number of orbs to complete the level and open the next. Esc or P pauses.'],
];

const DETAILS = {
  trainee: ['ساحة مفتوحة بلا عوائق، والسرعة تزيد مع كل كرة.', 'An open arena with no obstacles; the speed rises with every orb.'],
  engineer: ['عوائق ثابتة في الزوايا ووسط الساحة، وسرعة أعلى.', 'Fixed obstacles in the corners and the middle, and a faster snake.'],
  expert: ['عوائق أكثر وسرعة أكبر، والكرة التي تتأخر عنها تختفي وتظهر في مكان آخر.', 'More obstacles, more speed, and an orb left too long fades and appears elsewhere.'],
  master: ['ساحة أكبر وعوائق أكثر وسرعة أعلى، والكرات تختفي أسرع.', 'A bigger arena, more obstacles, more speed, and orbs that fade sooner.'],
  legend: ['أكبر هدف وأعلى سرعة، ووقت أقصر لكل كرة قبل أن تختفي.', 'The biggest target, the top speed, and the least time for each orb before it fades.'],
};

/* The level's arena in miniature: its grid, obstacles and a little snake. A picture only. */
function MiniArena({ levelId }) {
  const { size, obstacles } = SNAKE_LEVELS[levelId];
  const unit = 100 / size;
  const y = Math.floor(size / 2); const x = Math.floor(size / 4);
  return (
    <svg className="snake-mini" data-level={levelId} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <rect x="0" y="0" width="100" height="100" rx="10" className="snake-mini__floor" />
      {obstacles.map((cell) => <rect key={`${cell.x},${cell.y}`} x={cell.x * unit + 0.6} y={cell.y * unit + 0.6} width={unit - 1.2} height={unit - 1.2} rx="1.6" className="snake-mini__block" />)}
      {[0, 1, 2, 3].map((i) => <rect key={i} x={(x - i + 1) * unit + 0.8} y={y * unit + 0.8} width={unit - 1.6} height={unit - 1.6} rx="2.4" className={i === 0 ? 'snake-mini__head' : 'snake-mini__body'} />)}
      <circle cx={(x + 4.5) * unit} cy={(y - 2.5) * unit} r={unit * 0.38} className="snake-mini__orb" />
    </svg>
  );
}

/* Game sheet (the start screen): the name, one line of what to do, the stars, and the five levels. */
export function SnakeSheet() {
  const mode = useArcadeMode();
  const { t } = useLanguage();
  const { record } = useArcade();
  const [help, setHelp] = useState(false);
  const closeRef = useRef(null);
  useArcadeTitle([`${game.name[0]} — ألعاب روبوتاكتيك | RoboTactic`, `${game.name[1]} — RoboTactic Arcade | RoboTactic`]);
  const levels = getLevelStates(record, GAME_ID);
  const stars = getGameStars(record, GAME_ID);
  const total = ARCADE_LEVELS.length * MAX_STARS_PER_LEVEL;
  const next = levels.find((level) => level.unlocked && level.stars === 0) ?? [...levels].reverse().find((level) => level.unlocked);

  return (
    <div className="container snake-sheet">
      <header className="snake-sheet__head">
        <ArcadeButton to="/arcade" variant="quiet" icon="back" iconClassName="arc-flip-rtl" label={t('العودة إلى الألعاب', 'Back to the Arcade')} />
        <div className="snake-sheet__intro">
          <h1 className="snake-sheet__title">{t(game.name)}</h1>
          <p className="snake-sheet__summary">{t(game.summary)}</p>
        </div>
        <p className="snake-sheet__stars">
          <Stars count={1} max={1} size={18} />
          <span className="sr-only">{t('نجوم هذه اللعبة', 'Stars in this game')}</span>
          <strong><bdi>{stars} / {total}</bdi></strong>
        </p>
        <ArcadeButton variant="quiet" icon="info" className="snake-sheet__help" onClick={() => setHelp(true)}>{t('كيف ألعب؟', 'How to play')}</ArcadeButton>
      </header>

      <ModeSwitch gameId={GAME_ID} />

      {mode === 'league' ? <LeagueLevels gameId={GAME_ID} /> : (
        <ul className="snake-sheet__levels" aria-label={t('اختر مستوى', 'Choose a level')}>
          {levels.map((level) => {
            const name = t(level.name);
            const config = SNAKE_LEVELS[level.id];
            return (
              <li key={level.id}>
                <article className={`snake-level snake-level--${level.status}`} data-next={level === next || undefined} aria-labelledby={`snake-level-${level.id}`}>
                  <div className="snake-level__head">
                    <h2 id={`snake-level-${level.id}`} className="snake-level__name">{name}</h2>
                    {level.unlocked
                      ? <Stars count={level.stars} size={20} label={t(`${level.stars} من ${MAX_STARS_PER_LEVEL} نجوم`, `${level.stars} of ${MAX_STARS_PER_LEVEL} stars`)} />
                      : <ArcadeIcon name="lock" size={20} label={t('مقفل', 'Locked')} />}
                  </div>
                  <MiniArena levelId={level.id} />
                  <p className="snake-level__challenge">{t(config.challenge)} · {t(`الهدف: ${config.target} كرة`, `Target: ${config.target} orbs`)}</p>
                  <p className="snake-level__meta">
                    {!level.unlocked
                      ? t(`نجمة واحدة في «${t(level.requires.name)}» لفتحه`, `1 star in ${t(level.requires.name)} to unlock`)
                      : level.best.score
                        ? <>{t('أفضل نتيجة', 'Best')}: <bdi>{level.best.score}</bdi> / <bdi>{maxScore(level.id)}</bdi> · <bdi>{formatDuration(level.best.timeMs ?? 0)}</bdi></>
                        : t(DETAILS[level.id])}
                  </p>
                  {level.unlocked && (
                    <ArcadeButton to={`/arcade/${GAME_ID}/${level.id}`} variant={level === next ? 'primary' : 'secondary'} icon="play" className="snake-level__play"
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

      <ArcadeDialog open={help} onCancel={() => setHelp(false)} labelledBy="snake-help-title" initialFocus={closeRef} className="snake-dialog snake-help">
        <h2 id="snake-help-title" className="arc-dialog__title">{t('طريقة اللعب', 'How to play')}</h2>
        <ol className="snake-help__steps">{STEPS.map((step) => <li key={step[1]}>{t(step)}</li>)}</ol>
        <h3 className="arc-dialog__subtitle">{t('النقاط والنجوم', 'Score and stars')}</h3>
        <ul className="snake-help__score">
          <li>{t(`${ENERGY_POINTS} نقطة لكل كرة طاقة.`, `${ENERGY_POINTS} points for every energy orb.`)}</li>
          <li><bdi dir="ltr">+{QUICK_BONUS}</bdi> {t('مكافأة سرعة إن جمعتها قبل أن تنطفئ حلقتها.', 'quick bonus if you grab it before its ring runs out.')}</li>
          <li><bdi dir="ltr">+{COMPLETION_BONUS}</bdi> {t('عند إكمال المستوى.', 'for completing the level.')}</li>
          <li>{t(`نجمة لإكمال المستوى، ونجمتان إن كان ${percent(STAR_SHARES.two)}٪ من الكرات جمعًا سريعًا، و3 نجوم من ${percent(STAR_SHARES.three)}٪. لا نجوم ولا حفظ إن اصطدمت الأفعى قبل الهدف.`,
            `1 star for completing the level, 2 when ${percent(STAR_SHARES.two)}% of the orbs were quick pickups, 3 from ${percent(STAR_SHARES.three)}%. A crash before the target earns no stars and saves nothing.`)}</li>
        </ul>
        <dl className="snake-help__levels">
          {levels.map((level) => {
            const config = SNAKE_LEVELS[level.id];
            return (
              <div key={level.id}>
                <dt>{t(level.name)} · {t(config.challenge)}</dt>
                <dd>{t(DETAILS[level.id])} {t(`الساحة ${config.size}×${config.size}، الهدف ${config.target} كرة.`, `Arena ${config.size}×${config.size}, target ${config.target} orbs.`)}</dd>
              </div>
            );
          })}
        </dl>
        <div className="arc-dialog__actions">
          <ArcadeButton ref={closeRef} variant="primary" onClick={() => setHelp(false)}>{t('فهمت', 'Got it')}</ArcadeButton>
        </div>
      </ArcadeDialog>
    </div>
  );
}

/* /arcade/robo-snake/:level — a locked level explains how to open it instead of starting. */
export function SnakeLevelRoute({ levelId }) {
  const { t } = useLanguage();
  const { record } = useArcade();
  // A new key remounts the round (every timer stops). Restart keeps the seed; a replay draws a new one.
  const [round, setRound] = useState(() => ({ count: 0, seed: randomSeed() }));
  const level = getLevelStates(record, GAME_ID).find((item) => item.id === levelId);
  const name = t(level.name);
  useArcadeTitle([`${level.name[0]} · ${game.name[0]} | RoboTactic`, `${level.name[1]} · ${game.name[1]} | RoboTactic`]);
  const restart = useCallback(() => setRound((value) => ({ count: value.count + 1, seed: value.seed })), []);
  const fresh = useCallback(() => setRound((value) => ({ count: value.count + 1, seed: randomSeed() })), []);

  if (!level.unlocked) {
    return (
      <div className="container snake-locked">
        <ArcadeIcon name="lock" size={32} />
        <h1 className="snake-sheet__title">{t(`مستوى «${name}» مقفل`, `${name} is locked`)}</h1>
        <p>{t(`اجمع نجمة واحدة في «${t(level.requires.name)}» لفتحه.`, `Earn 1 star in ${t(level.requires.name)} to unlock it.`)}</p>
        <ArcadeButton to={`/arcade/${GAME_ID}`} variant="primary" icon="back" iconClassName="arc-flip-rtl">{t('اختر مستوى', 'Choose a level')}</ArcadeButton>
      </div>
    );
  }
  return <SnakeGame key={`${levelId}-${round.count}`} levelId={levelId} seed={round.seed} onRestart={restart} onNew={fresh} />;
}
