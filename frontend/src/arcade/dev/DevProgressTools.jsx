import ArcadeButton from '../components/ArcadeButton/ArcadeButton';
import ArcadeIcon from '../components/ArcadeIcon/ArcadeIcon';
import { useArcade } from '../state/useArcade';
import { useLanguage } from '../../services/api/publicContentLanguage';
import { isArcadeDevToolsEnabled } from './devTools';

/*
  DEVELOPER TEST TOOL. Loaded only on the local dev server with VITE_ARCADE_DEVTOOLS=true
  (see devTools.js); never in a production build and never on a normal dev-server visit.
  Not gameplay: it records a level result through the real store action, so unlocking, stars and
  saving can be checked on games whose mechanics are not built yet.
*/
const RESULTS = [1, 2, 3];
const resultLabel = (stars, t) => t(
  stars === 1 ? 'نجمة واحدة' : stars === 2 ? 'نجمتان' : `${stars} نجوم`,
  stars === 1 ? '1 star' : `${stars} stars`,
);

export default function DevProgressTools({ game, levels }) {
  const { t } = useLanguage();
  const { actions } = useArcade();
  if (!isArcadeDevToolsEnabled(import.meta.env)) return null; // second guard, in case it is ever imported elsewhere
  return (
    <section className="arc-devtools" aria-labelledby="arc-devtools-title">
      <h2 id="arc-devtools-title" className="arc-devtools__title">
        <ArcadeIcon name="flask" size={18} />
        {t('أداة اختبار للمطوّرين (ليست لعبًا)', 'Developer test tool (not gameplay)')}
      </h2>
      <p className="arc-devtools__text">
        {t('تظهر فقط في خادم التطوير المحلي عند تشغيل وضع المطوّرين صراحةً. تسجّل نتيجة مستوى مباشرة لاختبار فتح المستويات والحفظ، وتبقى أفضل نتيجة. للبدء من جديد استخدم «إعادة ضبط التقدّم» في الإعدادات.',
          'Shown only on the local dev server with developer mode switched on. It records a level result directly to test unlocking and saving; the best result is kept. To start again, use Reset progress in Settings.')}
      </p>
      <ul className="arc-devtools__list">
        {levels.map((level) => (
          <li key={level.id} className="arc-devtools__row">
            <span className="arc-devtools__level">{t(level.name)}{!level.unlocked && ` · ${t('مقفل', 'locked')}`}</span>
            <div className="arc-devtools__buttons" role="group" aria-label={`${t('سجّل نتيجة', 'Record a result')}: ${t(level.name)}`}>
              {RESULTS.map((stars) => (
                <ArcadeButton key={stars} variant="quiet" disabled={!level.unlocked}
                  aria-pressed={level.stars === stars}
                  onClick={() => actions.recordLevelResult(game.id, level.id, { stars })}>
                  {resultLabel(stars, t)}
                </ArcadeButton>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
