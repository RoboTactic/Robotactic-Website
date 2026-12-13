import { useEffect, useRef } from 'react';
import Badge from '../../components/Badge/Badge';
import Mascot from '../../components/Mascot/Mascot';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import { CARD_ART_STATUS } from './pairsArt';

/*
  The mascot beside the board (below it on narrow screens; a one-line coach on short landscape
  screens), never over a tile. It reacts with an approved LED face (calm ^ ^, thinking ? ?, off)
  and, when motion is allowed, one small hop per match. Its speech line is visual; the game
  announces the same events in its own live region.
*/
export default function PairsCoach({ expression, message, reaction, reactionKey, reduceMotion, bestMoves, threeStarMoves }) {
  const { t } = useLanguage();
  const mascotRef = useRef(null);

  useEffect(() => {
    const element = mascotRef.current;
    if (!reaction || reduceMotion || !element?.animate) return undefined;
    const lift = reaction === 'won' ? '-10%' : '-5%';
    const animation = element.animate(
      [{ transform: 'translateY(0)' }, { transform: `translateY(${lift})` }, { transform: 'translateY(0)' }],
      { duration: reaction === 'won' ? 560 : 380, easing: 'cubic-bezier(.22, 1, .36, 1)' },
    );
    return () => animation.cancel();
  }, [reaction, reactionKey, reduceMotion]);

  return (
    <aside className="pairs-coach" data-reaction={reaction ?? undefined} aria-label={t('مرشد اللعبة', 'Game guide')}>
      <div className="pairs-coach__mascot" ref={mascotRef}>
        <Mascot expression={expression} />
      </div>
      <div className="pairs-coach__talk">
        <p className="pairs-coach__bubble" aria-hidden="true">{message}</p>
        <dl className="pairs-coach__targets">
          <div><dt>{t('أفضل نتيجة', 'Best')}</dt><dd>{bestMoves ?? '—'}</dd></div>
          <div><dt>{t('3 نجوم عند', '3 stars at')}</dt><dd><bdi>≤ {threeStarMoves}</bdi></dd></div>
        </dl>
        {CARD_ART_STATUS !== 'final' && (
          <Badge tone="dev" icon="flask" className="pairs-coach__art-note">{t('رسوم البطاقات: إطارات أسلوبية، والبطاقات الخاصة مؤقتة · ليست نهائية', 'Tile art: style frames, special tiles are placeholders · not final')}</Badge>
        )}
      </div>
    </aside>
  );
}
