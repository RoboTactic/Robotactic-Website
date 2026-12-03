import { forwardRef, useEffect, useState } from 'react';
import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import { CARD_BACK, TILE_ART } from './pairsArt';
import { isSpecial } from './rules';

export const FLIP_MS = 380; // approved: a 380 ms tile flip
/* A matched tile shows its face and result briefly, then leaves an empty slot (the grid never reflows). */
const REMOVE_MS = { full: 900, reduced: 600 };

/*
  One tile. The face image is in the page only while the tile is up (and for one flip after it
  turns back, so the turn shows the face, not a blank). A face-down tile never carries its face in
  the DOM, so the board cannot be read from the page, before or after a Shuffle.
  removed: the tile was matched; it stays as a disabled button while it leaves, then the slot is empty.
  feedback: 'match' | 'miss' | null — the last turn's result on this tile.
*/
const PairsCard = forwardRef(function PairsCard({ face, up, removed, feedback, label, reduceMotion, tabIndex, disabled, onFlip, onKeyDown, onFocus }, ref) {
  const shown = up || removed;
  const [lingering, setLingering] = useState(shown ? face : null);
  const [gone, setGone] = useState(removed);

  useEffect(() => {
    if (shown) { setLingering(face); return undefined; }
    if (reduceMotion) { setLingering(null); return undefined; }
    const timer = window.setTimeout(() => setLingering(null), FLIP_MS);
    return () => window.clearTimeout(timer);
  }, [shown, face, reduceMotion]);

  useEffect(() => {
    if (!removed) { setGone(false); return undefined; }
    const timer = window.setTimeout(() => setGone(true), reduceMotion ? REMOVE_MS.reduced : REMOVE_MS.full);
    return () => window.clearTimeout(timer);
  }, [removed, reduceMotion]);

  if (removed && gone) return <span className="pairs-slot" aria-hidden="true" />;

  const shownFace = shown ? face : lingering;
  return (
    <button
      ref={ref}
      type="button"
      className="pairs-card"
      data-up={shown}
      data-removed={removed || undefined}
      data-special={shownFace && isSpecial(shownFace) ? shownFace : undefined}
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
        <span className="pairs-card__side pairs-card__face">{shownFace && <img src={TILE_ART[shownFace]} alt="" draggable="false" />}</span>
      </span>
      {removed && <span className="pairs-card__badge pairs-card__badge--match" aria-hidden="true"><ArcadeIcon name="check" size={16} /></span>}
      {feedback === 'miss' && <span className="pairs-card__badge pairs-card__badge--miss" aria-hidden="true"><ArcadeIcon name="close" size={16} /></span>}
    </button>
  );
});

export default PairsCard;
