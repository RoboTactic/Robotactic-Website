import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import CheckHistory from './CheckHistory';
import PartRow, { NOTE_TEXT } from './PartRow';
import { FaceLabRobot, KitDefinitions, Pedestal, Scanner } from './FaceLabArt';
import { FaceLabCoach, FaceLabPauseDialog, FaceLabResultsDialog } from './FaceLabParts';
import { CHECKS_AFTER_PREPOSITION, PARTS_COUNT, plural } from './facelabText';
import {
  FACELAB_LEVELS, FACELAB_PARTS, MAX_CHECKS, alreadyChecked, createFaceLabRound, faceLabReducer, indexesToRobot, robotToIndexes,
  starTargets, starsForChecks,
} from './rules';
import { cycleNote, noteOf, sanitizeNotes } from './notes';
import { ARCADE_LEVELS } from '../../data/games';
import { MAX_BEST_VALUE, getLevelStates } from '../../domain/progress';
import { FaceLabApiError, checkRobot, createRound, resumeRound } from '../../services/faceLabApi';
import { clearFaceLabRound, readFaceLabRound, saveFaceLabRound } from '../../services/faceLabSession';
import { formatDuration } from '../../services/stopwatch';
import { useArcade, useReducedMotion } from '../../state/useArcade';
import { useArcadeMusic, useArcadeShell, useArcadeSound, useDocumentHidden, useStopwatch } from '../../hooks/useGameHooks';
import { useOrientationGate } from '../../hooks/useOrientationGate';
import OrientationGate from '../../components/OrientationGate/OrientationGate';
import { useLanguage } from '../../../services/api/publicContentLanguage';

const GAME_ID = 'face-lab';

/* What the player reads when the server scanner can't help (never any detail from the server). */
const PROBLEM_TEXT = Object.freeze({
  offline: ['يحتاج مختبر الوجوه إلى اتصال بالإنترنت لفحص الروبوتات. تحقّق من اتصالك ثم حاول مجددًا.', 'Face Lab needs an internet connection to check robots. Check your connection and try again.'],
  unavailable: ['الماسح غير متاح الآن. حاول مجددًا بعد قليل.', 'The scanner is unavailable right now. Try again in a moment.'],
  rate_limited: ['فحوص كثيرة في وقت قصير. انتظر دقيقة ثم حاول مجددًا.', 'Too many checks in a short time. Wait a minute, then try again.'],
  expired: ['انتهت صلاحية هذه الجولة. ابدأ بروبوت جديد.', 'This round has expired. Start a new robot.'],
  limit: [`استُخدمت كل الفحوص (${MAX_CHECKS}) في هذه الجولة. ابدأ بروبوت جديد لتحاول مجددًا.`, `This round used all ${MAX_CHECKS} checks. Start a new robot to try again.`],
});
const problemOf = (code) => (code === 'offline' || code === 'rate_limited' ? code
  : code === 'round_expired' || code === 'round_not_found' ? 'expired' : 'unavailable');
const CONFLICT_CODES = ['check_conflict', 'out_of_order', 'repeat_robot', 'round_solved', 'check_limit'];

const loadReducer = (state, action) => (action.type === 'load' ? action.state : state && faceLabReducer(state, action));

/*
  Opens this level's round: the unfinished round saved in this tab (same roundId, within its two
  hours) or a new one from the server. → { roundId, state, elapsedMs, notes }
*/
async function openRound(levelId) {
  const level = FACELAB_LEVELS[levelId];
  const saved = readFaceLabRound(levelId);
  if (saved) {
    try {
      const { startRobot, history } = await resumeRound(saved.roundId, levelId);
      const checks = history.map((entry, index) => ({ robot: indexesToRobot(levelId, entry.robot), correct: entry.correct, atMs: saved.times?.[index] ?? null }));
      const start = indexesToRobot(levelId, startRobot);
      if (!start || checks.some((item) => !item.robot)) throw new FaceLabApiError('unavailable');
      const robot = indexesToRobot(levelId, saved.robot) ?? checks.at(-1)?.robot ?? start;
      const state = createFaceLabRound(levelId, { robot, checks });
      if (state.phase === 'playing') {
        const elapsedMs = Number.isFinite(saved.elapsedMs) && saved.elapsedMs >= 0 ? saved.elapsedMs : 0;
        return { roundId: saved.roundId, state, elapsedMs, notes: sanitizeNotes(level.parts, saved.notes) };
      }
    } catch (error) {
      // Keep the saved round (and its notes) when the server is only unreachable or busy, so Try again can resume it.
      const gone = ['round_not_found', 'round_expired', 'bad_request'].includes(error.code);
      const unreadable = error.code === 'unavailable' && error.status === 0; // a reply that didn't fit the contract
      if (!gone && !unreadable) throw error;
    }
    clearFaceLabRound(levelId); // finished, expired or unreadable: start fresh (its notes go with it)
  }
  const { roundId, startRobot } = await createRound(levelId);
  const robot = indexesToRobot(levelId, startRobot);
  if (!robot) throw new FaceLabApiError('unavailable');
  return { roundId, state: createFaceLabRound(levelId, { robot }), elapsedMs: 0, notes: {} };
}

/*
  What the mascot says (and the screen reader hears) after each check: only the facts the
  scanner gave. Never which part is right, never a suggestion about what to change.
*/
function coachLine({ state, paused, t, language }) {
  if (paused) return t('المختبر متوقف. الوقت لا يُحسب الآن.', 'Paused. The clock is stopped.');
  const checks = state.checks;
  const last = checks.at(-1);
  if (state.phase === 'won') return t(`تم! فككت شفرة الروبوت في ${plural(language, checks.length, CHECKS_AFTER_PREPOSITION)}.`, `Done! You decoded the robot in ${plural(language, checks.length, CHECKS_AFTER_PREPOSITION)}.`);
  if (!last) return t('الماسح يخفي روبوتًا. جهّز روبوتك واضغط «افحص»: يخبرك الماسح بعدد الأجزاء المطابقة فقط، لا بأيّها.', 'The scanner hides a robot. Set up yours and press Check: it tells you how many parts match, never which ones.');
  const score = t(`${last.correct} من ${state.partCount} صحيحة.`, `${last.correct} of ${state.partCount} correct.`);
  const previous = checks.at(-2);
  if (!previous) return score;
  const delta = last.correct - previous.correct;
  if (delta > 0) return `${score} ${t(`أعلى بـ ${delta} من التجربة ${checks.length - 1}.`, `Up ${delta} from experiment ${checks.length - 1}.`)}`;
  if (delta < 0) return `${score} ${t(`أقل بـ ${-delta} من التجربة ${checks.length - 1}.`, `Down ${-delta} from experiment ${checks.length - 1}.`)}`;
  return `${score} ${t(`النتيجة نفسها في التجربة ${checks.length - 1}.`, `Same score as experiment ${checks.length - 1}.`)}`;
}

/*
  One Face Lab round. The hidden robot is sealed inside the game's scanner; this screen only ever
  sees the scanner's answers. After the win, the player's own winning robot (which is the target)
  is shown in the scanner and the results. Every
  timer and listener here belongs to this screen and is cleared on restart (the parent remounts
  it) or when the visitor leaves; a round that is left early is not saved.
*/
/*
  League (`league` set): the round is the League's (opened by the League screen), each check goes to the
  server as an action and the lab shows the server's state; nothing is saved in this tab or in the
  player's progress (the result is the server's).
*/
export default function FaceLabGame({ levelId, onRestart, league = null }) {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const { record, persistent, actions } = useArcade();
  const reduceMotion = useReducedMotion();
  const { settingsOpen, openSettings } = useArcadeShell();
  const hidden = useDocumentHidden();
  const playCue = useArcadeSound();

  const level = FACELAB_LEVELS[levelId];
  const levelInfo = ARCADE_LEVELS.find((item) => item.id === levelId);
  const targets = starTargets(levelId);
  const bestChecks = getLevelStates(record, GAME_ID).find((item) => item.id === levelId).best.checks;

  const [state, dispatch] = useReducer(loadReducer, null);
  const [roundId, setRoundId] = useState(null);
  const [loadProblem, setLoadProblem] = useState(null); // a problem code while no round is open
  const [checkProblem, setCheckProblem] = useState(null); // a problem code after a check failed
  const [attempt, setAttempt] = useState(0);
  const [offsetMs, setOffsetMs] = useState(0); // time already played before a resume
  const [notes, setNotes] = useState({});
  const [notesOn, setNotesOn] = useState(false);
  const [noteMessage, setNoteMessage] = useState('');
  const opening = useRef(null);
  const [started, setStarted] = useState(false);
  const [pauseMode, setPauseMode] = useState(null); // null | 'pause' | 'leave'
  const [outcome, setOutcome] = useState(null);
  const [resultsOpen, setResultsOpen] = useState(false);
  const recorded = useRef(false);

  const ready = Boolean(state && roundId);
  const won = state?.phase === 'won';
  const limit = state?.phase === 'limit';
  const ended = won || limit;
  const paused = pauseMode !== null;
  // Rotate screen (D13): a phone held in portrait stops the clock like a hidden tab (the round, its
  // checks and notes stay as they are; nothing is sent); back in landscape during a round, Pause
  // opens with Resume focused (D13b).
  const gate = useOrientationGate({ enabled: !ended, inProgress: ready && started && !ended, onReturn: () => setPauseMode('pause') });
  const clock = useStopwatch(ready && started && !ended && !paused && !settingsOpen && !hidden && !gate.active);
  useArcadeMusic(ready && !ended && !paused && !settingsOpen && !hidden && !gate.active);
  const readClock = clock.read;
  const readTime = useCallback(() => offsetMs + readClock(), [offsetMs, readClock]);

  const checks = state?.checks ?? [];
  const bestScore = checks.reduce((best, item) => Math.max(best, item.correct), 0);
  const repeat = state ? alreadyChecked(state) : false;
  const pending = state?.pending ?? null;
  const last = checks.at(-1);
  const previous = checks.at(-2);

  // Open the round once per attempt (a ref keeps React's development double-run to one request).
  useEffect(() => {
    let active = true;
    if (opening.current?.attempt !== attempt) {
      opening.current = { attempt, promise: league
        ? Promise.resolve({ roundId: league.client.roundId, state: league.client.latest.view, elapsedMs: 0, notes: {} })
        : openRound(levelId) };
    }
    setLoadProblem(null);
    opening.current.promise.then((opened) => {
      if (!active) return;
      setRoundId(opened.roundId);
      setOffsetMs(opened.elapsedMs);
      setNotes(opened.notes);
      if (opened.state.checks.length) setStarted(true);
      dispatch({ type: 'load', state: opened.state });
    }, (error) => { if (active) setLoadProblem(problemOf(error.code)); });
    return () => { active = false; };
  }, [levelId, attempt]);

  // Keep the unfinished round resumable in this tab: id, robot, check times, elapsed time and notes.
  const saveRound = useCallback(() => {
    if (league || !roundId || !state || state.phase !== 'playing') return;
    saveFaceLabRound(levelId, {
      roundId, robot: robotToIndexes(levelId, state.robot), times: state.checks.map((item) => item.atMs),
      elapsedMs: Math.round(readTime()), notes,
    });
  }, [levelId, roundId, state, notes, readTime]);
  useEffect(() => { saveRound(); }, [saveRound, paused, hidden]);
  useEffect(() => {
    window.addEventListener('pagehide', saveRound);
    return () => window.removeEventListener('pagehide', saveRound);
  }, [saveRound]);
  // Reset Progress (Settings, also reachable from Pause) clears saved notes: drop them here too.
  useEffect(() => {
    if (roundId && !readFaceLabRound(levelId)) setNotes({});
  }, [record.progress]); // the record changes on reset; the saved round is then gone
  // A finished round is never resumed; its notes go with it.
  useEffect(() => { if (ended && !league) clearFaceLabRound(levelId); }, [ended, levelId, league]);

  // Send a submitted check; a retry (after a lost reply) reuses the same number and robot.
  const resync = useCallback(async () => {
    try {
      const { history } = await resumeRound(roundId, levelId);
      dispatch({ type: 'sync', checks: history.map((entry) => ({ robot: indexesToRobot(levelId, entry.robot), correct: entry.correct })) });
    } catch (error) {
      dispatch({ type: 'fail' });
      setCheckProblem(problemOf(error.code));
    }
  }, [roundId, levelId]);
  useEffect(() => {
    if (!pending || !roundId) return undefined;
    let active = true;
    if (league) {
      // League: the check is an action of the round; the lab then shows the server's state.
      setCheckProblem(null);
      league.client.send([{ type: 'check', robot: robotToIndexes(levelId, pending.robot), at: Math.round(readTime()) }]).then(
        (response) => { if (active) dispatch({ type: 'load', state: response.view }); },
        (error) => {
          if (!active) return;
          if (error.rejected) { dispatch({ type: 'load', state: league.client.latest.view }); return; }
          dispatch({ type: 'fail' });
          setCheckProblem(problemOf(error.code));
        },
      );
      return () => { active = false; };
    }
    let retry;
    const send = async (tries) => {
      try {
        const { correct } = await checkRobot(roundId, pending.number, robotToIndexes(levelId, pending.robot));
        if (active) dispatch({ type: 'answer', number: pending.number, correct, atMs: readTime() });
      } catch (error) {
        if (!active) return;
        if (error.code === 'too_fast' && tries < 5) { retry = window.setTimeout(() => send(tries + 1), 400); return; }
        if (CONFLICT_CODES.includes(error.code)) { resync(); return; }
        dispatch({ type: 'fail' });
        setCheckProblem(problemOf(error.code));
      }
    };
    setCheckProblem(null);
    send(0);
    return () => { active = false; window.clearTimeout(retry); };
  }, [pending]); // one request per submitted check

  // facelab.css hides the site header during a round on short landscape screens (rt-facelab-round),
  // as Robo Pairs and Robo Factory do, so the lab fits a phone held sideways.
  useEffect(() => {
    document.documentElement.classList.add('rt-arcade-playing', 'rt-facelab-round');
    return () => document.documentElement.classList.remove('rt-arcade-playing', 'rt-facelab-round');
  }, []);

  useEffect(() => {
    if (hidden && started && !ended) setPauseMode((mode) => mode ?? 'pause');
  }, [hidden, started, ended]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented || ended || paused || settingsOpen) return;
      if (document.querySelector('dialog[open]')) return;
      event.preventDefault();
      setPauseMode('pause');
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [ended, paused, settingsOpen]);

  // One sound per check: the win, a higher total than the experiment before, or not.
  useEffect(() => {
    if (!state?.event) return;
    if (state.event.type === 'won') playCue('win');
    else if (previous && last.correct > previous.correct) playCue('match');
    else playCue('miss');
  }, [state?.seq]); // keyed on the event only: one cue per check

  useEffect(() => {
    if (!won || recorded.current) return undefined;
    recorded.current = true;
    const used = state.checks.length;
    const timeMs = Math.min(MAX_BEST_VALUE, Math.max(1, Math.round(readTime())));
    const stars = starsForChecks(levelId, used);
    const result = { stars, checks: used, timeMs };
    const summary = actions.recordLevelResult(GAME_ID, levelId, { stars, bests: { checks: used, timeMs } });
    if (league) return undefined; // the stars count either way; the League screen shows the server's result
    setOutcome({ result, summary });
    setPauseMode(null); // a check answered while paused can win: the results replace the pause dialog
    const timer = window.setTimeout(() => setResultsOpen(true), reduceMotion ? 250 : 1200);
    return () => window.clearTimeout(timer);
  }, [won]); // runs once, when the robot is decoded (the ref guards against repeats)

  const choose = (part, option) => {
    if (!ready || pending) return;
    setStarted(true); dispatch({ type: 'choose', part, option }); playCue('flip');
  };
  const note = (part, option) => {
    const next = cycleNote(notes, part, option);
    setNotes(next);
    setNoteMessage(`${t(FACELAB_PARTS[part].name)}: ${t(FACELAB_PARTS[part].options[option])} — ${t(NOTE_TEXT[noteOf(next, part, option)])}`);
  };
  const check = () => {
    if (!ready || repeat || ended || pending) return;
    setStarted(true); setCheckProblem(null); dispatch({ type: 'submit' });
  };
  const leave = () => navigate(`/arcade/${GAME_ID}`);
  const requestLeave = () => { if (started && !ended) setPauseMode('leave'); else leave(); };
  // A new robot is a new round: the saved round and its notes are cleared first.
  const restart = () => { if (!league) clearFaceLabRound(levelId); onRestart(); };

  if (!state) {
    return (
      <div className="container fl" data-level={levelId}>
        <div className="fl-hud">
          <ArcadeButton variant="quiet" icon="back" iconClassName="arc-flip-rtl" className="fl-hud__back"
            label={t('العودة إلى مختبر الوجوه', 'Back to Face Lab')} onClick={leave} />
          <h1 className="fl-hud__title"><span>{t('مختبر الوجوه', 'Face Lab')}</span><span className="fl-hud__level">{t(levelInfo.name)}</span></h1>
        </div>
        <section className="fl-status" aria-live="polite">
          {loadProblem ? (
            <>
              <p className="fl-status__text" role="alert">{t(PROBLEM_TEXT[loadProblem])}</p>
              <ArcadeButton variant="primary" icon="reset" onClick={() => setAttempt((value) => value + 1)}>{t('حاول مجددًا', 'Try again')}</ArcadeButton>
            </>
          ) : <p className="fl-status__text">{t('جارٍ الاتصال بالماسح…', 'Connecting to the scanner…')}</p>}
        </section>
        <OrientationGate active={gate.active} mission={`${t('مختبر الوجوه', 'Face Lab')} · ${t(levelInfo.name)}`} onPlayInPortrait={gate.playInPortrait} />
      </div>
    );
  }

  const message = coachLine({ state, paused, t, language });
  const improved = Boolean(previous && last && last.correct > previous.correct);
  // The mascot reacts to the total only: pleased when it rises, thinking when it doesn't.
  const expression = paused ? 'off' : won || !last || improved || !previous ? 'calm' : 'thinking';
  const reaction = won ? 'won' : improved ? 'up' : null;
  const winningRobot = won ? last.robot : null;
  const problem = limit ? 'limit' : checkProblem;
  const robotLabel = t(
    `روبوتك: ${Object.entries(state.robot).map(([part, option]) => `${t(FACELAB_PARTS[part].name)} ${t(FACELAB_PARTS[part].options[option])}`).join('، ')}`,
    `Your robot: ${Object.entries(state.robot).map(([part, option]) => `${t(FACELAB_PARTS[part].name)} ${t(FACELAB_PARTS[part].options[option])}`).join(', ')}`,
  );

  return (
    <div className="container fl" data-level={levelId} data-won={won}>
      <KitDefinitions />
      <div className="fl-hud">
        <ArcadeButton variant="quiet" icon="back" iconClassName="arc-flip-rtl" className="fl-hud__back"
          label={t('العودة إلى مختبر الوجوه', 'Back to Face Lab')} onClick={requestLeave} />
        <h1 className="fl-hud__title"><span>{t('مختبر الوجوه', 'Face Lab')}</span><span className="fl-hud__level">{t(levelInfo.name)}</span></h1>
        <dl className="fl-hud__stats">
          <div><dt>{t('الفحوص', 'Checks')}</dt><dd>{checks.length}</dd></div>
          <div><dt>{t('أعلى نتيجة', 'Best score')}</dt><dd><bdi>{bestScore}/{state.partCount}</bdi></dd></div>
          <div><dt>{t('الوقت', 'Time')}</dt><dd><bdi>{formatDuration(offsetMs + clock.elapsed)}</bdi></dd></div>
        </dl>
        <div className="fl-hud__controls">
          <ArcadeButton variant="quiet" icon={record.settings.sound ? 'soundOn' : 'soundOff'} role="switch" aria-checked={record.settings.sound}
            label={t('الصوت', 'Sound')} onClick={() => actions.setSound(!record.settings.sound)} />
          {won
            ? <ArcadeButton variant="quiet" icon="check" label={t('عرض النتيجة', 'Show results')} onClick={() => setResultsOpen(true)} disabled={!outcome} />
            : <ArcadeButton variant="quiet" icon="pause" label={t('إيقاف مؤقت', 'Pause')} aria-haspopup="dialog" onClick={() => setPauseMode('pause')} disabled={limit} />}
        </div>
      </div>

      <div className="fl__lab">
        <section className="fl__scanner" aria-labelledby="fl-scanner-title">
          <h2 id="fl-scanner-title" className="fl__label">{won ? t('الروبوت المكشوف', 'Decoded robot') : t('الروبوت المخفي', 'Hidden robot')}</h2>
          <Scanner revealedRobot={winningRobot} scanKey={state.seq} />
          <p className="fl-signal" aria-hidden="true">
            {Array.from({ length: state.partCount }, (_, index) => <span key={index} data-on={Boolean(last && index < last.correct)} />)}
          </p>
          <p className="sr-only">{won ? t('تم فكّ الشفرة.', 'Decoded.') : t('الروبوت المخفي غير ظاهر حتى تفكّ شفرته.', 'The hidden robot is not shown until you decode it.')}</p>
        </section>

        <section className="fl__bench" aria-labelledby="fl-bench-title">
          <h2 id="fl-bench-title" className="fl__label">{t('روبوتك', 'Your robot')}</h2>
          <div className="fl-bench__stage">
            <FaceLabRobot robot={state.robot} label={robotLabel} className="fl-bench__robot" />
            <Pedestal />
          </div>
        </section>

        <div className="fl__check">
          <p className="fl-result" aria-hidden="true">
            {last
              ? <><strong><bdi>{last.correct}/{state.partCount}</bdi></strong> {t('في آخر تجربة', 'on the last experiment')}</>
              : t('لم تفحص بعد', 'No check yet')}
          </p>
          <ArcadeButton variant="primary" size="lg" icon="flask" className="fl-check-button" onClick={check} disabled={repeat || ended || Boolean(pending)}
            aria-describedby={repeat && !ended ? 'fl-repeat' : problem ? 'fl-problem' : undefined}>
            {pending ? t('يفحص…', 'Checking…') : t('افحص', 'Check')}
          </ArcadeButton>
          {repeat && !ended && !pending && <p id="fl-repeat" className="fl-check__hint">{t('فحصت هذا الروبوت من قبل. غيّر جزءًا أولًا.', 'You already checked this robot. Change a part first.')}</p>}
          {problem && (
            <div className="fl-check__problem">
              <p id="fl-problem" role="alert"><ArcadeIcon name="info" size={16} /> {t(PROBLEM_TEXT[problem])}</p>
              {(problem === 'limit' || problem === 'expired') && (
                <ArcadeButton variant="secondary" icon="reset" onClick={restart}>{t('روبوت جديد', 'New robot')}</ArcadeButton>
              )}
            </div>
          )}
        </div>

        <FaceLabCoach expression={expression} message={message} reaction={reaction} reactionKey={state.seq}
          reduceMotion={reduceMotion} bestChecks={bestChecks} threeStarChecks={targets.three} />

        <div className="fl__side">
        <section className="fl__parts" aria-labelledby="fl-parts-title">
          <div className="fl__parts-head">
            <h2 id="fl-parts-title" className="fl__section-title">{t(`جهّز روبوتك: ${plural(language, state.partCount, PARTS_COUNT)}`, `Set up your robot: ${plural(language, state.partCount, PARTS_COUNT)}`)}</h2>
            <button type="button" className="fl-notes-toggle" aria-pressed={notesOn} aria-describedby="fl-notes-help"
              onClick={() => setNotesOn((on) => !on)} disabled={ended}>
              <span className="fl-notes-toggle__marks" aria-hidden="true">✕ ✓</span>
              <span>{notesOn ? t('الملاحظات: مفعّلة', 'Notes: on') : t('الملاحظات: مغلقة', 'Notes: off')}</span>
            </button>
          </div>
          <p id="fl-notes-help" className="fl__hint">
            {notesOn
              ? t('وضع الملاحظات: المس خيارًا لتضع عليه ✕ (مستبعد) ثم ✓ (محتمل) ثم تزيل العلامة. ✓ واحدة لكل جزء. ملاحظاتك تبقى في هذا التبويب ولا تُرسل أبدًا.',
                'Notes mode: tap an option to mark it ✕ (ruled out), then ✓ (possible), then clear it. One ✓ per part. Your notes stay in this tab and are never sent.')
              : t('شغّل الملاحظات لتضع علاماتك الخاصة على الخيارات دون تغيير روبوتك.', 'Turn on Notes to put your own marks on options without changing your robot.')}
          </p>
          <div className="fl__rows">
            {Object.entries(level.parts).map(([part, options]) => (
              <PartRow key={part} part={part} options={options} chosen={state.robot[part]} led={state.robot.led}
                disabled={ended || Boolean(pending)} notesOn={notesOn} notes={notes} onChoose={choose} onNote={note} />
            ))}
          </div>
          <p className="sr-only" role="status" aria-live="polite">{noteMessage}</p>
        </section>

        <section className="fl__history" aria-labelledby="fl-history-title">
          <h2 id="fl-history-title" className="fl__section-title">{t('دفتر المختبر: تجاربك', 'Lab notebook: your experiments')}</h2>
          <CheckHistory checks={checks} partCount={state.partCount} />
        </section>
        </div>
      </div>

      <p className="sr-only" role="status" aria-live="polite">{last ? `${t(`الفحص ${checks.length}:`, `Check ${checks.length}:`)} ${message}` : ''}</p>

      {won && !resultsOpen && outcome && (
        <div className="fl__done">
          <p><ArcadeIcon name="check" size={18} /> {t('تم فكّ الشفرة.', 'Robot decoded.')}</p>
          <ArcadeButton variant="secondary" onClick={() => setResultsOpen(true)}>{t('عرض النتيجة', 'Show results')}</ArcadeButton>
        </div>
      )}

      <OrientationGate active={gate.active} mission={`${t('مختبر الوجوه', 'Face Lab')} · ${t(levelInfo.name)}`} onPlayInPortrait={gate.playInPortrait} />
      <FaceLabPauseDialog mode={pauseMode} checks={checks.length} onResume={() => setPauseMode(null)} onRestart={restart}
        onSettings={(event) => openSettings(event.currentTarget)} onLeave={leave} />
      <FaceLabResultsDialog
        open={resultsOpen}
        result={outcome?.result}
        summary={outcome?.summary}
        robot={winningRobot}
        targets={targets}
        levelName={levelInfo.name}
        persistent={persistent}
        onClose={() => setResultsOpen(false)}
        onNext={() => outcome?.summary.next && navigate(`/arcade/${GAME_ID}/${outcome.summary.next.id}`)}
        onReplay={restart}
        onBack={leave}
      />
    </div>
  );
}
