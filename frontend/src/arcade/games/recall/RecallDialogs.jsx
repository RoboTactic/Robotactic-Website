import { useRef } from 'react';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeDialog from '../../components/ArcadeDialog/ArcadeDialog';
import Badge from '../../components/Badge/Badge';
import Stars from '../../components/Stars/Stars';
import { MAX_STARS_PER_LEVEL } from '../../domain/progress';
import { formatDuration } from '../../services/stopwatch';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import { ACCURACY_POINTS, RECALL_POINTS, SCORE_MAX, SPEED_POINTS, STAR_SCORES } from './rules';

const GAME_NAME = ['تحدّي التذكّر', 'Robo Recall'];
const seconds = (ms) => (ms / 1000).toFixed(1);

/*
  Pause (and leave confirmation), owned by the round screen.
  mode 'pause': Resume · Restart · Settings · Leave.  mode 'leave': Keep playing · Leave.
  Escape means Resume / Keep playing.
*/
export function RecallPauseDialog({ mode, round, rounds, onResume, onRestart, onSettings, onLeave }) {
  const { t } = useLanguage();
  const resumeRef = useRef(null);
  const leaving = mode === 'leave';
  return (
    <ArcadeDialog open={Boolean(mode)} onCancel={onResume} labelledBy="recall-pause-title" describedBy="recall-pause-text" initialFocus={resumeRef} className="recall-dialog">
      <h2 id="recall-pause-title" className="arc-dialog__title">{leaving ? t('هل تغادر هذا التحدّي؟', 'Leave this challenge?') : t('اللعبة متوقفة', 'Paused')}</h2>
      <p id="recall-pause-text" className="arc-dialog__text">
        {leaving
          ? t('لن يُحفظ هذا التحدّي. يبقى تقدّمك السابق كما هو.', 'This challenge won’t be saved. Your earlier progress stays as it is.')
          : t(`الوقت متوقف واللوحات مخفية. أنت في الجولة ${round} من ${rounds}؛ إن أوقفت أثناء العرض يعيده الروبوت من أوله.`,
            `The clock is stopped and the panels are hidden. You are on round ${round} of ${rounds}; a pause during the demo replays it from the start.`)}
      </p>
      <div className="arc-dialog__actions recall-dialog__actions">
        <ArcadeButton ref={resumeRef} variant="primary" icon="play" onClick={onResume}>{leaving ? t('تابع اللعب', 'Keep playing') : t('استئناف', 'Resume')}</ArcadeButton>
        {!leaving && <ArcadeButton variant="secondary" icon="reset" onClick={onRestart}>{t('أعد التحدّي نفسه', 'Restart this challenge')}</ArcadeButton>}
        {!leaving && <ArcadeButton variant="secondary" icon="settings" onClick={onSettings}>{t('الإعدادات', 'Settings')}</ArcadeButton>}
        <ArcadeButton variant="quiet" icon="back" iconClassName="arc-flip-rtl" onClick={onLeave}>{t('غادر اللعبة', 'Leave game')}</ArcadeButton>
      </div>
    </ArcadeDialog>
  );
}

const HEADINGS = {
  3: ['ذاكرة فولاذية!', 'Steel-trap memory!'],
  2: ['تذكّر رائع!', 'Great recall!'],
  1: ['اكتمل التحدّي!', 'Challenge complete!'],
  0: ['انتهت المحاولات', 'Out of lives'],
};

/* The challenge's result: stars, the score and where it came from, the bests, and what to do next.
   A challenge that ran out of lives shows how far it got, earns no stars and saves nothing. */
export function RecallResultsDialog({ open, result, summary, levelName, persistent, onClose, onNext, onReplay, onNew, onBack }) {
  const { t } = useLanguage();
  const mainRef = useRef(null);
  if (!result) return null;
  const done = result.completed;
  const isNewBest = (key) => summary?.newBests.includes(key);
  const hasNext = done && Boolean(summary?.next?.unlocked);
  const advice = !done
    ? t(`أعدت ${result.recalled} من أصل ${result.total} في الجولات التي أكملتها. أكمل كل الجولات لتربح النجوم.`, `You repeated ${result.recalled} of ${result.total} signals in the rounds you cleared. Clear every round to earn stars.`)
    : result.stars === 3
      ? t('بلا أخطاء تقريبًا وبردّ سريع.', 'Sharp replies and almost no mistakes.')
      : result.mistakes > 0
        ? t(`كلّفتك الأخطاء بعض النقاط (عددها ${result.mistakes}). للحصول على 3 نجوم: ${STAR_SCORES.three} نقطة أو أكثر.`, `Mistakes (${result.mistakes}) cost some points. For 3 stars: ${STAR_SCORES.three} points or more.`)
        : t(`أجبت بلا أخطاء؛ ردّ أسرع قليلًا لتصل إلى ${STAR_SCORES.three} نقطة.`, `No mistakes; reply a little faster to reach ${STAR_SCORES.three} points.`);
  return (
    <ArcadeDialog open={open} onCancel={onClose} labelledBy="recall-results-title" describedBy="recall-results-summary" initialFocus={mainRef} className="recall-dialog recall-results" >
      <p className="arc-overline">{t(`${t(GAME_NAME)} · ${t(levelName)}`, `${t(GAME_NAME)} · ${t(levelName)}`)}</p>
      <h2 id="recall-results-title" className="arc-dialog__title recall-results__title">{t(HEADINGS[result.stars])}</h2>
      {done && <Stars count={result.stars} max={MAX_STARS_PER_LEVEL} size={40} className="recall-results__stars" label={t(`${result.stars} من ${MAX_STARS_PER_LEVEL} نجوم`, `${result.stars} of ${MAX_STARS_PER_LEVEL} stars`)} />}
      <p className="recall-results__score">
        <strong><bdi>{result.score}</bdi></strong>
        <span>{t(`من ${SCORE_MAX} نقطة`, `of ${SCORE_MAX} points`)}</span>
        {done && isNewBest('score') && <Badge tone="brand">{t('أفضل نتيجة جديدة', 'New best')}</Badge>}
      </p>
      <p id="recall-results-summary" className="arc-dialog__text">{advice}</p>
      <dl className="recall-results__parts">
        <div><dt>{t(`التذكّر (الإشارات: ${result.recalled} من ${result.total})`, `Recall (signals: ${result.recalled} of ${result.total})`)}</dt><dd><bdi>{result.recallPoints} / {RECALL_POINTS}</bdi></dd></div>
        <div><dt>{t(`الدقة (الأخطاء: ${result.mistakes})`, `Accuracy (mistakes: ${result.mistakes})`)}</dt><dd><bdi>{result.accuracyPoints} / {ACCURACY_POINTS}</bdi></dd></div>
        <div><dt>{t('سرعة الردّ', 'Reply speed')}: <bdi>{seconds(result.averageMs)}</bdi> {t('ث للإشارة', 's per signal')}</dt><dd><bdi>{result.speedPoints} / {SPEED_POINTS}</bdi></dd></div>
        <div><dt>{t('الوقت', 'Time')}: <bdi>{formatDuration(result.timeMs)}</bdi>{done && isNewBest('timeMs') && <Badge tone="brand">{t('أسرع وقت جديد', 'New fastest')}</Badge>}</dt><dd aria-hidden="true" /></div>
      </dl>
      {summary?.unlocked && <p className="recall-results__unlock" role="note">{t(`فُتح مستوى «${t(summary.unlocked.name)}»!`, `${t(summary.unlocked.name)} is now unlocked!`)}</p>}
      {done && !persistent && (
        <p className="arc-dialog__text recall-results__unsaved">{t('لم يُحفظ هذا التقدّم لأن المتصفح لا يسمح بالحفظ الآن؛ يبقى حتى تغادر الصفحة.', 'This progress isn’t saved because the browser won’t allow it right now; it lasts until you leave the page.')}</p>
      )}
      <div className="arc-dialog__actions recall-dialog__actions">
        {hasNext && <ArcadeButton ref={mainRef} variant="primary" icon="next" iconClassName="arc-flip-rtl" onClick={onNext}>{t(`المستوى التالي: ${t(summary.next.name)}`, `Next level: ${t(summary.next.name)}`)}</ArcadeButton>}
        {!done && <ArcadeButton ref={mainRef} variant="primary" icon="reset" onClick={onReplay}>{t('أعد التسلسل نفسه', 'Same sequence again')}</ArcadeButton>}
        <ArcadeButton ref={done && !hasNext ? mainRef : undefined} variant={done && !hasNext ? 'primary' : 'secondary'} icon="play" onClick={onNew}>{t('تسلسل جديد', 'New sequence')}</ArcadeButton>
        <ArcadeButton variant="quiet" icon="back" iconClassName="arc-flip-rtl" onClick={onBack}>{t(GAME_NAME)}</ArcadeButton>
      </div>
    </ArcadeDialog>
  );
}
