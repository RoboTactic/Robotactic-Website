import robot from '../../assets/mascot/robot.webp';
import faceCalm from '../../assets/mascot/face-calm.webp';
import faceBlink from '../../assets/mascot/face-blink.webp';
import faceOff from '../../assets/mascot/face-off.webp';
import glowAntenna from '../../assets/mascot/glow-antenna.webp';
import glowEars from '../../assets/mascot/glow-ears.webp';
import './Mascot.css';

/*
  The official RoboTactic mascot: the approved 3D master (seated pose) as a fixed base image,
  with the approved LED layers cut from the same master laid over it. The base is never redrawn,
  mirrored, cropped or stretched (it keeps its 636 × 864 ratio), and only approved LED faces
  are used:
    thinking  "? ?"  the master's own face (no overlay)
    calm      "^ ^"  face-calm
    off              face-off   (greeting start, and a resting/paused state)
    blink     "- -"  face-blink (inside the greeting only)
  `greet` plays one short power-on (off → calm, antenna light, one blink) and then rests on the
  calm face. There is no idle loop. Pass greet={false} under reduced motion: the calm face shows
  at once and the two greeting layers are not even downloaded.
*/
export default function Mascot({ expression = 'calm', greet = false, glow = true, label, className = '' }) {
  const showCalm = expression === 'calm';
  return (
    <div className={`arc-mascot${greet && showCalm ? ' arc-mascot--greet' : ''} ${className}`.trim()} data-expression={expression}>
      <span className="arc-mascot__shadow" aria-hidden="true" />
      <img className="arc-mascot__base" src={robot} width="636" height="864" alt={label ?? ''} decoding="async" />
      {glow && <img className="arc-mascot__layer arc-mascot__glow--ears" src={glowEars} alt="" aria-hidden="true" decoding="async" />}
      {glow && <img className="arc-mascot__layer arc-mascot__glow--antenna" src={glowAntenna} alt="" aria-hidden="true" decoding="async" />}
      {showCalm && (
        <>
          <img className="arc-mascot__layer arc-mascot__face arc-mascot__face--calm" src={faceCalm} alt="" aria-hidden="true" decoding="async" />
          {greet && <img className="arc-mascot__layer arc-mascot__face arc-mascot__face--off" src={faceOff} alt="" aria-hidden="true" decoding="async" />}
          {greet && <img className="arc-mascot__layer arc-mascot__face arc-mascot__face--blink" src={faceBlink} alt="" aria-hidden="true" decoding="async" />}
        </>
      )}
      {/* Screen off (e.g. a paused game). Shown as a resting state, not part of the greeting. */}
      {expression === 'off' && <img className="arc-mascot__layer arc-mascot__face arc-mascot__face--rest-off" src={faceOff} alt="" aria-hidden="true" decoding="async" />}
    </div>
  );
}
