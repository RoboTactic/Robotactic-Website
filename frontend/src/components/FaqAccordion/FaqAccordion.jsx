import { useEffect, useRef, useState } from 'react';
import { groupFaqs } from '../../data/faq';
import { useLanguage } from '../../services/api/publicContentLanguage';
import { focusTarget, toggleOpen } from './accordionRules';
import './FaqAccordion.css';

/*
  FaqAccordion — the site's questions (About page), in groups (data/faq.js), as a single-open accordion:
  every question starts closed, opening one closes the one that was open, and choosing the open one
  closes it. Each question is a real button inside its heading (aria-expanded / aria-controls);
  Up, Down, Home and End move between the questions. The answer's height and opacity are animated
  in CSS (FaqAccordion.css), and a closed answer is hidden from assistive technology.
*/
const groups = groupFaqs();
const PANEL_MS = 280; // the panel's height transition in FaqAccordion.css
const HEADER_CLEARANCE = 84; // the sticky header's height, plus a little air

export default function FaqAccordion() {
  const { t } = useLanguage();
  const [openId, setOpenId] = useState(null);
  const rootRef = useRef(null);

  /* Closing a long answer above the question just opened pulls that question up, sometimes under
     the header. When its own answer has finished opening (the heights have settled), bring it back
     into view, but only if it left, and never if the visitor has started scrolling themselves.
     The timer covers browsers that do not animate the height. */
  useEffect(() => {
    if (!openId) return undefined;
    const item = document.getElementById(`${openId}-item`);
    const panel = document.getElementById(`${openId}-panel`);
    if (!item || !panel) return undefined;
    let visitorScrolled = false;
    const onScrollIntent = () => { visitorScrolled = true; };
    const settle = () => {
      if (!visitorScrolled && item.getBoundingClientRect().top < HEADER_CLEARANCE) item.scrollIntoView({ block: 'start' });
    };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      settle();
      return undefined;
    }
    const onEnd = (event) => {
      if (event.target === panel && event.propertyName === 'grid-template-rows') settle();
    };
    panel.addEventListener('transitionend', onEnd);
    window.addEventListener('wheel', onScrollIntent, { passive: true });
    window.addEventListener('touchmove', onScrollIntent, { passive: true });
    const timer = setTimeout(settle, PANEL_MS + 120);
    return () => {
      panel.removeEventListener('transitionend', onEnd);
      window.removeEventListener('wheel', onScrollIntent);
      window.removeEventListener('touchmove', onScrollIntent);
      clearTimeout(timer);
    };
  }, [openId]);

  const onKeyDown = (event) => {
    const triggers = [...rootRef.current.querySelectorAll('.faq__trigger')];
    const next = focusTarget(event.key, triggers.indexOf(event.target), triggers.length);
    if (next < 0) return;
    event.preventDefault();
    triggers[next].focus();
  };

  return (
    <div className="faq" ref={rootRef} onKeyDown={onKeyDown}>
      {groups.map((group) => (
        <section className="faq__group" key={group.id}>
          <h3 className="faq__group-title">{t(group.title)}</h3>
          <div className="faq__list">
            {group.faqs.map((faq) => {
              const open = faq.id === openId;
              return (
                <div id={`${faq.id}-item`} className={`faq__item${open ? ' faq__item--open' : ''}`} key={faq.id}>
                  <h4 className="faq__question">
                    <button
                      type="button"
                      id={`${faq.id}-trigger`}
                      className="faq__trigger"
                      aria-expanded={open}
                      aria-controls={`${faq.id}-panel`}
                      onClick={() => setOpenId((current) => toggleOpen(current, faq.id))}
                    >
                      <span className="faq__question-text">{t(faq.question)}</span>
                      <span className="faq__icon" aria-hidden="true" />
                    </button>
                  </h4>
                  <div id={`${faq.id}-panel`} className="faq__panel" aria-labelledby={`${faq.id}-trigger`}>
                    <div className="faq__panel-inner">
                      <p className="faq__answer">{t(faq.answer)}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
