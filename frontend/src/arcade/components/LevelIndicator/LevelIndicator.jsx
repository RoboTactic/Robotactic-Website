import ArcadeIcon from '../ArcadeIcon/ArcadeIcon';
import Stars from '../Stars/Stars';
import { MAX_STARS_PER_LEVEL } from '../../domain/progress';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import './LevelIndicator.css';

/*
  One level's state, from getLevelStates(): locked (lock icon + what opens it), open (empty
  stars) or completed (earned stars). Every state is written out in text, so nothing relies on
  colour or icons alone.
  variant: compact (pill on a game card, text for screen readers) | detailed (tile with the reason visible)
*/
export default function LevelIndicator({ level, variant = 'compact' }) {
  const { t } = useLanguage();
  const name = t(level.name);
  const starsText = t(`${level.stars} من ${MAX_STARS_PER_LEVEL} نجوم`, `${level.stars} of ${MAX_STARS_PER_LEVEL} stars`);
  const statusText = {
    locked: t('مقفل', 'Locked'),
    open: t('مفتوح، لم تُجمع نجوم بعد', 'Open, no stars yet'),
    completed: starsText,
  }[level.status];
  const unlockHint = level.requires
    ? t(`اجمع نجمة واحدة في «${t(level.requires.name)}» لفتحه`, `Earn 1 star in ${t(level.requires.name)} to unlock`)
    : null;

  if (variant === 'detailed') {
    return (
      <div className={`arc-level arc-level--detailed arc-level--${level.status}`}>
        <span className="arc-level__index" aria-hidden="true">{level.index + 1}</span>
        <span className="arc-level__text">
          <span className="arc-level__name">{name}</span>
          <span className="arc-level__status">{level.status === 'locked' ? `${statusText} · ${unlockHint}` : statusText}</span>
        </span>
        {level.status === 'locked'
          ? <ArcadeIcon name="lock" size={22} className="arc-level__lock" />
          : <Stars count={level.stars} size={22} />}
      </div>
    );
  }

  return (
    <span className={`arc-level arc-level--compact arc-level--${level.status}`}>
      {level.status === 'locked' && <ArcadeIcon name="lock" size={14} className="arc-level__lock" />}
      <span className="arc-level__name">{name}</span>
      {level.status !== 'locked' && <Stars count={level.stars} size={13} />}
      <span className="sr-only">{`: ${level.status === 'locked' ? `${statusText}. ${unlockHint}` : statusText}`}</span>
    </span>
  );
}
