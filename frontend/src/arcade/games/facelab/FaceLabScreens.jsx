import { useRef, useState } from 'react';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeDialog from '../../components/ArcadeDialog/ArcadeDialog';
import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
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
import { LeagueLevels, ModeSwitch, useArcadeMode } from '../../league/LeagueScreens';

const GAME_ID = 'face-lab';
const game = findGame(GAME_ID);

const STEPS = [
  ['الماسح يخفي روبوتًا. جهّز روبوتك باختيار خيار واحد لكل جزء.', 'The scanner hides a robot. Set up yours by choosing one option for each part.'],
  ['اضغط «افحص». يخبرك الماسح بعدد الأجزاء المطابقة فقط، لا بأيّها، في كل المستويات.', 'Press Check. On every level the scanner tells you only how many parts match, never which ones.'],
  ['دفتر المختبر يسجّل تجاربك ونتائجها لتقارن بينها. الاستنتاج عليك: فكّ الشفرة بأقل عدد من الفحوص.', 'The lab notebook records your experiments and their scores so you can compare them. The deduction is yours: decode the robot in as few checks as you can.'],
];

/* "3 parts × 3 options": what a player needs to choose a level. */
function levelSize(levelId, t) {
  const parts = Object.keys(FACELAB_LEVELS[levelId].parts).length;
  const options = Object.values(FACELAB_LEVELS[levelId].parts)[0].length;
  return t(`${plural('ar', parts, PARTS_COUNT)} × ${options} خيارات`, `${plural('en', parts, PARTS_COUNT)} × ${options} options`);
}

function levelDetails(levelId, t) {
  const level = FACELAB_LEVELS[levelId];
  const parts = Object.keys(level.parts).length;
  const options = Object.values(level.parts)[0].length;
  const sizeText = t(`${plural('ar', parts, PARTS_COUNT)} × ${options} خيارات`, `${plural('en', parts, PARTS_COUNT)} × ${options} options`);
  if (['expert', 'master', 'legend'].includes(levelId)) return t(`${sizeText} · العدد فقط · خيارات متشابهة`, `${sizeText} · count only · look-alike options`);
  return t(`${sizeText} · العدد فقط`, `${sizeText} · count only`);
}

/* The level's puzzle in miniature: one row per part, one tile per option, one option chosen in each. A picture only. */
function MiniPicture({ levelId }) {
  const parts = Object.keys(FACELAB_LEVELS[levelId].parts).length;
  const options = Object.values(FACELAB_LEVELS[levelId].parts)[0].length;
  return (
    <span className="fl-mini" style={{ '--columns': options }} aria-hidden="true">
      {Array.from({ length: parts * options }, (_, i) => <i key={i} data-up={i % options === (Math.floor(i / options) * 2 + 1) % options || undefined} />)}
    </span>
  );
}

/* Game sheet: the name, one line of what to do, the stars, and the five levels to choose from.
   The steps and each level's details are one tap away in the help dialog. */
export function FaceLabSheet() {
  const mode = useArcadeMode();
  const { t, language } = useLanguage();
  const { record } = useArcade();
  useArcadeTitle([`${game.name[0]} — ألعاب روبوتاكتيك | RoboTactic`, `${game.name[1]} — RoboTactic Arcade | RoboTactic`]);
  const levels = getLevelStates(record, GAME_ID);
  const stars = getGameStars(record, GAME_ID);

  const [help, setHelp] = useState(false);
  const closeRef = useRef(null);
  // The level to play next gets the one primary button: the first open level without stars, else the last open one.
  const next = levels.find((level) => level.unlocked && level.stars === 0) ?? [...levels].reverse().find((level) => level.unlocked);

  return (
    <div className="container fl-sheet">
      <header className="fl-sheet__head">
        <ArcadeButton to="/arcade" variant="quiet" icon="back" iconClassName="arc-flip-rtl" label={t('العودة إلى الألعاب', 'Back to the Arcade')} />
        <div className="fl-sheet__intro">
          <h1 className="fl-sheet__title">{t(game.name)}</h1>
          <p className="fl-sheet__summary">{t('اكتشف الروبوت المخفي من عدد الأجزاء المطابقة.', 'Find the hidden robot from how many parts match.')}</p>
        </div>
        <p className="fl-sheet__stars">
          <Stars count={1} max={1} size={18} />
          <span className="sr-only">{t('نجوم هذه اللعبة', 'Stars in this game')}</span>
          <strong><bdi>{stars} / {ARCADE_LEVELS.length * MAX_STARS_PER_LEVEL}</bdi></strong>
        </p>
        <ArcadeButton variant="quiet" icon="info" className="fl-sheet__help" onClick={() => setHelp(true)}>{t('كيف ألعب؟', 'How to play')}</ArcadeButton>
      </header>

      <ModeSwitch gameId={GAME_ID} />
      {mode === 'league' ? <LeagueLevels gameId={GAME_ID} /> : (
        <ul className="fl-sheet__levels" aria-label={t('اختر مستوى', 'Choose a level')}>
          {levels.map((level) => {
            const name = t(level.name);
            return (
              <li key={level.id}>
                <article className={`fl-level fl-level--${level.status}`} data-next={level === next || undefined} aria-labelledby={`fl-level-${level.id}`}>
                  <div className="fl-level__head">
                    <h2 id={`fl-level-${level.id}`} className="fl-level__name">{name}</h2>
                    {level.unlocked
                      ? <Stars count={level.stars} size={20} label={t(`${level.stars} من ${MAX_STARS_PER_LEVEL} نجوم`, `${level.stars} of ${MAX_STARS_PER_LEVEL} stars`)} />
                      : <ArcadeIcon name="lock" size={20} label={t('مقفل', 'Locked')} />}
                  </div>
                  <MiniPicture levelId={level.id} />
                  <p className="fl-level__size">{levelSize(level.id, t)}</p>
                  <p className="fl-level__meta">
                    {!level.unlocked
                      ? t(`نجمة واحدة في «${t(level.requires.name)}» لفتحه`, `1 star in ${t(level.requires.name)} to unlock`)
                      : level.best.checks
                        ? <>{t('أفضل نتيجة', 'Best')}: {plural(language, level.best.checks, CHECKS)} · <bdi>{formatDuration(level.best.timeMs ?? 0)}</bdi></>
                        : t(`3 نجوم عند ${plural('ar', starTargets(level.id).three, CHECKS)} أو أقل`, `3 stars at ${starTargets(level.id).three} checks or fewer`)}
                  </p>
                  {level.unlocked && (
                    <ArcadeButton to={`/arcade/${GAME_ID}/${level.id}`} variant={level === next ? 'primary' : 'secondary'} icon="play" className="fl-level__play"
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

      <ArcadeDialog open={help} onCancel={() => setHelp(false)} labelledBy="fl-help-title" initialFocus={closeRef} className="fl-help">
        <h2 id="fl-help-title" className="arc-dialog__title">{t('طريقة اللعب', 'How to play')}</h2>
        <ol className="fl-help__steps">
          {STEPS.map((step) => <li key={step[1]}>{t(step)}</li>)}
        </ol>
        <h3 className="arc-dialog__subtitle">{t('المستويات والنجوم', 'Levels and stars')}</h3>
        <dl className="fl-help__targets">
          {levels.map((level) => {
            const targets = starTargets(level.id);
            return (
              <div key={level.id}>
                <dt>{t(level.name)}</dt>
                <dd>{levelDetails(level.id, t)}</dd>
                <dd>{t(`3 نجوم عند ${plural('ar', targets.three, CHECKS)} أو أقل، ونجمتان عند ${plural('ar', targets.two, CHECKS)} أو أقل.`, `3 stars at ${targets.three} checks or fewer, 2 at ${targets.two} or fewer.`)}</dd>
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
