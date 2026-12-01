import { useEffect, useRef } from 'react';
import './ArcadeDialog.css';

/*
  Native modal <dialog> shared by Arcade screens (settings, pause, results).
  The browser keeps focus inside and closes it on Escape; `onCancel` decides what Escape means
  (close, resume…). `initialFocus` is a ref to focus when it opens (the safe or main action).
  The dialog belongs to the screen that renders it, so it can never outlive that screen.
*/
export default function ArcadeDialog({ open, onCancel, labelledBy, describedBy, initialFocus, className = '', children }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      initialFocus?.current?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, initialFocus]);

  // If the screen unmounts while open (navigation), close it so the page is not left inert.
  useEffect(() => () => { if (dialogRef.current?.open) dialogRef.current.close(); }, []);

  return (
    <dialog
      ref={dialogRef}
      className={`arc-dialog ${className}`.trim()}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      onCancel={(event) => { event.preventDefault(); onCancel?.(); }}
      // Browsers may still force-close on a repeated Escape; keep the screen's state in step.
      onClose={() => { if (open) onCancel?.(); }}
      // A click on the dimmed backdrop lands on the <dialog> itself; treat it like Escape.
      onClick={(event) => { if (event.target === event.currentTarget) onCancel?.(); }}
    >
      <div className="arc-dialog__panel">{children}</div>
    </dialog>
  );
}
