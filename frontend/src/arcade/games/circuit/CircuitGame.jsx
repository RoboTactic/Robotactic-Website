import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import Mascot from '../../components/Mascot/Mascot';
import CircuitBoard, { portsSentence } from './CircuitBoard';
import { CircuitPauseDialog, CircuitResultsDialog } from './CircuitDialogs';
import { STAR_SCORES, circuitReducer, createCircuitGame, scoreRound, starsForScore, traceCurrent } from './rules';
import { ARCADE_LEVELS } from '../../data/games';
import { MAX_BEST_VALUE, getLevelStates } from '../../domain/progress';
import { createRng, randomSeed } from '../../services/rng';
import { MOVES, plural } from '../../services/plural';
import { formatDuration } from '../../services/stopwatch';
import { useArcade, useReducedMotion } from '../../state/useArcade';
import { useArcadeMusic, useArcadeShell, useArcadeSound, useDocumentHidden, useStopwatch } from '../../hooks/useGameHooks';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import { useRoundState } from '../../league/useLeagueRound';

const GAME_ID = 'circuit-rush';
const TILES = Object.freeze({
  ar: { zero: '{n} قطعة', one: 'قطعة واحدة', two: 'قطعتان', few: '{n} قطع', many: '{n} قطعة', other: '{n} قطعة' },
  en: { one: '{n} tile', other: '{n} tiles' },
});

/* What the mascot says (and the screen reader hears) after each event. */
function coachLine(state, trace, paused, t, language) {
  if (paused) return t('اللعبة متوقفة. الوقت لا يُحسب الآن.', 'Paused. The clock is stopped.');
  const event = state.event;
  const tiles = (count) => plural(language, count, TILES);
  const lit = trace.powered.filter(Boolean).length;
  if (event?.type === 'won') return t(`اكتملت الدائرة! وصلت الطاقة إلى النواة في ${plural(language, state.moves, MOVES)}.`, `Circuit complete! Power reached the core in ${plural(language, state.moves, MOVES)}.`);
  if (!event) return t('أدِر القطع لتصل التيار من المصدر إلى النواة. كل نقرة تدير القطعة ربع دورة.', 'Turn the tiles to carry the current from the source to the core. Each tap turns a tile a quarter turn.');
  if (lit === 0) return t('لا تيار بعد: يجب أن تواجه القطعة المجاورة للمصدر جهته.', 'No current yet: the tile beside the source must face it.');
  if (event.powered > event.before) return t(`التيار يتقدّم: ${tiles(lit)} عليها طاقة.`, `The current moves on: ${tiles(lit)} powered.`);
  if (event.powered < event.before) return t(`انقطع التيار هنا. بقي ${tiles(lit)} عليها طاقة؛ جرّب اتجاهًا آخر.`, `That broke the circuit. ${tiles(lit)} still powered; try another way.`);
  return t(`الدائرة مفتوحة: التيار يقف عند الشرارة. ${tiles(lit)} عليها طاقة.`, `Open circuit: the current stops at the spark. ${tiles(lit)} powered.`);
}

/*
  One round of Circuit Rush. Its root class is circuit-round, never plain "circuit": the site's
  decorative CircuitPattern styles .circuit with pointer-events: none. Every timer and listener here belongs to this screen and is cleared
  when the round restarts (the parent remounts it) or the visitor leaves, so nothing from a finished
  or abandoned round can run later. A round that is left early is not saved. The clock runs only
  while the board can be played: it stops while paused, while the settings are open and while the
  tab is hidden, and the board is hidden while paused so a pause cannot be used to plan.
*/
/*
  League (`league` set): the board comes from the server (Master and Legend from its pool), every turn
  goes to the server and the screen shows its view; nothing is saved here (the result is the server's).
*/
export default function CircuitGame({ levelId, boardIndex, onRestart, onNewBoard, league = null }) {
  const { t, language, dir } = useLanguage();
  const navigate = useNavigate();
  const { record, persistent, actions } = useArcade();
  const reduceMotion = useReducedMotion();
  const { settingsOpen, openSettings } = useArcadeShell();
  const hidden = useDocumentHidden();
  const playCue = useArcadeSound();

  const levelInfo = ARCADE_LEVELS.find((item) => item.id === levelId);
  const best = getLevelStates(record, GAME_ID).find((item) => item.id === levelId).best;
  const { state, dispatch } = useRoundState({ league, mode: 'stepped', reducer: circuitReducer,
    initPractice: () => createCircuitGame(levelId, createRng(randomSeed()), boardIndex), toState: (view) => view });
  const trace = useMemo(() => traceCurrent(state.board), [state.board]);
  const [pauseMode, setPauseMode] = useState(null); // null | 'pause' | 'leave'
  const [outcome, setOutcome] = useState(null);
  const [resultsOpen, setResultsOpen] = useState(false);
  const recorded = useRef(false);

  const finished = state.phase === 'won';
  const paused = pauseMode !== null;
  const inProgress = state.phase === 'playing';
  const clock = useStopwatch(inProgress && !paused && !settingsOpen && !hidden);
  useArcadeMusic(!finished && !paused && !settingsOpen && !hidden);

  // The round tells its board up (so Restart replays the same one).
  useEffect(() => { onNewBoard?.(state.boardIndex); }, [state.boardIndex, onNewBoard]);

  // During play the site footer is hidden so the board fits; on short landscape screens circuit.css
  // also hides the site header (rt-circuit-round).
  useEffect(() => {
    document.documentElement.classList.add('rt-arcade-playing', 'rt-circuit-round');
    return () => document.documentElement.classList.remove('rt-arcade-playing', 'rt-circuit-round');
  }, []);

  // Leaving the tab pauses an unfinished round.
  useEffect(() => { if (hidden && inProgress) setPauseMode((mode) => mode ?? 'pause'); }, [hidden, inProgress]);

  // Escape pauses (when no dialog is open; an open dialog handles its own Escape).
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

  // One sound per event (silent unless the visitor turned sound on).
  useEffect(() => {
    const event = state.event;
    if (!event) return;
    if (event.type === 'won') playCue('win');
    else if (event.powered > event.before) playCue('match');
    else if (event.powered < event.before) playCue('miss');
    else playCue('flip');
  }, [state.seq]); // keyed on the event only: one cue per event, never on re-renders

  // The win: save once, then open the results after the current has run to the core.
  useEffect(() => {
    if (!finished || recorded.current) return undefined;
    recorded.current = true;
    const timeMs = Math.min(MAX_BEST_VALUE, Math.max(1, Math.round(clock.read())));
    const scored = scoreRound(levelId, { moves: state.moves, par: state.board.par, timeMs });
    const stars = starsForScore(scored.score);
    const summary = actions.recordLevelResult(GAME_ID, levelId, { stars, bests: { score: scored.score, timeMs } });
    if (league) return undefined; // the stars count either way; the League screen shows the server's result
    setOutcome({ result: { ...scored, stars, moves: state.moves, par: state.board.par, timeMs }, summary });
    const timer = window.setTimeout(() => setResultsOpen(true), reduceMotion ? 600 : 1300);
    return () => window.clearTimeout(timer);
  }, [finished]); // runs once, when the core is powered (the ref guards against repeats)

  const leave = () => navigate(`/arcade/${GAME_ID}`);
  const requestLeave = () => { if (inProgress && state.moves > 0) setPauseMode('leave'); else leave(); };
  const message = coachLine(state, trace, paused, t, language);
  const levelName = t(levelInfo.name);
  const lit = trace.powered.filter(Boolean).length;
  const boardHidden = paused || (settingsOpen && inProgress);
  const expression = paused ? 'off' : finished ? 'calm' : state.event && state.event.powered < state.event.before ? 'thinking' : 'calm';

  return (
    <div className="container circuit-round" data-level={levelId}>
      <div className="circuit-hud">
        <div className="circuit-hud__bar">
          <ArcadeButton variant="quiet" icon="back" iconClassName="arc-flip-rtl" className="circuit-hud__back"
            label={t('العودة إلى سباق الدوائر', 'Back to Circuit Rush')} onClick={requestLeave} />
          <h1 className="circuit-hud__title">
            <span>{t('سباق الدوائر', 'Circuit Rush')}</span>
            <span className="circuit-hud__level">{levelName}</span>
          </h1>
          <div className="circuit-hud__controls">
            <ArcadeButton variant="quiet" icon={record.settings.sound ? 'soundOn' : 'soundOff'} role="switch"
              aria-checked={record.settings.sound} label={t('الصوت', 'Sound')} onClick={() => actions.setSound(!record.settings.sound)} />
            {finished
              ? <ArcadeButton variant="quiet" icon="check" label={t('عرض النتيجة', 'Show results')} onClick={() => setResultsOpen(true)} disabled={!outcome} />
              : <ArcadeButton variant="quiet" icon="pause" label={t('إيقاف مؤقت', 'Pause')} aria-haspopup="dialog" onClick={() => setPauseMode('pause')} />}
          </div>
        </div>
        <dl className="circuit-hud__stats">
          <div><dt>{t('الحركات', 'Moves')}</dt><dd>{state.moves}</dd></div>
          <div><dt>{t('الأقل', 'Fewest')}</dt><dd>{state.board.par}</dd></div>
          <div><dt>{t('الوقت', 'Time')}</dt><dd><bdi>{formatDuration(clock.elapsed)}</bdi></dd></div>
          <div><dt>{t('الطاقة', 'Power')}</dt><dd><bdi>{lit}/{state.board.cells.length}</bdi></dd></div>
        </dl>
      </div>

      <div className="circuit-round__stage">
        <div className="circuit-round__board">
          <CircuitBoard
            state={state}
            trace={trace}
            hidden={boardHidden}
            onTurn={(index) => dispatch({ type: 'turn', index })}
            label={t(`لوحة الدائرة: ${state.board.size} × ${state.board.size}`, `Circuit board: ${state.board.size} × ${state.board.size}`)}
            describedBy="circuit-ports circuit-howto"
          />
          {boardHidden && <p className="circuit-round__veil">{t('اللوحة مخفية أثناء الإيقاف', 'Board hidden while paused')}</p>}
        </div>
        <aside className="circuit-coach" aria-label={t('مرشد اللعبة', 'Game guide')}>
          <div className="circuit-coach__mascot"><Mascot expression={expression} /></div>
          <div className="circuit-coach__talk">
            <p className="circuit-coach__bubble" aria-hidden="true">{message}</p>
            <dl className="circuit-coach__targets">
              <div><dt>{t('أفضل نتيجة', 'Best')}</dt><dd>{best.score ?? '—'}</dd></div>
              <div><dt>{t('3 نجوم من', '3 stars from')}</dt><dd><bdi>{STAR_SCORES.three}</bdi></dd></div>
            </dl>
          </div>
        </aside>
      </div>

      <p id="circuit-ports" className="sr-only">{portsSentence(state.board, t, dir)}</p>
      <p id="circuit-howto" className="sr-only">
        {t('استخدم الأسهم للتنقل بين القطع كما تظهر على اللوحة، ثم Enter أو المسافة لتدوير القطعة ربع دورة باتجاه عقارب الساعة. Escape للإيقاف المؤقت.',
          'Use the arrow keys to move between tiles as drawn on the board, then Enter or Space to turn a tile a quarter turn clockwise. Escape pauses.')}
      </p>
      <p className="sr-only" role="status" aria-live="polite">{message}</p>

      <CircuitPauseDialog
        mode={pauseMode}
        moves={state.moves}
        onResume={() => setPauseMode(null)}
        onRestart={onRestart}
        onSettings={(event) => openSettings(event.currentTarget)}
        onLeave={leave}
      />
      <CircuitResultsDialog
        open={resultsOpen}
        result={outcome?.result}
        summary={outcome?.summary}
        levelName={levelInfo.name}
        persistent={persistent}
        onClose={() => setResultsOpen(false)}
        onNext={() => outcome?.summary.next && navigate(`/arcade/${GAME_ID}/${outcome.summary.next.id}`)}
        onReplay={() => onRestart({ newBoard: true })}
        onBack={leave}
      />
      {finished && !resultsOpen && outcome && !league && (
        <div className="circuit-round__done">
          <p><ArcadeIcon name="check" size={18} /> {t('وصلت الطاقة إلى النواة.', 'The core is powered.')}</p>
          <ArcadeButton variant="secondary" onClick={() => setResultsOpen(true)}>{t('عرض النتيجة', 'Show results')}</ArcadeButton>
        </div>
      )}
    </div>
  );
}
