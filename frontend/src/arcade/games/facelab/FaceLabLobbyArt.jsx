import LobbyScene from '../../league/LobbyScene';
import { FaceLabRobot, KitDefinitions, Scanner } from './FaceLabArt';

/* The lobby's picture: the scanner with its hidden robot (the same outline as in every round), and two robots that might be it. */
const LEFT = { eyes: 'wow', led: 'sky', antenna: 'dish', ears: 'dot', chassis: 'wheels' };
const RIGHT = { eyes: 'happy', led: 'amber', antenna: 'twin', ears: 'bar', chassis: 'legs' };

export default function FaceLabLobbyArt() {
  return (
    <LobbyScene>
      <KitDefinitions />
      <div className="fl-lobby__scanner"><Scanner scanKey={1} /></div>
      <FaceLabRobot robot={LEFT} className="fl-lobby__robot fl-lobby__robot--left" />
      <FaceLabRobot robot={RIGHT} className="fl-lobby__robot fl-lobby__robot--right" />
    </LobbyScene>
  );
}
