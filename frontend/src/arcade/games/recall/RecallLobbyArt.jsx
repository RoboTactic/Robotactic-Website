import LobbyScene from '../../league/LobbyScene';
import Mascot from '../../components/Mascot/Mascot';
import { SignalSymbol } from './RecallArena';
import { SIGNALS } from './rules';

/* The lobby's picture: the game's own arena, its robot in the middle (so the scene has no second one). The signals light in turn, once. */
export default function RecallLobbyArt() {
  return (
    <LobbyScene mood={null}>
      <div className="arc-lobby__board arc-lobby__board--square recall-lobby">
        <div className="recall-arena">
          <div className="recall-arena__floor" />
          {SIGNALS.map((signal, index) => (
            <span key={signal.id} className="recall-panel" data-signal={signal.id} style={{ '--turn': index }}>
              <span className="recall-panel__glass" />
              <SignalSymbol symbol={signal.symbol} className="recall-panel__symbol" />
            </span>
          ))}
          <div className="recall-hub"><span className="recall-hub__ring" /><div className="recall-hub__robot"><Mascot expression="calm" glow={false} /></div></div>
        </div>
      </div>
    </LobbyScene>
  );
}
