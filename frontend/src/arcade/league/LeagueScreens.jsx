import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import ArcadeButton from '../components/ArcadeButton/ArcadeButton';
import ArcadeDialog from '../components/ArcadeDialog/ArcadeDialog';
import ArcadeIcon from '../components/ArcadeIcon/ArcadeIcon';
import Mascot from '../components/Mascot/Mascot';
import { ARCADE_LEVELS, findGame } from '../data/games';
import { formatDuration } from '../services/stopwatch';
import { useArcadeTitle } from '../hooks/useArcadeTitle';
import { useLanguage } from '../../services/api/publicContentLanguage';
import { leagueBoard, leagueMe, leagueStatus, openLeagueRound, viewLeagueRound } from './leagueApi';
import { arcadeMode } from './leagueFeature';
import { useLeague, useLeagueAvailable } from './useLeagueAvailable';
import { createLeagueRound } from './leagueRound';
import { LEAGUE, PRACTICE, problemText, reasonText } from './leagueText';
import { LeaguePlayerEntry, usePlayer } from './LeaguePlayer';
import { GAME_ICONS } from './LeagueBoards';
import { BadgeMark } from './PlayerStats';
import { celebrationFor, newBadges } from './playerCard';
import { shareResult } from './shareCard';
import './league.css';

/*
  The League inside the Arcade (RELEASE-PLAN.md stage E):
    /arcade/<game>                    the game sheet. While the competition runs it opens on the League side
                                      (?mode=practice for Practice): the player, and the five levels with
                                      the rounds left and the best result. Play starts the round at once
    /arcade/<game>/<level>/league     a competitive round: a gate (rounds left, best, Start), then the
                                      game's own screen playing on the server, then the server's result
  A League round also earns the level's stars on this device. Practice keeps its own routes and screens. A round's points come only from the server.
*/
export const STREAMED = Object.freeze(['robo-factory', 'robo-snake']);
export const leagueHref = (gameId, levelId) => `/arcade/${gameId}/${levelId}/league`;
// Which side a game sheet opens on (leagueFeature.js). The last choice holds for this visit, so leaving a practice
// round comes back to Practice; the next visit starts with scored play again.
let chosen = null;
export const useArcadeMode = () => {
  const asked = useSearchParams()[0].get('mode');
  const choice = asked === 'league' || asked === 'practice' ? asked : null;
  useEffect(() => { if (choice) chosen = choice; }, [choice]);
  return arcadeMode(choice ?? chosen, useLeague());
};
const ROUNDS = 5; // the most rounds a level holds (migration 034)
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
  const { available, open } = useLeague();
  if (available !== true) return null; // no League entry point unless the League is shown
  return (
    <>
      <nav className="lg-mode" aria-label={t('وضع اللعب', 'Play mode')}>
        <Link to={`/arcade/${gameId}?mode=league`} className="lg-mode__option" aria-current={mode === 'league' ? 'page' : undefined}>
          <ArcadeIcon name="clock" size={18} /><span>{t(LEAGUE)}</span>
        </Link>
        <Link to={`/arcade/${gameId}?mode=practice`} className="lg-mode__option" aria-current={mode === 'practice' ? 'page' : undefined}>
          <ArcadeIcon name="flask" size={18} /><span>{t(PRACTICE)}</span>
        </Link>
      </nav>
      {open && mode === 'practice' && <p className="lg-mode__note">{t('التدريب لا يُحتسب في لوحة الصدارة.', 'Practice doesn’t count on the leaderboard.')}</p>}
    </>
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

/* The game sheet's League mode: the player, then the five levels. lobby: a picture of the game to stand beside the join form (a game without one shows the form alone).
   about(levelId): { picture, facts }, the level's own drawing and what makes it harder, from the game. */
export function LeagueLevels({ gameId, lobby, about }) {
  const { t } = useLanguage();
  const available = useLeagueAvailable();
  const player = usePlayer();
  const status = useLeagueStatus(player.status === 'ready');
  if (available === null || player.status === 'loading') return <p className="lg-wait" role="status">{t('جارٍ التحميل…', 'Loading…')}</p>;
  if (player.status === 'error') return <Problem code={player.problem} onRetry={player.reload} />;
  if (player.status === 'none') {
    const entry = (
      <LeaguePlayerEntry onReady={player.setPlayer}>
        <ArcadeButton to={`/arcade/${gameId}?mode=practice`} variant="quiet" icon="flask" className="lg-player__guest">{t('العب دون اسم (لا تُحتسب النتيجة)', 'Play without a nickname (scores don’t count)')}</ArcadeButton>
      </LeaguePlayerEntry>
    );
    return lobby ? <div className="lg-lobby">{entry}{lobby}</div> : entry;
  }
  const rows = status.levels && ARCADE_LEVELS.map((level) => ({ ...status.levels.find((item) => item.game === gameId && item.level === level.id), level }));
  // The level to play next is marked: the round left open, else the first level not tried yet.
  const next = rows && (rows.find((row) => row.openRound) ?? rows.find((row) => !row.best && row.attemptsLeft > 0));
  const left = rows && rows.reduce((sum, row) => sum + (row.attemptsLeft ?? 0), 0);
  return (
    <section className="lg-levels" aria-labelledby="lg-levels-title">
      <header className="lg-charge">
        <Mascot glow={false} className="lg-charge__robot" />
        <div className="lg-charge__who">
          <h2 id="lg-levels-title" className="lg-charge__name"><bdi>{player.player.nickname}</bdi></h2>
          {rows && <p>{t(`باقي لك ${left} من ${rows.length * ROUNDS} جولة في هذه اللعبة`, `${left} of ${rows.length * ROUNDS} rounds left in this game`)}</p>}
        </div>
        <p className="lg-charge__refill">{t('جولة جديدة لكل مستوى', 'A new round per level')} <strong>{t('كل يوم أحد', 'every Sunday')}</strong></p>
      </header>
      {status.problem && <Problem code={status.problem} onRetry={status.reload} />}
      {!rows && !status.problem && <p className="lg-wait" role="status">{t('جارٍ التحميل…', 'Loading…')}</p>}
      {rows && (
        <ul className="lg-levels__list">
          {rows.map((row) => {
            const { level, attemptsLeft = 0, best, openRound } = row;
            const name = t(level.name);
            const { picture, facts } = about(level.id);
            return (
              <li key={level.id} className="lg-level" data-next={row === next || undefined}>
                <span className="lg-level__art" aria-hidden="true">{picture}</span>
                <h3 className="lg-level__name">{name}{row === next && !openRound && <> <span className="lg-level__next">{t('التالي', 'Next')}</span></>}</h3>
                <p className="lg-level__facts">{facts}</p>
                <p className="lg-level__rounds">
                  <span className="lg-battery" aria-hidden="true">{Array.from({ length: ROUNDS }, (_, i) => <i key={i} data-on={i < attemptsLeft || undefined} />)}</span>
                  <span className="lg-level__left"><span className="sr-only">{t('الجولات المتبقية:', 'Rounds left:')} </span>{t(`${attemptsLeft} من ${ROUNDS}`, `${attemptsLeft} of ${ROUNDS}`)}</span>
                </p>
                <p className="lg-level__best">{best
                  ? <>{t('الأفضل', 'Best')}: <bdi dir="ltr">{best.points}<span className="lg-level__of"> / 1000</span></bdi> · <bdi>{formatDuration(best.playTimeMs)}</bdi></>
                  : t('لا نتيجة بعد', 'No result yet')}</p>
                {openRound && <p className="lg-level__open"><ArcadeIcon name="pause" size={16} /> {t('لديك جولة مفتوحة هنا', 'You have an open round here')}</p>}
                {attemptsLeft || openRound
                  ? <ArcadeButton to={leagueHref(gameId, level.id)} state={{ play: true }} variant="primary" icon="play" className="lg-level__play" label={t(`العب «${name}»`, `Play ${name}`)}>
                    {openRound && !STREAMED.includes(gameId) ? t('متابعة', 'Continue') : t('العب', 'Play')}
                  </ArcadeButton>
                  : <ArcadeButton to={`/arcade/${gameId}?mode=practice`} variant="secondary" icon="flask" className="lg-level__play" label={t(`لم تبقَ لك جولات في «${name}». تدرّب دون احتساب`, `No rounds left at ${name}. Practise, not scored`)}>{t('تدرّب', 'Practise')}</ArcadeButton>}
              </li>
            );
          })}
        </ul>
      )}
      <p className="lg-levels__note">{t('ما لا تلعبه يتجمّع حتى خمس جولات لكل مستوى، وكل جولة تبدأها تُحسب. نتيجتك تظهر في لوحة الصدارة فور انتهاء الجولة.', 'Unused rounds add up to five per level, and every round you start counts. Your result is on the leaderboard as soon as the round ends.')}</p>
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

// What the player had when the round began: the place on the game's board (null with none) and the card, each undefined or
// null when it could not be read. The result compares with it.
const readBefore = (gameId) => Promise.all([
  leagueBoard(gameId).then((board) => board.you?.place ?? null, () => undefined),
  leagueMe().catch(() => null),
]).then(([place, me]) => ({ place, me }));

function LeagueResultDialog({ open, response, problem, attemptsLeft, gameId, levelId, before, nickname, onAgain, onBack }) {
  const { t, language } = useLanguage();
  const [place, setPlace] = useState(null);
  const [cheer, setCheer] = useState(null); // { kind, text } when the round moved the player up
  const [badges, setBadges] = useState([]);
  const [sharing, setSharing] = useState(null); // 'busy' | 'failed'
  const primary = useRef(null);
  const league = response?.league ?? {};
  const completed = !problem && league.status === 'completed';
  // The player's place right now. One that cannot load is simply not shown.
  useEffect(() => {
    setPlace(null); setCheer(null); setBadges([]); setSharing(null);
    if (!open || !completed) return undefined;
    let active = true;
    Promise.all([before, readBefore(gameId)]).then(([then, now]) => {
      if (!active) return;
      setPlace(now.place ?? null);
      setCheer(celebrationFor(then?.place, now.place));
      setBadges(newBadges(then?.me, now.me));
    });
    return () => { active = false; };
  }, [open, completed, gameId, before]);
  const share = async () => {
    setSharing('busy');
    try {
      await shareResult({ language, icon: GAME_ICONS[gameId], nickname, game: t(findGame(gameId).name), level: t(ARCADE_LEVELS.find((item) => item.id === levelId).name), points: league.points, place });
      setSharing(null);
    } catch { setSharing('failed'); }
  };
  return (
    <ArcadeDialog open={open} onCancel={onBack} labelledBy="lg-result-title" initialFocus={primary} className="lg-result">
      <h2 id="lg-result-title" className="arc-dialog__title">
        {problem ? t('توقفت الجولة', 'The round stopped') : completed ? t('نتيجة الجولة', 'Round result') : t('انتهت الجولة', 'Round over')}
      </h2>
      {problem && <p>{t(problemText(problem))}</p>}
      <div role="status" className="lg-cheers">
        {cheer && <p className="lg-cheer" data-kind={cheer.kind}>{t(cheer.text)}</p>}
        {badges.map((badge) => <p key={badge.id} className="lg-cheer lg-cheer--badge"><BadgeMark badge={badge} /> {t('شارة جديدة', 'New badge')}: {t(badge.name)}</p>)}
      </div>
      {cheer && <div className="lg-confetti" aria-hidden="true">{Array.from({ length: 24 }, (_, i) => <i key={i} style={{ '--i': i }} />)}</div>}
      {!problem && completed && (
        <dl className="lg-result__figures">
          <div><dt>{t('النقاط', 'Points')}</dt><dd><bdi dir="ltr">{pointsText(league.points)}</bdi></dd></div>
          <div><dt>{t('زمن اللعب', 'Play time')}</dt><dd><bdi>{formatDuration(league.playTimeMs ?? 0)}</bdi></dd></div>
          {place !== null && <div><dt>{t('مركزك الآن', 'Your place now')}</dt><dd><bdi dir="ltr">#{place}</bdi></dd></div>}
        </dl>
      )}
      {!problem && !completed && <p>{t(reasonText(league.reason))}</p>}
      {attemptsLeft !== null && <p className="lg-result__left">{t(`الجولات المتبقية في هذا المستوى: ${attemptsLeft}`, `Rounds left at this level: ${attemptsLeft}`)}</p>}
      <div className="arc-dialog__actions">
        {attemptsLeft > 0 && <ArcadeButton ref={primary} variant="primary" icon="play" onClick={onAgain}>{t('جولة أخرى', 'Another round')}</ArcadeButton>}
        <ArcadeButton ref={attemptsLeft > 0 ? undefined : primary} variant="secondary" icon="back" iconClassName="arc-flip-rtl" onClick={onBack}>{t('المستويات', 'Levels')}</ArcadeButton>
        {completed && <ArcadeButton variant="secondary" onClick={share} disabled={sharing === 'busy'}>{t('شارك نتيجتك', 'Share your result')}</ArcadeButton>}
        {completed && <ArcadeButton to={`/arcade/league?game=${gameId}`} variant="quiet">{t('لوحة الصدارة', 'Leaderboard')}</ArcadeButton>}
      </div>
      {sharing === 'failed' && <p role="alert">{t('تعذّر إنشاء الصورة. حاول مرة أخرى.', 'The picture couldn’t be made. Try again.')}</p>}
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
  const location = useLocation();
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
  const [before, setBefore] = useState(null); // a promise of readBefore, from the round's start
  const streamed = STREAMED.includes(gameId);
  const row = status.levels?.find((item) => item.game === gameId && item.level === levelId) ?? null;
  const backToLevels = useCallback(() => navigate(`/arcade/${gameId}?mode=league`), [navigate, gameId]);

  const play = useCallback((opening) => {
    const next = createLeagueRound(opening);
    setBefore(readBefore(gameId)); setClient(next); setEnded(null); setResultOpen(false); setNotice(''); setRound((value) => value + 1); setPhase('playing');
  }, [gameId]);
  const start = async () => {
    setPhase('opening'); setProblem(null);
    try { play(await openLeagueRound(gameId, levelId)); } catch (error) { setProblem(error.code); setPhase('gate'); status.reload(); }
  };
  const resume = async () => {
    setPhase('opening'); setProblem(null);
    try { play(await viewLeagueRound(row.openRound)); } catch (error) { setProblem(error.code); setPhase('gate'); status.reload(); }
  };

  // Play on the game sheet starts the round at once. Asked once: the address forgets it, so a reload stops at the
  // gate and never spends a round by itself.
  const playNow = useRef(location.state?.play === true);
  useEffect(() => {
    if (!playNow.current || !row) return;
    playNow.current = false;
    navigate(location.pathname, { replace: true, state: null });
    if (row.openRound && !streamed) resume(); else start();
  }, [row]); // eslint-disable-line react-hooks/exhaustive-deps -- once, when the rounds left are known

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

  // A round under way warns before the page is closed or reloaded (it would count as one of their rounds).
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
          attemptsLeft={row ? row.attemptsLeft : null} gameId={gameId} levelId={levelId} before={before} nickname={player.player?.nickname ?? ''}
          onAgain={() => { setResultOpen(false); start(); }} onBack={backToLevels} />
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
                <div><dt>{t('الجولات المتبقية', 'Rounds left')}</dt><dd><bdi dir="ltr">{row.attemptsLeft} / 5</bdi></dd></div>
                <div><dt>{t('أفضل نتيجة', 'Best result')}</dt><dd>{row.best ? <><bdi dir="ltr">{pointsText(row.best.points)}</bdi> · <bdi>{formatDuration(row.best.playTimeMs)}</bdi></> : t('لا نتيجة بعد', 'No result yet')}</dd></div>
              </dl>
              <ul className="lg-gate__rules">
                <li>{t('كل جولة تبدأها تُحسب من جولاتك، حتى لو تركتها. وتأتيك جولة جديدة كل يوم أحد.', 'Every round you start is one of your rounds, even if you leave it. A new one comes every Sunday.')}</li>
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
