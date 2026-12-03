import { useState } from 'react';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import GameArt from '../../components/GameArt/GameArt';
import Stars from '../../components/Stars/Stars';
import FactoryGame from './FactoryGame';
import { FACTORY_LEVELS, stepDuration, totalSteps } from './rules';
import { ARCADE_LEVELS, findGame } from '../../data/games';
import { MAX_STARS_PER_LEVEL, getGameStars, getLevelStates } from '../../domain/progress';
import { useArcade } from '../../state/useArcade';
import { useArcadeTitle } from '../../hooks/useArcadeTitle';
import { useLanguage } from '../../../services/api/publicContentLanguage';

const GAME_ID = 'robo-factory';
const game = findGame(GAME_ID);

const STEPS = [
  ['يخرج كل روبوت من بوابة البداية ومعه بطاقة طلبه: هيكل وطلاء وهوائي ووجه. الطلبات التالية تنتظر عند البوابة.', 'Each robot rolls out of the start hatch with its order tag: a chassis, a shell, an antenna and a face. The next orders wait by the hatch.'],
  ['الآلات الأربع تعمل دائمًا: زر الآلة يركّب قطعتها على الروبوت الذي تحتها الآن، ويمكنك تبديلها ما دام هناك. بعض الطلبات تريد طلاءً بلونين أو عينين مختلفتين: اضغط الأول ثم الثاني، و«مسح» يعيدها من البداية.', 'All four machines are always on: a machine’s button fits its part on the robot under it right now, and you can swap it while the robot is there. Some orders want a two-colour shell or two different eyes: press the first, then the second; Clear starts that part again.'],
  ['عند البوابة يُفحص كل روبوت. الروبوت الخاطئ يكلّفك فرصة، ولديك ثلاث فرص في المستويين المؤقتين.', 'Each robot is checked at the gate. A wrong robot costs a chance; the timed levels give you three.'],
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

/* Robo Factory sheet: how to play in three steps, and the three levels with stars, bests and targets. */
export function FactorySheet() {
  const { t } = useLanguage();
  const { record } = useArcade();
  useArcadeTitle([`${game.name[0]} — ألعاب روبوتاكتيك | RoboTactic`, `${game.name[1]} — RoboTactic Arcade | RoboTactic`]);
  const levels = getLevelStates(record, GAME_ID);
  const stars = getGameStars(record, GAME_ID);

  return (
    <div className="container rf-sheet">
      <header className="rf-sheet__head">
        <GameArt gameId={GAME_ID} className="rf-sheet__art" />
        <div className="rf-sheet__intro">
          <p className="arc-overline">{t('ألعاب روبوتاكتيك', 'RoboTactic Arcade')}</p>
          <h1 className="rf-sheet__title">{t(game.name)}</h1>
          <p className="rf-sheet__summary">{t(game.summary)}</p>
          <p className="rf-sheet__stars">
            <Stars count={1} max={1} size={18} />
            <span>{t('نجوم هذه اللعبة', 'Stars in this game')}</span>
            <strong><bdi>{stars} / {ARCADE_LEVELS.length * MAX_STARS_PER_LEVEL}</bdi></strong>
          </p>
        </div>
      </header>

      <section className="rf-sheet__section" aria-labelledby="rf-how-title">
        <h2 id="rf-how-title" className="rf-sheet__section-title">{t('طريقة اللعب', 'How to play')}</h2>
        <ol className="rf-sheet__steps">
          {STEPS.map((step, index) => (
            <li key={step[1]}><span className="rf-sheet__step-number" aria-hidden="true">{index + 1}</span><p>{t(step)}</p></li>
          ))}
        </ol>
        <p className="rf-sheet__note">
          <ArcadeIcon name="clock" size={18} />
          <span>{t('تحتاج وقتًا أطول؟ فعّل «حزام أبطأ» من الإعدادات: يتحرك الحزام بنصف السرعة في مستويي «مهندس» و«خبير». مستوى «متدرّب» بلا مؤقّت. و«روبوت واحد في كل مرة» يُبقي روبوتًا واحدًا على حزام «خبير»؛ يسري من الوردية التالية.', 'Need more time? Turn on Slower belt in Settings: on Engineer and Expert the belt runs at half speed. Trainee has no timer. One robot at a time keeps a single robot on Expert’s belt; it applies from the next shift.')}</span>
        </p>
      </section>

      <section className="rf-sheet__section" aria-labelledby="rf-levels-title">
        <h2 id="rf-levels-title" className="rf-sheet__section-title">{t('اختر مستوى', 'Choose a level')}</h2>
        <ul className="rf-sheet__levels">
          {levels.map((level) => {
            const targets = FACTORY_LEVELS[level.id].stars;
            const total = FACTORY_LEVELS[level.id].robots;
            const name = t(level.name);
            return (
              <li key={level.id}>
                <article className={`rf-level rf-level--${level.status}`} aria-labelledby={`rf-level-${level.id}`}>
                  <div className="rf-level__head">
                    <h3 id={`rf-level-${level.id}`} className="rf-level__name">{name}</h3>
                    {level.unlocked
                      ? <Stars count={level.stars} size={20} label={t(`${level.stars} من ${MAX_STARS_PER_LEVEL} نجوم`, `${level.stars} of ${MAX_STARS_PER_LEVEL} stars`)} />
                      : <ArcadeIcon name="lock" size={20} label={t('مقفل', 'Locked')} />}
                  </div>
                  <p className="rf-level__details">{levelDetails(level.id, t, { oneRobot: record.settings.oneRobot })}</p>
                  <dl className="rf-level__facts">
                    <div><dt>{t('أفضل نتيجة', 'Best')}</dt><dd>{level.best.score
                      ? t(`${level.best.score.toLocaleString('en')} نقطة`, `${level.best.score.toLocaleString('en')} points`)
                      : t('لا توجد بعد', 'None yet')}</dd></div>
                    <div><dt>{t('النجوم', 'Stars')}</dt><dd>{t(
                      `3 عند ${targets.three} من ${total} صحيحة · 2 عند ${targets.two} · 1 عند ${targets.one}`,
                      `3 at ${targets.three} of ${total} right · 2 at ${targets.two} · 1 at ${targets.one}`,
                    )}</dd></div>
                  </dl>
                  {level.unlocked ? (
                    <ArcadeButton to={`/arcade/${GAME_ID}/${level.id}`} variant={level.stars > 0 ? 'secondary' : 'primary'} icon="play"
                      label={level.stars > 0 ? t(`العب «${name}» مرة أخرى`, `Play ${name} again`) : t(`العب مستوى «${name}»`, `Play ${name}`)}>
                      {level.stars > 0 ? t('العب مرة أخرى', 'Play again') : t('العب', 'Play')}
                    </ArcadeButton>
                  ) : (
                    <p className="rf-level__locked">{t(`اجمع نجمة واحدة في «${t(level.requires.name)}» لفتحه.`, `Earn 1 star in ${t(level.requires.name)} to unlock it.`)}</p>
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
