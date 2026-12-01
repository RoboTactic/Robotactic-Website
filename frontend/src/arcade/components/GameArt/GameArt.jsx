import Badge from '../Badge/Badge';
import { GAME_ART } from '../../assets/artwork';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import './GameArt.css';

/* A game's artwork. Anything that is not final production art carries a visible label. */
export default function GameArt({ gameId, className = '' }) {
  const { t } = useLanguage();
  const art = GAME_ART[gameId];
  if (!art) return null;
  return (
    <figure className={`arc-art ${className}`.trim()}>
      <img src={art.src} width={art.width} height={art.height} alt="" decoding="async" />
      {/* Under the image, not over it, so the label never hides part of the artwork. */}
      {art.status !== 'final' && (
        <figcaption className="arc-art__label">
          <Badge tone="dev" icon="flask">{t('إطار أسلوبي · ليس العمل الفني النهائي', 'Style frame · not the final artwork')}</Badge>
        </figcaption>
      )}
    </figure>
  );
}
