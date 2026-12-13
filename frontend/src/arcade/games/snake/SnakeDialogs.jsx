import { useRef } from 'react';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeDialog from '../../components/ArcadeDialog/ArcadeDialog';
import Badge from '../../components/Badge/Badge';
import Stars from '../../components/Stars/Stars';
import { MAX_STARS_PER_LEVEL } from '../../domain/progress';
import { formatDuration } from '../../services/stopwatch';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import { COMPLETION_BONUS, ENERGY_POINTS, QUICK_BONUS, STAR_SHARES } from './rules';

const GAME_NAME = ['أفعى الروبوت', 'Robo Snake'];
const percent = (share) => Math.round(share * 100);

/*
  Pause (and leave confirmation), owned by the round screen.
  mode 'pause': Resume · Restart · Settings · Leave.  mode 'leave': Keep playing · Leave.
  Escape means Resume / Keep playing.
*/
export function SnakePauseDialog({ mode, collected, target, onResume, onRestart, onSettings, onLeave }) {
  const { t } = useLanguage();
  const resumeRef = useRef(null);
  const leaving = mode === 'leave';
  return (
    <ArcadeDialog open={Boolean(mode)} onCancel={onResume} labelledBy="snake-pause-title" describedBy="snake-pause-text" initialFocus={resumeRef} className="snake-dialog">
      <h2 id="snake-pause-title" className="arc-dialog__title">{leaving ? t('هل تغادر هذه الجولة؟', 'Leave this round?') : t('اللعبة متوقفة', 'Paused')}</h2>
      <p id="snake-pause-text" className="arc-dialog__text">
        {leaving
          ? t('لن تُحفظ هذه الجولة. يبقى تقدّمك السابق كما هو.', 'This round won’t be saved. Your earlier progress stays as it is.')
          : t(`الأفعى واقفة والوقت متوقف. جمعت ${collected} من ${target} كرات طاقة.`, `The snake is holding still and the clock is stopped. You have ${collected} of ${target} energy orbs.`)}
      </p>
      <div className="arc-dialog__actions snake-dialog__actions">
        <ArcadeButton ref={resumeRef} variant="primary" icon="play" onClick={onResume}>{leaving ? t('تابع اللعب', 'Keep playing') : t('استئناف', 'Resume')}</ArcadeButton>
        {!leaving && <ArcadeButton variant="secondary" icon="reset" onClick={onRestart}>{t('أعد الجولة', 'Restart the round')}</ArcadeButton>}
        {!leaving && <ArcadeButton variant="secondary" icon="settings" onClick={onSettings}>{t('الإعدادات', 'Settings')}</ArcadeButton>}
        <ArcadeButton variant="quiet" icon="back" iconClassName="arc-flip-rtl" onClick={onLeave}>{t('غادر اللعبة', 'Leave game')}</ArcadeButton>
      </div>
    </ArcadeDialog>
  );
}

const HEADINGS = {
  3: ['مسار مثالي!', 'Perfect run!'],
  2: ['طاقة رائعة!', 'Great energy run!'],
  1: ['اكتمل المستوى!', 'Level complete!'],
};
const CRASH = {
  wall: ['اصطدمت الأفعى بحافة الساحة.', 'The snake hit the arena’s edge.'],
  obstacle: ['اصطدمت الأفعى بعائق.', 'The snake hit an obstacle.'],
  self: ['اصطدمت الأفعى بجسمها.', 'The snake ran into its own body.'],
};

/*
  The round's result. Completed: stars, the score and where it came from, the bests, what opened and
  what to do next; after Expert, the final results of all three arenas. Crashed: how far it got, the
  score (shown, never kept), and the same round again as the main action.
*/
export function SnakeResultsDialog({ open, result, summary, levelId, levelName, levels, persistent, onClose, onNext, onReplay, onNew, onBack }) {
  const { t } = useLanguage();
  const mainRef = useRef(null);
  if (!result) return null;
  const done = result.completed;
  const isNewBest = (key) => summary?.newBests.includes(key);
  const hasNext = done && Boolean(summary?.next?.unlocked);
  const finale = done && levelId === 'expert';
  const quickNeeded = Math.ceil(STAR_SHARES.three * result.target);
  const advice = !done
    ? t(`${t(CRASH[result.crash] ?? CRASH.wall)} جمعت ${result.collected} من ${result.target}. أكمل الهدف لتربح النجوم.`, `${t(CRASH[result.crash] ?? CRASH.wall)} You collected ${result.collected} of ${result.target}. Reach the target to earn stars.`)
    : result.stars === 3
      ? t('أغلب الكرات جُمعت بسرعة: مسار نظيف ودقيق.', 'Most orbs were quick pickups: a clean, efficient route.')
      : t(`للحصول على 3 نجوم: اجمع ${quickNeeded} كرة على الأقل بسرعة، قبل أن تنطفئ حلقتها.`, `For 3 stars: make at least ${quickNeeded} quick pickups, before an orb’s ring runs out.`);
  return (
    <ArcadeDialog open={open} onCancel={onClose} labelledBy="snake-results-title" describedBy="snake-results-summary" initialFocus={mainRef} className="snake-dialog snake-results">
      <p className="arc-overline">{t(GAME_NAME)} · {t(levelName)}</p>
      <h2 id="snake-results-title" className="arc-dialog__title snake-results__title">
        {finale ? t('أنهيت كل الساحات!', 'Every arena cleared!') : done ? t(HEADINGS[result.stars]) : t('انتهت الجولة', 'Round over')}
      </h2>
      {done && <Stars count={result.stars} max={MAX_STARS_PER_LEVEL} size={40} className="snake-results__stars" label={t(`${result.stars} من ${MAX_STARS_PER_LEVEL} نجوم`, `${result.stars} of ${MAX_STARS_PER_LEVEL} stars`)} />}
      <p className="snake-results__score">
        <strong><bdi>{result.score}</bdi></strong>
        <span>{t(`من ${result.max} نقطة`, `of ${result.max} points`)}</span>
        {done && isNewBest('score') && <Badge tone="brand">{t('أفضل نتيجة جديدة', 'New best')}</Badge>}
      </p>
      <p id="snake-results-summary" className="arc-dialog__text">{advice}</p>
      <dl className="snake-results__parts">
        <div><dt>{t(`الطاقة (${result.collected} × ${ENERGY_POINTS})`, `Energy (${result.collected} × ${ENERGY_POINTS})`)}</dt><dd><bdi>{result.energyPoints}</bdi></dd></div>
        <div><dt>{t(`جمع سريع (${result.quick} × ${QUICK_BONUS})`, `Quick pickups (${result.quick} × ${QUICK_BONUS})`)}</dt><dd><bdi>{result.quickPoints}</bdi></dd></div>
        <div><dt>{t('مكافأة إكمال المستوى', 'Level completion bonus')}</dt><dd><bdi dir="ltr">{done ? `+${COMPLETION_BONUS}` : '0'}</bdi></dd></div>
        <div><dt>{t('الوقت', 'Time')}: <bdi>{formatDuration(result.timeMs)}</bdi>{done && isNewBest('timeMs') && <Badge tone="brand">{t('أسرع وقت جديد', 'New fastest')}</Badge>}</dt><dd aria-hidden="true" /></div>
        {result.missed > 0 && <div><dt>{t('كرات انطفأت قبل جمعها', 'Orbs that faded away')}</dt><dd><bdi>{result.missed}</bdi></dd></div>}
      </dl>
      {finale && levels && (
        <ul className="snake-results__arenas" aria-label={t('نتائجك في الساحات الثلاث', 'Your results in the three arenas')}>
          {levels.map((level) => (
            <li key={level.id}>
              <span>{t(level.name)}</span>
              <Stars count={level.stars} size={16} label={t(`${level.stars} من ${MAX_STARS_PER_LEVEL} نجوم`, `${level.stars} of ${MAX_STARS_PER_LEVEL} stars`)} />
              <bdi>{level.best.score ?? '—'}</bdi>
            </li>
          ))}
        </ul>
      )}
      {summary?.unlocked && <p className="snake-results__unlock" role="note">{t(`فُتح مستوى «${t(summary.unlocked.name)}»!`, `${t(summary.unlocked.name)} is now unlocked!`)}</p>}
      {done && !persistent && (
        <p className="arc-dialog__text snake-results__unsaved">{t('لم يُحفظ هذا التقدّم لأن المتصفح لا يسمح بالحفظ الآن؛ يبقى حتى تغادر الصفحة.', 'This progress isn’t saved because the browser won’t allow it right now; it lasts until you leave the page.')}</p>
      )}
      <div className="arc-dialog__actions snake-dialog__actions">
        {hasNext && <ArcadeButton ref={mainRef} variant="primary" icon="next" iconClassName="arc-flip-rtl" onClick={onNext}>{t(`المستوى التالي: ${t(summary.next.name)}`, `Next level: ${t(summary.next.name)}`)}</ArcadeButton>}
        {!done && <ArcadeButton ref={mainRef} variant="primary" icon="reset" onClick={onReplay}>{t('حاول مرة أخرى', 'Try again')}</ArcadeButton>}
        <ArcadeButton ref={done && !hasNext ? mainRef : undefined} variant={done && !hasNext ? 'primary' : 'secondary'} icon="play" onClick={onNew}>{t('العب المستوى مرة أخرى', 'Replay this level')}</ArcadeButton>
        <ArcadeButton variant="quiet" icon="back" iconClassName="arc-flip-rtl" onClick={onBack}>{t(GAME_NAME)}</ArcadeButton>
      </div>
      <p className="snake-results__rule">{t(`النجوم: 1 لإكمال المستوى، 2 من ${percent(STAR_SHARES.two)}٪ جمع سريع، 3 من ${percent(STAR_SHARES.three)}٪.`, `Stars: 1 for completing the level, 2 from ${percent(STAR_SHARES.two)}% quick pickups, 3 from ${percent(STAR_SHARES.three)}%.`)}</p>
    </ArcadeDialog>
  );
}
