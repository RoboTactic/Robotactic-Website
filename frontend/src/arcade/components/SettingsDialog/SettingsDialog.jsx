import { useEffect, useRef, useState } from 'react';
import ArcadeButton from '../ArcadeButton/ArcadeButton';
import ArcadeDialog from '../ArcadeDialog/ArcadeDialog';
import Switch from '../Switch/Switch';
import { useArcade, useSystemReducedMotion } from '../../state/useArcade';
import { useLanguage } from '../../../services/api/publicContentLanguage';
import { ARCADE_LEVELS } from '../../data/games';
import './SettingsDialog.css';

const FIRST_LEVEL = ARCADE_LEVELS[0].name; // the untimed level that is always open

/*
  Arcade settings in the shared modal dialog (focus stays inside, Escape closes it).
  Sound (off by default), background music, reduced motion, and resetting progress, which always asks first.
  The confirmation is a second view of the same dialog, not a dialog on top of a dialog.
*/
export default function SettingsDialog({ open, onClose }) {
  const { t } = useLanguage();
  const { record, persistent, actions } = useArcade();
  const systemReducedMotion = useSystemReducedMotion();
  const closeButtonRef = useRef(null);
  const resetButtonRef = useRef(null);
  const cancelButtonRef = useRef(null);
  const [view, setView] = useState('settings');
  const [message, setMessage] = useState('');

  // Each opening starts on the settings view with no old message.
  useEffect(() => {
    if (!open) return;
    setView('settings');
    setMessage('');
  }, [open]);

  // Move focus with the view: the safe choice (Cancel) on the confirmation, back to Reset after it.
  useEffect(() => {
    if (!open) return;
    if (view === 'confirm') cancelButtonRef.current?.focus();
  }, [open, view]);

  const backToSettings = (text = '') => {
    setView('settings');
    setMessage(text);
    requestAnimationFrame(() => resetButtonRef.current?.focus());
  };

  const confirmReset = () => {
    actions.resetProgress();
    backToSettings(t('تمت إعادة ضبط التقدّم. المستويات الأولى فقط مفتوحة الآن.', 'Progress reset. Only the first levels are open now.'));
  };

  return (
    <ArcadeDialog open={open} onCancel={onClose} labelledBy="arc-settings-title" initialFocus={closeButtonRef} className="arc-settings">
        <div className="arc-dialog__head">
          <h2 id="arc-settings-title" className="arc-dialog__title">{t('إعدادات الألعاب', 'Arcade settings')}</h2>
          <ArcadeButton ref={closeButtonRef} variant="quiet" icon="close" label={t('إغلاق الإعدادات', 'Close settings')} onClick={onClose} />
        </div>

        {view === 'settings' ? (
          <div className="arc-dialog__body">
            <Switch
              label={t('الصوت', 'Sound')}
              description={t('مغلق افتراضيًا، ولن تسمع أي صوت حتى تفعّله.', 'Off by default. You hear nothing until you turn it on.')}
              checked={record.settings.sound}
              onChange={actions.setSound}
              onText={t('مفعّل', 'On')} offText={t('مغلق', 'Off')}
            />
            <Switch
              label={t('موسيقى الخلفية', 'Background music')}
              description={record.settings.sound
                ? t('موسيقى هادئة أثناء اللعب. أغلقها لتسمع مؤثرات اللعبة فقط.', 'Soft music while you play. Turn it off to hear only the game’s effects.')
                : t('فعّل الصوت أولًا لتشغيل الموسيقى.', 'Turn sound on first to play music.')}
              checked={record.settings.sound && record.settings.music}
              disabled={!record.settings.sound}
              onChange={actions.setMusic}
              onText={t('مفعّل', 'On')} offText={t('مغلق', 'Off')}
            />
            <Switch
              label={t('تقليل الحركة', 'Reduce motion')}
              description={systemReducedMotion
                ? t('جهازك يطلب تقليل الحركة، لذا تبقى الحركة مخففة دائمًا.', 'Your device asks for reduced motion, so motion always stays reduced.')
                : t('يوقف الحركات الزخرفية، مثل ترحيب الروبوت.', 'Turns off decorative motion, such as the robot’s greeting.')}
              checked={record.settings.reducedMotion || systemReducedMotion}
              disabled={systemReducedMotion}
              onChange={actions.setReducedMotion}
              onText={t('مفعّل', 'On')} offText={t('مغلق', 'Off')}
            />
            <Switch
              label={t('حزام أبطأ (مصنع الروبوتات)', 'Slower belt (Robo Factory)')}
              description={t(`يضاعف الوقت عند كل محطة في كل المستويات بعد «${FIRST_LEVEL[0]}» (مستوى «${FIRST_LEVEL[0]}» بلا مؤقّت)، ويُذكر في النتيجة.`, `Doubles the time at each station on every level after ${FIRST_LEVEL[1]} (${FIRST_LEVEL[1]} has no timer), and is noted on the results.`)}
              checked={record.settings.slowBelt}
              onChange={actions.setSlowBelt}
              onText={t('مفعّل', 'On')} offText={t('مغلق', 'Off')}
            />
            <Switch
              label={t('روبوت واحد في كل مرة (مصنع الروبوتات)', 'One robot at a time (Robo Factory)')}
              description={t('يرسل روبوتًا واحدًا فقط إلى الخط في كل مرة، ويُذكر في نتيجة الوضع الكلاسيكي.', 'Sends only one robot down the belt at a time, and is noted on Classic results.')}
              checked={record.settings.oneRobot}
              onChange={actions.setOneRobot}
              onText={t('مفعّل', 'On')} offText={t('مغلق', 'Off')}
            />
            <section className="arc-dialog__progress" aria-labelledby="arc-settings-progress">
              <h3 id="arc-settings-progress" className="arc-dialog__subtitle">{t('التقدّم', 'Progress')}</h3>
              <p className="arc-dialog__text">
                {persistent
                  ? t('نجومك محفوظة في هذا المتصفح فقط، ولا تُرسل إلى أي خادم.', 'Your stars are saved in this browser only and are never sent to a server.')
                  : t('لا يستطيع هذا المتصفح حفظ تقدّمك الآن، لذا يبقى حتى تغادر الصفحة فقط.', 'This browser can’t save your progress right now, so it lasts only until you leave the page.')}
              </p>
              <ArcadeButton ref={resetButtonRef} variant="danger" icon="reset" onClick={() => { setMessage(''); setView('confirm'); }}>
                {t('إعادة ضبط التقدّم', 'Reset progress')}
              </ArcadeButton>
            </section>
          </div>
        ) : (
          <div className="arc-dialog__body arc-dialog__confirm" role="group" aria-labelledby="arc-reset-title" aria-describedby="arc-reset-text">
            <h3 id="arc-reset-title" className="arc-dialog__subtitle">{t('إعادة ضبط كل التقدّم؟', 'Reset all progress?')}</h3>
            <p id="arc-reset-text" className="arc-dialog__text">
              {t(`ستُحذف نجومك وأفضل نتائجك وملاحظات «مختبر الوجوه» المحفوظة في كل الألعاب من هذا المتصفح، وتُقفل كل المستويات بعد «${FIRST_LEVEL[0]}» من جديد. تبقى إعداداتك كما هي. لا يمكن التراجع عن ذلك.`,
                `This deletes your stars, personal bests and saved Face Lab notes in every game from this browser and locks every level after ${FIRST_LEVEL[1]} again. Your settings stay as they are. This can’t be undone.`)}
            </p>
            <div className="arc-dialog__actions">
              <ArcadeButton ref={cancelButtonRef} variant="secondary" onClick={() => backToSettings()}>{t('إلغاء', 'Cancel')}</ArcadeButton>
              <ArcadeButton variant="danger" icon="reset" onClick={confirmReset}>{t('نعم، أعد الضبط', 'Yes, reset progress')}</ArcadeButton>
            </div>
          </div>
        )}

        <p className="arc-dialog__message" role="status" aria-live="polite">{message}</p>
    </ArcadeDialog>
  );
}
