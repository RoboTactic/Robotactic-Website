import { useEffect, useLayoutEffect } from 'react';

/*
  Motion helpers for the recognition page. No animation library: the motion itself is CSS
  (RecognitionView.css); these only tell the CSS when an element has come into view.
  With reduced motion, or without IntersectionObserver, nothing is armed and everything is simply
  visible, so content never waits on an animation.
*/
export const motionAllowed = () => typeof window !== 'undefined' && 'IntersectionObserver' in window
  && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/*
  Reveal the container's items as they scroll into view. The container gets data-reveal="armed"
  before the first paint (so items start hidden without a flash); each item gets data-in when it
  enters, with --order counting the items that entered together, which CSS uses to stagger them.
  `count` is the number of items: when it changes, new items are picked up.
*/
export function useStaggeredReveal(ref, selector, count) {
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || !motionAllowed()) return undefined;
    root.dataset.reveal = 'armed';
    const observer = new IntersectionObserver((entries) => {
      entries.filter((entry) => entry.isIntersecting)
        .sort((a, b) => (a.target.compareDocumentPosition(b.target) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
        .forEach((entry, order) => {
          entry.target.style.setProperty('--order', order);
          entry.target.dataset.in = '';
          observer.unobserve(entry.target);
        });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.12 });
    root.querySelectorAll(selector).forEach((item) => { if (!('in' in item.dataset)) observer.observe(item); });
    return () => { observer.disconnect(); delete root.dataset.reveal; };
  }, [ref, selector, count]);
}

// Marks the element with data-offscreen while it is out of view, so its looping animations can pause.
// `present` says whether the element is rendered at all, for sections that can appear later.
export function usePauseOffscreen(ref, present = true) {
  useEffect(() => {
    const element = ref.current;
    if (!element || !motionAllowed()) return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) delete element.dataset.offscreen; else element.dataset.offscreen = '';
    });
    observer.observe(element);
    return () => { observer.disconnect(); delete element.dataset.offscreen; };
  }, [ref, present]);
}
