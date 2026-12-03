import { useEffect, useRef, useState } from 'react';
import PairsCard from './PairsCard';
import { isFaceUp, isSpecial, tileName } from './rules';
import { useLanguage } from '../../../services/api/publicContentLanguage';

/* The next tile still on the board after `index` in reading order (wrapping), or null. */
const nextTile = (cards, index) => {
  for (let step = 1; step <= cards.length; step += 1) {
    const slot = (index + step) % cards.length;
    if (!cards[slot].matched) return slot;
  }
  return null;
};

/*
  The board: one button per tile in a fixed columns × rows grid, laid out from the inline start
  (right in Arabic). A matched tile leaves an empty slot, so nothing reflows mid-round.
  While the game is paused the board is blurred (data-hidden), so a pause can't be used to study
  the tiles, including during a Scan reveal; any running animation freezes with it.
  Keyboard: Tab enters the board on one tile (roving focus), arrow keys move by row and column and
  skip empty slots (left/right follow the reading direction), Home/End jump to the first/last tile
  in the row, Ctrl+Home/End to the first/last tile, and Enter or Space turns a tile.
  Focus: when the focused slot empties (a match, the Joker, a Shuffle pair), focus moves to the next
  tile in reading order; after a Shuffle it stays on the same slot (D10a-3, proposed).
*/
export default function PairsBoard({ state, onFlip, reduceMotion, label, describedBy, hidden = false, busy = false }) {
  const { t, dir } = useLanguage();
  const boardRef = useRef(null);
  const cardRefs = useRef([]);
  const [focusIndex, setFocusIndex] = useState(0);
  const { cards, columns, rows } = state;
  const locked = state.phase === 'won' || state.scan === 'revealing' || busy;
  const event = state.event;
  const missCards = event?.type === 'miss' && state.faceUp.length === 2 ? event.cards : [];
  const matchCards = event?.type === 'match' || event?.type === 'won' ? event.cards : [];

  // Keep the roving tab stop (and keyboard focus, if it is on the board) on a tile that exists.
  useEffect(() => {
    if (!cards[focusIndex]?.matched) return;
    const next = nextTile(cards, focusIndex);
    if (next === null) return;
    const hadFocus = boardRef.current?.contains(document.activeElement);
    setFocusIndex(next);
    if (hadFocus) cardRefs.current[next]?.focus();
  }, [cards, focusIndex]);

  const focusCard = (index) => {
    setFocusIndex(index);
    cardRefs.current[index]?.focus();
  };

  const live = (index) => index >= 0 && index < cards.length && !cards[index].matched;
  const walk = (index, rowStep, columnStep) => {
    let row = Math.floor(index / columns);
    let column = index % columns;
    for (;;) {
      row += rowStep; column += columnStep;
      if (row < 0 || row >= rows || column < 0 || column >= columns) return null;
      if (live(row * columns + column)) return row * columns + column;
    }
  };
  const firstLive = (from, to, step) => {
    for (let index = from; step > 0 ? index <= to : index >= to; index += step) if (live(index)) return index;
    return null;
  };

  const onKeyDown = (keyEvent, index) => {
    const rowStart = Math.floor(index / columns) * columns;
    const forward = dir === 'rtl' ? -1 : 1; // ArrowRight moves towards the visual right
    let next;
    switch (keyEvent.key) {
      case 'ArrowRight': next = walk(index, 0, forward); break;
      case 'ArrowLeft': next = walk(index, 0, -forward); break;
      case 'ArrowDown': next = walk(index, 1, 0); break;
      case 'ArrowUp': next = walk(index, -1, 0); break;
      case 'Home': next = keyEvent.ctrlKey ? firstLive(0, cards.length - 1, 1) : firstLive(rowStart, rowStart + columns - 1, 1); break;
      case 'End': next = keyEvent.ctrlKey ? firstLive(cards.length - 1, 0, -1) : firstLive(rowStart + columns - 1, rowStart, -1); break;
      default: return;
    }
    keyEvent.preventDefault();
    if (next !== null && next !== undefined) focusCard(next);
  };

  return (
    <div ref={boardRef} className="pairs-board" role="group" aria-label={label} aria-describedby={describedBy}
      style={{ '--cols': columns, '--rows': rows }} data-locked={locked} data-hidden={hidden}
      data-revealing={state.scan === 'revealing'} data-shuffling={busy || undefined}>
      {cards.map((card, index) => {
        const up = isFaceUp(state, index);
        const where = t(`الصف ${Math.floor(index / columns) + 1}، العمود ${(index % columns) + 1}`, `Row ${Math.floor(index / columns) + 1}, column ${(index % columns) + 1}`);
        const name = t(tileName(card.face));
        const special = isSpecial(card.face) ? t('، بطاقة خاصة', ', special tile') : '';
        let cardLabel;
        if (card.matched) cardLabel = t(`${where}: ${name}، مطابَقة`, `${where}: ${name}, matched`);
        else if (up) cardLabel = `${where}: ${name}${special}`;
        else cardLabel = t(`${where}، مقلوبة`, `${where}, face down`);
        return (
          <PairsCard
            key={card.id}
            ref={(element) => { cardRefs.current[index] = element; }}
            face={card.face}
            up={up}
            removed={card.matched}
            feedback={missCards.includes(index) ? 'miss' : matchCards.includes(index) ? 'match' : null}
            label={cardLabel}
            reduceMotion={reduceMotion}
            tabIndex={index === focusIndex ? 0 : -1}
            disabled={locked || card.matched}
            onFlip={() => { setFocusIndex(index); if (!locked) onFlip(index); }}
            onKeyDown={(keyEvent) => onKeyDown(keyEvent, index)}
            onFocus={() => setFocusIndex(index)}
          />
        );
      })}
    </div>
  );
}
