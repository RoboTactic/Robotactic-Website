import { useEffect, useId, useRef, useState } from 'react';
import ArcadeButton from '../components/ArcadeButton/ArcadeButton';
import ArcadeIcon from '../components/ArcadeIcon/ArcadeIcon';
import { createPlayer, currentPlayer, restorePlayer } from './leagueApi';
import { problemText } from './leagueText';
import { useLanguage } from '../../services/api/publicContentLanguage';

/*
  The League player on this device (stage C): find it, or create one with a nickname, or bring one
  back with its nickname and Player Code. The code is shown once, right after creation, and is never
  stored or sent anywhere else by this screen.
  → usePlayer(): { status: 'loading' | 'none' | 'ready' | 'error', player, reload, setPlayer }
*/
export function usePlayer() {
  const [state, setState] = useState({ status: 'loading', player: null, problem: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    currentPlayer().then(
      (player) => { if (active) setState({ status: 'ready', player, problem: null }); },
      (error) => { if (active) setState(error.code === 'player_not_found' ? { status: 'none', player: null, problem: null } : { status: 'error', player: null, problem: error.code }); },
    );
    return () => { active = false; };
  }, [attempt]);
  return { ...state, reload: () => setAttempt((value) => value + 1), setPlayer: (player) => setState({ status: 'ready', player, problem: null }) };
}

const PLAYER_PROBLEMS = {
  nickname_invalid: ['استخدم 3 إلى 16 حرفًا عربيًا أو إنجليزيًا، مع أرقام أو _ إن شئت، دون خلط اللغتين.', 'Use 3–16 Arabic or English letters, with digits or _ if you like, without mixing the two.'],
  nickname_taken: ['هذا الاسم مستخدم. اختر اسمًا آخر.', 'That nickname is taken. Choose another.'],
  restore_failed: ['الاسم أو رمز اللاعب غير صحيح.', 'The nickname or Player Code isn’t right.'],
  already_registered: ['لهذا الجهاز لاعب بالفعل.', 'This device already has a player.'],
  device_has_player: ['لهذا الجهاز لاعب بالفعل.', 'This device already has a player.'],
};

/* Create or restore. onReady(player) once this device holds a player (after the code was acknowledged). children: another way on, not shown beside the code. */
export function LeaguePlayerEntry({ onReady, children }) {
  const { t } = useLanguage();
  const [mode, setMode] = useState('create'); // 'create' | 'restore'
  const [nickname, setNickname] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const [created, setCreated] = useState(null); // { player, playerCode } until acknowledged
  const [saved, setSaved] = useState(false);
  const id = useId();
  const codeRef = useRef(null);

  useEffect(() => { if (created) codeRef.current?.focus(); }, [created]);

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setProblem(null);
    try {
      if (mode === 'create') setCreated(await createPlayer(nickname.trim()));
      else onReady(await restorePlayer(nickname.trim(), code.trim()));
    } catch (error) {
      setProblem(error.code);
    } finally {
      setBusy(false);
    }
  };
  const message = problem ? (PLAYER_PROBLEMS[problem] ?? problemText(problem)) : null;

  if (created) {
    return (
      <section className="lg-player" aria-labelledby={`${id}-title`}>
        <h2 id={`${id}-title`} className="lg-player__title">{t(`مرحبًا ${created.player.nickname}! هذا رمز اللاعب`, `Welcome, ${created.player.nickname}! Here is your Player Code`)}</h2>
        <p>{t('اكتبه أو احفظه في مكان آمن. ستحتاجه مع اسمك لاستعادة لاعبك على جهاز آخر. لن نعرضه مرة أخرى.', 'Write it down or keep it somewhere safe. You need it with your nickname to bring your player to another device. It won’t be shown again.')}</p>
        <p ref={codeRef} tabIndex={-1} className="lg-player__code"><bdi dir="ltr">{created.playerCode}</bdi></p>
        <label className="lg-player__check">
          <input type="checkbox" checked={saved} onChange={(event) => setSaved(event.target.checked)} />
          <span>{t('حفظت رمز اللاعب', 'I’ve saved my Player Code')}</span>
        </label>
        <ArcadeButton variant="primary" icon="next" iconClassName="arc-flip-rtl" disabled={!saved} onClick={() => onReady(created.player)}>
          {t('ابدأ اللعب', 'Start playing')}
        </ArcadeButton>
      </section>
    );
  }

  return (
    <section className="lg-player" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="lg-player__title">
        {mode === 'create' ? t('اختر اسمك لتُحسب نتائجك', 'Choose a nickname so your scores count') : t('استعد لاعبك', 'Bring back your player')}
      </h2>
      <p>{mode === 'create'
        ? t('يظهر هذا الاسم في لوحة الصدارة، ونستخدمه لذلك فقط. لا نطلب بريدًا ولا بيانات شخصية.', 'This name shows on the leaderboard and is used only for that. No email or personal details.')
        : t('أدخل اسمك ورمز اللاعب الذي حفظته عند الانضمام.', 'Enter your nickname and the Player Code you saved when you joined.')}</p>
      <form className="lg-player__form" onSubmit={submit} noValidate>
        <label htmlFor={`${id}-nick`}>{t('الاسم', 'Nickname')}</label>
        <input id={`${id}-nick`} value={nickname} onChange={(event) => setNickname(event.target.value)} autoComplete="nickname"
          maxLength={16} required aria-invalid={problem === 'nickname_invalid' || problem === 'nickname_taken' || undefined} aria-describedby={message ? `${id}-problem` : mode === 'create' ? `${id}-hint` : undefined} />
        {mode === 'create' && !message && <p id={`${id}-hint`} className="lg-player__hint">{t('من 3 إلى 16 حرفًا بلغة واحدة، ويمكن إضافة أرقام أو\u00a0_', '3 to 16 letters in one language; digits and\u00a0_\u00a0are fine')}</p>}
        {mode === 'restore' && (
          <>
            <label htmlFor={`${id}-code`}>{t('رمز اللاعب', 'Player Code')}</label>
            <input id={`${id}-code`} value={code} onChange={(event) => setCode(event.target.value)} autoComplete="off" spellCheck={false}
              dir="ltr" maxLength={40} required aria-describedby={message ? `${id}-problem` : undefined} />
          </>
        )}
        {message && <p id={`${id}-problem`} className="lg-problem" role="alert"><ArcadeIcon name="info" size={18} /> {t(message)}</p>}
        <div className="lg-player__actions">
          <ArcadeButton type="submit" variant="primary" disabled={busy || nickname.trim().length < 3 || (mode === 'restore' && !code.trim())}>
            {mode === 'create' ? t('انضم', 'Join') : t('استعادة', 'Restore')}
          </ArcadeButton>
          <ArcadeButton variant="quiet" onClick={() => { setMode(mode === 'create' ? 'restore' : 'create'); setProblem(null); }}>
            {mode === 'create' ? t('لدي رمز لاعب', 'I have a Player Code') : t('لاعب جديد', 'New player')}
          </ArcadeButton>
        </div>
      </form>
      {children}
    </section>
  );
}
