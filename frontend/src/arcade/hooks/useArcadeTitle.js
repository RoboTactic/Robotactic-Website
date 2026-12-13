import { useEffect } from 'react';
import { useLanguage } from '../../services/api/publicContentLanguage';

/* Browser title for an Arcade screen, [ar, en], following the page language (App.jsx titles the other public pages). */
export function useArcadeTitle(title) {
  const { t, language } = useLanguage();
  const text = t(title);
  useEffect(() => { document.title = text; }, [text, language]);
}
