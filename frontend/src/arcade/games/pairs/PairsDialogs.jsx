import { useRef } from 'react';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeDialog from '../../components/ArcadeDialog/ArcadeDialog';
import Badge from '../../components/Badge/Badge';
import Stars from '../../components/Stars/Stars';
import { MAX_STARS_PER_LEVEL } from '../../domain/progress';
import { plural } from '../../services/plural';
import { formatDuration } from '../../services/stopwatch';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import { TURNS } from './pairsText';
import { MAX_RANK_STARS } from './rules';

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
          ? t('لن تُحفظ حركات هذه الجولة. يبقى تقدّمك السابق كما هو.', 'This round’s turns won’t be saved. Your earlier progress stays as it is.')
          : t(`الوقت متوقف. حركاتك حتى الآن: ${plural(language, moves, TURNS)}.`, `The clock is stopped. Turns so far: ${plural(language, moves, TURNS)}.`)}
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

/*
  Rank badge (D10b-2, proposed): RoboTactic target arcs and circuit nodes, not star-shaped, so it is
  never confused with stars. Each tier adds an arc and a node (shape, not colour, tells them apart);
  only the top tier gets a lime centre. Always shown with the rank name in text.
*/
function RankBadge({ tier }) {
  return (
    <svg className="pairs-rank__badge" data-tier={tier} width="56" height="56" viewBox="0 0 56 56" aria-hidden="true" focusable="false">
      <circle className="pairs-rank__plate" cx="28" cy="28" r="26" strokeWidth="2" />
      <g className="pairs-rank__lines" fill="none" strokeWidth="2.5" strokeLinecap="round">
        <path d="M28 14a14 14 0 0 1 14 14" />
        {tier >= 2 && <path d="M14 28a14 14 0 0 1 14-14" />}
        {tier >= 3 && <path d="M28 42a14 14 0 0 1-14-14" />}
        <path d="M28 6v6 M28 44v6 M6 28h6 M44 28h6" strokeWidth="2" />
      </g>
      <g className="pairs-rank__nodes">
        <circle cx="42" cy="28" r="2.6" />
        {tier >= 2 && <circle cx="28" cy="14" r="2.6" />}
        {tier >= 3 && <circle cx="14" cy="28" r="2.6" />}
      </g>
      <circle className="pairs-rank__core" cx="28" cy="28" r="5" strokeWidth="2" />
    </svg>
  );
}

export function PairsResultsDialog({ open, result, summary, rank, totalStars, targets, levelName, persistent, onClose, onNext, onReplay, onBack }) {
  const { t, language } = useLanguage();
  const mainRef = useRef(null);
  if (!result) return null;
  const isNewBest = (key) => summary?.newBests.includes(key);
  const hasNext = Boolean(summary?.next?.unlocked); // every cleared board earns a star, so the next level is open
  const turns = (count) => plural(language, count, TURNS);
  return (
    <ArcadeDialog open={open} onCancel={onClose} labelledBy="pairs-results-title" describedBy="pairs-results-summary" initialFocus={mainRef} className="pairs-dialog pairs-results">
      <p className="arc-overline">{t(`ذاكرة القطع · ${t(levelName)}`, `Robo Pairs · ${t(levelName)}`)}</p>
      <h2 id="pairs-results-title" className="arc-dialog__title pairs-results__title">{t(HEADINGS[result.stars])}</h2>
      <Stars count={result.stars} max={MAX_STARS_PER_LEVEL} size={40} className="pairs-results__stars"
        label={t(`${result.stars} من ${MAX_STARS_PER_LEVEL} نجوم`, `${result.stars} of ${MAX_STARS_PER_LEVEL} stars`)} />
      <p id="pairs-results-summary" className="arc-dialog__text">
        {result.stars < 3
          ? t(`أنهيت في ${turns(result.turns)}. للحصول على 3 نجوم: ${turns(targets.three)} أو أقل.`,
            `You finished in ${turns(result.turns)}. For 3 stars: ${turns(targets.three)} or fewer.`)
          : t(`أنهيت في ${turns(result.turns)}.`, `You finished in ${turns(result.turns)}.`)}
      </p>
      <dl className="pairs-results__stats">
        <div><dt>{t('الحركات', 'Turns')}</dt><dd>{result.turns}{isNewBest('moves') && <Badge tone="brand">{t('أفضل نتيجة جديدة', 'New best')}</Badge>}</dd></div>
        <div><dt>{t('الوقت', 'Time')}</dt><dd><bdi>{formatDuration(result.timeMs)}</bdi>{isNewBest('timeMs') && <Badge tone="brand">{t('أسرع وقت جديد', 'New fastest')}</Badge>}</dd></div>
        <div><dt>{t('الدقة', 'Accuracy')}</dt><dd><bdi>{result.accuracy}%</bdi></dd></div>
      </dl>
      {rank && (
        <div className="pairs-rank" data-rank={rank.id}>
          <RankBadge tier={rank.tier} />
          <p className="pairs-rank__text">
            <span className="pairs-rank__label">{t('رتبتك في ذاكرة القطع', 'Your Robo Pairs rank')}</span>
            <strong className="pairs-rank__name">{t(rank.name)}</strong>
            <span className="pairs-rank__total">{t(`من أفضل نجومك: ${totalStars} من ${MAX_RANK_STARS}`, `From your best stars: ${totalStars} of ${MAX_RANK_STARS}`)}</span>
          </p>
        </div>
      )}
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
