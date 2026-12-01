import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import Badge from '../../components/Badge/Badge';
import GameCard from '../../components/GameCard/GameCard';
import Mascot from '../../components/Mascot/Mascot';
import Stars from '../../components/Stars/Stars';
import { ARCADE_GAMES } from '../../data/games';
import { MAX_TOTAL_STARS, getGameStars, getLevelStates, getTotalStars } from '../../domain/progress';
import { useArcade, useReducedMotion } from '../../state/useArcade';
import { useArcadeTitle } from '../../hooks/useArcadeTitle';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import circuitPattern from '../../../pages/Workshops/assets/circuit-pattern.svg';
import './ArcadeHub.css';

/* The Arcade's front page: mascot welcome, total stars, the three games, and the concept credit. */
export default function ArcadeHub() {
  const { t } = useLanguage();
  const { record } = useArcade();
  const reduceMotion = useReducedMotion();
  useArcadeTitle(['ألعاب روبوتاكتيك | RoboTactic', 'RoboTactic Arcade | RoboTactic']);
  const total = getTotalStars(record);
  const playable = ARCADE_GAMES.filter((game) => game.status === 'playable');
  const inDevelopment = ARCADE_GAMES.filter((game) => game.status !== 'playable');
  const list = (games, language) => new Intl.ListFormat(language, { type: 'conjunction' }).format(games.map((game) => game.name[language === 'en' ? 1 : 0]));

  return (
    <>
      <section className="arc-hub__hero" aria-labelledby="arc-hub-title">
        <img className="arc-hub__pattern" src={circuitPattern} alt="" />
        <div className="container arc-hub__hero-inner">
          <div className="arc-hub__intro">
            <p className="arc-overline">{t('ألعاب روبوتاكتيك', 'RoboTactic Arcade')}</p>
            <h1 id="arc-hub-title" className="arc-hub__title">{t('العب، فكّر، وابنِ روبوتك', 'Play, think, build your robot')}</h1>
            <p className="arc-hub__lead">
              {t('ثلاث ألعاب قصيرة من مختبر روبوتاكتيك. اجمع النجوم لتفتح المستويات التالية.', 'Three short games from the RoboTactic lab. Earn stars to unlock the next levels.')}
            </p>
            <div className="arc-hub__progress">
              <p className="arc-hub__progress-label">
                <Stars count={1} max={1} size={20} />
                <span>{t('نجومك', 'Your stars')}</span>
                <strong><bdi>{total} / {MAX_TOTAL_STARS}</bdi></strong>
              </p>
              <span className="arc-hub__meter" aria-hidden="true">
                <span style={{ inlineSize: `${(total / MAX_TOTAL_STARS) * 100}%` }} />
              </span>
            </div>
          </div>
          <div className="arc-hub__mascot">
            <Mascot greet={!reduceMotion} label={t('روبوت روبوتاكتيك، مرشدك في الألعاب', 'The RoboTactic robot, your Arcade guide')} />
          </div>
        </div>
      </section>

      <div className="container arc-hub__body">
        {inDevelopment.length > 0 && (
          <div className="arc-notice arc-notice--dev" role="note">
            <ArcadeIcon name="flask" size={18} />
            <p>
              <strong>{t('معاينة تطويرية.', 'Development preview.')}</strong>{' '}
              {/* Label-and-list wording avoids Arabic gender agreement with the game names. */}
              {playable.length > 0 && t(`جاهزة للّعب: ${list(playable, 'ar')}. `, `Ready to play: ${list(playable, 'en')}. `)}
              {t(`قيد التطوير: ${list(inDevelopment, 'ar')}.`, `Still in development: ${list(inDevelopment, 'en')}.`)}
            </p>
          </div>
        )}

        <section aria-labelledby="arc-games-title">
          <h2 id="arc-games-title" className="arc-hub__section-title">{t('اختر لعبة', 'Choose a game')}</h2>
          <ul className="arc-hub__games">
            {ARCADE_GAMES.map((game) => (
              <li key={game.id}>
                <GameCard game={game} levels={getLevelStates(record, game.id)} stars={getGameStars(record, game.id)} />
              </li>
            ))}
          </ul>
        </section>

        <aside className="arc-hub__credit" aria-label={t('فكرة اللعبة', 'Game concept')}>
          <Badge tone="dev">{t('نص مؤقت', 'Placeholder text')}</Badge>
          <p>{t('فكرة اللعبة الأصلية: [الاسم والصياغة بانتظار التأكيد]', 'Original game concept: [name and wording to be confirmed]')}</p>
        </aside>
      </div>
    </>
  );
}
