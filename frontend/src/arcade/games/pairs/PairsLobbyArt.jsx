import LobbyScene from '../../league/LobbyScene';
import { CARD_BACK, PART_ART } from './pairsArt';

/* The lobby's picture: the game's own tiles. Two of them, a matching pair (turn: 'a' | 'b'), turn over once. */
const TILES = [
  { up: 'gear' }, {}, { face: 'battery', turn: 'a' }, {},
  {}, { up: 'camera' }, {}, { up: 'gear' },
  { face: 'battery', turn: 'b' }, {}, { up: 'propeller' }, {},
];

export default function PairsLobbyArt() {
  return (
    <LobbyScene>
      <div className="arc-lobby__board pairs-lobby">
        {TILES.map(({ up, face, turn }, index) => (
          <span key={index} className="pairs-card pairs-lobby__tile" data-up={up ? true : undefined} data-turn={turn}>
            <span className="pairs-card__inner">
              <span className="pairs-card__side pairs-card__back"><img src={CARD_BACK} alt="" draggable="false" /></span>
              {(up ?? face) && <span className="pairs-card__side pairs-card__face"><img src={PART_ART[up ?? face]} alt="" draggable="false" /></span>}
            </span>
          </span>
        ))}
      </div>
    </LobbyScene>
  );
}

/* A level's own board in the League's list: its real columns and rows, with three tiles turned up. A picture only. */
const PARTS = Object.keys(PART_ART);
export function PairsLevelArt({ columns, rows }) {
  const count = columns * rows;
  const every = Math.ceil(count / 3);
  return (
    <span className="pairs-level-art" style={{ '--columns': columns, '--rows': rows }}>
      {Array.from({ length: count }, (_, i) => (i % every === 2
        ? <img key={i} data-up src={PART_ART[PARTS[(i + columns) % PARTS.length]]} alt="" />
        : <img key={i} src={CARD_BACK} alt="" />))}
    </span>
  );
}
