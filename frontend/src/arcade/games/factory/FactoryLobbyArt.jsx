import LobbyScene from '../../league/LobbyScene';
import { BeltArt, FactoryRobot, KitDefinitions, PartIcon } from './FactoryArt';

/* The lobby's picture: an order, and one robot on the belt at three moments of its build. */
const ORDER = { chassis: 'wheels', shell: 'lime', antenna: 'dish', face: 'happy' };
const BUILD = [{ chassis: 'wheels' }, { chassis: 'wheels', shell: 'lime', antenna: 'dish' }, ORDER];

export default function FactoryLobbyArt() {
  return (
    <LobbyScene mood="calm">
      <KitDefinitions />
      <div className="rf-lobby__order">{Object.entries(ORDER).map(([station, option]) => <PartIcon key={station} station={station} option={option} />)}</div>
      <div className="rf-lobby__belt"><BeltArt /></div>
      {BUILD.map((parts, index) => <FactoryRobot key={index} parts={parts} className={`rf-lobby__robot rf-lobby__robot--${index + 1}`} />)}
    </LobbyScene>
  );
}
