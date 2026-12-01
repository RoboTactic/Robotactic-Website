import { useRef, useState } from 'react';
import PairsCard from './PairsCard';
import { PAIRS_PARTS, isFaceUp } from './rules';
import { useLanguage } from '../../../services/api/publicContentLanguage';

/*
  While the game is paused the board is blurred (data-hidden), so a pause can't be used to study
  the cards, including during the Trainee preview.
  The board: one button per card, laid out in `columns` from the inline start (right in Arabic).
  Keyboard: Tab enters the board on one card (roving focus), arrow keys move by row and column
  (left/right follow the reading direction), Home/End jump within a row, Ctrl+Home/End to the
  first/last card, and Enter or Space turns a card.
*/
export default function PairsBoard({ state, columns, onFlip, reduceMotion, label, describedBy, hidden = false }) {
  const { t, dir } = useLanguage();
  const cardRefs = useRef([]);
  const [focusIndex, setFocusIndex] = useState(0);
  const count = state.cards.length;
  const rows = count / columns;
  const locked = state.phase === 'preview' || state.phase === 'won';
  const event = state.event;
  const missCards = event?.type === 'miss' && state.faceUp.length === 2 ? event.cards : [];
  const matchCards = event?.type === 'match' || event?.type === 'won' ? event.cards : [];

  const focusCard = (index) => {
    setFocusIndex(index);
    cardRefs.current[index]?.focus();
  };

  const onKeyDown = (event, index) => {
    const row = Math.floor(index / columns);
    const forward = dir === 'rtl' ? -1 : 1; // ArrowRight moves towards the visual right
    let next = null;
    switch (event.key) {
      case 'ArrowRight': next = index + forward; break;
      case 'ArrowLeft': next = index - forward; break;
      case 'ArrowDown': next = index + columns; break;
      case 'ArrowUp': next = index - columns; break;
      case 'Home': next = event.ctrlKey ? 0 : row * columns; break;
      case 'End': next = event.ctrlKey ? count - 1 : row * columns + columns - 1; break;
      default: return;
    }
    event.preventDefault();
    const sameRow = Math.floor(next / columns) === row;
    if ((event.key === 'ArrowRight' || event.key === 'ArrowLeft') && !sameRow) return;
    if (next >= 0 && next < count) focusCard(next);
  };

  return (
    <div className="pairs-board" role="group" aria-label={label} aria-describedby={describedBy}
      style={{ '--cols': columns, '--rows': rows }} data-locked={locked} data-hidden={hidden}>
      {state.cards.map((card, index) => {
        const up = isFaceUp(state, index);
        const where = t(`الصف ${Math.floor(index / columns) + 1}، العمود ${(index % columns) + 1}`, `Row ${Math.floor(index / columns) + 1}, column ${(index % columns) + 1}`);
        const name = t(PAIRS_PARTS[card.partId]);
        const cardLabel = !up
          ? t(`${where}، مقلوبة`, `${where}, face down`)
          : card.matched ? t(`${where}: ${name}، مطابَقة`, `${where}: ${name}, matched`) : `${where}: ${name}`;
        return (
          <PairsCard
            key={card.id}
            ref={(element) => { cardRefs.current[index] = element; }}
            partId={card.partId}
            up={up}
            matched={card.matched}
            feedback={missCards.includes(index) ? 'miss' : matchCards.includes(index) ? 'match' : null}
            label={cardLabel}
            reduceMotion={reduceMotion}
            tabIndex={index === focusIndex ? 0 : -1}
            disabled={locked || card.matched}
            onFlip={() => { setFocusIndex(index); onFlip(index); }}
            onKeyDown={(keyEvent) => onKeyDown(keyEvent, index)}
            onFocus={() => setFocusIndex(index)}
          />
        );
      })}
    </div>
  );
}
