import { useRef, useState } from 'react';
import Mascot from '../../components/Mascot/Mascot';
import { SIGNALS } from './rules';
import { useLanguage } from '../../../services/api/publicContentLanguage';

/* Each signal's symbol, drawn large in its panel (a 100 × 100 drawing). */
export function SignalSymbol({ symbol, className = '' }) {
  const shapes = {
    circle: <circle cx="50" cy="50" r="30" />,
    diamond: <path d="M50 16 L84 50 L50 84 L16 50 Z" />,
    triangle: <path d="M50 18 L85 80 L15 80 Z" />,
    square: <rect x="22" y="22" width="56" height="56" rx="8" />,
  };
  return <svg className={`recall-symbol ${className}`.trim()} viewBox="0 0 100 100" aria-hidden="true" focusable="false">{shapes[symbol]}</svg>;
}

/*
  The arena: four signal panels round the robot's hub. The arena is a picture of a place, so it is
  never mirrored: green is always top left, cyan top right, yellow bottom left, pink bottom right,
  and the robot's demo shows the same spots in Arabic and English.
  A panel lights when the robot shows it (`lit`) or when the player presses it (`flash`: a hit or a
  miss). The panels take presses only while `active`; otherwise they stay focusable but say they are
  waiting, so keyboard focus is never lost between phases.
  Keyboard: Tab enters on one panel (roving focus), the arrow keys move between the four as drawn,
  and Enter or Space presses; the number keys 1 to 4 press a panel from anywhere (RecallGame).
*/
export default function RecallArena({ active, lit, flash, hidden, expression, phase, levelId, onPress }) {
  const { t } = useLanguage();
  const [focusIndex, setFocusIndex] = useState(0);
  const refs = useRef([]);
  const hubColour = lit ?? flash?.signal ?? null;

  const onKeyDown = (event, index) => {
    if (event.repeat && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); return; } // a held key is one press
    const moves = { ArrowRight: index % 2 === 0 ? index + 1 : null, ArrowLeft: index % 2 === 1 ? index - 1 : null, ArrowDown: index < 2 ? index + 2 : null, ArrowUp: index >= 2 ? index - 2 : null };
    if (!(event.key in moves)) return;
    event.preventDefault(); // the arrows move between panels, never the page
    const next = moves[event.key];
    if (next === null) return;
    setFocusIndex(next);
    refs.current[next]?.focus();
  };

  return (
    <div className="recall-arena" dir="ltr" data-phase={phase} data-level={levelId} data-hidden={hidden || undefined} role="group"
      aria-label={t('لوحات الإشارات', 'Signal panels')} aria-describedby="recall-howto">
      <div className="recall-arena__floor" aria-hidden="true" />
      {SIGNALS.map((signal, index) => {
        const isLit = lit === signal.id;
        const flashed = flash?.signal === signal.id ? flash.kind : undefined;
        const name = t(signal.name);
        const label = active
          ? t(`${name}، المفتاح ${signal.key}`, `${name}, key ${signal.key}`)
          : t(`${name}، انتظر دورك`, `${name}, wait for your turn`);
        return (
          <button
            key={signal.id}
            ref={(element) => { refs.current[index] = element; }}
            type="button"
            className="recall-panel"
            data-signal={signal.id}
            data-lit={isLit || undefined}
            data-flash={flashed}
            tabIndex={index === focusIndex ? 0 : -1}
            aria-label={label}
            aria-disabled={!active || undefined}
            onFocus={() => setFocusIndex(index)}
            onKeyDown={(event) => onKeyDown(event, index)}
            onClick={() => { setFocusIndex(index); if (active) onPress(signal.id); }}
          >
            <span className="recall-panel__glass" aria-hidden="true" />
            <SignalSymbol symbol={signal.symbol} className="recall-panel__symbol" />
            <span className="recall-panel__key" aria-hidden="true">{signal.key}</span>
          </button>
        );
      })}
      <div className="recall-hub" data-colour={hubColour ?? undefined} aria-hidden="true">
        <span className="recall-hub__ring" />
        <div className="recall-hub__robot"><Mascot expression={expression} /></div>
      </div>
    </div>
  );
}
