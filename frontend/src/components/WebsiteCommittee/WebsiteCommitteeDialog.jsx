import { useEffect, useRef } from 'react';
import Icon from '../Icon/Icon';
import WebsiteCommitteeChart from './WebsiteCommitteeChart';
import { websiteCommittee } from '../../data/team';
import { useLanguage } from '../../services/api/publicContentLanguage';
import './WebsiteCommitteeDialog.css';

/*
  WebsiteCommitteeDialog — opened from the footer's «لجنة الموقع» button on any page. A native modal
  <dialog> (focus stays inside, Esc closes, focus returns to the button) showing the same chart as
  the Team page's Website Committee block. The chart is mounted only while the dialog is open.
*/
export default function WebsiteCommitteeDialog({ open, onClose }) {
  const ref = useRef(null);
  const { language, dir, t } = useLanguage();

  useEffect(() => {
    const dialog = ref.current;
    if (open && dialog && !dialog.open) dialog.showModal();
    if (!open && dialog?.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      id="website-committee-dialog"
      className="committee-dialog"
      lang={language}
      dir={dir}
      aria-labelledby="website-committee-dialog-title"
      onClose={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
    >
      {open && (
        <div className="committee-dialog__panel">
          <header className="committee-dialog__head">
            <span className="committee-dialog__icon" aria-hidden="true"><Icon name="chip" size={22} /></span>
            <div className="committee-dialog__titles">
              <h2 id="website-committee-dialog-title" className="committee-dialog__title">{t(websiteCommittee.name)}</h2>
              <p className="committee-dialog__about">{t(websiteCommittee.about)}</p>
            </div>
            <button type="button" className="committee-dialog__close" onClick={() => ref.current?.close()} aria-label={t('إغلاق', 'Close')}>
              <Icon name="close" size={20} />
            </button>
          </header>
          <WebsiteCommitteeChart bare />
        </div>
      )}
    </dialog>
  );
}
