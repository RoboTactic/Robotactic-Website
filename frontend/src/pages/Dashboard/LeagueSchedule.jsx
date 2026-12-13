import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../../services/api/client';
import { messageForError } from './errorMessages';
import './LeagueAdmin.css'; // the shared admin styles (la-*)

/*
  Competition schedule (/dashboard/league-schedule), Super Admin only (the server enforces the same, scope
  "league-schedule"). All times are Riyadh time (Asia/Riyadh, UTC+03:00, no daylight saving).
    - Start: date and time. Saving the first schedule activates the competition; once it has started, the start
      cannot change.
    - End: the date only. The time is always 12:00 (approved rule C41). An end that has passed cannot change.
    - Daily leaderboard update: 00:00 (approved rule C66). Another time needs a specification change; the server
      refuses it.
  Every change asks for confirmation and is written to the admin audit log (old and new values, who and when).
*/
const t = (pair, language) => pair[language === 'ar' ? 0 : 1];
const OFFSET_MS = 3 * 60 * 60 * 1000;
// A UTC instant as Riyadh wall time: { date: 'YYYY-MM-DD', time: 'HH:MM' }.
const riyadh = (iso) => { const local = new Date(new Date(iso).getTime() + OFFSET_MS).toISOString(); return { date: local.slice(0, 10), time: local.slice(11, 16) }; };
const toInstant = (date, time) => `${date}T${time}:00+03:00`;
// The server's refusals in the page's language (matched on its message; anything else: the standard message).
const REFUSALS = [
  [/has started/, ['بدأت المسابقة؛ لم يعد بالإمكان تغيير بدايتها.', 'The competition has started; its start can no longer change.']],
  [/has ended/, ['انتهت المسابقة؛ لم يعد بالإمكان تغيير نهايتها (C42).', 'The competition has ended; its end can no longer change (C42).']],
  [/in the past/, ['لا يمكن أن تكون النهاية في الماضي.', 'The end cannot be in the past.']],
  [/after the start/, ['يجب أن تكون النهاية بعد البداية.', 'The end must be after the start.']],
  [/C41/, ['تنتهي المسابقة الساعة 12:00 بتوقيت الرياض (C41)؛ اختر تاريخ النهاية فقط.', 'The competition ends at 12:00 Riyadh time (C41); choose the end date only.']],
  [/C66/, ['تُحدَّث لوحات الصدارة الساعة 00:00 بتوقيت الرياض (C66). أي وقت آخر يحتاج تعديلًا في المواصفات أولًا.', 'The leaderboards update at 00:00 Riyadh time (C66). Another time needs a specification change first.']],
  [/not a valid date|with its UTC offset/, ['تاريخ أو وقت غير صالح.', 'An invalid date or time.']],
];
const refusal = (issue, language) => {
  const match = REFUSALS.find(([pattern]) => pattern.test(issue?.message ?? ''));
  return match ? t(match[1], language) : messageForError(issue, language);
};
const shown = (iso, language) => new Intl.DateTimeFormat(language === 'ar' ? 'ar-SA-u-nu-latn-ca-gregory' : 'en-GB', {
  timeZone: 'Asia/Riyadh', dateStyle: 'full', timeStyle: 'short', hour12: false }).format(new Date(iso));

export default function LeagueSchedule({ language, notify }) {
  const [state, setState] = useState({ data: null, error: null });
  const [form, setForm] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const load = useCallback((forceRefresh = false) => {
    apiRequest('/admin/league/schedule', { forceRefresh }).then((data) => {
      setState({ data, error: null });
      const start = riyadh(data.startsAt); const end = riyadh(data.endsAt);
      const loaded = { startDate: start.date, startTime: start.time, endDate: end.date, publishTime: data.publishTime };
      setForm({ ...loaded, loaded });
    }, (issue) => setState({ data: null, error: issue }));
  }, []);
  useEffect(() => { load(); }, [load]);

  const set = (key) => (event) => { setForm((value) => ({ ...value, [key]: event.target.value })); setConfirming(false); setError(null); };
  const save = async (event) => {
    event.preventDefault();
    if (!form || busy) return;
    if (!confirming) { setConfirming(true); return; }
    setBusy(true); setError(null);
    try {
      // A field left as loaded sends the stored instant exactly (it may carry seconds), so it never counts as a change.
      const startSame = form.startDate === form.loaded.startDate && form.startTime === form.loaded.startTime;
      const endSame = form.endDate === form.loaded.endDate;
      const result = await apiRequest('/admin/league/schedule', { method: 'PUT', body: JSON.stringify({
        startsAt: startSame ? state.data.startsAt : toInstant(form.startDate, form.startTime),
        endsAt: endSame && state.data.configured ? state.data.endsAt : toInstant(form.endDate, state.data.endTime),
        publishTime: form.publishTime, confirm: true }) });
      notify?.(result.changed ? t(['حُفظ الجدول وسُجّل التغيير.', 'Schedule saved and logged.'], language) : t(['لا تغيير.', 'Nothing changed.'], language));
      setConfirming(false);
      load(true);
    } catch (issue) {
      setError(refusal(issue, language));
    } finally { setBusy(false); }
  };

  const data = state.data;
  return (
    <div className="la">
      <header className="dash-heading">
        <div>
          <span className="dash-overline" lang="en">SCHEDULE</span>
          <h1 tabIndex="-1">{t(['جدول المسابقة', 'Competition schedule'], language)}</h1>
          <p>{t(['بداية الدوري ونهايته ووقت تحديث لوحات الصدارة اليومي. كل تغيير يحتاج تأكيدًا ويُسجَّل.', 'The League’s start and end and the daily leaderboard update time. Every change is confirmed and logged.'], language)}</p>
        </div>
      </header>
      {state.error && <p className="la-error" role="alert">{messageForError(state.error, language)}</p>}
      {data && form && (
        <form className="dash-card la-section" onSubmit={save} noValidate aria-describedby="ls-zone">
          <p id="ls-zone" className="la-chip">{t(['المنطقة الزمنية: الرياض (Asia/Riyadh، UTC+03:00)', 'Time zone: Riyadh (Asia/Riyadh, UTC+03:00)'], language)}</p>
          <p className="la-muted">{data.configured
            ? t([`المسابقة: من ${shown(data.startsAt, 'ar')} إلى ${shown(data.endsAt, 'ar')}.`, `Competition: ${shown(data.startsAt, 'en')} to ${shown(data.endsAt, 'en')}.`], language)
            : t(['لم يُحفظ جدول بعد: المعروض هو الجدول المعتمد. الحفظ يفعّل المسابقة.', 'No schedule saved yet: the approved schedule is shown. Saving activates the competition.'], language)}</p>
          <fieldset className="la-field ls-group">
            <legend>{t(['البداية', 'Start'], language)}</legend>
            <label className="la-field"><span>{t(['التاريخ', 'Date'], language)}</span><input type="date" required value={form.startDate} onChange={set('startDate')} /></label>
            <label className="la-field"><span>{t(['الوقت', 'Time'], language)}</span><input type="time" required value={form.startTime} onChange={set('startTime')} /></label>
          </fieldset>
          <fieldset className="la-field ls-group">
            <legend>{t(['النهاية', 'End'], language)}</legend>
            <label className="la-field"><span>{t(['التاريخ', 'Date'], language)}</span><input type="date" required value={form.endDate} onChange={set('endDate')} /></label>
            <p className="la-muted">{t([`الوقت ${data.endTime} دائمًا (القاعدة المعتمدة C41).`, `Always at ${data.endTime} (approved rule C41).`], language)}</p>
          </fieldset>
          <label className="la-field ls-group">
            <span>{t(['وقت تحديث لوحات الصدارة اليومي', 'Daily leaderboard update time'], language)}</span>
            <input type="time" step="300" required value={form.publishTime} onChange={set('publishTime')} aria-describedby="ls-publish-help" />
            <span id="ls-publish-help" className="la-muted">{t(['القاعدة المعتمدة C66: 00:00. أي وقت آخر يحتاج تعديلًا في المواصفات أولًا.', 'Approved rule C66: 00:00. Any other time needs a specification change first.'], language)}</span>
          </label>
          {confirming && (
            <p className="la-error" role="alert">{t(['تأكيد: سيُطبَّق هذا الجدول فورًا على الدوري. اضغط «حفظ» مرة أخرى للمتابعة.', 'Confirm: this schedule applies to the League at once. Press Save again to continue.'], language)}</p>
          )}
          {error && <p className="la-error" role="alert">{error}</p>}
          <div className="la-item__actions">
            <button type="submit" className="dash-action dash-action--primary" disabled={busy}>
              {busy ? t(['جارٍ الحفظ…', 'Saving…'], language) : confirming ? t(['حفظ', 'Save'], language) : t(['مراجعة وحفظ', 'Review and save'], language)}
            </button>
            {confirming && <button type="button" className="dash-action" onClick={() => setConfirming(false)}>{t(['إلغاء', 'Cancel'], language)}</button>}
          </div>
        </form>
      )}
    </div>
  );
}
