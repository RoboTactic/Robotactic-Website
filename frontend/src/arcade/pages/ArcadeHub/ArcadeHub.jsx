import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import ArcadeWorld from '../../components/ArcadeWorld/ArcadeWorld';
import Badge from '../../components/Badge/Badge';
import { WORLD_ART_STATUS } from '../../assets/artwork';
import { ARCADE_GAMES } from '../../data/games';
import { useArcadeTitle } from '../../hooks/useArcadeTitle';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import './ArcadeHub.css';

/* The Arcade's front page: the World Map (heading, total stars, mascot, the three game buildings),
   then the development notice when a game is not playable yet, the art status and the concept credit. */
export default function ArcadeHub() {
  const { t } = useLanguage();
  useArcadeTitle(['ألعاب روبوتاكتيك | RoboTactic', 'RoboTactic Arcade | RoboTactic']);
  const playable = ARCADE_GAMES.filter((game) => game.status === 'playable');
  const inDevelopment = ARCADE_GAMES.filter((game) => game.status !== 'playable');
  const list = (games, language) => new Intl.ListFormat(language, { type: 'conjunction' }).format(games.map((game) => game.name[language === 'en' ? 1 : 0]));

  return (
    <>
      <ArcadeWorld />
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
        <div className="arc-hub__footnotes">
          {WORLD_ART_STATUS !== 'final' && (
            <Badge tone="dev" icon="flask">{t('رسوم العالم: إطارات أسلوبية · ليست نهائية', 'World art: style frames · not final')}</Badge>
          )}
          <aside className="arc-hub__credit" aria-label={t('فكرة اللعبة', 'Game concept')}>
            <Badge tone="dev">{t('نص مؤقت', 'Placeholder text')}</Badge>
            <p>{t('فكرة اللعبة الأصلية: [الاسم والصياغة بانتظار التأكيد]', 'Original game concept: [name and wording to be confirmed]')}</p>
          </aside>
        </div>
      </div>
    </>
  );
}
