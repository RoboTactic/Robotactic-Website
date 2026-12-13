import { forwardRef } from 'react';
import { Link } from 'react-router-dom';
import ArcadeIcon from '../ArcadeIcon/ArcadeIcon';
import { useSectionVisibility } from '../../../services/api/SectionVisibility';
import './ArcadeButton.css';

/*
  Arcade action. `to` renders a router link, otherwise a <button>.
  variant: primary (glossy lime) | secondary (outline) | quiet (chip) | danger (destructive, outline)
  size:    md (48 px) | lg (56 px). Every size meets the 48 px touch target.
  Icon-only buttons must pass `label`; it becomes the accessible name.
*/
const ArcadeButton = forwardRef(function ArcadeButton(
  { to, variant = 'primary', size = 'md', icon, iconClassName, label, children, className = '', type = 'button', ...rest },
  ref,
) {
  // A link to a page the website hides (the Arcade home while the Games section is hidden) is not shown, like the
  // site's own buttons; a game's own pages never depend on it.
  const { isPathVisible } = useSectionVisibility() ?? {};
  if (to && isPathVisible && !isPathVisible(to)) return null;
  const iconOnly = !children;
  const cls = `arc-button arc-button--${variant} arc-button--${size}${iconOnly ? ' arc-button--icon' : ''} ${className}`.trim();
  const content = (
    <>
      {icon && <ArcadeIcon name={icon} size={20} className={iconClassName} />}
      {children && <span>{children}</span>}
    </>
  );
  if (to) return <Link ref={ref} className={cls} to={to} aria-label={label} {...rest}>{content}</Link>;
  return <button ref={ref} type={type} className={cls} aria-label={label} {...rest}>{content}</button>;
});

export default ArcadeButton;
