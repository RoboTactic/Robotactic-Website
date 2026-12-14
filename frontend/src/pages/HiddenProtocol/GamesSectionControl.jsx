import { useEffect, useState } from 'react';
import { apiBaseUrl, apiRequest } from '../../services/api/client';
import { useSectionVisibility } from '../../services/api/SectionVisibility';
import { useFeatureVisibility } from '../../services/api/FeatureVisibility';

/*
  Super Admin only: the website's Games section (Dashboard → website sections, migration 027), shown and changed from
  inside Hidden Protocol. It is the same setting and the same endpoint as the Dashboard row: no second source of truth.
    - Who sees it: only a visitor whose Dashboard session is a Super Admin. Anyone else gets nothing from here: the
      session check answers "not signed in" (401) and this renders nothing; no state is shown to visitors.
    - Who can change it: the server decides (PATCH /api/admin/section-visibility/games: sign-in, Super Admin scope,
      site origin, admin write rate limit). It writes the append-only audit row (old value, new value, who, when).
    - Hiding Games removes only the website's entry points to the Arcade map (the Games link, buttons to /arcade) and
      marks the map noindex; /arcade itself, the games inside it (by their own state), every direct game URL,
      leaderboard links and this game itself stay as they are (product owner, 14 December 2026).
*/
const SECTION = 'games';

// The admin session, read quietly: a visitor without one simply has no admin view (never an error message).
async function readSuperAdmin() {
  try {
    const response = await fetch(`${apiBaseUrl}/auth/session`, { credentials: 'include', cache: 'no-store', headers: { Accept: 'application/json' } });
    if (!response.ok) return false;
    return (await response.json())?.data?.role_code === 'super_admin';
  } catch {
    return false;
  }
}

export default function GamesSectionControl({ t }) {
  const [allowed, setAllowed] = useState(false);
  const [visible, setVisible] = useState(null); // true | false | null (unknown)
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null); // { tone: 'ok' | 'danger', text: [ar, en] }
  const { apply } = useSectionVisibility() ?? {};
  const features = useFeatureVisibility();

  useEffect(() => {
    let active = true;
    readSuperAdmin().then(async (isSuper) => {
      if (!active || !isSuper) return;
      try {
        const flags = await apiRequest('/admin/section-visibility', { forceRefresh: true });
        if (!active) return;
        setVisible(typeof flags?.[SECTION] === 'boolean' ? flags[SECTION] : null);
        setAllowed(true);
      } catch { /* no admin view without a readable state */ }
    });
    return () => { active = false; };
  }, []);

  if (!allowed) return null;

  const change = async () => {
    if (busy || typeof visible !== 'boolean') return;
    if (!confirming) { setConfirming(true); setFeedback(null); return; }
    setBusy(true); setFeedback(null);
    try {
      const saved = await apiRequest(`/admin/section-visibility/${SECTION}`, { method: 'PATCH', body: JSON.stringify({ visible: !visible }) });
      setVisible(saved.visible);
      apply?.(saved);        // the site's navigation (the Games link) follows at once
      features?.reload?.();  // and the game listings
      setFeedback({ tone: 'ok', text: saved.visible
        ? ['تمت استعادة قسم الألعاب في الموقع.', 'Games section restored on the website.']
        : ['تم إخفاء خريطة الألعاب من الموقع. رابطها المباشر وروابط الألعاب ما زالت تعمل.', 'Arcade map hidden from the website. Its direct link and the game links still work.'] });
    } catch (issue) {
      setFeedback({ tone: 'danger', text: issue?.status === 403 || issue?.status === 401
        ? ['مرفوض: هذا الإجراء للمشرف العام فقط.', 'Denied: Super Admin only.']
        : issue?.status === 429
          ? ['طلبات كثيرة. انتظر قليلًا ثم حاول مرة أخرى.', 'Too many requests. Wait a moment and try again.']
          : ['تعذّر تنفيذ الأمر. حاول مرة أخرى.', 'The command failed. Try again.'] });
    } finally { setBusy(false); setConfirming(false); }
  };

  const stateText = visible === true ? t('ظاهر', 'VISIBLE') : visible === false ? t('مخفي', 'HIDDEN') : t('غير معروف', 'UNKNOWN');
  const action = visible ? t('إخفاء الألعاب', '[ HIDE GAMES ]') : t('إظهار الألعاب', '[ SHOW GAMES ]');
  return (
    <section className="hp-admin" aria-labelledby="hp-admin-title">
      <h2 id="hp-admin-title" className="hp-admin__title"><bdi dir="ltr" lang="en" className="hp-mono">ADMIN // GAMES SECTION</bdi> {t('· للمشرف العام فقط', '· Super Admin only')}</h2>
      <p className="hp-admin__state" data-state={visible === false ? 'hidden' : visible === true ? 'visible' : 'unknown'}>
        {t('حالة قسم الألعاب في الموقع:', 'Website Games section:')} <strong>{stateText}</strong>
      </p>
      <p className="hp-admin__note">{t(
        <>يتحكم في ظهور خريطة الألعاب في الموقع فقط (رابط الألعاب والأزرار المؤدية إليها). الرابط المباشر <bdi dir="ltr" lang="en" className="hp-mono">/arcade</bdi> يفتح الخريطة دائمًا، وتبقى حالة كل لعبة وروابطها المباشرة كما هي.</>,
        'Controls only whether the website shows the Arcade map (the Games link and buttons to it). The direct link /arcade always opens the map, and each game’s own state and direct links stay as they are.')}</p>
      {confirming && (
        <p className="hp-admin__confirm" role="alert">{visible
          ? t('تأكيد: إخفاء قسم الألعاب من الموقع العام؟ اضغط مرة أخرى للتنفيذ.', 'Confirm: hide the Games section from the public website? Press again to run.')
          : t('تأكيد: إعادة قسم الألعاب إلى الموقع العام؟ اضغط مرة أخرى للتنفيذ.', 'Confirm: restore the Games section on the public website? Press again to run.')}</p>
      )}
      {feedback && <p className={`hp-admin__feedback hp-admin__feedback--${feedback.tone}`} role="status">{t(...feedback.text)}</p>}
      <div className="hp-actions">
        <button type="button" className={`hp-btn${visible ? ' hp-btn--danger' : ''}`} onClick={change} disabled={busy || typeof visible !== 'boolean'} aria-describedby="hp-admin-title">
          {busy ? t('جارٍ التنفيذ…', '[ RUNNING… ]') : confirming ? t('تأكيد', '[ CONFIRM ]') : action}
        </button>
        {confirming && <button type="button" className="hp-btn hp-btn--ghost" onClick={() => setConfirming(false)}>{t('إلغاء', '[ CANCEL ]')}</button>}
      </div>
    </section>
  );
}
