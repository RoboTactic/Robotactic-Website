import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import { KitDefinitions } from './FactoryArt';
import FactoryScene from './FactoryScene';
import { EmptyDock, FactoryPauseDialog, FactoryResultsDialog, OrderCard, PartDock } from './FactoryParts';
import { useStepTimer } from './useStepTimer';
import { createAutoMoveTimer, pendingAutoMove } from './traineeBelt';
import { SPEECH_MS, reactionFor, speaksOn } from './mascotSpeech';
import { dockSlot, isShortScreen, layoutFor, robotIdentity, sceneLayout } from './sceneGeometry';
import {
  FACTORY_LEVELS, FACTORY_PARTS, FACTORY_STATIONS, TRAINEE_MOVE_MS, createFactoryGame, factoryReducer, robotAt, robotsOnBelt, starsFor, stepDuration, upcoming,
} from './rules';
import { ARCADE_LEVELS } from '../../data/games';
import { getLevelStates } from '../../domain/progress';
import { createRng, randomSeed } from '../../services/rng';
import { useArcade, useReducedMotion } from '../../state/useArcade';
import { useArcadeShell, useArcadeSound, useDocumentHidden } from '../../hooks/useGameHooks';
import { useLanguage } from '../../../services/api/publicContentLanguage';

const GAME_ID = 'robo-factory';
/* The opening tip goes to the status region shortly after the screen appears, so screen readers
   announce it (text that is there from the first moment usually isn't read out). */
const INTRO_ANNOUNCE_MS = 500;
/* How long the mascot's face shows its reaction after a robot ships. */
const REACTION_FACE_MS = 650;

const partName = (station, option, t) => t(FACTORY_PARTS[station].options[option]);
const stationName = (station, t) => t(FACTORY_PARTS[station].name);

/* What the screen reader hears after each event (the status region). */
function describe({ state, level, started, paused, t }) {
  if (paused) return t('الخط متوقف. الحزام لا يتحرك الآن.', 'Paused. The belt is stopped.');
  if (state.phase === 'won') return t('انتهت الوردية بنجاح!', 'Shift complete!');
  if (state.phase === 'lost') return t('ثلاثة روبوتات خاطئة: انتهت الوردية.', 'Three wrong robots: the shift is over.');
  if (state.phase === 'failed') return t('انتهت الوردية دون العدد المطلوب من الروبوتات الصحيحة.', 'The shift ended without enough right robots.');
  const event = state.event;
  if (!event) {
    if (level.belt === 'manual') return t('ركّب القطعة التي يطلبها الطلب. يتحرك الحزام بعد تركيب القطعة الصحيحة، أو عند الضغط على «التالي».', 'Fit the part the order asks for. The belt moves on once the right part is fitted, or when you press Next.');
    return started
      ? t('بدأت الوردية! راقب المحطة المضيئة.', 'The shift has started! Watch the lit station.')
      : t('اقرأ طلب كل روبوت. عندما تضيء المحطة اضغط القطعة المطابقة. اضغط «ابدأ الوردية» عندما تكون جاهزًا.', 'Read each robot’s order. When a station lights up, tap the matching part. Press Start shift when you’re ready.');
  }
  if (event.type === 'empty') return t(`لا يوجد روبوت عند محطة ${stationName(event.station, t)} الآن.`, `No robot at the ${stationName(event.station, t)} station right now.`);
  if (event.type === 'fit') {
    const what = `${stationName(event.station, t)}: ${partName(event.station, event.option, t)}`;
    return event.matches
      ? t(`${what}، مطابق للطلب.`, `${what}, matches the order.`)
      : t(`${what} لا يطابق الطلب. بدّله ما دام الروبوت هنا.`, `${what} doesn’t match the order. Swap it while the robot is here.`);
  }
  if (event.type === 'advance') {
    const lines = event.shipped.map(({ robotId, correct, points }) => (correct
      ? t(`شُحن الروبوت ${robotId + 1} صحيحًا! +${points}`, `Robot ${robotId + 1} shipped, correct! +${points}`)
      : t(`شُحن الروبوت ${robotId + 1} خطأً.`, `Robot ${robotId + 1} shipped wrong.`)));
    if (state.streak >= 3 && event.shipped.some((s) => s.correct)) lines.push(t(`سلسلة ${state.streak}: النقاط ×1.5`, `Streak of ${state.streak}: points ×1.5`));
    for (const robot of robotsOnBelt(state).sort((a, b) => b.pos - a.pos)) {
      const station = FACTORY_STATIONS[robot.pos];
      lines.push(t(`محطة ${stationName(station, t)}: الروبوت ${robot.id + 1} يحتاج ${partName(station, robot.order[station], t)}.`, `${stationName(station, t)} station: robot ${robot.id + 1} needs ${partName(station, robot.order[station], t)}.`));
    }
    return lines.join(' ');
  }
  return '';
}

/* Small pictures for the score and shipped counts (their names stay readable to screen readers). */
const StatIcon = ({ kind }) => (
  <svg className="rf-hud__icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
    {kind === 'score'
      ? <path d="M10 2.6l2.2 4.6 5 .6-3.7 3.4 1 5-4.5-2.5-4.5 2.5 1-5L2.8 7.8l5-.6z" />
      : <path d="M3 6.5 10 3l7 3.5v7L10 17l-7-3.5zM3 6.5 10 10l7-3.5M10 10v7" fill="none" strokeWidth="1.8" strokeLinejoin="round" />}
  </svg>
);

/*
  One Robo Factory shift (approved visual redesign). The scene (FactoryScene) is a picture that
  scales as a whole to the screen; the part docks are ordinary buttons below it that never shrink
  below 48 px. While a shift screen is open the site header is hidden and the screen fits the
  viewport height, so nothing scrolls during play. Screens under 600 px tall use Slim bars (the top
  bar and each dock in one row, the scene without its empty margins); a phone held in landscape
  always gets the wave path. The belt clock (useStepTimer) and Trainee's
  automatic move (traineeBelt.js) are the game's timers; both stop on pause, on a hidden tab, while
  settings are open, on restart (the parent remounts this screen) and when the visitor leaves.
*/
export default function FactoryGame({ levelId, onRestart }) {
  const { t, dir } = useLanguage();
  const navigate = useNavigate();
  const { record, persistent, actions } = useArcade();
  const reduceMotion = useReducedMotion();
  const { settingsOpen, openSettings } = useArcadeShell();
  const hidden = useDocumentHidden();
  const playCue = useArcadeSound();

  const level = FACTORY_LEVELS[levelId];
  const levelInfo = ARCADE_LEVELS.find((item) => item.id === levelId);
  const slowBelt = record.settings.slowBelt;
  const best = getLevelStates(record, GAME_ID).find((item) => item.id === levelId).best.score;

  const [state, dispatch] = useReducer(factoryReducer, levelId, (id) => createFactoryGame(id, createRng(randomSeed())));
  const [started, setStarted] = useState(level.belt === 'manual');
  const [pauseMode, setPauseMode] = useState(null);
  const [outcome, setOutcome] = useState(null);
  const [resultsOpen, setResultsOpen] = useState(false);
  const recorded = useRef(false);
  const slowBeltUsed = useRef(false);
  const rootRef = useRef(null);
  const sceneRef = useRef(null);
  const docksRef = useRef(null);
  const focusDockOnStart = useRef(false);

  const finished = state.phase !== 'playing';
  const paused = pauseMode !== null;
  const durationMs = stepDuration(levelId, state.step, slowBelt);
  const beltRunning = level.belt === 'auto' && started && !finished && !paused && !settingsOpen && !hidden;
  const onElapse = useCallback(() => dispatch({ type: 'advance' }), []);
  const timer = useStepTimer({ durationMs, running: beltRunning, stepKey: state.step, onElapse });

  // ── Layout: the U on portrait phones, the wave elsewhere (any screen held in landscape); Slim bars
  // on screens under 600 px tall; the screen fits the viewport height ──
  const [layoutKind, setLayoutKind] = useState(() => (typeof window === 'undefined' ? 'wave' : layoutFor(Math.min(window.innerWidth, 1200), { landscape: window.innerWidth > window.innerHeight })));
  const [narrow, setNarrow] = useState(false);
  const [short, setShort] = useState(() => (typeof window === 'undefined' ? false : isShortScreen(window.visualViewport?.height ?? window.innerHeight)));
  const layout = useMemo(() => sceneLayout(layoutKind, { rtl: dir === 'rtl', short }), [layoutKind, dir, short]);
  useLayoutEffect(() => {
    document.documentElement.classList.add('rt-arcade-playing', 'rt-factory-shift');
    window.scrollTo(0, 0);
    const root = rootRef.current;
    const fit = () => {
      if (!root) return;
      const viewport = window.visualViewport?.height ?? window.innerHeight;
      const top = root.getBoundingClientRect().top + window.scrollY;
      root.style.setProperty('--rf-avail', `${Math.max(320, Math.floor(viewport - top))}px`);
      setLayoutKind(layoutFor(root.clientWidth, { landscape: window.innerWidth > window.innerHeight }));
      setNarrow(root.clientWidth < 768);
      setShort(isShortScreen(viewport));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(root);
    window.addEventListener('resize', fit);
    window.visualViewport?.addEventListener('resize', fit);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', fit);
      window.visualViewport?.removeEventListener('resize', fit);
      document.documentElement.classList.remove('rt-arcade-playing', 'rt-factory-shift');
    };
  }, []);

  // Reduced motion: the station's time ring is not animated; it drops a quarter at a time, read
  // from the belt clock (so it stops with the belt and never runs on its own).
  const [timeLeft, setTimeLeft] = useState(1);
  const readProgress = timer.progress;
  useEffect(() => {
    if (!reduceMotion || !beltRunning) return undefined;
    const update = () => setTimeLeft(Math.ceil((1 - readProgress()) * 4) / 4);
    update();
    const tick = window.setInterval(update, 200);
    return () => window.clearInterval(tick);
  }, [reduceMotion, beltRunning, state.step, readProgress]);

  // The results say so when the slower belt was used at any point of a timed shift.
  useEffect(() => {
    if (level.belt === 'auto' && slowBelt && started && !finished) slowBeltUsed.current = true;
  }, [level.belt, slowBelt, started, finished]);

  useEffect(() => {
    if (hidden && started && !finished) setPauseMode((mode) => mode ?? 'pause');
  }, [hidden, started, finished]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented || finished || paused || settingsOpen) return;
      if (document.querySelector('dialog[open]')) return;
      event.preventDefault();
      setPauseMode('pause');
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [finished, paused, settingsOpen]);

  // After Start shift, focus goes to the first part of the robot's dock.
  useEffect(() => {
    if (!started || !focusDockOnStart.current) return;
    focusDockOnStart.current = false;
    docksRef.current?.querySelector('.rf-dock:not(.rf-dock--empty) .rf-part-button')?.focus({ preventScroll: true });
  }, [started]);

  // Trainee: the right part moves the belt on after a short wait. A wrong part, a move, pause,
  // Settings or a hidden tab stop the wait; fitting the right part again or Resume start a fresh
  // one; a tap on an empty tray leaves it running. The move names its step, so it is ignored if
  // Next has already moved the belt.
  const autoMoveTimer = useRef(null);
  if (autoMoveTimer.current === null) autoMoveTimer.current = createAutoMoveTimer();
  const pendingMove = pendingAutoMove(state, { paused, settingsOpen, hidden });
  useEffect(() => {
    autoMoveTimer.current.sync(pendingMove, (move) => dispatch({ type: 'advance', from: move.step, by: 'auto', at: performance.now() }));
  }, [pendingMove]);
  useEffect(() => () => autoMoveTimer.current.stop(), []);

  const [introAnnounced, setIntroAnnounced] = useState(false);
  useEffect(() => {
    const timeout = window.setTimeout(() => setIntroAnnounced(true), INTRO_ANNOUNCE_MS);
    return () => window.clearTimeout(timeout);
  }, []);

  // One sound per event.
  const { event, phase, seq } = state;
  useEffect(() => {
    if (!event) return;
    if (phase === 'won') playCue('win');
    else if (event.type === 'fit') playCue('flip');
    else if (event.type === 'advance' && event.shipped.length) playCue(event.shipped.every((s) => s.correct) ? 'match' : 'miss');
  }, [seq]); // eslint-disable-line react-hooks/exhaustive-deps -- once per event, not when sound is toggled

  // ── The mascot (approved): a short opening line, then quiet; after a ship it speaks only on
  // desktop Trainee and Engineer, otherwise it reacts with its face and a hop. ──
  const [speech, setSpeech] = useState(null);
  const [reaction, setReaction] = useState(null);
  useEffect(() => {
    if (!speaksOn('start', { levelId, layout: layoutKind })) return undefined;
    setSpeech({ moment: 'start', text: level.belt === 'manual' ? t('ركّب القطع التي تطلبها البطاقة!', 'Fit the parts each tag shows!') : t('اضغط «ابدأ الوردية» عندما تكون جاهزًا!', 'Press Start shift when you’re ready!') });
    const timeout = window.setTimeout(() => setSpeech((s) => (s?.moment === 'start' ? null : s)), SPEECH_MS.start);
    return () => window.clearTimeout(timeout);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- the opening line, once
  useEffect(() => {
    if (!event) return undefined;
    if (event.type !== 'advance' || !event.shipped.length || finished) { setSpeech(null); return undefined; }
    const kind = reactionFor(event.shipped);
    setReaction({ key: seq, kind });
    const faceTimeout = window.setTimeout(() => setReaction((r) => (r?.key === seq ? { ...r, done: true } : r)), REACTION_FACE_MS);
    if (!speaksOn('ship', { levelId, layout: layoutKind })) { setSpeech(null); return () => window.clearTimeout(faceTimeout); }
    const lines = event.shipped.map(({ robotId, correct, points }) => (correct
      ? t(`شُحن الروبوت ${robotId + 1}! +${points}`, `Robot ${robotId + 1} shipped! +${points}`)
      : t(`شُحن الروبوت ${robotId + 1} خطأً.`, `Robot ${robotId + 1} shipped wrong.`)));
    setSpeech({ moment: 'ship', text: lines.join(' ') });
    const speechTimeout = window.setTimeout(() => setSpeech((s) => (s?.moment === 'ship' ? null : s)), SPEECH_MS.ship);
    return () => { window.clearTimeout(faceTimeout); window.clearTimeout(speechTimeout); };
  }, [seq]); // eslint-disable-line react-hooks/exhaustive-deps -- once per event
  useEffect(() => { if (started && level.belt === 'auto') setSpeech((s) => (s?.moment === 'start' ? null : s)); }, [started, level.belt]);
  const face = paused ? 'off' : reaction && !reaction.done ? reaction.kind : 'calm';

  // The end of the shift: save a passed shift once, then show the results.
  useEffect(() => {
    if (!finished || recorded.current) return undefined;
    recorded.current = true;
    const stars = state.phase === 'lost' ? 0 : starsFor(levelId, state.right);
    const total = level.robots;
    const result = {
      stars, phase: state.phase, score: state.score, right: state.right, total,
      accuracy: Math.round((state.right / total) * 100), bestStreak: state.bestStreak, slowBelt: slowBeltUsed.current,
    };
    const summary = stars > 0 ? actions.recordLevelResult(GAME_ID, levelId, { stars, bests: { score: Math.max(1, state.score) } }) : null;
    setOutcome({ result, summary });
    const delay = window.setTimeout(() => setResultsOpen(true), reduceMotion ? 250 : 900);
    return () => window.clearTimeout(delay);
  }, [finished]); // eslint-disable-line react-hooks/exhaustive-deps -- once, when the shift ends (the ref guards repeats)

  const startShift = () => { focusDockOnStart.current = true; setStarted(true); };
  const fitPart = (station, option) => {
    if (finished || paused) return;
    if (!started && robotAt(state, station)) setStarted(true); // fitting the first part also starts the belt
    dispatch({ type: 'fit', station, option, progress: level.belt === 'auto' ? timer.progress() : 0 });
  };
  // Next names the step on screen; a press during the robot's slide or after the belt has already
  // moved for this step changes nothing (see factoryReducer).
  const pressNext = () => { if (!paused && !finished) dispatch({ type: 'advance', from: state.step, by: 'next', at: performance.now() }); };
  const leave = () => navigate(`/arcade/${GAME_ID}`);
  const inProgress = !finished && (state.step > 0 || state.event !== null || (level.belt === 'auto' && started));
  const requestLeave = () => (inProgress ? setPauseMode('leave') : leave());

  const lastShip = state.event?.type === 'advance' ? state.event.shipped : [];
  const message = describe({ state, level, started, paused, t });
  const wrongShip = lastShip.some((s) => !s.correct);
  const onBelt = robotsOnBelt(state);
  const nextOrders = upcoming(state).slice(0, 2);
  const shipped = state.robots.filter((robot) => robot.shipped).length;
  const chancesLeft = level.wrongLimit === null ? null : Math.max(0, level.wrongLimit - state.wrong);
  const moveMs = level.belt === 'auto' ? Math.min(600, Math.round(durationMs * 0.3)) : TRAINEE_MOVE_MS;
  const gateResult = lastShip.length ? (wrongShip ? 'wrong' : 'ok') : undefined;
  const expert = level.spacing < FACTORY_STATIONS.length;
  // Expert on phones, other narrow screens and every short screen (landscape phones too): picture-only
  // 48 px part buttons, so two docks fit; the part names stay for screen readers.
  const compact = expert && (layoutKind === 'u' || narrow || short);

  // ── Part docks: one on Trainee and Engineer; two on Expert (first and second half of the path) ──
  const slots = expert ? [0, 1] : [0];
  const robotInSlot = (slot) => (expert ? onBelt.find((robot) => dockSlot(robot.pos) === slot) : onBelt[0]) ?? null;
  const laneLabel = (slot) => (layoutKind === 'u' && expert ? (slot === 0 ? t('المسار العلوي', 'Top lane') : t('المسار السفلي', 'Bottom lane')) : null);
  // Desktop: each dock points up at its robot's arch (measured from the scaled scene).
  const [pointers, setPointers] = useState({});
  const pointerKey = slots.map((slot) => robotInSlot(slot)?.pos ?? '-').join(',');
  useLayoutEffect(() => {
    const measure = () => {
      const svg = sceneRef.current?.querySelector('svg');
      const ctm = svg?.getScreenCTM();
      const next = {};
      if (layout.beams && ctm) {
        docksRef.current?.querySelectorAll('.rf-docks__slot').forEach((slotElement) => {
          const robot = robotInSlot(Number(slotElement.dataset.slot));
          const dock = slotElement.querySelector('.rf-dock');
          if (!robot || !dock) return;
          const [x, y] = layout.nodes[robot.pos];
          const clientX = new DOMPoint(x, y).matrixTransform(ctm).x;
          const box = dock.getBoundingClientRect();
          const offset = dir === 'rtl' ? box.right - clientX : clientX - box.left;
          next[slotElement.dataset.slot] = Math.round(Math.min(Math.max(offset, 28), box.width - 28));
        });
      }
      setPointers((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (sceneRef.current) observer.observe(sceneRef.current);
    return () => observer.disconnect();
  }, [pointerKey, layout, dir]); // eslint-disable-line react-hooks/exhaustive-deps -- re-measured when a robot changes station or the layout changes

  const startButton = (
    <ArcadeButton variant="primary" icon="play" className="rf-start" onClick={startShift}>{t('ابدأ الوردية', 'Start shift')}</ArcadeButton>
  );
  const dockEnd = (slot) => {
    if (slot !== 0 || expert) return null;
    if (level.belt === 'manual') {
      return (
        <div className="rf-dock__end">
          <ArcadeButton variant="primary" icon="next" iconClassName="arc-flip-rtl" className="rf-next-button" disabled={finished}
            label={t('التالي: حرّك الحزام محطة واحدة', 'Next: move the belt on one station')} onClick={pressNext}>{t('التالي', 'Next')}</ArcadeButton>
        </div>
      );
    }
    // Engineer: Start shift sits where the parts can be reached; afterwards its place stays empty, so the parts never move.
    return <div className="rf-dock__end">{!started && !finished ? startButton : null}</div>;
  };

  return (
    <div ref={rootRef} className="rf" data-level={levelId} data-belt={level.belt} data-layout={layoutKind} data-running={beltRunning} data-step={state.step} data-phase={state.phase}
      data-started={started} data-short={short} style={{ '--rf-move': `${moveMs}ms`, '--rf-step': `${durationMs ?? 0}ms` }}>
      <KitDefinitions />
      <div className="rf-hud">
        <ArcadeButton variant="quiet" icon="back" iconClassName="arc-flip-rtl" className="rf-hud__back" label={t('العودة إلى مصنع الروبوتات', 'Back to Robo Factory')} onClick={requestLeave} />
        <h1 className="rf-hud__title"><span className="rf-hud__game">{t('مصنع الروبوتات', 'Robo Factory')}</span><span className="rf-hud__level">{t(levelInfo.name)}</span></h1>
        <dl className="rf-hud__stats">
          <div><dt><StatIcon kind="score" /><span className="rf-hud__label">{t('النقاط', 'Score')}</span></dt><dd><bdi>{state.score.toLocaleString('en')}</bdi></dd></div>
          <div><dt><StatIcon kind="shipped" /><span className="rf-hud__label">{t('شُحن', 'Shipped')}</span></dt><dd><bdi>{shipped}/{level.robots}</bdi></dd></div>
          {chancesLeft !== null && (
            <div className="rf-chances"><dt><span className="rf-hud__label">{t('الفرص', 'Chances')}</span></dt>
              <dd>
                <span className="sr-only">{t(`${chancesLeft} من ${level.wrongLimit}`, `${chancesLeft} of ${level.wrongLimit}`)}</span>
                {Array.from({ length: level.wrongLimit }, (_, index) => <span key={index} className="rf-chance" data-on={index < chancesLeft} aria-hidden="true" />)}
              </dd>
            </div>
          )}
        </dl>
        <div className="rf-hud__controls">
          <ArcadeButton variant="quiet" icon={record.settings.sound ? 'soundOn' : 'soundOff'} role="switch" aria-checked={record.settings.sound} label={t('الصوت', 'Sound')} className="rf-hud__sound" onClick={() => actions.setSound(!record.settings.sound)} />
          {finished
            ? <ArcadeButton variant="quiet" icon="check" label={t('عرض النتيجة', 'Show results')} onClick={() => setResultsOpen(true)} disabled={!outcome} />
            : <ArcadeButton variant="quiet" icon="pause" label={t('إيقاف مؤقت', 'Pause')} aria-haspopup="dialog" onClick={() => setPauseMode('pause')} />}
        </div>
      </div>

      <div ref={sceneRef} className="rf-scene" style={{ '--rf-aspect': `${layout.view.width} / ${layout.view.height}` }}>
        <FactoryScene layout={layout} state={state} levelId={levelId} timed={level.belt === 'auto'} running={beltRunning} timeLeft={started ? timeLeft : 1}
          stepped={reduceMotion} durationMs={durationMs} moveMs={moveMs} reduceMotion={reduceMotion} lastShip={lastShip} gateResult={gateResult}
          face={face} reaction={reaction} speech={paused || resultsOpen ? null : speech} t={t} />
      </div>

      <div ref={docksRef} className="rf-docks" data-count={slots.length}>
        {finished ? (
          // The shift is over: no more parts to fit (shown at once, also behind the results window).
          <div className="rf__done">
            <p><ArcadeIcon name="check" size={18} /> {t('انتهت الوردية.', 'Shift over.')}</p>
            <ArcadeButton variant="secondary" disabled={!outcome} onClick={() => setResultsOpen(true)}>{t('عرض النتيجة', 'Show results')}</ArcadeButton>
          </div>
        ) : slots.map((slot) => {
          const robot = robotInSlot(slot);
          if (robot) {
            const station = FACTORY_STATIONS[robot.pos];
            return (
              <div key={slot} className="rf-docks__slot" data-slot={slot}>
                <PartDock robot={robot} station={station} options={level.trays[station]} identity={robotIdentity(levelId, robot.id)} lane={laneLabel(slot)}
                  onFit={fitPart} disabled={finished || paused} compact={compact} end={dockEnd(slot)} pointer={pointers[slot] ?? null} />
              </div>
            );
          }
          // Expert before the shift: Start shift waits in the second dock's place.
          if (expert && slot === 1 && !started && !finished) {
            return (
              <div key={slot} className="rf-docks__slot" data-slot={slot}>
                <EmptyDock compact={compact}>
                  <div className="rf-dock__start">{startButton}<p>{t('أو ركّب أول قطعة لتبدأ.', 'Or fit the first part to begin.')}</p></div>
                </EmptyDock>
              </div>
            );
          }
          return (
            <div key={slot} className="rf-docks__slot" data-slot={slot}>
              <EmptyDock compact={compact} lane={laneLabel(slot)} text={t('بانتظار الروبوت التالي', 'Waiting for the next robot')} />
            </div>
          );
        })}
      </div>

      {/* The orders, for screen readers (the scene shows them as the tag under each robot). */}
      <section className="sr-only rf-orders" aria-labelledby="rf-orders-title">
        <h2 id="rf-orders-title">{t('الطلبات', 'Orders')}</h2>
        <div className="rf-orders__current">
          {onBelt.length
            ? onBelt.slice().sort((a, b) => b.pos - a.pos).map((robot) => <OrderCard key={robot.id} robot={robot} />)
            : <p>{t('لا روبوت على الحزام.', 'No robot on the belt.')}</p>}
        </div>
        <div className="rf-orders__next">
          <h3>{t('التالي', 'Next up')}</h3>
          {nextOrders.length ? nextOrders.map((robot) => <OrderCard key={robot.id} robot={robot} size="mini" />) : <p>{t('لا طلبات أخرى.', 'No more orders.')}</p>}
        </div>
      </section>

      {/* What happens, for screen readers (the mascot's bubble is hidden from them, so nothing is read
          twice). Trainee's opening tip is announced once the screen has settled. */}
      <p className="sr-only" role="status" aria-live="polite">
        {state.event || (started && (level.belt === 'auto' || introAnnounced)) ? message : ''}
      </p>

      <FactoryPauseDialog mode={pauseMode} shipped={shipped} total={level.robots} best={best ? best.toLocaleString('en') : null}
        threeStar={t(`${level.stars.three} من ${level.robots}`, `${level.stars.three} of ${level.robots}`)}
        onResume={() => setPauseMode(null)} onRestart={onRestart} onSettings={(e) => openSettings(e.currentTarget)} onLeave={leave} />
      <FactoryResultsDialog
        open={resultsOpen}
        result={outcome?.result}
        summary={outcome?.summary}
        levelName={levelInfo.name}
        targets={level.stars}
        persistent={persistent}
        reduceMotion={reduceMotion}
        onClose={() => setResultsOpen(false)}
        onNext={() => outcome?.summary?.next && navigate(`/arcade/${GAME_ID}/${outcome.summary.next.id}`)}
        onReplay={onRestart}
        onBack={leave}
      />
    </div>
  );
}
