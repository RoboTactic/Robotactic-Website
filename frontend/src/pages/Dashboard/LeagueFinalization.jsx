import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../../services/api/client';
import { messageForError } from './errorMessages';
import './LeagueAdmin.css'; // the shared admin styles (la-*)

/*
  Official results (/dashboard/league-results), Super Admin only (the server enforces the same, scope
  "league-finalize"). F-2a, docs/league-f2a-decisions.md (D41–D49):
    - The closing copy is taken automatically 10 minutes after the end (after the 5-minute grace of C14). It is
      provisional: the public pages say "pending verification" and show no podium.
    - Here a Super Admin reviews the differences between the closing copy and the results as they stand now
      (exclusions and deletions since closing), then confirms the official results in two steps. The request names
      the closing copy reviewed, so an outdated review is refused. One transaction writes the official copy, the
      finalisation record (who, when, checksum) and the audit rows; confirming again returns the same record.
    - Review target: 72 hours after the closing copy (an operational target, never automatic). After confirmation
      nothing that feeds the results can change.
*/
const t = (pair, language) => pair[language === 'ar' ? 0 : 1];
const GAME_NAMES = {
  'robo-factory': ['مصنع الروبوتات', 'Robo Factory'], 'robo-pairs': ['ذاكرة القطع', 'Robo Pairs'], 'face-lab': ['مختبر الوجوه', 'Face Lab'],
  'circuit-rush': ['سباق الدوائر', 'Circuit Rush'], 'robo-recall': ['تحدّي التذكّر', 'Robo Recall'], 'robo-snake': ['أفعى الروبوت', 'Robo Snake'],
};
const STATES = {
  live: ['المسابقة لم تنتهِ بعد. تظهر المراجعة هنا بعد نسخة الإغلاق.', 'The competition has not ended. The review appears here after the closing copy.'],
  closing_pending: ['انتهت المسابقة. تُؤخذ نسخة الإغلاق تلقائيًا بعد النهاية بعشر دقائق (بعد مهلة الخمس دقائق).', 'The competition has ended. The closing copy is taken automatically 10 minutes after the end (after the 5-minute grace).'],
  provisional: ['النتائج مؤقتة: نسخة الإغلاق منشورة بوسم «بانتظار التحقق». راجع الفروقات ثم اعتمد النتائج الرسمية.', 'The results are provisional: the closing copy is public, marked "pending verification". Review the differences, then confirm the official results.'],
  final: ['النتائج رسمية ونهائية. لا يمكن تغييرها أو الاستبعاد منها.', 'The results are official and final. They cannot change and nothing can be excluded.'],
};
// The server's refusals in the page's language (matched on its message; anything else: the standard message).
const REFUSALS = [
  [/has not been taken/, ['لم تُؤخذ نسخة الإغلاق بعد؛ لا يمكن الاعتماد.', 'The closing copy has not been taken yet; the results cannot be confirmed.']],
  [/changed since this review/, ['تغيّرت نسخة الإغلاق منذ تحميل هذه المراجعة. أعد التحميل وراجع مرة أخرى.', 'The closing copy changed since this review was loaded. Reload and review again.']],
  [/note of at most/, ['الملاحظة 500 حرف على الأكثر.', 'The note is at most 500 characters.']],
];
const refusal = (issue, language) => {
  const match = REFUSALS.find(([pattern]) => pattern.test(issue?.message ?? ''));
  return match ? t(match[1], language) : messageForError(issue, language);
};
const shown = (iso, language) => (iso ? new Intl.DateTimeFormat(language === 'ar' ? 'ar-SA-u-nu-latn-ca-gregory' : 'en-GB', {
  timeZone: 'Asia/Riyadh', dateStyle: 'full', timeStyle: 'short', hour12: false }).format(new Date(iso)) : '—');
const num = (value) => Number(value).toLocaleString('en-US');

// A podium as separate entries ("Place 1: 1,800"), so numbers never mix with the reading direction.
function PodiumList({ podium, language }) {
  if (!podium?.length) return <span className="lf-muted">—</span>;
  return (
    <ol className="lf-podium">
      {podium.map(([place, total], index) => (
        <li key={`${place}-${index}`}>{t(['المركز', 'Place'], language)} <bdi>{place}</bdi>: <bdi dir="ltr">{num(total)}</bdi></li>
      ))}
    </ol>
  );
}

function Preview({ preview, language, final }) {
  if (!preview) return null;
  const games = Object.entries(preview.games ?? {});
  const podiumsChanged = games.filter(([, row]) => row.podiumChanged).length;
  const anyChange = podiumsChanged > 0 || preview.excludedSinceClosing > 0 || preview.levelRowsChanged > 0
    || games.some(([, row]) => row.changed > 0 || row.removed > 0 || row.added > 0);
  return (
    <div className="la-section">
      <h2 className="lf-title">{final
        ? t(['سجل المطابقة: الفروقات بين نسخة الإغلاق والنتائج المعتمدة', 'Reconciliation record: closing copy versus the confirmed results'], language)
        : t(['الفروقات بين نسخة الإغلاق والنتائج الآن', 'Differences between the closing copy and the results now'], language)}</h2>
      {/* The verdict first: what the Super Admin must look at before confirming. */}
      <p className="lf-verdict" data-change={final ? 'final' : anyChange ? 'yes' : 'no'} role="status">
        {final
          ? (anyChange
            ? t([`اعتُمدت النتائج بعد مراجعة الفروقات: تغيّرت منصة ${podiumsChanged} من ${games.length} ألعاب، ونتائج مستبعدة بعد الإغلاق: ${preview.excludedSinceClosing}.`,
              `Confirmed after reviewing the differences: ${podiumsChanged} of ${games.length} podiums changed, and ${preview.excludedSinceClosing} result(s) were excluded after closing.`], language)
            : t(['اعتُمدت النتائج مطابقةً لنسخة الإغلاق.', 'Confirmed as they were in the closing copy.'], language))
          : anyChange
            ? t([`تحتاج مراجعة: تغيّرت منصة ${podiumsChanged} من ${games.length} ألعاب، ونتائج مستبعدة منذ الإغلاق: ${preview.excludedSinceClosing}. ستُعتمد النتائج كما في عمود «الآن».`,
              `Review needed: ${podiumsChanged} of ${games.length} podiums changed, and ${preview.excludedSinceClosing} result(s) were excluded since closing. The official results will be the "now" column.`], language)
            : t(['لا فروقات: ستطابق النتائج الرسمية نسخة الإغلاق.', 'No differences: the official results will match the closing copy.'], language)}
      </p>
      <ul className="la-list lf-facts">
        <li className="la-item">{t(['نتائج مستبعدة منذ الإغلاق', 'Results excluded since closing'], language)}: <strong><bdi dir="ltr">{num(preview.excludedSinceClosing)}</bdi></strong></li>
        <li className="la-item">{t(['صفوف تغيّرت في لوحات المستويات', 'Level board rows that changed'], language)}: <strong><bdi dir="ltr">{num(preview.levelRowsChanged)}</bdi></strong></li>
      </ul>
      <table className="lf-table">
        <caption className="sr-only">{t(['الفروقات لكل لعبة', 'Differences per game'], language)}</caption>
        <thead>
          <tr>
            <th scope="col">{t(['اللعبة', 'Game'], language)}</th>
            <th scope="col">{t(['اللاعبون: الإغلاق / الآن', 'Players: closing / now'], language)}</th>
            <th scope="col">{t(['تغيّر المركز أو المجموع', 'Place or total changed'], language)}</th>
            <th scope="col">{t(['خرجوا / دخلوا', 'Left / entered'], language)}</th>
            <th scope="col">{t(['المنصة في نسخة الإغلاق', 'Podium in the closing copy'], language)}</th>
            <th scope="col">{t(final ? ['المنصة الرسمية', 'Official podium'] : ['المنصة الآن (ستُعتمد)', 'Podium now (to be confirmed)'], language)}</th>
          </tr>
        </thead>
        <tbody>
          {games.map(([game, row]) => (
            <tr key={game} data-changed={row.podiumChanged || row.changed > 0 || row.removed > 0 || row.added > 0 ? 'yes' : undefined}>
              <th scope="row">
                {t(GAME_NAMES[game] ?? [game, game], language)}
                {row.podiumChanged && <span className="lf-flag">{t(['تغيّرت المنصة', 'Podium changed'], language)}</span>}
              </th>
              <td data-label={t(['اللاعبون: الإغلاق / الآن', 'Players: closing / now'], language)}><bdi dir="ltr">{num(row.closingPlayers)} / {num(row.finalPlayers)}</bdi></td>
              <td data-label={t(['تغيّر المركز أو المجموع', 'Place or total changed'], language)}><bdi dir="ltr">{num(row.changed)}</bdi></td>
              <td data-label={t(['خرجوا / دخلوا', 'Left / entered'], language)}><bdi dir="ltr">{num(row.removed)} / {num(row.added)}</bdi></td>
              <td data-label={t(['المنصة في نسخة الإغلاق', 'Podium in the closing copy'], language)}><PodiumList podium={row.closingPodium} language={language} /></td>
              <td data-label={t(final ? ['المنصة الرسمية', 'Official podium'] : ['المنصة الآن (ستُعتمد)', 'Podium now (to be confirmed)'], language)}><PodiumList podium={row.finalPodium} language={language} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function LeagueFinalization({ language, notify }) {
  const [state, setState] = useState({ data: null, error: null });
  const [note, setNote] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const load = useCallback((forceRefresh = false) => {
    apiRequest('/admin/league/finalization', { forceRefresh }).then((data) => setState({ data, error: null }), (issue) => setState({ data: null, error: issue }));
  }, []);
  useEffect(() => { load(); }, [load]);

  const data = state.data;
  const finalize = async (event) => {
    event.preventDefault();
    if (!data || busy || !reviewed) return;
    if (!confirming) { setConfirming(true); return; }
    setBusy(true); setError(null);
    try {
      const result = await apiRequest('/admin/league/finalize', { method: 'POST', body: JSON.stringify({
        closingPublication: data.closingPublication, confirm: true, ...(note.trim() ? { note: note.trim() } : {}) }) });
      notify?.(result.status === 'already_finalized'
        ? t(['النتائج معتمدة مسبقًا؛ لم يُنشأ اعتماد آخر.', 'Already confirmed; no second confirmation was made.'], language)
        : t(['اعتُمدت النتائج الرسمية وسُجّل الاعتماد.', 'Official results confirmed and logged.'], language));
      setConfirming(false);
      load(true);
    } catch (issue) {
      setError(issue);
    } finally { setBusy(false); }
  };

  return (
    <div className="la">
      <header className="dash-heading">
        <div>
          <span className="dash-overline" lang="en">RESULTS</span>
          <h1 tabIndex="-1">{t(['اعتماد النتائج', 'Official results'], language)}</h1>
          <p>{t(['نسخة الإغلاق المؤقتة، ومراجعة الفروقات، واعتماد النتائج الرسمية. للمشرف العام فقط، ويُسجَّل كل اعتماد.', 'The provisional closing copy, the review of differences, and the official results. Super Admin only; every confirmation is logged.'], language)}</p>
        </div>
      </header>
      {state.error && (
        <div className="la-section">
          <p className="la-error" role="alert">{messageForError(state.error, language)}</p>
          <div className="la-item__actions">
            <button type="button" className="dash-action" onClick={() => load(true)}>{t(['حاول مجددًا', 'Try again'], language)}</button>
          </div>
        </div>
      )}
      {data && (
        <div className="dash-card la-section">
          <p className="lf-state" data-state={data.results} role="status">{t(STATES[data.results] ?? STATES.live, language)}</p>
          <dl className="lf-times">
            {data.endsAt && <div><dt>{t(['نهاية المسابقة', 'Competition end'], language)}</dt><dd>{shown(data.endsAt, language)}</dd></div>}
            {data.graceEnd && <div><dt>{t(['نهاية مهلة الإكمال (5 دقائق)', 'End of the completion grace (5 minutes)'], language)}</dt><dd>{shown(data.graceEnd, language)}</dd></div>}
            {data.results === 'closing_pending' && data.closingDueAt && (
              <div><dt>{t(['موعد نسخة الإغلاق التلقائية', 'Automatic closing copy due'], language)}</dt><dd>{shown(data.closingDueAt, language)}</dd></div>
            )}
            {data.closedAt && (
              <div><dt>{t(['نسخة الإغلاق', 'Closing copy'], language)}</dt><dd><bdi dir="ltr">#{data.closingPublication}</bdi> · {shown(data.closedAt, language)}</dd></div>
            )}
            {data.finalPublication && <div><dt>{t(['النسخة الرسمية', 'Official copy'], language)}</dt><dd><bdi dir="ltr">#{data.finalPublication}</bdi></dd></div>}
            {data.results === 'provisional' && data.reviewTargetAt && (
              <div><dt>{t(['الموعد المستهدف للمراجعة (72 ساعة)', 'Review target (72 hours)'], language)}</dt><dd>{shown(data.reviewTargetAt, language)}</dd></div>
            )}
            {data.finalizedAt && <div><dt>{t(['اعتُمدت', 'Confirmed'], language)}</dt><dd>{shown(data.finalizedAt, language)}</dd></div>}
            {data.finalizedBy && (
              <div><dt>{t(['اعتمدها', 'Confirmed by'], language)}</dt>
                <dd>{data.confirmedBy?.name ? <>{data.confirmedBy.name} · </> : null}<bdi dir="ltr">{data.confirmedBy?.login ?? ''} (#{data.finalizedBy})</bdi></dd></div>
            )}
            {data.inputsChecksum && <div><dt>{t(['بصمة المدخلات', 'Inputs checksum'], language)}</dt><dd><code dir="ltr" className="lf-code">{data.inputsChecksum}</code></dd></div>}
          </dl>
          {data.results === 'provisional' && (
            <p className={data.reviewOverdue ? 'la-error' : 'la-muted'} role={data.reviewOverdue ? 'alert' : undefined}>
              {data.reviewOverdue
                ? t(['تجاوزت المراجعة الموعد المستهدف (72 ساعة). النتائج ما زالت مؤقتة ولن تُعتمد تلقائيًا.', 'The review is past its 72-hour target. The results are still provisional and are never confirmed automatically.'], language)
                : t(['تذكير: النتائج مؤقتة حتى تعتمدها. الاعتماد لا يحدث تلقائيًا.', 'Reminder: the results stay provisional until you confirm them. Nothing is confirmed automatically.'], language)}
            </p>
          )}
          {data.note && <p className="la-muted">{t(['ملاحظة الاعتماد', 'Confirmation note'], language)}: {data.note}</p>}
          <Preview preview={data.preview} language={language} final={data.results === 'final'} />
          {data.results === 'provisional' && (
            <form className="la-section" onSubmit={finalize} noValidate>
              <label className="la-field">
                <span>{t(['ملاحظة (اختيارية، تُحفظ مع الاعتماد)', 'Note (optional, kept with the confirmation)'], language)}</span>
                <textarea maxLength={500} rows={3} value={note} onChange={(event) => { setNote(event.target.value); setConfirming(false); }} />
              </label>
              <label className="lf-check">
                <input type="checkbox" checked={reviewed} onChange={(event) => { setReviewed(event.target.checked); setConfirming(false); }} />
                <span>{t(['راجعت نسخة الإغلاق والفروقات والاستبعادات.', 'I reviewed the closing copy, the differences and the exclusions.'], language)}</span>
              </label>
              {confirming && (
                <p className="la-error" role="alert">{t(['تأكيد: ستصبح النتائج رسمية ونهائية، ولن يمكن تغييرها أو الاستبعاد منها بعد ذلك. اضغط «اعتماد النتائج الرسمية» مرة أخرى للمتابعة.', 'Confirm: the results become official and final; nothing can change or be excluded afterwards. Press "Confirm the official results" again to continue.'], language)}</p>
              )}
              {error && <p className="la-error" role="alert">{refusal(error, language)}</p>}
              <div className="la-item__actions">
                <button type="submit" className="dash-action dash-action--primary" disabled={busy || !reviewed}>
                  {busy ? t(['جارٍ الاعتماد…', 'Confirming…'], language) : confirming ? t(['اعتماد النتائج الرسمية', 'Confirm the official results'], language) : t(['مراجعة واعتماد', 'Review and confirm'], language)}
                </button>
                {confirming && <button type="button" className="dash-action" onClick={() => setConfirming(false)}>{t(['إلغاء', 'Cancel'], language)}</button>}
                <button type="button" className="dash-action" onClick={() => { setConfirming(false); load(true); }}>{t(['إعادة تحميل المراجعة', 'Reload the review'], language)}</button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
