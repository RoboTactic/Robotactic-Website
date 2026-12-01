import { useRef } from 'react';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeDialog from '../../components/ArcadeDialog/ArcadeDialog';
import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import Badge from '../../components/Badge/Badge';
import Mascot from '../../components/Mascot/Mascot';
import Stars from '../../components/Stars/Stars';
import { PartIcon } from './FactoryArt';
import { FACTORY_PARTS, FACTORY_STATIONS, partStatus } from './rules';
import { MAX_STARS_PER_LEVEL } from '../../domain/progress';
import { useLanguage } from '../../../services/api/publicContentLanguage';

const partName = (station, option, t) => t(FACTORY_PARTS[station].options[option]);

/*
  A part dock (approved wireframes): the parts of the station a robot is at, labelled with that
  robot's number, colour and station (and, on phones, its lane), so on Expert each robot's dock is
  obvious without relying on colour. One toolbar: Tab enters it, the arrows move within it (in the
  reading direction), Enter or Space fits the part. The fitted part shows as pressed.
  Taps work exactly as on the Phase 4 trays: the dock follows the game state, so it shows the new
  station's parts the moment the belt moves, and a tap is never held back.
*/
export function PartDock({ robot, station, options, identity, lane, onFit, disabled, compact = false, end = null, pointer = null }) {
  const { t, dir } = useLanguage();
  const buttons = useRef([]);
  const headingId = `rf-dock-${robot.id}`;
  const stationName = t(FACTORY_PARTS[station].name);
  const move = (event, index) => {
    const forward = dir === 'rtl' ? -1 : 1;
    let next = null;
    if (event.key === 'ArrowRight') next = index + forward;
    else if (event.key === 'ArrowLeft') next = index - forward;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = options.length - 1;
    else return;
    event.preventDefault();
    buttons.current[(next + options.length) % options.length]?.focus();
  };
  const fit = (option) => { if (!disabled) onFit(station, option); };
  return (
    <section className={`rf-dock rf-id-${identity}`} data-station={station} data-robot={robot.id + 1} data-compact={compact || undefined}
      data-pointer={pointer === null ? undefined : true} style={pointer === null ? undefined : { '--rf-pointer': `${pointer}px` }} aria-labelledby={headingId}>
      <div className="rf-dock__head">
        <span className="rf-dock__badge" aria-hidden="true"><bdi>{robot.id + 1}</bdi></span>
        <h3 id={headingId} className="rf-dock__title">{t(`الروبوت ${robot.id + 1} · ${stationName}`, `Robot ${robot.id + 1} · ${stationName}`)}</h3>
        {lane && <span className="rf-dock__lane">{lane}</span>}
      </div>
      <div className="rf-dock__row">
        <div className="rf-dock__parts" role="toolbar" aria-label={t(`قطع ${stationName}`, `${stationName} parts`)} style={{ '--count': options.length }}>
          {options.map((option, index) => (
            <button
              key={option}
              ref={(element) => { buttons.current[index] = element; }}
              type="button"
              className="rf-part-button"
              aria-pressed={robot.fitted[station] === option}
              aria-disabled={disabled || undefined}
              tabIndex={index === 0 ? 0 : -1}
              onClick={() => fit(option)}
              onKeyDown={(event) => move(event, index)}
            >
              <PartIcon station={station} option={option} />
              <span className="rf-part-button__name">{partName(station, option, t)}</span>
            </button>
          ))}
        </div>
        {end}
      </div>
    </section>
  );
}

/* A dock slot with no robot in it (Expert): it keeps its place, so nothing beside or below it moves. */
export function EmptyDock({ text, lane, compact = false, children = null }) {
  return (
    <section className="rf-dock rf-dock--empty" data-compact={compact || undefined}>
      {children ?? <p className="rf-dock__waiting">{text}{lane && <span className="rf-dock__lane">{lane}</span>}</p>}
    </section>
  );
}

/*
  An order card for screen readers (the scene shows the same order as the tag under each robot):
  every part the order asks for, with where the robot is with it.
*/
const STATUS_TEXT = {
  ok: ['مركّب', 'fitted'],
  swap: ['خطأ: بدّله', 'wrong: swap it'],
  wrong: ['تركيب خاطئ', 'wrong part'],
  missed: ['لم يُركَّب', 'missed'],
  now: ['الآن', 'now'],
};
export function OrderCard({ robot, size = 'full' }) {
  const { t } = useLanguage();
  return (
    <article className={`rf-order rf-order--${size}`} aria-label={t(`طلب الروبوت ${robot.id + 1}`, `Order for robot ${robot.id + 1}`)}>
      <span className="rf-order__number"><bdi>{robot.id + 1}</bdi></span>
      <ul className="rf-order__parts">
        {FACTORY_STATIONS.map((station) => {
          const status = partStatus(robot, station);
          const statusText = STATUS_TEXT[status] ? t(STATUS_TEXT[status]) : '';
          return (
            <li key={station} data-status={status}>
              <span className="rf-order__station">{t(FACTORY_PARTS[station].name)}: </span>
              <span className="rf-order__part">{partName(station, robot.order[station], t)}</span>
              {statusText && <span className="rf-order__status-text">{statusText}</span>}
            </li>
          );
        })}
      </ul>
    </article>
  );
}

export function FactoryPauseDialog({ mode, shipped, total, best, threeStar, onResume, onRestart, onSettings, onLeave }) {
  const { t } = useLanguage();
  const resumeRef = useRef(null);
  const leaving = mode === 'leave';
  return (
    <ArcadeDialog open={Boolean(mode)} onCancel={onResume} labelledBy="rf-pause-title" describedBy="rf-pause-text" initialFocus={resumeRef} className="rf-dialog">
      <h2 id="rf-pause-title" className="arc-dialog__title">{leaving ? t('هل تغادر هذه الوردية؟', 'Leave this shift?') : t('الخط متوقف', 'Paused')}</h2>
      <p id="rf-pause-text" className="arc-dialog__text">
        {leaving
          ? t('لن تُحفظ هذه الوردية. يبقى تقدّمك السابق كما هو.', 'This shift won’t be saved. Your earlier progress stays as it is.')
          : t(`الحزام متوقف. شُحن ${shipped} من ${total}.`, `The belt is stopped. Shipped ${shipped} of ${total}.`)}
      </p>
      {!leaving && (
        <dl className="rf-pause__facts">
          <div><dt>{t('أفضل نتيجة', 'Best')}</dt><dd><bdi>{best ?? '—'}</bdi></dd></div>
          <div><dt>{t('3 نجوم', '3 stars')}</dt><dd><bdi>{threeStar}</bdi></dd></div>
        </dl>
      )}
      <div className="arc-dialog__actions">
        <ArcadeButton ref={resumeRef} variant="primary" icon="play" onClick={onResume}>{leaving ? t('تابع الوردية', 'Keep going') : t('استئناف', 'Resume')}</ArcadeButton>
        {!leaving && <ArcadeButton variant="secondary" icon="reset" onClick={onRestart}>{t('وردية جديدة', 'New shift')}</ArcadeButton>}
        {!leaving && <ArcadeButton variant="secondary" icon="settings" onClick={onSettings}>{t('الإعدادات', 'Settings')}</ArcadeButton>}
        <ArcadeButton variant="quiet" icon="back" iconClassName="arc-flip-rtl" onClick={onLeave}>{t('غادر المصنع', 'Leave the factory')}</ArcadeButton>
      </div>
    </ArcadeDialog>
  );
}

const HEADINGS = {
  3: ['وردية مثالية!', 'Perfect shift!'],
  2: ['وردية رائعة!', 'Great shift!'],
  1: ['اجتزت الوردية!', 'Shift passed!'],
  0: ['انتهت الوردية', 'Shift over'],
};

export function FactoryResultsDialog({ open, result, summary, levelName, targets, persistent, reduceMotion, onClose, onNext, onReplay, onBack }) {
  const { t } = useLanguage();
  const mainRef = useRef(null);
  if (!result) return null;
  const passed = result.stars > 0;
  const hasNext = passed && Boolean(summary?.next?.unlocked);
  const newBest = summary?.newBests?.includes('score');
  const reason = result.phase === 'lost'
    ? t('انتهت الوردية بعد ثلاثة روبوتات خاطئة.', 'The shift ended after three wrong robots.')
    : !passed ? t(`تحتاج ${targets.one} روبوتات صحيحة على الأقل لاجتياز الوردية.`, `You need at least ${targets.one} right robots to pass.`) : null;
  return (
    <ArcadeDialog open={open} onCancel={onClose} labelledBy="rf-results-title" describedBy="rf-results-summary" initialFocus={mainRef} className="rf-dialog rf-results">
      <p className="arc-overline">{t(`مصنع الروبوتات · ${t(levelName)}`, `Robo Factory · ${t(levelName)}`)}</p>
      {/* The end of the shift is the mascot's moment: it appears here, and the heading is its line. */}
      <div className="rf-results__mascot" aria-hidden="true"><Mascot expression={passed ? 'calm' : 'thinking'} greet={passed && !reduceMotion} /></div>
      <h2 id="rf-results-title" className="arc-dialog__title rf-results__title">{t(HEADINGS[result.stars])}</h2>
      <Stars count={result.stars} max={MAX_STARS_PER_LEVEL} size={40} className="rf-results__stars" label={t(`${result.stars} من ${MAX_STARS_PER_LEVEL} نجوم`, `${result.stars} of ${MAX_STARS_PER_LEVEL} stars`)} />
      <p id="rf-results-summary" className="arc-dialog__text">
        {t(`روبوتات صحيحة: ${result.right} من ${result.total}.`, `Right robots: ${result.right} of ${result.total}.`)} {reason}
      </p>
      <dl className="rf-results__stats">
        <div><dt>{t('النقاط', 'Score')}</dt><dd><bdi>{result.score.toLocaleString('en')}</bdi>{newBest && <Badge tone="brand">{t('أفضل نتيجة جديدة', 'New best')}</Badge>}</dd></div>
        <div><dt>{t('الدقة', 'Accuracy')}</dt><dd><bdi>{result.accuracy}%</bdi></dd></div>
        <div><dt>{t('أطول سلسلة', 'Best streak')}</dt><dd>{result.bestStreak}</dd></div>
      </dl>
      <p className="rf-results__targets">{t(`3 نجوم عند ${targets.three} من ${result.total} صحيحة`, `3 stars at ${targets.three} of ${result.total} right`)}</p>
      {result.slowBelt && <p className="rf-results__note"><ArcadeIcon name="clock" size={16} /> {t('كان الحزام الأبطأ مفعّلًا في هذه الوردية.', 'The slower belt was on for this shift.')}</p>}
      {summary?.unlocked && <p className="rf-results__unlock" role="note">{t(`فُتح مستوى «${t(summary.unlocked.name)}»!`, `${t(summary.unlocked.name)} is now unlocked!`)}</p>}
      {passed && !persistent && <p className="arc-dialog__text rf-results__unsaved">{t('لم يُحفظ هذا التقدّم لأن المتصفح لا يسمح بالحفظ الآن؛ يبقى حتى تغادر الصفحة.', 'This progress isn’t saved because the browser won’t allow it right now; it lasts until you leave the page.')}</p>}
      <div className="arc-dialog__actions rf-results__actions">
        {hasNext && <ArcadeButton ref={mainRef} variant="primary" icon="next" iconClassName="arc-flip-rtl" onClick={onNext}>{t(`المستوى التالي: ${t(summary.next.name)}`, `Next level: ${t(summary.next.name)}`)}</ArcadeButton>}
        <ArcadeButton ref={hasNext ? undefined : mainRef} variant={hasNext ? 'secondary' : 'primary'} icon="reset" onClick={onReplay}>{passed ? t('العب مرة أخرى', 'Play again') : t('حاول مرة أخرى', 'Try again')}</ArcadeButton>
        <ArcadeButton variant="quiet" icon="back" iconClassName="arc-flip-rtl" onClick={onBack}>{t('مصنع الروبوتات', 'Robo Factory')}</ArcadeButton>
      </div>
    </ArcadeDialog>
  );
}
