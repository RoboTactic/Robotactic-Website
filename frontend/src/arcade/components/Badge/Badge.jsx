import ArcadeIcon from '../ArcadeIcon/ArcadeIcon';
import './Badge.css';

/*
  Small status label. tone: neutral | brand | dev (development placeholder, dashed amber)
  Badges are text first; the icon only supports it.
*/
export default function Badge({ tone = 'neutral', icon, children, className = '' }) {
  return (
    <span className={`arc-badge arc-badge--${tone} ${className}`.trim()}>
      {icon && <ArcadeIcon name={icon} size={14} />}
      <span>{children}</span>
    </span>
  );
}
