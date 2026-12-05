import { useId } from 'react';
import { peopleCount, websiteCommittee } from '../../data/team';
import { useLanguage } from '../../services/api/publicContentLanguage';
import './WebsiteCommitteeChart.css';

/*
  WebsiteCommitteeChart — the Website Committee as a small organizational chart (data/team.js):
    General Manager (one centred card, named by that title)
      → one line that branches to the two committee co-leads, side by side at one level
        → a connector from each lead that meets on a shared junction and enters one members group.
  The two leads are equal: same title, same card, same row on every screen size, so neither is ever
  shown under the other. Used by the Team page's Website Committee block and by the footer's dialog.
  Connectors are CSS (WebsiteCommitteeChart.css), decorative. `bare` drops the outer frame.
*/
export default function WebsiteCommitteeChart({ headingLevel = 3, bare = false }) {
  const { en, t } = useLanguage();
  const membersId = useId();
  const other = en ? 'ar' : 'en';
  const alt = (pair) => (en ? pair[0] : pair[1]);
  const Heading = `h${headingLevel}`;
  const { manager, leaders, leadersTitle, membersTitle, members } = websiteCommittee;

  return (
    <div className={`committee-chart${bare ? ' committee-chart--bare' : ''}`}>
      <div className="committee-chart__manager">
        <p className="committee-chart__role">{t(manager.role)}</p>
        <Heading className="committee-chart__lead-name">{t(manager.name)}</Heading>
      </div>

      {/* One stem from the General Manager, a junction, one branch to each lead's port. */}
      <div className="committee-chart__fork" aria-hidden="true"><i /><b /><b /></div>

      <ul className="committee-chart__leaders" aria-label={t(leadersTitle)}>
        {leaders.map((leader) => (
          <li key={leader.name[1]} className="committee-chart__lead">
            <p className="committee-chart__role">{t(leader.role)}</p>
            <Heading className="committee-chart__lead-name">{t(leader.name)}</Heading>
          </li>
        ))}
      </ul>

      <div className="committee-chart__join" aria-hidden="true"><i /></div>

      <section className="committee-chart__group" aria-labelledby={membersId}>
        <div className="committee-chart__group-head">
          <Heading id={membersId} className="committee-chart__group-title">{t(membersTitle)}</Heading>
          <span className="committee-chart__count">{t(peopleCount(members.length))}</span>
        </div>
        <ul className="committee-chart__list">
          {members.map((member) => (
            <li key={member[1]} className="committee-chart__member">
              <span className="committee-chart__member-name">{t(member)}</span>
              <span className="committee-chart__member-alt" lang={other}>{alt(member)}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
