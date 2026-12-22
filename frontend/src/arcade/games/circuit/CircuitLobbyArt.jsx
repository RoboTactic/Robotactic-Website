import LobbyScene from '../../league/LobbyScene';
import { Port, TileArt } from './CircuitBoard';
import { traceCurrent } from './rules';

/* The lobby's picture: the game's own board, small, with a route from the source to the core (traced by the game's rules). */
const cell = (shape, rot) => ({ shape, rot });
const BOARD = {
  size: 4, source: { side: 'left', index: 1 }, target: { side: 'right', index: 2 },
  cells: [
    cell('corner', 1), cell('straight', 0), cell('tee', 1), cell('corner', 2),
    cell('straight', 1), cell('corner', 2), cell('straight', 0), cell('block', 0),
    cell('corner', 3), cell('corner', 0), cell('straight', 1), cell('straight', 1),
    cell('corner', 0), cell('straight', 1), cell('tee', 0), cell('corner', 3),
  ],
};
const TRACE = traceCurrent(BOARD);

export default function CircuitLobbyArt() {
  return (
    <LobbyScene>
      <div className="arc-lobby__board arc-lobby__board--square circuit-lobby">
        <div className="circuit-board" style={{ '--size': BOARD.size }}>
          <Port kind="source" side={BOARD.source.side} index={BOARD.source.index} size={BOARD.size} powered />
          <Port kind="core" side={BOARD.target.side} index={BOARD.target.index} size={BOARD.size} powered={TRACE.reached} />
          {BOARD.cells.map(({ shape, rot }, index) => (
            <span key={index} className="circuit-tile" data-shape={shape} data-powered={TRACE.powered[index] || undefined} style={{ gridRow: Math.floor(index / BOARD.size) + 2, gridColumn: (index % BOARD.size) + 2 }}>
              <TileArt shape={shape} spin={rot} powered={TRACE.powered[index]} onPath={false} leaks={[]} />
            </span>
          ))}
        </div>
      </div>
    </LobbyScene>
  );
}
