import LobbyScene from '../../league/LobbyScene';
import SnakeArena from './SnakeArena';

/* The lobby's picture: the game's own arena, still, with the snake on its way to an orb. */
const cells = (list) => list.map(([x, y]) => ({ x, y }));
const STILL = { size: 8, levelId: 'trainee', phase: 'playing', dir: 'right', crash: null, orb: { x: 6, y: 3, number: 1 }, snake: cells([[4, 3], [3, 3], [2, 3], [2, 4], [2, 5], [3, 5], [4, 5], [5, 5]]) };
const BLOCKS = cells([[1, 1], [5, 1], [6, 1], [0, 6], [6, 6]]);
const nothing = () => {};

export default function SnakeLobbyArt() {
  return (
    <LobbyScene mood="calm">
      <div className="arc-lobby__board arc-lobby__board--square snake-lobby">
        <SnakeArena state={STILL} obstacles={BLOCKS} quick={0.75} fading={false} stepMs={0} effects={[]} onTurn={nothing} onStart={nothing} />
      </div>
    </LobbyScene>
  );
}
