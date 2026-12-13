/*
  Extra Face Lab options for the Master and Legend levels (two per part), drawn by hand in the
  generated kit's style and with its gradients and filters (robotKit.jsx, ids "fl-…"). Kept apart
  from robotKit.jsx because that file is generated; FaceLabArt.jsx merges the two.
  Status: style frames, like the rest of the kit.
*/

export const MORE_LED_COLORS = Object.freeze({ violet: '#B48CFF', rose: '#FF8FB1' });

/* ── Eyes: pixel eyes on the face screen, the same 6.4 px grid as the kit's eyes ── */

const PIXEL = 5.12;
const STEP = 6.4;
const LEFT_X = 62.64; // first column of the left eye; the right eye sits 44 px further on
const TOP_Y = 78.64;

function screen(children) {
  return (
    <g>
      <rect x="38" y="54" width="124" height="80" rx="32" fill="#0B1115" />
      <rect x="38" y="54" width="124" height="80" rx="32" fill="none" stroke="#fff" strokeOpacity=".5" strokeWidth="1.2" />
      <rect x="43" y="58" width="114" height="72" rx="28" fill="url(#fl-g-screen)" />
      {children}
      <rect x="43" y="58" width="114" height="72" rx="28" fill="url(#fl-g-glass)" />
      <path d="M58 68q22-7 44-5" stroke="#fff" strokeOpacity=".12" strokeWidth="5" strokeLinecap="round" fill="none" />
    </g>
  );
}

// One eye's lit cells as [column, row], drawn for both eyes, lit and then with the kit's highlight.
function pixelEyes(cells) {
  const rects = [0, 44].flatMap((offset) => cells.map(([column, row]) => ({ x: LEFT_X + offset + column * STEP, y: TOP_Y + row * STEP })));
  const draw = (fill, extra) => (
    <g fill={fill} {...extra}>
      {rects.map(({ x, y }) => <rect key={`${x}-${y}`} x={x.toFixed(2)} y={y.toFixed(2)} width={PIXEL} height={PIXEL} rx="1.23" />)}
    </g>
  );
  return (color) => screen(<>{draw(color, { filter: 'url(#fl-f-led)' })}{draw('#FFFFFF', { opacity: '.35' })}</>);
}

const DIAMOND = [[2, 0], [1, 1], [3, 1], [0, 2], [4, 2], [1, 3], [3, 3], [2, 4]];
const SQUARE = [[0, 0], [1, 0], [2, 0], [3, 0], [0, 1], [3, 1], [0, 2], [3, 2], [0, 3], [1, 3], [2, 3], [3, 3]].map(([c, r]) => [c + 0.5, r + 0.5]);
export const MORE_SCREEN = Object.freeze({ diamond: pixelEyes(DIAMOND), square: pixelEyes(SQUARE) });

/* ── Antenna: [behind the head, in front of it], like the kit ── */

const STEM = <g><rect x="96.5" y="20" width="7" height="20" rx="3.5" fill="url(#fl-g-metalx)" /></g>;
export const MORE_ANTENNA = Object.freeze({
  bolt: [STEM, (
    <g>
      <circle cx="100" cy="12" r="16" fill="url(#fl-g-bloom)" />
      <path d="M104 -2 L92 14 H99 L95 26 L109 8 H101 Z" fill="url(#fl-acc-lime)" stroke="#5C8A12" strokeWidth="1.2" strokeLinejoin="round" filter="url(#fl-f-led)" />
    </g>
  )],
  flag: [<g><rect x="96.5" y="2" width="5" height="38" rx="2.5" fill="url(#fl-g-metalx)" /></g>, (
    <g>
      <path d="M101 3 H122 L116 10 L122 17 H101 Z" fill="url(#fl-acc-lime)" stroke="#5C8A12" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M103 6 H116" stroke="#fff" strokeOpacity=".55" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="99" cy="2" r="3.4" fill="url(#fl-g-metal)" />
    </g>
  )],
});

/* ── Ear lights: a dark ear on each side (centres x 24 and 176, y 94) with a lit shape ── */

function ears(light) {
  return (color) => (
    <g>
      {[24, 176].map((cx) => (
        <g key={cx}>
          <circle cx={cx} cy="94" r="21" fill="url(#fl-g-charx)" />
          <circle cx={cx} cy="94" r="21" fill="none" stroke="#fff" strokeOpacity=".12" strokeWidth="1.5" />
          <circle cx={cx} cy="94" r="13.5" fill="#0B1013" />
          {light(cx, color)}
        </g>
      ))}
    </g>
  );
}
export const MORE_EARS = Object.freeze({
  square: ears((cx, color) => <rect x={cx - 7} y="87" width="14" height="14" rx="2.5" fill="none" stroke={color} strokeWidth="3" filter="url(#fl-f-led)" />),
  triangle: ears((cx, color) => <path d={`M${cx} 85.5 L${cx + 8} 100 H${cx - 8} Z`} fill="none" stroke={color} strokeWidth="3" strokeLinejoin="round" filter="url(#fl-f-led)" />),
});

/* ── Base ── */

export const MORE_CHASSIS = Object.freeze({
  skis: (
    <g>
      <rect x="64" y="204" width="72" height="14" rx="7" fill="url(#fl-g-char)" />
      <rect x="72" y="216" width="8" height="18" rx="3" fill="url(#fl-g-charx)" />
      <rect x="120" y="216" width="8" height="18" rx="3" fill="url(#fl-g-charx)" />
      {[60, 108].map((x) => (
        <g key={x}>
          <path d={`M${x} 234 H${x + 30} q8 0 10 -8`} fill="none" stroke="url(#fl-g-metal)" strokeWidth="7" strokeLinecap="round" />
          <path d={`M${x + 2} 232 H${x + 28}`} stroke="#fff" strokeOpacity=".6" strokeWidth="1.6" strokeLinecap="round" />
        </g>
      ))}
      <circle cx="100" cy="211" r="3.2" fill="#B6F23A" filter="url(#fl-f-led)" />
    </g>
  ),
  jet: (
    <g>
      <rect x="64" y="204" width="72" height="14" rx="7" fill="url(#fl-g-char)" />
      <path d="M78 216 H122 L114 232 H86 Z" fill="url(#fl-g-shell)" />
      <path d="M78 216 H122 L114 232 H86 Z" fill="url(#fl-g-form)" />
      <rect x="86" y="230" width="28" height="6" rx="2" fill="url(#fl-g-charx)" />
      <path d="M90 237 Q100 256 110 237 Z" fill="url(#fl-g-beam)" />
      <path d="M95 237 Q100 249 105 237 Z" fill="#B6F23A" filter="url(#fl-f-led)" />
    </g>
  ),
});
