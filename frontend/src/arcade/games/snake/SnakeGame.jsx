import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import SnakeArena, { DirectionPad } from './SnakeArena';
import { SnakePauseDialog, SnakeResultsDialog } from './SnakeDialogs';
import { QUICK_BONUS, createSnakeGame, levelConfig, orbFading, quickLeft, quickOpen, scoreRun, snakeReducer, starsFor, stepMs, withOrbSeeds } from './rules';
import { ARCADE_LEVELS } from '../../data/games';
import { MAX_BEST_VALUE, getLevelStates } from '../../domain/progress';
import { formatDuration } from '../../services/stopwatch';
import { useArcade, useReducedMotion } from '../../state/useArcade';
import { useArcadeMusic, useArcadeShell, useArcadeSound, useDocumentHidden, useStopwatch } from '../../hooks/useGameHooks';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import { usePauseSignal, useRoundState } from '../../league/useLeagueRound';

const GAME_ID = 'robo-snake';
const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right', W: 'up', S: 'down', A: 'left', D: 'right' };
const EFFECT_MS = 700;

/* The line under the arena: what is happening now, in words (and to screen readers). */
function statusLine(state, paused, quick, t) {
  if (paused) return { tone: 'paused', icon: 'pause', text: t('متوقفة. الأفعى لا تتحرك والوقت لا يُحسب.', 'Paused. The snake holds still and the clock is stopped.') };
  const left = state.target - state.collected;
  switch (state.phase) {
    case 'ready': return { tone: 'watch', icon: 'play', text: t(`اجمع ${state.target} كرات طاقة. اضغط سهمًا أو WASD أو اسحب للبدء.`, `Collect ${state.target} energy orbs. Press an arrow, WASD or swipe to start.`) };
    case 'playing': return quick
      ? { tone: 'turn', icon: 'clock', text: t(`باقي ${left}. الحلقة مضيئة: اجمعها الآن لمكافأة السرعة!`, `${left} to go. The ring is lit: grab it now for the quick bonus!`) }
      : { tone: 'watch', icon: 'next', text: t(`باقي ${left} كرات طاقة.`, `${left} energy orbs to go.`) };
    case 'won': return { tone: 'good', icon: 'check', text: t('اكتمل الهدف! شحنت الساحة بالكامل.', 'Target reached! The arena is fully charged.') };
    case 'over': return {
      tone: 'bad', icon: 'close',
      text: { wall: t('اصطدام بحافة الساحة.', 'Crashed into the arena’s edge.'), obstacle: t('اصطدام بعائق.', 'Crashed into an obstacle.'), self: t('اصطدمت الأفعى بجسمها.', 'The snake ran into itself.') }[state.crash?.reason] ?? '',
    };
    default: return { tone: 'watch', icon: 'clock', text: '' };
  }
}

/*
  One Robo Snake round. The rules (rules.js) know nothing about time; this screen drives them: one
  tick every stepMs of running time. The clock and the snake stop while paused, while the settings are
  open and while the tab is hidden (leaving the tab pauses the round). Every timer and listener belongs
  to this screen; a restart remounts it. A round left early, reloaded or crashed is not saved.
  League (`league` set): the snake runs on this screen's clock from the orb seeds the server revealed;
  its moves are sent at least every second (at once when an orb is taken, at the end, and on pause or
  resume), and the server replays them with the same rules. It starts as soon as the round opens, and
  nothing is saved here (the result is the server's).
*/
const snakeLeague = {
  initLeague: (opening) => createSnakeGame(opening.levelId, null, { orbSeeds: opening.reveal?.orbSeeds ?? {} }),
  merge: (state, reveal) => (reveal.orbSeeds ? withOrbSeeds(state, reveal.orbSeeds) : state),
  flushNow: (action, before, after) => action.type === 'pause' || action.type === 'resume' || after.orbs !== before.orbs || after.phase !== before.phase,
};
export default function SnakeGame({ levelId, seed, onRestart, onNew, league = null }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { record, persistent, actions } = useArcade();
  const reduceMotion = useReducedMotion();
  const { settingsOpen, openSettings } = useArcadeShell();
  const hidden = useDocumentHidden();
  const playCue = useArcadeSound();
  const config = levelConfig(levelId);
  const levelInfo = ARCADE_LEVELS.find((item) => item.id === levelId);
  const levelStates = getLevelStates(record, GAME_ID);
  const best = levelStates.find((item) => item.id === levelId).best;

  const { state, dispatch } = useRoundState({ league, mode: 'streamed', reducer: snakeReducer,
    initPractice: () => createSnakeGame(levelId, seed), ...snakeLeague });
  const [pauseMode, setPauseMode] = useState(null);
  const [outcome, setOutcome] = useState(null);
  const [resultsOpen, setResultsOpen] = useState(false);
  const [effects, setEffects] = useState([]);
  const recorded = useRef(false);

  const finished = state.phase === 'won' || state.phase === 'over';
  const paused = pauseMode !== null;
  const frozen = paused || settingsOpen || hidden;
  const running = state.phase === 'playing' && !frozen;
  const clock = useStopwatch(running);
  useArcadeMusic(!finished && !frozen);
  const interval = stepMs(state);
  const quick = state.phase === 'playing' && quickOpen(state);

  // During play the site footer is hidden; on short landscape screens snake.css also hides the header.
  useEffect(() => {
    document.documentElement.classList.add('rt-arcade-playing', 'rt-snake-round');
    return () => document.documentElement.classList.remove('rt-arcade-playing', 'rt-snake-round');
  }, []);

  // The step clock: one tick after each step's time. A turn never resets it (it only queues a direction).
  useEffect(() => {
    if (!running) return undefined;
    const timer = window.setTimeout(() => dispatch({ type: 'tick' }), interval);
    return () => window.clearTimeout(timer);
  }, [running, state.steps, interval]);

  // Leaving the tab pauses an unfinished round.
  useEffect(() => { if (hidden && !finished && state.phase === 'playing') setPauseMode((mode) => mode ?? 'pause'); }, [hidden, finished, state.phase]);

  // Sound and the short effects on the arena, one per event.
  useEffect(() => {
    const event = state.event;
    if (!event) return undefined;
    let effect = null;
    if (event.type === 'collect' || event.type === 'won') {
      playCue(event.quick ? 'match' : 'flip');
      if (event.type === 'won') window.setTimeout(() => playCue('win'), 240);
      effect = { kind: event.quick ? 'quick' : 'energy', at: event.at, text: `+${event.points}` };
    } else if (event.type === 'faded') {
      playCue('miss');
      effect = { kind: 'faded', at: event.at, text: null };
    } else if (event.type === 'crash') {
      playCue('error');
    }
    if (!effect) return undefined;
    const key = event.seq;
    setEffects((list) => [...list, { ...effect, key }]);
    const timer = window.setTimeout(() => setEffects((list) => list.filter((item) => item.key !== key)), EFFECT_MS);
    return () => window.clearTimeout(timer);
  }, [state.seq]); // keyed on the event only: one cue per event

  const turnTo = useCallback((dir) => { if (!frozen) dispatch({ type: 'turn', dir }); }, [frozen]);
  const start = useCallback(() => { if (!frozen) dispatch({ type: 'turn', dir: state.dir }); }, [frozen, state.dir, dispatch]);
  // League: the round's clock started when it opened, so the snake starts at once; pauses are sent.
  useEffect(() => { if (league && state.phase === 'ready') start(); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, on open
  usePauseSignal(league, dispatch, frozen, state.phase === 'playing');

  // Arrows and WASD turn; Space or Enter starts; Escape or P pauses. Arrows never scroll the page here.
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || document.querySelector('dialog[open]')) return;
      if (event.key === 'Escape' || event.key === 'p' || event.key === 'P') {
        if (finished || paused || settingsOpen || state.phase === 'ready') return;
        event.preventDefault(); setPauseMode('pause'); return;
      }
      const dir = KEYS[event.key];
      if (dir) {
        event.preventDefault();
        if (!finished) turnTo(dir);
        return;
      }
      if ((event.key === ' ' || event.key === 'Enter') && state.phase === 'ready' && event.target === document.body) {
        event.preventDefault(); start();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [finished, paused, settingsOpen, state.phase, turnTo, start]);

  // The end: save a completed round once (a crash saves nothing), then show the result.
  useEffect(() => {
    if (!finished || recorded.current) return undefined;
    recorded.current = true;
    const timeMs = Math.min(MAX_BEST_VALUE, Math.max(1, Math.round(clock.read())));
    const scored = scoreRun(state);
    const stars = starsFor(scored);
    const summary = scored.completed ? actions.recordLevelResult(GAME_ID, levelId, { stars, bests: { score: scored.score, timeMs } }) : null;
    if (league) return undefined; // the stars count either way; the League screen shows the server's result
    setOutcome({ result: { ...scored, stars, timeMs }, summary });
    const timer = window.setTimeout(() => setResultsOpen(true), reduceMotion ? 600 : 1200);
    return () => window.clearTimeout(timer);
  }, [finished]); // runs once (the ref guards against repeats)

  const leave = () => navigate(`/arcade/${GAME_ID}`);
  const requestLeave = () => { if (!finished && state.phase === 'playing') setPauseMode('leave'); else leave(); };
  const status = statusLine(state, paused, quick, t);
  const speed = (config.startMs / interval).toFixed(1);

  return (
    <div className="container snake" data-level={levelId}>
      <div className="snake-hud">
        <div className="snake-hud__bar">
          <ArcadeButton variant="quiet" icon="back" iconClassName="arc-flip-rtl" label={t('العودة إلى أفعى الروبوت', 'Back to Robo Snake')} onClick={requestLeave} />
          <h1 className="snake-hud__title">
            <span>{t('أفعى الروبوت', 'Robo Snake')}</span>
            <span className="snake-hud__level">{t(levelInfo.name)} · {t(config.challenge)}</span>
          </h1>
          <div className="snake-hud__controls">
            <ArcadeButton variant="quiet" icon={record.settings.sound ? 'soundOn' : 'soundOff'} role="switch"
              aria-checked={record.settings.sound} label={t('الصوت', 'Sound')} onClick={() => actions.setSound(!record.settings.sound)} />
            {finished
              ? <ArcadeButton variant="quiet" icon="check" label={t('عرض النتيجة', 'Show results')} onClick={() => setResultsOpen(true)} disabled={!outcome} />
              : <ArcadeButton variant="quiet" icon="pause" label={t('إيقاف مؤقت', 'Pause')} aria-haspopup="dialog" onClick={() => setPauseMode('pause')} disabled={state.phase === 'ready'} />}
          </div>
        </div>
        <dl className="snake-hud__stats">
          <div><dt>{t('النقاط', 'Score')}</dt><dd><bdi>{state.score}</bdi></dd></div>
          <div><dt>{t('الطاقة', 'Energy')}</dt><dd><bdi>{state.collected}/{state.target}</bdi></dd></div>
          <div><dt>{t('السرعة', 'Speed')}</dt><dd><bdi dir="ltr">×{speed}</bdi></dd></div>
          <div><dt>{t('الأفضل', 'Best')}</dt><dd><bdi>{best.score ?? '—'}</bdi></dd></div>
        </dl>
        <div className="snake-goal">
          <span className="snake-goal__label">{t('الهدف', 'Objective')}: {t(`اجمع ${state.target} كرات طاقة`, `collect ${state.target} energy orbs`)}</span>
          <span className="snake-goal__meter" role="progressbar" aria-label={t('التقدّم نحو الهدف', 'Progress to the objective')}
            aria-valuemin={0} aria-valuemax={state.target} aria-valuenow={state.collected}>
            <span style={{ inlineSize: `${(state.collected / state.target) * 100}%` }} />
          </span>
        </div>
      </div>

      <div className="snake__stage">
        <SnakeArena
          state={state}
          obstacles={config.obstacles}
          quick={state.phase === 'playing' || state.phase === 'ready' ? quickLeft(state) : 0}
          fading={orbFading(state)}
          stepMs={reduceMotion ? 0 : interval}
          effects={effects}
          hidden={paused || (settingsOpen && !finished)}
          onTurn={(dir) => { if (!finished) turnTo(dir); }}
          onStart={start}
        />
        <div className="snake__side">
          <p className="snake-status" data-tone={status.tone}>
            <ArcadeIcon name={status.icon} size={18} />
            <span>{status.text}</span>
          </p>
          {state.phase === 'ready' && (
            <ArcadeButton variant="primary" icon="play" className="snake__start" onClick={start}>{t('ابدأ', 'Start')}</ArcadeButton>
          )}
          <DirectionPad onTurn={(dir) => { if (!finished) turnTo(dir); }} disabled={finished || frozen} />
          <p className="snake__keys">{t('الأسهم أو WASD للتوجيه · Esc أو P للإيقاف المؤقت', 'Arrows or WASD to steer · Esc or P to pause')}</p>
          <p className="snake__target">
            {t('مكافأة السرعة', 'Quick bonus')} <bdi dir="ltr">+{QUICK_BONUS}</bdi>{t(': اجمع الكرة قبل أن تنطفئ حلقتها.', ': grab the orb before its ring runs out.')}
            {config.fadeSteps && ` ${t('في اندفاع الطاقة تختفي الكرة إن تأخرت كثيرًا وتظهر في مكان آخر.', 'In Energy Rush an orb left too long fades and appears elsewhere.')}`}
          </p>
          <p className="snake__time">{t('الوقت', 'Time')}: <bdi>{formatDuration(clock.elapsed)}</bdi></p>
        </div>
      </div>

      <p className="sr-only" role="status" aria-live="polite">{status.text} {t(`النقاط ${state.score}، الطاقة ${state.collected} من ${state.target}.`, `Score ${state.score}, energy ${state.collected} of ${state.target}.`)}</p>

      <SnakePauseDialog mode={pauseMode} collected={state.collected} target={state.target}
        onResume={() => setPauseMode(null)} onRestart={onRestart} onSettings={(event) => openSettings(event.currentTarget)} onLeave={leave} />
      <SnakeResultsDialog
        open={resultsOpen}
        result={outcome?.result}
        summary={outcome?.summary}
        levelId={levelId}
        levelName={levelInfo.name}
        levels={levelStates}
        persistent={persistent}
        onClose={() => setResultsOpen(false)}
        onNext={() => outcome?.summary?.next && navigate(`/arcade/${GAME_ID}/${outcome.summary.next.id}`)}
        onReplay={onRestart}
        onNew={onNew}
        onBack={leave}
      />
      {finished && !resultsOpen && outcome && !league && (
        <div className="snake__done">
          <p><ArcadeIcon name={outcome.result.completed ? 'check' : 'close'} size={18} /> {outcome.result.completed ? t('اكتمل المستوى.', 'Level complete.') : t('انتهت الجولة.', 'Round over.')}</p>
          <ArcadeButton variant="secondary" onClick={() => setResultsOpen(true)}>{t('عرض النتيجة', 'Show results')}</ArcadeButton>
        </div>
      )}
    </div>
  );
}
