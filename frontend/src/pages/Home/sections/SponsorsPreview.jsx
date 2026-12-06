import SectionHeading from '../../../components/SectionHeading/SectionHeading';
import Button from '../../../components/Button/Button';
import { SPONSORS_INTRO } from '../../../data/sponsors';
import { useLanguage } from '../../../services/api/publicContentLanguage';

/*
  Home's entry to Sponsors & Success Partners (/sponsors), which has no top-level link. It carries
  the page's own introduction and a link to it; the organizations themselves are shown on the page,
  not repeated here. Home renders it only while the page is switched on from the dashboard.
*/
export default function SponsorsPreview() {
  const { t } = useLanguage();
  return (
    <section className="home-section home-sponsors" aria-labelledby="home-sponsors-title">
      <div className="container home-section__stack">
        <SectionHeading overline={SPONSORS_INTRO.overline} title={<span id="home-sponsors-title">{t(SPONSORS_INTRO.title)}</span>} description={t(SPONSORS_INTRO.lead)} />
        <Button to="/sponsors" variant="secondary" size="medium" className="home-section__action">{t(SPONSORS_INTRO.explore)}</Button>
      </div>
    </section>
  );
}
