import ArcadeButton from '../ArcadeButton/ArcadeButton';
import Badge from '../Badge/Badge';
import GameArt from '../GameArt/GameArt';
import LevelIndicator from '../LevelIndicator/LevelIndicator';
import Stars from '../Stars/Stars';
import { ARCADE_LEVELS } from '../../data/games';
import { MAX_STARS_PER_LEVEL } from '../../domain/progress';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import './GameCard.css';

/*
  Hub card for one game: artwork, name, summary, the three levels and the game's stars.
  While a game is in development the card says so and its action opens the development page
  ("View levels"), never "Play".
*/
export default function GameCard({ game, levels, stars }) {
  const { t } = useLanguage();
  const titleId = `arc-game-${game.id}`;
  const maxStars = ARCADE_LEVELS.length * MAX_STARS_PER_LEVEL;
  const inDevelopment = game.status === 'in-development';
  const action = inDevelopment ? t('اعرض المستويات', 'View levels') : t('العب', 'Play');
  return (
    <article className="arc-card" aria-labelledby={titleId}>
      <GameArt gameId={game.id} className="arc-card__art" />
      <div className="arc-card__body">
        <div className="arc-card__head">
          <h3 id={titleId} className="arc-card__title">{t(game.name)}</h3>
          {inDevelopment && <Badge tone="dev">{t('قيد التطوير', 'In development')}</Badge>}
        </div>
        <p className="arc-card__summary">{t(game.summary)}</p>
        <ul className="arc-card__levels" aria-label={t('المستويات', 'Levels')}>
          {levels.map((level) => <li key={level.id}><LevelIndicator level={level} /></li>)}
        </ul>
        <div className="arc-card__foot">
          <p className="arc-card__stars">
            <span className="sr-only">{t('نجوم هذه اللعبة: ', 'Stars in this game: ')}</span>
            <Stars count={1} max={1} size={16} /> <bdi>{stars} / {maxStars}</bdi>
          </p>
          <ArcadeButton to={`/arcade/${game.id}`} variant={inDevelopment ? 'secondary' : 'primary'} label={`${action}: ${t(game.name)}`}>
            {action}
          </ArcadeButton>
        </div>
      </div>
    </article>
  );
}
