import { useEffect, useLayoutEffect, useRef } from 'react';
import { Navigate, Routes, Route, useLocation } from 'react-router-dom';
import Navbar from './components/Navbar/Navbar';
import Footer from './components/Footer/Footer';
import HiddenProtocolHost from './components/HiddenProtocol/HiddenProtocolHost';
import { HIDDEN_PROTOCOL_HASH, HIDDEN_PROTOCOL_PATH } from './components/HiddenProtocol/hiddenProtocolLink';
import Home from './pages/Home/Home';
import About from './pages/About/About';
import Contact from './pages/Contact/Contact';
import Competitions from './pages/Competitions/Competitions';
import Workshops from './pages/Workshops/Workshops';
import Projects from './pages/Projects/Projects';
import Team from './pages/Team/Team';
import Timeline from './pages/Timeline/Timeline';
import Sponsors from './pages/Sponsors/Sponsors';
import Recognition from './pages/Recognition/Recognition';
import Dashboard from './pages/Dashboard/Dashboard';
import NotFound from './pages/NotFound/NotFound';
import ArcadeRoute from './arcade/ArcadeRoute';
import { useLanguage } from './services/api/publicContentLanguage';
import { PublicSectionState, useSectionVisibility } from './services/api/SectionVisibility';
import VisitorTracker from './services/api/VisitorTracker';

/* Browser titles for the public routes; the 404 page sets its own, and the Dashboard is left alone. */
const pageTitles = {
  '/contact': ['تواصل معنا | RoboTactic', 'Contact Us | RoboTactic'],
  '/': ['RoboTactic 2027 — ابتكار يقوده التفكير', 'RoboTactic 2027 — Innovation driven by ideas'],
  '/about': ['من نحن | RoboTactic', 'About Us | RoboTactic'],
  '/competitions': ['المسابقات | RoboTactic', 'Competitions | RoboTactic'],
  '/workshops': ['ورش العمل | RoboTactic', 'Workshops | RoboTactic'],
  '/projects': ['معرض المشاريع | RoboTactic', 'Project Showroom | RoboTactic'],
  '/team': ['الفريق | RoboTactic', 'Team | RoboTactic'],
  '/timeline': ['الجدول الزمني | RoboTactic', 'Timeline | RoboTactic'],
  '/sponsors': ['الرعاة وشركاء النجاح | RoboTactic', 'Sponsors & Partners | RoboTactic'],
};
const metaDescription = ['RoboTactic 2027 — ابتكار يقوده التفكير', 'RoboTactic 2027 — Innovation driven by ideas'];

// Start each page at the top when navigating between routes. A link to a section of a page
// (e.g. /about#faq) lands on that section instead.
function ScrollToTop() {
  const { pathname, hash } = useLocation();
  const previousPath = useRef(null);
  useEffect(() => {
    const target = hash ? document.getElementById(hash.slice(1)) : null;
    if (target) target.scrollIntoView();
    else if (previousPath.current !== pathname) window.scrollTo(0, 0);
    previousPath.current = pathname;
  }, [pathname, hash]);
  return null;
}

function PublicPage({ children }) {
  const { pathname } = useLocation();
  const { isPathVisible } = useSectionVisibility();
  return <PublicSectionState>{isPathVisible(pathname) ? children : <NotFound />}</PublicSectionState>;
}

export default function App() {
  const { pathname, hash } = useLocation();
  const isDashboard = pathname.toLowerCase().startsWith('/dashboard');
  const gameOpen = hash === HIDDEN_PROTOCOL_HASH && !isDashboard; // the hidden game names the tab while it is open
  const { isPathVisible } = useSectionVisibility();
  // Share the approved Refined Dark surface tokens with the dashboard; its
  // compact forms and navigation retain their own layout.
  useLayoutEffect(() => {
    document.documentElement.classList.add('rt-refined');
    // Public-only language styling (English typeface); the Dashboard has its own.
    document.documentElement.classList.toggle('rt-public', !isDashboard);
  }, [isDashboard]);
  const { language, t } = useLanguage();
  useEffect(() => {
    if (isDashboard || gameOpen || !isPathVisible(pathname)) return;
    const title = pageTitles[pathname.replace(/\/+$/, '') || '/'];
    if (title) document.title = t(title);
    document.querySelector('meta[name="description"]')?.setAttribute('content', t(metaDescription));
  }, [isDashboard, gameOpen, pathname, language, isPathVisible]);
  return (
    <>
      <ScrollToTop />
      <VisitorTracker />
      {!isDashboard && <Navbar />}
      <main>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/contact" element={<Contact />} />
          {/* The FAQ is a section of the About page; the old address keeps working. */}
          <Route path="/faq" element={<Navigate to="/about#faq" replace />} />
          <Route path="/about" element={<PublicPage><About /></PublicPage>} />
          <Route path="/competitions" element={<PublicPage><Competitions /></PublicPage>} />
          <Route path="/workshops" element={<PublicPage><Workshops /></PublicPage>} />
          <Route path="/projects" element={<PublicPage><Projects /></PublicPage>} />
          <Route path="/team" element={<PublicPage><Team /></PublicPage>} />
          <Route path="/timeline" element={<PublicPage><Timeline /></PublicPage>} />
          {/* Hidden (404) until a Super Admin turns the page on from the dashboard. */}
          <Route path="/sponsors" element={<PublicPage><Sponsors /></PublicPage>} />
          {/* Stars of the Month: published periods only; an archived period has its own address. */}
          <Route path="/recognition" element={<Recognition />} />
          <Route path="/recognition/:slug" element={<Recognition />} />
          {/* The hidden game opens over a page; its own address opens it over the home page. */}
          <Route path={HIDDEN_PROTOCOL_PATH} element={<Navigate to={{ pathname: '/', hash: HIDDEN_PROTOCOL_HASH }} replace />} />
          {/* RoboTactic Arcade: lazy-loaded, titles its own screens. */}
          <Route path="/arcade/*" element={<ArcadeRoute />} />
          <Route caseSensitive path="/dashboard/*" element={<Dashboard />} />
          {/* Unknown public URLs only; /dashboard/* is matched above and keeps its own auth/access states. */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      {!isDashboard && <Footer />}
      <HiddenProtocolHost />
    </>
  );
}
