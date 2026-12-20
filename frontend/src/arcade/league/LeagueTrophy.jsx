import { useEffect, useRef, useState } from 'react';
import ArcadeButton from '../components/ArcadeButton/ArcadeButton';
import ArcadeDialog from '../components/ArcadeDialog/ArcadeDialog';
import { useLanguage } from '../../services/api/publicContentLanguage';
import { LeagueBoardView } from './LeagueBoards';
import { countdownText } from './playerCard';
import { useLeague } from './useLeagueAvailable';

/*
  The leaderboard as a place in the Arcade city: a golden cup on a three-step winners' stand, on the round pond in the
  middle of the World Map, with a nameplate like the buildings' that counts down to the competition's end (or start). It opens the live leaderboard over the map.
  The pond's centre comes from the ground render, in the layout units of worldGeometry.js, so the cup moves and
  scales with the map. On the narrow 'trail' map (phones) the pond is at the very end of the road, so the cup stands
  at the top, beside the mascot's welcome. Shown only while the League is (G.2 decision 4).
*/
const SPOTS = Object.freeze({
  wide: Object.freeze({ x: 720, y: 655, w: 132 }),
  tall: Object.freeze({ x: 280, y: 738, w: 118 }),
  trail: Object.freeze({ x: 338, y: 168, w: 72 }),
});
const pct = (value, total) => `${((value / total) * 100).toFixed(3)}%`;

function Cup() {
  return (
    <svg className="lg-cup__art" viewBox="0 0 132 140" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="lg-cup-gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#FFF0B8" /><stop offset=".45" stopColor="#F2C94C" /><stop offset="1" stopColor="#A8741A" /></linearGradient>
        <linearGradient id="lg-cup-side" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#E8EFEC" /><stop offset="1" stopColor="#8FA39B" /></linearGradient>
        <radialGradient id="lg-cup-glow"><stop offset="0" stopColor="#B6F23A" stopOpacity=".5" /><stop offset="1" stopColor="#B6F23A" stopOpacity="0" /></radialGradient>
      </defs>
      <ellipse cx="66" cy="122" rx="66" ry="17" fill="url(#lg-cup-glow)" />
      {/* The stand: second, first and third place. */}
      <path d="M12 102h36v22H12z" fill="#20333F" /><path d="M12 102l6-7h30v7z" fill="url(#lg-cup-side)" /><path d="M12 121h36v3H12z" fill="#B6F23A" />
      <path d="M84 108h36v16H84z" fill="#1A2A35" /><path d="M84 108v-7h30l6 7z" fill="url(#lg-cup-side)" /><path d="M84 121h36v3H84z" fill="#B6F23A" />
      <path d="M44 88h44v38H44z" fill="#2A4150" /><path d="M44 88l6-8h32l6 8z" fill="#F3F8F5" /><path d="M44 123h44v3H44z" fill="#B6F23A" />
      <g className="lg-cup__numbers" fill="#F3F8F5" textAnchor="middle">
        <text x="30" y="117" fontSize="13">2</text><text x="66" y="112" fontSize="18" fill="#F2C94C">1</text><text x="102" y="119" fontSize="11">3</text>
      </g>
      <g className="lg-cup__gold">
        <path d="M45 24H31c0 18 8 27 20 28M87 24h14c0 18-8 27-20 28" fill="none" stroke="url(#lg-cup-gold)" strokeWidth="6" strokeLinecap="round" />
        <path d="M43 14h46c0 30-6 46-23 48-17-2-23-18-23-48z" fill="url(#lg-cup-gold)" />
        <path d="M50 19c0 17 2 27 8 34" fill="none" stroke="#FFFBE6" strokeWidth="4" strokeLinecap="round" opacity=".7" />
        <ellipse cx="66" cy="14" rx="23" ry="5" fill="#FFF0B8" /><ellipse cx="66" cy="14" rx="18" ry="3" fill="#8A5E12" />
        <path d="M62 61h8v10h-8z" fill="#C8932B" /><path d="M52 71h28v8H52z" fill="url(#lg-cup-gold)" />
        <path d="m66 26 3.6 7.4 8.1 1.1-5.9 5.7 1.4 8.1-7.2-3.9-7.2 3.9 1.4-8.1-5.9-5.7 8.1-1.1z" fill="#0B1824" opacity=".8" />
      </g>
    </svg>
  );
}

export default function LeagueTrophy({ kind, composition, view }) {
  const { t, language } = useLanguage();
  const league = useLeague();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(timer); }, []);
  const countdown = countdownText(league, now, language);
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState({ game: null, level: null });
  const closeRef = useRef(null);
  const cupRef = useRef(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open) cupRef.current?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open]);
  const spot = SPOTS[kind];
  return (
    <>
      <button ref={cupRef} type="button" className="lg-cup" data-kind={kind} aria-haspopup="dialog" onClick={() => setOpen(true)}
        aria-label={`${t('لوحة الصدارة: أفضل 10 في كل لعبة، تتحدّث مباشرة', 'Leaderboard: the Top 10 of every game, live')}${countdown ? `. ${countdown}` : ''}`}
        style={{ left: pct(spot.x, composition.width), top: pct(spot.y - view.y, view.h), width: pct(spot.w, composition.width) }}>
        <Cup />
        <span className="lg-cup__sign" aria-hidden="true">
          <span className="lg-cup__name">{league.open && <i className="lg-live-dot" />}{t('لوحة الصدارة', 'Leaderboard')}</span>
          {countdown && <span className="lg-cup__time">{countdown}</span>}
        </span>
      </button>
      <ArcadeDialog open={open} onCancel={() => setOpen(false)} labelledBy="lg-cup-title" initialFocus={closeRef} className="lg-cup-dialog">
        <header className="arc-dialog__head lg-cup-dialog__head">
          <h2 id="lg-cup-title" className="arc-dialog__title">{t('لوحة الصدارة', 'Leaderboard')}</h2>
          <ArcadeButton ref={closeRef} variant="quiet" icon="close" label={t('إغلاق لوحة الصدارة', 'Close the leaderboard')} onClick={() => setOpen(false)} />
        </header>
        {open && <LeagueBoardView choice={choice} onChoose={setChoice} />}
      </ArcadeDialog>
    </>
  );
}
