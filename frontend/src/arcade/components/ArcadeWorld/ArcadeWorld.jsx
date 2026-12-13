import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import ArcadeIcon from '../ArcadeIcon/ArcadeIcon';
import ArcadeControls from '../ArcadeBar/ArcadeControls';
import Mascot from '../Mascot/Mascot';
import Stars from '../Stars/Stars';
import { ARCADE_GAMES, ARCADE_LEVELS } from '../../data/games';
import { useFeatureVisibility } from '../../../services/api/FeatureVisibility';
import { LEAGUE_BUILD_ENABLED } from '../../league/leagueFeature';
import { MAX_STARS_PER_LEVEL, MAX_TOTAL_STARS, getGameStars, getLevelStates, getTotalStars } from '../../domain/progress';
import { useArcade, useReducedMotion } from '../../state/useArcade';
import { useArcadeShell } from '../../hooks/useGameHooks';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import { WorldDefs, WorldScene } from './WorldArt';
import {
  COMPOSITIONS, DOCK_BELOW_MASCOT, MAX_SKY_CROP, NEXT_COMPOSITION, cropLimitForHeading, hitBox, isShortLandscape, mascotBox, routeOrder,
  pickComposition, signAnchor, stageSize, viewFor,
} from './worldGeometry';
import './ArcadeWorld.css';

// Competition leaderboard PROTOTYPE (mock data, design review only): a tiny trophy on the map's central pond
// that opens the leaderboard. Dev server only; production builds leave the module out (import.meta.env.DEV).
const LeagueBeacon = import.meta.env.DEV ? lazy(() => import('../../prototypes/league/LeagueBeacon')) : null;

/*
  The Arcade Hub as a small world of six places on one road: Robo Factory, Robo Pairs, Face Lab,
  Circuit Rush, Robo Recall and Robo Snake (on the wide map Robo Snake stands between Face Lab and
  Circuit Rush; each composition has its own road order, see worldGeometry.js).
  Each game's building is one link (its painted shape plus its sign) to the game's existing page.
  A place still to come is a building with a "Coming soon" sign and nothing else: it is not a link and
  not in the catalogue (data/games.js), so it has no page, no levels and no stars, and the totals and
  saved progress are exactly those of the games in the catalogue.
  The world is the page: it spans the page's width (no frame, no side margins) and the site menu is
  the only bar above it. Sound and settings sit on the world: floating at the top of the sky on
  landscape screens, in the heading above the world on portrait screens (where the mascot holds the
  world's top corner).
  The art is a picture (never mirrored); the heading, signs and bubble are live text in the page's
  language. The layout follows worldGeometry.js, then is fitted to the real page:
    1. size the world: it takes the page's width (up to WIDE_MAX_WIDTH), never a distorted size; a
       landscape screen crops up to MAX_SKY_CROP of sky so more of the world fits, and the page scrolls
       for the rest;
    2. keep the heading and the floating controls over the sky clear of the buildings (less sky
       cropped, or the heading moves above);
    3. if signs would collide (very large text on a small screen), use the next roomier composition;
    4. leave the mascot's bubble out if it would cover a building, a sign or a tap area, or hang below the
       mascot's dock (it only repeats the links' text).
  Every step is measured before paint, so the visitor never sees a half-fitted world.
  Fitting runs only when the layout can really change: first render, a new window size or
  orientation, a font finishing loading, a new text size (browser font size, zoom) or language.
  Once settled, hovering or focusing a building never re-fits: the bubble only swaps its text, and it
  is sized for its longest text, so it never changes size or covers more than was checked.
*/
const GAME_STARS_MAX = ARCADE_LEVELS.length * MAX_STARS_PER_LEVEL;
// Places on the map whose games are not built yet (worldGeometry.js UPCOMING_SITES has their positions).
const UPCOMING = Object.freeze([
]);
// Every place in the order the road reaches it in a composition: that is the reading and keyboard order too.
const placesFor = (kind) => routeOrder(kind).map((id) => {
  const game = ARCADE_GAMES.find((item) => item.id === id);
  return game ? { id, game } : { id, site: UPCOMING.find((item) => item.id === id) };
});
const HEADING_GAP = 12; // px kept between the heading over the sky and the buildings under it
const MAX_PASSES = 12;

const readViewport = () => ({
  width: document.documentElement.clientWidth,
  height: window.innerHeight,
  font: parseFloat(getComputedStyle(document.documentElement).fontSize) || 16,
});
const keyOf = (vp, language, generation) => `${vp.width}x${vp.height}:${vp.font}:${language}:${generation}`;

function startPlan(vp, language, generation) {
  const { kind, short } = pickComposition(vp.width, vp.height);
  // A first guess (the menu and bars take about a fifth of the screen); the layout effect corrects it before paint.
  const size = stageSize(kind, { viewportWidth: vp.width, available: vp.height * 0.8, short });
  return { key: keyOf(vp, language, generation), vw: vp.width, vh: vp.height, kind, short, headingAbove: false, cropLimit: MAX_SKY_CROP, bubble: true, ...size, passes: 0, steps: [], settled: false };
}

const pct = (value, total) => `${(value / total) * 100}%`;

/* Sound and settings on the world. `stars` adds a copy of the total stars (short landscape screens,
   where the heading is kept for screen readers only). */
function WorldTools({ placement, stars }) {
  const { t } = useLanguage();
  const { openSettings } = useArcadeShell();
  return (
    <div className={`arc-world__tools arc-world__tools--${placement}`} role="group" aria-label={t('الصوت والإعدادات', 'Sound and settings')}>
      {stars !== undefined && (
        <span className="arc-world__tools-stars" aria-hidden="true"><Stars count={1} max={1} size={15} /><bdi>{stars} / {MAX_TOTAL_STARS}</bdi></span>
      )}
      <ArcadeControls onOpenSettings={(event) => openSettings(event.currentTarget)} />
    </div>
  );
}

function Heading({ mode, total, tools = null }) {
  const { t } = useLanguage();
  return (
    <div className={`arc-world__heading arc-world__heading--${mode}${mode === 'hidden' ? ' sr-only' : ''}`}>
      <p className="arc-world__overline">{t('ألعاب روبوتاكتيك', 'RoboTactic Arcade')}</p>
      <h1 id="arc-hub-title" className="arc-world__title">{t('العب، فكّر، وابنِ روبوتك', 'Play, think, build your robot')}</h1>
      <p className="arc-world__total">
        <Stars count={1} max={1} size={16} />
        <span>{t('نجومك', 'Your stars')}</span>
        <strong><bdi>{total} / {MAX_TOTAL_STARS}</bdi></strong>
      </p>
      <span className="arc-world__meter" aria-hidden="true"><span style={{ inlineSize: `${(total / MAX_TOTAL_STARS) * 100}%` }} /></span>
      {tools /* after the title for screen readers; shown in the heading's top corner (ArcadeWorld.css) */}
    </div>
  );
}

const ENTER_MS = 420; // the same length as arc-world-enter in ArcadeWorld.css

function BuildingLink({ game, record, style, onShow, onHide, onEnter }) {
  const { t } = useLanguage();
  const levels = getLevelStates(record, game.id);
  const stars = getGameStars(record, game.id);
  const inDevelopment = game.status !== 'playable';
  const levelWords = (level) => ({
    locked: t('مقفل', 'locked'),
    open: t('مفتوح، لم تُجمع نجوم بعد', 'open, no stars yet'),
    completed: t(`${level.stars} من ${MAX_STARS_PER_LEVEL} نجوم`, `${level.stars} of ${MAX_STARS_PER_LEVEL} stars`),
  }[level.status]);
  // The sign is drawn for the eye; the link's name says the same in full, level by level.
  const label = [
    t(game.name),
    inDevelopment ? t('قيد التطوير', 'In development') : t(`${stars} من ${GAME_STARS_MAX} نجوم`, `${stars} of ${GAME_STARS_MAX} stars`),
    levels.map((level) => `${t(level.name)}: ${levelWords(level)}`).join(t('، ', ', ')),
  ].join('. ') + `. ${t(game.summary)}`;
  return (
    <Link
      className="arc-world__spot" data-game={game.id} to={`/arcade/${game.id}`} aria-label={label} style={style}
      onMouseEnter={onShow} onFocus={onShow} onMouseLeave={onHide} onBlur={onHide}
      onClick={(event) => { if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && onEnter(game.id)) event.preventDefault(); }}
    >
      <span className="arc-world__sign" data-development={inDevelopment || undefined} aria-hidden="true">
        {inDevelopment
          ? <span className="arc-world__development">{t('قيد التطوير', 'In development')}</span>
          : (
            <span className="arc-world__levels">
              {levels.map((level) => (level.status === 'locked'
                ? <ArcadeIcon key={level.id} name="lock" size={9} className="arc-world__lock" />
                : <i key={level.id} className="arc-world__light" data-status={level.status} />))}
            </span>
          )}
        <span className="arc-world__sign-row">
          <span className="arc-world__name">{t(game.name)}</span>
          {!inDevelopment && <span className="arc-world__count"><Stars count={1} max={1} size={13} /><bdi>{stars}/{GAME_STARS_MAX}</bdi></span>}
        </span>
      </span>
    </Link>
  );
}

/* A place still to come: its name and "Coming soon". Not a link: there is nothing to open yet. */
function SoonSpot({ site, style, onShow, onHide }) {
  const { t } = useLanguage();
  return (
    <div className="arc-world__spot arc-world__spot--soon" data-site={site.id} style={style} onMouseEnter={onShow} onMouseLeave={onHide}>
      <span className="arc-world__sign" data-soon="true">
        <span className="arc-world__soon"><ArcadeIcon name="lock" size={9} className="arc-world__lock" />{t('قريبًا', 'Coming soon')}</span>
        <span className="arc-world__name">{t(site.name)}</span>
        <span className="sr-only">{t(site.summary)}</span>
      </span>
    </div>
  );
}

export default function ArcadeWorld() {
  const { t, language } = useLanguage();
  const { record } = useArcade();
  const reduceMotion = useReducedMotion();
  // Only games the website lists get a building and a link (Private Preview, revision 5). Stars and totals are
  // unchanged (D-F). Until the list loads, or if it cannot, no game is shown (D-D).
  const { isListed } = useFeatureVisibility();
  const listedHere = (id) => !ARCADE_GAMES.some((game) => game.id === id) || isListed(id);
  const total = getTotalStars(record);
  const starsByGame = Object.fromEntries(ARCADE_GAMES.map((game) => [game.id, getGameStars(record, game.id)]));
  // Choosing a building: the view moves into it for a moment, then the game's page opens (at once with reduced motion).
  const navigate = useNavigate();
  const [entering, setEntering] = useState(null);
  const enterTimer = useRef(0);
  useEffect(() => () => clearTimeout(enterTimer.current), []);
  const enter = (gameId) => {
    if (reduceMotion) return false;
    if (!entering) { setEntering(gameId); enterTimer.current = setTimeout(() => navigate(`/arcade/${gameId}`), ENTER_MS); }
    return true;
  };
  const frameRef = useRef(null);
  const stageRef = useRef(null);
  const probeRef = useRef(null);
  // Bumped when something outside the viewport size changes the layout: fonts loading, the text size.
  const [generation, setGeneration] = useState(0);
  const [plan, setPlan] = useState(() => startPlan(readViewport(), language, 0));
  const [, setTick] = useState(0);
  const [shown, setShown] = useState(null); // the game the bubble describes (hover or focus)

  // Re-fit only for real layout changes: window size or orientation (and page zoom, which resizes the
  // viewport), fonts loading, and the browser's text size (a 1 rem probe changes size).
  useEffect(() => {
    let frame = 0;
    const later = (fn) => { cancelAnimationFrame(frame); frame = requestAnimationFrame(fn); };
    const onResize = () => later(() => setTick((n) => n + 1));
    const refit = () => later(() => setGeneration((n) => n + 1));
    window.addEventListener('resize', onResize);
    document.fonts?.ready.then(refit).catch(() => {});
    document.fonts?.addEventListener?.('loadingdone', refit);
    let probeSize = null;
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(([entry]) => {
      const size = Math.round(entry.contentRect.width * 100);
      if (probeSize !== null && size !== probeSize) refit();
      probeSize = size;
    }) : null;
    if (observer && probeRef.current) observer.observe(probeRef.current);
    return () => {
      window.removeEventListener('resize', onResize); document.fonts?.removeEventListener?.('loadingdone', refit);
      observer?.disconnect(); cancelAnimationFrame(frame);
    };
  }, []);

  // Fit the world to the real page; each correction re-renders before paint (see the header comment).
  // A settled plan is left alone: renders caused by hover, focus or progress updates do not measure anything.
  useLayoutEffect(() => {
    const stage = stageRef.current; const frame = frameRef.current;
    if (!stage || !frame) return;
    const vp = readViewport();
    const key = keyOf(vp, language, generation);
    if (plan.key !== key) { setPlan(startPlan(vp, language, generation)); return; }
    if (plan.settled) return;
    if (plan.passes >= MAX_PASSES) { setPlan((p) => ({ ...p, settled: true })); return; }
    const update = (change, step) => setPlan((p) => ({ ...p, ...change, passes: p.passes + 1, steps: step && p.steps.at(-1) !== step ? [...p.steps, step] : p.steps }));

    const top = frame.getBoundingClientRect().top + window.scrollY;
    const size = stageSize(plan.kind, { viewportWidth: vp.width, available: vp.height - top, short: plan.short, cropLimit: plan.cropLimit });
    if (Math.abs(size.width - plan.width) > 0.5 || size.crop !== plan.crop) { update(size); return; }

    const rect = (el) => el?.getBoundingClientRect();
    const hits = (a, b) => Boolean(a && b) && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const s = rect(stage); const unit = s.width / COMPOSITIONS[plan.kind].width;
    const spots = [...stage.querySelectorAll('.arc-world__spot')];
    const boxes = spots.map(rect); const signs = spots.map((a) => rect(a.querySelector('.arc-world__sign')));
    const mascot = rect(stage.querySelector('.arc-world__mascot'));
    const heading = rect(stage.querySelector('.arc-world__heading--sky'));
    const tools = rect(stage.querySelector('.arc-world__tools--float'));
    const bubble = rect(stage.querySelector('.arc-world__bubble'));

    if (heading && boxes.some((b) => hits(heading, b))) {
      const limit = cropLimitForHeading({ left: (heading.left - s.left) / unit, right: (heading.right - s.left) / unit, bottom: (heading.bottom - s.top + HEADING_GAP) / unit });
      if (limit !== null && limit < plan.crop) update({ cropLimit: limit }, `sky crop ≤ ${limit}`);
      else update({ headingAbove: true }, 'heading above the world');
      return;
    }
    // The floating controls: crop less sky so the buildings start below them (they sit at the very top,
    // so no crop at all always clears them).
    if (tools && plan.crop > 0 && boxes.some((b) => hits(tools, b))) {
      const limit = Math.max(0, cropLimitForHeading({ left: (tools.left - s.left) / unit, right: (tools.right - s.left) / unit, bottom: (tools.bottom - s.top + HEADING_GAP) / unit }) ?? 0);
      if (limit < plan.crop) { update({ cropLimit: limit }, `controls: sky crop ≤ ${limit}`); return; }
    }
    const clash = signs.some((a, i) => a.left < 0 || a.right > vp.width || hits(a, mascot)
      || signs.some((b, j) => j !== i && hits(a, b)) || boxes.some((b, j) => j !== i && hits(a, b)));
    const next = NEXT_COMPOSITION[plan.kind];
    if (clash && next) {
      update({ kind: next, short: false, headingAbove: false, cropLimit: MAX_SKY_CROP, bubble: true }, `${plan.kind}${plan.short ? ' (short)' : ''} → ${next}`);
      return;
    }
    // The bubble only repeats the links' text: leave it out rather than let it cover a building, a sign or
    // a tap area, or hang below the mascot's dock onto the path (very large text in a narrow bubble).
    const belowDock = Boolean(bubble && mascot) && bubble.bottom > mascot.bottom + mascot.width * DOCK_BELOW_MASCOT;
    if (bubble && (belowDock || [...boxes, ...signs].some((b) => hits(bubble, b)))) { update({ bubble: false }, 'bubble left out'); return; }
    setPlan((p) => ({ ...p, settled: true }));
  });

  const composition = COMPOSITIONS[plan.kind];
  const view = viewFor(plan.kind, { crop: plan.crop });
  const headingMode = isShortLandscape(plan.vw, plan.vh) ? 'hidden' : plan.kind === 'wide' && !plan.headingAbove ? 'sky' : 'page';
  const place = (box) => ({ left: pct(box.x, composition.width), top: pct(box.y - view.y, view.h), width: pct(box.w, composition.width), height: pct(box.h, view.h) });
  const mascot = mascotBox(plan.kind);
  const enterBox = entering ? hitBox(plan.kind, entering) : null;
  const enterOrigin = enterBox ? { '--enter-x': pct(enterBox.x + enterBox.w / 2, composition.width), '--enter-y': pct(enterBox.y + enterBox.h * 0.6 - view.y, view.h) } : null;
  const showBubble = plan.bubble && !plan.short;
  const places = placesFor(plan.kind).filter(({ id }) => listedHere(id));
  // Every text the bubble can show, stacked in one cell: the bubble always has the size of the longest,
  // so swapping texts on hover or focus never changes its size.
  const bubbleTexts = [
    { id: null, text: t('أهلًا بك في عالم روبوتاكتيك! اختر مبنى لتبدأ اللعب.', 'Welcome to the RoboTactic Arcade! Pick a building to play.') },
    ...places.map(({ id, game, site }) => ({ id, text: t((game ?? site).summary) })),
  ];
  const activeText = bubbleTexts.some((entry) => entry.id === shown) ? shown : null;

  return (
    <section className="arc-world" aria-labelledby="arc-hub-title" data-kind={plan.kind} data-short={plan.short} data-fit={plan.steps.join('; ') || undefined} data-settled={plan.settled}>
      <span ref={probeRef} className="arc-world__probe" aria-hidden="true" />
      {headingMode !== 'sky' && <Heading mode={headingMode} total={total} tools={headingMode === 'page' ? <WorldTools placement="page" /> : null} />}
      <div className="arc-world__frame" ref={frameRef}>
        <div className="arc-world__stage" ref={stageRef} data-kind={plan.kind} data-short={plan.short} data-entering={entering || undefined} style={{ inlineSize: `${Math.floor(plan.width)}px`, ...enterOrigin }}>
          <svg className="arc-world__art" viewBox={`0 ${view.y} ${composition.width} ${view.h}`} style={{ aspectRatio: `${composition.width} / ${view.h}` }} aria-hidden="true" focusable="false">
            <WorldDefs />
            <WorldScene kind={plan.kind} composition={composition} mascot={mascot} stars={starsByGame} shown={listedHere} />
          </svg>
          <div className="arc-world__ui">
            {headingMode === 'sky' && <Heading mode="sky" total={total} />}
            {headingMode !== 'page' && <WorldTools placement="float" stars={headingMode === 'hidden' ? total : undefined} />}
            {showBubble && (
              <p className="arc-world__bubble" data-tail={composition.bubble.tail} aria-hidden="true" style={{ left: pct(composition.bubble.x, composition.width), top: pct(composition.bubble.y - view.y, view.h), maxInlineSize: `${composition.bubble.max * 100}%` }}>
                {bubbleTexts.map((entry) => (
                  <span key={entry.id ?? 'welcome'} className="arc-world__bubble-text" data-active={entry.id === activeText || undefined}>{entry.text}</span>
                ))}
              </p>
            )}
            <div className="arc-world__mascot" style={place(mascot)}>
              <Mascot greet={!reduceMotion} label={t('روبوت روبوتاكتيك، مرشدك في الألعاب', 'The RoboTactic robot, your Arcade guide')} />
            </div>
            {LeagueBeacon && LEAGUE_BUILD_ENABLED && <Suspense fallback={null}><LeagueBeacon kind={plan.kind} composition={composition} view={view} /></Suspense>}
            <ul className="arc-world__list" aria-label={t('الألعاب', 'Games')}>
              {places.map(({ id, game, site }) => {
                const anchor = signAnchor(id);
                const style = { ...place(hitBox(plan.kind, id)), '--sign-x': `${anchor.x * 100}%`, '--sign-y': `${anchor.y * 100}%` };
                const onShow = () => setShown(id); const onHide = () => setShown((current) => (current === id ? null : current));
                return (
                  <li key={id}>
                    {game
                      ? <BuildingLink game={game} record={record} style={style} onShow={onShow} onHide={onHide} onEnter={enter} />
                      : <SoonSpot site={site} style={style} onShow={onShow} onHide={onHide} />}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
