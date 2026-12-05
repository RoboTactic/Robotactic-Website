import { Link } from 'react-router-dom';
import Icon from '../../components/Icon/Icon';
import SectionHeading from '../../components/SectionHeading/SectionHeading';
import { contact } from '../../data/site';
import { useLanguage } from '../../services/api/publicContentLanguage';
import { useSectionVisibility } from '../../services/api/SectionVisibility';
import circuitPattern from '../Workshops/assets/circuit-pattern.svg';
import './Contact.css';

/*
  Contact — the official channels as cards, beside a short introduction. The FAQ is not here: it
  lives on the About page (/about#faq), and one quiet line points to it while that page is on.
*/
export default function Contact() {
  const { language, dir, t } = useLanguage();
  const { isPathVisible } = useSectionVisibility();

  return (
    <div className="contact-page" lang={language} dir={dir}>
      <header className="contact-page__hero">
        <img className="contact-page__pattern" src={circuitPattern} alt="" />
        <div className="container">
          <SectionHeading as="h1" size="h1" overline="CONTACT"
            title={t(contact.title)}
            description={t(contact.tagline)} />
        </div>
      </header>

      <section className="container contact-page__body" aria-labelledby="contact-heading">
        <div className="contact-page__contact">
          <h2 id="contact-heading" className="t-h2">{t(contact.channelsTitle)}</h2>
          {contact.intro.map(paragraph => <p className="contact-page__intro" key={paragraph[1]}>{t(paragraph)}</p>)}
          {isPathVisible('/about') && (
            <p className="contact-page__note">
              {t('تبحث عن إجابة سريعة؟ ', 'Looking for a quick answer? ')}
              <Link to="/about#faq">{t('الأسئلة الشائعة في صفحة «من نحن»', 'See the FAQ on the About Us page')}</Link>
            </p>
          )}
        </div>
        <ul className="contact-page__channels">
          {contact.channels.map(channel => {
            const external = !channel.href.startsWith('mailto:');
            return (
              <li key={channel.key}>
                <a className="contact-page__channel" href={channel.href}
                  {...(external && { target: '_blank', rel: 'noopener noreferrer' })}
                  aria-label={external ? `${t(channel.label)} — ${t('يفتح في نافذة جديدة', 'opens in a new tab')}` : undefined}>
                  <span className="contact-page__channel-icon"><Icon name={channel.icon} size={22} /></span>
                  <span className="contact-page__channel-text">
                    <span>{t(channel.label)}</span>
                    {channel.value && <span className="contact-page__email" dir="ltr">{channel.value}</span>}
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
