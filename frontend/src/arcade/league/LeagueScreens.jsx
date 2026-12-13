import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import ArcadeButton from '../components/ArcadeButton/ArcadeButton';
import ArcadeDialog from '../components/ArcadeDialog/ArcadeDialog';
import ArcadeIcon from '../components/ArcadeIcon/ArcadeIcon';
import { ARCADE_LEVELS, findGame } from '../data/games';
import { formatDuration } from '../services/stopwatch';
import { useArcadeTitle } from '../hooks/useArcadeTitle';
import { useLanguage } from '../../services/api/publicContentLanguage';
import { leagueStatus, openLeagueRound, viewLeagueRound } from './leagueApi';
import { useLeagueAvailable } from './useLeagueAvailable';
import { createLeagueRound } from './leagueRound';
import { LEAGUE, PRACTICE, problemText, reasonText } from './leagueText';
import { LeaguePlayerEntry, usePlayer } from './LeaguePlayer';
import './league.css';

/*
  The League inside the Arcade (RELEASE-PLAN.md stage E):
    /arcade/<game>?mode=league        the game sheet in League mode: the player, and the five levels
                                      with today's rounds left and the best result
    /arcade/<game>/<level>/league     a competitive round: a gate (rounds left, best, Start), then the
                                      game's own screen playing on the server, then the server's result
  Practice keeps its own routes and screens, unchanged. A round's points come only from the server.
*/
export const STREAMED = Object.freeze(['robo-factory', 'robo-snake']);
export const leagueHref = (gameId, levelId) => `/arcade/${gameId}/${levelId}/league`;
// League mode only while the League is shown (G.2 decision 4); otherwise every sheet is Practice, ?mode=league included.
export const useArcadeMode = () => {
  const league = useSearchParams()[0].get('mode') === 'league';
  const available = useLeagueAvailable();
  return league && available === true ? 'league' : 'practice';
};
const pointsText = (points) => `${points} / 1000`;
/* A round's time left, h:mm:ss (rounds last up to two hours). */
const clockText = (ms) => {
  const total = Math.ceil(ms / 1000);
  const two = (value) => String(value).padStart(2, '0');
  return `${Math.floor(total / 3600)}:${two(Math.floor((total % 3600) / 60))}:${two(total % 60)}`;
};

/* Practice | League, at the top of each game sheet. Links, so the mode is in the address. */
export function ModeSwitch({ gameId }) {
  const { t } = useLanguage();
  const mode = useArcadeMode();
  if (useLeagueAvailable() !== true) return null; // no League entry point unless the League is shown
  return (
    <nav className="lg-mode" aria-label={t('وضع اللعب', 'Play mode')}>
      <Link to={`/arcade/${gameId}`} className="lg-mode__option" aria-current={mode === 'practice' ? 'page' : undefined}>
        <ArcadeIcon name="flask" size={18} /><span>{t(PRACTICE)}</span>
      </Link>
      <Link to={`/arcade/${gameId}?mode=league`} className="lg-mode__option" aria-current={mode === 'league' ? 'page' : undefined}>
        <ArcadeIcon name="clock" size={18} /><span>{t(LEAGUE)}</span>
      </Link>
    </nav>
  );
}

function useLeagueStatus(enabled) {
  const [state, setState] = useState({ levels: null, problem: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    setState({ levels: null, problem: null });
    leagueStatus().then((data) => { if (active) setState({ levels: data.levels, problem: null }); },
      (error) => { if (active) setState({ levels: null, problem: error.code }); });
    return () => { active = false; };
  }, [enabled, attempt]);
  return { ...state, reload: () => setAttempt((value) => value + 1) };
}

function Problem({ code, onRetry }) {
  const { t } = useLanguage();
  return (
    <div className="lg-problem lg-problem--block" role="alert">
      <ArcadeIcon name="info" size={20} />
      <span>{t(problemText(code))}</span>
      {onRetry && <ArcadeButton variant="secondary" onClick={onRetry}>{t('إعادة المحاولة', 'Try again')}</ArcadeButton>}
    </div>
  );
}

/* The game sheet's League mode: the player, then the five levels. */
export function LeagueLevels({ gameId }) {
  const { t } = useLanguage();
  const player = usePlayer();
  const status = useLeagueStatus(player.status === 'ready');
  if (player.status === 'loading') return <p className="lg-wait" role="status">{t('جارٍ التحميل…', 'Loading…')}</p>;
  if (player.status === 'error') return <Problem code={player.problem} onRetry={player.reload} />;
  if (player.status === 'none') return <LeaguePlayerEntry onReady={player.setPlayer} />;
  return (
    <section className="lg-levels" aria-labelledby="lg-levels-title">
      <header className="lg-levels__head">
        <h2 id="lg-levels-title" className="lg-levels__title">{t('جولات الدوري', 'League rounds')}</h2>
        <p className="lg-levels__player"><ArcadeIcon name="check" size={16} /> <bdi>{player.player.nickname}</bdi></p>
        <p className="lg-levels__note">{t('خمس جولات لكل مستوى في اليوم. النقاط يحسبها الخادم عند انتهاء الجولة.', 'Five rounds per level each day. The server works out the points when a round ends.')}</p>
      </header>
      {status.problem && <Problem code={status.problem} onRetry={status.reload} />}
      {!status.levels && !status.problem && <p className="lg-wait" role="status">{t('جارٍ التحميل…', 'Loading…')}</p>}
      {status.levels && (
        <ul className="lg-levels__list">
          {ARCADE_LEVELS.map((level) => {
            const row = status.levels.find((item) => item.game === gameId && item.level === level.id);
            const name = t(level.name);
            return (
              <li key={level.id} className="lg-level" data-open={row?.openRound ? 'true' : undefined}>
                <h3 className="lg-level__name">{name}</h3>
                <p className="lg-level__meta">
                  <span>{t(`الجولات المتبقية اليوم: ${row?.attemptsLeft ?? 0} من 5`, `Rounds left today: ${row?.attemptsLeft ?? 0} of 5`)}</span>
                  <span>{row?.best
                    ? <>{t('الأفضل', 'Best')}: <bdi dir="ltr">{pointsText(row.best.points)}</bdi> · <bdi>{formatDuration(row.best.playTimeMs)}</bdi></>
                    : t('لا نتيجة بعد', 'No result yet')}</span>
                </p>
                {row?.openRound && <p className="lg-level__open"><ArcadeIcon name="pause" size={16} /> {t('لديك جولة مفتوحة هنا', 'You have an open round here')}</p>}
                {row?.attemptsLeft || row?.openRound
                  ? <ArcadeButton to={leagueHref(gameId, level.id)} variant="primary" icon="play" label={t(`العب «${name}» في الدوري`, `Play ${name} in the League`)}>
                    {row?.openRound ? t('متابعة', 'Continue') : t('العب', 'Play')}
                  </ArcadeButton>
                  : <ArcadeButton variant="secondary" icon="lock" disabled>{t('عد غدًا', 'Back tomorrow')}</ArcadeButton>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/* The round's own line above the game: League, level, time left in the round, and what the server said. */
function LeagueStrip({ client, levelName, notice }) {
  const { t } = useLanguage();
  const [now, setNow] = useState(() => Date.now());
  const expiresAt = client.latest.league?.expiresAt ? Date.parse(client.latest.league.expiresAt) : null;
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const left = expiresAt ? Math.max(0, expiresAt - now) : null;
  // The games size themselves to the viewport: they take this strip's height off (league.css).
  const ref = useRef(null);
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('rt-league-round');
    const measure = () => root.style.setProperty('--lg-strip', `${Math.ceil(ref.current?.getBoundingClientRect().height ?? 0)}px`);
    measure();
    const observer = new ResizeObserver(measure);
    if (ref.current) observer.observe(ref.current);
    return () => { observer.disconnect(); root.classList.remove('rt-league-round'); root.style.removeProperty('--lg-strip'); };
  }, []);
  return (
    <div ref={ref} className="lg-strip container" role="group" aria-label={t('جولة الدوري', 'League round')}>
      <span className="lg-strip__badge"><ArcadeIcon name="clock" size={16} /> {t(LEAGUE)} · {levelName}</span>
      {left !== null && <span className="lg-strip__time">{t('مدة الجولة المتبقية', 'Round time left')}: <bdi>{clockText(left)}</bdi></span>}
      <span className="lg-strip__note">{t('النقاط تُحسب على الخادم عند انتهاء الجولة.', 'Points are worked out by the server when the round ends.')}</span>
      <span className="sr-only" role="status" aria-live="polite">{notice}</span>
    </div>
  );
}

function LeagueResultDialog({ open, response, problem, attemptsLeft, onAgain, onBack }) {
  const { t } = useLanguage();
  const primary = useRef(null);
  const league = response?.league ?? {};
  const completed = !problem && league.status === 'completed';
  return (
    <ArcadeDialog open={open} onCancel={onBack} labelledBy="lg-result-title" initialFocus={primary} className="lg-result">
      <h2 id="lg-result-title" className="arc-dialog__title">
        {problem ? t('توقفت الجولة', 'The round stopped') : completed ? t('نتيجة الجولة', 'Round result') : t('انتهت الجولة', 'Round over')}
      </h2>
      {problem && <p>{t(problemText(problem))}</p>}
      {!problem && completed && (
        <dl className="lg-result__figures">
          <div><dt>{t('النقاط', 'Points')}</dt><dd><bdi dir="ltr">{pointsText(league.points)}</bdi></dd></div>
          <div><dt>{t('زمن اللعب', 'Play time')}</dt><dd><bdi>{formatDuration(league.playTimeMs ?? 0)}</bdi></dd></div>
        </dl>
      )}
      {!problem && !completed && <p>{t(reasonText(league.reason))}</p>}
      {attemptsLeft !== null && <p className="lg-result__left">{t(`الجولات المتبقية اليوم في هذا المستوى: ${attemptsLeft}`, `Rounds left today at this level: ${attemptsLeft}`)}</p>}
      <div className="arc-dialog__actions">
        {attemptsLeft > 0 && <ArcadeButton ref={primary} variant="primary" icon="play" onClick={onAgain}>{t('جولة أخرى', 'Another round')}</ArcadeButton>}
        <ArcadeButton ref={attemptsLeft > 0 ? undefined : primary} variant="secondary" icon="back" iconClassName="arc-flip-rtl" onClick={onBack}>{t('مستويات الدوري', 'League levels')}</ArcadeButton>
      </div>
    </ArcadeDialog>
  );
}

/*
  One League level: the gate, then the round. `Game` is the game's own screen; it gets
  league = { client } and plays through the server. Leaving or restarting a round comes back here.
*/
export function LeagueLevelRoute({ gameId, levelId, Game }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const game = findGame(gameId);
  const level = ARCADE_LEVELS.find((item) => item.id === levelId);
  const levelName = t(level.name);
  useArcadeTitle([`${level.name[0]} · ${game.name[0]} · الدوري | RoboTactic`, `${level.name[1]} · ${game.name[1]} · League | RoboTactic`]);
  const player = usePlayer();
  const status = useLeagueStatus(player.status === 'ready');
  const [phase, setPhase] = useState('gate'); // 'gate' | 'opening' | 'playing' | 'over'
  const [client, setClient] = useState(null);
  const [round, setRound] = useState(0);
  const [problem, setProblem] = useState(null); // a gate problem (opening failed)
  const [ended, setEnded] = useState(null); // { response, problem } once the round is over
  const [notice, setNotice] = useState('');
  const [resultOpen, setResultOpen] = useState(false);
  const streamed = STREAMED.includes(gameId);
  const row = status.levels?.find((item) => item.game === gameId && item.level === levelId) ?? null;
  const backToLevels = useCallback(() => navigate(`/arcade/${gameId}?mode=league`), [navigate, gameId]);

  const play = useCallback((opening) => {
    const next = createLeagueRound(opening);
    setClient(next); setEnded(null); setResultOpen(false); setNotice(''); setRound((value) => value + 1); setPhase('playing');
  }, []);
  const start = async () => {
    setPhase('opening'); setProblem(null);
    try { play(await openLeagueRound(gameId, levelId)); } catch (error) { setProblem(error.code); setPhase('gate'); status.reload(); }
  };
  const resume = async () => {
    setPhase('opening'); setProblem(null);
    try { play(await viewLeagueRound(row.openRound)); } catch (error) { setProblem(error.code); setPhase('gate'); status.reload(); }
  };

  // The round is over when the server says so, or stops when it cannot go on.
  useEffect(() => {
    if (!client) return undefined;
    let timer;
    const unsubscribe = client.subscribe((latest, error, kind) => {
      if (kind === 'rejected') { setNotice(t('لم يقبل الخادم هذه الحركة؛ اللوحة تعرض حالته.', 'The server didn’t accept that move; the board shows its state.')); return; }
      if (error || latest.done) {
        setEnded({ response: latest, problem: error ? (streamed && error.code !== 'round_expired' ? 'interrupted' : error.code) : null });
        setPhase('over');
        status.reload();
        window.clearTimeout(timer);
        timer = window.setTimeout(() => setResultOpen(true), error ? 0 : 900);
      }
    });
    return () => { unsubscribe(); window.clearTimeout(timer); };
  }, [client]); // eslint-disable-line react-hooks/exhaustive-deps -- one subscription per round

  // A round under way warns before the page is closed or reloaded (it would count as one of today's rounds).
  useEffect(() => {
    if (phase !== 'playing') return undefined;
    const warn = (event) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [phase]);

  if (phase === 'playing' || phase === 'over') {
    return (
      <>
        <LeagueStrip client={client} levelName={levelName} notice={notice} />
        <Game key={`${levelId}-league-${round}`} levelId={levelId} league={{ client }} onRestart={() => { setPhase('gate'); status.reload(); }} />
        <LeagueResultDialog open={resultOpen} response={ended?.response} problem={ended?.problem}
          attemptsLeft={row ? row.attemptsLeft : null}
          onAgain={() => { setResultOpen(false); setPhase('gate'); }} onBack={backToLevels} />
      </>
    );
  }

  return (
    <div className="container lg-gate">
      <header className="lg-gate__head">
        <ArcadeButton to={`/arcade/${gameId}?mode=league`} variant="quiet" icon="back" iconClassName="arc-flip-rtl" label={t('مستويات الدوري', 'League levels')} />
        <div>
          <p className="lg-gate__kicker"><ArcadeIcon name="clock" size={16} /> {t(LEAGUE)}</p>
          <h1 className="lg-gate__title">{t(game.name)} · {levelName}</h1>
        </div>
      </header>
      {player.status === 'loading' && <p className="lg-wait" role="status">{t('جارٍ التحميل…', 'Loading…')}</p>}
      {player.status === 'error' && <Problem code={player.problem} onRetry={player.reload} />}
      {player.status === 'none' && <LeaguePlayerEntry onReady={player.setPlayer} />}
      {player.status === 'ready' && (
        <section className="lg-gate__panel" aria-live="polite">
          {status.problem && <Problem code={status.problem} onRetry={status.reload} />}
          {problem && <Problem code={problem} />}
          {!row && !status.problem && <p className="lg-wait" role="status">{t('جارٍ التحميل…', 'Loading…')}</p>}
          {row && (
            <>
              <dl className="lg-gate__figures">
                <div><dt>{t('الجولات المتبقية اليوم', 'Rounds left today')}</dt><dd><bdi dir="ltr">{row.attemptsLeft} / 5</bdi></dd></div>
                <div><dt>{t('أفضل نتيجة', 'Best result')}</dt><dd>{row.best ? <><bdi dir="ltr">{pointsText(row.best.points)}</bdi> · <bdi>{formatDuration(row.best.playTimeMs)}</bdi></> : t('لا نتيجة بعد', 'No result yet')}</dd></div>
              </dl>
              <ul className="lg-gate__rules">
                <li>{t('كل جولة تبدأها تُحسب من جولات اليوم، حتى لو تركتها.', 'Every round you start counts as one of today’s rounds, even if you leave it.')}</li>
                <li>{t('النقاط وزمن اللعب يحسبهما الخادم من حركاتك. الوضع الكلاسيكي دون مساعدات.', 'Points and play time are worked out by the server from your moves. Classic mode, no aids.')}</li>
                {streamed && <li>{t('تبدأ اللعبة فور فتح الجولة. انقطاع الاتصال ينهي الجولة دون نتيجة.', 'The game starts as soon as the round opens. A lost connection ends the round without a result.')}</li>}
              </ul>
              {row.openRound && !streamed && (
                <ArcadeButton variant="primary" icon="play" onClick={resume} disabled={phase === 'opening'}>{t('تابع جولتك المفتوحة', 'Continue your open round')}</ArcadeButton>
              )}
              {row.openRound && streamed && <p className="lg-level__open"><ArcadeIcon name="info" size={16} /> {t(problemText('interrupted'))}</p>}
              <ArcadeButton variant={row.openRound && !streamed ? 'secondary' : 'primary'} icon="play" onClick={start}
                disabled={phase === 'opening' || row.attemptsLeft === 0}>
                {phase === 'opening' ? t('جارٍ فتح الجولة…', 'Opening the round…') : row.openRound ? t('ابدأ جولة جديدة', 'Start a new round') : t('ابدأ الجولة', 'Start the round')}
              </ArcadeButton>
              {row.attemptsLeft === 0 && <Problem code="attempts_exhausted" />}
            </>
          )}
        </section>
      )}
    </div>
  );
}
