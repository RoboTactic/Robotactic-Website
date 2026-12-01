import { FaceLabRobot } from './FaceLabArt';
import { FACELAB_PARTS } from './rules';
import { formatDuration } from '../../services/stopwatch';
import { useLanguage } from '../../../services/api/publicContentLanguage';

/*
  The lab notebook: a neutral record of the player's own experiments, newest first.
  Each entry has the experiment number, the exact robot submitted (picture and words), the total
  score the scanner gave, whether it went up, down or stayed the same since the experiment before,
  which parts the player changed, and the clock time of the check. It draws no conclusions: it
  never says which part is right or wrong, on any level.
*/
export default function CheckHistory({ checks, partCount }) {
  const { t } = useLanguage();
  if (!checks.length) {
    return <p className="fl-history__empty">{t('لا توجد تجارب بعد. كل فحص يُسجَّل هنا مع نتيجته.', 'No experiments yet. Each check is recorded here with its score.')}</p>;
  }
  const items = checks.map((check, index) => {
    const previous = checks[index - 1];
    const changed = previous ? Object.keys(check.robot).filter((part) => check.robot[part] !== previous.robot[part]) : [];
    const delta = previous ? check.correct - previous.correct : null;
    return { check, index, changed, delta };
  }).reverse();

  return (
    <ol className="fl-history__list">
      {items.map(({ check, index, changed, delta }) => {
        const combination = Object.entries(check.robot).map(([part, option]) => `${t(FACELAB_PARTS[part].name)}: ${t(FACELAB_PARTS[part].options[option])}`);
        const changedNames = changed.map((part) => t(FACELAB_PARTS[part].name)).join(t('، ', ', '));
        const deltaText = delta === null ? null
          : delta > 0 ? t(`أعلى بـ ${delta} من التجربة ${index}`, `up ${delta} from experiment ${index}`)
            : delta < 0 ? t(`أقل بـ ${-delta} من التجربة ${index}`, `down ${-delta} from experiment ${index}`)
              : t(`النتيجة نفسها في التجربة ${index}`, `same score as experiment ${index}`);
        return (
          <li key={index} className="fl-check" data-delta={delta === null ? undefined : Math.sign(delta)}>
            <FaceLabRobot robot={check.robot} className="fl-check__robot" />
            <div className="fl-check__text">
              <p className="fl-check__title">
                <span>{t(`التجربة ${index + 1}`, `Experiment ${index + 1}`)} · <bdi>{formatDuration(check.atMs ?? 0)}</bdi></span>
                <strong>{t(`${check.correct} من ${partCount} صحيحة`, `${check.correct} of ${partCount} correct`)}</strong>
              </p>
              <p className="fl-check__combo">{combination.join(t(' · ', ' · '))}</p>
              {deltaText && (
                <p className="fl-check__delta">
                  <span aria-hidden="true">{delta > 0 ? '▲' : delta < 0 ? '▼' : '='}</span> {deltaText}
                  {changedNames && <span className="fl-check__changed">{t(` · غيّرت: ${changedNames}`, ` · you changed: ${changedNames}`)}</span>}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
