import Mascot from '../components/Mascot/Mascot';
import bushArt from '../assets/world3d/bush.webp';
import treeArt from '../assets/world3d/tree.webp';
import './LobbyScene.css';

/*
  The picture beside the League's join form (LeagueScreens.jsx, lobby): the World Map's ground, a tree and a bush, the
  game's own drawings (children) and the mascot. A picture only: nothing in it is a round, a result or a player, and
  none of it can be pressed or read out. What moves in it does so once and then rests.
  mood: the mascot's face, or null for a scene that has its own robot.
*/
export default function LobbyScene({ mood = 'thinking', children }) {
  return (
    <div className="arc-lobby" aria-hidden="true">
      <img className="arc-lobby__prop" data-at="tree" src={treeArt} alt="" />
      <img className="arc-lobby__prop" data-at="bush" src={bushArt} alt="" />
      {children}
      {mood && <Mascot expression={mood} glow={false} className="arc-lobby__mascot" />}
    </div>
  );
}
