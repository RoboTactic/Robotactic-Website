import { useRef } from 'react';
import { useLanguage } from '../../../services/api/publicContentLanguage';

const SWIPE_PX = 22; // a finger travel this long on the arena is a turn

/* One grid cell, placed with a transform so moving segments can slide between cells. */
const at = (cell) => ({ '--x': cell.x, '--y': cell.y });

/* An arrow for the direction pad (drawn pointing up, turned for the others). */
function Chevron({ dir }) {
  const turn = { up: 0, right: 90, down: 180, left: 270 }[dir];
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" focusable="false" style={{ rotate: `${turn}deg` }}>
      <path d="M5 15.5 12 8.5l7 7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/*
  The four direction buttons, for touch (shown on touch screens; the keyboard needs none). A press
  turns at once, on pointer down; Enter and Space work as on any button. Directions are the screen's,
  so the pad is never mirrored.
*/
export function DirectionPad({ onTurn, disabled }) {
  const { t } = useLanguage();
  const names = { up: t('أعلى', 'Up'), down: t('أسفل', 'Down'), left: t('يسار', 'Left'), right: t('يمين', 'Right') };
  return (
    <div className="snake-pad" role="group" aria-label={t('أزرار الاتجاه', 'Direction buttons')} dir="ltr">
      {['up', 'left', 'right', 'down'].map((dir) => (
        <button
          key={dir} type="button" className="snake-pad__key" data-dir={dir} aria-label={names[dir]} disabled={disabled}
          onPointerDown={(event) => { event.preventDefault(); onTurn(dir); }}
          onClick={(event) => { if (event.detail === 0) onTurn(dir); }} // keyboard activation only: the pointer already turned
        >
          <Chevron dir={dir} />
        </button>
      ))}
    </div>
  );
}

/*
  The energy arena: a square grid, the obstacles, the orb with its quick ring, and the robotic snake.
  A picture of the game (the live region and the HUD say what matters in words). The grid is space, so
  it is never mirrored. Swipes on the arena turn the snake; a tap before the start starts it.
*/
export default function SnakeArena({ state, obstacles, quick, fading, stepMs, effects, hidden, onTurn, onStart }) {
  const { t } = useLanguage();
  const swipe = useRef(null);
  const crashed = state.phase === 'over';
  const crashAt = state.crash?.at;
  // A wall crash happens just outside the arena: the marker stays on the edge cell.
  const crashCell = crashAt ? { x: Math.min(state.size - 1, Math.max(0, crashAt.x)), y: Math.min(state.size - 1, Math.max(0, crashAt.y)) } : null;

  const onPointerDown = (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    swipe.current = { x: event.clientX, y: event.clientY, moved: false };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event) => {
    const start = swipe.current;
    if (!start) return;
    const dx = event.clientX - start.x; const dy = event.clientY - start.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_PX) return;
    onTurn(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
    swipe.current = { x: event.clientX, y: event.clientY, moved: true }; // keep swiping to turn again
  };
  const onPointerUp = () => {
    if (swipe.current && !swipe.current.moved && state.phase === 'ready') onStart();
    swipe.current = null;
  };

  return (
    <div
      className="snake-arena" data-level={state.levelId} data-phase={state.phase} data-hidden={hidden || undefined} dir="ltr"
      style={{ '--n': state.size, '--step': `${stepMs}ms` }}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => { swipe.current = null; }}
      aria-hidden="true"
    >
      <div className="snake-arena__field">
      <div className="snake-arena__floor" />
      {obstacles.map((cell) => <i key={`o${cell.x},${cell.y}`} className="snake-cell snake-block" style={at(cell)} />)}
      {state.orb && (
        <span className="snake-cell snake-orb" data-quick={quick > 0 || undefined} data-fading={fading || undefined} style={{ ...at(state.orb), '--quick': quick }} key={`orb${state.orb.number}`}>
          <span className="snake-orb__ring" />
          <span className="snake-orb__core" />
        </span>
      )}
      {state.snake.map((cell, index) => (index === 0
        ? (
          <span key="head" className="snake-cell snake-seg snake-head" data-dir={state.dir} data-crashed={crashed || undefined} style={at(cell)}>
            <span className="snake-head__shell">
              <span className="snake-head__visor"><i /><i /></span>
              <span className="snake-head__antenna" />
            </span>
          </span>
        )
        : (
          <span
            key={index} className="snake-cell snake-seg snake-body" style={at(cell)}
            data-tail={index >= state.snake.length - 2 ? state.snake.length - index : undefined} data-odd={index % 2 || undefined}
          >
            <span className="snake-body__plate"><i /></span>
          </span>
        )))}
      {effects.map((effect) => (
        <span key={effect.key} className="snake-cell snake-fx" data-kind={effect.kind} style={at(effect.at)}>
          {effect.text && <b>{effect.text}</b>}
        </span>
      ))}
      {crashCell && <span className="snake-cell snake-crash" style={at(crashCell)}>✕</span>}
      </div>
      {state.phase === 'ready' && !hidden && (
        <span className="snake-arena__ready">
          <b>{t('المس الساحة أو اسحب أو اضغط سهمًا للبدء', 'Tap, swipe or press an arrow to start')}</b>
        </span>
      )}
    </div>
  );
}
