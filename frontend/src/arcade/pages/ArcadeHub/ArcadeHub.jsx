import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import ArcadeWorld from '../../components/ArcadeWorld/ArcadeWorld';
import { ARCADE_GAMES } from '../../data/games';
import { useArcadeTitle } from '../../hooks/useArcadeTitle';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import './ArcadeHub.css';

/* The Arcade's front page: the World Map (heading, total stars, mascot and the five game buildings).
   Under it, only when a game in the catalogue is not playable yet, a development notice says so;
   with every game playable nothing is rendered under the world. */
export default function ArcadeHub() {
  const { t } = useLanguage();
  useArcadeTitle(['ألعاب روبوتاكتيك | RoboTactic', 'RoboTactic Arcade | RoboTactic']);
  const playable = ARCADE_GAMES.filter((game) => game.status === 'playable');
  const inDevelopment = ARCADE_GAMES.filter((game) => game.status !== 'playable');
  const list = (games, language) => new Intl.ListFormat(language, { type: 'conjunction' }).format(games.map((game) => game.name[language === 'en' ? 1 : 0]));

  return (
    <>
      <ArcadeWorld />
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
