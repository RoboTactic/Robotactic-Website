import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { apiRequest } from '../../services/api/client';
import { createDashboardRecord, deleteDashboardRecord, updateDashboardRecord, uploadDashboardImage } from '../../services/api/dashboard';
import { useDashboardData } from '../../services/api/useDashboardData';
import SectionVisibilityPanel from './SectionVisibilityPanel';
import { useSectionVisibility } from '../../services/api/SectionVisibility';
import Icon from '../../components/Icon/Icon';
import SponsorCard, { SponsorMark } from '../../components/SponsorCard/SponsorCard';
import { CATEGORY_KEYS, SPONSOR_CATEGORIES, SPONSOR_LIMITS, SPONSOR_SECTIONS, TIER_SIZE, categoryOf, sponsorText, validateSponsorForm } from '../../data/sponsors';
import { messageForError } from './errorMessages';
import './SponsorsManager.css';

/*
  Sponsors & Partners (/dashboard/sponsors), Super Admin only (the server enforces the same).
  List: overview counts, search and filters, a table with order controls, publish/unpublish and a
  guarded delete. Editor: every field, logo upload or link, and a live preview of the public card
  before publishing. Writes go through the shared admin API, which refreshes the dashboard and the
  public page caches.
*/
const BASE = '/dashboard/sponsors';
const t = (pair, language) => pair[language === 'ar' ? 0 : 1];
const EMPTY = { name_ar: '', name_en: '', description_ar: '', description_en: '', category: '', sponsorship_tier_ar: '', sponsorship_tier_en: '', website_url: '', logo_url: '', display_order: '', is_published: false, is_featured: false, is_demo: false };
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const categoryIndex = (key) => CATEGORY_KEYS.indexOf(key);
const sortForTable = (records) => [...records].sort((a, b) => categoryIndex(a.category) - categoryIndex(b.category)
  || (a.display_order ?? Number.MAX_SAFE_INTEGER) - (b.display_order ?? Number.MAX_SAFE_INTEGER) || a.id - b.id);
const sizeFor = (category) => TIER_SIZE[category] || SPONSOR_SECTIONS.find((section) => section.categories.includes(category))?.size || 'md';

// A logo that cannot be loaded (moved, private or not an image) falls back to the name mark, as on the public card.
function LogoThumb({ src, record, alt = '', large = false, failedNote }) {
  const [failed, setFailed] = useState('');
  const broken = Boolean(src) && failed === src;
  return <>
    <span className={`sp-thumb${large ? ' sp-thumb--large' : ''}`}>{src && !broken ? <img src={src} alt={alt} loading="lazy" onError={() => setFailed(src)} /> : <SponsorMark record={record} />}</span>
    {broken && failedNote && <p className="dash-secondary sp-logo-failed" role="status">{failedNote}</p>}
  </>;
}

function Heading({ title, description, action }) {
  return <header className="dash-heading"><div><span className="dash-overline" lang="en">PARTNERS</span><h1 tabIndex="-1">{title}</h1>{description && <p>{description}</p>}</div>{action}</header>;
}

function DeleteDialog({ record, language, busy, onCancel, onDelete, onUnpublish, afterClose }) {
  const dialog = useRef(null);
  const cancel = useRef(null);
  const [understood, setUnderstood] = useState(false);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (record && !element.open) { setUnderstood(false); element.showModal(); cancel.current?.focus(); }
    if (!record && element.open) { element.close(); afterClose?.(); } // close() first returns focus to the opener
  }, [record]);
  const name = record ? (language === 'en' ? record.name_en : record.name_ar) : '';
  return (
    <dialog ref={dialog} className="sp-dialog" aria-labelledby="sp-delete-title" aria-describedby="sp-delete-text" onCancel={(event) => { event.preventDefault(); if (!busy) onCancel(); }}>
      {record && <>
        <h2 id="sp-delete-title">{t(['حذف السجل نهائيًا؟', 'Delete this record permanently?'], language)}</h2>
        <p id="sp-delete-text"><bdi>{name}</bdi> — {t(['سيُحذف السجل وبطاقته العامة نهائيًا، ولا يمكن التراجع عن ذلك.', 'The record and its public card will be removed for good. This cannot be undone.'], language)}</p>
        {record.is_published && <p className="dash-secondary">{t(['تريد إخفاءه فقط؟ «إلغاء النشر» يبقيه هنا كمسودة.', 'Only want to hide it? Unpublish keeps it here as a draft.'], language)}</p>}
        <label className="sp-confirm"><input type="checkbox" checked={understood} onChange={(event) => setUnderstood(event.target.checked)} disabled={busy} />{t(['أفهم أن الحذف نهائي.', 'I understand that deleting is permanent.'], language)}</label>
        <div className="sp-dialog-actions">
          <button ref={cancel} type="button" className="dash-action" onClick={onCancel} disabled={busy}>{t(['إلغاء', 'Cancel'], language)}</button>
          {record.is_published && <button type="button" className="dash-action" onClick={onUnpublish} disabled={busy}>{t(['إلغاء النشر بدلًا من ذلك', 'Unpublish instead'], language)}</button>}
          <button type="button" className="dash-action dash-action--danger" onClick={onDelete} disabled={busy || !understood}>{busy ? t(['جارٍ الحذف…', 'Deleting…'], language) : t(['حذف نهائي', 'Delete permanently'], language)}</button>
        </div>
      </>}
    </dialog>
  );
}

function SponsorList({ language, admin, notify, onSessionExpired }) {
  const pageVisible = useSectionVisibility().isPathVisible('/sponsors'); // the public page exists only while its switch is on
  const { data, loading, failure, reload } = useDashboardData('/admin/sponsors', onSessionExpired);
  const records = useMemo(() => sortForTable(data || []), [data]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);
  const resultCount = useRef(null);
  const focusCountAfterClose = useRef(false);
  const error = failure ? messageForError(failure, language) : '';
  const format = new Intl.NumberFormat(language === 'ar' ? 'ar-SA-u-nu-latn' : 'en-US');
  const stats = useMemo(() => ({
    total: records.length,
    published: records.filter((record) => record.is_published).length,
    drafts: records.filter((record) => !record.is_published).length,
    demo: records.filter((record) => record.is_demo).length,
    byCategory: SPONSOR_CATEGORIES.map((item) => ({ ...item, count: records.filter((record) => record.category === item.key).length })),
  }), [records]);
  const search = query.trim().toLocaleLowerCase();
  const filtered = records.filter((record) => (!category || record.category === category)
    && (!status || (status === 'published' ? record.is_published : status === 'draft' ? !record.is_published : record.is_demo))
    && (!search || [record.name_ar, record.name_en, record.sponsorship_tier_ar, record.sponsorship_tier_en, ...(categoryOf(record.category)?.label || [])].join(' ').toLocaleLowerCase().includes(search)));
  const siblings = (record) => records.filter((item) => item.category === record.category);

  async function run(record, work, done) {
    setBusy(record.id);
    try { await work(); notify(t(done, language)); return true; }
    catch (issue) { if (issue.status === 401) onSessionExpired(); notify(messageForError(issue, language)); return false; }
    finally { setBusy(null); }
  }
  const togglePublish = (record) => run(record, () => updateDashboardRecord('sponsors', record.id, { is_published: !record.is_published }),
    record.is_published ? ['أُلغي النشر؛ السجل محفوظ كمسودة.', 'Unpublished. The record is kept as a draft.'] : ['نُشر السجل في صفحة الرعاة.', 'Published on the Sponsors page.']);
  const move = (record, direction) => run(record, () => apiRequest(`/admin/sponsors/${encodeURIComponent(record.id)}/move`, { method: 'POST', body: JSON.stringify({ direction }) }),
    ['تم تحديث الترتيب.', 'Order updated.']);
  async function confirmDelete() {
    const record = pendingDelete;
    if (await run(record, () => deleteDashboardRecord('sponsors', record.id), ['تم حذف السجل.', 'Record deleted.'])) {
      focusCountAfterClose.current = true; // the row and its Delete button are gone
      setPendingDelete(null);
    }
  }
  async function unpublishInstead() {
    const record = pendingDelete;
    if (await run(record, () => updateDashboardRecord('sponsors', record.id, { is_published: false }), ['أُلغي النشر؛ السجل محفوظ كمسودة.', 'Unpublished. The record is kept as a draft.'])) setPendingDelete(null);
  }

  return <>
    <Heading title={t(['الرعاة والشركاء', 'Sponsors & Partners'], language)}
      description={t(['تظهر السجلات المنشورة فقط في صفحة الرعاة وشركاء النجاح، مرتبة حسب الفئة.', 'Only published records appear on the Sponsors & Partners page, grouped by category.'], language)}
      action={<div className="sp-heading-actions">{pageVisible && <Link className="dash-action" to="/sponsors" target="_blank" rel="noopener noreferrer">{t(['عرض الصفحة العامة', 'View public page'], language)}<Icon name="externalLink" size={16} /></Link>}<Link className="dash-action dash-action--primary" to={`${BASE}/new`}><span aria-hidden="true">+</span> {t(['إضافة راعٍ أو شريك', 'Add sponsor or partner'], language)}</Link></div>} />
    {/* Whole-page switch (off until enabled); each record keeps its own published/draft state below. */}
    <SectionVisibilityPanel resource="sponsors" {...{ language, admin, notify, onSessionExpired }} />

    <section className="sp-overview" aria-label={t(['نظرة عامة', 'Overview'], language)}>
      <dl className="sp-stats">
        {[['total', ['إجمالي السجلات', 'Total records']], ['published', ['منشور', 'Published']], ['drafts', ['مسودات وغير منشور', 'Drafts and unpublished']], ['demo', ['سجلات تجريبية', 'Demo records']]].map(([key, label]) => (
          <div key={key} className={`sp-stat sp-stat--${key}`}><dt>{t(label, language)}</dt><dd>{loading ? '—' : format.format(stats[key])}</dd></div>
        ))}
      </dl>
      <div className="sp-categories">
        <h2>{t(['حسب الفئة', 'By category'], language)}</h2>
        <ul>{stats.byCategory.map((item) => (
          <li key={item.key}><button type="button" className={`sp-category-filter${category === item.key ? ' is-active' : ''}`} aria-pressed={category === item.key} onClick={() => setCategory(category === item.key ? '' : item.key)}>
            <span>{t(item.label, language)}</span><strong>{format.format(item.count)}</strong>
          </button></li>
        ))}</ul>
      </div>
    </section>

    <div className="dash-filters sp-filters" role="search">
      <div className="dash-search dash-filter-search"><label htmlFor="sp-search">{t(['بحث', 'Search'], language)}</label><div className="dash-search-input"><Icon name="search" size={20} /><input id="sp-search" type="search" value={query} maxLength="100" onChange={(event) => setQuery(event.target.value)} placeholder={t(['ابحث بالاسم العربي أو الإنجليزي…', 'Search Arabic or English names…'], language)} /></div></div>
      <label>{t(['الفئة', 'Category'], language)}<select value={category} onChange={(event) => setCategory(event.target.value)}><option value="">{t(['كل الفئات', 'All categories'], language)}</option>{SPONSOR_CATEGORIES.map((item) => <option key={item.key} value={item.key}>{t(item.label, language)}</option>)}</select></label>
      <label>{t(['الحالة', 'Status'], language)}<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="">{t(['الكل', 'All'], language)}</option><option value="published">{t(['منشور', 'Published'], language)}</option><option value="draft">{t(['مسودة', 'Draft'], language)}</option><option value="demo">{t(['تجريبي', 'Demo'], language)}</option></select></label>
    </div>

    {error && <div className="dash-empty" role="alert"><p>{error}</p><button type="button" className="dash-action" onClick={reload}>{t(['إعادة المحاولة', 'Retry'], language)}</button></div>}
    {loading ? <p role="status">{t(['جارٍ تحميل السجلات…', 'Loading records…'], language)}</p> : !error && (filtered.length === 0
      ? <div className="dash-empty dash-empty--records" role="status"><Icon name="partners" size={32} /><h2>{t(records.length ? ['لا توجد نتائج مطابقة.', 'No matching results.'] : ['لا توجد سجلات بعد.', 'No records yet.'], language)}</h2><p>{t(records.length ? ['غيّر البحث أو التصفية.', 'Change the search or filters.'] : ['أضف أول راعٍ أو شريك؛ يبقى مسودة حتى تنشره.', 'Add the first sponsor or partner. It stays a draft until you publish it.'], language)}</p></div>
      : <>
        <p ref={resultCount} tabIndex={-1} className="dash-result-count" role="status">{t(['عدد النتائج', 'Results'], language)}: {format.format(filtered.length)}</p>
        <div className="sp-table-wrap">
          <table className="sp-table">
            <caption className="dash-visually-hidden">{t(['سجلات الرعاة والشركاء', 'Sponsor and partner records'], language)}</caption>
            <thead><tr>
              <th scope="col">{t(['الشعار', 'Logo'], language)}</th><th scope="col">{t(['الاسم بالعربية', 'Arabic name'], language)}</th><th scope="col">{t(['الاسم بالإنجليزية', 'English name'], language)}</th>
              <th scope="col">{t(['الفئة', 'Category'], language)}</th><th scope="col">{t(['مستوى الرعاية', 'Sponsorship tier'], language)}</th><th scope="col">{t(['الحالة', 'Status'], language)}</th>
              <th scope="col">{t(['الترتيب', 'Order'], language)}</th><th scope="col"><span className="dash-visually-hidden">{t(['الإجراءات', 'Actions'], language)}</span></th>
            </tr></thead>
            <tbody>{filtered.map((record) => {
              const group = siblings(record); const position = group.findIndex((item) => item.id === record.id);
              const nameForLabel = language === 'en' ? record.name_en : record.name_ar;
              const rowBusy = busy === record.id;
              // aria-disabled rather than disabled: the pressed button keeps keyboard focus while the row moves.
              const noUp = rowBusy || position <= 0; const noDown = rowBusy || position === group.length - 1;
              return <tr key={record.id} aria-busy={rowBusy}>
                <td data-label={t(['الشعار', 'Logo'], language)}><LogoThumb src={record.logo_url} record={record} /></td>
                <td data-label={t(['الاسم بالعربية', 'Arabic name'], language)} lang="ar" dir="rtl"><strong className="sp-name">{record.name_ar}</strong>
                  <span className="sp-flags">{record.is_featured && <span className="sp-flag sp-flag--featured">{t(['مميز', 'Featured'], language)}</span>}{record.is_demo && <span className="sp-flag sp-flag--demo">{t(['تجريبي', 'Demo'], language)}</span>}</span></td>
                <td data-label={t(['الاسم بالإنجليزية', 'English name'], language)} lang="en" dir="ltr">{record.name_en}</td>
                <td data-label={t(['الفئة', 'Category'], language)}>{t(categoryOf(record.category)?.label || [record.category, record.category], language)}</td>
                <td data-label={t(['مستوى الرعاية', 'Sponsorship tier'], language)}>{sponsorText(record, 'sponsorship_tier', language) || '—'}</td>
                <td data-label={t(['الحالة', 'Status'], language)}><span className={`dash-status dash-status--${record.is_published ? 'on' : 'soon'}`}>{t(record.is_published ? ['منشور', 'Published'] : ['مسودة', 'Draft'], language)}</span></td>
                <td data-label={t(['الترتيب', 'Order'], language)}><div className="sp-order">
                  <span className="sp-order-value" dir="ltr">{record.display_order ?? '—'}</span>
                  <button type="button" className="sp-order-button" onClick={() => { if (!noUp) move(record, 'up'); }} aria-disabled={noUp} aria-label={t([`نقل ${record.name_ar} للأعلى ضمن فئته`, `Move ${nameForLabel} up within its category`], language)}><Icon name="chevronLeft" size={18} className="sp-up" /></button>
                  <button type="button" className="sp-order-button" onClick={() => { if (!noDown) move(record, 'down'); }} aria-disabled={noDown} aria-label={t([`نقل ${record.name_ar} للأسفل ضمن فئته`, `Move ${nameForLabel} down within its category`], language)}><Icon name="chevronLeft" size={18} className="sp-down" /></button>
                </div></td>
                <td><div className="sp-row-actions">
                  <Link className="dash-action dash-action--edit" to={`${BASE}/${record.id}/edit`} aria-label={t([`تعديل ${record.name_ar}`, `Edit ${nameForLabel}`], language)}>{t(['تعديل', 'Edit'], language)}</Link>
                  <button type="button" className="dash-action" onClick={() => togglePublish(record)} disabled={rowBusy}>{t(record.is_published ? ['إلغاء النشر', 'Unpublish'] : ['نشر', 'Publish'], language)}</button>
                  <button type="button" className="dash-action dash-action--danger" onClick={() => setPendingDelete(record)} disabled={rowBusy} aria-label={t([`حذف ${record.name_ar}`, `Delete ${nameForLabel}`], language)}>{t(['حذف', 'Delete'], language)}</button>
                </div></td>
              </tr>;
            })}</tbody>
          </table>
        </div>
      </>)}
    <DeleteDialog record={pendingDelete} language={language} busy={busy != null && busy === pendingDelete?.id} onCancel={() => setPendingDelete(null)} onDelete={confirmDelete} onUnpublish={unpublishInstead}
      afterClose={() => { if (focusCountAfterClose.current) { focusCountAfterClose.current = false; resultCount.current?.focus(); } }} />
  </>;
}

const fromRecord = (record) => Object.fromEntries(Object.keys(EMPTY).map((key) => [key, typeof EMPTY[key] === 'boolean' ? Boolean(record[key]) : record[key] == null ? '' : String(record[key])]));
const optional = (value) => (String(value).trim() ? String(value).trim() : null);

function uploadMessage(issue, language) {
  if (issue.status === 503) return t(['رفع الشعارات غير مهيأ في الخادم بعد. الصق رابط الشعار (https) بدلًا من ذلك، أو اطلب تهيئة التخزين.', 'Logo uploads are not set up on the server yet. Paste the logo link (https) instead, or ask for storage to be set up.'], language);
  if (issue.status === 413) return t(['الشعار أكبر من 5 ميغابايت.', 'The logo is larger than 5 MB.'], language);
  if (issue.status === 415) return t(['استخدم صورة PNG أو JPEG أو WebP.', 'Use a PNG, JPEG or WebP image.'], language);
  if (issue.status === 400) return t(['الملف ليس صورة صالحة. جرّب ملفًا آخر.', 'The file is not a valid image. Try another file.'], language);
  return messageForError(issue, language);
}

function SponsorEditor({ language, notify, onSessionExpired }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: record, loading, failure } = useDashboardData(id ? `/admin/sponsors/${encodeURIComponent(id)}` : null, onSessionExpired, { editable: true });
  const [values, setValues] = useState(EMPTY);
  const [ready, setReady] = useState(!id);
  const [file, setFile] = useState(null);
  const [filePreview, setFilePreview] = useState('');
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [previewLanguage, setPreviewLanguage] = useState(language);
  const form = useRef(null);
  useEffect(() => { if (record && !ready) { setValues(fromRecord(record)); setReady(true); } }, [record, ready]);
  useEffect(() => () => { if (filePreview) URL.revokeObjectURL(filePreview); }, [filePreview]);
  const loadError = failure ? messageForError(failure, language) : '';
  if (id && loading) return <p role="status">{t(['جارٍ تحميل السجل…', 'Loading record…'], language)}</p>;
  if (id && !record) return <div className="dash-empty" role="alert"><p>{loadError || t(['تعذّر تحميل السجل.', 'Could not load the record.'], language)}</p><Link className="dash-action" to={BASE}>{t(['العودة للقائمة', 'Back to list'], language)}</Link></div>;

  const set = (key) => (event) => {
    const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
    setValues((current) => ({ ...current, [key]: value }));
    if (errors[key]) setErrors((current) => { const next = { ...current }; delete next[key]; return next; });
  };
  function chooseFile(event) {
    const chosen = event.target.files?.[0] || null;
    if (chosen && (!IMAGE_TYPES.includes(chosen.type) || chosen.size > 5 * 1024 * 1024)) {
      setErrors((current) => ({ ...current, logo_file: ['اختر صورة PNG أو JPEG أو WebP حتى 5 ميغابايت.', 'Choose a PNG, JPEG or WebP image up to 5 MB.'] }));
      event.target.value = ''; return;
    }
    setErrors((current) => { const next = { ...current }; delete next.logo_file; return next; });
    setFile(chosen);
    setFilePreview(chosen ? URL.createObjectURL(chosen) : '');
  }
  function removeLogo() {
    setFile(null); setFilePreview(''); setValues((current) => ({ ...current, logo_url: '' }));
    const input = form.current?.querySelector('#sp-logo-file'); if (input) input.value = '';
  }
  async function submit(event) {
    event.preventDefault();
    setFormError('');
    const found = validateSponsorForm(file ? { ...values, logo_url: '' } : values); // a chosen file replaces the link
    if (Object.keys(found).length) {
      setErrors(found);
      form.current?.querySelector(`[name="${Object.keys(found)[0]}"]`)?.focus();
      return;
    }
    setBusy(true);
    let logoUrl = optional(values.logo_url);
    if (file) {
      try { logoUrl = (await uploadDashboardImage('sponsors', file)).url; }
      catch (issue) { if (issue.status === 401) onSessionExpired(); setFormError(uploadMessage(issue, language)); setBusy(false); return; }
    }
    const payload = {
      name_ar: values.name_ar.trim(), name_en: values.name_en.trim(), description_ar: optional(values.description_ar), description_en: optional(values.description_en),
      category: values.category, sponsorship_tier_ar: optional(values.sponsorship_tier_ar), sponsorship_tier_en: optional(values.sponsorship_tier_en),
      website_url: optional(values.website_url), logo_url: logoUrl, is_published: values.is_published, is_featured: values.is_featured, is_demo: values.is_demo,
    };
    if (String(values.display_order).trim()) payload.display_order = Number(values.display_order);
    else if (!id) payload.display_order = null; // the server places a new record last in its category
    try {
      if (id) await updateDashboardRecord('sponsors', id, payload); else await createDashboardRecord('sponsors', payload);
      notify(t(values.is_published ? ['تم الحفظ والنشر في صفحة الرعاة.', 'Saved and published on the Sponsors page.'] : ['تم الحفظ كمسودة؛ لن يظهر للزوار حتى تنشره.', 'Saved as a draft. Visitors will not see it until you publish it.'], language));
      navigate(BASE);
    } catch (issue) {
      if (issue.status === 401) onSessionExpired();
      setFormError(messageForError(issue, language));
    } finally { setBusy(false); }
  }

  const fieldError = (key) => errors[key] && <p id={`sp-error-${key}`} className="sp-field-error" role="alert">{t(errors[key], language)}</p>;
  const field = (key, label, { type = 'text', required = false, multiline = false, dir, hint } = {}) => (
    <div className={`sp-field${multiline ? ' sp-field--full' : ''}`}>
      <label htmlFor={`sp-${key}`}>{t(label, language)}{required && <span className="sp-required" aria-hidden="true"> *</span>}</label>
      {multiline
        ? <textarea id={`sp-${key}`} name={key} value={values[key]} onChange={set(key)} rows="4" dir={dir} lang={dir === 'rtl' ? 'ar' : dir === 'ltr' ? 'en' : undefined} maxLength={SPONSOR_LIMITS[key]} aria-invalid={Boolean(errors[key])} aria-describedby={errors[key] ? `sp-error-${key}` : undefined} />
        : <input id={`sp-${key}`} name={key} type={type} value={values[key]} onChange={set(key)} dir={dir} lang={dir === 'rtl' ? 'ar' : dir === 'ltr' ? 'en' : undefined} required={required} maxLength={SPONSOR_LIMITS[key] || 2048} min={type === 'number' ? 1 : undefined} inputMode={type === 'number' ? 'numeric' : undefined} aria-invalid={Boolean(errors[key])} aria-describedby={errors[key] ? `sp-error-${key}` : hint ? `sp-hint-${key}` : undefined} />}
      {hint && <p id={`sp-hint-${key}`} className="dash-secondary">{t(hint, language)}</p>}
      {fieldError(key)}
    </div>
  );
  const previewRecord = { ...values, id: Number(id) || 0, display_order: Number(values.display_order) || null, logo_url: filePreview || optional(values.logo_url),
    name_ar: values.name_ar.trim() || t(['اسم الجهة', 'Organization name'], 'ar'), name_en: values.name_en.trim() || 'Organization name', category: values.category || 'main_sponsor' };
  const previewSize = sizeFor(values.category);

  return <>
    <Link className="dash-back" to={BASE}>{t(['إلغاء والعودة', 'Cancel and return'], language)}</Link>
    <Heading title={t(id ? ['تعديل راعٍ أو شريك', 'Edit sponsor or partner'] : ['إضافة راعٍ أو شريك', 'Add a sponsor or partner'], language)}
      description={t(['الحقول المعلّمة بـ * مطلوبة. راجع المعاينة قبل النشر.', 'Fields marked * are required. Check the preview before publishing.'], language)} />
    <div className="sp-editor">
      <form ref={form} className="dash-form dash-panel sp-form" onSubmit={submit} noValidate aria-busy={busy}>
        {Object.keys(errors).length > 0 && <p className="dash-form-error" role="alert">{t(['راجع الحقول المظللة أدناه.', 'Check the highlighted fields below.'], language)}</p>}
        <fieldset className="sp-group"><legend>{t(['الاسم والوصف', 'Name and description'], language)}</legend>
          {field('name_ar', ['الاسم بالعربية', 'Arabic name'], { required: true, dir: 'rtl' })}
          {field('name_en', ['الاسم بالإنجليزية', 'English name'], { required: true, dir: 'ltr' })}
          {field('description_ar', ['الوصف بالعربية', 'Arabic description'], { multiline: true, dir: 'rtl' })}
          {field('description_en', ['الوصف بالإنجليزية', 'English description'], { multiline: true, dir: 'ltr' })}
        </fieldset>
        <fieldset className="sp-group"><legend>{t(['التصنيف والترتيب', 'Category and order'], language)}</legend>
          <div className="sp-field">
            <label htmlFor="sp-category">{t(['الفئة', 'Category'], language)}<span className="sp-required" aria-hidden="true"> *</span></label>
            <select id="sp-category" name="category" value={values.category} onChange={set('category')} required aria-invalid={Boolean(errors.category)} aria-describedby={errors.category ? 'sp-error-category' : undefined}>
              <option value="">{t(['اختر الفئة…', 'Choose a category…'], language)}</option>
              {SPONSOR_CATEGORIES.map((item) => <option key={item.key} value={item.key}>{t(item.label, language)}</option>)}
            </select>
            {fieldError('category')}
          </div>
          {field('display_order', ['ترتيب العرض', 'Display order'], { type: 'number', dir: 'ltr', hint: ['اتركه فارغًا ليُضاف في آخر الفئة. يمكنك أيضًا الترتيب بالأسهم في القائمة.', 'Leave empty to add it last in its category. You can also reorder with the arrows in the list.'] })}
          {field('sponsorship_tier_ar', ['وصف الشراكة بالعربية (اختياري)', 'Sponsorship tier label, Arabic (optional)'], { dir: 'rtl', hint: ['مثل: «شريك التقنية». يظهر على البطاقة.', 'For example “Technology partner”. Shown on the card.'] })}
          {field('sponsorship_tier_en', ['وصف الشراكة بالإنجليزية (اختياري)', 'Sponsorship tier label, English (optional)'], { dir: 'ltr' })}
        </fieldset>
        <fieldset className="sp-group"><legend>{t(['الشعار والرابط', 'Logo and website'], language)}</legend>
          {field('website_url', ['رابط الموقع', 'Website URL'], { type: 'url', dir: 'ltr', hint: ['يبدأ بـ https:// ويفتح في تبويب جديد.', 'Starts with https:// and opens in a new tab.'] })}
          {field('logo_url', ['رابط الشعار (https)', 'Logo URL (https)'], { type: 'url', dir: 'ltr' })}
          <div className="sp-field sp-field--full">
            <span className="sp-label" id="sp-logo-label">{t(['أو ارفع الشعار', 'Or upload the logo'], language)}</span>
            <div className="sp-logo-row">
              <LogoThumb large src={filePreview || optional(values.logo_url)} record={previewRecord} alt={t(['معاينة الشعار', 'Logo preview'], language)}
                failedNote={t(['تعذّر تحميل صورة من هذا الرابط؛ ستظهر علامة الاسم بدلًا منها.', 'No image could be loaded from this link; the name mark will be shown instead.'], language)} />
              <div className="sp-logo-actions">
                <label className="dash-action sp-file-trigger" htmlFor="sp-logo-file">{t(file ? ['استبدال الملف', 'Replace file'] : ['اختيار ملف', 'Choose file'], language)}</label>
                <input id="sp-logo-file" className="sp-file-input" type="file" accept="image/png,image/jpeg,image/webp" onChange={chooseFile} aria-labelledby="sp-logo-label" aria-describedby="sp-logo-hint" />
                {(file || values.logo_url) && <button type="button" className="dash-action" onClick={removeLogo}>{t(['إزالة الشعار', 'Remove logo'], language)}</button>}
              </div>
            </div>
            <p id="sp-logo-hint" className="dash-secondary">{file ? <bdi>{file.name}</bdi> : t(['PNG أو JPEG أو WebP حتى 5 ميغابايت، ويفضّل بخلفية شفافة. الملف المرفوع يحل محل الرابط عند الحفظ. بدون شعار تُعرض علامة باسم الجهة.', 'PNG, JPEG or WebP up to 5 MB, ideally on a transparent background. An uploaded file replaces the link when saved. Without a logo, a mark made from the name is shown.'], language)}</p>
            {fieldError('logo_file')}
          </div>
        </fieldset>
        <fieldset className="sp-group"><legend>{t(['النشر', 'Publication'], language)}</legend>
          <div className="sp-field sp-field--full sp-choice" role="radiogroup" aria-label={t(['حالة النشر', 'Publication status'], language)}>
            <label className="sp-radio"><input type="radio" name="publication" checked={!values.is_published} onChange={() => setValues((current) => ({ ...current, is_published: false }))} />{t(['مسودة — لا تظهر للزوار', 'Draft — hidden from visitors'], language)}</label>
            <label className="sp-radio"><input type="radio" name="publication" checked={values.is_published} onChange={() => setValues((current) => ({ ...current, is_published: true }))} />{t(['منشور — يظهر في صفحة الرعاة', 'Published — shown on the Sponsors page'], language)}</label>
          </div>
          <label className="sp-check"><input type="checkbox" name="is_featured" checked={values.is_featured} onChange={set('is_featured')} />{t(['مميز — يظهر أولًا في فئته بإطار بارز', 'Featured — shown first in its category, highlighted'], language)}</label>
          <label className="sp-check"><input type="checkbox" name="is_demo" checked={values.is_demo} onChange={set('is_demo')} />{t(['سجل تجريبي خيالي — يظهر باسمه وفئته فقط، مع ملاحظة «محتوى تجريبي» أعلى الصفحة العامة', 'Fictional demo record — shown by name and category only, under a “Demo content” notice on the public page'], language)}</label>
        </fieldset>
        {formError && <p className="dash-form-error" role="alert">{formError}</p>}
        <div className="dash-form-actions">
          <button className="dash-action dash-action--primary" type="submit" disabled={busy}>{busy ? t(['جارٍ الحفظ…', 'Saving…'], language) : t(values.is_published ? ['حفظ ونشر', 'Save and publish'] : ['حفظ كمسودة', 'Save as draft'], language)}</button>
          <Link className="dash-action" to={BASE}>{t(['إلغاء', 'Cancel'], language)}</Link>
        </div>
      </form>

      <aside className="sp-preview" aria-label={t(['معاينة البطاقة العامة', 'Public card preview'], language)}>
        <div className="sp-preview-head">
          <h2>{t(['معاينة قبل النشر', 'Preview before publishing'], language)}</h2>
          <div className="sp-preview-language" role="group" aria-label={t(['لغة المعاينة', 'Preview language'], language)}>
            <button type="button" aria-pressed={previewLanguage === 'ar'} onClick={() => setPreviewLanguage('ar')} lang="ar">العربية</button>
            <button type="button" aria-pressed={previewLanguage === 'en'} onClick={() => setPreviewLanguage('en')} lang="en">English</button>
          </div>
        </div>
        <p className={`sp-preview-status${values.is_published ? ' is-published' : ''}`}>{t(values.is_published ? ['سيظهر في صفحة الرعاة بعد الحفظ.', 'Will appear on the Sponsors page after saving.'] : ['مسودة: لن يراها الزوار.', 'Draft: visitors will not see it.'], language)}</p>
        <div className="sp-preview-stage" lang={previewLanguage} dir={previewLanguage === 'ar' ? 'rtl' : 'ltr'}>
          <p className="sp-preview-category">{t(categoryOf(previewRecord.category)?.plural || ['', ''], previewLanguage)}</p>
          <SponsorCard record={previewRecord} language={previewLanguage} size={previewSize} preview />
        </div>
      </aside>
    </div>
  </>;
}

// The dashboard declares sponsors/new and sponsors/:id/edit itself, so they outrank its generic
// :section/new and :section/:id/edit routes (a nested splat would lose to them), and picks the view.
export default function SponsorsManager({ view = 'list', ...props }) {
  return view === 'list' ? <SponsorList {...props} /> : <SponsorEditor {...props} />;
}
