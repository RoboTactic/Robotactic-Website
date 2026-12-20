import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import ArcadeWorld from '../../components/ArcadeWorld/ArcadeWorld';
import { ARCADE_GAMES } from '../../data/games';
import { useFeatureVisibility } from '../../../services/api/FeatureVisibility';
import { useArcadeTitle } from '../../hooks/useArcadeTitle';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import './ArcadeHub.css';

/* The Arcade's front page: the World Map (heading, total stars, mascot, the game buildings
   and the leaderboard's cup).
   Under it, only when a game in the catalogue is not playable yet, a development notice says so;
   with every game playable nothing is rendered under the world. */
export default function ArcadeHub() {
  const { t } = useLanguage();
  useArcadeTitle(['ألعاب روبوتاكتيك | RoboTactic', 'RoboTactic Arcade | RoboTactic']);
  // Only games the website lists are named here (Private Preview: discovery only).
  const { isListed, status } = useFeatureVisibility();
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
