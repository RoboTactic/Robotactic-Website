import { useRef } from 'react';
import ArcadeButton from '../../components/ArcadeButton/ArcadeButton';
import ArcadeDialog from '../../components/ArcadeDialog/ArcadeDialog';
import ArcadeIcon from '../../components/ArcadeIcon/ArcadeIcon';
import Badge from '../../components/Badge/Badge';
import Mascot from '../../components/Mascot/Mascot';
import Stars from '../../components/Stars/Stars';
import { NawafRobot, PartIcon } from './FactoryArt';
import { SHELL_PAINT } from './FactoryMachine';
import { FACTORY_PARTS, FACTORY_STATIONS, TWO_PRESS_STATIONS, isTwoValue, partStatus, partValues, robotAt, robotsOnBelt, upcoming } from './rules';
import { MAX_STARS_PER_LEVEL } from '../../domain/progress';
import { useLanguage } from '../../../services/api/publicContentLanguage';

const partName = (station, option, t) => t(FACTORY_PARTS[station].options[option]);

/* A part as the order asks for it: one name, or both names of a two-press part in press order. */
export function valueName(station, value, t) {
  const values = partValues(value).map((option) => partName(station, option, t));
  return values.length === 2 ? t(`${values[0]} ثم ${values[1]}`, `${values[0]}, then ${values[1]}`) : values[0] ?? '';
}

/* What each part's state is called, for screen readers (the ticket shows it as colour and the tag as a mark). */
const STATUS_TEXT = {
  ok: ['مركّب', 'fitted'],
  half: ['الضغطة الأولى صحيحة، بقيت الثانية', 'first press right, one more to go'],
  swap: ['خطأ: بدّله', 'wrong: swap it'],
  wrong: ['تركيب خاطئ', 'wrong part'],
  missed: ['لم يُركَّب', 'missed'],
  now: ['الآن', 'now'],
};

/* A part's state as Nawaf marks it on the ticket and the tag: g fitted, b wrong, p first press right. */
export const markOf = (robot, station) => {
  const status = partStatus(robot, station);
  if (status === 'ok') return 'g';
  if (status === 'half') return 'p';
  return ['swap', 'wrong', 'missed'].includes(status) ? 'b' : '';
};

/* A part as an order shows it (Nawaf's ico): shell colours as paint chips (two chips for a mix),
   two different eyes as a pair, anything else as the part's picture. */
export function OrderIcon({ station, value }) {
  const values = partValues(value);
  if (station === 'shell') {
    return <span className="chips">{values.map((colour, i) => <b key={`${colour}-${i}`} style={{ background: SHELL_PAINT[colour][0] }} />)}</span>;
  }
  if (station === 'face' && values.length === 2 && values[0] !== values[1]) {
    return <span className="eyes2">{values.map((option, i) => <PartIcon key={`${option}-${i}`} station="face" option={option} />)}</span>;
  }
  return <PartIcon station={station} option={values[0]} />;
}

/* An order's part in words (Nawaf's twoName): "mix Green + Navy", "right Smiling · left Hearts". */
export function twoName(station, value, t) {
  const values = partValues(value);
  if (values.length < 2 || values[0] === values[1]) return partName(station, values[0], t);
  const [a, b] = values.map((option) => partName(station, option, t));
  return station === 'face' ? t(`يمين ${a} · يسار ${b}`, `right ${a} · left ${b}`) : t(`مزيج ${a} + ${b}`, `mix ${a} + ${b}`);
}

/* The two-press steps on the big ticket card (Nawaf's steps()). */
function twoPressSteps(order, t) {
  const lines = [];
  FACTORY_STATIONS.forEach((station, index) => {
    const values = partValues(order[station]);
    if (values.length !== 2 || values[0] === values[1]) return;
    const [a, b] = values.map((option) => partName(station, option, t));
    lines.push(station === 'shell'
      ? t(`الآلة ${index + 1}: اضغط ${a} ثم ${b} — يمتزج اللونان`, `Machine ${index + 1}: press ${a}, then ${b} — the two colours mix`)
      : t(`الآلة ${index + 1}: اضغط ${a} (العين اليمنى) ثم ${b} (اليسرى)`, `Machine ${index + 1}: press ${a} (right eye), then ${b} (left eye)`));
  });
  if (lines.length) lines.push(t('خطأ؟ زر ↺ مسح يمسح الجسم أو الوجه وتبدأ من جديد.', 'Made a mistake? ↺ Clear clears the shell or face so you can start again.'));
  return lines;
}

function TicketCard({ robot, big, t }) {
  const n = robot.id + 1;
  const two = FACTORY_STATIONS.some((station) => isTwoValue(robot.order[station]));
  const steps = big && two ? twoPressSteps(robot.order, t) : [];
  return (
    <article className={`tcard${big ? ' big' : ''}`} aria-label={t(`طلب الروبوت ${n}`, `Order for robot ${n}`)}>
      <div className="t-head">
        <span>{t('الطلب', 'Order')}</span>
        <i className={`num${big ? ' big' : ''}`}>{n}</i>
        {two && <em className="layers">{t('ضغطتان', 'Two presses')}</em>}
        {robot.pos === null && <em className="wait-l">{t('التالي', 'Next')}</em>}
      </div>
      <div className="t-row">
        <div className="t-bot"><NawafRobot parts={robot.order} /></div>
        <ul className="t-parts">
          {FACTORY_STATIONS.map((station, index) => {
            const status = partStatus(robot, station);
            return (
              <li key={station} className={markOf(robot, station)} data-status={status}>
                <i>{index + 1}</i>
                <OrderIcon station={station} value={robot.order[station]} />
                <span>{twoName(station, robot.order[station], t)}</span>
                {STATUS_TEXT[status] && <span className="sr-only">{`${t('، ', ', ')}${t(STATUS_TEXT[status])}`}</span>}
              </li>
            );
          })}
        </ul>
      </div>
      {steps.length > 0 && <ol className="t-steps">{steps.map((line) => <li key={line}>{line}</li>)}</ol>}
    </article>
  );
}

/*
  The order ticket (Nawaf's right-hand panel): a card for each robot on the belt, front-most first
  and big (the robot as ordered, its number, each part with its number, picture and name, marked as
  it is fitted, and the two-press steps), then the orders coming next as small robots.
*/
export function OrderTicket({ state, t }) {
  const belt = robotsOnBelt(state).sort((a, b) => b.pos - a.pos);
  const waiting = upcoming(state);
  // A League shift shows an order once the server has revealed it (a moment after the belt moves); in
  // Practice every order is known, so nothing is left out.
  const shown = (belt.length ? belt : waiting.slice(0, 1)).filter((robot) => robot.order);
  const rest = waiting.filter((robot) => !shown.includes(robot) && robot.order).slice(0, 3); // Nawaf keeps three orders waiting
  return (
    <aside className="ticket" aria-labelledby="rf-orders-title">
      <h2 id="rf-orders-title" className="sr-only">{t('الطلبات', 'Orders')}</h2>
      <div className={`cur${shown.length > 1 ? ' two' : ''}`}>
        {shown.length
          ? shown.map((robot, k) => <TicketCard key={robot.id} robot={robot} big={k === 0 || belt.length < 2} t={t} />)
          : <p className="empty">{t('لا طلبات', 'No orders')}</p>}
      </div>
      <div className="nexts">
        <h3>{t('الطلبات القادمة', 'Coming next')}</h3>
        <ol>
          {rest.length
            ? rest.map((robot) => (
              <li key={robot.id} className="wait" aria-label={t(`الطلب ${robot.id + 1}`, `Order ${robot.id + 1}`)}>
                <i className="num">{robot.id + 1}</i><div className="mini"><NawafRobot parts={robot.order} /></div>
              </li>
            ))
            : <li className="empty">—</li>}
        </ol>
      </div>
    </aside>
  );
}

/*
  The parts dock (Nawaf's .dock): the belt controls, then the four machines' parts in a row, each
  group numbered like its machine and lit while a robot is under it. A part button fits that
  machine's part on the robot under it (A1 rules, unchanged); the shell and face groups end with
  Clear for two-press parts, and a pressed part of a two-press order shows which press it was.
  Trainee: Next and Back (D3). Engineer and Expert: Start shift before the shift, then the belt runs
  by itself (no Move now, no Back).
*/
export function MachineDock({ level, state, controls, started, finished, disabled, onFit, onClear, onNext, onBack, onStart, onResults, canShowResults, t, en }) {
  return (
    <div className="dock has-next" role="group" aria-label={t('رصيف قطع الغيار', 'Spare-parts dock')}>
      <div className="belt-ctl">
        {finished ? (
          <button type="button" className="btn primary next" onClick={onResults} disabled={!canShowResults}><span>{t('عرض النتيجة', 'Show results')}</span></button>
        ) : controls.next ? (
          <>
            <button type="button" className="btn primary next" onClick={onNext} aria-disabled={disabled || undefined}
              aria-label={t('التالي: حرّك الحزام محطة واحدة للأمام', 'Next: move the belt one station forward')}>
              <span>{t('التالي', 'Next')} {en ? '▶' : '◀'}</span><small>{t('محطة للأمام', 'One station forward')}</small>
            </button>
            <button type="button" className="btn ghost back" onClick={onBack} aria-disabled={disabled || undefined}
              aria-label={t('رجوع: أعد الحزام محطة واحدة', 'Back: move the belt one station back')}>
              <span>{en ? '◀' : '▶'} {t('رجوع', 'Back')}</span><small>{t('محطة للخلف', 'One station back')}</small>
            </button>
          </>
        ) : !started ? (
          <button type="button" className="btn primary next" onClick={onStart}>
            <span>{t('ابدأ الوردية', 'Start shift')}</span><small>{t('أو ركّب أول قطعة', 'or fit the first part')}</small>
          </button>
        ) : (
          <p className="belt-run"><span aria-hidden="true">⟳</span> {t('الحزام يعمل', 'Belt running')}</p>
        )}
      </div>
      {FACTORY_STATIONS.map((station, index) => {
        const robot = robotAt(state, station);
        const name = t(FACTORY_PARTS[station].name);
        const fitted = robot ? partValues(robot.fitted[station]) : [];
        const two = Boolean(robot) && isTwoValue(robot.order[station]);
        return (
          <fieldset key={station} className={`grp${robot ? ' live' : ''}`} data-g={index}>
            <legend>
              <i>{index + 1}</i>{name}
              <span className="sr-only">{robot ? t(`: الروبوت ${robot.id + 1} تحت الآلة`, `: robot ${robot.id + 1} is under the machine`) : t(': لا روبوت تحت الآلة', ': no robot under the machine')}</span>
            </legend>
            <div className="opts" style={{ '--n': level.trays[station].length }}>
              {level.trays[station].map((option) => {
                const press = fitted.indexOf(option);
                return (
                  <button key={option} type="button" className="opt" data-s={station} data-o={option} aria-pressed={press >= 0}
                    aria-disabled={disabled || undefined} aria-label={`${name}: ${partName(station, option, t)}`}
                    onClick={() => { if (!disabled) onFit(station, option); }}>
                    <PartIcon station={station} option={option} />
                    <span>{partName(station, option, t)}</span>
                    {two && press >= 0 && <b className="press" aria-hidden="true">{press + 1}</b>}
                  </button>
                );
              })}
            </div>
            {TWO_PRESS_STATIONS.includes(station) && (
              <button type="button" className="clr" data-clr={station} aria-label={t(`مسح ${name}`, `Clear ${name}`)}
                aria-disabled={disabled || undefined} onClick={() => { if (!disabled) onClear(station); }}>↺ {t('مسح', 'Clear')}</button>
            )}
          </fieldset>
        );
      })}
    </div>
  );
}

export function FactoryPauseDialog({ mode, shipped, total, best, threeStar, note = null, onResume, onRestart, onSettings, onLeave }) {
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
      {!leaving && note && <p className="rf-pause__note" role="note"><ArcadeIcon name="info" size={16} /> {note}</p>}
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
      {result.oneRobot && <p className="rf-results__note" data-note="one-robot"><ArcadeIcon name="info" size={16} /> {t('كان «روبوت واحد في كل مرة» مفعّلًا في هذه الوردية.', 'One robot at a time was on for this shift.')}</p>}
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
