import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../../services/api/client';
import { ARCADE_LEVELS } from '../../arcade/data/games';
import { messageForError } from './errorMessages';
import './SponsorsManager.css'; // the shared dialog (sp-dialog)
import './LeagueAdmin.css';

/*
  League admin tools (/dashboard/league), Super Admin and Competition Manager (the server enforces the
  same, scope "league"; release decisions 6 and 11):
    results  flagged, rejected or excluded results; Super Admin only: exclude a completed result with a reason
             (5–300 characters; final, G.2 decision 3). The player's best is then taken from their other rounds.
    players  find a nickname, hide it from the boards (the place stays), or rename it under the joining
             rules. A renamed player restores with the new nickname. A Player Code is never shown.
    audit    the latest admin actions: who (account id), what and when.
*/
const t = (pair, language) => pair[language === 'ar' ? 0 : 1];
const GAME_NAMES = {
  'robo-factory': ['مصنع الروبوتات', 'Robo Factory'], 'robo-pairs': ['ذاكرة القطع', 'Robo Pairs'], 'face-lab': ['مختبر الوجوه', 'Face Lab'],
  'circuit-rush': ['سباق الدوائر', 'Circuit Rush'], 'robo-recall': ['تحدّي التذكّر', 'Robo Recall'], 'robo-snake': ['أفعى الروبوت', 'Robo Snake'],
};
// The level names come from the Arcade catalogue, so the Dashboard always shows the names the players see.
const LEVEL_NAMES = Object.fromEntries(ARCADE_LEVELS.map((level) => [level.id, level.name]));
const FILTERS = [['flagged', ['عليها ملاحظات', 'Flagged']], ['rejected', ['مرفوضة', 'Rejected']], ['excluded', ['مستبعدة', 'Excluded']], ['all', ['الكل', 'All']]];
const ACTIONS = { hide_player: ['إخفاء اسم', 'Hid a nickname'], show_player: ['إظهار اسم', 'Showed a nickname'], rename_player: ['تغيير اسم', 'Renamed'], exclude_result: ['استبعاد نتيجة', 'Excluded a result'] };
// The server's refusals, in the dashboard's language (by the action and the status it answered).
const REFUSALS = {
  rename: { 409: ['هذا الاسم مستخدم أو محجوز.', 'This nickname is taken or reserved.'], 422: ['استخدم 3 إلى 16 حرفًا عربيًا أو إنجليزيًا مع أرقام أو _ دون خلط اللغتين.', 'Use 3–16 Arabic or English letters, digits or _, without mixing the two scripts.'] },
  exclude: { 409: ['هذه النتيجة مستبعدة بالفعل أو ليست مكتملة.', 'This result is already excluded or is not completed.'], 422: ['اكتب سببًا من 5 إلى 300 حرف.', 'Write a reason of 5 to 300 characters.'] },
};
const refusal = (action, issue, language) => (REFUSALS[action][issue?.status] ? t(REFUSALS[action][issue.status], language) : messageForError(issue, language));
const seconds = (ms) => (ms == null ? '—' : `${(ms / 1000).toFixed(1)} s`);
const when = (value, language) => (value ? new Intl.DateTimeFormat(language === 'ar' ? 'ar-SA-u-nu-latn' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—');

function useAdminList(path) {
  const [state, setState] = useState({ rows: null, error: null });
  const load = useCallback((forceRefresh = false) => {
    setState((current) => ({ ...current, error: null }));
    // apiRequest returns the response's `data` (services/api/client.js).
    apiRequest(path, { forceRefresh }).then((rows) => setState({ rows, error: null }), (error) => setState({ rows: null, error }));
  }, [path]);
  useEffect(() => { load(); }, [load]);
  return { ...state, reload: () => load(true) };
}

function ExcludeDialog({ target, language, onDone, onCancel }) {
  const dialog = useRef(null);
  const field = useRef(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    const element = dialog.current;
    if (target && !element.open) { setReason(''); setError(null); element.showModal(); field.current?.focus(); }
    if (!target && element.open) element.close();
  }, [target]);
  const valid = reason.trim().length >= 5 && reason.length <= 300;
  const submit = async (event) => {
    event.preventDefault();
    if (!valid || busy) return;
    setBusy(true); setError(null);
    try {
      await apiRequest(`/admin/league/results/${encodeURIComponent(target.roundId)}/exclude`, { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) });
      onDone();
    } catch (issue) {
      setError(refusal('exclude', issue, language));
    } finally { setBusy(false); }
  };
  return (
    <dialog ref={dialog} className="sp-dialog" aria-labelledby="la-exclude-title" onCancel={(event) => { event.preventDefault(); if (!busy) onCancel(); }}>
      {target && (
        <form onSubmit={submit} noValidate>
          <h2 id="la-exclude-title">{t(['استبعاد النتيجة', 'Exclude this result'], language)}</h2>
          <p>{t([`نتيجة «${target.nickname}» (${target.points} نقطة) في ${t(GAME_NAMES[target.game], 'ar')} · ${t(LEVEL_NAMES[target.level], 'ar')}. لا يمكن التراجع عن الاستبعاد، وتُحسب أفضل نتيجة للاعب من جولاته الأخرى.`,
            `${target.nickname}’s result (${target.points} points) in ${t(GAME_NAMES[target.game], 'en')} · ${t(LEVEL_NAMES[target.level], 'en')}. Excluding cannot be undone; the player’s best is then taken from their other rounds.`], language)}</p>
          <label className="la-field">
            <span>{t(['السبب (إلزامي، 5 إلى 300 حرف)', 'Reason (required, 5–300 characters)'], language)}</span>
            <textarea ref={field} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} rows={3} required
              aria-invalid={reason.length > 0 && !valid ? true : undefined} aria-describedby={error ? 'la-exclude-error' : undefined} />
          </label>
          {error && <p id="la-exclude-error" className="la-error" role="alert">{error}</p>}
          <div className="sp-dialog-actions">
            <button type="button" className="dash-action" onClick={onCancel} disabled={busy}>{t(['إلغاء', 'Cancel'], language)}</button>
            <button type="submit" className="dash-action dash-action--danger" disabled={!valid || busy}>{busy ? t(['جارٍ التنفيذ…', 'Working…'], language) : t(['استبعاد', 'Exclude'], language)}</button>
          </div>
        </form>
      )}
    </dialog>
  );
}

function Results({ language, notify, canExclude }) {
  const [filter, setFilter] = useState('flagged');
  const list = useAdminList(`/admin/league/results?filter=${filter}`);
  const [target, setTarget] = useState(null);
  return (
    <section className="dash-card la-section" aria-labelledby="la-results">
      <div className="la-section__head">
        <h2 id="la-results">{t(['النتائج للمراجعة', 'Results to review'], language)}</h2>
        <label className="la-inline">
          <span>{t(['عرض', 'Show'], language)}</span>
          <select value={filter} onChange={(event) => setFilter(event.target.value)}>{FILTERS.map(([value, label]) => <option key={value} value={value}>{t(label, language)}</option>)}</select>
        </label>
      </div>
      {list.error && <p className="la-error" role="alert">{messageForError(list.error, language)}</p>}
      {list.rows?.length === 0 && <p className="la-muted">{t(['لا توجد نتائج هنا.', 'Nothing here.'], language)}</p>}
      {list.rows?.length > 0 && (
        <ul className="la-list">
          {list.rows.map((row) => (
            <li key={row.roundId} className="la-item">
              <div className="la-item__main">
                <strong dir="auto">{row.nickname}</strong>
                <span>{t(GAME_NAMES[row.game], language)} · {t(LEVEL_NAMES[row.level], language)}</span>
                <span>{row.status === 'completed' ? <><bdi dir="ltr">{row.points} / 1000</bdi> · <bdi dir="ltr">{seconds(row.playTimeMs)}</bdi></> : `${row.status}${row.reason ? ` · ${row.reason}` : ''}`}</span>
                {row.flags.length > 0 && <span className="la-flags">{t(['ملاحظات', 'Flags'], language)}: <bdi dir="ltr">{row.flags.join(', ')}</bdi></span>}
                {row.isBest && <span className="la-chip">{t(['أفضل نتيجة حالية', 'Current best'], language)}</span>}
                {row.excludedAt && <span className="la-chip la-chip--off">{t(['مستبعدة', 'Excluded'], language)}: <span dir="auto">{row.excludedReason}</span></span>}
                <span className="la-muted">{when(row.endedAt, language)}</span>
              </div>
              {canExclude && row.status === 'completed' && !row.excludedAt && (
                <button type="button" className="dash-action dash-action--danger" onClick={() => setTarget(row)}>{t(['استبعاد…', 'Exclude…'], language)}</button>
              )}
            </li>
          ))}
        </ul>
      )}
      <ExcludeDialog target={target} language={language} onCancel={() => setTarget(null)}
        onDone={() => { setTarget(null); notify?.(t(['استُبعدت النتيجة.', 'The result was excluded.'], language)); list.reload(); }} />
    </section>
  );
}

function PlayerRow({ player, language, onChanged }) {
  const [renaming, setRenaming] = useState(false);
  const [nickname, setNickname] = useState(player.nickname);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = async (path, body) => {
    setBusy(true); setError(null);
    try { await apiRequest(path, { method: 'POST', body: JSON.stringify(body) }); setRenaming(false); onChanged(); }
    catch (issue) { setError(refusal('rename', issue, language)); }
    finally { setBusy(false); }
  };
  const base = `/admin/league/players/${encodeURIComponent(player.playerId)}`;
  return (
    <li className="la-item">
      <div className="la-item__main">
        <strong dir="auto">{player.nickname}</strong>
        {player.hidden && <span className="la-chip la-chip--off">{t(['مخفي في اللوحات', 'Hidden on the boards'], language)}</span>}
        <span className="la-muted">{t([`${player.results} نتيجة مكتملة`, `${player.results} completed results`], language)} · {when(player.createdAt, language)}</span>
        {renaming && (
          <form className="la-rename" onSubmit={(event) => { event.preventDefault(); run(`${base}/rename`, { nickname: nickname.trim() }); }}>
            <label className="la-field">
              <span>{t(['الاسم الجديد', 'New nickname'], language)}</span>
              <input value={nickname} onChange={(event) => setNickname(event.target.value)} maxLength={16} dir="auto" required />
            </label>
            <button type="submit" className="dash-action dash-action--primary" disabled={busy || nickname.trim().length < 3}>{t(['حفظ', 'Save'], language)}</button>
            <button type="button" className="dash-action" onClick={() => { setRenaming(false); setNickname(player.nickname); setError(null); }} disabled={busy}>{t(['إلغاء', 'Cancel'], language)}</button>
          </form>
        )}
        {error && <p className="la-error" role="alert">{error}</p>}
      </div>
      {!renaming && (
        <div className="la-item__actions">
          <button type="button" className="dash-action" disabled={busy} onClick={() => run(`${base}/hidden`, { hidden: !player.hidden })}>
            {player.hidden ? t(['إظهار الاسم', 'Show name'], language) : t(['إخفاء الاسم', 'Hide name'], language)}
          </button>
          <button type="button" className="dash-action" disabled={busy} onClick={() => setRenaming(true)}>{t(['تغيير الاسم', 'Rename'], language)}</button>
        </div>
      )}
    </li>
  );
}

function Players({ language, onChanged }) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const list = useAdminList(`/admin/league/players?q=${encodeURIComponent(search)}`);
  return (
    <section className="dash-card la-section" aria-labelledby="la-players">
      <div className="la-section__head">
        <h2 id="la-players">{t(['اللاعبون', 'Players'], language)}</h2>
        <form className="la-inline" role="search" onSubmit={(event) => { event.preventDefault(); setSearch(query.trim()); }}>
          <label className="la-inline"><span>{t(['بحث بالاسم', 'Find a nickname'], language)}</span>
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} maxLength={32} dir="auto" /></label>
          <button type="submit" className="dash-action">{t(['بحث', 'Search'], language)}</button>
        </form>
      </div>
      <p className="la-muted">{t(['الإخفاء يبقي الترتيب ويخفي الاسم فقط. بعد تغيير الاسم يستعيد اللاعب حسابه بالاسم الجديد.', 'Hiding keeps the place and hides only the name. After a rename, the player restores with the new nickname.'], language)}</p>
      {list.error && <p className="la-error" role="alert">{messageForError(list.error, language)}</p>}
      {list.rows?.length === 0 && <p className="la-muted">{t(['لا يوجد لاعبون مطابقون.', 'No matching players.'], language)}</p>}
      {list.rows?.length > 0 && <ul className="la-list">{list.rows.map((player) => <PlayerRow key={`${player.playerId}-${player.nickname}-${player.hidden}`} player={player} language={language} onChanged={() => { list.reload(); onChanged(); }} />)}</ul>}
    </section>
  );
}

function Audit({ language, version }) {
  const list = useAdminList('/admin/league/audit');
  const { reload } = list;
  useEffect(() => { if (version) reload(); }, [version]); // eslint-disable-line react-hooks/exhaustive-deps -- after each change
  return (
    <section className="dash-card la-section" aria-labelledby="la-audit">
      <h2 id="la-audit">{t(['سجل الإجراءات', 'Action log'], language)}</h2>
      {list.error && <p className="la-error" role="alert">{messageForError(list.error, language)}</p>}
      {list.rows?.length === 0 && <p className="la-muted">{t(['لا إجراءات بعد.', 'No actions yet.'], language)}</p>}
      {list.rows?.length > 0 && (
        <ul className="la-list">
          {list.rows.map((row, index) => (
            <li key={`${row.at}-${index}`} className="la-item la-item--log">
              <span>{t(ACTIONS[row.action] ?? [row.action, row.action], language)}</span>
              <strong dir="auto">{row.nickname ?? '—'}</strong>
              {row.detail?.from && <span dir="auto">{row.detail.from} → {row.detail.to}</span>}
              {row.detail?.reason && <span dir="auto">{row.detail.reason}</span>}
              <span className="la-muted">{t(['حساب', 'Account'], language)} <bdi dir="ltr">#{row.adminRef}</bdi> · {when(row.at, language)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function LeagueAdmin({ language, notify, admin }) {
  // Excluding a result is final and Super Admin only (G.2 decision 3); the server refuses anyone else.
  const canExclude = admin?.role_code === 'super_admin';
  const [version, setVersion] = useState(0);
  return (
    <div className="la">
      <header className="dash-heading">
        <div>
          <span className="dash-overline" lang="en">LEAGUE</span>
          <h1 tabIndex="-1">{t(['الدوري', 'League'], language)}</h1>
          <p>{t(['مراجعة النتائج، واستبعاد نتيجة بسبب مكتوب، وإخفاء الأسماء أو تغييرها. كل إجراء يُسجَّل.', 'Review results, exclude a result with a written reason, and hide or rename nicknames. Every action is logged.'], language)}</p>
        </div>
      </header>
      <Results language={language} canExclude={canExclude} notify={(text) => { notify?.(text); setVersion((value) => value + 1); }} />
      <Players language={language} onChanged={() => setVersion((value) => value + 1)} />
      <Audit language={language} version={version} />
    </div>
  );
}
