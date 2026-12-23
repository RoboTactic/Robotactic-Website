import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import RecallArena, { SignalSymbol } from './RecallArena';
import { RecallPauseDialog, RecallResultsDialog } from './RecallDialogs';
import {
  LEAD_IN_MS, MISTAKE_MS, ROUND_CLEAR_MS, STAR_SCORES, acceptsInput, createRecallGame, demoSignal, levelConfig, recallReducer, roundLength,
  scoreChallenge, signalById, starsFor,
} from './rules';
import { ARCADE_LEVELS } from '../../data/games';
import { MAX_BEST_VALUE, getLevelStates } from '../../domain/progress';
import { formatDuration } from '../../services/stopwatch';
import { useArcade, useReducedMotion } from '../../state/useArcade';
import { useArcadeMusic, useArcadeShell, useArcadeSound, useDocumentHidden, useStopwatch } from '../../hooks/useGameHooks';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import { useRoundState } from '../../league/useLeagueRound';

const GAME_ID = 'robo-recall';
const FLASH_MS = 260; // how long a pressed panel stays lit

/*
  A timeout that counts only running time: while `running` is false (pause, settings, hidden tab) it
  is frozen and continues where it stopped. A new `stepKey` starts it again from `duration`.
*/
function useStepTimer({ active, running, duration, stepKey, onDone }) {
  const left = useRef(duration);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => { left.current = duration; }, [stepKey, duration]);
  useEffect(() => {
    if (!active || !running) return undefined;
    const started = performance.now();
    const timer = window.setTimeout(() => done.current(), left.current);
    return () => {
      window.clearTimeout(timer);
      left.current = Math.max(0, left.current - (performance.now() - started));
    };
  }, [active, running, stepKey]);
}

/* The line under the arena: what is happening now, said in words (and to screen readers). */
function statusLine(state, stage, paused, echo, t) {
  if (paused) return { tone: 'paused', icon: 'pause', text: t('متوقفة. الوقت لا يُحسب الآن.', 'Paused. The clock is stopped.') };
  const length = roundLength(state);
  const event = state.event;
  switch (state.phase) {
    case 'ready': return { tone: 'watch', icon: 'clock', text: t('استعد… الروبوت سيعرض الإشارات.', 'Get ready… the robot will show the signals.') };
    case 'demo': return { tone: 'watch', icon: 'clock', text: stage === 'lead' ? t(`شاهد الروبوت (عدد الإشارات: ${length})`, `Watch the robot: ${length} signals`) : t(`شاهد: الإشارة ${state.demoIndex + 1} من ${length}`, `Watch: signal ${state.demoIndex + 1} of ${length}`) };
    case 'input': return { tone: 'turn', icon: 'play', text: t(`دورك: أعد الإشارات بالترتيب (${state.inputIndex} من ${length})`, `Your turn: repeat the signals in order (${state.inputIndex} of ${length})`) };
    case 'cleared': return { tone: 'good', icon: 'check', text: t('صحيح! الجولة التالية أطول بإشارة.', 'Correct! The next round is one signal longer.') };
    case 'mistake': {
      const expected = signalById(event?.expected);
      const why = event?.reason === 'timeout' ? t('انتهى وقت الردّ.', 'Time’s up.') : t('إشارة خاطئة.', 'Wrong signal.');
      const hint = echo && expected ? t(` كانت المطلوبة: ${t(expected.name)}.`, ` It was the ${t(expected.name)}.`) : '';
      return { tone: 'bad', icon: 'close', text: `${why}${hint} ${t('شاهد الجولة مرة أخرى.', 'Watch the round again.')}` };
    }
    case 'won': return { tone: 'good', icon: 'check', text: t('أكملت كل الجولات!', 'Every round cleared!') };
    case 'over': return { tone: 'bad', icon: 'close', text: event?.reason === 'timeout' ? t('انتهى وقت الردّ، ولا محاولات متبقية.', 'Time’s up, and no lives are left.') : t('إشارة خاطئة، ولا محاولات متبقية.', 'Wrong signal, and no lives are left.') };
    default: return { tone: 'watch', icon: 'clock', text: '' };
  }
}

/*
  One Robo Recall challenge. The rules (rules.js) know nothing about time; this screen drives it:
  the lead-in, each signal lit for showMs and dark for gapMs, the reply window, and the short
  Correct and Wrong moments. Every timer counts running time only and stops while paused, while the
  settings are open and while the tab is hidden. A pause during the demo shows the round again from
  its start when play resumes, and the panels are hidden while paused, so a pause never helps.
  Every timer and listener belongs to this screen; a restart remounts it. A challenge left early,
  or reloaded, is not saved; a restart replays the same sequence (same seed).
  League (`league` set): every step goes to the server, which sends a round's signals only when its
  demo starts; the screen shows the server's view and saves nothing (the result is the server's).
*/
// The server's view has no sequence: the screen keeps the signals of the demo it was shown.
const recallFromView = (view, previous) => ({ ...view, sequence: view.demo ?? previous?.sequence ?? [] });
export default function RecallGame({ levelId, seed, onRestart, onNew, league = null }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { record, persistent, actions } = useArcade();
  const reduceMotion = useReducedMotion();
  const { settingsOpen, openSettings } = useArcadeShell();
  const hidden = useDocumentHidden();
  const playCue = useArcadeSound();
  const config = levelConfig(levelId);
  const levelInfo = ARCADE_LEVELS.find((item) => item.id === levelId);
  const best = getLevelStates(record, GAME_ID).find((item) => item.id === levelId).best;

  const { state, dispatch } = useRoundState({ league, mode: 'stepped', reducer: recallReducer,
    initPractice: () => createRecallGame(levelId, seed), toState: recallFromView });
  // Game-clock times never run back: a League round continued after a reload goes on from its last time.
  const clockBase = useRef(league ? (state.lastAt ?? 0) : 0).current;
  const [stage, setStage] = useState('lead'); // within the demo: 'lead' (dark), 'on' (lit), 'off' (dark gap)
  const [flash, setFlash] = useState(null); // { signal, kind: 'hit' | 'miss', key }
  const [pauseMode, setPauseMode] = useState(null);
  const [outcome, setOutcome] = useState(null);
  const [resultsOpen, setResultsOpen] = useState(false);
  const recorded = useRef(false);

  const finished = state.phase === 'won' || state.phase === 'over';
  const paused = pauseMode !== null;
  const frozen = paused || settingsOpen || hidden;
  const running = !finished && !frozen;
  const clock = useStopwatch(running);
  // No melody here: the player remembers the signals by their tones too.
  useArcadeMusic(running, { calm: true });
  const now = () => clockBase + Math.round(clock.read());

  // During play the site footer is hidden; on short landscape screens recall.css also hides the header.
  useEffect(() => {
    document.documentElement.classList.add('rt-arcade-playing', 'rt-recall-round');
    return () => document.documentElement.classList.remove('rt-arcade-playing', 'rt-recall-round');
  }, []);

  // Each new demo starts dark; each next signal starts lit.
  useEffect(() => {
    if (state.event?.type === 'demo') setStage('lead');
    else if (state.event?.type === 'demoStep') setStage('on');
  }, [state.seq]);

  // The lead-in before the first demo.
  useStepTimer({ active: state.phase === 'ready', running, duration: LEAD_IN_MS, stepKey: 'ready', onDone: () => dispatch({ type: 'start' }) });
  // The demo, one step at a time.
  const demoDuration = stage === 'lead' ? LEAD_IN_MS : stage === 'on' ? config.showMs : config.gapMs;
  useStepTimer({
    active: state.phase === 'demo', running, duration: demoDuration, stepKey: `${state.seq}-${stage}`,
    onDone: () => {
      if (stage === 'lead') setStage('on');
      else if (stage === 'on') setStage('off');
      else dispatch({ type: 'demoNext', index: state.demoIndex, at: now() });
    },
  });
  // The reply window: it starts again after every correct reply.
  useStepTimer({ active: state.phase === 'input', running, duration: config.replyMs, stepKey: `${state.seq}`, onDone: () => dispatch({ type: 'timeout', index: state.inputIndex, at: now() }) });
  // The short Correct and Wrong moments.
  useStepTimer({ active: state.phase === 'cleared', running, duration: ROUND_CLEAR_MS, stepKey: `${state.seq}`, onDone: () => dispatch({ type: 'next' }) });
  useStepTimer({ active: state.phase === 'mistake', running, duration: MISTAKE_MS, stepKey: `${state.seq}`, onDone: () => dispatch({ type: 'retry' }) });

  // A pause during the demo: the robot shows the round again from its start when play resumes.
  useEffect(() => { if (frozen && state.phase === 'demo' && !(state.demoIndex === 0 && stage === 'lead')) dispatch({ type: 'replayDemo' }); }, [frozen]); // only when the game freezes

  // Leaving the tab pauses an unfinished challenge.
  useEffect(() => { if (hidden && !finished) setPauseMode((mode) => mode ?? 'pause'); }, [hidden, finished]);

  // The demo's tone for each lit signal.
  const lit = state.phase === 'demo' && stage === 'on' ? demoSignal(state) : null;
  useEffect(() => { if (lit && running) playCue(`signal-${lit}`); }, [lit, state.demoIndex, state.seq]); // one tone per shown signal

  // Sound and the pressed panel's flash for each reply.
  useEffect(() => {
    const event = state.event;
    if (!event) return undefined;
    if (event.type === 'correct' || event.type === 'cleared' || event.type === 'won') {
      playCue(`signal-${event.signal}`);
      if (event.type === 'won') window.setTimeout(() => playCue('win'), 260);
      setFlash({ signal: event.signal, kind: 'hit', key: event.seq });
    } else if (event.type === 'mistake' || event.type === 'over') {
      playCue('error');
      setFlash(event.signal ? { signal: event.signal, kind: 'miss', key: event.seq } : null);
    } else return undefined;
    const timer = window.setTimeout(() => setFlash(null), FLASH_MS);
    return () => window.clearTimeout(timer);
  }, [state.seq]); // keyed on the event only: one cue per event

  // A press answers the reply expected when the reducer handles it, so quick taps are never lost to a stale render.
  const press = useCallback((signal) => dispatch({ type: 'press', signal, at: clockBase + Math.round(clock.read()) }), [clock, clockBase, dispatch]);

  // Number keys 1–4 press a panel; Escape pauses. A held key presses once.
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || document.querySelector('dialog[open]')) return;
      if (event.key === 'Escape') {
        if (finished || paused || settingsOpen) return;
        event.preventDefault(); setPauseMode('pause'); return;
      }
      const index = ['1', '2', '3', '4'].indexOf(event.key);
      if (index < 0 || event.repeat) return;
      event.preventDefault();
      if (acceptsInput(state) && !frozen) press(['green', 'cyan', 'yellow', 'pink'][index]);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [finished, paused, settingsOpen, frozen, state, press]);

  // The end: save a completed challenge once (a challenge out of lives saves nothing), then show the result.
  useEffect(() => {
    if (!finished || recorded.current) return undefined;
    recorded.current = true;
    const timeMs = Math.min(MAX_BEST_VALUE, Math.max(1, now()));
    const scored = scoreChallenge(state);
    const stars = starsFor(scored);
    const summary = scored.completed ? actions.recordLevelResult(GAME_ID, levelId, { stars, bests: { score: scored.score, timeMs } }) : null;
    if (league) return undefined; // the stars count either way; the League screen shows the server's result
    setOutcome({ result: { ...scored, stars, timeMs }, summary });
    const timer = window.setTimeout(() => setResultsOpen(true), reduceMotion ? 700 : 1300);
    return () => window.clearTimeout(timer);
  }, [finished]); // runs once (the ref guards against repeats)

  const leave = () => navigate(`/arcade/${GAME_ID}`);
  const requestLeave = () => { if (!finished && (state.round > 0 || state.phase === 'input')) setPauseMode('leave'); else leave(); };
  const status = statusLine(state, stage, paused, config.echo, t);
  const length = roundLength(state);
  const expression = paused ? 'off' : state.phase === 'input' || state.phase === 'mistake' || state.phase === 'over' ? 'thinking' : 'calm';
  const active = acceptsInput(state) && !frozen;

  return (
    <div className="container recall" data-level={levelId}>
      <div className="recall-hud">
        <div className="recall-hud__bar">
          <ArcadeButton variant="quiet" icon="back" iconClassName="arc-flip-rtl" label={t('العودة إلى تحدّي التذكّر', 'Back to Robo Recall')} onClick={requestLeave} />
          <h1 className="recall-hud__title">
            <span>{t('تحدّي التذكّر', 'Robo Recall')}</span>
            <span className="recall-hud__level">{t(levelInfo.name)}</span>
          </h1>
          <div className="recall-hud__controls">
            <ArcadeButton variant="quiet" icon={record.settings.sound ? 'soundOn' : 'soundOff'} role="switch"
              aria-checked={record.settings.sound} label={t('الصوت', 'Sound')} onClick={() => actions.setSound(!record.settings.sound)} />
            {finished
              ? <ArcadeButton variant="quiet" icon="check" label={t('عرض النتيجة', 'Show results')} onClick={() => setResultsOpen(true)} disabled={!outcome} />
              : <ArcadeButton variant="quiet" icon="pause" label={t('إيقاف مؤقت', 'Pause')} aria-haspopup="dialog" onClick={() => setPauseMode('pause')} />}
          </div>
        </div>
        <dl className="recall-hud__stats">
          <div><dt>{t('الجولة', 'Round')}</dt><dd><bdi>{Math.min(state.round + 1, state.rounds)}/{state.rounds}</bdi></dd></div>
          <div>
            <dt>{t('المحاولات', 'Lives')}</dt>
            <dd className="recall-lives" aria-label={t(`${state.lives} من ${config.lives}`, `${state.lives} of ${config.lives}`)}>
              {Array.from({ length: config.lives }, (_, i) => <i key={i} data-on={i < state.lives || undefined} aria-hidden="true" />)}
            </dd>
          </div>
          <div><dt>{t('الوقت', 'Time')}</dt><dd><bdi>{formatDuration(clock.elapsed)}</bdi></dd></div>
          <div><dt>{t('الأفضل', 'Best')}</dt><dd><bdi>{best.score ?? '—'}</bdi></dd></div>
        </dl>
      </div>

      <div className="recall__stage">
        <RecallArena
          active={active}
          lit={lit}
          flash={flash}
          hidden={paused || (settingsOpen && !finished)}
          expression={expression}
          phase={state.phase}
          levelId={levelId}
          onPress={press}
        />
        <div className="recall__side">
          <p className="recall-status" data-tone={status.tone}>
            <ArcadeIcon name={status.icon} size={18} />
            <span>{status.text}</span>
          </p>
          <ol className="recall-progress" aria-label={t(`التقدّم في الجولة: ${state.phase === 'input' ? state.inputIndex : 0} من ${length}`, `Round progress: ${state.phase === 'input' ? state.inputIndex : 0} of ${length}`)}>
            {Array.from({ length }, (_, i) => {
              const entered = state.entered[i];
              const showing = state.phase === 'demo' && stage !== 'lead' && i <= state.demoIndex;
              return (
                <li key={i} data-done={entered ? true : undefined} data-shown={showing || undefined} data-signal={config.echo ? entered : undefined}>
                  {config.echo && entered && <SignalSymbol symbol={signalById(entered).symbol} />}
                </li>
              );
            })}
          </ol>
          {state.phase === 'input' && !frozen && (
            <span key={state.seq} className="recall-timer" style={{ '--reply': `${config.replyMs}ms` }} aria-hidden="true"><span /></span>
          )}
          <p className="recall__target">{t(`3 نجوم من ${STAR_SCORES.three} نقطة`, `3 stars from ${STAR_SCORES.three} points`)}</p>
        </div>
      </div>

      <p id="recall-howto" className="sr-only">
        {t('شاهد الروبوت وهو يضيء الإشارات، ثم اضغط اللوحات بالترتيب نفسه. المفاتيح 1 إلى 4 تضغط اللوحات، والأسهم تنتقل بينها. Escape للإيقاف المؤقت.',
          'Watch the robot light the signals, then press the panels in the same order. Keys 1 to 4 press the panels, and the arrow keys move between them. Escape pauses.')}
      </p>
      <p className="sr-only" role="status" aria-live="polite">{state.phase === 'demo' && stage !== 'lead' ? '' : status.text}</p>
      <p className="sr-only" aria-live="assertive">{lit ? t(signalById(lit).name) : ''}</p>

      <RecallPauseDialog mode={pauseMode} round={Math.min(state.round + 1, state.rounds)} rounds={state.rounds}
        onResume={() => setPauseMode(null)} onRestart={onRestart} onSettings={(event) => openSettings(event.currentTarget)} onLeave={leave} />
      <RecallResultsDialog
        open={resultsOpen}
        result={outcome?.result}
        summary={outcome?.summary}
        levelName={levelInfo.name}
        persistent={persistent}
        onClose={() => setResultsOpen(false)}
        onNext={() => outcome?.summary?.next && navigate(`/arcade/${GAME_ID}/${outcome.summary.next.id}`)}
        onReplay={onRestart}
        onNew={onNew}
        onBack={leave}
      />
      {finished && !resultsOpen && outcome && !league && (
        <div className="recall__done">
          <p><ArcadeIcon name={outcome.result.completed ? 'check' : 'close'} size={18} /> {outcome.result.completed ? t('اكتمل التحدّي.', 'Challenge complete.') : t('انتهت المحاولات.', 'Out of lives.')}</p>
          <ArcadeButton variant="secondary" onClick={() => setResultsOpen(true)}>{t('عرض النتيجة', 'Show results')}</ArcadeButton>
        </div>
      )}
    </div>
  );
}
