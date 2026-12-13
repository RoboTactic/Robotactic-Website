import { useRef, useState } from 'react';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeDialog from '../../components/ArcadeDialog/ArcadeDialog';
import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import Stars from '../../components/Stars/Stars';
import PairsGame from './PairsGame';
import { PAIRS_LEVELS, starTargets } from './rules';
import { TILES, TURNS } from './pairsText';
import { ARCADE_LEVELS, findGame } from '../../data/games';
import { MAX_STARS_PER_LEVEL, getGameStars, getLevelStates } from '../../domain/progress';
import { plural } from '../../services/plural';
import { formatDuration } from '../../services/stopwatch';
import { useArcade } from '../../state/useArcade';
import { useArcadeTitle } from '../../hooks/useArcadeTitle';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import { LeagueLevels, ModeSwitch, useArcadeMode } from '../../league/LeagueScreens';

const GAME_ID = 'robo-pairs';
const game = findGame(GAME_ID);

const STEPS = [
  ['اقلب بطاقتين. إذا كانت القطعتان متطابقتين تختفيان من اللوحة، وإلا تعودان مقلوبتين.', 'Turn two tiles. If the parts match, they leave the board; if not, they turn back.'],
  ['زر «مسح» يكشف كل البطاقات المقلوبة لثانيتين، مرة واحدة في الجولة، ويُحسب حركة.', 'Scan shows every face-down tile for 2 seconds, once per round, and counts as a turn.'],
  ['في المستويات الأعلى: «الخلّاط» يخلط البطاقات المخفية، و«الجوكر» يجد مطابقة أي بطاقة تقلبها معه.', 'Higher levels add a Shuffle pair that mixes the hidden tiles, and a Joker that finds the match of any tile you turn with it.'],
];

/* What a level adds, in a word each: shown in the help dialog, next to its star targets. */
function levelExtras(levelId, t) {
  const level = PAIRS_LEVELS[levelId];
  return [level.shuffle && t('الخلّاط', 'Shuffle'), level.joker && t('الجوكر', 'Joker'), level.lookAlikes && t('قطع متشابهة', 'look-alike parts')].filter(Boolean).join(t('، ', ', '));
}

/* The level's board in miniature: its real columns and rows, with one pair turned up. A picture only. */
function MiniBoard({ levelId }) {
  const { columns, rows } = PAIRS_LEVELS[levelId];
  const up = [columns + 1, columns * (rows - 1) - 2];
  return (
    <span className="pairs-mini" style={{ '--columns': columns }} aria-hidden="true">
      {Array.from({ length: columns * rows }, (_, i) => <i key={i} data-up={up.includes(i) || undefined} />)}
    </span>
  );
}

/* Game sheet: the name, one line of what to do, the stars, and the five levels to choose from.
   Everything else a player may want (the steps, the special tiles, the star targets) is one tap away
   in the help dialog, so choosing a level and pressing Play needs no scrolling. */
export function PairsSheet() {
  const mode = useArcadeMode();
  const { t, language } = useLanguage();
  const { record } = useArcade();
  const [help, setHelp] = useState(false);
  const closeRef = useRef(null);
  useArcadeTitle([`${game.name[0]} — ألعاب روبوتاكتيك | RoboTactic`, `${game.name[1]} — RoboTactic Arcade | RoboTactic`]);
  const levels = getLevelStates(record, GAME_ID);
  const stars = getGameStars(record, GAME_ID);
  const total = ARCADE_LEVELS.length * MAX_STARS_PER_LEVEL;
  // The level to play next gets the one primary button: the first open level without stars, else the last open one.
  const next = levels.find((level) => level.unlocked && level.stars === 0) ?? [...levels].reverse().find((level) => level.unlocked);
  const turns = (count) => plural(language, count, TURNS);

  return (
    <div className="container pairs-sheet">
      <header className="pairs-sheet__head">
        <ArcadeButton to="/arcade" variant="quiet" icon="back" iconClassName="arc-flip-rtl" label={t('العودة إلى الألعاب', 'Back to the Arcade')} />
        <div className="pairs-sheet__intro">
          <h1 className="pairs-sheet__title">{t(game.name)}</h1>
          <p className="pairs-sheet__summary">{t('اقلب البطاقات وطابق القطع المتشابهة.', 'Turn the tiles and match the parts.')}</p>
        </div>
        <p className="pairs-sheet__stars">
          <Stars count={1} max={1} size={18} />
          <span className="sr-only">{t('نجوم هذه اللعبة', 'Stars in this game')}</span>
          <strong><bdi>{stars} / {total}</bdi></strong>
        </p>
        <ArcadeButton variant="quiet" icon="info" className="pairs-sheet__help" onClick={() => setHelp(true)}>{t('كيف ألعب؟', 'How to play')}</ArcadeButton>
      </header>

      <ModeSwitch gameId={GAME_ID} />

      {mode === 'league' ? <LeagueLevels gameId={GAME_ID} /> : (
        <ul className="pairs-sheet__levels" aria-label={t('اختر مستوى', 'Choose a level')}>
          {levels.map((level) => {
            const targets = starTargets(level.id);
            const name = t(level.name);
            const size = PAIRS_LEVELS[level.id];
            return (
              <li key={level.id}>
                <article className={`pairs-level pairs-level--${level.status}`} data-next={level === next || undefined} aria-labelledby={`pairs-level-${level.id}`}>
                  <div className="pairs-level__head">
                    <h2 id={`pairs-level-${level.id}`} className="pairs-level__name">{name}</h2>
                    {level.unlocked
                      ? <Stars count={level.stars} size={20} label={t(`${level.stars} من ${MAX_STARS_PER_LEVEL} نجوم`, `${level.stars} of ${MAX_STARS_PER_LEVEL} stars`)} />
                      : <ArcadeIcon name="lock" size={20} label={t('مقفل', 'Locked')} />}
                  </div>
                  <MiniBoard levelId={level.id} />
                  <p className="pairs-level__size">{plural(language, size.columns * size.rows, TILES)} · <bdi>{size.columns} × {size.rows}</bdi></p>
                  <p className="pairs-level__meta">
                    {!level.unlocked
                      ? t(`نجمة واحدة في «${t(level.requires.name)}» لفتحه`, `1 star in ${t(level.requires.name)} to unlock`)
                      : level.best.moves
                        ? <>{t('أفضل نتيجة', 'Best')}: {turns(level.best.moves)} · <bdi>{formatDuration(level.best.timeMs ?? 0)}</bdi></>
                        : t(`3 نجوم عند ${plural('ar', targets.three, TURNS)} أو أقل`, `3 stars at ${targets.three} turns or fewer`)}
                  </p>
                  {level.unlocked && (
                    <ArcadeButton to={`/arcade/${GAME_ID}/${level.id}`} variant={level === next ? 'primary' : 'secondary'} icon="play" className="pairs-level__play"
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

      <ArcadeDialog open={help} onCancel={() => setHelp(false)} labelledBy="pairs-help-title" initialFocus={closeRef} className="pairs-dialog pairs-help">
        <h2 id="pairs-help-title" className="arc-dialog__title">{t('طريقة اللعب', 'How to play')}</h2>
        <ol className="pairs-help__steps">
          {STEPS.map((step) => <li key={step[1]}>{t(step)}</li>)}
        </ol>
        <h3 className="arc-dialog__subtitle">{t('النجوم', 'Stars')}</h3>
        <dl className="pairs-help__targets">
          {levels.map((level) => {
            const targets = starTargets(level.id); const extras = levelExtras(level.id, t);
            return (
              <div key={level.id}>
                <dt>{t(level.name)}{extras && <span> · {extras}</span>}</dt>
                <dd>{t(`3 نجوم عند ${plural('ar', targets.three, TURNS)} أو أقل، ونجمتان عند ${plural('ar', targets.two, TURNS)} أو أقل.`, `3 stars at ${targets.three} turns or fewer, 2 at ${targets.two} or fewer.`)}</dd>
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

/* /arcade/robo-pairs/:level — a locked level explains how to open it instead of starting. */
export function PairsLevelRoute({ levelId }) {
  const { t } = useLanguage();
  const { record } = useArcade();
  const [round, setRound] = useState(0);
  const level = getLevelStates(record, GAME_ID).find((item) => item.id === levelId);
  const name = t(level.name);
  useArcadeTitle([`${level.name[0]} · ${game.name[0]} | RoboTactic`, `${level.name[1]} · ${game.name[1]} | RoboTactic`]);

  if (!level.unlocked) {
    return (
      <div className="container pairs-locked">
        <ArcadeIcon name="lock" size={32} />
        <h1 className="pairs-sheet__title">{t(`مستوى «${name}» مقفل`, `${name} is locked`)}</h1>
        <p>{t(`اجمع نجمة واحدة في «${t(level.requires.name)}» لفتحه.`, `Earn 1 star in ${t(level.requires.name)} to unlock it.`)}</p>
        <ArcadeButton to={`/arcade/${GAME_ID}`} variant="primary" icon="back" iconClassName="arc-flip-rtl">{t('اختر مستوى', 'Choose a level')}</ArcadeButton>
      </div>
    );
  }
  // A new key starts a completely fresh round: the old one unmounts and all its timers stop.
  return <PairsGame key={`${levelId}-${round}`} levelId={levelId} onRestart={() => setRound((value) => value + 1)} />;
}
