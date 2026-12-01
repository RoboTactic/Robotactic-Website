/*
  Arcade UI icons, drawn on the same 24 px stroke grid as the site's Icon component.
  Decorative by default (the control around them carries the label); pass `label` when an icon
  stands alone. Stars are a separate component because they carry fill and light.
*/
const PATHS = {
  lock: 'M6.5 11h11a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5v-7A1.5 1.5 0 0 1 6.5 11Z M8 11V8a4 4 0 0 1 8 0v3 M12 15v2.5',
  soundOn: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4Z M15.5 9a4 4 0 0 1 0 6 M18 6.5a7.5 7.5 0 0 1 0 11',
  soundOff: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4Z M16 9.5l5 5 M21 9.5l-5 5',
  settings: 'M4 7h9 M17 7h3 M4 17h3 M11 17h9 M17 7a2 2 0 1 1-4 0a2 2 0 1 1 4 0Z M11 17a2 2 0 1 1-4 0a2 2 0 1 1 4 0Z',
  close: 'M6 6l12 12 M18 6L6 18',
  back: 'M19 12H5 M11 6l-6 6 6 6',
  info: 'M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18Z M12 11v5.5 M12 7.6v.1',
  flask: 'M9.5 3h5 M10.5 3v6L5 18.5A1.7 1.7 0 0 0 6.5 21h11a1.7 1.7 0 0 0 1.5-2.5L13.5 9V3 M7.5 15h9',
  reset: 'M4.5 12a7.5 7.5 0 1 0 2.2-5.3 M4.5 4.5v3.5H8',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  pause: 'M9 5.5v13 M15 5.5v13',
  play: 'M8 5.5v13l10.5-6.5Z',
  next: 'M5 12h14 M13 6l6 6-6 6',
  clock: 'M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18Z M12 7.5V12l3 2',
};

export default function ArcadeIcon({ name, size = 20, label, className }) {
  const d = PATHS[name];
  if (!d) return null;
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      <path d={d} />
    </svg>
  );
}
