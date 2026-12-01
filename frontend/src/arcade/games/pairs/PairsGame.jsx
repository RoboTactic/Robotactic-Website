import { useEffect, useReducer, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import PairsBoard from './PairsBoard';
import PairsCoach from './PairsCoach';
import { PairsPauseDialog, PairsResultsDialog } from './PairsDialogs';
import { preloadParts } from './pairsArt';
import {
  PAIRS_LEVELS, PAIRS_PARTS, accuracy, createPairsGame, pairsReducer, starTargets, starsForMoves,
} from './rules';
import { ARCADE_LEVELS } from '../../data/games';
import { MAX_BEST_VALUE, getLevelStates } from '../../domain/progress';
import { createRng, randomSeed } from '../../services/rng';
import { MOVES, PAIRS, SECONDS, plural } from '../../services/plural';
import { formatDuration } from '../../services/stopwatch';
import { useArcade, useReducedMotion } from '../../state/useArcade';
import { useArcadeShell, useArcadeSound, useDocumentHidden, useMediaQuery, useStopwatch } from '../../hooks/useGameHooks';
import { useLanguage } from '../../../services/api/publicContentLanguage';

const GAME_ID = 'robo-pairs';
const MISS_HOLD_MS = 900; // a missed pair stays visible this long before it turns back

/* What the mascot says (and the screen reader hears) after each event. */
function coachLine(state, paused, t, language) {
  const name = (partId) => `«${t(PAIRS_PARTS[partId])}»`;
  const left = state.pairs - state.matchedPairs;
  if (paused) return t('اللعبة متوقفة. الوقت لا يُحسب الآن.', 'Paused. The clock is stopped.');
  if (state.phase === 'preview') {
    const seconds = PAIRS_LEVELS[state.levelId].previewMs / 1000;
    return t(`احفظ أماكن القطع! المعاينة ${plural('ar', seconds, SECONDS)} فقط.`, `Memorize the parts! The cards turn over in ${plural('en', seconds, SECONDS)}.`);
  }
  const event = state.event;
  if (!event) return t(`اقلب بطاقتين لتجد قطعتين متطابقتين. ابحث عن ${plural(language, state.pairs, PAIRS)}.`, `Turn two cards to find matching parts. There are ${plural(language, state.pairs, PAIRS)} to find.`);
  switch (event.type) {
    case 'flip': return t(`${name(event.partId)}. أين البطاقة المطابقة؟`, `${name(event.partId)}. Where is its twin?`);
    case 'match': return t(`تطابق: ${name(event.partId)}! بقي ${plural(language, left, PAIRS)}.`, `Match: ${name(event.partId)}! ${plural(language, left, PAIRS)} left.`);
    case 'miss': return t(`${name(event.parts[0])} و${name(event.parts[1])} لا تتطابقان. تذكّر مكانيهما.`, `${name(event.parts[0])} and ${name(event.parts[1])} don’t match. Remember where they are.`);
    case 'won': return t(`أحسنت! وجدت كل الأزواج في ${plural(language, state.moves, MOVES)}.`, `Well done! All pairs found in ${plural(language, state.moves, MOVES)}.`);
    default: return '';
  }
}

/*
  One round of Robo Pairs. Every timer and listener here belongs to this screen and is cleared
  when the round restarts (the parent remounts it) or the visitor leaves, so nothing from a
  finished or abandoned round can run later. A round that is left early is not saved.
*/
export default function PairsGame({ levelId, onRestart }) {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const { record, persistent, actions } = useArcade();
  const reduceMotion = useReducedMotion();
  const { settingsOpen, openSettings } = useArcadeShell();
  const hidden = useDocumentHidden();
  const wide = useMediaQuery('(min-width: 768px)');
  const playCue = useArcadeSound();

  const level = PAIRS_LEVELS[levelId];
  const levelInfo = ARCADE_LEVELS.find((item) => item.id === levelId);
  const columns = wide ? level.columns.wide : level.columns.compact;
  const targets = starTargets(levelId);
  const bestMoves = getLevelStates(record, GAME_ID).find((item) => item.id === levelId).best.moves;

  const [state, dispatch] = useReducer(pairsReducer, levelId, (id) => createPairsGame(id, createRng(randomSeed())));
  const [pauseMode, setPauseMode] = useState(null); // null | 'pause' | 'leave'
  const [outcome, setOutcome] = useState(null); // { result, summary } once the round is won
  const [resultsOpen, setResultsOpen] = useState(false);
  const recorded = useRef(false);

  const finished = state.phase === 'won';
  const paused = pauseMode !== null;
  const inProgress = state.phase === 'preview' || state.phase === 'playing';
  const clock = useStopwatch(state.phase === 'playing' && !paused && !settingsOpen && !hidden);
  const missShowing = state.event?.type === 'miss' && state.faceUp.length === 2;

  // Load this level's card faces before they are needed.
  useEffect(() => { preloadParts(level.parts); }, [level]);

  // During play the site footer is hidden so the board fits on a phone (the header stays).
  useEffect(() => {
    document.documentElement.classList.add('rt-arcade-playing');
    return () => document.documentElement.classList.remove('rt-arcade-playing');
  }, []);

  // Trainee preview: cards turn over after the preview time (restarts if paused meanwhile).
  useEffect(() => {
    if (state.phase !== 'preview' || paused || settingsOpen || hidden) return undefined;
    const timer = window.setTimeout(() => dispatch({ type: 'endPreview' }), level.previewMs);
    return () => window.clearTimeout(timer);
  }, [state.phase, paused, settingsOpen, hidden, level.previewMs]);

  // A missed pair stays up briefly, then turns back (a new tap turns it back sooner).
  useEffect(() => {
    if (!missShowing || paused) return undefined;
    const timer = window.setTimeout(() => dispatch({ type: 'hideMiss' }), MISS_HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [missShowing, state.seq, paused]);

  // Leaving the tab pauses an unfinished round.
  useEffect(() => {
    if (hidden && inProgress) setPauseMode((mode) => mode ?? 'pause');
  }, [hidden, inProgress]);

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

  // Sound for each event (silent unless the visitor turned sound on).
  useEffect(() => {
    const cue = { flip: 'flip', match: 'match', miss: 'miss', won: 'win' }[state.event?.type];
    if (cue) playCue(cue);
  }, [state.seq]); // keyed on the event only: one cue per event, never on re-renders

  // The win: save once, then open the results after the last match has been seen.
  useEffect(() => {
    if (!finished || recorded.current) return undefined;
    recorded.current = true;
    const timeMs = Math.min(MAX_BEST_VALUE, Math.max(1, Math.round(clock.read())));
    const stars = starsForMoves(levelId, state.moves);
    const result = { stars, moves: state.moves, timeMs, accuracy: accuracy(state.pairs, state.moves) };
    const summary = actions.recordLevelResult(GAME_ID, levelId, { stars, bests: { moves: state.moves, timeMs } });
    setOutcome({ result, summary });
    const timer = window.setTimeout(() => setResultsOpen(true), reduceMotion ? 250 : 900);
    return () => window.clearTimeout(timer);
  }, [finished]); // runs once, when the round is won (the ref guards against repeats)

  const leave = () => navigate(`/arcade/${GAME_ID}`);
  const requestLeave = () => { if (state.phase === 'playing') setPauseMode('leave'); else leave(); };
  const message = coachLine(state, paused, t, language);
  const expression = paused ? 'off' : state.phase === 'preview' || missShowing ? 'thinking' : 'calm';
  const reaction = state.event?.type === 'match' || state.event?.type === 'won' ? state.event.type : null;
  const levelName = t(levelInfo.name);

  return (
    <div className="container pairs" data-level={levelId}>
      <div className="pairs-hud">
        <ArcadeButton variant="quiet" icon="back" iconClassName="arc-flip-rtl" className="pairs-hud__back"
          label={t('العودة إلى ذاكرة القطع', 'Back to Robo Pairs')} onClick={requestLeave} />
        <h1 className="pairs-hud__title">
          <span>{t('ذاكرة القطع', 'Robo Pairs')}</span>
          <span className="pairs-hud__level">{levelName}</span>
        </h1>
        <dl className="pairs-hud__stats">
          <div><dt>{t('الحركات', 'Moves')}</dt><dd>{state.moves}</dd></div>
          <div><dt>{t('الأزواج', 'Pairs')}</dt><dd><bdi>{state.matchedPairs}/{state.pairs}</bdi></dd></div>
          <div><dt>{t('الوقت', 'Time')}</dt><dd><bdi>{formatDuration(clock.elapsed)}</bdi></dd></div>
        </dl>
        <div className="pairs-hud__controls">
          <ArcadeButton variant="quiet" icon={record.settings.sound ? 'soundOn' : 'soundOff'} role="switch"
            aria-checked={record.settings.sound} label={t('الصوت', 'Sound')} onClick={() => actions.setSound(!record.settings.sound)} />
          {finished
            ? <ArcadeButton variant="quiet" icon="check" label={t('عرض النتيجة', 'Show results')} onClick={() => setResultsOpen(true)} disabled={!outcome} />
            : <ArcadeButton variant="quiet" icon="pause" label={t('إيقاف مؤقت', 'Pause')} aria-haspopup="dialog" onClick={() => setPauseMode('pause')} />}
        </div>
      </div>

      <div className="pairs__stage">
        <PairsBoard
          state={state}
          columns={columns}
          reduceMotion={reduceMotion}
          hidden={paused || (settingsOpen && inProgress)}
          onFlip={(index) => dispatch({ type: 'flip', index })}
          label={t(`لوحة البطاقات: ${state.cards.length} بطاقة في ${columns} أعمدة`, `Card board: ${state.cards.length} cards in ${columns} columns`)}
          describedBy="pairs-howto"
        />
        <PairsCoach
          expression={expression}
          message={message}
          reaction={reaction}
          reactionKey={state.seq}
          reduceMotion={reduceMotion}
          bestMoves={bestMoves}
          threeStarMoves={targets.three}
        />
      </div>

      <p id="pairs-howto" className="sr-only">
        {t('استخدم الأسهم للتنقل بين البطاقات، ثم Enter أو المسافة لقلب البطاقة. Escape للإيقاف المؤقت.', 'Use the arrow keys to move between cards, then Enter or Space to turn a card. Escape pauses.')}
      </p>
      <p className="sr-only" role="status" aria-live="polite">{message}</p>

      <PairsPauseDialog
        mode={pauseMode}
        moves={state.moves}
        onResume={() => setPauseMode(null)}
        onRestart={onRestart}
        onSettings={(event) => openSettings(event.currentTarget)}
        onLeave={leave}
      />
      <PairsResultsDialog
        open={resultsOpen}
        result={outcome?.result}
        summary={outcome?.summary}
        targets={targets}
        levelName={levelInfo.name}
        persistent={persistent}
        onClose={() => setResultsOpen(false)}
        onNext={() => outcome?.summary.next && navigate(`/arcade/${GAME_ID}/${outcome.summary.next.id}`)}
        onReplay={onRestart}
        onBack={leave}
      />
      {finished && !resultsOpen && outcome && (
        <div className="pairs__done">
          <p><ArcadeIcon name="check" size={18} /> {t('اكتمل المستوى.', 'Level complete.')}</p>
          <ArcadeButton variant="secondary" onClick={() => setResultsOpen(true)}>{t('عرض النتيجة', 'Show results')}</ArcadeButton>
        </div>
      )}
    </div>
  );
}
