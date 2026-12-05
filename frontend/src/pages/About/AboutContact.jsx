import Icon from '../../components/Icon/Icon';
import { contact } from '../../data/site';
import { useLanguage } from '../../services/api/publicContentLanguage';

/*
  The About page's compact contact section: the official channels from data/site.js (the same
  records, links and labels the /contact page lists) as one panel of small links.
*/
export default function AboutContact() {
  const { t } = useLanguage();
  return (
    <section id="contact" className="container about-section about-contact" aria-labelledby="about-contact-title">
      <div className="about-contact__panel">
        <div className="about-contact__text">
          <h2 id="about-contact-title" className="t-h2">{t(contact.title)}</h2>
          <p>{t(contact.tagline)}</p>
        </div>
        <ul className="about-contact__channels">
          {contact.channels.map((channel) => {
            const external = !channel.href.startsWith('mailto:');
            return (
              <li key={channel.key}>
                <a className="about-contact__channel" href={channel.href}
                  {...(external && { target: '_blank', rel: 'noopener noreferrer' })}
                  aria-label={external ? `${t(channel.label)} — ${t('يفتح في نافذة جديدة', 'opens in a new tab')}` : undefined}>
                  <Icon name={channel.icon} size={20} />
                  <span className="about-contact__channel-text">
                    <span>{t(channel.label)}</span>
                    {channel.value && <span className="about-contact__value" dir="ltr">{channel.value}</span>}
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
