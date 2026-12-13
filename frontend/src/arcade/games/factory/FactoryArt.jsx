import {
  ANTENNA, ARMS, BELT, BODY, CHASSIS, EARS_OFF, EARS_ON, FactoryKitDefs, GATE, HEAD, HEAD_TOP, NECK, PALLET, SCREEN, SHADOW, STATION, SWATCH,
} from './factoryKit';

/*
  Robo Factory drawings from the generated kit (style frames from the approved Visual Direction,
  not final art). A robot is drawn from what has been fitted so far: it arrives as an unpainted
  frame on a pallet, then gains its chassis, shell colour, antenna and finally its lit face.
  Two-press parts (a two-colour shell, two different eyes) are the kit's own drawings clipped in
  half: the first value on the right half as seen, the second on the left. Nothing is redrawn.
*/
export const FACTORY_KIT_STATUS = 'style-frame';

/* Halves of whatever they clip (its own bounding box), so one pair serves the robot, the shell
   swatch and the face icon. A little overlap past the edges keeps rims and glows whole. */
const HALF = { right: 'rf-half-right', left: 'rf-half-left' };
export function KitDefinitions() {
  return (
    <svg className="rf-defs" width="0" height="0" aria-hidden="true" focusable="false">
      <FactoryKitDefs />
      <defs>
        <clipPath id={HALF.right} clipPathUnits="objectBoundingBox"><rect x="0.5" y="-0.5" width="1" height="2" /></clipPath>
        <clipPath id={HALF.left} clipPathUnits="objectBoundingBox"><rect x="-0.5" y="-0.5" width="1" height="2" /></clipPath>
      </defs>
    </svg>
  );
}

/* One drawing, or two clipped halves: `value` is one option or [first (right), second (left)];
   a half not pressed yet shows `empty` (the bare shell, the dark screen). */
function Split({ art, value, empty }) {
  if (!Array.isArray(value)) return art[value ?? empty];
  const [right, left] = value;
  if (left === right) return art[right];
  return (
    <>
      <g clipPath={`url(#${HALF.right})`}>{art[right]}</g>
      <g clipPath={`url(#${HALF.left})`}>{art[left ?? empty]}</g>
    </>
  );
}
const partKey = (value, empty) => (value == null ? empty : String(value));

export function RobotParts({ parts }) {
  const antenna = parts.antenna ? ANTENNA[parts.antenna] : null;
  return (
    <g>
      {SHADOW}
      {PALLET}
      {parts.chassis && <g key={`c-${parts.chassis}`} className="rf-part">{CHASSIS[parts.chassis]}</g>}
      {ARMS}
      <g key={`s-${partKey(parts.shell, 'bare')}`} className={parts.shell ? 'rf-part' : undefined}><Split art={BODY} value={parts.shell} empty="bare" /></g>
      {NECK}
      {antenna && <g key={`ab-${parts.antenna}`} className="rf-part">{antenna[0]}</g>}
      {parts.face ? EARS_ON : EARS_OFF}
      {HEAD}
      <g key={`f-${partKey(parts.face, 'off')}`} className={parts.face ? 'rf-part' : undefined}><Split art={SCREEN} value={parts.face} empty="off" /></g>
      {HEAD_TOP}
      {antenna && <g key={`af-${parts.antenna}`} className="rf-part">{antenna[1]}</g>}
    </g>
  );
}

export function FactoryRobot({ parts, label, className = '' }) {
  return (
    <svg className={`rf-robot-art ${className}`.trim()} viewBox="0 0 200 252" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} focusable="false">
      <RobotParts parts={parts} />
    </svg>
  );
}

const ICON_VIEW = { chassis: '36 196 128 58', shell: '6 16 84 76', antenna: '62 -6 76 50', face: '38 54 124 80' };
/* A part's picture; a two-press shell or face (an array) shows both values as halves. */
function partArt(station, option) {
  if (station === 'chassis') return CHASSIS[option];
  if (station === 'shell') return <Split art={SWATCH} value={Array.isArray(option) && option.length < 2 ? option[0] : option} />;
  if (station === 'antenna') return <>{ANTENNA[option][0]}{HEAD_TOP}{ANTENNA[option][1]}</>;
  return <Split art={SCREEN} value={option} empty="off" />;
}
export function PartIcon({ station, option }) {
  return <svg className={`rf-icon rf-icon--${station}`} viewBox={ICON_VIEW[station]} aria-hidden="true" focusable="false">{partArt(station, option)}</svg>;
}
/* The same part picture placed inside the scene (scene units). */
export function ScenePartIcon({ station, option, x, y, width, height, className }) {
  return <svg className={className} x={x} y={y} width={width} height={height} viewBox={ICON_VIEW[station]} preserveAspectRatio="xMidYMid meet">{partArt(station, option)}</svg>;
}
/* A robot placed inside the scene: (cx, baseY) is the middle of its pallet, height in scene units. */
export function SceneRobot({ parts, cx, baseY, height }) {
  const width = height * 200 / 252;
  return <svg x={cx - width / 2} y={baseY - height} width={width} height={height} viewBox="0 0 200 252" overflow="visible"><RobotParts parts={parts} /></svg>;
}

export function StationArt({ station, live }) {
  return <svg className="rf-station__art" viewBox="0 0 200 250" aria-hidden="true" focusable="false">{STATION[`${station}_${live ? 'live' : 'idle'}`]}</svg>;
}

export function BeltArt() {
  return <svg className="rf-belt__art" viewBox="0 0 1200 96" preserveAspectRatio="none" aria-hidden="true" focusable="false">{BELT}</svg>;
}

export function GateArt() {
  return <svg className="rf-gate__art" viewBox="0 0 120 200" aria-hidden="true" focusable="false">{GATE}</svg>;
}

/* A robot framed as in Nawaf's Robo Factory (viewBox 0 -8 200 260): on the belt, the order ticket and the queue. */
export function NawafRobot({ parts, className = '' }) {
  return <svg className={className} viewBox="0 -8 200 260" aria-hidden="true" focusable="false"><RobotParts parts={parts} /></svg>;
}
