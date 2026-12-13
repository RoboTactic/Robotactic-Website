import { useRef, useState } from 'react';
import { OptionIcon } from './FaceLabArt';
import { FACELAB_PARTS } from './rules';
import { noteOf } from './notes';
import { useLanguage } from '../../../services/api/publicContentLanguage';

/* What a note is called, for the option's accessible name and the announcement. */
export const NOTE_TEXT = Object.freeze({
  none: Object.freeze(['بلا علامة', 'no mark']),
  x: Object.freeze(['✕ مستبعد', '✕ ruled out']),
  check: Object.freeze(['✓ محتمل', '✓ possible']),
});

/*
  One part of the robot: a group of picture buttons, one chosen at a time (aria-pressed).
  Tab enters the group on the focused option; arrow keys only move focus (left/right follow the
  reading direction), Home/End jump to the first/last option — they never choose an option or
  change a note (D11a-1). Space, Enter or a tap act on the focused option: with Notes off they
  choose it; with Notes on they cycle its note (no mark → ✕ → ✓ → no mark).
  Options are neutral: nothing here ever says whether one is right or wrong; the marks are the
  player's own notes.
*/
export default function PartRow({ part, options, chosen, led, disabled, notesOn, notes, onChoose, onNote }) {
  const { t, dir } = useLanguage();
  const buttons = useRef([]);
  const [focusIndex, setFocusIndex] = useState(() => Math.max(0, options.indexOf(chosen)));
  const headingId = `fl-part-${part}`;

  const move = (event, index) => {
    const forward = dir === 'rtl' ? -1 : 1;
    let next = null;
    if (event.key === 'ArrowRight') next = index + forward;
    else if (event.key === 'ArrowLeft') next = index - forward;
    else if (event.key === 'ArrowDown') next = index + 1;
    else if (event.key === 'ArrowUp') next = index - 1;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = options.length - 1;
    else return;
    event.preventDefault();
    next = (next + options.length) % options.length;
    setFocusIndex(next);
    buttons.current[next]?.focus();
  };

  const act = (option, index) => {
    setFocusIndex(index);
    if (disabled) return;
    if (notesOn) onNote(part, option);
    else onChoose(part, option);
  };

  return (
    <div className="fl-row" data-notes={notesOn || undefined}>
      <h3 id={headingId} className="fl-row__name">{t(FACELAB_PARTS[part].name)}</h3>
      <div className="fl-row__options" role="group" aria-labelledby={headingId} style={{ '--count': options.length }} data-many={options.length > 5 || undefined}>
        {options.map((option, index) => {
          const checked = option === chosen;
          const note = noteOf(notes, part, option);
          const name = t(FACELAB_PARTS[part].options[option]);
          return (
            <button
              key={option}
              ref={(element) => { buttons.current[index] = element; }}
              type="button"
              aria-pressed={checked}
              aria-disabled={disabled || undefined}
              aria-label={note === 'none' ? name : `${name}${t('، ', ', ')}${t(NOTE_TEXT[note])}`}
              tabIndex={index === focusIndex ? 0 : -1}
              className="fl-option"
              data-note={note}
              onClick={() => act(option, index)}
              onKeyDown={(event) => move(event, index)}
            >
              <OptionIcon part={part} option={option} led={led} />
              <span className="fl-option__name">{name}</span>
              {note !== 'none' && <span className="fl-option__note" aria-hidden="true">{note === 'x' ? '✕' : '✓'}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
