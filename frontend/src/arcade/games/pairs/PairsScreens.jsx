import { useState } from 'react';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import GameArt from '../../components/GameArt/GameArt';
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

const GAME_ID = 'robo-pairs';
const game = findGame(GAME_ID);

const STEPS = [
  ['اقلب بطاقتين. إذا كانت القطعتان متطابقتين تختفيان من اللوحة، وإلا تعودان مقلوبتين.', 'Turn two tiles. If the parts match, they leave the board; if not, they turn back.'],
  ['زر «مسح» يكشف كل البطاقات المقلوبة لثانيتين، مرة واحدة في الجولة، ويُحسب حركة.', 'Scan shows every face-down tile for 2 seconds, once per round, and counts as a turn.'],
  ['في المستويات الأعلى: «الخلّاط» يخلط البطاقات المخفية، و«الجوكر» يجد مطابقة أي بطاقة تقلبها معه.', 'Higher levels add a Shuffle pair that mixes the hidden tiles, and a Joker that finds the match of any tile you turn with it.'],
];

/* "16 tiles · 4 × 4", plus what is special about the level. */
function levelDetails(levelId, t, language) {
  const level = PAIRS_LEVELS[levelId];
  const items = [plural(language, level.columns * level.rows, TILES), `${level.columns} × ${level.rows}`];
  if (level.shuffle) items.push(t('الخلّاط', 'Shuffle'));
  if (level.joker) items.push(t('الجوكر', 'Joker'));
  if (level.lookAlikes) items.push(t('قطع متشابهة', 'look-alike parts'));
  return items.join(' · ');
}

/* Game sheet: how to play in three steps, and the three levels with stars, bests and targets. */
export function PairsSheet() {
  const { t, language } = useLanguage();
  const { record } = useArcade();
  useArcadeTitle([`${game.name[0]} — ألعاب روبوتاكتيك | RoboTactic`, `${game.name[1]} — RoboTactic Arcade | RoboTactic`]);
  const levels = getLevelStates(record, GAME_ID);
  const stars = getGameStars(record, GAME_ID);

  return (
    <div className="container pairs-sheet">
      <header className="pairs-sheet__head">
        <GameArt gameId={GAME_ID} className="pairs-sheet__art" />
        <div className="pairs-sheet__intro">
          <p className="arc-overline">{t('ألعاب روبوتاكتيك', 'RoboTactic Arcade')}</p>
          <h1 className="pairs-sheet__title">{t(game.name)}</h1>
          <p className="pairs-sheet__summary">{t(game.summary)}</p>
          <p className="pairs-sheet__stars">
            <Stars count={1} max={1} size={18} />
            <span>{t('نجوم هذه اللعبة', 'Stars in this game')}</span>
            <strong><bdi>{stars} / {ARCADE_LEVELS.length * MAX_STARS_PER_LEVEL}</bdi></strong>
          </p>
        </div>
      </header>

      <section className="pairs-sheet__section" aria-labelledby="pairs-how-title">
        <h2 id="pairs-how-title" className="pairs-sheet__section-title">{t('طريقة اللعب', 'How to play')}</h2>
        <ol className="pairs-sheet__steps">
          {STEPS.map((step, index) => (
            <li key={step[1]}><span className="pairs-sheet__step-number" aria-hidden="true">{index + 1}</span><p>{t(step)}</p></li>
          ))}
        </ol>
      </section>

      <section className="pairs-sheet__section" aria-labelledby="pairs-levels-title">
        <h2 id="pairs-levels-title" className="pairs-sheet__section-title">{t('اختر مستوى', 'Choose a level')}</h2>
        <ul className="pairs-sheet__levels">
          {levels.map((level) => {
            const targets = starTargets(level.id);
            const name = t(level.name);
            return (
              <li key={level.id}>
                <article className={`pairs-level pairs-level--${level.status}`} aria-labelledby={`pairs-level-${level.id}`}>
                  <div className="pairs-level__head">
                    <h3 id={`pairs-level-${level.id}`} className="pairs-level__name">{name}</h3>
                    {level.unlocked
                      ? <Stars count={level.stars} size={20} label={t(`${level.stars} من ${MAX_STARS_PER_LEVEL} نجوم`, `${level.stars} of ${MAX_STARS_PER_LEVEL} stars`)} />
                      : <ArcadeIcon name="lock" size={20} label={t('مقفل', 'Locked')} />}
                  </div>
                  <p className="pairs-level__details">{levelDetails(level.id, t, language)}</p>
                  <dl className="pairs-level__facts">
                    <div><dt>{t('أفضل نتيجة', 'Best')}</dt><dd>{level.best.moves
                      ? <>{plural(language, level.best.moves, TURNS)} · <bdi>{formatDuration(level.best.timeMs ?? 0)}</bdi></>
                      : t('لا توجد بعد', 'None yet')}</dd></div>
                    <div><dt>{t('النجوم', 'Stars')}</dt><dd>{t(`3 عند ${plural('ar', targets.three, TURNS)} أو أقل · 2 عند ${plural('ar', targets.two, TURNS)} أو أقل`, `3 at ${targets.three} turns or fewer · 2 at ${targets.two} or fewer`)}</dd></div>
                  </dl>
                  {level.unlocked ? (
                    <ArcadeButton to={`/arcade/${GAME_ID}/${level.id}`} variant={level.stars > 0 ? 'secondary' : 'primary'} icon="play"
                      label={level.stars > 0 ? t(`العب «${name}» مرة أخرى`, `Play ${name} again`) : t(`العب مستوى «${name}»`, `Play ${name}`)}>
                      {level.stars > 0 ? t('العب مرة أخرى', 'Play again') : t('العب', 'Play')}
                    </ArcadeButton>
                  ) : (
                    <p className="pairs-level__locked">{t(`اجمع نجمة واحدة في «${t(level.requires.name)}» لفتحه.`, `Earn 1 star in ${t(level.requires.name)} to unlock it.`)}</p>
                  )}
                </article>
              </li>
            );
          })}
        </ul>
      </section>

      <div>
        <ArcadeButton to="/arcade" variant="secondary" icon="back" iconClassName="arc-flip-rtl">{t('العودة إلى الألعاب', 'Back to the Arcade')}</ArcadeButton>
      </div>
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
