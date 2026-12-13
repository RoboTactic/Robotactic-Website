import { useEffect, useRef } from 'react';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeDialog from '../../components/ArcadeDialog/ArcadeDialog';
import Badge from '../../components/Badge/Badge';
import Mascot from '../../components/Mascot/Mascot';
import Stars from '../../components/Stars/Stars';
import { FaceLabRobot, KIT_STATUS } from './FaceLabArt';
import { MAX_STARS_PER_LEVEL } from '../../domain/progress';
import { CHECKS, CHECKS_AFTER_PREPOSITION, plural } from './facelabText';
import { formatDuration } from '../../services/stopwatch';
import { useLanguage } from '../../../services/api/publicContentLanguage';

/*
  The mascot beside the lab (never over a control). It reacts to the total score only, with
  approved LED faces: calm ^ ^ (a higher total, the win), thinking ? ? (the total did not rise),
  off (paused), and hops once when the total rises or on the win, when motion is allowed.
*/
export function FaceLabCoach({ expression, message, reaction, reactionKey, reduceMotion, bestChecks, threeStarChecks }) {
  const { t } = useLanguage();
  const mascotRef = useRef(null);
  useEffect(() => {
    const element = mascotRef.current;
    if (!reaction || reduceMotion || !element?.animate) return undefined;
    const animation = element.animate(
      [{ transform: 'translateY(0)' }, { transform: `translateY(${reaction === 'won' ? '-10%' : '-5%'})` }, { transform: 'translateY(0)' }],
      { duration: reaction === 'won' ? 560 : 380, easing: 'cubic-bezier(.22, 1, .36, 1)' },
    );
    return () => animation.cancel();
  }, [reaction, reactionKey, reduceMotion]);

  return (
    <aside className="fl-coach" aria-label={t('مرشد المختبر', 'Lab guide')}>
      <div className="fl-coach__mascot" ref={mascotRef}><Mascot expression={expression} /></div>
      <div className="fl-coach__talk">
        <p className="fl-coach__bubble" aria-hidden="true">{message}</p>
        <dl className="fl-coach__targets">
          <div><dt>{t('أفضل نتيجة', 'Best')}</dt><dd>{bestChecks ?? '—'}</dd></div>
          <div><dt>{t('3 نجوم عند', '3 stars at')}</dt><dd><bdi>≤ {threeStarChecks}</bdi></dd></div>
        </dl>
        {KIT_STATUS !== 'final' && (
          <Badge tone="dev" icon="flask" className="fl-coach__art-note">{t('رسوم الروبوتات: إطارات أسلوبية · ليست نهائية', 'Robot art: style frames · not final')}</Badge>
        )}
      </div>
    </aside>
  );
}

/* Pause and leave confirmation (Escape = resume / keep playing). */
export function FaceLabPauseDialog({ mode, checks, onResume, onRestart, onSettings, onLeave }) {
  const { t, language } = useLanguage();
  const resumeRef = useRef(null);
  const leaving = mode === 'leave';
  return (
    <ArcadeDialog open={Boolean(mode)} onCancel={onResume} labelledBy="fl-pause-title" describedBy="fl-pause-text" initialFocus={resumeRef} className="fl-dialog">
      <h2 id="fl-pause-title" className="arc-dialog__title">{leaving ? t('هل تغادر هذه التجربة؟', 'Leave this experiment?') : t('المختبر متوقف', 'Paused')}</h2>
      <p id="fl-pause-text" className="arc-dialog__text">
        {leaving
          ? t('لن تُحفظ فحوص هذه الجولة. يبقى تقدّمك السابق كما هو.', 'This round’s checks won’t be saved. Your earlier progress stays as it is.')
          : t(`الوقت متوقف. فحوصك حتى الآن: ${plural(language, checks, CHECKS)}.`, `The clock is stopped. Checks so far: ${plural(language, checks, CHECKS)}.`)}
      </p>
      <div className="arc-dialog__actions">
        <ArcadeButton ref={resumeRef} variant="primary" icon="play" onClick={onResume}>{leaving ? t('تابع التجربة', 'Keep going') : t('استئناف', 'Resume')}</ArcadeButton>
        {!leaving && <ArcadeButton variant="secondary" icon="reset" onClick={onRestart}>{t('روبوت جديد', 'New robot')}</ArcadeButton>}
        {!leaving && <ArcadeButton variant="secondary" icon="settings" onClick={onSettings}>{t('الإعدادات', 'Settings')}</ArcadeButton>}
        <ArcadeButton variant="quiet" icon="back" iconClassName="arc-flip-rtl" onClick={onLeave}>{t('غادر المختبر', 'Leave the lab')}</ArcadeButton>
      </div>
    </ArcadeDialog>
  );
}

const HEADINGS = {
  3: ['فكّ شفرة بارع!', 'Brilliant decoding!'],
  2: ['تحليل رائع!', 'Great analysis!'],
  1: ['تم فكّ الشفرة!', 'Robot decoded!'],
};

/* Results: the decoded robot, stars, checks and time, new bests, unlocks and what is next. */
export function FaceLabResultsDialog({ open, result, summary, robot, targets, levelName, persistent, onClose, onNext, onReplay, onBack }) {
  const { t, language } = useLanguage();
  const mainRef = useRef(null);
  if (!result) return null;
  const isNewBest = (key) => summary?.newBests.includes(key);
  const hasNext = Boolean(summary?.next?.unlocked);
  return (
    <ArcadeDialog open={open} onCancel={onClose} labelledBy="fl-results-title" describedBy="fl-results-summary" initialFocus={mainRef} className="fl-dialog fl-results">
      <p className="arc-overline">{t(`مختبر الوجوه · ${t(levelName)}`, `Face Lab · ${t(levelName)}`)}</p>
      <h2 id="fl-results-title" className="arc-dialog__title fl-results__title">{t(HEADINGS[result.stars])}</h2>
      {robot && <div className="fl-results__robot"><FaceLabRobot robot={robot} label={t('الروبوت الذي فككت شفرته', 'The robot you decoded')} /></div>}
      <Stars count={result.stars} max={MAX_STARS_PER_LEVEL} size={40} className="fl-results__stars"
        label={t(`${result.stars} من ${MAX_STARS_PER_LEVEL} نجوم`, `${result.stars} of ${MAX_STARS_PER_LEVEL} stars`)} />
      <p id="fl-results-summary" className="arc-dialog__text">
        {result.stars < 3
          ? t(`فككت الشفرة في ${plural(language, result.checks, CHECKS_AFTER_PREPOSITION)}. للحصول على 3 نجوم: ${plural(language, targets.three, CHECKS)} أو أقل.`,
            `Decoded in ${plural(language, result.checks, CHECKS)}. For 3 stars: ${plural(language, targets.three, CHECKS)} or fewer.`)
            : t(`فككت الشفرة في ${plural(language, result.checks, CHECKS_AFTER_PREPOSITION)}.`, `Decoded in ${plural(language, result.checks, CHECKS)}.`)}
      </p>
      <dl className="fl-results__stats">
        <div><dt>{t('الفحوص', 'Checks')}</dt><dd>{result.checks}{isNewBest('checks') && <Badge tone="brand">{t('أفضل نتيجة جديدة', 'New best')}</Badge>}</dd></div>
        <div><dt>{t('الوقت', 'Time')}</dt><dd><bdi>{formatDuration(result.timeMs)}</bdi>{isNewBest('timeMs') && <Badge tone="brand">{t('أسرع وقت جديد', 'New fastest')}</Badge>}</dd></div>
      </dl>
      {summary?.unlocked && <p className="fl-results__unlock" role="note">{t(`فُتح مستوى «${t(summary.unlocked.name)}»!`, `${t(summary.unlocked.name)} is now unlocked!`)}</p>}
      {!persistent && <p className="arc-dialog__text fl-results__unsaved">{t('لم يُحفظ هذا التقدّم لأن المتصفح لا يسمح بالحفظ الآن؛ يبقى حتى تغادر الصفحة.', 'This progress isn’t saved because the browser won’t allow it right now; it lasts until you leave the page.')}</p>}
      <div className="arc-dialog__actions fl-results__actions">
        {hasNext && <ArcadeButton ref={mainRef} variant="primary" icon="next" iconClassName="arc-flip-rtl" onClick={onNext}>{t(`المستوى التالي: ${t(summary.next.name)}`, `Next level: ${t(summary.next.name)}`)}</ArcadeButton>}
        <ArcadeButton ref={hasNext ? undefined : mainRef} variant={hasNext ? 'secondary' : 'primary'} icon="reset" onClick={onReplay}>{t('روبوت جديد', 'New robot')}</ArcadeButton>
        <ArcadeButton variant="quiet" icon="back" iconClassName="arc-flip-rtl" onClick={onBack}>{t('مختبر الوجوه', 'Face Lab')}</ArcadeButton>
      </div>
    </ArcadeDialog>
  );
}
