import WebsiteCommitteeChart from '../../components/WebsiteCommittee/WebsiteCommitteeChart';
import { websiteCommittee } from '../../data/team';
import { useLanguage } from '../../services/api/publicContentLanguage';

/*
  The Team page's Website Committee block: its own heading and the committee chart, independent of
  the leadership trunk (TeamCircuit feeds only the department cards and does not reach this block).
  The same chart opens from the footer's «لجنة الموقع» button on every page.
*/
export default function WebsiteCommittee() {
  const { t } = useLanguage();
  return (
    <section id="website-committee" className="container team-section team-section--website" aria-labelledby="team-website-title">
      <div className="team-section__head">
        <h2 id="team-website-title" className="t-h2">{t(websiteCommittee.name)}</h2>
        <p className="t-body">{t(websiteCommittee.about)}</p>
      </div>
      <WebsiteCommitteeChart />
    </section>
  );
}
