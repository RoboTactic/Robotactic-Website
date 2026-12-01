import { useId } from 'react';
import './Switch.css';

/*
  On/off setting (role="switch"). The whole row is the control, so it is a large touch target.
  The visible state word (On/Off) means the state never depends on the thumb colour alone.
*/
export default function Switch({ label, description, checked, onChange, disabled = false, onText, offText }) {
  const descriptionId = useId();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-describedby={description ? descriptionId : undefined}
      disabled={disabled}
      className="arc-switch"
      onClick={() => onChange(!checked)}
    >
      <span className="arc-switch__text">
        <span className="arc-switch__label">{label}</span>
        {description && <span className="arc-switch__description" id={descriptionId}>{description}</span>}
      </span>
      <span className="arc-switch__control" aria-hidden="true">
        <span className="arc-switch__state">{checked ? onText : offText}</span>
        <span className="arc-switch__track"><span className="arc-switch__thumb" /></span>
      </span>
    </button>
  );
}
