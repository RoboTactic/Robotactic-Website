import { useState } from 'react';
import Icon from '../Icon/Icon';
import HiddenProtocolEntry from '../HiddenProtocol/HiddenProtocolEntry';
import WebsiteCommitteeDialog from '../WebsiteCommittee/WebsiteCommitteeDialog';
import { brand, contact } from '../../data/site';
import { websiteCommittee } from '../../data/team';
import { useLanguage } from '../../services/api/publicContentLanguage';
import './Footer.css';

/*
  Footer: a compact "Get in Touch" row of icon links, the Website Committee button, which opens the
  committee chart in a dialog, and the copyright. (The FAQ and the full contact section are on the
  About page.)
*/
/* Quick access to the official channels: the same records (and links) the About and /contact pages
   list, shown here as compact icon links. */
const QUICK_CHANNELS = ['email', 'linkedin', 'x', 'whatsapp', 'telegram'];
const quickChannels = QUICK_CHANNELS.map((key) => contact.channels.find((channel) => channel.key === key)).filter(Boolean);

export default function Footer() {
  const [committeeOpen, setCommitteeOpen] = useState(false);
  const { t } = useLanguage();
  return (
    <footer className="footer">
      <div className="container footer__inner">
        <section className="footer__touch" aria-labelledby="footer-touch-title">
          <h2 id="footer-touch-title" className="footer__touch-title">{t('تواصل معنا', 'Get in Touch')}</h2>
          <ul className="footer__channels">
            {quickChannels.map((channel) => {
              const external = !channel.href.startsWith('mailto:');
              const label = external
                ? `${t(channel.label)} — ${t('يفتح في نافذة جديدة', 'opens in a new tab')}`
                : `${t(channel.label)}: ${channel.value}`;
              return (
                <li key={channel.key}>
                  <a className="footer__channel" href={channel.href} aria-label={label}
                    {...(external && { target: '_blank', rel: 'noopener noreferrer' })}>
                    <Icon name={channel.icon} size={20} />
                  </a>
                </li>
              );
            })}
          </ul>
        </section>
        {/* Opens the Website Committee chart (the same one shown on the Team page). */}
        <button
          type="button"
          className="footer__committee"
          aria-haspopup="dialog"
          aria-controls="website-committee-dialog"
          onClick={() => setCommitteeOpen(true)}
        >
          <Icon name="chip" size={18} />
          <span>{t(websiteCommittee.name)}</span>
        </button>
        <p className="footer__copyright t-label" lang="en">{brand.copyright}</p>
        {/* The way in to the hidden game (ROBOTACTIC // HIDDEN PROTOCOL). */}
        <HiddenProtocolEntry />
      </div>
      <WebsiteCommitteeDialog open={committeeOpen} onClose={() => setCommitteeOpen(false)} />
    </footer>
  );
}
