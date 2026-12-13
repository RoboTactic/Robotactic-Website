import {
  ANTENNA as KIT_ANTENNA, ARMS_BODY, CHASSIS as KIT_CHASSIS, EARS as KIT_EARS, FaceLabKitDefs, HEAD, HEAD_TOP,
  LED_COLORS as KIT_LED_COLORS, NECK, PEDESTAL, SCREEN as KIT_SCREEN, SHADOW, ScannerFrame,
} from './robotKit';
import { MORE_ANTENNA, MORE_CHASSIS, MORE_EARS, MORE_LED_COLORS, MORE_SCREEN } from './robotKitMore';

// The generated kit plus the hand-drawn Master and Legend options (robotKitMore.jsx).
const ANTENNA = { ...KIT_ANTENNA, ...MORE_ANTENNA };
const CHASSIS = { ...KIT_CHASSIS, ...MORE_CHASSIS };
const EARS = { ...KIT_EARS, ...MORE_EARS };
const SCREEN = { ...KIT_SCREEN, ...MORE_SCREEN };
export const LED_COLORS = Object.freeze({ ...KIT_LED_COLORS, ...MORE_LED_COLORS });

/*
  Face Lab drawings built from the generated robot kit (style frames, not final art).
  Parts a level does not use keep one fixed look for every robot, so they never carry a clue:
  Trainee and Engineer robots all stand on legs, and Trainee robots all have ring ear lights.
*/
export const FIXED_LOOK = Object.freeze({ eyes: 'happy', led: 'lime', antenna: 'ball', ears: 'ring', chassis: 'legs' });
export const KIT_STATUS = 'style-frame';

/* The kit's gradients and filters, once per screen (an empty, zero-size SVG). */
export function KitDefinitions() {
  return <svg className="fl-defs" width="0" height="0" aria-hidden="true" focusable="false"><FaceLabKitDefs /></svg>;
}

/* The robot as SVG groups. Each layer is keyed by its option, so a changed part re-enters (and animates). */
export function RobotParts({ robot, bare = false }) {
  const look = { ...FIXED_LOOK, ...robot };
  const color = LED_COLORS[look.led];
  const [antennaBack, antennaFront] = ANTENNA[look.antenna];
  return (
    <g>
      {SHADOW}
      {!bare && <g key={`chassis-${look.chassis}`} className="fl-part">{CHASSIS[look.chassis]}</g>}
      {ARMS_BODY}
      {NECK}
      {!bare && <g key={`antenna-b-${look.antenna}`} className="fl-part">{antennaBack}</g>}
      <g key={`ears-${look.ears}-${look.led}`} className="fl-part">{EARS[look.ears](color)}</g>
      {HEAD}
      <g key={`eyes-${look.eyes}-${look.led}`} className="fl-part">{SCREEN[bare ? 'off' : look.eyes](color)}</g>
      {HEAD_TOP}
      {!bare && <g key={`antenna-f-${look.antenna}`} className="fl-part">{antennaFront}</g>}
    </g>
  );
}

export function FaceLabRobot({ robot, label, className = '' }) {
  return (
    <svg className={`fl-robot ${className}`.trim()} viewBox="0 0 200 252" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} focusable="false">
      <RobotParts robot={robot} />
    </svg>
  );
}

export function Pedestal() {
  return <svg className="fl-pedestal" viewBox="0 0 240 70" aria-hidden="true" focusable="false">{PEDESTAL}</svg>;
}

/*
  The scanner. Before the win it shows the same generic outline for every target: head, ears and
  body only (no antenna, base, face or colour), with a question mark, so it gives nothing away.
  After the win it shows the decoded robot in full colour.
*/
export function Scanner({ revealedRobot = null, scanKey = 0 }) {
  return (
    <div className="fl-scanner__frame" data-scan={scanKey}>
      <svg className="fl-scanner__art" viewBox="0 0 260 280" aria-hidden="true" focusable="false">
        <ScannerFrame silhouette={!revealedRobot}>
          <g transform="translate(50 26) scale(.8)">
            {revealedRobot ? <RobotParts robot={revealedRobot} /> : <RobotParts robot={FIXED_LOOK} bare />}
          </g>
        </ScannerFrame>
      </svg>
      {/* Outside the silhouette filter, so the mark stays lime over the dark outline. */}
      {!revealedRobot && <span className="fl-scanner__mark" aria-hidden="true">?</span>}
    </div>
  );
}

/* Small pictures for the option buttons, cut from the same kit (the light colour follows the robot's). */
const ICON_VIEW = { eyes: '38 54 124 80', antenna: '62 -6 76 50', ears: '-2 68 52 52', chassis: '36 196 128 58' };
export function OptionIcon({ part, option, led = 'lime' }) {
  if (part === 'led') {
    const color = LED_COLORS[option];
    return (
      <svg className="fl-icon" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
        <circle cx="24" cy="24" r="17" fill="url(#fl-g-char)" />
        <circle cx="24" cy="24" r="11" fill={color} filter="url(#fl-f-led)" />
        <circle cx="20" cy="20" r="3.2" fill="#fff" opacity=".7" />
      </svg>
    );
  }
  const color = LED_COLORS[led];
  let content = null;
  if (part === 'eyes') content = SCREEN[option](color);
  if (part === 'antenna') content = <>{ANTENNA[option][0]}{HEAD_TOP}{ANTENNA[option][1]}</>;
  if (part === 'ears') content = EARS[option](color);
  if (part === 'chassis') content = CHASSIS[option];
  return <svg className={`fl-icon fl-icon--${part}`} viewBox={ICON_VIEW[part]} aria-hidden="true" focusable="false">{content}</svg>;
}
