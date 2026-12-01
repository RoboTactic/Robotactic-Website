import { useState } from 'react';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import GameArt from '../../components/GameArt/GameArt';
import Stars from '../../components/Stars/Stars';
import FaceLabGame from './FaceLabGame';
import { CHECKS, PARTS_COUNT, plural } from './facelabText';
import { FACELAB_LEVELS, starTargets } from './rules';
import { ARCADE_LEVELS, findGame } from '../../data/games';
import { MAX_STARS_PER_LEVEL, getGameStars, getLevelStates } from '../../domain/progress';
import { formatDuration } from '../../services/stopwatch';
import { useArcade } from '../../state/useArcade';
import { useArcadeTitle } from '../../hooks/useArcadeTitle';
import { useLanguage } from '../../../services/api/publicContentLanguage';

const GAME_ID = 'face-lab';
const game = findGame(GAME_ID);

const STEPS = [
  ['الماسح يخفي روبوتًا. جهّز روبوتك باختيار خيار واحد لكل جزء.', 'The scanner hides a robot. Set up yours by choosing one option for each part.'],
  ['اضغط «افحص». يخبرك الماسح بعدد الأجزاء المطابقة فقط، لا بأيّها، في كل المستويات.', 'Press Check. On every level the scanner tells you only how many parts match, never which ones.'],
  ['دفتر المختبر يسجّل تجاربك ونتائجها لتقارن بينها. الاستنتاج عليك: فكّ الشفرة بأقل عدد من الفحوص.', 'The lab notebook records your experiments and their scores so you can compare them. The deduction is yours: decode the robot in as few checks as you can.'],
];

function levelDetails(levelId, t) {
  const level = FACELAB_LEVELS[levelId];
  const parts = Object.keys(level.parts).length;
  const sizeText = t(`${plural('ar', parts, PARTS_COUNT)} × ${parts} خيارات`, `${plural('en', parts, PARTS_COUNT)} × ${parts} options`);
  if (levelId === 'expert') return t(`${sizeText} · العدد فقط · خيارات متشابهة`, `${sizeText} · count only · look-alike options`);
  return t(`${sizeText} · العدد فقط`, `${sizeText} · count only`);
}

/* Face Lab sheet: how to play in three steps, and the three levels with stars, bests and targets. */
export function FaceLabSheet() {
  const { t, language } = useLanguage();
  const { record } = useArcade();
  useArcadeTitle([`${game.name[0]} — ألعاب روبوتاكتيك | RoboTactic`, `${game.name[1]} — RoboTactic Arcade | RoboTactic`]);
  const levels = getLevelStates(record, GAME_ID);
  const stars = getGameStars(record, GAME_ID);

  return (
    <div className="container fl-sheet">
      <header className="fl-sheet__head">
        <GameArt gameId={GAME_ID} className="fl-sheet__art" />
        <div className="fl-sheet__intro">
          <p className="arc-overline">{t('ألعاب روبوتاكتيك', 'RoboTactic Arcade')}</p>
          <h1 className="fl-sheet__title">{t(game.name)}</h1>
          <p className="fl-sheet__summary">{t(game.summary)}</p>
          <p className="fl-sheet__stars">
            <Stars count={1} max={1} size={18} />
            <span>{t('نجوم هذه اللعبة', 'Stars in this game')}</span>
            <strong><bdi>{stars} / {ARCADE_LEVELS.length * MAX_STARS_PER_LEVEL}</bdi></strong>
          </p>
        </div>
      </header>

      <section className="fl-sheet__section" aria-labelledby="fl-how-title">
        <h2 id="fl-how-title" className="fl-sheet__section-title">{t('طريقة اللعب', 'How to play')}</h2>
        <ol className="fl-sheet__steps">
          {STEPS.map((step, index) => (
            <li key={step[1]}><span className="fl-sheet__step-number" aria-hidden="true">{index + 1}</span><p>{t(step)}</p></li>
          ))}
        </ol>
      </section>

      <section className="fl-sheet__section" aria-labelledby="fl-levels-title">
        <h2 id="fl-levels-title" className="fl-sheet__section-title">{t('اختر مستوى', 'Choose a level')}</h2>
        <ul className="fl-sheet__levels">
          {levels.map((level) => {
            const targets = starTargets(level.id);
            const name = t(level.name);
            return (
              <li key={level.id}>
                <article className={`fl-level fl-level--${level.status}`} aria-labelledby={`fl-level-${level.id}`}>
                  <div className="fl-level__head">
                    <h3 id={`fl-level-${level.id}`} className="fl-level__name">{name}</h3>
                    {level.unlocked
                      ? <Stars count={level.stars} size={20} label={t(`${level.stars} من ${MAX_STARS_PER_LEVEL} نجوم`, `${level.stars} of ${MAX_STARS_PER_LEVEL} stars`)} />
                      : <ArcadeIcon name="lock" size={20} label={t('مقفل', 'Locked')} />}
                  </div>
                  <p className="fl-level__details">{levelDetails(level.id, t)}</p>
                  <dl className="fl-level__facts">
                    <div><dt>{t('أفضل نتيجة', 'Best')}</dt><dd>{level.best.checks
                      ? <>{plural(language, level.best.checks, CHECKS)} · <bdi>{formatDuration(level.best.timeMs ?? 0)}</bdi></>
                      : t('لا توجد بعد', 'None yet')}</dd></div>
                    <div><dt>{t('النجوم', 'Stars')}</dt><dd>{t(`3 عند ${plural('ar', targets.three, CHECKS)} أو أقل · 2 عند ${plural('ar', targets.two, CHECKS)} أو أقل`, `3 at ${targets.three} checks or fewer · 2 at ${targets.two} or fewer`)}</dd></div>
                  </dl>
                  {level.unlocked ? (
                    <ArcadeButton to={`/arcade/${GAME_ID}/${level.id}`} variant={level.stars > 0 ? 'secondary' : 'primary'} icon="play"
                      label={level.stars > 0 ? t(`العب «${name}» مرة أخرى`, `Play ${name} again`) : t(`العب مستوى «${name}»`, `Play ${name}`)}>
                      {level.stars > 0 ? t('العب مرة أخرى', 'Play again') : t('العب', 'Play')}
                    </ArcadeButton>
                  ) : (
                    <p className="fl-level__locked">{t(`اجمع نجمة واحدة في «${t(level.requires.name)}» لفتحه.`, `Earn 1 star in ${t(level.requires.name)} to unlock it.`)}</p>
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

/* /arcade/face-lab/:level — a locked level explains how to open it instead of starting. */
export function FaceLabLevelRoute({ levelId }) {
  const { t } = useLanguage();
  const { record } = useArcade();
  const [round, setRound] = useState(0);
  const level = getLevelStates(record, GAME_ID).find((item) => item.id === levelId);
  const name = t(level.name);
  useArcadeTitle([`${level.name[0]} · ${game.name[0]} | RoboTactic`, `${level.name[1]} · ${game.name[1]} | RoboTactic`]);

  if (!level.unlocked) {
    return (
      <div className="container fl-locked">
        <ArcadeIcon name="lock" size={32} />
        <h1 className="fl-sheet__title">{t(`مستوى «${name}» مقفل`, `${name} is locked`)}</h1>
        <p>{t(`اجمع نجمة واحدة في «${t(level.requires.name)}» لفتحه.`, `Earn 1 star in ${t(level.requires.name)} to unlock it.`)}</p>
        <ArcadeButton to={`/arcade/${GAME_ID}`} variant="primary" icon="back" iconClassName="arc-flip-rtl">{t('اختر مستوى', 'Choose a level')}</ArcadeButton>
      </div>
    );
  }
  // A new key starts a completely fresh round: the old one unmounts and all its timers stop.
  return <FaceLabGame key={`${levelId}-${round}`} levelId={levelId} onRestart={() => setRound((value) => value + 1)} />;
}
