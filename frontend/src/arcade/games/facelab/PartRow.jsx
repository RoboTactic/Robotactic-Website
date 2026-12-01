import { useRef } from 'react';
import { OptionIcon } from './FaceLabArt';
import { FACELAB_PARTS } from './rules';
import { useLanguage } from '../../../services/api/publicContentLanguage';

/*
  One part of the robot as a radio group: one option is chosen at a time. Tab enters the group on
  the chosen option; arrow keys move and choose (left/right follow the reading direction), Home/End
  jump to the first/last option, Space or Enter choose.
  The options are neutral: nothing on a row or an option ever says whether it is right or wrong.
*/
export default function PartRow({ part, options, chosen, led, disabled, onChoose }) {
  const { t, dir } = useLanguage();
  const buttons = useRef([]);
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
    buttons.current[next]?.focus();
    if (!disabled) onChoose(part, options[next]);
  };

  return (
    <div className="fl-row">
      <h3 id={headingId} className="fl-row__name">{t(FACELAB_PARTS[part].name)}</h3>
      <div className="fl-row__options" role="radiogroup" aria-labelledby={headingId} style={{ '--count': options.length }}>
        {options.map((option, index) => {
          const checked = option === chosen;
          return (
            <button
              key={option}
              ref={(element) => { buttons.current[index] = element; }}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-disabled={disabled || undefined}
              tabIndex={checked ? 0 : -1}
              className="fl-option"
              onClick={() => { if (!disabled) onChoose(part, option); }}
              onKeyDown={(event) => move(event, index)}
            >
              <OptionIcon part={part} option={option} led={led} />
              <span className="fl-option__name">{t(FACELAB_PARTS[part].options[option])}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
