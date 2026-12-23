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
    reset    Super Admin only: take out one player's results (the player stays), or every player, result and daily
             copy (the word RESET is typed first). The newest reset can be undone. Refused once the results are closed.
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
const ACTIONS = { hide_player: ['إخفاء اسم', 'Hid a nickname'], show_player: ['إظهار اسم', 'Showed a nickname'], rename_player: ['تغيير اسم', 'Renamed'], exclude_result: ['استبعاد نتيجة', 'Excluded a result'],
  finalize_results: ['اعتماد النتائج الرسمية', 'Finalised the results'], reset_player: ['تصفير نتائج لاعب', 'Reset a player’s scores'], reset_league: ['تصفير الدوري بالكامل', 'Reset the whole League'], undo_reset: ['تراجع عن تصفير', 'Undid a reset'] };
// The server's refusals, in the dashboard's language (by the action and the status it answered).
const REFUSALS = {
  rename: { 409: ['هذا الاسم مستخدم أو محجوز.', 'This nickname is taken or reserved.'], 422: ['استخدم 3 إلى 16 حرفًا عربيًا أو إنجليزيًا مع أرقام أو _ دون خلط اللغتين.', 'Use 3–16 Arabic or English letters, digits or _, without mixing the two scripts.'] },
  exclude: { 409: ['هذه النتيجة مستبعدة بالفعل أو ليست مكتملة.', 'This result is already excluded or is not completed.'], 422: ['اكتب سببًا من 5 إلى 300 حرف.', 'Write a reason of 5 to 300 characters.'] },
  reset: { 404: ['لم يُعثر على هذا اللاعب.', 'This player was not found.'], 409: ['أُغلقت نتائج المسابقة، ولا يمكن التصفير بعد ذلك.', 'The competition’s results are closed; nothing can be reset any more.'] },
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
          <p>{t([`نتيجة «${target.nickname}» (${target.points} نقطة) في ${t(GAME_NAMES[target.game], 'ar')} · ${t(LEVEL_NAMES[target.level], 'ar')}. يمكنك التراجع عنه من هذه الصفحة حتى إغلاق النتائج.`,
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

// target: a player row, or 'all' for the whole League (which needs the word RESET typed).
function ResetDialog({ target, language, onDone, onCancel }) {
  const dialog = useRef(null);
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    const element = dialog.current;
    if (target && !element.open) { setWord(''); setError(null); element.showModal(); }
    if (!target && element.open) element.close();
  }, [target]);
  const all = target === 'all';
  const valid = !all || word.trim() === 'RESET';
  const submit = async (event) => {
    event.preventDefault();
    if (!valid || busy) return;
    setBusy(true); setError(null);
    try {
      await apiRequest(all ? '/admin/league/reset' : `/admin/league/players/${encodeURIComponent(target.playerId)}/reset`,
        { method: 'POST', body: JSON.stringify({ confirm: all ? 'RESET' : true }) });
      onDone();
    } catch (issue) {
      setError(refusal('reset', issue, language));
    } finally { setBusy(false); }
  };
  return (
    <dialog ref={dialog} className="sp-dialog" aria-labelledby="la-reset-title" onCancel={(event) => { event.preventDefault(); if (!busy) onCancel(); }}>
      {target && (
        <form onSubmit={submit} noValidate>
          <h2 id="la-reset-title">{all ? t(['تصفير الدوري بالكامل', 'Reset the whole League'], language) : t(['تصفير نتائج اللاعب', 'Reset this player’s scores'], language)}</h2>
          <p>{all
            ? t(['يحذف كل اللاعبين ورموزهم وكل النتائج ولوحات الصدارة المنشورة. على كل لاعب التسجيل من جديد. يبقى موعد المسابقة كما هو. يمكنك التراجع عنه من هذه الصفحة حتى إغلاق النتائج.',
              'Removes every player and their code, every result and every published leaderboard. Everyone has to join again. The competition dates stay. You can undo it on this page until the results close.'], language)
            : t([`يحذف كل نتائج «${target.nickname}» وجولاته ويعيد له جولاته الخمس في كل مستوى. يبقى اسمه ورمزه. يختفي من اللوحات فورًا. يمكنك التراجع عنه من هذه الصفحة حتى إغلاق النتائج.`,
              `Removes all of ${target.nickname}’s results and rounds, and gives back their five rounds at each level. Their nickname and code stay. They leave the boards at once. You can undo it on this page until the results close.`], language)}</p>
          {all && (
            <label className="la-field">
              <span>{t(['للتأكيد اكتب', 'To confirm, type'], language)} <bdi dir="ltr" lang="en">RESET</bdi></span>
              <input value={word} onChange={(event) => setWord(event.target.value)} dir="ltr" autoComplete="off" autoCapitalize="characters" spellCheck={false} required
                aria-describedby={error ? 'la-reset-error' : undefined} />
            </label>
          )}
          {error && <p id="la-reset-error" className="la-error" role="alert">{error}</p>}
          <div className="sp-dialog-actions">
            <button type="button" className="dash-action" onClick={onCancel} disabled={busy}>{t(['إلغاء', 'Cancel'], language)}</button>
            <button type="submit" className="dash-action dash-action--danger" disabled={!valid || busy}>{busy ? t(['جارٍ التنفيذ…', 'Working…'], language) : t(['تصفير', 'Reset'], language)}</button>
          </div>
        </form>
      )}
    </dialog>
  );
}

// The latest resets; the newest one still standing can be undone. Nothing is shown until there is one.
function Resets({ language, version, notify }) {
  const list = useAdminList('/admin/league/resets');
  const { reload } = list;
  const [asking, setAsking] = useState(null); // the reset whose undo is being confirmed
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => { if (version) reload(); }, [version]); // eslint-disable-line react-hooks/exhaustive-deps -- after each change
  const undo = async (reset) => {
    setBusy(true); setError(null);
    try {
      const back = await apiRequest(`/admin/league/resets/${reset.resetId}/undo`, { method: 'POST', body: JSON.stringify({ confirm: true }) });
      setAsking(null);
      const renamed = back?.renamed ?? 0;
      notify(t(renamed
        ? [`تم التراجع. غُيّر اسم ${renamed} لاعب لأن غيرهم أخذ الاسم (انظر السجل).`, `Undone. ${renamed} player(s) got a new nickname because theirs was taken (see the log).`]
        : ['تم التراجع وعادت النتائج.', 'Undone. The results are back.'], language));
    } catch (issue) {
      setError(refusal('reset', issue, language)); reload();
    } finally { setBusy(false); }
  };
  if (list.error) return <p className="la-error" role="alert">{messageForError(list.error, language)}</p>;
  if (!list.rows?.length) return null;
  return (
    <section aria-labelledby="la-resets">
      <h3 id="la-resets">{t(['عمليات التصفير', 'Resets'], language)}</h3>
      <p className="la-muted">{t(['التراجع يعيد كل ما أزاله التصفير ويُبقي ما لُعب بعده. لا تعود الجولات التي لم تكتمل.', 'Undo brings back everything the reset removed and keeps what was played since. Unfinished rounds do not come back.'], language)}</p>
      {error && <p className="la-error" role="alert">{error}</p>}
      <ul className="la-list">
        {list.rows.map((row) => (
          <li key={row.resetId} className="la-item">
            <div className="la-item__main">
              <strong>{row.kind === 'league' ? t(['الدوري بالكامل', 'The whole League'], language) : <bdi>{row.nickname ?? t(['لاعب', 'Player'], language)}</bdi>}</strong>
              <span className="la-muted">{row.kind === 'league' && t([`${row.detail.players} لاعب · `, `${row.detail.players} players · `], language)}{t([`${row.detail.results} نتيجة`, `${row.detail.results} results`], language)} · {when(row.at, language)}</span>
              {row.undoneAt && <span className="la-muted">{t(['تم التراجع', 'Undone'], language)} · {when(row.undoneAt, language)}</span>}
            </div>
            {row.canUndo && (asking === row.resetId ? (
              <div className="la-actions">
                <button type="button" className="dash-action" disabled={busy} onClick={() => setAsking(null)}>{t(['إلغاء', 'Cancel'], language)}</button>
                <button type="button" className="dash-action" disabled={busy} onClick={() => undo(row)}>{busy ? t(['جارٍ التنفيذ…', 'Working…'], language) : t(['نعم، أعد النتائج', 'Yes, bring it back'], language)}</button>
              </div>
            ) : <button type="button" className="dash-action" onClick={() => setAsking(row.resetId)}>{t(['تراجع عن التصفير…', 'Undo this reset…'], language)}</button>)}
          </li>
        ))}
      </ul>
    </section>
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

function PlayerRow({ player, language, onChanged, onReset }) {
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
          {onReset && <button type="button" className="dash-action dash-action--danger" disabled={busy} onClick={onReset}>{t(['تصفير النتائج…', 'Reset scores…'], language)}</button>}
        </div>
      )}
    </li>
  );
}

function Players({ language, onChanged, notify, canReset, version }) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const list = useAdminList(`/admin/league/players?q=${encodeURIComponent(search)}`);
  const [target, setTarget] = useState(null);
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
      {list.rows?.length > 0 && <ul className="la-list">{list.rows.map((player) => <PlayerRow key={`${player.playerId}-${player.nickname}-${player.hidden}`} player={player} language={language} onChanged={() => { list.reload(); onChanged(); }}
        onReset={canReset ? () => setTarget(player) : undefined} />)}</ul>}
      {canReset && (
        <div className="la-item">
          <p className="la-item__main la-muted">{t(['تصفير الدوري يحذف كل اللاعبين والنتائج واللوحات. يمكنك التراجع عنه من هذه الصفحة حتى إغلاق النتائج.', 'Resetting the League removes every player, result and board. You can undo it below.'], language)}</p>
          <button type="button" className="dash-action dash-action--danger" onClick={() => setTarget('all')}>{t(['تصفير الدوري…', 'Reset the League…'], language)}</button>
        </div>
      )}
      {canReset && <Resets language={language} version={version} notify={(text) => { notify?.(text); list.reload(); onChanged(); }} />}
      <ResetDialog target={target} language={language} onCancel={() => setTarget(null)}
        onDone={() => { setTarget(null); notify?.(t(['تم التصفير.', 'Reset done.'], language)); list.reload(); onChanged(); }} />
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
  const [resets, setResets] = useState(0); // a reset also empties the results list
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
      <Results key={resets} language={language} canExclude={canExclude} notify={(text) => { notify?.(text); setVersion((value) => value + 1); }} />
      <Players language={language} version={version} canReset={canExclude} onChanged={() => setVersion((value) => value + 1)} notify={(text) => { notify?.(text); setResets((value) => value + 1); }} />
      <Audit language={language} version={version} />
    </div>
  );
}
