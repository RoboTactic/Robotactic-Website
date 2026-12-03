/*
  Nawaf's four machines (robot-part dispensers), ported from his Robo Factory v3
  (robotactic-arcade-v2/robo-factory/js/robo-factory.js, machineSVG): the same housing colours per
  station, the chassis gears, the shell's paint tubes (one per colour on the level's tray), the
  antenna coil and signal arc, the face screen with its pixel smile, the number plate (1–4), the
  status lamp and the nozzle. Class names drive the same animations (gear spin, paint, bulb, wave,
  pixel blink, nozzle) from factory-nawaf.css. Static artwork only; no text from storage.
*/

/* Paint colours of the shell tubes and order chips (Nawaf's MOD table). */
export const SHELL_PAINT = Object.freeze({
  green: Object.freeze(['#2fd38a', '#0f7a4c']),
  lime: Object.freeze(['#cdf76a', '#7fae1c']),
  navy: Object.freeze(['#3a6aa8', '#1c365c']),
  silver: Object.freeze(['#e2e8ee', '#8e9ba6']),
});

const HOUSING = Object.freeze({
  chassis: ['#5d7186', '#3a4b5c'],
  shell: ['#16A66A', '#0B5D3B'],
  antenna: ['#2E6FA8', '#1d4670'],
  face: ['#7a5bd1', '#4d3891'],
});

const GEAR_TEETH_8 = [0, 45, 90, 135, 180, 225, 270, 315];
const GEAR_TEETH_6 = [0, 60, 120, 180, 240, 300];
const PIXELS = [[44, 24], [48, 24], [72, 24], [76, 24], [44, 28], [48, 28], [72, 28], [76, 28], [52, 38], [56, 40], [60, 40], [64, 40], [68, 38]];

function MachineTop({ station, tray }) {
  if (station === 'chassis') {
    return (
      <>
        <rect x="30" y="8" width="60" height="44" rx="8" fill="#22374a" stroke="#3a5470" strokeWidth="2" />
        <path d="M30 46h60l-10 12H40z" fill="#3a5470" />
        <g className="gear">
          <circle cx="46" cy="28" r="12" fill="#5d6b77" /><circle cx="46" cy="28" r="5" fill="#22374a" />
          {GEAR_TEETH_8.map((a) => <rect key={a} x="43.5" y="13" width="5" height="6" rx="1" fill="#5d6b77" transform={`rotate(${a} 46 28)`} />)}
        </g>
        <g className="gear r">
          <circle cx="74" cy="30" r="9" fill="#9aa5b1" /><circle cx="74" cy="30" r="3.5" fill="#22374a" />
          {GEAR_TEETH_6.map((a) => <rect key={a} x="72" y="18" width="4" height="5" rx="1" fill="#9aa5b1" transform={`rotate(${a} 74 30)`} />)}
        </g>
      </>
    );
  }
  if (station === 'shell') {
    const w = 72 / tray.length;
    return tray.map((colour, k) => {
      const x = 24 + k * w;
      return (
        <g key={colour}>
          <rect x={x + 2} y="6" width={w - 4} height="40" rx={(w - 4) / 2.4} fill="#e7edf4" opacity=".16" stroke="#9aa5b1" strokeOpacity=".6" />
          <rect className="paint" x={x + 4} y="20" width={w - 8} height="24" rx={(w - 8) / 2.6} fill={SHELL_PAINT[colour][0]} />
          <rect x={x + 4} y="20" width={(w - 8) / 3} height="24" rx="2" fill="#fff" opacity=".25" />
          <rect x={x + w / 2 - 2} y="44" width="4" height="14" fill="#5d6b77" />
        </g>
      );
    });
  }
  if (station === 'antenna') {
    return (
      <>
        <path d="M60 4v18" stroke="#9aa5b1" strokeWidth="4" />
        <circle className="bulb" cx="60" cy="6" r="6" fill="#B6F23A" />
        <path d="M38 58a22 30 0 0 1 44 0z" fill="#22374a" stroke="#3a5470" strokeWidth="2" />
        <path d="M60 22c-10 3 10 6 0 9s10 6 0 9 10 6 0 9" fill="none" stroke="#9aa5b1" strokeWidth="3" strokeLinecap="round" />
        <path className="wave" d="M30 40a30 30 0 0 1 60 0" fill="none" stroke="#4AD3FF" strokeWidth="2" strokeDasharray="3 5" />
      </>
    );
  }
  return (
    <>
      <rect x="24" y="6" width="72" height="48" rx="10" fill="#22374a" stroke="#3a5470" strokeWidth="2" />
      <rect x="31" y="12" width="58" height="34" rx="7" fill="#06090B" />
      <g className="pix" fill="#7CFC9A">{PIXELS.map(([x, y]) => <rect key={`${x}-${y}`} x={x} y={y} width="3.4" height="3.4" />)}</g>
      <path d="M60 54v4" stroke="#5d6b77" strokeWidth="4" />
    </>
  );
}

export default function MachineArt({ station, index, tray }) {
  const [main, band] = HOUSING[station];
  return (
    <svg viewBox="0 0 120 132" aria-hidden="true" focusable="false">
      <MachineTop station={station} tray={tray} />
      <rect x="18" y="58" width="84" height="48" rx="14" fill={main} />
      <rect x="18" y="58" width="84" height="48" rx="14" fill="url(#rf-g-form)" />
      <rect x="18" y="98" width="84" height="8" rx="4" fill={band} />
      <rect x="26" y="63" width="40" height="4" rx="2" fill="#fff" opacity=".3" />
      <g>
        <rect x="44" y="70" width="32" height="20" rx="6" fill="#0B1115" stroke="#2E4A61" />
        <text x="60" y="85" textAnchor="middle" fontSize="14" fontWeight="700" fill="#B6F23A" fontFamily="IBM Plex Sans, Arial">{index + 1}</text>
      </g>
      <circle className="led" cx="92" cy="66" r="3.5" />
      <g className="nz">
        <rect x="52" y="104" width="16" height="12" fill="#5d6b77" />
        <path d="M46 116h28l-6 12H52z" fill="#9aa5b1" />
        <rect className="nz-led" x="50" y="126" width="20" height="4" rx="2" fill="#B6F23A" />
      </g>
    </svg>
  );
}
