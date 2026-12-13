import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import OrientationGate from '../../components/OrientationGate/OrientationGate';
import { useOrientationGate } from '../../hooks/useOrientationGate';
import { KitDefinitions } from './FactoryArt';
import './factory-nawaf.css';
import FactoryScene from './FactoryScene';
import { FactoryPauseDialog, FactoryResultsDialog, MachineDock, OrderTicket } from './FactoryParts';
import { useStepTimer } from './useStepTimer';
import { createAutoMoveTimer, pendingAutoMove } from './traineeBelt';
import { beltRunning as isBeltRunning, pauseModeOnVisibility } from './shiftClock';
import {
  FACTORY_LEVELS, FACTORY_PARTS, FACTORY_STATIONS, TRAINEE_MOVE_MS, beltControls, createFactoryGame, factoryReducer, isTwoValue,
  partStatus, partValues, revealOrders, robotAt, robotsOnBelt, shiftResult, stepDuration,
} from './rules';
import { usePauseSignal, useRoundState } from '../../league/useLeagueRound';
import { ARCADE_LEVELS } from '../../data/games';
import { getLevelStates } from '../../domain/progress';
import { createRng, randomSeed } from '../../services/rng';
import { useArcade, useReducedMotion } from '../../state/useArcade';
import { useArcadeShell, useArcadeSound, useDocumentHidden } from '../../hooks/useGameHooks';
import { setContentLanguage, useLanguage } from '../../../services/api/publicContentLanguage';
import { brand } from '../../../data/site';

const GAME_ID = 'robo-factory';
/* The opening tip goes to the status region shortly after the screen appears, so screen readers
   announce it (text that is there from the first moment usually isn't read out). */
const INTRO_ANNOUNCE_MS = 500;

const partName = (station, option, t) => t(FACTORY_PARTS[station].options[option]);
const stationName = (station, t) => t(FACTORY_PARTS[station].name);

/* What a robot needs at its station, in words (both presses, in order, for a two-press part). */
function needText(robot, station, t) {
  const value = robot.order[station];
  if (!isTwoValue(value)) return partName(station, value, t);
  const [first, second] = value.map((option) => partName(station, option, t));
  return station === 'face'
    ? t(`${first} للعين اليمنى ثم ${second} للعين اليسرى`, `${first} for the right eye, then ${second} for the left eye`)
    : t(`${first} للنصف الأيمن ثم ${second} للنصف الأيسر`, `${first} for the right half, then ${second} for the left half`);
}

/* The latest event in a line (shown under the orders and read out by the status region). */
function eventText(state, t) {
  const event = state.event;
  if (!event) return '';
  const robot = event.robotId === undefined ? null : state.robots[event.robotId];
  const n = robot ? robot.id + 1 : null;
  if (event.type === 'empty') {
    return event.clear
      ? t(`لا يوجد روبوت تحت آلة ${stationName(event.station, t)} الآن.`, `No robot under the ${stationName(event.station, t)} machine right now.`)
      : t(`لا يوجد روبوت تحت آلة ${stationName(event.station, t)} الآن: لم تُركَّب القطعة.`, `No robot under the ${stationName(event.station, t)} machine right now: nothing fitted.`);
  }
  if (event.type === 'fit') {
    const S = stationName(event.station, t), P = partName(event.station, event.option, t);
    const face = event.station === 'face';
    if (!event.two) {
      return event.matches
        ? t(`الروبوت ${n} · ${S}: ${P}، مطابق للطلب.`, `Robot ${n} · ${S}: ${P}, matches the order.`)
        : t(`الروبوت ${n} · ${S}: ${P} لا يطابق الطلب. بدّله ما دام الروبوت هنا.`, `Robot ${n} · ${S}: ${P} doesn’t match the order. Swap it while the robot is here.`);
    }
    const [first, second] = robot.order[event.station].map((option) => partName(event.station, option, t));
    if (event.half) {
      return face
        ? t(`الروبوت ${n} · العين اليمنى: ${P}. اضغط الآن ${second} للعين اليسرى.`, `Robot ${n} · right eye: ${P}. Now press ${second} for the left eye.`)
        : t(`الروبوت ${n} · ${S}: ${P} على النصف الأيمن. اضغط الآن ${second} للنصف الأيسر.`, `Robot ${n} · ${S}: ${P} on the right half. Now press ${second} for the left half.`);
    }
    if (event.matches) {
      return face
        ? t(`الروبوت ${n} · العين اليسرى: ${P}. الوجه مطابق للطلب.`, `Robot ${n} · left eye: ${P}. The face matches the order.`)
        : t(`الروبوت ${n} · ${S}: ${first} و${second} معًا، مطابق للطلب.`, `Robot ${n} · ${S}: ${first} and ${second} mixed, matches the order.`);
    }
    return event.press === 1
      ? t(`الروبوت ${n} · ${S}: الطلب يبدأ بـ${first}، لا ${P}. اضغط «مسح» وابدأ من جديد.`, `Robot ${n} · ${S}: the order starts with ${first}, not ${P}. Press Clear and start again.`)
      : t(`الروبوت ${n} · ${S}: لا يطابق الطلب (${first} ثم ${second}). اضغط «مسح» وابدأ من جديد.`, `Robot ${n} · ${S}: doesn’t match the order (${first}, then ${second}). Press Clear and start again.`);
  }
  if (event.type === 'full') {
    return event.station === 'face'
      ? t(`الروبوت ${n}: العينان مركّبتان بالفعل. اضغط «مسح» لتبدأ من جديد.`, `Robot ${n} already has both eyes. Press Clear to start again.`)
      : t(`الروبوت ${n}: في الطلاء لونان بالفعل. اضغط «مسح» لتبدأ من جديد.`, `Robot ${n}’s shell already has two colours. Press Clear to start again.`);
  }
  if (event.type === 'clear') {
    const S = stationName(event.station, t);
    if (!event.cleared) return t(`الروبوت ${n} · ${S}: لا شيء لمسحه.`, `Robot ${n} · ${S}: nothing to clear.`);
    const value = robot.order[event.station];
    return isTwoValue(value)
      ? t(`الروبوت ${n} · مُسح ${S}. اضغط ${partName(event.station, value[0], t)} أولًا.`, `Robot ${n} · ${S} cleared. Press ${partName(event.station, value[0], t)} first.`)
      : t(`الروبوت ${n} · مُسح ${S}.`, `Robot ${n} · ${S} cleared.`);
  }
  if (event.type === 'back') {
    const back = robotsOnBelt(state).sort((a, b) => b.pos - a.pos)[0];
    const S = stationName(FACTORY_STATIONS[back.pos], t);
    return t(`رجع الحزام محطة واحدة: الروبوت ${back.id + 1} تحت آلة ${S} من جديد، ويمكنك تغيير قطعته.`, `The belt moved back one station: robot ${back.id + 1} is under the ${S} machine again, and you can change its part.`);
  }
  if (event.type === 'noBack') return t('لا يمكن الرجوع: الروبوت عند الآلة الأولى.', 'Can’t go back: the robot is at the first machine.');
  if (event.type === 'advance') {
    const lines = event.shipped.map(({ robotId, correct, points }) => (correct
      ? t(`شُحن الروبوت ${robotId + 1} صحيحًا! +${points}`, `Robot ${robotId + 1} shipped, correct! +${points}`)
      : t(`شُحن الروبوت ${robotId + 1} خطأً.`, `Robot ${robotId + 1} shipped wrong.`)));
    if (state.streak >= 3 && event.shipped.some((s) => s.correct)) lines.push(t(`سلسلة ${state.streak}: النقاط ×1.5`, `Streak of ${state.streak}: points ×1.5`));
    return lines.join(' ');
  }
  return '';
}

/* What the screen reader hears after each event (the status region). */
function describe({ state, level, started, paused, t }) {
  if (paused) return t('الخط متوقف. الحزام لا يتحرك الآن.', 'Paused. The belt is stopped.');
  if (state.phase === 'won') return t('انتهت الوردية بنجاح!', 'Shift complete!');
  if (state.phase === 'lost') return t('ثلاثة روبوتات خاطئة: انتهت الوردية.', 'Three wrong robots: the shift is over.');
  if (state.phase === 'failed') return t('انتهت الوردية دون العدد المطلوب من الروبوتات الصحيحة.', 'The shift ended without enough right robots.');
  const event = state.event;
  if (!event) {
    if (level.belt === 'manual') return t('أزرار كل آلة تركّب قطعتها على الروبوت الذي تحتها. يتحرك الحزام بعد تركيب القطعة الصحيحة، أو عند الضغط على «التالي»؛ و«رجوع» يعيده محطة واحدة.', 'Each machine’s buttons fit its part on the robot under it. The belt moves on once the right part is fitted, or when you press Next; Back moves it back one station.');
    return started
      ? t('بدأت الوردية! راقب المحطة المضيئة.', 'The shift has started! Watch the lit station.')
      : t('اقرأ طلب كل روبوت. أزرار كل آلة تركّب قطعتها على الروبوت الذي تحتها. اضغط «ابدأ الوردية» عندما تكون جاهزًا.', 'Read each robot’s order. Each machine’s buttons fit its part on the robot under it. Press Start shift when you’re ready.');
  }
  const lines = [eventText(state, t)];
  if (event.type === 'advance' || event.type === 'back') {
    for (const robot of robotsOnBelt(state).sort((a, b) => b.pos - a.pos)) {
      const station = FACTORY_STATIONS[robot.pos];
      lines.push(t(`محطة ${stationName(station, t)}: الروبوت ${robot.id + 1} يحتاج ${needText(robot, station, t)}.`, `${stationName(station, t)} station: robot ${robot.id + 1} needs ${needText(robot, station, t)}.`));
    }
  }
  return lines.filter(Boolean).join(' ');
}

/*
  The coach line under the dock (Nawaf's coach()): for the robot nearest the gate that needs
  something, what to press now. Trainee also says when to press Next or Back (D3: Engineer and
  Expert have neither). Built from the order and the fitted parts only.
*/
function coachHint(state, manual, t) {
  const robots = robotsOnBelt(state).sort((a, b) => b.pos - a.pos);
  for (const robot of robots) {
    const n = robot.id + 1;
    if (manual) {
      const missed = FACTORY_STATIONS.findIndex((station, i) => i < robot.pos && partStatus(robot, station) !== 'ok');
      if (missed >= 0) {
        return { cue: 'back', text: t(`الروبوت ${n}: ${stationName(FACTORY_STATIONS[missed], t)} غير صحيح — اضغط «رجوع» حتى يعود للآلة ${missed + 1}.`, `Robot ${n}: its ${stationName(FACTORY_STATIONS[missed], t).toLowerCase()} isn’t right — press Back until it’s under machine ${missed + 1}.`) };
      }
    }
    const station = FACTORY_STATIONS[robot.pos];
    const status = partStatus(robot, station);
    const want = partValues(robot.order[station]);
    const two = want.length === 2 && want[0] !== want[1];
    if (status === 'ok') {
      if (manual) return { cue: 'next', text: t(`الروبوت ${n}: ${stationName(station, t)} جاهز — اضغط «التالي».`, `Robot ${n}: ${stationName(station, t).toLowerCase()} done — press Next.`) };
      continue;
    }
    if (status === 'now') {
      if (!two) return { cue: 'part', text: t(`الروبوت ${n} تحت الآلة ${robot.pos + 1}: اضغط ${partName(station, want[0], t)}.`, `Robot ${n} is under machine ${robot.pos + 1}: press ${partName(station, want[0], t)}.`) };
      return { cue: 'part', text: station === 'shell'
        ? t(`الروبوت ${n}: يريد لونين ممزوجين. اضغط ${partName(station, want[0], t)} أولًا.`, `Robot ${n} wants two mixed colours. Press ${partName(station, want[0], t)} first.`)
        : t(`الروبوت ${n}: يريد عينين مختلفتين. اضغط ${partName(station, want[0], t)} للعين اليمنى أولًا.`, `Robot ${n} wants two different eyes. Press ${partName(station, want[0], t)} for the right eye first.`) };
    }
    if (status === 'half') {
      return { cue: 'part', text: station === 'shell'
        ? t(`الروبوت ${n}: الآن اضغط ${partName(station, want[1], t)} ليمتزج مع ${partName(station, want[0], t)}.`, `Robot ${n}: now press ${partName(station, want[1], t)} to mix it with ${partName(station, want[0], t)}.`)
        : t(`الروبوت ${n}: الآن اضغط ${partName(station, want[1], t)} للعين اليسرى.`, `Robot ${n}: now press ${partName(station, want[1], t)} for the left eye.`) };
    }
    if (status === 'swap') {
      return { cue: 'part', text: two
        ? t(`الروبوت ${n}: ${stationName(station, t)} خطأ — اضغط ↺ مسح ثم أعد.`, `Robot ${n}: wrong ${stationName(station, t).toLowerCase()} — press ↺ Clear and try again.`)
        : t(`الروبوت ${n}: طلبه ${partName(station, want[0], t)} — اضغطه لتغيير القطعة.`, `Robot ${n} ordered ${partName(station, want[0], t)} — press it to swap the part.`) };
    }
  }
  return null;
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
  One Robo Factory shift (Classic / Orders) in Nawaf's Robo Factory design, ported from his v3
  (robotactic-arcade-v2/robo-factory): the header bar (logo, game, level, language, sound,
  Settings), the stat pills with Pause, then the floor — the order ticket on one side (the right in
  Arabic) and the factory scene on the other (FactoryScene: lift, four numbered machines, quality
  check, shipping, conveyor, robots with order tags) — the parts dock with the belt controls, the
  coach line and the last message. The game itself is unchanged: rules.js (factoryReducer) decides
  every fit, Clear, move, ship, score and star; this screen only draws the state and sends actions.
  The belt clock (useStepTimer) and Trainee's automatic move (traineeBelt.js) are the game's timers;
  both stop on pause, on a hidden tab, while settings are open, on restart (the parent remounts this
  screen) and when the visitor leaves. A hidden tab opens Pause, and only Resume starts the belt
  again (shiftClock.js).
*/
/*
  League (`league` set): Classic with no aids (C24: normal belt speed, every robot on the belt). The shift
  runs on this screen's clock from the orders the server revealed and starts as soon as the round opens;
  every fit and belt move is sent at once so the server stamps it (decision 8), and pauses are sent too.
  Nothing is saved here: the result is the server's.
*/
const factoryLeague = {
  initLeague: (opening) => createFactoryGame(opening.levelId, null, { orders: [], revealed: true, oneRobot: false }),
  merge: (state, reveal) => (reveal.orders ? revealOrders(state, reveal.orders) : state),
  flushNow: () => true,
};

export default function FactoryGame({ levelId, onRestart, league = null }) {
  const { t, en } = useLanguage();
  const navigate = useNavigate();
  const { record, persistent, actions } = useArcade();
  const reduceMotion = useReducedMotion();
  const { settingsOpen, openSettings } = useArcadeShell();
  const hidden = useDocumentHidden();
  const playCue = useArcadeSound();

  const level = FACTORY_LEVELS[levelId];
  const controls = beltControls(levelId);
  const levelInfo = ARCADE_LEVELS.find((item) => item.id === levelId);
  const slowBelt = league ? false : record.settings.slowBelt;
  const best = getLevelStates(record, GAME_ID).find((item) => item.id === levelId).best.score;

  // One robot at a time is read when the shift starts and kept for the whole shift (a change in
  // Settings applies from the next shift).
  const { state, dispatch } = useRoundState({ league, mode: 'streamed', reducer: factoryReducer,
    initPractice: () => createFactoryGame(levelId, createRng(randomSeed()), { oneRobot: record.settings.oneRobot }), ...factoryLeague });
  const [started, setStarted] = useState(level.belt === 'manual' || Boolean(league));
  const [pauseMode, setPauseMode] = useState(null);
  const [outcome, setOutcome] = useState(null);
  const [resultsOpen, setResultsOpen] = useState(false);
  const recorded = useRef(false);
  const slowBeltUsed = useRef(false);
  const rootRef = useRef(null);
  const dockRef = useRef(null);
  const focusDockOnStart = useRef(false);

  const finished = state.phase !== 'playing';
  const paused = pauseMode !== null;
  // Rotate screen (D13): a phone held in portrait freezes the belt like a hidden tab; back in
  // landscape during a shift, Pause opens with Resume focused (D13b).
  const roundUnderway = !finished && (state.step > 0 || state.event !== null || (level.belt === 'auto' && started));
  const gate = useOrientationGate({ enabled: !finished, inProgress: roundUnderway, onReturn: () => setPauseMode('pause') });
  const durationMs = stepDuration(levelId, state.step, slowBelt, { oneRobot: state.oneRobot });
  const beltRunning = isBeltRunning({ belt: level.belt, started, finished, paused, settingsOpen, hidden: hidden || gate.active });
  const onElapse = useCallback(() => dispatch({ type: 'advance' }), [dispatch]);
  usePauseSignal(league, dispatch, paused || settingsOpen || hidden || gate.active, started && !finished);
  const timer = useStepTimer({ durationMs, running: beltRunning, stepKey: state.step, onElapse });

  // While a shift is open the site header is hidden (the game has its own bar) and the page starts at the top.
  useLayoutEffect(() => {
    document.documentElement.classList.add('rt-arcade-playing', 'rt-factory-shift');
    window.scrollTo(0, 0);
    return () => document.documentElement.classList.remove('rt-arcade-playing', 'rt-factory-shift');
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

  // A hidden tab opens Pause; it stays open when the tab is visible again (D26: only Resume restarts the belt).
  useEffect(() => {
    setPauseMode((mode) => pauseModeOnVisibility(mode, { hidden, started, finished }));
  }, [hidden, started, finished]);

  // Escape opens Pause during play (an open window handles its own Escape: Settings returns to Pause).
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

  // After Start shift, focus goes to the first part in the Dock.
  useEffect(() => {
    if (!started || !focusDockOnStart.current) return;
    focusDockOnStart.current = false;
    dockRef.current?.querySelector('.grp.live .opt')?.focus({ preventScroll: true });
  }, [started]);

  // Trainee: the right part moves the belt on after a short wait. A wrong part, Clear, a move,
  // pause, Settings or a hidden tab stop the wait; fitting the right part again or Resume start a
  // fresh one; a tap on a tray with no robot under it leaves it running. The move names its step,
  // so it is ignored if Next or Back has already moved the belt.
  const autoMoveTimer = useRef(null);
  if (autoMoveTimer.current === null) autoMoveTimer.current = createAutoMoveTimer();
  const pendingMove = pendingAutoMove(state, { paused, settingsOpen, hidden: hidden || gate.active });
  useEffect(() => {
    autoMoveTimer.current.sync(pendingMove, (move) => dispatch({ type: 'advance', from: move.step, by: 'auto', at: performance.now() }));
  }, [pendingMove]);
  useEffect(() => () => autoMoveTimer.current.stop(), []);

  const [introAnnounced, setIntroAnnounced] = useState(false);
  useEffect(() => {
    const timeout = window.setTimeout(() => setIntroAnnounced(true), INTRO_ANNOUNCE_MS);
    return () => window.clearTimeout(timeout);
  }, []);

  // One sound per event (sound is off unless the visitor turns it on).
  const { event, phase, seq } = state;
  useEffect(() => {
    if (!event) return;
    if (phase === 'won') playCue('win');
    else if (event.type === 'fit' || (event.type === 'clear' && event.cleared)) playCue('flip');
    else if (event.type === 'advance' && event.shipped.length) playCue(event.shipped.every((s) => s.correct) ? 'match' : 'miss');
  }, [seq]); // eslint-disable-line react-hooks/exhaustive-deps -- once per event, not when sound is toggled

  // The end of the shift: save a passed shift once, then show the results. Stars, score and the
  // personal best are the same with One robot at a time on or off; the results only note it (D4).
  useEffect(() => {
    if (!finished || recorded.current || league) return undefined; // League: the server's result, shown by the League screen
    recorded.current = true;
    const result = shiftResult(state, { slowBelt: slowBeltUsed.current });
    const summary = result.stars > 0 ? actions.recordLevelResult(GAME_ID, levelId, { stars: result.stars, bests: { score: Math.max(1, state.score) } }) : null;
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
  const clearPart = (station) => { if (!finished && !paused) dispatch({ type: 'clear', station }); };
  // Next and Back name the step on screen; a press during the robot's slide or after the belt has
  // already moved for this step changes nothing (see factoryReducer). Trainee only (D3).
  const pressNext = () => { if (!paused && !finished) dispatch({ type: 'advance', from: state.step, by: 'next', at: performance.now() }); };
  const pressBack = () => { if (!paused && !finished) dispatch({ type: 'back', from: state.step, at: performance.now() }); };
  const leave = () => navigate(`/arcade/${GAME_ID}`);
  const inProgress = !finished && (state.step > 0 || state.event !== null || (level.belt === 'auto' && started));
  const requestLeave = () => (inProgress ? setPauseMode('leave') : leave());

  const message = describe({ state, level, started, paused, t });
  const shipped = state.robots.filter((robot) => robot.shipped).length;
  const chancesLeft = level.wrongLimit === null ? null : Math.max(0, level.wrongLimit - state.wrong);
  const moveMs = level.belt === 'auto' ? Math.min(600, Math.round(durationMs * 0.3)) : TRAINEE_MOVE_MS;
  const settingNote = !league && record.settings.oneRobot !== state.oneRobot
    ? t('يسري تغيير «روبوت واحد في كل مرة» من الوردية التالية؛ هذه الوردية تبقى كما بدأت.', 'Your One robot at a time change applies from the next shift; this shift stays as it started.')
    : null;
  const coach = finished || paused ? null : coachHint(state, level.belt === 'manual', t);
  const lastMessage = finished ? '' : eventText(state, t) || (started || level.belt === 'manual'
    ? t('اضغط زر الآلة لتركيب قطعتها على الروبوت الذي تحتها.', 'Press a machine’s button to fit its part on the robot under it.')
    : t('الحزام يتوقف عند كل آلة لحظة: اضغط زر الآلة قبل أن يتحرك. اضغط «ابدأ الوردية» عندما تكون جاهزًا.', 'The belt stops at each machine for a moment: press its button before it moves on. Press Start shift when you’re ready.'));
  const toggleLanguage = () => setContentLanguage(en ? 'ar' : 'en');

  return (
    <div ref={rootRef} className="rfn" data-level={levelId} data-belt={level.belt} data-running={beltRunning} data-step={state.step}
      data-phase={state.phase} data-started={started} data-one-robot={state.oneRobot || undefined}
      style={{ '--rfn-move': `${moveMs}ms` }}>
      <KitDefinitions />
      <header className="bar">
        <div className="bar-l">
          <ArcadeButton variant="quiet" icon="back" iconClassName="arc-flip-rtl" className="bar-back" label={t('العودة إلى مصنع الروبوتات', 'Back to Robo Factory')} onClick={requestLeave} />
          <span className="brand"><img src={brand.logoMark} alt="" width="34" height="32" /><h1>{t('مصنع الروبوتات', 'Robo Factory')}</h1></span>
          <span className="chip" data-short={t(levelInfo.name)}>{t(levelInfo.name)} · {t('الطلبات', 'Orders')}</span>
        </div>
        <div className="bar-r">
          <button type="button" className="btn ghost" onClick={toggleLanguage} lang={en ? 'ar' : 'en'}>{en ? 'العربية' : 'English'}</button>
          <button type="button" className="btn ghost ico" role="switch" aria-checked={record.settings.sound} onClick={() => actions.setSound(!record.settings.sound)}>
            <ArcadeIcon name={record.settings.sound ? 'soundOn' : 'soundOff'} className="ic" />
            <span className="lbl">{record.settings.sound ? t('الصوت: يعمل', 'Sound: on') : t('الصوت: مغلق', 'Sound: off')}</span>
          </button>
          <button type="button" className="btn ghost ico" aria-haspopup="dialog" onClick={(e) => openSettings(e.currentTarget)}>
            <ArcadeIcon name="settings" className="ic" /><span className="lbl">{t('الإعدادات', 'Settings')}</span>
          </button>
        </div>
      </header>

      <div className="game">
        <div className="hud">
          <dl className="hud-l">
            <div className="stat"><dt>{t('النقاط', 'Score')}</dt><dd><bdi>{state.score.toLocaleString('en')}</bdi></dd></div>
            <div className="stat"><dt>{t('شُحن', 'Shipped')}</dt><dd><bdi>{shipped}/{level.robots}</bdi></dd></div>
            {chancesLeft !== null && (
              <div className="stat"><dt>{t('الفرص', 'Chances')}</dt>
                <dd className="hearts"><span className="sr-only">{t(`${chancesLeft} من ${level.wrongLimit}`, `${chancesLeft} of ${level.wrongLimit}`)}</span>
                  <span aria-hidden="true">{'♥'.repeat(chancesLeft)}<span className="off">{'♥'.repeat(level.wrongLimit - chancesLeft)}</span></span></dd>
              </div>
            )}
            <div className="stat"><dt>{t('السلسلة', 'Streak')}</dt><dd><bdi>{state.streak}</bdi></dd></div>
          </dl>
          <div className="hud-r">
            {finished
              ? <button type="button" className="btn ghost ico" onClick={() => setResultsOpen(true)} disabled={!outcome}><ArcadeIcon name="check" className="ic" /><span className="lbl">{t('عرض النتيجة', 'Show results')}</span></button>
              : <button type="button" className="btn ghost ico" aria-haspopup="dialog" onClick={() => setPauseMode('pause')}><span aria-hidden="true">❚❚</span> <span className="lbl">{t('إيقاف', 'Pause')}</span></button>}
          </div>
        </div>

        <div className="floor">
          <OrderTicket state={state} t={t} />
          <FactoryScene state={state} level={level} timed={level.belt === 'auto'} running={beltRunning} durationMs={durationMs}
            stepped={reduceMotion} timeLeft={started ? timeLeft : 1} reduceMotion={reduceMotion} t={t} />
        </div>

        <div ref={dockRef}>
          <MachineDock level={level} state={state} controls={controls} started={started} finished={finished} disabled={finished || paused}
            onFit={fitPart} onClear={clearPart} onNext={pressNext} onBack={pressBack} onStart={startShift}
            onResults={() => setResultsOpen(true)} canShowResults={Boolean(outcome)} t={t} en={en} />
        </div>
        <div className="lines">
          <p className={`hint${coach ? ` ${coach.cue}` : ''}`} aria-hidden="true">{coach?.text ?? ''}</p>
          <p className="msg" aria-hidden="true">{lastMessage}</p>
        </div>
      </div>

      {/* What happens, for screen readers (the mascot's bubble and the hint line are hidden from them,
          so nothing is read twice). Trainee's opening tip is announced once the screen has settled. */}
      <p className="sr-only" role="status" aria-live="polite">
        {state.event || (started && (level.belt === 'auto' || introAnnounced)) ? message : ''}
      </p>

      <OrientationGate active={gate.active} mission={`${t('مصنع الروبوتات', 'Robo Factory')} · ${t(levelInfo.name)}`} onPlayInPortrait={gate.playInPortrait} />
      <FactoryPauseDialog mode={pauseMode} shipped={shipped} total={level.robots} best={best ? best.toLocaleString('en') : null}
        threeStar={t(`${level.stars.three} من ${level.robots}`, `${level.stars.three} of ${level.robots}`)} note={settingNote}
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
