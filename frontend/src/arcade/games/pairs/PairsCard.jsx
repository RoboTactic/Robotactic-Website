import { forwardRef, useEffect, useState } from 'react';
import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import { CARD_BACK, PART_ART } from './pairsArt';

export const FLIP_MS = 380; // approved: a 380 ms card flip

/*
  One card. The face image is in the page only while the card is up (and for one flip after it
  turns back, so the turn shows the face, not a blank). A face-down card never carries its part
  in the DOM, so the board cannot be read from the page.
  feedback: 'match' | 'miss' | null — the last turn's result on these two cards.
*/
const PairsCard = forwardRef(function PairsCard({ partId, up, matched, feedback, label, reduceMotion, tabIndex, disabled, onFlip, onKeyDown, onFocus }, ref) {
  const [lingering, setLingering] = useState(up ? partId : null);

  useEffect(() => {
    if (up) { setLingering(partId); return undefined; }
    if (reduceMotion) { setLingering(null); return undefined; }
    const timer = window.setTimeout(() => setLingering(null), FLIP_MS);
    return () => window.clearTimeout(timer);
  }, [up, partId, reduceMotion]);

  const shownPart = up ? partId : lingering;
  return (
    <button
      ref={ref}
      type="button"
      className="pairs-card"
      data-up={up}
      data-matched={matched}
      data-feedback={feedback ?? undefined}
      aria-label={label}
      aria-disabled={disabled || undefined}
      tabIndex={tabIndex}
      onClick={onFlip}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
    >
      <span className="pairs-card__inner" aria-hidden="true">
        <span className="pairs-card__side pairs-card__back"><img src={CARD_BACK} alt="" draggable="false" /></span>
        <span className="pairs-card__side pairs-card__face">{shownPart && <img src={PART_ART[shownPart]} alt="" draggable="false" />}</span>
      </span>
      {matched && <span className="pairs-card__badge pairs-card__badge--match" aria-hidden="true"><ArcadeIcon name="check" size={16} /></span>}
      {feedback === 'miss' && <span className="pairs-card__badge pairs-card__badge--miss" aria-hidden="true"><ArcadeIcon name="close" size={16} /></span>}
    </button>
  );
});

export default PairsCard;
