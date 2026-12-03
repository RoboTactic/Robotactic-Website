import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import ArcadeIcon from '../ArcadeIcon/ArcadeIcon';
import Mascot from '../Mascot/Mascot';
import Stars from '../Stars/Stars';
import { ARCADE_GAMES, ARCADE_LEVELS } from '../../data/games';
import { MAX_STARS_PER_LEVEL, MAX_TOTAL_STARS, getGameStars, getLevelStates, getTotalStars } from '../../domain/progress';
import { useArcade, useReducedMotion } from '../../state/useArcade';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import { WorldDefs, WorldScene } from './WorldArt';
import {
  COMPOSITIONS, DOCK_BELOW_MASCOT, MAX_SKY_CROP, NEXT_COMPOSITION, cropLimitForHeading, hitBox, isShortLandscape, mascotBox,
  pickComposition, signAnchor, stageSize, viewFor,
} from './worldGeometry';
import './ArcadeWorld.css';

/*
  The Arcade Hub as a small world: one path from the mascot past Robo Factory, Robo Pairs and Face Lab.
  Each building is one link (its painted shape plus its sign) to the game's existing page.
  The art is a picture (never mirrored); the heading, signs and bubble are live text in the page's
  language. The layout follows worldGeometry.js, then is fitted to the real page:
    1. size the world to the space under everything above it (site menu, Arcade bar, notices);
    2. keep the heading over the sky clear of the buildings (less sky cropped, or the heading moves above);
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
  return { key: keyOf(vp, language, generation), vw: vp.width, vh: vp.height, kind, short, fallback: false, headingAbove: false, cropLimit: MAX_SKY_CROP, bubble: true, ...size, passes: 0, steps: [], settled: false };
}

const pct = (value, total) => `${(value / total) * 100}%`;

function Heading({ mode, total }) {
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
    </div>
  );
}

function BuildingLink({ game, record, style, onShow, onHide }) {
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

export default function ArcadeWorld() {
  const { t, language } = useLanguage();
  const { record } = useArcade();
  const reduceMotion = useReducedMotion();
  const total = getTotalStars(record);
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
    const size = stageSize(plan.kind, { viewportWidth: vp.width, available: vp.height - top, short: plan.short, fallback: plan.fallback, cropLimit: plan.cropLimit });
    if (Math.abs(size.width - plan.width) > 0.5 || size.crop !== plan.crop) { update(size); return; }

    const rect = (el) => el?.getBoundingClientRect();
    const hits = (a, b) => Boolean(a && b) && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const s = rect(stage); const unit = s.width / COMPOSITIONS[plan.kind].width;
    const spots = [...stage.querySelectorAll('.arc-world__spot')];
    const boxes = spots.map(rect); const signs = spots.map((a) => rect(a.querySelector('.arc-world__sign')));
    const mascot = rect(stage.querySelector('.arc-world__mascot'));
    const heading = rect(stage.querySelector('.arc-world__heading--sky'));
    const bubble = rect(stage.querySelector('.arc-world__bubble'));

    if (heading && boxes.some((b) => hits(heading, b))) {
      const limit = cropLimitForHeading({ left: (heading.left - s.left) / unit, right: (heading.right - s.left) / unit, bottom: (heading.bottom - s.top + HEADING_GAP) / unit });
      if (limit !== null && limit < plan.crop) update({ cropLimit: limit }, `sky crop ≤ ${limit}`);
      else update({ headingAbove: true }, 'heading above the world');
      return;
    }
    const clash = signs.some((a, i) => a.left < 0 || a.right > vp.width || hits(a, mascot)
      || signs.some((b, j) => j !== i && hits(a, b)) || boxes.some((b, j) => j !== i && hits(a, b)));
    const next = NEXT_COMPOSITION[plan.kind];
    if (clash && next) {
      update({ kind: next, short: false, fallback: true, headingAbove: false, cropLimit: MAX_SKY_CROP, bubble: true }, `${plan.kind}${plan.short ? ' (short)' : ''} → ${next}`);
      return;
    }
    // The bubble only repeats the links' text: leave it out rather than let it cover a building, a sign or
    // a tap area, or hang below the mascot's dock onto the path (very large text in a narrow bubble).
    const belowDock = Boolean(bubble && mascot) && bubble.bottom > mascot.bottom + mascot.width * DOCK_BELOW_MASCOT;
    if (bubble && (belowDock || [...boxes, ...signs].some((b) => hits(bubble, b)))) { update({ bubble: false }, 'bubble left out'); return; }
    setPlan((p) => ({ ...p, settled: true }));
  });

  const composition = COMPOSITIONS[plan.kind];
  const view = viewFor(plan.kind, { short: plan.short, crop: plan.crop });
  const headingMode = isShortLandscape(plan.vw, plan.vh) ? 'hidden' : plan.kind === 'wide' && !plan.headingAbove ? 'sky' : 'page';
  const place = (box) => ({ left: pct(box.x, composition.width), top: pct(box.y - view.y, view.h), width: pct(box.w, composition.width), height: pct(box.h, view.h) });
  const mascot = mascotBox(plan.kind, plan.short);
  const showBubble = plan.bubble && !plan.short;
  // Every text the bubble can show, stacked in one cell: the bubble always has the size of the longest,
  // so swapping texts on hover or focus never changes its size.
  const bubbleTexts = [
    { id: null, text: t('أهلًا بك في عالم روبوتاكتيك! اختر مبنى لتبدأ اللعب.', 'Welcome to the RoboTactic Arcade! Pick a building to play.') },
    ...ARCADE_GAMES.map((game) => ({ id: game.id, text: t(game.summary) })),
  ];
  const activeText = bubbleTexts.some((entry) => entry.id === shown) ? shown : null;

  return (
    <section className="arc-world" aria-labelledby="arc-hub-title" data-kind={plan.kind} data-short={plan.short} data-fit={plan.steps.join('; ') || undefined} data-settled={plan.settled}>
      <span ref={probeRef} className="arc-world__probe" aria-hidden="true" />
      {headingMode !== 'sky' && <Heading mode={headingMode} total={total} />}
      <div className="arc-world__frame" ref={frameRef}>
        <div className="arc-world__stage" ref={stageRef} data-kind={plan.kind} data-short={plan.short} style={{ inlineSize: `${Math.floor(plan.width)}px` }}>
          <svg className="arc-world__art" viewBox={`0 ${view.y} ${composition.width} ${view.h}`} style={{ aspectRatio: `${composition.width} / ${view.h}` }} aria-hidden="true" focusable="false">
            <WorldDefs />
            <WorldScene kind={plan.kind} composition={composition} mascot={mascot} />
          </svg>
          <div className="arc-world__ui">
            {headingMode === 'sky' && <Heading mode="sky" total={total} />}
            {showBubble && (
              <p className="arc-world__bubble" aria-hidden="true" style={{ left: pct(composition.bubble.x, composition.width), top: pct(composition.bubble.y - view.y, view.h), maxInlineSize: `${composition.bubble.max * 100}%` }}>
                {bubbleTexts.map((entry) => (
                  <span key={entry.id ?? 'welcome'} className="arc-world__bubble-text" data-active={entry.id === activeText || undefined}>{entry.text}</span>
                ))}
              </p>
            )}
            <div className="arc-world__mascot" style={place(mascot)}>
              <Mascot greet={!reduceMotion} label={t('روبوت روبوتاكتيك، مرشدك في الألعاب', 'The RoboTactic robot, your Arcade guide')} />
            </div>
            <ul className="arc-world__list" aria-label={t('الألعاب', 'Games')}>
              {ARCADE_GAMES.map((game) => {
                const anchor = signAnchor(game.id);
                return (
                  <li key={game.id}>
                    <BuildingLink
                      game={game} record={record}
                      style={{ ...place(hitBox(plan.kind, game.id)), '--sign-x': `${anchor.x * 100}%`, '--sign-y': `${anchor.y * 100}%` }}
                      onShow={() => setShown(game.id)} onHide={() => setShown((current) => (current === game.id ? null : current))}
                    />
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
