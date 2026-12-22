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
