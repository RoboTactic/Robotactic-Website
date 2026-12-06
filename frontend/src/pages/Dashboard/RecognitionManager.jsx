import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { apiRequest } from '../../services/api/client';
import { createDashboardRecord, deleteDashboardRecord, updateDashboardRecord } from '../../services/api/dashboard';
import { useDashboardData } from '../../services/api/useDashboardData';
import Icon from '../../components/Icon/Icon';
import RecognitionView from '../../components/Recognition/RecognitionView';
import { RECOGNITION_MONTHS, buildPreview, chosenIds, membersLabel, missingParts, periodLabel, recognitionText, toggleMember } from '../../data/recognition';
import { messageForError } from './errorMessages';
import { useUnsavedGuard } from './useUnsavedGuard';
import './SponsorsManager.css'; // the shared confirmation dialog (sp-dialog)
import './RecognitionManager.css';

/*
  Stars of the Month (/dashboard/recognition), Super Admin only (the server enforces the same).
  A period covers whole months and is a draft until published. Members are chosen from the
  registered team members of each department (two per department, one for Ambassadors), one
  department is chosen as Department of the Month, and the public page is previewed here before
  publishing. A published period is frozen: it is unpublished before it can be edited.
*/
const BASE = '/dashboard/recognition';
const MAX_MESSAGE = 1000;
const t = (pair, language) => pair[language === 'ar' ? 0 : 1];
const number = (language) => new Intl.NumberFormat(language === 'ar' ? 'ar-SA-u-nu-latn' : 'en-US');
const fold = (text) => String(text || '').toLocaleLowerCase().replace(/[ً-ٰٟـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim();

// The server answers 409 for several different reasons; say which one.
function failureMessage(issue, language) {
  if (issue?.status === 409) {
    const text = issue.message || '';
    if (/already covers/.test(text)) return t(['توجد فترة تكريم أخرى تغطي هذه الأشهر. اختر أشهرًا مختلفة.', 'Another recognition period already covers these months. Choose different months.'], language);
    if (/incomplete/.test(text)) return t(['الفترة غير مكتملة. أكمل بنود «جاهزية النشر» ثم انشر.', 'This period is incomplete. Finish the publishing checklist, then publish.'], language);
    if (/Unpublish this period/.test(text)) return t(['هذه الفترة منشورة. ألغِ نشرها أولًا لتعديلها أو حذفها.', 'This period is published. Unpublish it first to edit or delete it.'], language);
    if (/already published/.test(text)) return t(['هذه الفترة منشورة بالفعل.', 'This period is already published.'], language);
    if (/not published/.test(text)) return t(['هذه الفترة ليست منشورة.', 'This period is not published.'], language);
  }
  return messageForError(issue, language);
}

function Heading({ title, description, action, status }) {
  return (
    <header className="dash-heading">
      <div><span className="dash-overline" lang="en">RECOGNITION</span><h1 tabIndex="-1">{title}{status}</h1>{description && <p>{description}</p>}</div>
      {action}
    </header>
  );
}

function StatusChip({ status, language }) {
  return <span className={`dash-status dash-status--${status === 'published' ? 'on' : 'soon'}`}>{t(status === 'published' ? ['منشورة', 'Published'] : ['مسودة', 'Draft'], language)}</span>;
}

function ConfirmDialog({ request, language, busy, onCancel, titleId = 'rc-confirm-title' }) {
  const dialog = useRef(null);
  const cancel = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (request && !element.open) { element.showModal(); cancel.current?.focus(); }
    if (!request && element.open) element.close();
  }, [request]);
  return (
    <dialog ref={dialog} className="sp-dialog" aria-labelledby={titleId} aria-describedby={`${titleId}-text`} onCancel={(event) => { event.preventDefault(); if (!busy) onCancel(); }}>
      {request && <>
        <h2 id={titleId}>{request.title}</h2>
        <p id={`${titleId}-text`}>{request.text}</p>
        <div className="sp-dialog-actions">
          <button ref={cancel} type="button" className="dash-action" onClick={onCancel} disabled={busy}>{request.cancel || t(['إلغاء', 'Cancel'], language)}</button>
          <button type="button" className={`dash-action ${request.danger ? 'dash-action--danger' : 'dash-action--primary'}`} onClick={request.run} disabled={busy}>{busy ? t(['جارٍ التنفيذ…', 'Working…'], language) : request.confirm}</button>
        </div>
      </>}
    </dialog>
  );
}

function PeriodList({ language, onSessionExpired }) {
  const { data, loading, failure, reload } = useDashboardData('/admin/recognition', onSessionExpired);
  const periods = data || [];
  const error = failure ? messageForError(failure, language) : '';
  const format = number(language);
  const date = new Intl.DateTimeFormat(language === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { dateStyle: 'medium' });
  const anyPublished = periods.some((period) => period.status === 'published');
  return <>
    <Heading title={t(['نجوم الشهر', 'Stars of the Month'], language)}
      description={t(['فترات التكريم: نجوم الشهر في كل قسم وقسم الشهر. تظهر الفترات المنشورة فقط في الصفحة العامة وأرشيفها.', 'Recognition periods: the stars of the month in each department and the Department of the Month. Only published periods appear on the public page and its archive.'], language)}
      action={<div className="rc-heading-actions">
        {anyPublished && <Link className="dash-action" to="/recognition" target="_blank" rel="noopener noreferrer">{t(['عرض الصفحة العامة', 'View public page'], language)}<Icon name="externalLink" size={16} /></Link>}
        <Link className="dash-action dash-action--primary" to={`${BASE}/new`}><span aria-hidden="true">+</span> {t(['فترة تكريم جديدة', 'New recognition period'], language)}</Link>
      </div>} />
    {error && <div className="dash-empty" role="alert"><p>{error}</p><button type="button" className="dash-action" onClick={reload}>{t(['إعادة المحاولة', 'Retry'], language)}</button></div>}
    {loading ? <p role="status">{t(['جارٍ تحميل الفترات…', 'Loading periods…'], language)}</p> : !error && (periods.length === 0
      ? <div className="dash-empty dash-empty--records" role="status"><Icon name="crown" size={32} /><h2>{t(['لا توجد فترات تكريم بعد.', 'No recognition periods yet.'], language)}</h2><p>{t(['أنشئ أول فترة؛ تبقى مسودة حتى تنشرها.', 'Create the first period. It stays a draft until you publish it.'], language)}</p></div>
      : <ul className="rc-periods">{periods.map((period) => {
        const complete = period.member_count === period.required_count && period.featured_department;
        return (
          <li key={period.id} className="dash-card rc-period">
            <div className="dash-card-heading"><h2>{recognitionText(period, 'label', language)}</h2><StatusChip status={period.status} language={language} /></div>
            <dl className="dash-meta">
              <div><dt>{t(['الأعضاء المختارون', 'Members chosen'], language)}</dt><dd>{format.format(period.member_count)} / {format.format(period.required_count)}</dd></div>
              <div><dt>{t(['قسم الشهر', 'Department of the Month'], language)}</dt><dd>{period.featured_department ? recognitionText(period.featured_department, 'name', language) : t(['لم يُحدَّد بعد', 'Not chosen yet'], language)}</dd></div>
              <div><dt>{t(['الحالة', 'State'], language)}</dt><dd>{period.status === 'published'
                ? `${t(['نُشرت في', 'Published on'], language)} ${date.format(new Date(period.published_at))}`
                : t(complete ? ['مكتملة وجاهزة للنشر', 'Complete and ready to publish'] : ['غير مكتملة', 'Incomplete'], language)}</dd></div>
            </dl>
            <div className="rc-period__actions">
              <Link className="dash-action dash-action--edit" to={`${BASE}/${period.id}/edit`}>{t(period.status === 'published' ? ['عرض وإدارة', 'View and manage'] : ['تعديل المسودة', 'Edit draft'], language)}</Link>
              {period.status === 'published' && <Link className="dash-action" to={`/recognition/${period.slug}`} target="_blank" rel="noopener noreferrer">{t(['الصفحة العامة', 'Public page'], language)}<Icon name="externalLink" size={16} /></Link>}
            </div>
          </li>
        );
      })}</ul>)}
  </>;
}

const thisMonth = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`; };
const EMPTY = () => ({ start_month: thisMonth(), end_month: thisMonth(), message_ar: '', message_en: '', featured_department_id: null, members: {} });
const fromRecord = (record) => ({
  start_month: record.start_month, end_month: record.end_month, message_ar: record.message_ar || '', message_en: record.message_en || '',
  featured_department_id: record.featured_department_id ?? null,
  members: Object.fromEntries(Object.entries(record.members || {}).filter(([, ids]) => ids.length).map(([key, ids]) => [key, [...ids]])),
});
const toPayload = (values, departments) => ({
  start_month: values.start_month, end_month: values.end_month,
  message_ar: values.message_ar.trim() || null, message_en: values.message_en.trim() || null,
  featured_department_id: values.featured_department_id,
  members: Object.fromEntries(departments.map((department) => [department.id, values.members[department.id] || []])),
});

// A month as two selects: <input type="month"> is not supported everywhere.
function MonthField({ id, label, value, onChange, years, language }) {
  const [year, month] = value.split('-');
  return (
    <div className="rc-field">
      <span className="rc-label" id={`${id}-label`}>{label}</span>
      <div className="rc-month" role="group" aria-labelledby={`${id}-label`}>
        <select aria-label={t(['الشهر', 'Month'], language)} value={month} onChange={(event) => onChange(`${year}-${event.target.value}`)}>
          {RECOGNITION_MONTHS.map((name, index) => <option key={name[1]} value={String(index + 1).padStart(2, '0')}>{t(name, language)}</option>)}
        </select>
        <select aria-label={t(['السنة', 'Year'], language)} value={year} onChange={(event) => onChange(`${event.target.value}-${month}`)}>
          {years.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      </div>
    </div>
  );
}

function PeriodEditor({ language, notify, onSessionExpired }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: options, loading: optionsLoading, failure: optionsFailure } = useDashboardData('/admin/recognition/options', onSessionExpired, { editable: true });
  const { data: loaded, loading, failure } = useDashboardData(id ? `/admin/recognition/${encodeURIComponent(id)}` : null, onSessionExpired, { editable: true });
  const [record, setRecord] = useState(null);
  const [values, setValues] = useState(EMPTY);
  const [saved, setSaved] = useState(() => JSON.stringify(EMPTY()));
  const [ready, setReady] = useState(!id);
  const [filter, setFilter] = useState(null); // department id or 'all'; null until the form opens
  const openingFilter = useRef(null);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [confirm, setConfirm] = useState(null);
  const [previewLanguage, setPreviewLanguage] = useState(language);
  const errorRef = useRef(null);
  useEffect(() => {
    if (loaded && !ready) { const next = fromRecord(loaded); setRecord(loaded); setValues(next); setSaved(JSON.stringify(next)); setReady(true); }
  }, [loaded, ready]);
  useEffect(() => { if (formError) errorRef.current?.focus(); }, [formError]);

  // Pending edits: warn before they are lost (reload, closing the tab, a link, the Back button).
  const dirty = ready && JSON.stringify(values) !== saved;
  const guard = useUnsavedGuard(dirty);

  const departments = options?.departments || [];
  const missing = useMemo(() => missingParts(departments, values.members, values.featured_department_id), [departments, values.members, values.featured_department_id]);
  const taken = useMemo(() => chosenIds(values.members), [values.members]);
  const years = useMemo(() => {
    const now = new Date().getFullYear();
    return [...new Set([now - 1, now, now + 1, now + 2, Number(values.start_month.slice(0, 4)), Number(values.end_month.slice(0, 4))])].sort();
  }, [values.start_month, values.end_month]);

  if (optionsLoading || (id && loading)) return <p role="status">{t(['جارٍ تحميل الفترة…', 'Loading period…'], language)}</p>;
  if (!options || (id && !loaded)) {
    return <div className="dash-empty" role="alert"><p>{messageForError(optionsFailure || failure, language)}</p><Link className="dash-action" to={BASE}>{t(['العودة للقائمة', 'Back to list'], language)}</Link></div>;
  }
  if (!ready) return null;

  const published = record?.status === 'published';
  const label = periodLabel(values.start_month, values.end_month);
  const format = number(language);
  // Open on the first department that still needs a member, and stay there while choosing: the
  // list must not jump to another department the moment this one is complete.
  if (openingFilter.current == null) openingFilter.current = missing.find((item) => item.code === 'department_members')?.department_id ?? departments[0]?.id ?? 'all';
  const activeFilter = filter ?? openingFilter.current;
  const shownDepartments = activeFilter === 'all' ? departments : departments.filter((department) => department.id === activeFilter);
  const search = fold(query);
  const preview = published ? record.preview : buildPreview(values, departments);

  const set = (patch) => { setFormError(''); setValues((current) => ({ ...current, ...patch })); };
  function setStart(month) { set({ start_month: month, end_month: values.end_month < month ? month : values.end_month }); }
  function setEnd(month) { set({ end_month: month, start_month: values.start_month > month ? month : values.start_month }); }
  const choose = (department, memberId) => set({ members: toggleMember(values.members, department, memberId) });

  function accept(next) {
    const fresh = fromRecord(next);
    setRecord(next); setValues(fresh); setSaved(JSON.stringify(fresh));
  }
  async function attempt(work) {
    setBusy(true); setFormError('');
    try { return await work(); }
    catch (issue) { if (issue.status === 401) onSessionExpired(); setFormError(failureMessage(issue, language)); return null; }
    finally { setBusy(false); setConfirm(null); }
  }
  // Saves the form as a draft and returns the stored period (null when the save failed).
  async function saveDraft({ quiet = false } = {}) {
    if (!label) { setFormError(t(['اختر أشهر الفترة: حتى 12 شهرًا، والشهر الأخير لا يسبق الأول.', 'Choose the period months: up to 12 months, and the last month cannot be before the first.'], language)); return null; }
    const payload = toPayload(values, departments);
    const next = record ? await updateDashboardRecord('recognition', record.id, payload) : await createDashboardRecord('recognition', payload);
    accept(next);
    if (!quiet) notify(t(['حُفظت المسودة.', 'Draft saved.'], language));
    return next;
  }
  // A new period moves to its own address once it exists (the editor reloads it from there).
  const settle = (next) => { if (!record && next) navigate(`${BASE}/${next.id}/edit`, { replace: true }); };
  const save = (event) => { event?.preventDefault(); return attempt(async () => settle(await saveDraft())); };
  const publish = () => attempt(async () => {
    const current = dirty || !record ? await saveDraft({ quiet: true }) : record;
    if (!current) return;
    try {
      accept(await apiRequest(`/admin/recognition/${encodeURIComponent(current.id)}/publish`, { method: 'POST' }));
      notify(t(['نُشرت الفترة في صفحة نجوم الشهر.', 'The period is published on the Stars of the Month page.'], language));
    } catch (issue) {
      // A period created just now moves to its own address, which reloads the editor and would drop
      // the form's message: the reason it is still a draft goes to the dashboard notice instead.
      if (record) throw issue;
      if (issue.status === 401) onSessionExpired();
      notify(failureMessage(issue, language));
    }
    settle(current);
  });
  const unpublish = () => attempt(async () => {
    accept(await apiRequest(`/admin/recognition/${encodeURIComponent(record.id)}/unpublish`, { method: 'POST' }));
    notify(t(['أُلغي النشر؛ الفترة محفوظة كمسودة.', 'Unpublished. The period is kept as a draft.'], language));
  });
  const remove = () => attempt(async () => {
    await deleteDashboardRecord('recognition', record.id);
    notify(t(['حُذفت المسودة.', 'Draft deleted.'], language));
    navigate(BASE, { replace: true });
  });
  const periodName = label ? t(label, language) : '';
  const ask = {
    publish: () => setConfirm({ title: t(['نشر هذه الفترة؟', 'Publish this period?'], language), confirm: t(['نشر', 'Publish'], language), run: publish,
      text: t([`ستظهر فترة «${periodName}» في الصفحة العامة وأرشيفها كما في المعاينة، وتُحفظ نسخة ثابتة منها.`, `“${periodName}” will appear on the public page and its archive as previewed, and a fixed copy of it is saved.`], language) }),
    unpublish: () => setConfirm({ title: t(['إلغاء نشر هذه الفترة؟', 'Unpublish this period?'], language), confirm: t(['إلغاء النشر', 'Unpublish'], language), run: unpublish, danger: true,
      text: t([`ستختفي فترة «${periodName}» من الصفحة العامة والأرشيف وتعود مسودة قابلة للتعديل.`, `“${periodName}” will leave the public page and the archive and return to an editable draft.`], language) }),
    remove: () => setConfirm({ title: t(['حذف هذه المسودة نهائيًا؟', 'Delete this draft permanently?'], language), confirm: t(['حذف نهائي', 'Delete permanently'], language), run: remove, danger: true,
      text: t([`ستُحذف مسودة «${periodName}» واختياراتها. لا يمكن التراجع عن ذلك. سجلات الأعضاء لا تتأثر.`, `The draft “${periodName}” and its selections will be deleted. This cannot be undone. Member records are not affected.`], language) }),
  };

  return <>
    <Link className="dash-back" to={BASE}>{t(['العودة لفترات التكريم', 'Back to recognition periods'], language)}</Link>
    <Heading title={label ? t(label, language) : t(['فترة تكريم جديدة', 'New recognition period'], language)}
      status={record && <> <StatusChip status={record.status} language={language} /></>}
      description={t(published
        ? ['هذه الفترة منشورة وثابتة كما أُعلنت. ألغِ النشر لتعديلها.', 'This period is published and fixed as announced. Unpublish it to make changes.']
        : ['اختر الأشهر والأعضاء وقسم الشهر، وراجع المعاينة، ثم احفظ المسودة أو انشر.', 'Choose the months, the members and the Department of the Month, check the preview, then save the draft or publish.'], language)} />

    {published && (
      <div className="dash-notice rc-published">
        <p>{t(['منشورة منذ', 'Published since'], language)} {new Intl.DateTimeFormat(language === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { dateStyle: 'long' }).format(new Date(record.published_at))}.</p>
        <Link className="dash-action" to={`/recognition/${record.slug}`} target="_blank" rel="noopener noreferrer">{t(['عرض الصفحة العامة', 'View public page'], language)}<Icon name="externalLink" size={16} /></Link>
        <button type="button" className="dash-action dash-action--danger" onClick={ask.unpublish} disabled={busy}>{t(['إلغاء النشر للتعديل', 'Unpublish to edit'], language)}</button>
      </div>
    )}

    <form className="rc-form" onSubmit={save} noValidate>
      <fieldset className="rc-lock" disabled={published || busy}>
        <fieldset className="rc-group">
          <legend>{t(['الفترة', 'Period'], language)}</legend>
          <div className="rc-months">
            <MonthField id="rc-start" label={t(['من شهر', 'First month'], language)} value={values.start_month} onChange={setStart} years={years} language={language} />
            <MonthField id="rc-end" label={t(['إلى شهر', 'Last month'], language)} value={values.end_month} onChange={setEnd} years={years} language={language} />
          </div>
          <p className="rc-label-preview" role="status">
            <span>{t(['عنوان الفترة:', 'Period label:'], language)}</span>
            {label ? <><strong lang="ar" dir="rtl">{label[0]}</strong><strong lang="en" dir="ltr">{label[1]}</strong></> : <em>{t(['اختر حتى 12 شهرًا.', 'Choose up to 12 months.'], language)}</em>}
          </p>
          <p className="dash-secondary">{t(['اختر الشهر نفسه في الحقلين لفترة من شهر واحد. فترة من شهرين (مثل أكتوبر – نوفمبر) تُحفظ إصدارًا واحدًا.', 'Pick the same month in both fields for a one-month period. A two-month period (such as October–November) is saved as one edition.'], language)}</p>
        </fieldset>

        <fieldset className="rc-group">
          <legend>{t(['رسالة التهنئة', 'Announcement'], language)}</legend>
          <div className="rc-field">
            <label htmlFor="rc-message-ar">{t(['النص بالعربية', 'Arabic text'], language)}</label>
            <textarea id="rc-message-ar" rows="4" lang="ar" dir="rtl" maxLength={MAX_MESSAGE} value={values.message_ar} onChange={(event) => set({ message_ar: event.target.value })} />
          </div>
          <div className="rc-field">
            <label htmlFor="rc-message-en">{t(['النص بالإنجليزية', 'English text'], language)}</label>
            <textarea id="rc-message-en" rows="4" lang="en" dir="ltr" maxLength={MAX_MESSAGE} value={values.message_en} onChange={(event) => set({ message_en: event.target.value })} />
          </div>
          <p className="dash-secondary">{t(['اختياري. يظهر تحت عنوان الصفحة العامة.', 'Optional. Shown under the public page title.'], language)}</p>
        </fieldset>

        <fieldset className="rc-group">
          <legend>{t(['قسم الشهر', 'Department of the Month'], language)}</legend>
          <p className="dash-secondary">{t(['قسم واحد فقط لكل فترة. يمكن حفظ المسودة دون اختياره، لكنه مطلوب للنشر.', 'One department per period. A draft can be saved without it, but it is required to publish.'], language)}</p>
          <div className="rc-choices">
            <label className="rc-choice"><input type="radio" name="rc-featured" checked={values.featured_department_id == null} onChange={() => set({ featured_department_id: null })} /><span>{t(['لم يُحدَّد بعد', 'Not chosen yet'], language)}</span></label>
            {departments.map((department) => (
              <label key={department.id} className="rc-choice">
                <input type="radio" name="rc-featured" checked={values.featured_department_id === department.id} onChange={() => set({ featured_department_id: department.id })} />
                <Icon name={department.icon} size={18} /><span>{recognitionText(department, 'name', language)}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="rc-group">
          <legend>{t(['الأعضاء المكرَّمون', 'Recognized members'], language)}</legend>
          <p className="dash-secondary">{t(['يُختار الأعضاء من سجلات الفريق المسجلة فقط: عضوان لكل قسم، وعضو واحد لقسم السفراء. لا يُكرَّم العضو مرتين في الفترة نفسها.', 'Members are chosen from the registered team records only: two per department, and one for the Ambassadors department. A member is not recognized twice in the same period.'], language)}</p>
          <div className="rc-tabs" role="group" aria-label={t(['تصفية حسب القسم', 'Filter by department'], language)}>
            <button type="button" className="rc-tab" aria-pressed={activeFilter === 'all'} onClick={() => setFilter('all')}>{t(['كل الأقسام', 'All departments'], language)}</button>
            {departments.map((department) => {
              const count = (values.members[department.id] || []).length;
              return (
                <button key={department.id} type="button" className={`rc-tab${count === department.slots ? ' is-complete' : ''}`} aria-pressed={activeFilter === department.id} onClick={() => setFilter(department.id)}>
                  <span>{recognitionText(department, 'name', language)}</span>
                  <span className="rc-tab__count">{format.format(count)}/{format.format(department.slots)}<span className="dash-visually-hidden"> {t(count === department.slots ? ['مكتمل', 'complete'] : ['غير مكتمل', 'incomplete'], language)}</span></span>
                </button>
              );
            })}
          </div>
          <div className="dash-search rc-search">
            <label htmlFor="rc-search">{t(['بحث بالاسم', 'Search by name'], language)}</label>
            <div className="dash-search-input"><Icon name="search" size={20} /><input id="rc-search" type="search" value={query} maxLength="80" onChange={(event) => setQuery(event.target.value)} placeholder={t(['اسم العضو بالعربية أو الإنجليزية…', 'Member name in Arabic or English…'], language)} /></div>
          </div>
          {shownDepartments.map((department) => {
            const chosen = values.members[department.id] || [];
            const full = chosen.length >= department.slots;
            const matches = department.members.filter((member) => !search || fold(`${member.name_ar} ${member.name_en}`).includes(search));
            return (
              <section key={department.id} className="rc-dept" aria-labelledby={`rc-dept-${department.id}`}>
                <header className="rc-dept__head">
                  <h3 id={`rc-dept-${department.id}`}><Icon name={department.icon} size={18} />{recognitionText(department, 'name', language)}</h3>
                  <span className={`rc-dept__count${full ? ' is-complete' : ''}`}>{t(['المختارون', 'Chosen'], language)}: {format.format(chosen.length)} / {format.format(department.slots)}</span>
                </header>
                {full && <p className="dash-secondary rc-dept__note">{t(['اكتمل عدد هذا القسم. ألغِ اختيار عضو لتستبدله.', 'This department is complete. Clear a member to choose another.'], language)}</p>}
                {matches.length === 0
                  ? <p className="dash-secondary" role="status">{t(['لا يوجد عضو مسجل بهذا الاسم في هذا القسم.', 'No registered member with this name in this department.'], language)}</p>
                  : <ul className="rc-members">{matches.map((member) => {
                    const checked = chosen.includes(member.id);
                    const elsewhere = !checked && taken.has(member.id);
                    const place = [language === 'en' ? member.committee_en || member.committee_ar : member.committee_ar || member.committee_en,
                      language === 'en' ? member.role_en || member.role_ar : member.role_ar || member.role_en].filter(Boolean).join(' · ');
                    return (
                      <li key={member.id}>
                        <label className={`rc-member${checked ? ' is-chosen' : ''}`}>
                          <input type="checkbox" checked={checked} disabled={!checked && (full || elsewhere)} onChange={() => choose(department, member.id)} />
                          <span className="rc-member__text">
                            <strong lang="ar" dir="rtl">{member.name_ar}</strong>
                            {member.name_en && <span lang="en" dir="ltr">{member.name_en}</span>}
                            {place && <small>{place}</small>}
                          </span>
                        </label>
                      </li>
                    );
                  })}</ul>}
              </section>
            );
          })}
        </fieldset>
      </fieldset>

      <section className="rc-checklist" aria-labelledby="rc-checklist-title">
        <h2 id="rc-checklist-title">{t(['جاهزية النشر', 'Publishing checklist'], language)}</h2>
        <ul>
          <li className={missing.some((item) => item.code === 'featured_department') ? 'is-missing' : 'is-done'}>
            <span aria-hidden="true">{missing.some((item) => item.code === 'featured_department') ? '○' : '✓'}</span>
            {t(['قسم الشهر', 'Department of the Month'], language)}: {values.featured_department_id == null ? t(['لم يُحدَّد بعد', 'not chosen yet'], language) : recognitionText(departments.find((item) => item.id === values.featured_department_id), 'name', language)}
          </li>
          {departments.map((department) => {
            const count = (values.members[department.id] || []).length;
            const done = count === department.slots;
            return (
              <li key={department.id} className={done ? 'is-done' : 'is-missing'}>
                <span aria-hidden="true">{done ? '✓' : '○'}</span>
                {recognitionText(department, 'name', language)}: {format.format(count)} / {format.format(department.slots)}
                <span className="dash-visually-hidden"> {t(done ? ['مكتمل', 'complete'] : ['غير مكتمل', 'incomplete'], language)}</span>
              </li>
            );
          })}
        </ul>
        <p className="rc-checklist__state" role="status">{published
          ? t(['هذه الفترة منشورة.', 'This period is published.'], language)
          : missing.length === 0
          ? t(['الفترة مكتملة ويمكن نشرها.', 'The period is complete and can be published.'], language)
          : t([`${missing.length === 1 ? 'بقي بند واحد' : missing.length === 2 ? 'بقي بندان' : `بقيت ${format.format(missing.length)} بنود`} قبل النشر. يمكنك حفظ المسودة الآن.`, `${format.format(missing.length)} ${missing.length === 1 ? 'item is' : 'items are'} left before publishing. You can save the draft now.`], language)}</p>
      </section>

      {formError && <p ref={errorRef} tabIndex="-1" className="dash-form-error rc-error" role="alert">{formError}</p>}
      {!published && (
        <div className="dash-form-actions rc-actions">
          <button type="submit" className="dash-action" disabled={busy || (Boolean(record) && !dirty)}>{busy ? t(['جارٍ الحفظ…', 'Saving…'], language) : t(['حفظ المسودة', 'Save draft'], language)}</button>
          <button type="button" className="dash-action dash-action--primary" onClick={ask.publish} disabled={busy || missing.length > 0 || !label}>{t(['نشر الفترة', 'Publish period'], language)}</button>
          {record && <button type="button" className="dash-action dash-action--danger" onClick={ask.remove} disabled={busy}>{t(['حذف المسودة', 'Delete draft'], language)}</button>}
          <p className="dash-secondary rc-actions__note" role="status">{record && !dirty
            ? t(['كل التغييرات محفوظة.', 'All changes are saved.'], language)
            : t(['توجد تغييرات غير محفوظة. تُحفظ تلقائيًا قبل النشر.', 'There are unsaved changes. They are saved automatically before publishing.'], language)}</p>
        </div>
      )}
    </form>

    <section className="rc-preview" aria-labelledby="rc-preview-title">
      <header className="rc-preview__head">
        <div><h2 id="rc-preview-title">{t(['معاينة الصفحة العامة', 'Public page preview'], language)}</h2>
          <p className="dash-secondary">{t(published ? ['هذا ما يراه الزوار الآن.', 'This is what visitors see now.'] : ['هكذا ستظهر الفترة بعد النشر. المواضع غير المختارة تظهر هنا فقط.', 'This is how the period will look once published. Places not chosen yet appear here only.'], language)}</p></div>
        <div className="rc-preview__language" role="group" aria-label={t(['لغة المعاينة', 'Preview language'], language)}>
          <button type="button" aria-pressed={previewLanguage === 'ar'} onClick={() => setPreviewLanguage('ar')} lang="ar">العربية</button>
          <button type="button" aria-pressed={previewLanguage === 'en'} onClick={() => setPreviewLanguage('en')} lang="en">English</button>
        </div>
      </header>
      <div className="rc-preview__frame"><RecognitionView period={preview} language={previewLanguage} preview={!published} as="h3" /></div>
      <p className="dash-secondary rc-preview__count">{membersLabel(preview.member_count, language)}</p>
    </section>

    <ConfirmDialog request={confirm} language={language} busy={busy} onCancel={() => setConfirm(null)} />
    <ConfirmDialog language={language} busy={false} onCancel={guard.stay} request={guard.pending && {
      title: t(['مغادرة دون حفظ التغييرات؟', 'Leave without saving your changes?'], language),
      text: t(['في هذه الفترة تغييرات لم تُحفظ بعد. إذا غادرت الآن فستُفقد. ابقَ في الصفحة ثم اختر «حفظ المسودة» للاحتفاظ بها.', 'This period has changes that are not saved yet. If you leave now they will be lost. Stay on the page and choose “Save draft” to keep them.'], language),
      cancel: t(['البقاء في الصفحة', 'Stay on this page'], language), confirm: t(['المغادرة دون حفظ', 'Leave without saving'], language), run: guard.leave, danger: true,
    }} titleId="rc-leave-title" />
  </>;
}

export default function RecognitionManager({ view, ...props }) {
  return view === 'list' ? <PeriodList {...props} /> : <PeriodEditor {...props} />;
}
