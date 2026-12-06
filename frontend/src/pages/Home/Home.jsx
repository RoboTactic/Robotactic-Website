import HeroSection from './sections/HeroSection';
import AboutSection from './sections/AboutSection';
import CountdownSection from './sections/CountdownSection';
import CompetitionsPreview from './sections/CompetitionsPreview';
import WorkshopsPreview from './sections/WorkshopsPreview';
import LiveNowSection from './sections/LiveNowSection';
import SponsorsPreview from './sections/SponsorsPreview';
import CtaSection from './sections/CtaSection';
import HomeCircuit from './HomeCircuit';
import { useRef } from 'react';
import './Home.css';
import { useSectionVisibility } from '../../services/api/SectionVisibility';
import ApiState from '../../components/ApiState/ApiState';
import LoadingScreen from '../../components/LoadingScreen/LoadingScreen';

/* Home — section order follows the approved Figma Home:
   Hero → About → Countdown → Competitions → Workshops → Live Now → CTA
   (Navbar and Footer come from the app shell). Sponsors & Success Partners sits before the CTA
   while its page is switched on; it is the page's entry, since it has no top-level link. */
export default function Home() {
  const rootRef = useRef(null);
  const { isVisible, loading, error, reload } = useSectionVisibility();
  return (
    <div className="home" ref={rootRef}>
      <HomeCircuit rootRef={rootRef} />
      <HeroSection />
      {loading && <LoadingScreen compact />}
      {error && <div className="container"><ApiState error={error} onRetry={() => reload({ force: true })} /></div>}
      {isVisible('about') && <AboutSection />}
      <CountdownSection />
      {isVisible('competitions') && <CompetitionsPreview />}
      {isVisible('workshops') && <WorkshopsPreview />}
      {isVisible('timeline') && <LiveNowSection />}
      {isVisible('sponsors') && <SponsorsPreview />}
      {isVisible('competitions') && <CtaSection />}
      <div className="home__end" aria-hidden="true" />
    </div>
  );
}
