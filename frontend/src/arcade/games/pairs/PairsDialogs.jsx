import { useRef } from 'react';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeDialog from '../../components/ArcadeDialog/ArcadeDialog';
import Badge from '../../components/Badge/Badge';
import Stars from '../../components/Stars/Stars';
import { MAX_STARS_PER_LEVEL } from '../../domain/progress';
import { MOVES, plural } from '../../services/plural';
import { formatDuration } from '../../services/stopwatch';
import { useLanguage } from '../../../services/api/publicContentLanguage';

/*
  Pause (and leave confirmation) and results, both owned by the game screen.
  mode 'pause': Resume · Restart · Settings · Leave.  mode 'leave': Keep playing · Leave.
  Escape means Resume / Keep playing.
*/
export function PairsPauseDialog({ mode, moves, onResume, onRestart, onSettings, onLeave }) {
  const { t, language } = useLanguage();
  const resumeRef = useRef(null);
  const leaving = mode === 'leave';
  return (
    <ArcadeDialog open={Boolean(mode)} onCancel={onResume} labelledBy="pairs-pause-title" describedBy="pairs-pause-text" initialFocus={resumeRef} className="pairs-dialog">
      <h2 id="pairs-pause-title" className="arc-dialog__title">{leaving ? t('هل تغادر هذه الجولة؟', 'Leave this round?') : t('اللعبة متوقفة', 'Paused')}</h2>
      <p id="pairs-pause-text" className="arc-dialog__text">
        {leaving
          ? t('لن تُحفظ حركات هذه الجولة. يبقى تقدّمك السابق كما هو.', 'This round’s moves won’t be saved. Your earlier progress stays as it is.')
          : t(`الوقت متوقف. حركاتك حتى الآن: ${plural(language, moves, MOVES)}.`, `The clock is stopped. Moves so far: ${plural(language, moves, MOVES)}.`)}
      </p>
      <div className="arc-dialog__actions pairs-dialog__actions">
        <ArcadeButton ref={resumeRef} variant="primary" icon="play" onClick={onResume}>{leaving ? t('تابع اللعب', 'Keep playing') : t('استئناف', 'Resume')}</ArcadeButton>
        {!leaving && <ArcadeButton variant="secondary" icon="reset" onClick={onRestart}>{t('ابدأ من جديد', 'Restart')}</ArcadeButton>}
        {!leaving && <ArcadeButton variant="secondary" icon="settings" onClick={onSettings}>{t('الإعدادات', 'Settings')}</ArcadeButton>}
        <ArcadeButton variant="quiet" icon="back" iconClassName="arc-flip-rtl" onClick={onLeave}>{t('غادر اللعبة', 'Leave game')}</ArcadeButton>
      </div>
    </ArcadeDialog>
  );
}

const HEADINGS = {
  3: ['ذاكرة مثالية!', 'Perfect memory!'],
  2: ['مطابقة رائعة!', 'Great matching!'],
  1: ['وجدت كل الأزواج!', 'All pairs found!'],
};

export function PairsResultsDialog({ open, result, summary, targets, levelName, persistent, onClose, onNext, onReplay, onBack }) {
  const { t, language } = useLanguage();
  const mainRef = useRef(null);
  if (!result) return null;
  const isNewBest = (key) => summary?.newBests.includes(key);
  const hasNext = Boolean(summary?.next?.unlocked); // every finished round earns a star, so the next level is open
  return (
    <ArcadeDialog open={open} onCancel={onClose} labelledBy="pairs-results-title" describedBy="pairs-results-summary" initialFocus={mainRef} className="pairs-dialog pairs-results">
      <p className="arc-overline">{t(`ذاكرة القطع · ${t(levelName)}`, `Robo Pairs · ${t(levelName)}`)}</p>
      <h2 id="pairs-results-title" className="arc-dialog__title pairs-results__title">{t(HEADINGS[result.stars])}</h2>
      <Stars count={result.stars} max={MAX_STARS_PER_LEVEL} size={40} className="pairs-results__stars"
        label={t(`${result.stars} من ${MAX_STARS_PER_LEVEL} نجوم`, `${result.stars} of ${MAX_STARS_PER_LEVEL} stars`)} />
      <p id="pairs-results-summary" className="arc-dialog__text">
        {result.stars < 3
          ? t(`أنهيت في ${plural(language, result.moves, MOVES)}. للحصول على 3 نجوم: ${plural(language, targets.three, MOVES)} أو أقل.`,
            `You finished in ${plural(language, result.moves, MOVES)}. For 3 stars: ${plural(language, targets.three, MOVES)} or fewer.`)
          : t(`أنهيت في ${plural(language, result.moves, MOVES)}.`, `You finished in ${plural(language, result.moves, MOVES)}.`)}
      </p>
      <dl className="pairs-results__stats">
        <div><dt>{t('الحركات', 'Moves')}</dt><dd>{result.moves}{isNewBest('moves') && <Badge tone="brand">{t('أفضل نتيجة جديدة', 'New best')}</Badge>}</dd></div>
        <div><dt>{t('الوقت', 'Time')}</dt><dd><bdi>{formatDuration(result.timeMs)}</bdi>{isNewBest('timeMs') && <Badge tone="brand">{t('أسرع وقت جديد', 'New fastest')}</Badge>}</dd></div>
        <div><dt>{t('الدقة', 'Accuracy')}</dt><dd><bdi>{result.accuracy}%</bdi></dd></div>
      </dl>
      {summary?.unlocked && (
        <p className="pairs-results__unlock" role="note">{t(`فُتح مستوى «${t(summary.unlocked.name)}»!`, `${t(summary.unlocked.name)} is now unlocked!`)}</p>
      )}
      {!persistent && (
        <p className="arc-dialog__text pairs-results__unsaved">{t('لم يُحفظ هذا التقدّم لأن المتصفح لا يسمح بالحفظ الآن؛ يبقى حتى تغادر الصفحة.', 'This progress isn’t saved because the browser won’t allow it right now; it lasts until you leave the page.')}</p>
      )}
      <div className="arc-dialog__actions pairs-dialog__actions">
        {hasNext && <ArcadeButton ref={mainRef} variant="primary" icon="next" iconClassName="arc-flip-rtl" onClick={onNext}>{t(`المستوى التالي: ${t(summary.next.name)}`, `Next level: ${t(summary.next.name)}`)}</ArcadeButton>}
        <ArcadeButton ref={hasNext ? undefined : mainRef} variant={hasNext ? 'secondary' : 'primary'} icon="reset" onClick={onReplay}>{t('العب مرة أخرى', 'Play again')}</ArcadeButton>
        <ArcadeButton variant="quiet" icon="back" iconClassName="arc-flip-rtl" onClick={onBack}>{t('ذاكرة القطع', 'Robo Pairs')}</ArcadeButton>
      </div>
    </ArcadeDialog>
  );
}
