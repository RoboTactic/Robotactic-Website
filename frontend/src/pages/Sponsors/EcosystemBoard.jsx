import { useId } from 'react';

/*
  The Sponsors hero visual: the partner ecosystem drawn as a circuit board. RoboTactic is the chip
  in the middle (target arcs and crosshair, never the logo); traces run out to terminal pads grouped
  by partner kind. A lit pad is a published partner, an outlined pad an open place, so the board is
  driven by the real counts (capped per group) and reads as an invitation when there are none yet.
  Decorative only (aria-hidden): the same numbers are written out in the page's ecosystem index.
  Drawn left to right in both languages, like the other circuit art on the site.
*/
const SLOTS = { strategic: 3, sponsors: 5, community: 3, support: 3 };

// Chip 212–348 × 192–328. Each terminal: the pin it leaves from and its pad, joined by 45° elbows.
const TERMINALS = {
  strategic: [[240, 220], [280, 280], [320, 340]].map(([pin, pad]) => ({
    pts: [[pin, 182], [pin, 132], [pad, 132 - Math.abs(pad - pin)], [pad, 76]], pad: [pad, 64] })),
  community: [[240, 220], [280, 280], [320, 340]].map(([pin, pad]) => ({
    pts: [[pin, 338], [pin, 388], [pad, 388 + Math.abs(pad - pin)], [pad, 444]], pad: [pad, 456] })),
  sponsors: [[220, 150], [240, 205], [260, 260], [280, 315], [300, 370]].map(([pin, pad]) => {
    const d = Math.abs(pad - pin);
    return { pts: [[358, pin], [470 - d, pin], [470, pad], [480, pad]], pad: [492, pad] };
  }),
  support: [[230, 190], [260, 260], [290, 330]].map(([pin, pad]) => {
    const d = Math.abs(pad - pin);
    return { pts: [[202, pin], [90 + d, pin], [90, pad], [80, pad]], pad: [68, pad] };
  }),
};
const LABELS = [
  { key: 'strategic', text: 'STRATEGIC', x: 280, y: 34 },
  { key: 'sponsors', text: 'SPONSORS', x: 492, y: 118 },
  { key: 'community', text: 'COMMUNITY', x: 280, y: 496 },
  { key: 'support', text: 'SUPPORT', x: 68, y: 158 },
];
const PINS = [-40, -20, 0, 20, 40];
const d = (pts) => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ');

export default function EcosystemBoard({ counts = {}, className = '' }) {
  const id = useId().replace(/:/g, '');
  let pulse = 0;
  return (
    <svg className={`eco-board ${className}`.trim()} viewBox="0 0 560 520" aria-hidden="true" focusable="false">
      <defs>
        <pattern id={`${id}-dots`} width="20" height="20" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r="1" className="eco-board__dot" />
        </pattern>
        <radialGradient id={`${id}-fade`} cx="50%" cy="50%" r="50%">
          <stop offset=".35" stopColor="#fff" /><stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <mask id={`${id}-mask`}><rect width="560" height="520" fill={`url(#${id}-fade)`} /></mask>
        <radialGradient id={`${id}-core`} cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#B6F23A" stopOpacity=".32" /><stop offset=".55" stopColor="#16A66A" stopOpacity=".12" /><stop offset="1" stopColor="#16A66A" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-chip`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#173048" /><stop offset="1" stopColor="#0B1826" />
        </linearGradient>
      </defs>

      <rect width="560" height="520" fill={`url(#${id}-dots)`} mask={`url(#${id}-mask)`} />
      <circle cx="280" cy="260" r="150" className="eco-board__ring" />
      <path d="M280 110a150 150 0 0 1 150 150" className="eco-board__arc" />
      <path d="M280 410a150 150 0 0 1-150-150" className="eco-board__arc" />
      <circle cx="280" cy="260" r="120" fill={`url(#${id}-core)`} />

      {Object.entries(TERMINALS).map(([group, list]) => list.map((terminal, index) => {
        const lit = index < Math.min(counts[group] || 0, SLOTS[group]);
        const delay = lit ? (pulse++) * 0.55 : 0;
        return (
          <g key={`${group}-${index}`} className={`eco-board__terminal${lit ? ' is-lit' : ''}`}>
            <path d={d(terminal.pts)} className="eco-board__trace" />
            {lit && <path d={d(terminal.pts)} className="eco-board__pulse" style={{ animationDelay: `${delay}s` }} pathLength="100" />}
            <rect x={terminal.pad[0] - 9} y={terminal.pad[1] - 9} width="18" height="18" rx="5" className="eco-board__pad" />
          </g>
        );
      }))}

      {/* The chip: pins on every side, pin-one notch, target arcs and crosshair. */}
      <g className="eco-board__pins">
        {PINS.map((o) => <path key={`t${o}`} d={`M${280 + o} 192V182M${280 + o} 328V338`} />)}
        {PINS.map((o) => <path key={`s${o}`} d={`M348 ${260 + o}H358M212 ${260 + o}H202`} />)}
      </g>
      <rect x="212" y="192" width="136" height="136" rx="22" fill={`url(#${id}-chip)`} className="eco-board__chip" />
      <rect x="224" y="204" width="112" height="112" rx="14" className="eco-board__die" />
      <circle cx="232" cy="212" r="3" className="eco-board__notch" />
      <circle cx="280" cy="260" r="30" className="eco-board__target" />
      <path d="M280 220v14M280 286v14M240 260h14M306 260h14" className="eco-board__cross" />
      <path d="M262 236a32 32 0 0 1 36 0M298 284a32 32 0 0 1-36 0" className="eco-board__target-arc" />
      <circle cx="280" cy="260" r="6" className="eco-board__core" />

      {LABELS.map((label) => (
        <text key={label.key} x={label.x} y={label.y} textAnchor="middle" className="eco-board__label">{label.text}</text>
      ))}
    </svg>
  );
}
