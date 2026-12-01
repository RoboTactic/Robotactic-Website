import { useEffect, useReducer, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import CheckHistory from './CheckHistory';
import PartRow from './PartRow';
import { FaceLabRobot, KitDefinitions, Pedestal, Scanner } from './FaceLabArt';
import { FaceLabCoach, FaceLabPauseDialog, FaceLabResultsDialog } from './FaceLabParts';
import { CHECKS_AFTER_PREPOSITION, PARTS_COUNT, plural } from './facelabText';
import {
  FACELAB_LEVELS, FACELAB_PARTS, alreadyChecked, createFaceLabGame, faceLabReducer, starTargets, starsForChecks,
} from './rules';
import { ARCADE_LEVELS } from '../../data/games';
import { MAX_BEST_VALUE, getLevelStates } from '../../domain/progress';
import { createRng, randomSeed } from '../../services/rng';
import { formatDuration } from '../../services/stopwatch';
import { useArcade, useReducedMotion } from '../../state/useArcade';
import { useArcadeShell, useArcadeSound, useDocumentHidden, useStopwatch } from '../../hooks/useGameHooks';
import { useLanguage } from '../../../services/api/publicContentLanguage';

const GAME_ID = 'face-lab';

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
export default function FaceLabGame({ levelId, onRestart }) {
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

  const [state, dispatch] = useReducer(faceLabReducer, levelId, (id) => createFaceLabGame(id, createRng(randomSeed())));
  const [started, setStarted] = useState(false);
  const [pauseMode, setPauseMode] = useState(null); // null | 'pause' | 'leave'
  const [outcome, setOutcome] = useState(null);
  const [resultsOpen, setResultsOpen] = useState(false);
  const recorded = useRef(false);

  const won = state.phase === 'won';
  const paused = pauseMode !== null;
  const clock = useStopwatch(started && !won && !paused && !settingsOpen && !hidden);

  const bestScore = state.checks.reduce((best, item) => Math.max(best, item.correct), 0);
  const repeat = alreadyChecked(state);
  const last = state.checks.at(-1);
  const previous = state.checks.at(-2);

  useEffect(() => {
    document.documentElement.classList.add('rt-arcade-playing');
    return () => document.documentElement.classList.remove('rt-arcade-playing');
  }, []);

  useEffect(() => {
    if (hidden && started && !won) setPauseMode((mode) => mode ?? 'pause');
  }, [hidden, started, won]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented || won || paused || settingsOpen) return;
      if (document.querySelector('dialog[open]')) return;
      event.preventDefault();
      setPauseMode('pause');
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [won, paused, settingsOpen]);

  // One sound per check: the win, a higher total than the experiment before, or not.
  useEffect(() => {
    if (!state.event) return;
    if (state.event.type === 'won') playCue('win');
    else if (previous && last.correct > previous.correct) playCue('match');
    else playCue('miss');
  }, [state.seq]); // keyed on the event only: one cue per check

  useEffect(() => {
    if (!won || recorded.current) return undefined;
    recorded.current = true;
    const checks = state.checks.length;
    const timeMs = Math.min(MAX_BEST_VALUE, Math.max(1, Math.round(clock.read())));
    const stars = starsForChecks(levelId, checks);
    const result = { stars, checks, timeMs };
    const summary = actions.recordLevelResult(GAME_ID, levelId, { stars, bests: { checks, timeMs } });
    setOutcome({ result, summary });
    const timer = window.setTimeout(() => setResultsOpen(true), reduceMotion ? 250 : 1200);
    return () => window.clearTimeout(timer);
  }, [won]); // runs once, when the robot is decoded (the ref guards against repeats)

  const choose = (part, option) => { setStarted(true); dispatch({ type: 'choose', part, option }); playCue('flip'); };
  const check = () => { if (repeat || won) return; setStarted(true); dispatch({ type: 'check', atMs: clock.read() }); };
  const leave = () => navigate(`/arcade/${GAME_ID}`);
  const requestLeave = () => { if (started && !won) setPauseMode('leave'); else leave(); };

  const message = coachLine({ state, paused, t, language });
  const improved = Boolean(previous && last && last.correct > previous.correct);
  // The mascot reacts to the total only: pleased when it rises, thinking when it doesn't.
  const expression = paused ? 'off' : won || !last || improved || !previous ? 'calm' : 'thinking';
  const reaction = won ? 'won' : improved ? 'up' : null;
  const winningRobot = won ? last.robot : null;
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
          <div><dt>{t('الفحوص', 'Checks')}</dt><dd>{state.checks.length}</dd></div>
          <div><dt>{t('أعلى نتيجة', 'Best score')}</dt><dd><bdi>{bestScore}/{state.partCount}</bdi></dd></div>
          <div><dt>{t('الوقت', 'Time')}</dt><dd><bdi>{formatDuration(clock.elapsed)}</bdi></dd></div>
        </dl>
        <div className="fl-hud__controls">
          <ArcadeButton variant="quiet" icon={record.settings.sound ? 'soundOn' : 'soundOff'} role="switch" aria-checked={record.settings.sound}
            label={t('الصوت', 'Sound')} onClick={() => actions.setSound(!record.settings.sound)} />
          {won
            ? <ArcadeButton variant="quiet" icon="check" label={t('عرض النتيجة', 'Show results')} onClick={() => setResultsOpen(true)} disabled={!outcome} />
            : <ArcadeButton variant="quiet" icon="pause" label={t('إيقاف مؤقت', 'Pause')} aria-haspopup="dialog" onClick={() => setPauseMode('pause')} />}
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
          <ArcadeButton variant="primary" size="lg" icon="flask" className="fl-check-button" onClick={check} disabled={repeat || won}
            aria-describedby={repeat && !won ? 'fl-repeat' : undefined}>
            {t('افحص', 'Check')}
          </ArcadeButton>
          {repeat && !won && <p id="fl-repeat" className="fl-check__hint">{t('فحصت هذا الروبوت من قبل. غيّر جزءًا أولًا.', 'You already checked this robot. Change a part first.')}</p>}
        </div>

        <FaceLabCoach expression={expression} message={message} reaction={reaction} reactionKey={state.seq}
          reduceMotion={reduceMotion} bestChecks={bestChecks} threeStarChecks={targets.three} />

        <section className="fl__parts" aria-labelledby="fl-parts-title">
          <h2 id="fl-parts-title" className="fl__section-title">{t(`جهّز روبوتك: ${plural(language, state.partCount, PARTS_COUNT)}`, `Set up your robot: ${plural(language, state.partCount, PARTS_COUNT)}`)}</h2>
          <div className="fl__rows">
            {Object.entries(level.parts).map(([part, options]) => (
              <PartRow key={part} part={part} options={options} chosen={state.robot[part]} led={state.robot.led} disabled={won} onChoose={choose} />
            ))}
          </div>
        </section>

        <section className="fl__history" aria-labelledby="fl-history-title">
          <h2 id="fl-history-title" className="fl__section-title">{t('دفتر المختبر: تجاربك', 'Lab notebook: your experiments')}</h2>
          <CheckHistory checks={state.checks} partCount={state.partCount} />
        </section>
      </div>

      <p className="sr-only" role="status" aria-live="polite">{last ? `${t(`الفحص ${state.checks.length}:`, `Check ${state.checks.length}:`)} ${message}` : ''}</p>

      {won && !resultsOpen && outcome && (
        <div className="fl__done">
          <p><ArcadeIcon name="check" size={18} /> {t('تم فكّ الشفرة.', 'Robot decoded.')}</p>
          <ArcadeButton variant="secondary" onClick={() => setResultsOpen(true)}>{t('عرض النتيجة', 'Show results')}</ArcadeButton>
        </div>
      )}

      <FaceLabPauseDialog mode={pauseMode} checks={state.checks.length} onResume={() => setPauseMode(null)} onRestart={onRestart}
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
        onReplay={onRestart}
        onBack={leave}
      />
    </div>
  );
}
