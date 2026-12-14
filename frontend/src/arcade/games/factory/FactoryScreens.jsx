import { useRef, useState } from 'react';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeDialog from '../../components/ArcadeDialog/ArcadeDialog';
import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import Stars from '../../components/Stars/Stars';
import FactoryGame from './FactoryGame';
import { FACTORY_LEVELS, stepDuration, totalSteps } from './rules';
import { ARCADE_LEVELS, findGame } from '../../data/games';
import { MAX_STARS_PER_LEVEL, getGameStars, getLevelStates } from '../../domain/progress';
import { useArcade } from '../../state/useArcade';
import { useArcadeTitle } from '../../hooks/useArcadeTitle';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import { LeagueLevels, ModeSwitch, useArcadeMode } from '../../league/LeagueScreens';

const GAME_ID = 'robo-factory';
const game = findGame(GAME_ID);

const STEPS = [
  ['يخرج كل روبوت من بوابة البداية ومعه بطاقة طلبه: هيكل وطلاء وهوائي ووجه. الطلبات التالية تنتظر عند البوابة.', 'Each robot rolls out of the start hatch with its order tag: a chassis, a shell, an antenna and a face. The next orders wait by the hatch.'],
  ['الآلات الأربع تعمل دائمًا: زر الآلة يركّب قطعتها على الروبوت الذي تحتها الآن، ويمكنك تبديلها ما دام هناك. بعض الطلبات تريد طلاءً بلونين أو عينين مختلفتين: اضغط الأول ثم الثاني، و«مسح» يعيدها من البداية.', 'All four machines are always on: a machine’s button fits its part on the robot under it right now, and you can swap it while the robot is there. Some orders want a two-colour shell or two different eyes: press the first, then the second; Clear starts that part again.'],
  ['عند البوابة يُفحص كل روبوت. الروبوت الخاطئ يكلّفك فرصة، ولديك ثلاث فرص في المستويين المؤقتين.', 'Each robot is checked at the gate. A wrong robot costs a chance; the timed levels give you three.'],
];

// Level names from the catalogue: [0] is untimed; from [2] up two robots share the belt (FACTORY_LEVELS spacing).
const [UNTIMED, , TWO_ROBOTS] = ARCADE_LEVELS.map((level) => level.name);
const SLOWER_NOTE = [
  `تحتاج وقتًا أطول؟ فعّل «حزام أبطأ» من الإعدادات: يتحرك الحزام بنصف السرعة في كل المستويات بعد «${UNTIMED[0]}». مستوى «${UNTIMED[0]}» بلا مؤقّت. و«روبوت واحد في كل مرة» يُبقي روبوتًا واحدًا على الحزام من مستوى «${TWO_ROBOTS[0]}» فما فوق؛ يسري من الوردية التالية.`,
  `Need more time? Turn on Slower belt in Settings: on every level after ${UNTIMED[1]} the belt runs at half speed. ${UNTIMED[1]} has no timer. One robot at a time keeps a single robot on the belt from ${TWO_ROBOTS[1]} up; it applies from the next shift.`,
];

const seconds = (ms) => (ms / 1000).toFixed(1);

function levelDetails(levelId, t, { oneRobot = false } = {}) {
  const level = FACTORY_LEVELS[levelId];
  const robots = t(`${level.robots} روبوتات`, `${level.robots} robots`);
  const mixed = level.mixed.shell + level.mixed.face > 0 ? t(' · بعضها بلونين أو عينين مختلفتين', ' · some with two colours or two different eyes') : '';
  if (level.belt === 'manual') return t(`${robots} · دون مؤقّت: يتحرك الحزام بعد القطعة الصحيحة أو بزر «التالي»، و«رجوع» يعيده · 3 قطع في كل صندوق${mixed}`, `${robots} · untimed: the belt moves on after the right part, or when you press Next; Back moves it back · 3 parts per tray${mixed}`);
  const first = seconds(stepDuration(levelId, 0));
  const last = seconds(stepDuration(levelId, totalSteps(levelId) - 1));
  const pace = first === last ? t(`${first} ث لكل محطة`, `${first} s per station`) : t(`${first} ← ${last} ث لكل محطة`, `${first} → ${last} s per station`);
  if (level.spacing < 4) {
    return oneRobot
      ? t(`${robots} · روبوت واحد على الحزام («روبوت واحد في كل مرة» مفعّل) · ${pace}${mixed}`, `${robots} · one on the belt (One robot at a time is on) · ${pace}${mixed}`)
      : t(`${robots} · روبوتان على الحزام · ${pace}${mixed}`, `${robots} · two on the belt · ${pace}${mixed}`);
  }
  return t(`${robots} · حزام مؤقّت · ${pace}${mixed}`, `${robots} · timed belt · ${pace}${mixed}`);
}

/* The level's shift in miniature: one tile per robot to build, the first one on the belt. A picture only. */
function MiniPicture({ levelId }) {
  const robots = FACTORY_LEVELS[levelId].robots;
  return (
    <span className="rf-mini" style={{ '--columns': robots / 2 }} aria-hidden="true">
      {Array.from({ length: robots }, (_, i) => <i key={i} data-up={i === 0 || undefined} />)}
    </span>
  );
}

/* "6 robots · untimed" or "8 robots · 2.2 s per station": what a player needs to choose a level. */
function levelSize(levelId, t) {
  const level = FACTORY_LEVELS[levelId];
  const robots = t(`${level.robots} روبوتات`, `${level.robots} robots`);
  if (level.belt === 'manual') return t(`${robots} · دون مؤقّت`, `${robots} · untimed`);
  const first = seconds(stepDuration(levelId, 0)); const last = seconds(stepDuration(levelId, totalSteps(levelId) - 1));
  return first === last ? t(`${robots} · ${first} ث لكل محطة`, `${robots} · ${first} s per station`) : t(`${robots} · ${first} ← ${last} ث لكل محطة`, `${robots} · ${first} → ${last} s per station`);
}

/* Game sheet: the name, one line of what to do, the stars, and the five levels to choose from.
   The steps and each level's details are one tap away in the help dialog. */
export function FactorySheet() {
  const mode = useArcadeMode();
  const { t } = useLanguage();
  const { record } = useArcade();
  useArcadeTitle([`${game.name[0]} — ألعاب روبوتاكتيك | RoboTactic`, `${game.name[1]} — RoboTactic Arcade | RoboTactic`]);
  const levels = getLevelStates(record, GAME_ID);
  const stars = getGameStars(record, GAME_ID);

  const [help, setHelp] = useState(false);
  const closeRef = useRef(null);
  // The level to play next gets the one primary button: the first open level without stars, else the last open one.
  const next = levels.find((level) => level.unlocked && level.stars === 0) ?? [...levels].reverse().find((level) => level.unlocked);

  return (
    <div className="container rf-sheet">
      <header className="rf-sheet__head">
        <ArcadeButton to="/arcade" variant="quiet" icon="back" iconClassName="arc-flip-rtl" label={t('العودة إلى الألعاب', 'Back to the Arcade')} />
        <div className="rf-sheet__intro">
          <h1 className="rf-sheet__title">{t(game.name)}</h1>
          <p className="rf-sheet__summary">{t('ابنِ كل روبوت كما في طلبه قبل أن يغادر الخط.', 'Build each robot to its order before it leaves the line.')}</p>
        </div>
        <p className="rf-sheet__stars">
          <Stars count={1} max={1} size={18} />
          <span className="sr-only">{t('نجوم هذه اللعبة', 'Stars in this game')}</span>
          <strong><bdi>{stars} / {ARCADE_LEVELS.length * MAX_STARS_PER_LEVEL}</bdi></strong>
        </p>
        <ArcadeButton variant="quiet" icon="info" className="rf-sheet__help" onClick={() => setHelp(true)}>{t('كيف ألعب؟', 'How to play')}</ArcadeButton>
      </header>

      <ModeSwitch gameId={GAME_ID} />
      {mode === 'league' ? <LeagueLevels gameId={GAME_ID} /> : (
        <ul className="rf-sheet__levels" aria-label={t('اختر مستوى', 'Choose a level')}>
          {levels.map((level) => {
            const name = t(level.name);
            return (
              <li key={level.id}>
                <article className={`rf-level rf-level--${level.status}`} data-next={level === next || undefined} aria-labelledby={`rf-level-${level.id}`}>
                  <div className="rf-level__head">
                    <h2 id={`rf-level-${level.id}`} className="rf-level__name">{name}</h2>
                    {level.unlocked
                      ? <Stars count={level.stars} size={20} label={t(`${level.stars} من ${MAX_STARS_PER_LEVEL} نجوم`, `${level.stars} of ${MAX_STARS_PER_LEVEL} stars`)} />
                      : <ArcadeIcon name="lock" size={20} label={t('مقفل', 'Locked')} />}
                  </div>
                  <MiniPicture levelId={level.id} />
                  <p className="rf-level__size">{levelSize(level.id, t)}</p>
                  <p className="rf-level__meta">
                    {!level.unlocked
                      ? t(`نجمة واحدة في «${t(level.requires.name)}» لفتحه`, `1 star in ${t(level.requires.name)} to unlock`)
                      : level.best.score
                        ? t(`أفضل نتيجة: ${level.best.score.toLocaleString('en')} نقطة`, `Best: ${level.best.score.toLocaleString('en')} points`)
                        : t(`3 نجوم عند ${FACTORY_LEVELS[level.id].stars.three} من ${FACTORY_LEVELS[level.id].robots} صحيحة`, `3 stars at ${FACTORY_LEVELS[level.id].stars.three} of ${FACTORY_LEVELS[level.id].robots} right`)}
                  </p>
                  {level.unlocked && (
                    <ArcadeButton to={`/arcade/${GAME_ID}/${level.id}`} variant={level === next ? 'primary' : 'secondary'} icon="play" className="rf-level__play"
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

      <ArcadeDialog open={help} onCancel={() => setHelp(false)} labelledBy="rf-help-title" initialFocus={closeRef} className="rf-help">
        <h2 id="rf-help-title" className="arc-dialog__title">{t('طريقة اللعب', 'How to play')}</h2>
        <ol className="rf-help__steps">
          {STEPS.map((step) => <li key={step[1]}>{t(step)}</li>)}
        </ol>
        <p className="rf-help__note"><ArcadeIcon name="clock" size={18} /><span>{t(SLOWER_NOTE)}</span></p>
        <h3 className="arc-dialog__subtitle">{t('المستويات والنجوم', 'Levels and stars')}</h3>
        <dl className="rf-help__targets">
          {levels.map((level) => {
            const targets = FACTORY_LEVELS[level.id].stars; const total = FACTORY_LEVELS[level.id].robots;
            return (
              <div key={level.id}>
                <dt>{t(level.name)}</dt>
                <dd>{levelDetails(level.id, t, { oneRobot: record.settings.oneRobot })}</dd>
                <dd>{t(`3 نجوم عند ${targets.three} من ${total} صحيحة · 2 عند ${targets.two} · 1 عند ${targets.one}`, `3 stars at ${targets.three} of ${total} right · 2 at ${targets.two} · 1 at ${targets.one}`)}</dd>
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

/* /arcade/robo-factory/:level — a locked level explains how to open it instead of starting. */
export function FactoryLevelRoute({ levelId }) {
  const { t } = useLanguage();
  const { record } = useArcade();
  const [round, setRound] = useState(0);
  const level = getLevelStates(record, GAME_ID).find((item) => item.id === levelId);
  const name = t(level.name);
  useArcadeTitle([`${level.name[0]} · ${game.name[0]} | RoboTactic`, `${level.name[1]} · ${game.name[1]} | RoboTactic`]);

  if (!level.unlocked) {
    return (
      <div className="container rf-locked">
        <ArcadeIcon name="lock" size={32} />
        <h1 className="rf-sheet__title">{t(`مستوى «${name}» مقفل`, `${name} is locked`)}</h1>
        <p>{t(`اجمع نجمة واحدة في «${t(level.requires.name)}» لفتحه.`, `Earn 1 star in ${t(level.requires.name)} to unlock it.`)}</p>
        <ArcadeButton to={`/arcade/${GAME_ID}`} variant="primary" icon="back" iconClassName="arc-flip-rtl">{t('اختر مستوى', 'Choose a level')}</ArcadeButton>
      </div>
    );
  }
  // A new key starts a completely fresh shift: the old one unmounts and all its timers stop.
  return <FactoryGame key={`${levelId}-${round}`} levelId={levelId} onRestart={() => setRound((value) => value + 1)} />;
}
