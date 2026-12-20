import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../../services/api/client';
import { messageForError } from './errorMessages';
import './LeagueAdmin.css'; // the shared admin styles (la-*)

/*
  Competition schedule (/dashboard/league-schedule), Super Admin only (the server enforces the same, scope
  "league-schedule"). All times are Riyadh time (Asia/Riyadh, UTC+03:00, no daylight saving).
    - Start: date and time. Saving the first schedule activates the competition (C2, C89); once it has started, the
      start cannot change. Nothing before activation counts and nothing is back-filled.
    - Final day: the last day of the competition, included in full (C41, v1.29): the competition ends at 00:00 Riyadh
      on the following day. An end that has passed cannot change (C42).
    - Daily leaderboard copy (the boards are live; movement compares with it): any time in 5-minute steps (C66, v1.29), default 00:00; the scheduler publishes from it.
  Every change asks for confirmation and is written to the admin audit log (old and new values, who and when).
*/
const t = (pair, language) => pair[language === 'ar' ? 0 : 1];
const OFFSET_MS = 3 * 60 * 60 * 1000;
// A UTC instant as Riyadh wall time: { date: 'YYYY-MM-DD', time: 'HH:MM' }.
const riyadh = (iso) => { const local = new Date(new Date(iso).getTime() + OFFSET_MS).toISOString(); return { date: local.slice(0, 10), time: local.slice(11, 16) }; };
const toInstant = (date, time) => `${date}T${time}:00+03:00`;
const DAY_MS = 24 * 60 * 60 * 1000;
// The end instant for a final day: 00:00 Riyadh of the following day (C41, v1.29).
const endAfter = (finalDay) => toInstant(riyadh(new Date(Date.parse(`${finalDay}T00:00:00+03:00`) + DAY_MS).toISOString()).date, '00:00');
// The server's refusals in the page's language (matched on its message; anything else: the standard message).
const REFUSALS = [
  [/has started/, ['بدأت المسابقة؛ لم يعد بالإمكان تغيير بدايتها.', 'The competition has started; its start can no longer change.']],
  [/has ended/, ['انتهت المسابقة؛ لم يعد بالإمكان تغيير نهايتها (C42).', 'The competition has ended; its end can no longer change (C42).']],
  [/in the past/, ['لا يمكن أن تكون النهاية في الماضي.', 'The end cannot be in the past.']],
  [/after the start/, ['يجب أن تكون النهاية بعد البداية.', 'The end must be after the start.']],
  [/C41/, ['تنتهي المسابقة الساعة 00:00 بتوقيت الرياض بعد اليوم الأخير (C41)؛ اختر اليوم الأخير فقط.', 'The competition ends at 00:00 Riyadh time after its final day (C41); choose the final day only.']],
  [/5-minute/, ['اختر وقت التحديث بخطوات من 5 دقائق، مثل 00:00 أو 06:05 أو 23:55.', 'Choose the update time in 5-minute steps, for example 00:00, 06:05 or 23:55.']],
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
      const start = riyadh(data.startsAt);
      const loaded = { startDate: start.date, startTime: start.time, finalDay: data.finalDay, publishTime: data.publishTime };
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
      const endSame = form.finalDay === form.loaded.finalDay;
      const result = await apiRequest('/admin/league/schedule', { method: 'PUT', body: JSON.stringify({
        startsAt: startSame ? state.data.startsAt : toInstant(form.startDate, form.startTime),
        // An end saved before v1.29 (for example at 12:00) is replaced by the boundary of its final day.
        endsAt: endSame && state.data.configured && riyadh(state.data.endsAt).time === '00:00' ? state.data.endsAt : endAfter(form.finalDay),
        publishTime: form.publishTime, confirm: true }) });
      notify?.(result.changed ? t(['حُفظ الجدول وسُجّل التغيير.', 'Schedule saved and logged.'], language) : t(['لا تغيير.', 'Nothing changed.'], language));
      setConfirming(false);
      load(true);
    } catch (issue) {
      setError(issue); // worded at render, in the current language
    } finally { setBusy(false); }
  };

  const data = state.data;
  return (
    <div className="la">
      <header className="dash-heading">
        <div>
          <span className="dash-overline" lang="en">SCHEDULE</span>
          <h1 tabIndex="-1">{t(['جدول المسابقة', 'Competition schedule'], language)}</h1>
          <p>{t(['بداية الدوري ونهايته ووقت النسخة اليومية للوحات الصدارة. كل تغيير يحتاج تأكيدًا ويُسجَّل.', 'The League’s start and end and the time of the daily leaderboard copy. Every change is confirmed and logged.'], language)}</p>
        </div>
      </header>
      {state.error && <p className="la-error" role="alert">{messageForError(state.error, language)}</p>}
      {data && form && (
        <form className="dash-card la-section" onSubmit={save} noValidate aria-describedby="ls-zone">
          <p id="ls-zone" className="la-chip">{t(['المنطقة الزمنية: الرياض (Asia/Riyadh، UTC+03:00)', 'Time zone: Riyadh (Asia/Riyadh, UTC+03:00)'], language)}</p>
          <p className="la-muted">{data.configured
            ? t([`المسابقة: من ${shown(data.startsAt, 'ar')} حتى نهاية يوم ${data.finalDay} (تنتهي ${shown(data.endsAt, 'ar')}).`, `Competition: ${shown(data.startsAt, 'en')} through ${data.finalDay} (ends ${shown(data.endsAt, 'en')}).`], language)
            : t(['لم يُحفظ جدول بعد: المعروض هو الجدول المعتمد. الحفظ يفعّل المسابقة.', 'No schedule saved yet: the approved schedule is shown. Saving activates the competition.'], language)}</p>
          {data.activatedAt && <p className="la-muted">{t([`فُعّلت المسابقة في ${shown(data.activatedAt, 'ar')}. لا يُحتسب أي شيء قبل ذلك.`, `Activated ${shown(data.activatedAt, 'en')}. Nothing before it counts.`], language)}</p>}
          <fieldset className="la-field ls-group">
            <legend>{t(['البداية', 'Start'], language)}</legend>
            <label className="la-field"><span>{t(['التاريخ', 'Date'], language)}</span><input type="date" required value={form.startDate} onChange={set('startDate')} /></label>
            <label className="la-field"><span>{t(['الوقت', 'Time'], language)}</span><input type="time" required value={form.startTime} onChange={set('startTime')} /></label>
          </fieldset>
          <fieldset className="la-field ls-group">
            <legend>{t(['اليوم الأخير', 'Final day'], language)}</legend>
            <label className="la-field"><span>{t(['التاريخ', 'Date'], language)}</span><input type="date" required value={form.finalDay} onChange={set('finalDay')} aria-describedby="ls-final-help" /></label>
            <p id="ls-final-help" className="la-muted">{t(['يُحتسب اليوم الأخير كاملًا: تنتهي المسابقة الساعة 00:00 من اليوم التالي (C41).', 'The final day counts in full: the competition ends at 00:00 the next day (C41).'], language)}</p>
          </fieldset>
          <label className="la-field ls-group">
            <span>{t(['وقت النسخة اليومية للوحات الصدارة', 'Daily leaderboard copy time'], language)}</span>
            <input type="time" step="300" required value={form.publishTime} onChange={set('publishTime')} aria-describedby="ls-publish-help" />
            <span id="ls-publish-help" className="la-muted">{t(['اللوحات مباشرة دائمًا. تُحفظ نسخة واحدة يوميًا عند هذا الوقت، وتقارن بها أسهم الصعود والنزول. بخطوات من 5 دقائق (الافتراضي 00:00).', 'The boards are always live. One copy is saved each day at this time, and the up and down arrows compare with it. In 5-minute steps (default 00:00).'], language)}</span>
          </label>
          {confirming && (
            <p className="la-error" role="alert">{t(['تأكيد: سيُطبَّق هذا الجدول فورًا على الدوري. اضغط «حفظ» مرة أخرى للمتابعة.', 'Confirm: this schedule applies to the League at once. Press Save again to continue.'], language)}</p>
          )}
          {error && <p className="la-error" role="alert">{refusal(error, language)}</p>}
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
