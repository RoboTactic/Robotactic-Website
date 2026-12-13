/*
  RoboTactic Arcade · World Map art.
  The six buildings, the trees, bushes, rocks and the mascot's dock are 3D models rendered to
  pictures (assets/world3d, built with the Blender kit in robotactic-arcade-qa/world-3d: one camera
  and one light rig for the whole world, key light from the top left and a lime rim from behind, as in
  the approved Visual Direction): Robo Factory's assembly works, Robo Pairs' card hall, Face Lab's
  scanner dome, Circuit Rush's power-core lab, Robo Recall's signal arena and Robo Snake's energy arena
  (a robotic snake coiled over a lit grid, its head raised), each drawn in the same
  400 × 320 box, so worldGeometry.js places them all the same way.
  Every building has two pictures of the same model: as it stands, and lit up. A game's lit picture
  fades in with the player's stars and fully on hover or focus; a place still to come keeps a steady
  low light (ArcadeWorld.css).
  The land of each layout is one rendered picture too (ground-wide, ground-tall, ground-trail): rolling
  grass with a ridge of hills, the path as a raised road with kerbs and lit lane marks, its plaza and
  the pond, built from the layout's own numbers so everything drawn on top stands where the land
  expects it. Only the sky, the lamps, the foreground leaves and the route's hover glow are SVG.
  The mascot is not drawn here: the Hub places the approved Mascot component over the dock.
*/
import factoryBase from '../../assets/world3d/factory-base.webp';
import factoryLit from '../../assets/world3d/factory-lit.webp';
import pairsBase from '../../assets/world3d/pairs-base.webp';
import pairsLit from '../../assets/world3d/pairs-lit.webp';
import labBase from '../../assets/world3d/lab-base.webp';
import labLit from '../../assets/world3d/lab-lit.webp';
import circuitBase from '../../assets/world3d/circuit-base.webp';
import circuitLit from '../../assets/world3d/circuit-lit.webp';
import recallBase from '../../assets/world3d/recall-base.webp';
import recallLit from '../../assets/world3d/recall-lit.webp';
import snakeBase from '../../assets/world3d/snake-base.webp';
import snakeLit from '../../assets/world3d/snake-lit.webp';
import treeArt from '../../assets/world3d/tree.webp';
import bushArt from '../../assets/world3d/bush.webp';
import rockArt from '../../assets/world3d/rock.webp';
import dockArt from '../../assets/world3d/dock.webp';
import groundWide from '../../assets/world3d/ground-wide.webp';
import groundTall from '../../assets/world3d/ground-tall.webp';
import groundTrail from '../../assets/world3d/ground-trail.webp';
import { UPCOMING_SITES } from './worldGeometry';

const RATIO = 0.8;
const SYMBOL = { 'robo-factory': 'aw-b-factory', 'robo-pairs': 'aw-b-pairs', 'face-lab': 'aw-b-lab', 'circuit-rush': 'aw-b-circuit', 'robo-recall': 'aw-b-recall', 'robo-snake': 'aw-b-snake' };

/* Hovering a game's building lights its route from the start: each stretch of the road leads to the
   places after it in this composition's own order. */
function RouteGlow({ route }) {
  return (
    <g fill="none" stroke="#B6F23A" strokeLinecap="round" strokeOpacity=".5">
      {route.segments.map((d, i) => (
        <path key={d} className={`arc-world__route ${route.order.slice(i).map((id) => `arc-world__route--${id}`).join(' ')}`} d={d} strokeWidth={(route.widths[i] * 0.16).toFixed(1)} />
      ))}
    </g>
  );
}

/* Small moving details over each building, in its own 400 × 320 box (they move only with full motion):
   smoke from the factory's stacks, a pulse in each doorway, the card hall's check, the dome's scanner,
   the power core's glow, and the arena's four panels flashing in turn. */
const LIFE = {
  'robo-factory': (
    <>
      {[[119, 16, 0], [119, 16, 1.6], [123, 62, 0.8], [123, 62, 2.4]].map(([x, y, delay]) => <circle key={`${y}-${delay}`} className="arc-world__smoke" cx={x} cy={y} r="7" fill="#C9DAD4" style={{ animationDelay: `${delay}s` }} />)}
      <ellipse className="arc-world__pulse" cx="166" cy="216" rx="30" ry="40" fill="url(#aw-g-glow)" />
    </>
  ),
  'robo-pairs': (
    <>
      <circle className="arc-world__ping" cx="269" cy="66" r="11" fill="none" stroke="#B6F23A" strokeWidth="2.5" />
      <ellipse className="arc-world__pulse" cx="168" cy="216" rx="24" ry="30" fill="url(#aw-g-glow)" />
    </>
  ),
  'face-lab': (
    <>
      <ellipse className="arc-world__scan" cx="196" cy="140" rx="74" ry="23" fill="none" stroke="#D8FF8A" strokeWidth="2.5" />
      <circle className="arc-world__blink" cx="286" cy="53" r="4.5" fill="#E4FF9E" />
      <ellipse className="arc-world__pulse" cx="135" cy="236" rx="20" ry="24" fill="url(#aw-g-glow)" />
    </>
  ),
  'circuit-rush': (
    <>
      <ellipse className="arc-world__pulse" cx="206" cy="94" rx="40" ry="62" fill="url(#aw-g-cyan)" />
      <circle className="arc-world__blink" cx="207" cy="17" r="4.5" fill="#E4FF9E" />
      <ellipse className="arc-world__pulse" cx="171" cy="230" rx="22" ry="28" fill="url(#aw-g-cyan)" />
    </>
  ),
  'robo-recall': (
    <>
      {[[137, 124, 22, 0], [173, 120, 30, 2], [213, 134, 24, 1], [254, 131, 34, 3]].map(([x, y, ry, turn]) => <ellipse key={x} className="arc-world__flash" cx={x} cy={y} rx="20" ry={ry} fill="url(#aw-g-flash)" style={{ '--turn': turn }} />)}
      <circle className="arc-world__blink" cx="217" cy="59" r="4.5" fill="#E4FF9E" />
      <ellipse className="arc-world__pulse" cx="153" cy="234" rx="20" ry="24" fill="url(#aw-g-glow)" />
    </>
  ),
  'robo-snake': (
    <>
      <ellipse className="arc-world__pulse" cx="178" cy="172" rx="34" ry="32" fill="url(#aw-g-cyan)" />
      <circle className="arc-world__blink" cx="222" cy="98" r="5" fill="#E4FF9E" />
      <circle className="arc-world__blink" cx="250" cy="98" r="5" fill="#E4FF9E" />
      <circle className="arc-world__blink" cx="239" cy="37" r="4.5" fill="#E4FF9E" />
      <ellipse className="arc-world__pulse" cx="150" cy="238" rx="22" ry="28" fill="url(#aw-g-glow)" />
    </>
  ),
};

// `shown(id)`: whether a game's building is drawn. A game the website does not list (Private Preview, Hidden)
// leaves an empty lot: discovery only, its page still opens by direct link.
function Buildings({ composition, stars = {}, shown = () => true }) {
  const ids = Object.keys(composition.buildings).filter((id) => shown(id)).sort((a, b) => composition.buildings[a].y - composition.buildings[b].y);
  return ids.map((id) => {
    const b = composition.buildings[id]; const h = b.w * RATIO;
    return (
      <g key={id} className="arc-world__bld" data-game={id} data-complete={stars[id] >= 9 || undefined} data-soon={UPCOMING_SITES.includes(id) || undefined} style={{ '--stars': stars[id] ?? 0 }}>
        <ellipse className="arc-world__pool" cx={(b.x + b.w * 0.5).toFixed(1)} cy={(b.y + h * 0.9).toFixed(1)} rx={(b.w * 0.52).toFixed(1)} ry={(b.w * 0.11).toFixed(1)} fill="url(#aw-g-pool)" />
        <use href={`#${SYMBOL[id]}`} x={b.x} y={b.y} width={b.w} height={h.toFixed(1)} />
        <use className="arc-world__lit" href={`#${SYMBOL[id]}-lit`} x={b.x} y={b.y} width={b.w} height={h.toFixed(1)} />
        <g className="arc-world__life" transform={`translate(${b.x} ${b.y}) scale(${(b.w / 400).toFixed(4)})`}>{LIFE[id]}</g>
      </g>
    );
  });
}

// The charging dock the mascot rests on, under the mascot's box: its feet stand on the lit pad.
function MascotDock({ mascot }) {
  const h = mascot.w * 864 / 636; const dw = mascot.w * 1.18; const dh = dw / 4;
  return <use href="#aw-e-dock" x={(mascot.x + mascot.w / 2 - dw / 2).toFixed(1)} y={(mascot.y + h - dh * 0.62).toFixed(1)} width={dw.toFixed(1)} height={dh.toFixed(1)} />;
}

export function WorldDefs() {
  return (
    <defs>
      <radialGradient id="aw-g-contact" cx=".5" cy=".5" r=".5"><stop offset="0" stopColor="#000" stopOpacity=".55"/><stop offset="1" stopColor="#000" stopOpacity="0"/></radialGradient>
      <radialGradient id="aw-g-glow" cx=".5" cy=".5" r=".5"><stop offset="0" stopColor="#B6F23A" stopOpacity=".55"/><stop offset="1" stopColor="#B6F23A" stopOpacity="0"/></radialGradient>
      <radialGradient id="aw-g-cyan" cx=".5" cy=".5" r=".5"><stop offset="0" stopColor="#31D9F2" stopOpacity=".5"/><stop offset="1" stopColor="#31D9F2" stopOpacity="0"/></radialGradient>
      <radialGradient id="aw-g-flash" cx=".5" cy=".5" r=".5"><stop offset="0" stopColor="#FFFFFF" stopOpacity=".8"/><stop offset="1" stopColor="#FFFFFF" stopOpacity="0"/></radialGradient>
      <linearGradient id="aw-g-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#050C14"/><stop offset=".55" stopColor="#0A1B29"/><stop offset="1" stopColor="#0D2A2A"/></linearGradient>
      <radialGradient id="aw-g-pool" cx=".5" cy=".5" r=".5"><stop offset="0" stopColor="#B6F23A" stopOpacity=".34"/><stop offset=".6" stopColor="#16A66A" stopOpacity=".12"/><stop offset="1" stopColor="#16A66A" stopOpacity="0"/></radialGradient>
      <radialGradient id="aw-g-vignette" cx=".5" cy=".46" r=".72"><stop offset=".55" stopColor="#000" stopOpacity="0"/><stop offset="1" stopColor="#000" stopOpacity=".34"/></radialGradient>
      {/* The buildings: one rendered picture each, and its lit twin. */}
      <symbol id="aw-b-factory" viewBox="0 0 400 320"><image href={factoryBase} width="400" height="320" /></symbol>
      <symbol id="aw-b-factory-lit" viewBox="0 0 400 320"><image href={factoryLit} width="400" height="320" /></symbol>
      <symbol id="aw-b-pairs" viewBox="0 0 400 320"><image href={pairsBase} width="400" height="320" /></symbol>
      <symbol id="aw-b-pairs-lit" viewBox="0 0 400 320"><image href={pairsLit} width="400" height="320" /></symbol>
      <symbol id="aw-b-lab" viewBox="0 0 400 320"><image href={labBase} width="400" height="320" /></symbol>
      <symbol id="aw-b-lab-lit" viewBox="0 0 400 320"><image href={labLit} width="400" height="320" /></symbol>
      <symbol id="aw-b-circuit" viewBox="0 0 400 320"><image href={circuitBase} width="400" height="320" /></symbol>
      <symbol id="aw-b-circuit-lit" viewBox="0 0 400 320"><image href={circuitLit} width="400" height="320" /></symbol>
      <symbol id="aw-b-recall" viewBox="0 0 400 320"><image href={recallBase} width="400" height="320" /></symbol>
      <symbol id="aw-b-recall-lit" viewBox="0 0 400 320"><image href={recallLit} width="400" height="320" /></symbol>
      <symbol id="aw-b-snake" viewBox="0 0 400 320"><image href={snakeBase} width="400" height="320" /></symbol>
      <symbol id="aw-b-snake-lit" viewBox="0 0 400 320"><image href={snakeLit} width="400" height="320" /></symbol>
      {/* Props: each picture is placed so the solid part fills the box of the drawing it replaces (its soft shadow may spill out). */}
      <symbol id="aw-e-tree" viewBox="0 0 140 180" style={{ overflow: 'visible' }}><image href={treeArt} x="-21" y="-28" width="176" height="220" /></symbol>
      <symbol id="aw-e-bush" viewBox="0 0 120 60" style={{ overflow: 'visible' }}><image href={bushArt} x="-34" y="-16" width="171" height="94" /></symbol>
      <symbol id="aw-e-rock" viewBox="0 0 90 54" style={{ overflow: 'visible' }}><image href={rockArt} x="-22" y="-10" width="124" height="78" /></symbol>
      <symbol id="aw-e-lamp" viewBox="0 0 40 120">
      <ellipse cx="20" cy="116" rx="13" ry="3.5" fill="url(#aw-g-contact)"/>
      <circle cx="20" cy="30" r="20" fill="url(#aw-g-glow)"/>
      <rect x="17" y="34" width="6" height="82" rx="3" fill="#26333F"/>
      <rect x="9" y="16" width="22" height="10" rx="5" fill="#26333F"/>
      <circle cx="20" cy="31" r="7" fill="#E4FF9E"/>
      <rect x="12" y="38" width="16" height="4" rx="2" fill="#26333F"/>
      </symbol>
      <symbol id="aw-e-dock" viewBox="0 0 240 60" style={{ overflow: 'visible' }}><image href={dockArt} x="-105" y="-79" width="449" height="224" /></symbol>
      <symbol id="aw-e-leaves" viewBox="0 0 200 140">
      <path d="M20 140 C 10 90 40 40 90 20 C 80 70 70 110 60 140 Z" fill="#061C15"/>
      <path d="M70 140 C 80 80 130 40 190 40 C 160 80 130 120 120 140 Z" fill="#0A2A1F"/>
      <path d="M90 20 C 80 70 70 110 60 140" stroke="#16422F" strokeWidth="3" fill="none"/>
      <path d="M190 40 C 160 80 130 120 120 140" stroke="#16422F" strokeWidth="3" fill="none"/>
      </symbol>
    </defs>
  );
}

function WideScene({ composition: c, mascot: m, stars, shown }) {
  return (
    <>
      <rect width="1440" height="920" fill="url(#aw-g-sky)"/>
      <g stroke="#16A66A" strokeOpacity=".26" strokeWidth="2" fill="none"><path d="M900 52 H990 L1020 82 H1120"/><path d="M1020 82 V132 H1066"/><path d="M1172 34 H1250 L1280 64 V118 H1372"/><path d="M1280 64 H1340 L1360 44"/><circle cx="1250" cy="96" r="56" strokeOpacity=".12"/><path d="M1250 28 V52 M1250 140 V164 M1182 96 H1206 M1294 96 H1318" strokeOpacity=".14"/></g>
      <g fill="#B6F23A" opacity=".5"><circle cx="900" cy="52" r="4"/><circle cx="1120" cy="82" r="4"/><circle cx="1066" cy="132" r="4"/><circle cx="1172" cy="34" r="4"/><circle cx="1372" cy="118" r="4"/><circle cx="1360" cy="44" r="4"/></g>
      <g className="arc-world__cloud" fill="#13293B" opacity=".8"><ellipse cx="420" cy="84" rx="84" ry="20"/><circle cx="390" cy="72" r="26"/><circle cx="436" cy="62" r="32"/><circle cx="480" cy="76" r="20"/><ellipse cx="960" cy="150" rx="56" ry="13"/><circle cx="948" cy="140" r="17"/><circle cx="976" cy="136" r="19"/></g>
      <image href={groundWide} width="1440" height="920" />
      <use href="#aw-e-tree" x="-24" y="196" width="124" height="159"/><use href="#aw-e-tree" x="402" y="150" width="108" height="139"/><use href="#aw-e-tree" x="1372" y="204" width="104" height="134"/><use href="#aw-e-tree" x="90" y="446" width="96" height="123"/><use href="#aw-e-tree" x="1236" y="470" width="96" height="123"/>
      <RouteGlow route={c.route} />
      <Buildings composition={c} stars={stars} shown={shown} />
      <rect width="1440" height="920" fill="url(#aw-g-vignette)"/>
      <use href="#aw-e-bush" x="620" y="566" width="64" height="32"/><use href="#aw-e-bush" x="808" y="694" width="60" height="30"/><use href="#aw-e-bush" x="1210" y="704" width="70" height="35"/><use href="#aw-e-bush" x="1296" y="640" width="60" height="30"/><use href="#aw-e-bush" x="24" y="596" width="64" height="32"/><use href="#aw-e-bush" x="470" y="424" width="56" height="28"/><use href="#aw-e-bush" x="934" y="418" width="56" height="28"/><use href="#aw-e-bush" x="640" y="846" width="70" height="35"/><use href="#aw-e-bush" x="1110" y="856" width="80" height="40"/>
      <use href="#aw-e-rock" x="880" y="852" width="64" height="38"/><use href="#aw-e-rock" x="520" y="864" width="56" height="34"/><use href="#aw-e-rock" x="1330" y="864" width="60" height="36"/><use href="#aw-e-rock" x="404" y="450" width="46" height="28"/>
      <use href="#aw-e-lamp" x="470" y="277" width="26" height="78"/><use href="#aw-e-lamp" x="846" y="296" width="26" height="78"/><use href="#aw-e-lamp" x="720" y="742" width="32" height="96"/><use href="#aw-e-lamp" x="1266" y="560" width="30" height="90"/>
      <use href="#aw-e-leaves" x="1290" y="810" width="170" height="120"/>
      <MascotDock mascot={m} />
    </>
  );
}

function TallScene({ composition: c, mascot: m, stars, shown }) {
  return (
    <>
      <rect width={c.width} height={c.height} fill="url(#aw-g-sky)"/>
      <g stroke="#16A66A" strokeOpacity=".24" strokeWidth="2" fill="none"><path d="M196 24 H262 L282 44 H360"/><path d="M282 44 V20"/></g>
      <g fill="#B6F23A" opacity=".45"><circle cx="196" cy="24" r="3.5"/><circle cx="360" cy="44" r="3.5"/></g>
      <image href={groundTall} width={c.width} height={c.height} />
      <use href="#aw-e-tree" x="214" y="150" width="70" height="90"/><use href="#aw-e-tree" x="556" y="396" width="80" height="103"/><use href="#aw-e-tree" x="108" y="648" width="76" height="98"/><use href="#aw-e-tree" x="556" y="996" width="80" height="103"/><use href="#aw-e-tree" x="130" y="1250" width="76" height="98"/><use href="#aw-e-tree" x="252" y="1336" width="60" height="77"/>
      <RouteGlow route={c.route} />
      <Buildings composition={c} stars={stars} shown={shown} />
      <rect width={c.width} height={c.height} fill="url(#aw-g-vignette)"/>
      <use href="#aw-e-bush" x="640" y="486" width="54" height="27"/><use href="#aw-e-bush" x="336" y="640" width="54" height="27"/><use href="#aw-e-bush" x="640" y="1086" width="54" height="27"/><use href="#aw-e-bush" x="300" y="1296" width="56" height="28"/><use href="#aw-e-bush" x="700" y="1836" width="66" height="33"/><use href="#aw-e-bush" x="36" y="1844" width="60" height="30"/>
      <use href="#aw-e-lamp" x="410" y="392" width="26" height="78"/><use href="#aw-e-lamp" x="384" y="700" width="26" height="78"/><use href="#aw-e-lamp" x="410" y="992" width="26" height="78"/><use href="#aw-e-lamp" x="384" y="1300" width="26" height="78"/><use href="#aw-e-lamp" x="410" y="1592" width="26" height="78"/>
      <use href="#aw-e-rock" x="430" y="1850" width="54" height="32"/>
      <use href="#aw-e-leaves" x="676" y="1800" width="130" height="92"/>
      <MascotDock mascot={m} />
    </>
  );
}

function TrailScene({ composition: c, mascot: m, stars, shown }) {
  return (
    <>
      <rect width={c.width} height={c.height} fill="url(#aw-g-sky)"/>
      <g stroke="#16A66A" strokeOpacity=".24" strokeWidth="2" fill="none"><path d="M300 112 H340 L356 128 H390"/></g>
      <image href={groundTrail} width={c.width} height={c.height} />
      <use href="#aw-e-tree" x="326" y="520" width="66" height="85"/><use href="#aw-e-tree" x="328" y="1178" width="66" height="85"/>
      <RouteGlow route={c.route} />
      <Buildings composition={c} stars={stars} shown={shown} />
      <rect width={c.width} height={c.height} fill="url(#aw-g-vignette)" opacity=".7"/>
      <use href="#aw-e-bush" x="286" y="378" width="50" height="25"/><use href="#aw-e-bush" x="300" y="704" width="56" height="28"/><use href="#aw-e-bush" x="16" y="1030" width="54" height="27"/><use href="#aw-e-bush" x="300" y="1360" width="56" height="28"/><use href="#aw-e-bush" x="16" y="1686" width="54" height="27"/>
      <use href="#aw-e-lamp" x="262" y="1040" width="22" height="66"/><use href="#aw-e-lamp" x="262" y="1696" width="22" height="66"/>
      <use href="#aw-e-rock" x="60" y="2118" width="46" height="28"/>
      <use href="#aw-e-leaves" x="-20" y="2088" width="96" height="70"/>
      <MascotDock mascot={m} />
    </>
  );
}

const SCENES = { wide: WideScene, tall: TallScene, trail: TrailScene };

/* One composition's art: sky, ground, path, buildings and details (layout units, see worldGeometry.js). */
export function WorldScene({ kind, composition, mascot, stars, shown }) {
  const Scene = SCENES[kind];
  return <Scene composition={composition} mascot={mascot} stars={stars} shown={shown} />;
}
