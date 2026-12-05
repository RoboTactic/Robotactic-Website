import { useEffect, useId, useMemo, useRef, useState } from 'react';
import LoadingScreen from '../../components/LoadingScreen/LoadingScreen';
import { getAdmin } from '../../services/api/client';
import TrackedShareLinks from './TrackedShareLinks';
import './VisitorAnalytics.css';

const labels = {
  title: ['تحليلات الزوار', 'Visitor Analytics'],
  total: ['إجمالي الزيارات', 'Total visits'], tracked: ['زيارات روابط المشاركة', 'Tracked-link visits'],
  search: ['زيارات البحث', 'Search visits'], peak: ['فترة الذروة', 'Peak period'],
  today: ['اليوم', 'Today'], last7: ['آخر 7 أيام', 'Last 7 days'], last28: ['آخر 28 يومًا', 'Last 28 days'],
  all: ['كل البيانات المتاحة', 'All available data'], custom: ['فترة مخصصة', 'Custom range'],
  visits: ['الزيارات', 'Visits'], unavailable: ['بيانات غير متاحة', 'Data unavailable'],
  partial: ['تغطية جزئية', 'Partial coverage'], hour: ['حسب الساعة', 'Hourly'],
  day: ['حسب اليوم', 'Daily'], week: ['حسب الأسبوع', 'Weekly'],
};
const names = {
  source: { tracked: ['رابط مشاركة متتبّع', 'Tracked share link'], search: ['محرك بحث', 'Search engine'],
    referral: ['إحالة خارجية', 'External referral'], direct: ['مباشر أو غير معروف', 'Direct or unknown'] },
  device: { mobile: ['جوال', 'Mobile'], tablet: ['جهاز لوحي', 'Tablet'], desktop: ['حاسوب', 'Desktop'],
    unknown: ['غير معروف', 'Unknown'] },
  browser: { chrome: ['كروم', 'Chrome'], safari: ['سفاري', 'Safari'], edge: ['إيدج', 'Edge'],
    firefox: ['فايرفوكس', 'Firefox'], samsung: ['سامسونج إنترنت', 'Samsung Internet'], opera: ['أوبرا', 'Opera'],
    other: ['أخرى', 'Other'] },
  page: { '/': ['الرئيسية', 'Home'], '/about': ['من نحن', 'About us'], '/contact': ['تواصل معنا', 'Contact Us'],
    '/competitions': ['المسابقات', 'Competitions'], '/workshops': ['ورش العمل', 'Workshops'],
    '/projects': ['معرض المشاريع', 'Project showcase'], '/team': ['الفريق', 'Team'], '/timeline': ['الجدول الزمني', 'Timeline'] },
};

function formatters(language, timeZone) {
  const locale = language === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB';
  const number = new Intl.NumberFormat(locale);
  const signed = new Intl.NumberFormat(locale, { signDisplay: 'exceptZero', maximumFractionDigits: 2 });
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 });
  const signedPercent = new Intl.NumberFormat(locale, {
    style: 'percent', maximumFractionDigits: 2, signDisplay: 'exceptZero',
  });
  const dates = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', dateStyle: 'medium' });
  const date = new Intl.DateTimeFormat(locale, { timeZone, dateStyle: 'medium' });
  const time = new Intl.DateTimeFormat(locale, { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const timestamp = new Intl.DateTimeFormat(locale, { timeZone, dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' });
  const select = pair => pair[language === 'ar' ? 0 : 1];
  return {
    t: (ar, en) => select([ar, en]),
    label: key => select(labels[key]), name: (kind, key) => select(names[kind][key]),
    number: number.format, signed: signed.format, percent: percent.format, signedPercent: signedPercent.format,
    day: value => dates.format(new Date(`${value}T00:00:00Z`)),
    timestamp: value => timestamp.format(new Date(value)),
    period(point, unit) {
      if (unit === 'hour') return `${date.format(new Date(point.start))} · ${time.format(new Date(point.start))}–${time.format(new Date(point.end))}`;
      if (unit === 'day') return date.format(new Date(point.start));
      return date.formatRange(new Date(point.start), new Date(new Date(point.end) - 1));
    },
    hour: value => `${String(value).padStart(2, '0')}:00–${String((value + 1) % 24).padStart(2, '0')}:00`,
  };
}

function Change({ change, f }) {
  if (change.status === 'insufficient') return <span>{f.t('بيانات غير كافية للمقارنة', 'Insufficient data to compare')}</span>;
  if (change.status === 'same') return <span>{f.t('بلا تغيّر', 'No change')}</span>;
  if (change.status === 'new') return <span>
    {f.t('زيارات جديدة', 'New traffic')} · <bdi>{f.signed(change.difference)}</bdi> {f.t('زيارة', 'visits')}
  </span>;
  return <span data-trend={change.status}>
    {change.status === 'up' ? f.t('ارتفاع', 'Up') : f.t('انخفاض', 'Down')} · <bdi>{f.signed(change.difference)}</bdi>{' '}
    {f.t('زيارة', 'visits')} · <bdi>{f.signedPercent(change.percent / 100)}</bdi>
  </span>;
}

function Metrics({ report, f }) {
  const { metrics, series } = report;
  return <dl className="visitor-metrics">
    {Object.entries(metrics).map(([key, metric]) => <div className="dash-card" key={key}>
      <dt>{f.label(key)}</dt>
      <dd><strong>{f.number(metric.visits)}</strong><Change change={metric.change} f={f} /></dd>
    </div>)}
    <div className="dash-card">
      <dt>{f.label('peak')}</dt>
      <dd><strong>{series.peak ? f.number(series.peak.visits) : '—'}</strong>
        {series.peak && <span><bdi>{f.period(series.peak, series.granularity)}</bdi></span>}</dd>
    </div>
  </dl>;
}

function Plot({ points, peak, active, onPick, className = '' }) {
  const max = Math.max(1, ...points.map(point => point.visits || 0));
  return <div className={`visitor-plot ${className}`} dir="ltr" aria-hidden="true" onClick={onPick} style={{ '--points': points.length }}>
    {points.map((point, index) => <span key={point.start || point.hour} data-index={index}
      data-state={point.state} data-zero={point.visits === 0} data-active={active === index} data-peak={point === peak}
      style={{ '--height': `${(point.visits || 0) / max * 100}%` }}><i /></span>)}
  </div>;
}

function VisitChart({ title, unit, points, peak, f, showCoverage = false }) {
  const id = useId();
  const [selection, setSelection] = useState(null);
  const peakIndex = peak ? points.findIndex(point => point.start === peak.start && point.hour === peak.hour) : -1;
  const active = selection ?? (peakIndex >= 0 ? peakIndex : Math.max(0, points.findIndex(point => point.visits !== null)));
  const chosen = points[active];
  const label = point => unit === 'profile' ? f.hour(point.hour) : f.period(point, unit);
  const details = point => point.visits === null ? f.label('unavailable')
    : `${f.number(point.visits)} ${f.label('visits')}${point.state === 'partial' ? ` · ${f.label('partial')}` : ''}`;
  return <section className="dash-card visitor-chart" aria-labelledby={id}>
    <header>
      <h2 id={id}>{title}</h2>
      {unit !== 'profile' && <span className="dash-secondary">{f.label(unit)}</span>}
    </header>
    {peak && <p className="visitor-peak">
      {unit === 'profile' ? f.t('الساعة الأكثر نشاطًا', 'Busiest hour of day') : f.label('peak')}
      {' · '}<bdi>{label(peak)}</bdi>{' · '}{f.number(peak.visits)} {f.label('visits')}
    </p>}
    <Plot points={points} peak={points[peakIndex]} active={active} onPick={event => {
      const index = event.target.closest('[data-index]')?.dataset.index;
      if (index !== undefined) setSelection(Number(index));
    }} />
    <div className="visitor-axis" dir="ltr"><bdi>{label(points[0])}</bdi><bdi>{label(points.at(-1))}</bdi></div>
    {showCoverage && <ul className="visitor-legend">
      <li>{f.label('visits')}</li><li data-marker="partial">{f.label('partial')}</li>
      <li data-marker="unavailable">{f.label('unavailable')}</li>
    </ul>}
    <div className="visitor-chart-control">
      <div className="visitor-chart-details" role="status">
        <bdi>{label(chosen)}</bdi><strong>{details(chosen)}</strong>
      </div>
      {points.length > 1 && <div className="visitor-chart-navigation">
        <button type="button" className="dash-action" disabled={active === 0} onClick={() => setSelection(active - 1)}>
          {f.t('السابق', 'Previous')}
        </button>
        <input type="range" min="0" max={points.length - 1} value={active} dir="ltr"
          aria-label={f.t('الفترة المعروضة في الرسم', 'Chart interval')}
          aria-valuetext={`${label(chosen)} · ${details(chosen)}`} onChange={event => setSelection(Number(event.target.value))} />
        <button type="button" className="dash-action" disabled={active === points.length - 1} onClick={() => setSelection(active + 1)}>
          {f.t('التالي', 'Next')}
        </button>
      </div>}
    </div>
  </section>;
}

function Breakdown({ title, kind, counts, total, f }) {
  return <section className="dash-card visitor-breakdown">
    <h2>{title}</h2>
    <dl>{Object.entries(counts).sort(([, first], [, second]) => second - first).map(([key, count]) => {
      const share = total ? count / total : 0;
      return <div key={key}>
        <dt>{f.name(kind, key)}</dt>
        <dd><bdi>{f.number(count)}</bdi> <bdi>{f.percent(share)}</bdi></dd>
        <dd aria-hidden="true" className="visitor-meter"><i style={{ inlineSize: `${share * 100}%` }} /></dd>
      </div>;
    })}</dl>
  </section>;
}

function TopPages({ pages, total, f }) {
  return <section className="dash-card visitor-pages">
    <h2>{f.t('الصفحات الأكثر زيارة', 'Top pages')}</h2>
    {pages.length ? <ol>{pages.map(({ page, visits, sources }) => <li key={page}>
      <details><summary>
        <span><strong>{f.name('page', page)}</strong> <bdi dir="ltr">{page}</bdi></span>
        <span><bdi>{f.number(visits)}</bdi> {f.label('visits')} · <bdi>{f.percent(visits / total)}</bdi></span>
      </summary><dl>{Object.entries(sources).map(([source, count]) => <div key={source}>
        <dt>{f.name('source', source)}</dt><dd><bdi>{f.number(count)}</bdi> · <bdi>{f.percent(count / visits)}</bdi></dd>
      </div>)}</dl></details>
    </li>)}</ol> : <p>{f.t('لا توجد صفحات بزيارات في هذه الفترة.', 'No pages recorded visits in this range.')}</p>}
  </section>;
}

function PrintedDaily({ points, f }) {
  const peak = points.reduce((best, point) => point.visits > (best?.visits || 0) ? point : best, null);
  return <section className="visitor-print-daily">
    <h2>{f.t('الزيارات اليومية', 'Daily visits')}</h2>
    {peak && <p>{f.t('أعلى يوم', 'Highest day')} · {f.day(peak.day)} · {f.number(peak.visits)} {f.label('visits')}</p>}
    <Plot points={points} peak={peak} />
    <div className="visitor-axis" dir="ltr"><bdi>{f.day(points[0].day)}</bdi><bdi>{f.day(points.at(-1).day)}</bdi></div>
    <ul className="visitor-legend">
      <li>{f.label('visits')}</li><li data-marker="partial">{f.label('partial')}</li>
      <li data-marker="unavailable">{f.label('unavailable')}</li>
    </ul>
  </section>;
}

export default function VisitorAnalytics({ language, onSessionExpired }) {
  const heading = useRef(null);
  const [range, setRange] = useState('last28');
  const [custom, setCustom] = useState({ start: '', end: '' });
  const [request, setRequest] = useState('range=last28');
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const [today, setToday] = useState('');
  const report = result?.request === request && result.attempt === attempt ? result.report : null;
  const failure = result?.request === request && result.attempt === attempt ? result.failure : null;
  const loading = !report && !failure;
  const timezone = report?.timezone || 'Asia/Riyadh';
  const f = useMemo(() => formatters(language, timezone), [language, timezone]);

  useEffect(() => { heading.current?.focus(); }, []);

  useEffect(() => {
    const controller = new AbortController();
    getAdmin('visitor-analytics', { query: `?${request}`, signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return;
        setResult({ request, attempt, report: data });
        setToday(data.today);
        setCustom(previous => previous.start ? previous : { start: data.firstDay, end: data.lastDay });
      }).catch(error => {
        if (controller.signal.aborted) return;
        if (error.status === 401) return onSessionExpired();
        setResult({ request, attempt, failure: error.status || 'network' });
      });
    return () => controller.abort();
  }, [request, attempt, onSessionExpired]);

  function selectRange(value) {
    setRange(value);
    if (value !== 'custom') setRequest(`range=${value}`);
  }

  return <div className="visitor-analytics">
    <header className="dash-heading visitor-heading">
      <div><h1 ref={heading} tabIndex="-1">{f.label('title')}</h1></div>
      <button type="button" className="dash-action visitor-filter" disabled={!report} onClick={() => window.print()}>
        {f.t('طباعة الملخص', 'Print summary')}
      </button>
    </header>
    <form className="dash-card visitor-filter" onSubmit={event => {
      event.preventDefault();
      setRequest(new URLSearchParams({ range: 'custom', ...custom }).toString());
    }}>
      <label>{f.t('الفترة', 'Date range')}
        <select value={range} onChange={event => selectRange(event.target.value)}>
          {['today', 'last7', 'last28', 'all', 'custom'].map(key => <option key={key} value={key}>{f.label(key)}</option>)}
        </select>
      </label>
      {range === 'custom' && <>
        <label>{f.t('من تاريخ', 'Start date')}<input type="date" required value={custom.start} max={custom.end || today || undefined}
          onChange={event => setCustom({ ...custom, start: event.target.value })} /></label>
        <label>{f.t('إلى تاريخ', 'End date')}<input type="date" required value={custom.end} min={custom.start || undefined} max={today || undefined}
          onChange={event => setCustom({ ...custom, end: event.target.value })} /></label>
        <button type="submit" className="dash-action dash-action--primary">{f.t('عرض الفترة', 'Apply range')}</button>
      </>}
    </form>
    {loading && <LoadingScreen compact />}
    {failure && <div className="dash-card" role="alert">
      <p>{failure === 403 ? f.t('حسابك لا يملك صلاحية مشاهدة تحليلات الزوار.', 'Your account does not have permission to view visitor analytics.')
        : failure === 400 ? f.t('اختر تواريخ صحيحة ضمن فترة لا تتجاوز 3660 يومًا.', 'Choose valid dates in a range of up to 3660 days.')
          : f.t('تعذّر تحميل تقرير الزيارات.', 'Could not load the visitor report.')}</p>
      <button type="button" className="dash-action" onClick={() => setAttempt(value => value + 1)}>{f.t('إعادة المحاولة', 'Try again')}</button>
    </div>}
    {report && <>
      <div className="visitor-report-meta">
        <p><strong>{f.label(report.range)}</strong> · <bdi>{f.day(report.firstDay)} – {f.day(report.lastDay)}</bdi> · <bdi>{report.timezone}</bdi></p>
        {report.previous?.comparable && <p>{f.t('فترة المقارنة', 'Comparison period')} <bdi>{f.timestamp(report.previous.start)} – {f.timestamp(report.previous.end)}</bdi></p>}
      </div>
      {report.hasStarted && report.metrics.total.visits === 0 && <p className="dash-card visitor-empty" role="status">
        {report.series.points.some(point => point.visits !== null)
          ? f.t('لا توجد زيارات مسجّلة في هذه الفترة.', 'No visits were recorded in this range.')
          : f.t('بيانات الزيارات غير متاحة للفترة المحددة.', 'Visit data is unavailable for the selected range.')}
      </p>}
      <Metrics report={report} f={f} />
      <div className="visitor-screen-report" key={`${request}-${attempt}`}>
        <VisitChart title={f.t('الزيارات عبر الوقت', 'Visits over time')} unit={report.series.granularity}
          points={report.series.points} peak={report.series.peak} f={f} showCoverage />
        <VisitChart title={f.t('الزيارات حسب ساعة اليوم', 'Visits by hour of day')} unit="profile"
          points={report.hourly.points} peak={report.hourly.peak} f={f} />
        <div className="visitor-breakdowns">
          <Breakdown title={f.t('مصادر الزيارات', 'Traffic sources')} kind="source" counts={report.sources} total={report.metrics.total.visits} f={f} />
          <Breakdown title={f.t('الأجهزة', 'Devices')} kind="device" counts={report.devices} total={report.metrics.total.visits} f={f} />
          <Breakdown title={f.t('المتصفحات', 'Browsers')} kind="browser" counts={report.browsers} total={report.metrics.total.visits} f={f} />
        </div>
        <TopPages pages={report.pages} total={report.metrics.total.visits} f={f} />
      </div>
      <PrintedDaily points={report.daily} f={f} />
    </>}
    {/* Dashboard-only: the tracked share link generator (not shown to accounts refused by the server). */}
    {failure !== 403 && <TrackedShareLinks t={f.t} pageNames={names.page} />}
  </div>;
}
