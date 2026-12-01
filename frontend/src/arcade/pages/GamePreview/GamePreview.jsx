import { Suspense, lazy } from 'react';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import Badge from '../../components/Badge/Badge';
import GameArt from '../../components/GameArt/GameArt';
import LevelIndicator from '../../components/LevelIndicator/LevelIndicator';
import Stars from '../../components/Stars/Stars';
import { ARCADE_LEVELS } from '../../data/games';
import { MAX_STARS_PER_LEVEL, getGameStars, getLevelStates } from '../../domain/progress';
import { useArcade } from '../../state/useArcade';
import { useArcadeTitle } from '../../hooks/useArcadeTitle';
import { isArcadeDevToolsEnabled } from '../../dev/devTools';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import './GamePreview.css';

// Explicit developer mode only (see dev/devTools.js). In production import.meta.env.DEV is the
// constant false, so this whole expression folds to null and the tool's chunk is never built.
const DevProgressTools = import.meta.env.DEV && isArcadeDevToolsEnabled(import.meta.env)
  ? lazy(() => import('../../dev/DevProgressTools'))
  : null;

/*
  A game's page while the game is in development: what it is, its levels with the visitor's
  saved progress, and a clear note that it cannot be played yet. No game mechanics here.
*/
export default function GamePreview({ game }) {
  const { t } = useLanguage();
  const { record } = useArcade();
  const name = t(game.name);
  useArcadeTitle([`${game.name[0]} — ألعاب روبوتاكتيك | RoboTactic`, `${game.name[1]} — RoboTactic Arcade | RoboTactic`]);
  const levels = getLevelStates(record, game.id);
  const stars = getGameStars(record, game.id);

  return (
    <div className="container arc-game">
      <header className="arc-game__head">
        <GameArt gameId={game.id} className="arc-game__art" />
        <div className="arc-game__intro">
          <p className="arc-overline">{t('ألعاب روبوتاكتيك', 'RoboTactic Arcade')}</p>
          <h1 className="arc-game__title">{name}</h1>
          <p className="arc-game__summary">{t(game.summary)}</p>
          <div className="arc-game__meta">
            <Badge tone="dev">{t('قيد التطوير', 'In development')}</Badge>
            <p className="arc-game__stars">
              <Stars count={1} max={1} size={18} />
              <span>{t('نجوم هذه اللعبة', 'Stars in this game')}</span>
              <strong><bdi>{stars} / {ARCADE_LEVELS.length * MAX_STARS_PER_LEVEL}</bdi></strong>
            </p>
          </div>
        </div>
      </header>

      <div className="arc-notice arc-notice--dev" role="note">
        <ArcadeIcon name="flask" size={18} />
        <p>
          <strong>{t('صفحة تطوير مؤقتة.', 'Temporary development page.')}</strong>{' '}
          {t(`لعبة «${name}» غير قابلة للّعب بعد؛ تُبنى في مرحلة لاحقة. تعرض هذه الصفحة المستويات وتقدّمك المحفوظ فقط.`,
            `${name} is not playable yet; it is built in a later phase. This page only shows the levels and your saved progress.`)}
        </p>
      </div>

      <section className="arc-game__levels" aria-labelledby="arc-levels-title">
        <h2 id="arc-levels-title" className="arc-game__section-title">{t('المستويات', 'Levels')}</h2>
        <p className="arc-game__rule">{t('يُفتح كل مستوى بنجمة واحدة في المستوى الذي قبله، داخل هذه اللعبة فقط.', 'Each level opens with 1 star in the level before it, within this game only.')}</p>
        <ol className="arc-game__level-list">
          {levels.map((level) => <li key={level.id}><LevelIndicator level={level} variant="detailed" /></li>)}
        </ol>
      </section>

      {DevProgressTools && (
        <Suspense fallback={null}>
          <DevProgressTools game={game} levels={levels} />
        </Suspense>
      )}

      <div>
        <ArcadeButton to="/arcade" variant="secondary" icon="back" iconClassName="arc-flip-rtl">{t('العودة إلى الألعاب', 'Back to the Arcade')}</ArcadeButton>
      </div>
    </div>
  );
}
