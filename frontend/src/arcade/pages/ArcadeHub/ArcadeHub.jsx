import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import ArcadeWorld from '../../components/ArcadeWorld/ArcadeWorld';
import { ARCADE_GAMES } from '../../data/games';
import { useFeatureVisibility } from '../../../services/api/FeatureVisibility';
import { useLeagueAvailable } from '../../league/useLeagueAvailable';
import { useArcadeTitle } from '../../hooks/useArcadeTitle';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import './ArcadeHub.css';

/* The Arcade's front page: the World Map (heading, total stars, mascot and the five game buildings).
   Under it, only when a game in the catalogue is not playable yet, a development notice says so;
   with every game playable nothing is rendered under the world. */
export default function ArcadeHub() {
  const { t } = useLanguage();
  useArcadeTitle(['ألعاب روبوتاكتيك | RoboTactic', 'RoboTactic Arcade | RoboTactic']);
  // Only games the website lists are named here (Private Preview: discovery only).
  const { isListed, status } = useFeatureVisibility();
  const leagueShown = useLeagueAvailable() === true; // G.2 decision 4
  const listed = ARCADE_GAMES.filter((game) => isListed(game.id));
  const playable = listed.filter((game) => game.status === 'playable');
  const inDevelopment = listed.filter((game) => game.status !== 'playable');
  const list = (games, language) => new Intl.ListFormat(language, { type: 'conjunction' }).format(games.map((game) => game.name[language === 'en' ? 1 : 0]));

  return (
    <>
      <ArcadeWorld />
      {status === 'failed' && (
        <div className="container arc-hub__body">
          <p className="arc-notice" role="status"><ArcadeIcon name="info" size={20} /> {t('تعذّر عرض الألعاب الآن. حاول مرة أخرى بعد قليل.', 'Games can’t be listed right now. Try again shortly.')}</p>
        </div>
      )}
      {leagueShown && (
        <>
      {/* The League (release decision 12): the competition's leaderboards, one step from the World Map. */}
      <div className="container arc-hub__body">
        <section className="arc-hub__league" aria-labelledby="arc-hub-league">
          <div>
            <p className="arc-hub__league-kicker"><ArcadeIcon name="clock" size={16} /> {t('الدوري', 'League')}</p>
            <h2 id="arc-hub-league" className="arc-hub__league-title">{t('نافس على لوحة الصدارة', 'Compete on the leaderboards')}</h2>
            <p className="arc-hub__league-text">{t('اختر «الدوري» في صفحة أي لعبة لتلعب جولات تنافسية، ثم تابع ترتيبك هنا.', 'Choose League on any game’s page to play competitive rounds, then follow your place here.')}</p>
          </div>
          <ArcadeButton to="/arcade/league" variant="primary" icon="next" iconClassName="arc-flip-rtl">{t('لوحة الصدارة', 'Leaderboards')}</ArcadeButton>
        </section>
      </div>
        </>
      )}
      {inDevelopment.length > 0 && (
        <div className="container arc-hub__body">
          <div className="arc-notice arc-notice--dev" role="note">
            <ArcadeIcon name="flask" size={18} />
            <p>
              <strong>{t('معاينة تطويرية.', 'Development preview.')}</strong>{' '}
              {/* Label-and-list wording avoids Arabic gender agreement with the game names. */}
              {playable.length > 0 && t(`جاهزة للّعب: ${list(playable, 'ar')}. `, `Ready to play: ${list(playable, 'en')}. `)}
              {t(`قيد التطوير: ${list(inDevelopment, 'ar')}.`, `Still in development: ${list(inDevelopment, 'en')}.`)}
            </p>
          </div>
        </div>
      )}
    </>
  );
}
