import { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import SectionHeading from '../../components/SectionHeading/SectionHeading';
import { useApiData } from '../../services/api/useApiData';
import { useContentLanguage, translated } from '../../services/api/publicContentLanguage';
import ApiState from '../../components/ApiState/ApiState';
import circuitPattern from '../Workshops/assets/circuit-pattern.svg';
import FaqAccordion from '../../components/FaqAccordion/FaqAccordion';
import AboutCircuit from './AboutCircuit';
import AboutTeam from './AboutTeam';
import AboutContact from './AboutContact';
import '../InfoPages.css';
import './About.css';
import { useSectionVisibility } from '../../services/api/SectionVisibility';

/*
  About — the site's central informational page, in this order: introduction (hero), the idea
  behind the forum (dashboard content) with the explore links (the Timeline page is opened from
  here; it has no top-level link), the team and structure at a glance,
  the FAQ, and a compact contact section. The last three are sections with ids (#team, #faq,
  #contact) so old addresses such as /faq can land on them.
*/
export default function About() {
  const rootRef = useRef(null);
  const { hash } = useLocation();
  const landed = useRef('');
  const { isPathVisible } = useSectionVisibility();
  const {data,loading,error,reload}=useApiData('about');
  const team=useApiData('team');
  const language=useContentLanguage();const ar=language==='ar';
  const text=key=>translated(data,key,language);
  /* A link to a section (/about#faq): land on it once the page is on screen, and again as the
     content above it (the introduction, the departments) finishes loading and pushes it down.
     Once both have loaded it is left alone, so a later background refresh never moves the page. */
  useEffect(() => {
    if (!hash) { landed.current = ''; return; }
    if (landed.current === hash) return;
    document.getElementById(hash.slice(1))?.scrollIntoView();
    if (!loading && !team.loading) landed.current = hash;
  }, [hash, loading, team.loading]);
  return (
    <div ref={rootRef} className="info-page about-page" lang={language} dir={ar?'rtl':'ltr'}>
      <AboutCircuit rootRef={rootRef} />
      <header className="info-page__hero">
        <img className="info-page__pattern" src={circuitPattern} alt="" />
        <div className="container">
          <SectionHeading as="h1" size="h1" overline="ABOUT ROBOTACTIC" title={text('title')||(ar?'من نحن':'About Us')} description={text('subtitle')} />
        </div>
      </header>
      <section className="container info-page__body" aria-label={ar?'من نحن':'About Us'}>
        <ApiState {...{loading,error}} onRetry={reload} empty={!loading&&!error&&!data?(ar?'محتوى من نحن قيد التحديث.':'About content is being updated.'):''}/>
        {!loading&&!error&&data&&<div className={`info-page__panel info-page__panel--idea ${data.image_url?'info-page__panel--image':''}`}>
          <div><h2 id="about-purpose">{ar?'فكرة الملتقى':'The idea behind the forum'}</h2><p className="info-page__copy">{text('body')}</p></div>
          {data.image_url&&<img className="info-page__photo" src={data.image_url} alt={text('image_alt')} loading="lazy" referrerPolicy="no-referrer"/>}
        </div>}<nav className="info-page__links" aria-label={ar?'استكشف الملتقى':'Explore the forum'}>
          {isPathVisible('/competitions') && <Link to="/competitions">{ar?'استكشف المسابقات':'Explore competitions'}</Link>}
          {isPathVisible('/workshops') && <Link to="/workshops">{ar?'اطّلع على الورش':'View workshops'}</Link>}
          {isPathVisible('/projects') && <Link to="/projects">{ar?'شاهد المشاريع':'View projects'}</Link>}
          {isPathVisible('/timeline') && <Link to="/timeline">{ar?'تابع الجدول الزمني':'View the timeline'}</Link>}
        </nav>
      </section>
      {isPathVisible('/team') && <AboutTeam data={team.data} />}
      <section id="faq" className="container about-section about-faq" aria-labelledby="faq-heading">
        <SectionHeading overline="FAQ" id="faq-heading" title={ar?'الأسئلة الشائعة':'Frequently asked questions'}
          description={ar?'إجابات مختصرة عن التسجيل وتكوين الفرق والمتطلبات التقنية والتدريب.':'Short answers about registration, team formation, technical requirements and training.'} />
        <FaqAccordion />
      </section>
      <AboutContact />
    </div>
  );
}
