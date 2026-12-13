import { useCallback, useRef, useState } from 'react';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeDialog from '../../components/ArcadeDialog/ArcadeDialog';
import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import Stars from '../../components/Stars/Stars';
import RecallGame from './RecallGame';
import { SignalSymbol } from './RecallArena';
import { ACCURACY_POINTS, MISTAKE_PENALTY, RECALL_LEVELS, RECALL_POINTS, SIGNALS, SPEED_POINTS, STAR_SCORES } from './rules';
import { ARCADE_LEVELS, findGame } from '../../data/games';
import { MAX_STARS_PER_LEVEL, getGameStars, getLevelStates } from '../../domain/progress';
import { formatDuration } from '../../services/stopwatch';
import { randomSeed } from '../../services/rng';
import { useArcade } from '../../state/useArcade';
import { useArcadeTitle } from '../../hooks/useArcadeTitle';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import { LeagueLevels, ModeSwitch, useArcadeMode } from '../../league/LeagueScreens';

const GAME_ID = 'robo-recall';
const game = findGame(GAME_ID);

const STEPS = [
  ['يضيء الروبوت الإشارات واحدة تلو الأخرى. شاهد ولا تضغط: اللوحات لا تستجيب أثناء العرض.', 'The robot lights the signals one at a time. Watch, don’t press: the panels don’t respond during the demo.'],
  ['عندما ترى «دورك»، اضغط اللوحات بالترتيب نفسه. لكل لوحة لون ورمز ومفتاح (1 إلى 4).', 'When you see “Your turn”, press the panels in the same order. Each panel has a colour, a symbol and a key (1 to 4).'],
  ['كل جولة تعيد التسلسل من أوله وتزيده إشارة. أكمل كل الجولات لتكمل التحدّي.', 'Each round replays the sequence from its start, one signal longer. Clear every round to complete the challenge.'],
  ['الإشارة الخاطئة أو التأخّر في الردّ يكلّفك محاولة، ويعيد الروبوت الجولة نفسها.', 'A wrong panel or a late reply costs a life, and the robot shows the same round again.'],
];

const seconds = (ms) => (ms / 1000).toFixed(ms % 1000 ? 1 : 0);

/* The four panels in miniature, with their symbols. A picture only. */
function MiniArena({ levelId }) {
  return (
    <span className="recall-mini" data-level={levelId} aria-hidden="true">
      {SIGNALS.map((signal) => <i key={signal.id} data-signal={signal.id}><SignalSymbol symbol={signal.symbol} /></i>)}
    </span>
  );
}

/* Game sheet: the name, one line of what to do, the stars, and the five levels to choose from. */
export function RecallSheet() {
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
    <div className="container recall-sheet">
      <header className="recall-sheet__head">
        <ArcadeButton to="/arcade" variant="quiet" icon="back" iconClassName="arc-flip-rtl" label={t('العودة إلى الألعاب', 'Back to the Arcade')} />
        <div className="recall-sheet__intro">
          <h1 className="recall-sheet__title">{t(game.name)}</h1>
          <p className="recall-sheet__summary">{t(game.summary)}</p>
        </div>
        <p className="recall-sheet__stars">
          <Stars count={1} max={1} size={18} />
          <span className="sr-only">{t('نجوم هذه اللعبة', 'Stars in this game')}</span>
          <strong><bdi>{stars} / {total}</bdi></strong>
        </p>
        <ArcadeButton variant="quiet" icon="info" className="recall-sheet__help" onClick={() => setHelp(true)}>{t('كيف ألعب؟', 'How to play')}</ArcadeButton>
      </header>

      <ModeSwitch gameId={GAME_ID} />

      {mode === 'league' ? <LeagueLevels gameId={GAME_ID} /> : (
        <ul className="recall-sheet__levels" aria-label={t('اختر مستوى', 'Choose a level')}>
          {levels.map((level) => {
            const name = t(level.name);
            const config = RECALL_LEVELS[level.id];
            return (
              <li key={level.id}>
                <article className={`recall-level recall-level--${level.status}`} data-next={level === next || undefined} aria-labelledby={`recall-level-${level.id}`}>
                  <div className="recall-level__head">
                    <h2 id={`recall-level-${level.id}`} className="recall-level__name">{name}</h2>
                    {level.unlocked
                      ? <Stars count={level.stars} size={20} label={t(`${level.stars} من ${MAX_STARS_PER_LEVEL} نجوم`, `${level.stars} of ${MAX_STARS_PER_LEVEL} stars`)} />
                      : <ArcadeIcon name="lock" size={20} label={t('مقفل', 'Locked')} />}
                  </div>
                  <MiniArena levelId={level.id} />
                  <p className="recall-level__size">
                    {t('الإشارات', 'Signals')}: <bdi>{config.lengths[0]}–{config.lengths.at(-1)}</bdi> · {t('الجولات', 'Rounds')}: <bdi>{config.lengths.length}</bdi>
                  </p>
                  <p className="recall-level__meta">
                    {!level.unlocked
                      ? t(`نجمة واحدة في «${t(level.requires.name)}» لفتحه`, `1 star in ${t(level.requires.name)} to unlock`)
                      : level.best.score
                        ? <>{t('أفضل نتيجة', 'Best')}: <bdi>{level.best.score}</bdi> · <bdi>{formatDuration(level.best.timeMs ?? 0)}</bdi></>
                        : t(`المحاولات: ${config.lives} · الردّ خلال ${seconds(config.replyMs)} ث`, `${config.lives} lives · ${seconds(config.replyMs)} s to reply`)}
                  </p>
                  {level.unlocked && (
                    <ArcadeButton to={`/arcade/${GAME_ID}/${level.id}`} variant={level === next ? 'primary' : 'secondary'} icon="play" className="recall-level__play"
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

      <ArcadeDialog open={help} onCancel={() => setHelp(false)} labelledBy="recall-help-title" initialFocus={closeRef} className="recall-dialog recall-help">
        <h2 id="recall-help-title" className="arc-dialog__title">{t('طريقة اللعب', 'How to play')}</h2>
        <ol className="recall-help__steps">{STEPS.map((step) => <li key={step[1]}>{t(step)}</li>)}</ol>
        <ul className="recall-help__signals">
          {SIGNALS.map((signal) => <li key={signal.id} data-signal={signal.id}><SignalSymbol symbol={signal.symbol} /><span>{t(signal.name)}</span><kbd>{signal.key}</kbd></li>)}
        </ul>
        <h3 className="arc-dialog__subtitle">{t('النقاط والنجوم', 'Score and stars')}</h3>
        <ul className="recall-help__score">
          <li>{t(`حتى ${RECALL_POINTS} للتذكّر: نصيب الإشارات التي أعدتها في الجولات المكتملة.`, `Up to ${RECALL_POINTS} for recall: the share of signals repeated in cleared rounds.`)}</li>
          <li>{t(`حتى ${ACCURACY_POINTS} للدقة: تنقص ${MISTAKE_PENALTY} عن كل خطأ.`, `Up to ${ACCURACY_POINTS} for accuracy: ${MISTAKE_PENALTY} off for every mistake.`)}</li>
          <li>{t(`حتى ${SPEED_POINTS} لسرعة الردّ.`, `Up to ${SPEED_POINTS} for reply speed.`)}</li>
          <li>{t(`نجمة لإكمال التحدّي، ونجمتان من ${STAR_SCORES.two} نقطة، و3 نجوم من ${STAR_SCORES.three}. لا نجوم إن انتهت المحاولات.`, `1 star for completing the challenge, 2 from ${STAR_SCORES.two} points, 3 from ${STAR_SCORES.three}. No stars if you run out of lives.`)}</li>
        </ul>
        <dl className="recall-help__levels">
          {levels.map((level) => {
            const config = RECALL_LEVELS[level.id];
            return (
              <div key={level.id}>
                <dt>{t(level.name)}</dt>
                <dd>{<>{t('الإشارات', 'Signals')}: <bdi>{config.lengths[0]}–{config.lengths.at(-1)}</bdi>{t('، المحاولات', ', lives')}: <bdi>{config.lives}</bdi>{t('، الردّ على كل إشارة خلال', ', reply to each signal within')} <bdi>{seconds(config.replyMs)}</bdi> {t('ث.', 's.')}</>}</dd>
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

/* /arcade/robo-recall/:level — a locked level explains how to open it instead of starting. */
export function RecallLevelRoute({ levelId }) {
  const { t } = useLanguage();
  const { record } = useArcade();
  // A new key remounts the game (all its timers stop). Restart keeps the seed, so the same sequence
  // comes back; New sequence draws a new seed.
  const [round, setRound] = useState(() => ({ count: 0, seed: randomSeed() }));
  const level = getLevelStates(record, GAME_ID).find((item) => item.id === levelId);
  const name = t(level.name);
  useArcadeTitle([`${level.name[0]} · ${game.name[0]} | RoboTactic`, `${level.name[1]} · ${game.name[1]} | RoboTactic`]);
  const restart = useCallback(() => setRound((value) => ({ count: value.count + 1, seed: value.seed })), []);
  const fresh = useCallback(() => setRound((value) => ({ count: value.count + 1, seed: randomSeed() })), []);

  if (!level.unlocked) {
    return (
      <div className="container recall-locked">
        <ArcadeIcon name="lock" size={32} />
        <h1 className="recall-sheet__title">{t(`مستوى «${name}» مقفل`, `${name} is locked`)}</h1>
        <p>{t(`اجمع نجمة واحدة في «${t(level.requires.name)}» لفتحه.`, `Earn 1 star in ${t(level.requires.name)} to unlock it.`)}</p>
        <ArcadeButton to={`/arcade/${GAME_ID}`} variant="primary" icon="back" iconClassName="arc-flip-rtl">{t('اختر مستوى', 'Choose a level')}</ArcadeButton>
      </div>
    );
  }
  return <RecallGame key={`${levelId}-${round.count}`} levelId={levelId} seed={round.seed} onRestart={restart} onNew={fresh} />;
}
