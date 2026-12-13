import { useRef } from 'react';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeDialog from '../../components/ArcadeDialog/ArcadeDialog';
import Badge from '../../components/Badge/Badge';
import Stars from '../../components/Stars/Stars';
import { MAX_STARS_PER_LEVEL } from '../../domain/progress';
import { MOVES, plural } from '../../services/plural';
import { formatDuration } from '../../services/stopwatch';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import { CLEAR_POINTS, MOVE_POINTS, SCORE_MAX, STAR_SCORES, TIME_POINTS } from './rules';

const GAME_NAME = ['سباق الدوائر', 'Circuit Rush'];

/*
  Pause (and leave confirmation), owned by the round screen.
  mode 'pause': Resume · Restart · Settings · Leave.  mode 'leave': Keep playing · Leave.
  Escape means Resume / Keep playing.
*/
export function CircuitPauseDialog({ mode, moves, onResume, onRestart, onSettings, onLeave }) {
  const { t, language } = useLanguage();
  const resumeRef = useRef(null);
  const leaving = mode === 'leave';
  return (
    <ArcadeDialog open={Boolean(mode)} onCancel={onResume} labelledBy="circuit-pause-title" describedBy="circuit-pause-text" initialFocus={resumeRef} className="circuit-dialog">
      <h2 id="circuit-pause-title" className="arc-dialog__title">{leaving ? t('هل تغادر هذه الجولة؟', 'Leave this round?') : t('اللعبة متوقفة', 'Paused')}</h2>
      <p id="circuit-pause-text" className="arc-dialog__text">
        {leaving
          ? t('لن تُحفظ هذه الجولة. يبقى تقدّمك السابق كما هو.', 'This round won’t be saved. Your earlier progress stays as it is.')
          : t(`الوقت متوقف، واللوحة مخفية حتى تعود. حركاتك حتى الآن: ${plural(language, moves, MOVES)}.`, `The clock is stopped and the board is hidden until you return. Moves so far: ${plural(language, moves, MOVES)}.`)}
      </p>
      <div className="arc-dialog__actions circuit-dialog__actions">
        <ArcadeButton ref={resumeRef} variant="primary" icon="play" onClick={onResume}>{leaving ? t('تابع اللعب', 'Keep playing') : t('استئناف', 'Resume')}</ArcadeButton>
        {!leaving && <ArcadeButton variant="secondary" icon="reset" onClick={onRestart}>{t('ابدأ اللوحة من جديد', 'Restart this board')}</ArcadeButton>}
        {!leaving && <ArcadeButton variant="secondary" icon="settings" onClick={onSettings}>{t('الإعدادات', 'Settings')}</ArcadeButton>}
        <ArcadeButton variant="quiet" icon="back" iconClassName="arc-flip-rtl" onClick={onLeave}>{t('غادر اللعبة', 'Leave game')}</ArcadeButton>
      </div>
    </ArcadeDialog>
  );
}

const HEADINGS = {
  3: ['دائرة مثالية!', 'Perfect circuit!'],
  2: ['توصيل رائع!', 'Great wiring!'],
  1: ['وصلت الطاقة!', 'Power delivered!'],
};

/* The round's result: stars, the score and where it came from, the bests, and what to do next. */
export function CircuitResultsDialog({ open, result, summary, levelName, persistent, onClose, onNext, onReplay, onBack }) {
  const { t, language } = useLanguage();
  const mainRef = useRef(null);
  if (!result) return null;
  const isNewBest = (key) => summary?.newBests.includes(key);
  const hasNext = Boolean(summary?.next?.unlocked);
  const moves = (count) => plural(language, count, MOVES);
  const advice = result.stars === 3
    ? t('أداء كامل في الحركات والوقت.', 'Top marks for moves and time.')
    : result.extra > 0
      ? t(`استخدمت ${moves(result.extra)} أكثر من أقل عدد ممكن. للحصول على 3 نجوم: ${STAR_SCORES.three} نقطة أو أكثر.`, `You used ${moves(result.extra)} more than the fewest possible. For 3 stars: ${STAR_SCORES.three} points or more.`)
      : t(`حركاتك مثالية؛ أسرِع قليلًا لتصل إلى ${STAR_SCORES.three} نقطة.`, `Your moves were perfect; be a little quicker to reach ${STAR_SCORES.three} points.`);
  return (
    <ArcadeDialog open={open} onCancel={onClose} labelledBy="circuit-results-title" describedBy="circuit-results-summary" initialFocus={mainRef} className="circuit-dialog circuit-results">
      <p className="arc-overline">{t(`${t(GAME_NAME)} · ${t(levelName)}`, `${t(GAME_NAME)} · ${t(levelName)}`)}</p>
      <h2 id="circuit-results-title" className="arc-dialog__title circuit-results__title">{t(HEADINGS[result.stars])}</h2>
      <Stars count={result.stars} max={MAX_STARS_PER_LEVEL} size={40} className="circuit-results__stars"
        label={t(`${result.stars} من ${MAX_STARS_PER_LEVEL} نجوم`, `${result.stars} of ${MAX_STARS_PER_LEVEL} stars`)} />
      <p className="circuit-results__score">
        <strong><bdi>{result.score}</bdi></strong>
        <span>{t(`من ${SCORE_MAX} نقطة`, `of ${SCORE_MAX} points`)}</span>
        {isNewBest('score') && <Badge tone="brand">{t('أفضل نتيجة جديدة', 'New best')}</Badge>}
      </p>
      <p id="circuit-results-summary" className="arc-dialog__text">{advice}</p>
      <dl className="circuit-results__parts">
        <div><dt>{t('توصيل النواة', 'Core powered')}</dt><dd><bdi>{CLEAR_POINTS} / {CLEAR_POINTS}</bdi></dd></div>
        <div><dt>{t(`الحركات: ${result.moves} (أقل عدد ${result.par})`, `Moves: ${result.moves} (fewest ${result.par})`)}</dt><dd><bdi>{result.movePoints} / {MOVE_POINTS}</bdi></dd></div>
        <div>
          <dt>{t('الوقت', 'Time')}: <bdi>{formatDuration(result.timeMs)}</bdi>{isNewBest('timeMs') && <Badge tone="brand">{t('أسرع وقت جديد', 'New fastest')}</Badge>}</dt>
          <dd><bdi>{result.timePoints} / {TIME_POINTS}</bdi></dd>
        </div>
      </dl>
      {summary?.unlocked && (
        <p className="circuit-results__unlock" role="note">{t(`فُتح مستوى «${t(summary.unlocked.name)}»!`, `${t(summary.unlocked.name)} is now unlocked!`)}</p>
      )}
      {!persistent && (
        <p className="arc-dialog__text circuit-results__unsaved">{t('لم يُحفظ هذا التقدّم لأن المتصفح لا يسمح بالحفظ الآن؛ يبقى حتى تغادر الصفحة.', 'This progress isn’t saved because the browser won’t allow it right now; it lasts until you leave the page.')}</p>
      )}
      <div className="arc-dialog__actions circuit-dialog__actions">
        {hasNext && <ArcadeButton ref={mainRef} variant="primary" icon="next" iconClassName="arc-flip-rtl" onClick={onNext}>{t(`المستوى التالي: ${t(summary.next.name)}`, `Next level: ${t(summary.next.name)}`)}</ArcadeButton>}
        <ArcadeButton ref={hasNext ? undefined : mainRef} variant={hasNext ? 'secondary' : 'primary'} icon="reset" onClick={onReplay}>{t('لوحة جديدة', 'New board')}</ArcadeButton>
        <ArcadeButton variant="quiet" icon="back" iconClassName="arc-flip-rtl" onClick={onBack}>{t(GAME_NAME)}</ArcadeButton>
      </div>
    </ArcadeDialog>
  );
}
