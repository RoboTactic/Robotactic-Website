import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../../services/api/client';
import { messageForError } from './errorMessages';
import { arcadeMapChoice, arcadeMapSaveRequest } from '../../data/arcadeMap';
import './SponsorsManager.css'; // the shared dialog (sp-dialog)
import './LeagueAdmin.css'; // the shared admin list styles (la-*)

/*
  Game and Hacker Mode visibility (/dashboard/feature-visibility), Super Admin only (the server enforces the same,
  scopes "feature-visibility" and "audit"; Private Preview revision 5, decisions D-A to D-G).
  Visibility controls whether the public website LISTS a game. It never controls access: every game's direct link
  works for anyone in every state, and Private Preview is not confidential. Every change is confirmed and written
  to the admin audit log, shown below with permission changes.
*/
const t = (pair, language) => pair[language === 'ar' ? 0 : 1];
const NAMES = {
  'robo-factory': ['مصنع الروبوتات', 'Robo Factory'], 'robo-pairs': ['ذاكرة القطع', 'Robo Pairs'], 'face-lab': ['مختبر الوجوه', 'Face Lab'],
  'circuit-rush': ['سباق الدوائر', 'Circuit Rush'], 'robo-recall': ['تحدّي التذكّر', 'Robo Recall'], 'robo-snake': ['أفعى الروبوت', 'Robo Snake'],
  'hidden-protocol': ['الوضع السري (Hacker Mode)', 'Hacker Mode (Hidden Protocol)'],
};
const STATES = {
  public: ['عام', 'Public'],
  private_preview: ['معاينة خاصة', 'Private Preview'],
  hidden: ['مخفي', 'Hidden'],
};
const STATE_HELP = {
  public: ['مدرجة في الموقع، ورابطها المباشر يعمل.', 'Listed on the website; its direct link works.'],
  private_preview: ['غير مدرجة؛ رابطها المباشر يعمل لأي أحد ويُظهر تنبيه «معاينة». ليست سرية.', 'Not listed; its direct link works for anyone and shows a Preview notice. Not confidential.'],
  hidden: ['غير مدرجة؛ رابطها المباشر يعمل لأي أحد.', 'Not listed; its direct link works for anyone.'],
};
const ACTIONS = {
  visibility_changed: ['تغيير الظهور', 'Visibility changed'],
  admin_created: ['إنشاء حساب', 'Account created'], admin_deleted: ['حذف حساب', 'Account deleted'],
  admin_role_changed: ['تغيير الدور', 'Role changed'], admin_permission_granted: ['منح صلاحية', 'Permission granted'],
  admin_permission_revoked: ['سحب صلاحية', 'Permission revoked'], admin_activated: ['تفعيل حساب', 'Account activated'],
  admin_deactivated: ['تعطيل حساب', 'Account deactivated'], admin_password_reset: ['إعادة تعيين كلمة المرور', 'Password reset'],
  league_schedule_changed: ['تغيير جدول المسابقة', 'Competition schedule changed'],
  section_visibility_changed: ['تغيير ظهور قسم في الموقع', 'Website section visibility changed'], league_result_excluded: ['استبعاد نتيجة في الدوري', 'League result excluded'],
  league_results_finalized: ['اعتماد نتائج الدوري الرسمية', 'League results finalised'],
  league_player_reset: ['تصفير نتائج لاعب في الدوري', 'League player’s scores reset'], league_reset: ['تصفير الدوري بالكامل', 'Whole League reset'], league_reset_undone: ['تراجع عن تصفير الدوري', 'League reset undone'],
};
const when = (value, language) => (value ? new Intl.DateTimeFormat(language === 'ar' ? 'ar-SA-u-nu-latn-ca-gregory' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Riyadh' }).format(new Date(value)) : '—');
const directLink = (feature) => `${window.location.origin}${feature === 'hidden-protocol' ? '/#hidden-protocol' : `/arcade/${feature}`}`;

function ChangeDialog({ change, language, onDone, onCancel }) {
  const dialog = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [warning, setWarning] = useState(false);
  useEffect(() => {
    const element = dialog.current;
    if (change && !element.open) { setError(null); setWarning(false); element.showModal(); }
    if (!change && element.open) element.close();
  }, [change]);
  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    try {
      await apiRequest(`/admin/feature-visibility/${encodeURIComponent(change.feature)}`, { method: 'PATCH',
        body: JSON.stringify({ state: change.to, confirm: true, ...(warning ? { confirmCompetition: true } : {}) }) });
      onDone(change);
    } catch (issue) {
      // An open League competition: a second, warning confirmation (D-E). Nothing in the League changes.
      if (issue?.status === 409 && !warning) setWarning(true);
      else setError(messageForError(issue, language));
    } finally { setBusy(false); }
  };
  const name = change ? t(NAMES[change.feature], language) : '';
  return (
    <dialog ref={dialog} className="sp-dialog" aria-labelledby="fv-change-title" onCancel={(event) => { event.preventDefault(); if (!busy) onCancel(); }}>
      {change && (
        <form onSubmit={submit} noValidate>
          <h2 id="fv-change-title">{t([`تغيير ظهور «${name}» إلى «${t(STATES[change.to], 'ar')}»؟`, `Change ${name} to ${t(STATES[change.to], 'en')}?`], language)}</h2>
          <p>{change.to === 'public'
            ? t(['ستُدرج في صفحات الموقع العامة.', 'It will be listed on the public website.'], language)
            : t(['ستُزال من قوائم الموقع العامة. رابطها المباشر يبقى يعمل لأي أحد، ولا يُحذف أي شيء.', 'It will be removed from the public website’s lists. Its direct link keeps working for anyone, and nothing is deleted.'], language)}</p>
          {warning && (
            <p className="la-error" role="alert">{t(['مسابقة الدوري مفتوحة الآن. يستطيع اللاعبون متابعة اللعب بالرابط وتبقى نتائجهم ولوحات الصدارة كما هي؛ فقط تختفي اللعبة من القوائم العامة. أكّد مرة أخرى للمتابعة.',
              'A League competition is open. Players can keep playing by link, and their results and leaderboards stay as they are; only the game leaves the public lists. Confirm again to continue.'], language)}</p>
          )}
          {error && <p className="la-error" role="alert">{error}</p>}
          <div className="sp-dialog-actions">
            <button type="button" className="dash-action" onClick={onCancel} disabled={busy}>{t(['إلغاء', 'Cancel'], language)}</button>
            <button type="submit" className="dash-action dash-action--primary" disabled={busy}>
              {busy ? t(['جارٍ التنفيذ…', 'Working…'], language) : warning ? t(['نعم، أخفِها من القوائم', 'Yes, remove it from the lists'], language) : t(['تأكيد', 'Confirm'], language)}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}

function FeatureRow({ item, language, onChoose, notify }) {
  const [choice, setChoice] = useState(item.state);
  useEffect(() => { setChoice(item.state); }, [item.state]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(directLink(item.feature)); notify?.(t(['نُسخ الرابط المباشر.', 'Direct link copied.'], language)); }
    catch { notify?.(directLink(item.feature)); }
  };
  const selectId = `fv-state-${item.feature}`;
  return (
    <li className="la-item">
      <div className="la-item__main">
        <strong>{t(NAMES[item.feature], language)}</strong>
        <span className={`la-chip${item.state === 'public' ? '' : ' la-chip--off'}`}>{t(STATES[item.state], language)}</span>
        <span className="la-muted">{t(STATE_HELP[item.state], language)}</span>
        <span className="la-muted">{item.lastChange
          ? t([`آخر تغيير: ${when(item.lastChange.at, 'ar')} · ${item.lastChange.actorLogin}`, `Last change: ${when(item.lastChange.at, 'en')} · ${item.lastChange.actorLogin}`], language)
          : t(['لم يتغيّر منذ البداية.', 'Not changed yet.'], language)}</span>
      </div>
      <div className="la-item__actions">
        <label className="la-inline" htmlFor={selectId}><span>{t(['الحالة', 'State'], language)}</span></label>
        <select id={selectId} className="fv-select" value={choice} onChange={(event) => setChoice(event.target.value)}>
          {Object.entries(STATES).map(([value, label]) => <option key={value} value={value}>{t(label, language)}</option>)}
        </select>
        <button type="button" className="dash-action" disabled={choice === item.state} onClick={() => onChoose({ feature: item.feature, from: item.state, to: choice })}>{t(['تطبيق', 'Apply'], language)}</button>
        <button type="button" className="dash-action" onClick={copy}>{t(['نسخ الرابط المباشر', 'Copy direct link'], language)}</button>
      </div>
    </li>
  );
}

function useList(path) {
  const [state, setState] = useState({ rows: null, error: null });
  const load = useCallback((forceRefresh = false) => {
    apiRequest(path, { forceRefresh }).then((rows) => setState({ rows, error: null }), (error) => setState({ rows: null, error }));
  }, [path]);
  useEffect(() => { load(); }, [load]);
  return { ...state, reload: () => load(true) };
}

/*
  The Arcade map on the website: the existing Games section setting (`games`, migration 027), saved through the
  existing PATCH /api/admin/section-visibility/games (the server checks sign-in, Super Admin scope and the site
  origin, and writes the change to the admin audit log). Visibility only: hidden takes the Games link and the buttons
  to /arcade off the website and marks the map noindex; the map and every game keep opening by their direct links,
  and the games inside the map follow only their own state above.
*/
function ArcadeMapVisibility({ language, onSaved }) {
  const sections = useList('/admin/section-visibility');
  const savedChoice = arcadeMapChoice(sections.rows);
  const current = savedChoice === null ? null : savedChoice === 'shown';
  const [choice, setChoice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  useEffect(() => { if (savedChoice !== null) setChoice(savedChoice); }, [savedChoice]);
  const apply = async (event) => {
    event.preventDefault();
    if (busy || choice === null) return;
    setBusy(true); setMessage(null);
    try {
      const request = arcadeMapSaveRequest(choice);
      const saved = await apiRequest(request.path, { method: request.method, body: JSON.stringify(request.body) });
      sections.reload();
      setMessage({ ok: true, text: t(saved?.visible
        ? ['حُفظ: خريطة الألعاب ظاهرة في الموقع.', 'Saved: the Arcade map is shown on the website.']
        : ['حُفظ: خريطة الألعاب مخفية من الموقع. رابطها المباشر ما زال يعمل.', 'Saved: the Arcade map is hidden from the website. Its direct link still works.'], language) });
      onSaved?.();
    } catch (issue) {
      setMessage({ ok: false, text: messageForError(issue, language) });
    } finally { setBusy(false); }
  };
  const options = [
    ['shown', ['ظاهرة في الموقع', 'Shown on the website'], ['يظهر رابط «الألعاب» في قائمة الموقع، وتصل إليها الأزرار المؤدية إلى /arcade.', 'The Games link shows in the site menu, and buttons lead to /arcade.']],
    ['hidden', ['مخفية من الموقع', 'Hidden from the website'], ['لا يظهر لها رابط في الموقع، وتُطلب من محركات البحث عدم فهرستها. رابطها المباشر يبقى يعمل.', 'No link to it on the website, and search engines are asked not to index it. Its direct link keeps working.']],
  ];
  return (
    <section className="dash-card la-section" aria-labelledby="fv-map">
      <h2 id="fv-map">{t(['خريطة الألعاب في الموقع', 'Arcade map on the website'], language)}</h2>
      <p className="la-muted">{t(['يتحكم هذا الإعداد في ظهور خريطة الألعاب في الموقع العام فقط، لا في تشغيلها: الرابط المباشر /arcade يفتح الخريطة كاملة في الحالتين، والألعاب داخلها تتبع حالة كل لعبة أدناه. ليس وسيلة حماية.',
        'This controls only whether the public website shows the Arcade map, not whether it runs: the direct link /arcade opens the whole map either way, and the games inside it follow each game’s own state below. It is not a protection.'], language)}</p>
      {sections.error && <p className="la-error" role="alert">{messageForError(sections.error, language)}</p>}
      {current !== null && (
        <form onSubmit={apply} noValidate>
          <fieldset className="la-item fv-map" disabled={busy}>
            <legend className="sr-only">{t(['ظهور خريطة الألعاب', 'Arcade map visibility'], language)}</legend>
            <div className="la-item__main">
              <span>{t(['الحالة الحالية:', 'Current:'], language)} <span className={`la-chip${current ? '' : ' la-chip--off'}`}>{t(current ? options[0][1] : options[1][1], language)}</span></span>
              {options.map(([value, label, help]) => (
                <label key={value} className="sp-radio">
                  <input type="radio" name="fv-map" value={value} checked={choice === value} onChange={() => setChoice(value)} />
                  <span><strong>{t(label, language)}</strong> <span className="la-muted">{t(help, language)}</span></span>
                </label>
              ))}
            </div>
            <div className="la-item__actions">
              <button type="submit" className="dash-action dash-action--primary" disabled={busy || choice === savedChoice}>
                {busy ? t(['جارٍ الحفظ…', 'Saving…'], language) : t(['تطبيق', 'Apply'], language)}
              </button>
            </div>
          </fieldset>
        </form>
      )}
      {message && <p className={message.ok ? 'la-muted' : 'la-error'} role={message.ok ? 'status' : 'alert'}>{message.text}</p>}
    </section>
  );
}

function auditLine(row, language) {
  const detail = row.detail || {};
  if (row.action === 'visibility_changed') return `${t(NAMES[row.targetId] ?? [row.targetId, row.targetId], language)}: ${t(STATES[detail.from] ?? [detail.from, detail.from], language)} → ${t(STATES[detail.to] ?? [detail.to, detail.to], language)}`;
  if (row.action === 'league_schedule_changed') {
    const span = (value) => (value ? `${when(value.startsAt, language)} – ${when(value.endsAt, language)} · ${value.publishTime}` : t(['غير مضبوط', 'not set'], language));
    return `${span(detail.from)} → ${span(detail.to)} (Asia/Riyadh)`;
  }
  if (row.action === 'section_visibility_changed') {
    const shownText = (value) => t(value ? ['ظاهر', 'visible'] : value === false ? ['مخفي', 'hidden'] : ['غير مضبوط', 'not set'], language);
    const name = row.targetId === 'games' ? t(['الألعاب', 'Games'], language) : row.targetId;
    return `${name}: ${shownText(detail.from)} → ${shownText(detail.to)}`;
  }
  if (row.action === 'league_result_excluded') return `${t(['الجولة', 'Round'], language)} ${row.targetId.slice(0, 8)}… · ${detail.reason ?? ''}`;
  if (row.action === 'league_player_reset') return `${t(['اللاعب', 'Player'], language)} ${row.targetId.slice(0, 8)}… · ${t([`${detail.results} نتيجة`, `${detail.results} results`], language)}`;
  if (row.action === 'league_reset' || row.action === 'league_reset_undone') return t([`${detail.players} لاعب · ${detail.results} نتيجة`, `${detail.players} players · ${detail.results} results`], language);
  if (detail.from) return `${row.targetLabel ?? '#' + row.targetId}: ${detail.from} → ${detail.to}`;
  if (detail.scopes) return `${row.targetLabel ?? '#' + row.targetId}: ${detail.scopes.join('، ')}`;
  return row.targetLabel ?? `#${row.targetId}`;
}

export default function FeatureVisibility({ language, notify }) {
  const features = useList('/admin/feature-visibility');
  const audit = useList('/admin/audit');
  const [change, setChange] = useState(null);
  const done = () => {
    setChange(null);
    features.reload(); audit.reload();
    notify?.(t(['حُفظ التغيير وسُجّل.', 'Saved and logged.'], language));
  };
  const groups = [['game', ['الألعاب', 'Games']], ['special', ['ميزات خاصة', 'Special features']]];
  return (
    <div className="la">
      <header className="dash-heading">
        <div>
          <span className="dash-overline" lang="en">VISIBILITY</span>
          <h1 tabIndex="-1">{t(['ظهور الألعاب', 'Game visibility'], language)}</h1>
          <p>{t(['تحدّد ما تعرضه صفحات الموقع العامة، لا من يستطيع اللعب: الرابط المباشر لكل لعبة يعمل لأي أحد في كل الحالات. كل تغيير يحتاج تأكيدًا ويُسجَّل.',
            'Choose what the public website lists, not who can play: every game’s direct link works for anyone in every state. Every change is confirmed and logged.'], language)}</p>
        </div>
      </header>
      <ArcadeMapVisibility language={language} onSaved={() => { audit.reload(); notify?.(t(['حُفظ التغيير وسُجّل.', 'Saved and logged.'], language)); }} />
      {features.error && <p className="la-error" role="alert">{messageForError(features.error, language)}</p>}
      {features.rows && groups.map(([kind, label]) => (
        <section key={kind} className="dash-card la-section" aria-labelledby={`fv-${kind}`}>
          <h2 id={`fv-${kind}`}>{t(label, language)}</h2>
          <ul className="la-list">{features.rows.filter((item) => item.kind === kind).map((item) => <FeatureRow key={`${item.feature}-${item.state}`} item={item} language={language} onChoose={setChange} notify={notify} />)}</ul>
        </section>
      ))}
      <section className="dash-card la-section" aria-labelledby="fv-audit">
        <h2 id="fv-audit">{t(['سجل الإدارة', 'Admin audit log'], language)}</h2>
        <p className="la-muted">{t(['تغييرات الظهور والصلاحيات: من، وماذا، ومتى. لا يمكن تعديل السجل أو حذفه.', 'Visibility and permission changes: who, what and when. The log cannot be edited or deleted.'], language)}</p>
        {audit.error && <p className="la-error" role="alert">{messageForError(audit.error, language)}</p>}
        {audit.rows?.length === 0 && <p className="la-muted">{t(['لا تغييرات بعد.', 'No changes yet.'], language)}</p>}
        {audit.rows?.length > 0 && (
          <ul className="la-list">
            {audit.rows.map((row) => (
              <li key={row.id} className="la-item la-item--log">
                <span>{t(ACTIONS[row.action] ?? [row.action, row.action], language)}</span>
                <strong dir="auto">{auditLine(row, language)}</strong>
                <span className="la-muted"><bdi dir="ltr">{row.actorLogin}</bdi> · {when(row.at, language)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <ChangeDialog change={change} language={language} onDone={done} onCancel={() => setChange(null)} />
    </div>
  );
}
