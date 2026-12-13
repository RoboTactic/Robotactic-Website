import { useId } from 'react';
import './Stars.css';

const STAR = 'M12 2.8l2.75 5.8 6.35.8-4.65 4.4 1.2 6.3L12 17l-5.65 3.1 1.2-6.3L2.9 9.4l6.35-.8Z';

/*
  Earned stars out of `max`. Earned stars are glossy lime lit from the top-left; empty stars
  are outlines, so the count never depends on colour alone. Pass `label` to announce the count;
  without it the stars are decorative and the surrounding text must say the number.
*/
export default function Stars({ count, max = 3, size = 16, label, className = '' }) {
  const gradient = useId();
  return (
    <span className={`arc-stars ${className}`} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {Array.from({ length: max }, (_, index) => {
        const earned = index < count;
        return (
          <svg key={index} className={`arc-star${earned ? ' arc-star--earned' : ''}`} width={size} height={size} viewBox="0 0 24 24" focusable="false" aria-hidden="true">
            {earned && (
              <defs>
                <linearGradient id={`${gradient}-${index}`} x1="0" y1="0" x2=".7" y2="1">
                  <stop offset="0" style={{ stopColor: 'var(--arc-star-light)' }} />
                  <stop offset=".45" style={{ stopColor: 'var(--arc-lime)' }} />
                  <stop offset="1" style={{ stopColor: 'var(--arc-star-shade)' }} />
                </linearGradient>
              </defs>
            )}
            <path d={STAR} fill={earned ? `url(#${gradient}-${index})` : 'none'} stroke={earned ? 'none' : 'currentColor'} strokeWidth="1.6" strokeLinejoin="round" />
          </svg>
        );
      })}
    </span>
  );
}
