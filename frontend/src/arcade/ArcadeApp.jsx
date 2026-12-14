import { Suspense, lazy, useCallback, useMemo, useRef, useState } from 'react';
import { Outlet, Route, Routes, useLocation } from 'react-router-dom';
import ArcadeBar from './components/ArcadeBar/ArcadeBar';
import PersistenceNotice from './components/PersistenceNotice/PersistenceNotice';
import SettingsDialog from './components/SettingsDialog/SettingsDialog';
import ArcadeHub from './pages/ArcadeHub/ArcadeHub';
import GamePreview from './pages/GamePreview/GamePreview';
import { PairsLevelRoute, PairsSheet } from './games/pairs/PairsScreens';
import { FaceLabLevelRoute, FaceLabSheet } from './games/facelab/FaceLabScreens';
import { FactoryLevelRoute, FactorySheet } from './games/factory/FactoryScreens';
import { CircuitLevelRoute, CircuitSheet } from './games/circuit/CircuitScreens';
import { RecallLevelRoute, RecallSheet } from './games/recall/RecallScreens';
import { SnakeLevelRoute, SnakeSheet } from './games/snake/SnakeScreens';
import PairsGame from './games/pairs/PairsGame';
import FaceLabGame from './games/facelab/FaceLabGame';
import FactoryGame from './games/factory/FactoryGame';
import CircuitGame from './games/circuit/CircuitGame';
import RecallGame from './games/recall/RecallGame';
import SnakeGame from './games/snake/SnakeGame';
import { LeagueLevelRoute } from './league/LeagueScreens';
import LeagueBoards from './league/LeagueBoards';
import PreviewNotice from './components/PreviewNotice/PreviewNotice';
import { useLeagueAvailable } from './league/useLeagueAvailable';
import { useSectionVisibility } from '../services/api/SectionVisibility';
import { useNoIndex } from '../services/api/FeatureVisibility';
import { arcadeMapNoIndex } from '../data/arcadeMap';
import NotFound from '../pages/NotFound/NotFound';
import { ARCADE_GAMES, ARCADE_LEVELS, findGame } from './data/games';
import { ArcadeShellContext } from './hooks/useGameHooks';
import { useReducedMotion } from './state/useArcade';
import { useLanguage } from '../services/api/publicContentLanguage';
import './styles/arcade.css';
import './games/pairs/pairs.css';
import './games/facelab/facelab.css';
import './games/factory/factory.css';
import './games/circuit/circuit.css';
import './games/recall/recall.css';
import './games/snake/snake.css';

/*
  RoboTactic Arcade (lazy-loaded by ArcadeRoute for /arcade/*).
    /arcade                       Hub
    /arcade/league                League leaderboards: the Top 10 of each game, per level and over all levels
    /arcade/robo-pairs            Robo Pairs game sheet (how to play, levels)
    /arcade/robo-pairs/:level     a round of Robo Pairs (trainee | engineer | expert | master | legend)
    /arcade/face-lab              Face Lab game sheet
    /arcade/face-lab/:level       a round of Face Lab
    /arcade/robo-factory          Robo Factory game sheet
    /arcade/robo-factory/:level   a shift of Robo Factory
    /arcade/circuit-rush          Circuit Rush game sheet
    /arcade/circuit-rush/:level   a board of Circuit Rush
    /arcade/robo-recall           Robo Recall game sheet
    /arcade/robo-recall/:level    a challenge of Robo Recall
    /arcade/robo-snake            Robo Snake game sheet
    /arcade/robo-snake/:level     a round of Robo Snake
    /arcade/<game>?mode=league    the game sheet in League mode (the player, rounds left, bests)
    /arcade/<game>/:level/league  a competitive League round of that game (league/LeagueScreens.jsx)
    /arcade/:gameId               a game still in development (none now): a development placeholder
    anything else                 the site's 404 page
  The site Navbar stays around the Arcade; the Footer is hidden during a round (see PairsGame).
*/
const PLAYABLE_SHEETS = { 'robo-pairs': PairsSheet, 'face-lab': FaceLabSheet, 'robo-factory': FactorySheet, 'circuit-rush': CircuitSheet, 'robo-recall': RecallSheet, 'robo-snake': SnakeSheet };
const LEAGUE_GAMES = { 'robo-pairs': PairsGame, 'face-lab': FaceLabGame, 'robo-factory': FactoryGame, 'circuit-rush': CircuitGame, 'robo-recall': RecallGame, 'robo-snake': SnakeGame };
const LEVEL_ROUTES = { 'robo-pairs': PairsLevelRoute, 'face-lab': FaceLabLevelRoute, 'robo-factory': FactoryLevelRoute, 'circuit-rush': CircuitLevelRoute, 'robo-recall': RecallLevelRoute, 'robo-snake': SnakeLevelRoute };
// Competition leaderboard PROTOTYPE (mock data, design review only): /arcade/league-preview on the dev
// server only. In production builds import.meta.env.DEV is false, so the route and its module are left out.
const LeaguePreview = import.meta.env.DEV ? lazy(() => import('./prototypes/league/LeaguePreview')) : null;
// Competitive League player-journey PROTOTYPE (UX for approval, sample data): /arcade/league-journey, dev server only.
const LeagueJourney = import.meta.env.DEV ? lazy(() => import('./prototypes/league/journey/LeagueJourney')) : null;

function ArcadeLayout() {
  const { language, dir, t } = useLanguage();
  const reduceMotion = useReducedMotion();
  const { pathname } = useLocation();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsButtonRef = useRef(null);
  const returnFocusRef = useRef(null);

  const [gameId, levelId] = pathname.replace(/^\/arcade\/?/, '').replace(/\/+$/, '').split('/');
  const game = findGame(gameId);
  const level = game ? ARCADE_LEVELS.find((item) => item.id === levelId) : null;
  const playing = Boolean(game && level); // a round fills the screen: the game has its own bar
  const hub = { label: t('ألعاب روبوتاكتيك', 'RoboTactic Arcade'), to: '/arcade' };
  const crumbs = game ? [hub, { label: t(game.name) }] : [];

  // Settings can be opened from the Arcade bar or from a game's pause dialog; focus goes back
  // to whichever control opened it.
  const openSettings = useCallback((opener) => {
    returnFocusRef.current = opener ?? null;
    setSettingsOpen(true);
  }, []);
  const closeSettings = useCallback(() => {
    setSettingsOpen(false);
    const target = returnFocusRef.current?.isConnected ? returnFocusRef.current : settingsButtonRef.current;
    target?.focus();
  }, []);
  const shell = useMemo(() => ({ settingsOpen, openSettings }), [settingsOpen, openSettings]);

  return (
    <ArcadeShellContext.Provider value={shell}>
      <div className="arcade" lang={language} dir={dir} data-motion={reduceMotion ? 'reduce' : 'full'} data-screen={playing ? 'play' : 'page'} data-hub={game ? undefined : 'true'}>
        {/* The Hub has no bar: its World Map fills the page and carries sound and settings over the world. */}
        {game && !playing && <ArcadeBar ref={settingsButtonRef} crumbs={crumbs} onOpenSettings={(event) => openSettings(event?.currentTarget)} />}
        <div className="container arcade__notices"><PersistenceNotice />{game && !playing && <PreviewNotice feature={game.id} />}</div>
        {/* During a round the notice is not shown (it never covers play), but the page stays noindex. */}
        {game && playing && <PreviewNotice feature={game.id} showNotice={false} />}
        <Outlet />
        <SettingsDialog open={settingsOpen} onClose={closeSettings} />
      </div>
    </ArcadeShellContext.Provider>
  );
}

// League screens only while the League is shown (G.2 decision 4): otherwise the address is "not found", like any
// unknown page. Nothing is shown while the check is pending.
function LeagueGate({ children }) {
  const available = useLeagueAvailable();
  if (available === null) return null;
  return available ? children : <NotFound />;
}

// The Arcade map always opens by its direct link (product owner, 14 December 2026). The Games section (Dashboard →
// Game visibility) controls only whether the website shows its entry points (the Games link, buttons to /arcade);
// while it is hidden the map asks search engines not to index it. Discovery only, never access control.
function ArcadeMapPage({ children }) {
  const { loading, data } = useSectionVisibility();
  useNoIndex(arcadeMapNoIndex({ loading, data }));
  return children;
}

export default function ArcadeApp() {
  return (
    <Routes>
      <Route element={<ArcadeLayout />}>
        <Route index element={<ArcadeMapPage><ArcadeHub /></ArcadeMapPage>} />
        <Route path="league" element={<LeagueGate><LeagueBoards /></LeagueGate>} />
        {ARCADE_GAMES.map((game) => {
          const Sheet = PLAYABLE_SHEETS[game.id];
          return <Route key={game.id} path={game.id} element={Sheet ? <Sheet /> : <GamePreview game={game} />} />;
        })}
        {Object.entries(LEVEL_ROUTES).flatMap(([gameId, LevelRoute]) => ARCADE_LEVELS.map((level) => (
          <Route key={`${gameId}-${level.id}`} path={`${gameId}/${level.id}`} element={<LevelRoute levelId={level.id} />} />
        )))}
        {Object.entries(LEAGUE_GAMES).flatMap(([gameId, Game]) => ARCADE_LEVELS.map((level) => (
          <Route key={`${gameId}-${level.id}-league`} path={`${gameId}/${level.id}/league`} element={<LeagueGate><LeagueLevelRoute gameId={gameId} levelId={level.id} Game={Game} /></LeagueGate>} />
        )))}
        {LeaguePreview && <Route path="league-preview" element={<Suspense fallback={null}><LeaguePreview /></Suspense>} />}
        {LeagueJourney && <Route path="league-journey" element={<Suspense fallback={null}><LeagueJourney /></Suspense>} />}
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
