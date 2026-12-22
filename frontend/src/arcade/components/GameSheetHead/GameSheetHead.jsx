import ArcadeButton from '../ArcadeButton/ArcadeButton';
import Stars from '../Stars/Stars';
import { ARCADE_LEVELS, findGame } from '../../data/games';
import { MAX_STARS_PER_LEVEL, getGameStars } from '../../domain/progress';
import { ModeSwitch } from '../../league/LeagueScreens';
import { useArcade } from '../../state/useArcade';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import './GameSheetHead.css';

/*
  The head of every game sheet: back, the game's name and one line of what to do, its stars, the League/Practice
  switch and the help button. One row on a desktop, two on a tablet; on a phone the line of what to do has a row of its own. summary: [ar, en].
*/
export default function GameSheetHead({ gameId, summary, onHelp }) {
  const { t } = useLanguage();
  const { record } = useArcade();
  return (
    <div className="arc-sheet__top">
      <header className="arc-sheet__head">
        <ArcadeButton to="/arcade" variant="quiet" icon="back" iconClassName="arc-flip-rtl" label={t('العودة إلى الألعاب', 'Back to the Arcade')} />
        <div className="arc-sheet__intro">
          <h1 className="arc-sheet__title">{t(findGame(gameId).name)}</h1>
          <p className="arc-sheet__summary">{t(summary)}</p>
        </div>
        <p className="arc-sheet__stars">
          <Stars count={1} max={1} size={18} />
          <span className="sr-only">{t('نجوم هذه اللعبة', 'Stars in this game')}</span>
          <strong><bdi>{getGameStars(record, gameId)} / {ARCADE_LEVELS.length * MAX_STARS_PER_LEVEL}</bdi></strong>
        </p>
      </header>
      <div className="arc-sheet__bar">
        <ModeSwitch gameId={gameId} />
        <ArcadeButton variant="quiet" icon="info" className="arc-sheet__help" onClick={onHelp}>{t('كيف ألعب؟', 'How to play')}</ArcadeButton>
      </div>
    </div>
  );
}
