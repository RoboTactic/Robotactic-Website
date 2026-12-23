import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import PairsBoard from './PairsBoard';
import PairsCoach from './PairsCoach';
import { PairsPauseDialog, PairsResultsDialog } from './PairsDialogs';
import PairsScanButton from './PairsScan';
import { preloadTiles } from './pairsArt';
import { TURNS } from './pairsText';
import {
  MAX_RANK_STARS, PAIRS_LEVELS, SCAN_REVEAL_MS, SHUFFLE_ANIMATION_MS, accuracy, createPairsGame, pairsReducer, rankForStars,
  starTargets, starsForTurns, tileName,
} from './rules';
import { ARCADE_LEVELS } from '../../data/games';
import { MAX_BEST_VALUE, getGameStars, getLevelStates } from '../../domain/progress';
import { createRng, randomSeed } from '../../services/rng';
import { PAIRS, plural } from '../../services/plural';
import { formatDuration } from '../../services/stopwatch';
import { useArcade, useReducedMotion } from '../../state/useArcade';
import { useArcadeMusic, useArcadeShell, useArcadeSound, useDocumentHidden, useStopwatch } from '../../hooks/useGameHooks';
import { useOrientationGate } from '../../hooks/useOrientationGate';
import OrientationGate from '../../components/OrientationGate/OrientationGate';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import { useRoundState } from '../../league/useLeagueRound';

const GAME_ID = 'robo-pairs';
const MISS_HOLD_MS = 900; // a missed pair stays visible this long before it turns back

/*
  A timeout that counts only running time: while `running` is false (pause, settings, hidden tab)
  it is frozen and it continues where it stopped. A new `key` starts it again from `duration`.
  `onDone` must be stable (useCallback).
*/
function usePausableTimeout({ active, running, duration, key, onDone }) {
  const left = useRef(duration);
  useEffect(() => { left.current = duration; }, [key, duration]);
  useEffect(() => {
    if (!active || !running) return undefined;
    const started = performance.now();
    const timer = window.setTimeout(onDone, left.current);
    return () => {
      window.clearTimeout(timer);
      left.current = Math.max(0, left.current - (performance.now() - started));
    };
  }, [active, running, key, onDone]);
}

/* What the mascot says (and the screen reader hears) after each event. */
function coachLine(state, paused, t, language) {
  const name = (face) => `«${t(tileName(face))}»`;
  const left = state.pairs - state.matchedPairs;
  const turns = (count) => plural(language, count, TURNS);
  if (paused) return t('اللعبة متوقفة. الوقت لا يُحسب الآن.', 'Paused. The clock is stopped.');
  if (state.scan === 'revealing') return t('مسح! احفظ أماكن البطاقات، ستنقلب بعد ثانيتين.', 'Scan! Memorize the tiles: they turn back in 2 seconds.');
  const event = state.event;
  if (!event) {
    return t(`اقلب بطاقتين لتجد قطعتين متطابقتين. ابحث عن ${plural(language, state.pairs, PAIRS)}.`,
      `Turn two tiles to find matching parts. There are ${plural(language, state.pairs, PAIRS)} to find.`);
  }
  const found = () => {
    const parts = [event.joker !== null
      ? t(`الجوكر وجد مطابقة ${name(event.face)}!`, `The Joker found the match for ${name(event.face)}!`)
      : t(`تطابق: ${name(event.face)}!`, `Match: ${name(event.face)}!`)];
    if (event.shuffledSlots.length) parts.push(t('خُلطت البطاقات المخفية.', 'Hidden tiles were shuffled.'));
    if (event.jokerAuto !== null) parts.push(t('بقي الجوكر وحده فأزال نفسه.', 'The Joker was the last tile, so it cleared itself.'));
    return parts.join(' ');
  };
  switch (event.type) {
    case 'flip':
      if (event.face === 'joker') return t('الجوكر! اقلب أي بطاقة وسيجد مطابقتها لك.', 'The Joker! Turn any tile and it finds that tile’s match.');
      if (event.face === 'shuffle') return t('«الخلّاط»! طابقه ليخلط البطاقات المخفية.', 'Shuffle! Match it to mix the hidden tiles.');
      return t(`${name(event.face)}. أين البطاقة المطابقة؟`, `${name(event.face)}. Where is its twin?`);
    case 'match': return `${found()} ${t(`بقي ${plural(language, left, PAIRS)}.`, `${plural(language, left, PAIRS)} left.`)}`;
    case 'miss': return t(`${name(event.faces[0])} و${name(event.faces[1])} لا تتطابقان. تذكّر مكانيهما.`, `${name(event.faces[0])} and ${name(event.faces[1])} don’t match. Remember where they are.`);
    case 'scan': return t('انتهى المسح وانقلبت البطاقات. أين رأيت كل قطعة؟', 'Scan over: the tiles are face down again. Where did you see each part?');
    case 'won': return `${found()} ${t(`أحسنت! أنهيت اللوحة في ${turns(state.turns)}.`, `Well done! Board cleared in ${turns(state.turns)}.`)}`;
    default: return '';
  }
}

/*
  One round of Robo Pairs Classic. Every timer and listener here belongs to this screen and is
  cleared when the round restarts (the parent remounts it) or the visitor leaves, so nothing from a
  finished or abandoned round can run later. A round that is left early is not saved.
  The elapsed time (the `timeMs` best) stops while paused, during the Scan reveal (D27) and during
  the Shuffle animation (when the tiles can't be used).
  League (`league` set, league/LeagueScreens.jsx): the board is the server's view, every flip, Scan and
  turn-back goes to the server, and nothing is saved here: the result is the server's.
*/
export default function PairsGame({ levelId, onRestart, league = null }) {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const { record, persistent, actions } = useArcade();
  const reduceMotion = useReducedMotion();
  const { settingsOpen, openSettings } = useArcadeShell();
  const hidden = useDocumentHidden();
  const playCue = useArcadeSound();

  const level = PAIRS_LEVELS[levelId];
  const levelInfo = ARCADE_LEVELS.find((item) => item.id === levelId);
  const targets = starTargets(levelId);
  const bestMoves = getLevelStates(record, GAME_ID).find((item) => item.id === levelId).best.moves;

  const { state, dispatch } = useRoundState({ league, mode: 'stepped', reducer: pairsReducer,
    initPractice: () => createPairsGame(levelId, createRng(randomSeed())), toState: (view) => view });
  const [pauseMode, setPauseMode] = useState(null); // null | 'pause' | 'leave'
  const [outcome, setOutcome] = useState(null); // { result, summary, rank } once the board is cleared
  const [resultsOpen, setResultsOpen] = useState(false);
  const [shuffleShown, setShuffleShown] = useState(null); // seq of the last Shuffle whose animation ended
  const recorded = useRef(false);

  const finished = state.phase === 'won';
  const paused = pauseMode !== null;
  const inProgress = state.phase === 'playing';
  // Rotate screen (D13): a phone held in portrait freezes the round like a hidden tab; back in
  // landscape during a round, Pause opens with Resume focused (D13b).
  const gate = useOrientationGate({ enabled: !finished, inProgress, onReturn: () => setPauseMode('pause') });
  const frozen = paused || settingsOpen || hidden || gate.active; // timers for the reveal and the Shuffle wait
  const revealing = state.scan === 'revealing';
  // D10a-3 (proposed): the Shuffle animation plays for 0.7 s with tiles and Scan disabled; instant with reduced motion.
  const shuffleSeq = state.event?.shuffledSlots?.length ? state.event.seq : null;
  const shuffling = shuffleSeq !== null && shuffleShown !== shuffleSeq && !reduceMotion;
  const clock = useStopwatch(inProgress && !frozen && !revealing && !shuffling);
  useArcadeMusic(!finished && !frozen);
  const missShowing = state.event?.type === 'miss' && state.faceUp.length === 2;

  // Load this level's tile faces before they are needed.
  useEffect(() => { preloadTiles([...level.parts, ...(level.shuffle ? ['shuffle'] : []), ...(level.joker ? ['joker'] : [])]); }, [level]);

  // During play the site footer is hidden so the board fits on a phone; on short landscape screens
  // pairs.css also hides the site header (rt-pairs-round), so the 5-row boards fit at 568 × 320.
  useEffect(() => {
    document.documentElement.classList.add('rt-arcade-playing', 'rt-pairs-round');
    return () => document.documentElement.classList.remove('rt-arcade-playing', 'rt-pairs-round');
  }, []);

  // Scan reveal: exactly SCAN_REVEAL_MS of unpaused time, then the tiles turn back (D27).
  const endScan = useCallback(() => dispatch({ type: 'endScan' }), []);
  usePausableTimeout({ active: revealing, running: !frozen, duration: SCAN_REVEAL_MS, key: state.scan === 'revealing' ? state.seq : null, onDone: endScan });

  // Shuffle animation (presentation only: the reducer already placed the tiles).
  const endShuffle = useCallback(() => setShuffleShown(shuffleSeq), [shuffleSeq]);
  usePausableTimeout({ active: shuffling, running: !frozen, duration: SHUFFLE_ANIMATION_MS, key: shuffleSeq, onDone: endShuffle });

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
    const cue = { flip: 'flip', scan: 'flip', match: 'match', miss: 'miss', won: 'win' }[state.event?.type];
    if (cue) playCue(cue);
  }, [state.seq]); // keyed on the event only: one cue per event, never on re-renders

  // The win: save once, then open the results after the last tiles have left the board.
  useEffect(() => {
    if (!finished || recorded.current) return undefined;
    recorded.current = true;
    const timeMs = Math.min(MAX_BEST_VALUE, Math.max(1, Math.round(clock.read())));
    const stars = starsForTurns(levelId, state.turns);
    const result = { stars, turns: state.turns, timeMs, accuracy: accuracy(state) };
    const summary = actions.recordLevelResult(GAME_ID, levelId, { stars, bests: { moves: state.turns, timeMs } });
    if (league) return undefined; // the stars count either way; the League screen shows the server's result
    // D10b-1: the rank is computed from the saved best Classic stars (after this result), never stored.
    const totalStars = Math.min(MAX_RANK_STARS, getGameStars(actions.getSnapshot().record, GAME_ID));
    setOutcome({ result, summary, rank: rankForStars(totalStars), totalStars });
    const timer = window.setTimeout(() => setResultsOpen(true), reduceMotion ? 650 : 1000);
    return () => window.clearTimeout(timer);
  }, [finished]); // runs once, when the board is cleared (the ref guards against repeats)

  const leave = () => navigate(`/arcade/${GAME_ID}`);
  const requestLeave = () => { if (state.phase === 'playing') setPauseMode('leave'); else leave(); };
  const message = coachLine(state, paused, t, language);
  const expression = paused ? 'off' : revealing || shuffling || missShowing ? 'thinking' : 'calm';
  const reaction = state.event?.type === 'match' || state.event?.type === 'won' ? state.event.type : null;
  const levelName = t(levelInfo.name);
  let scanStatus = 'ready';
  if (finished) scanStatus = 'over';
  else if (revealing) scanStatus = 'revealing';
  else if (state.scan === 'used') scanStatus = 'used';
  else if (paused || settingsOpen) scanStatus = 'paused';
  else if (shuffling) scanStatus = 'busy';
  const tileCount = state.cards.length;

  return (
    <div className="container pairs" data-level={levelId}>
      {/* HUD: a bar (Back · title · Sound · Pause) and the play row (Scan · stats). Phones held
          sideways fold both into a side column beside the board (pairs.css). */}
      <div className="pairs-hud">
        <div className="pairs-hud__bar">
          <ArcadeButton variant="quiet" icon="back" iconClassName="arc-flip-rtl" className="pairs-hud__back"
            label={t('العودة إلى ذاكرة القطع', 'Back to Robo Pairs')} onClick={requestLeave} />
          <h1 className="pairs-hud__title">
            <span>{t('ذاكرة القطع', 'Robo Pairs')}</span>
            <span className="pairs-hud__level">{levelName}</span>
          </h1>
          <div className="pairs-hud__controls">
            <ArcadeButton variant="quiet" icon={record.settings.sound ? 'soundOn' : 'soundOff'} role="switch"
              aria-checked={record.settings.sound} label={t('الصوت', 'Sound')} onClick={() => actions.setSound(!record.settings.sound)} />
            {finished
              ? <ArcadeButton variant="quiet" icon="check" label={t('عرض النتيجة', 'Show results')} onClick={() => setResultsOpen(true)} disabled={!outcome} />
              : <ArcadeButton variant="quiet" icon="pause" label={t('إيقاف مؤقت', 'Pause')} aria-haspopup="dialog" onClick={() => setPauseMode('pause')} />}
          </div>
        </div>
        <div className="pairs-hud__play">
          <PairsScanButton className="pairs-hud__scan" status={scanStatus} onScan={() => dispatch({ type: 'scan' })} />
          <dl className="pairs-hud__stats">
            <div><dt>{t('الحركات', 'Turns')}</dt><dd>{state.turns}</dd></div>
            <div><dt>{t('الأزواج', 'Pairs')}</dt><dd><bdi>{state.matchedPairs}/{state.pairs}</bdi></dd></div>
            <div><dt>{t('الوقت', 'Time')}</dt><dd><bdi>{formatDuration(clock.elapsed)}</bdi></dd></div>
          </dl>
        </div>
      </div>

      <div className="pairs__stage">
        <PairsBoard
          state={state}
          reduceMotion={reduceMotion}
          busy={shuffling}
          hidden={paused || (settingsOpen && inProgress)}
          onFlip={(index) => dispatch({ type: 'flip', index })}
          label={t(`لوحة البطاقات: ${tileCount} بطاقة، ${state.rows} صفوف في ${state.columns} أعمدة`, `Tile board: ${tileCount} tiles, ${state.rows} rows of ${state.columns}`)}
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
        {t('استخدم الأسهم للتنقل بين البطاقات، ثم Enter أو المسافة لقلب البطاقة. زر «مسح» خارج اللوحة. Escape للإيقاف المؤقت.', 'Use the arrow keys to move between tiles, then Enter or Space to turn a tile. The Scan button is outside the board. Escape pauses.')}
      </p>
      <p className="sr-only" role="status" aria-live="polite">{message}</p>

      <OrientationGate active={gate.active} mission={`${t('ذاكرة القطع', 'Robo Pairs')} · ${t(levelInfo.name)}`} onPlayInPortrait={gate.playInPortrait} />
      <PairsPauseDialog
        mode={pauseMode}
        moves={state.turns}
        onResume={() => setPauseMode(null)}
        onRestart={onRestart}
        onSettings={(event) => openSettings(event.currentTarget)}
        onLeave={leave}
      />
      <PairsResultsDialog
        open={resultsOpen}
        result={outcome?.result}
        summary={outcome?.summary}
        rank={outcome?.rank}
        totalStars={outcome?.totalStars}
        targets={targets}
        levelName={levelInfo.name}
        persistent={persistent}
        onClose={() => setResultsOpen(false)}
        onNext={() => outcome?.summary.next && navigate(`/arcade/${GAME_ID}/${outcome.summary.next.id}`)}
        onReplay={onRestart}
        onBack={leave}
      />
      {finished && !resultsOpen && outcome && !league && (
        <div className="pairs__done">
          <p><ArcadeIcon name="check" size={18} /> {t('اكتمل المستوى.', 'Level complete.')}</p>
          <ArcadeButton variant="secondary" onClick={() => setResultsOpen(true)}>{t('عرض النتيجة', 'Show results')}</ArcadeButton>
        </div>
      )}
    </div>
  );
}
