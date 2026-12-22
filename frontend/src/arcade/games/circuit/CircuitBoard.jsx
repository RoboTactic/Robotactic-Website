import { useEffect, useRef, useState } from 'react';
import { DOWN, LEFT, RIGHT, SHAPES, UP, canTurn, connections, directionsOf, portCell } from './rules';
import { useLanguage } from '../../../services/api/publicContentLanguage';

/* Where each end meets the tile's edge, in the tile's 100 × 100 drawing. */
const EDGE = { [UP]: [50, 0], [RIGHT]: [100, 50], [DOWN]: [50, 100], [LEFT]: [0, 50] };
const DIRECTION_WORDS = { [UP]: ['أعلى', 'up'], [RIGHT]: ['يمين', 'right'], [DOWN]: ['أسفل', 'down'], [LEFT]: ['يسار', 'left'] };
const SHAPE_WORDS = {
  straight: ['قطعة مستقيمة', 'straight'], corner: ['زاوية', 'corner'], tee: ['تفرّع ثلاثي', 'T-junction'], cross: ['تقاطع', 'cross'], block: ['شريحة محترقة', 'burnt-out chip'],
};
const SIDE_WORDS = { top: ['أعلى', 'top'], right: ['يمين', 'right'], bottom: ['أسفل', 'bottom'], left: ['يسار', 'left'] };

/*
  One tile drawn as a piece of circuit board: a recessed channel and a conductor for each end, a pad
  in the middle. The conductor group turns (clockwise, `spin` quarter turns, so the animation never
  runs backwards); the plate, the open-end sparks and the state marks stay put.
  States are drawn with shape as well as colour: a powered conductor is bright and carries moving
  pulses, an unpowered one is dim and hollow at the pad, a block shows a cracked chip with an ✕.
*/
export function TileArt({ shape, spin, powered, onPath, leaks }) {
  if (shape === 'block') {
    return (
      <svg className="circuit-tile__art" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
        <rect className="circuit-tile__plate" x="3" y="3" width="94" height="94" rx="14" />
        <rect className="circuit-block__chip" x="24" y="24" width="52" height="52" rx="8" />
        {[34, 50, 66].map((at) => <path key={at} className="circuit-block__leg" d={`M${at} 16v8 M${at} 76v8 M16 ${at}h8 M76 ${at}h8`} />)}
        <path className="circuit-block__crack" d="M38 30 L50 46 L44 54 L60 70" />
        <path className="circuit-block__mark" d="M40 40 L60 60 M60 40 L40 60" />
      </svg>
    );
  }
  const ends = directionsOf(SHAPES[shape]);
  return (
    <svg className="circuit-tile__art" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <rect className="circuit-tile__plate" x="3" y="3" width="94" height="94" rx="14" />
      <g className="circuit-tile__dots">{[[18, 18], [82, 18], [18, 82], [82, 82]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="2.2" />)}</g>
      <g className="circuit-tile__turn" style={{ '--spin': spin }}>
        {ends.map((end) => <line key={`c${end}`} className="circuit-tile__channel" x1="50" y1="50" x2={EDGE[end][0]} y2={EDGE[end][1]} />)}
        {ends.map((end) => <line key={`w${end}`} className="circuit-tile__wire" x1="50" y1="50" x2={EDGE[end][0]} y2={EDGE[end][1]} />)}
        {powered && ends.map((end) => <line key={`f${end}`} className="circuit-tile__flow" x1="50" y1="50" x2={EDGE[end][0]} y2={EDGE[end][1]} />)}
        <circle className="circuit-tile__pad" cx="50" cy="50" r={shape === 'cross' ? 13 : 11} />
      </g>
      {leaks.map((end) => <circle key={`l${end}`} className="circuit-tile__spark" cx={EDGE[end][0] * 0.84 + 8} cy={EDGE[end][1] * 0.84 + 8} r="6" />)}
      {onPath && <circle className="circuit-tile__lit" cx="50" cy="50" r="4.5" />}
    </svg>
  );
}

/* The power source: a battery block with a bolt. The core: a glowing sphere in two rings. Pictures only. */
export function Port({ kind, side, index, size, powered, won }) {
  const row = side === 'top' ? 1 : side === 'bottom' ? size + 2 : index + 2;
  const column = side === 'left' ? 1 : side === 'right' ? size + 2 : index + 2;
  return (
    <div className={`circuit-port circuit-port--${kind}`} data-side={side} data-powered={powered || undefined} data-won={won || undefined} style={{ gridRow: row, gridColumn: column }} aria-hidden="true">
      <span className="circuit-port__lead" />
      {kind === 'source' ? (
        <svg className="circuit-port__art" viewBox="0 0 60 60" focusable="false">
          <rect className="circuit-source__body" x="8" y="10" width="44" height="40" rx="10" />
          <rect className="circuit-source__cap" x="22" y="5" width="16" height="7" rx="3" />
          <path className="circuit-source__bolt" d="M33 17 L22 33 H30 L27 44 L39 27 H31 Z" />
        </svg>
      ) : (
        <svg className="circuit-port__art" viewBox="0 0 60 60" focusable="false">
          <circle className="circuit-core__halo" cx="30" cy="30" r="27" />
          <ellipse className="circuit-core__ring" cx="30" cy="30" rx="25" ry="9" />
          <ellipse className="circuit-core__ring circuit-core__ring--b" cx="30" cy="30" rx="9" ry="25" />
          <circle className="circuit-core__orb" cx="30" cy="30" r="13" />
          <circle className="circuit-core__spark" cx="26" cy="26" r="4" />
        </svg>
      )}
    </div>
  );
}

/*
  The board: the tiles in a size × size grid, with the source and the core in the gutter round it.
  The board is a picture of a circuit and is never mirrored, so its directions are physical; the
  tiles are still read row by row from the reading start (right in Arabic) for screen readers.
  Keyboard: Tab enters the board on one tile (roving focus); the arrow keys move up, down, left and
  right on the board as drawn; Home/End go to the row's first and last tile, Ctrl+Home/End to the
  board's; Enter or Space turns the tile a quarter turn clockwise.
*/
export default function CircuitBoard({ state, trace, onTurn, label, describedBy, hidden = false }) {
  const { t, dir } = useLanguage();
  const { board, spins, phase } = state;
  const { size, cells } = board;
  const [focusIndex, setFocusIndex] = useState(() => portCell(size, board.source).index);
  const tileRefs = useRef([]);
  const won = phase === 'won';
  const onPath = new Set(won ? trace.path : []);
  const leaksAt = new Map();
  for (const { index, direction } of trace.leaks) leaksAt.set(index, [...(leaksAt.get(index) ?? []), direction]);

  // A board from a restart may differ in size: keep the roving tab stop on a tile that exists.
  useEffect(() => { if (focusIndex >= cells.length) setFocusIndex(0); }, [cells.length, focusIndex]);

  const move = (index, rowStep, columnStep) => {
    const row = Math.floor(index / size) + rowStep;
    const column = (index % size) + columnStep;
    if (row < 0 || row >= size || column < 0 || column >= size) return null;
    return row * size + column;
  };
  const onKeyDown = (event, index) => {
    const row = Math.floor(index / size) * size;
    const first = dir === 'rtl' ? size - 1 : 0; // Home goes to the row's reading start
    let next;
    switch (event.key) {
      case 'ArrowRight': next = move(index, 0, 1); break;
      case 'ArrowLeft': next = move(index, 0, -1); break;
      case 'ArrowDown': next = move(index, 1, 0); break;
      case 'ArrowUp': next = move(index, -1, 0); break;
      case 'Home': next = event.ctrlKey ? (dir === 'rtl' ? size - 1 : 0) : row + first; break;
      case 'End': next = event.ctrlKey ? (dir === 'rtl' ? size * size - size : size * size - 1) : row + (size - 1 - first); break;
      default: return;
    }
    event.preventDefault(); // the arrows move between tiles, never the page
    if (next === null || next === undefined) return;
    setFocusIndex(next);
    tileRefs.current[next]?.focus();
  };

  const tileLabel = (cell, index) => {
    const row = Math.floor(index / size) + 1;
    const column = dir === 'rtl' ? size - (index % size) : (index % size) + 1;
    const where = t(`الصف ${row}، العمود ${column}`, `Row ${row}, column ${column}`);
    if (cell.shape === 'block') return t(`${where}: شريحة محترقة، لا تمرّر التيار ولا تدور`, `${where}: burnt-out chip, carries no current and cannot turn`);
    const ends = directionsOf(connections(cell)).map((end) => t(DIRECTION_WORDS[end])).join(t(' و', ' and '));
    const power = trace.powered[index] ? t('عليها تيار', 'powered') : t('بلا تيار', 'no power');
    const fixed = cell.shape === 'cross' ? t('، لا تحتاج إلى تدوير', ', needs no turning') : '';
    return t(`${where}: ${t(SHAPE_WORDS[cell.shape])}، أطرافها ${ends}، ${power}${fixed}`, `${where}: ${t(SHAPE_WORDS[cell.shape])}, ends ${ends}, ${power}${fixed}`);
  };

  return (
    <div className="circuit-board" dir="ltr" role="group" aria-label={label} aria-describedby={describedBy}
      style={{ '--size': size }} data-won={won || undefined} data-hidden={hidden || undefined}>
      <Port kind="source" side={board.source.side} index={board.source.index} size={size} powered={trace.powered.some(Boolean)} />
      <Port kind="core" side={board.target.side} index={board.target.index} size={size} powered={trace.reached} won={won} />
      {cells.map((cell, index) => {
        const turnable = canTurn(cell);
        return (
          <button
            key={index}
            ref={(element) => { tileRefs.current[index] = element; }}
            type="button"
            className="circuit-tile"
            data-shape={cell.shape}
            data-powered={trace.powered[index] || undefined}
            data-path={onPath.has(index) || undefined}
            style={{ gridRow: Math.floor(index / size) + 2, gridColumn: (index % size) + 2 }}
            tabIndex={index === focusIndex ? 0 : -1}
            aria-label={tileLabel(cell, index)}
            aria-disabled={!turnable || won || hidden || undefined}
            onFocus={() => setFocusIndex(index)}
            onKeyDown={(event) => onKeyDown(event, index)}
            onClick={() => { setFocusIndex(index); if (turnable && !won && !hidden) onTurn(index); }}
          >
            <TileArt shape={cell.shape} spin={spins[index]} powered={trace.powered[index]} onPath={onPath.has(index)} leaks={leaksAt.get(index) ?? []} />
          </button>
        );
      })}
    </div>
  );
}

/* Where the source and the core are, said in words for the board's description (columns counted
   from the reading start, as in the tiles' names). */
export function portsSentence(board, t, dir) {
  const place = (port) => {
    const side = t(SIDE_WORDS[port.side]);
    const column = dir === 'rtl' ? board.size - port.index : port.index + 1;
    const across = port.side === 'top' || port.side === 'bottom';
    return across ? t(`${side} العمود ${column}`, `${side} of column ${column}`) : t(`${side} الصف ${port.index + 1}`, `${side} of row ${port.index + 1}`);
  };
  return t(`المصدر في ${place(board.source)}، والنواة في ${place(board.target)}.`, `The source is at the ${place(board.source)}; the core is at the ${place(board.target)}.`);
}
