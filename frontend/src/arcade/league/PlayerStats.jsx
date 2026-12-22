import { useRef } from 'react';
import Icon from '../../components/Icon/Icon';
import ArcadeButton from '../components/ArcadeButton/ArcadeButton';
import ArcadeDialog from '../components/ArcadeDialog/ArcadeDialog';
import ArcadeIcon from '../components/ArcadeIcon/ArcadeIcon';
import Mascot from '../components/Mascot/Mascot';
import Stars from '../components/Stars/Stars';
import { ARCADE_GAMES } from '../data/games';
import { useLanguage } from '../../services/api/publicContentLanguage';
import { BADGES, earnedBadges } from './playerCard';
import './PlayerStats.css';

/*
  The player's stats and badges, opened from their plate on the World Map (LeagueHud.jsx). Everything shown is
  `me`, the player of GET /api/arcade/league/me; which badges are earned, and how far along each is, is
  playerCard.js's to say. Nothing is worked out or stored here.
*/
export function BadgeMark({ badge, earned = true }) {
  return (
    <svg className="lg-badge__art" data-earned={earned} viewBox="0 0 48 56" aria-hidden="true" focusable="false">
      <path d="M14 32 9 54l15-7 15 7-5-22z" className="lg-badge__ribbon" />
      <circle cx="24" cy="21" r="19" className="lg-badge__disc" /><circle cx="24" cy="21" r="14.5" className="lg-badge__ring" />
      <text x="24" y="27" textAnchor="middle" fontSize={badge.mark.length > 1 ? 13 : 18}>{badge.mark}</text>
    </svg>
  );
}

// What each badge asks for, in words: the rules of playerCard.js, said to the player.
const HOW = Object.freeze({
  'streak-3': ['أنهِ جولة محتسبة كل يوم، 3 أيام متتالية.', 'Finish a scored round every day, 3 days in a row.'],
  'streak-7': ['أنهِ جولة محتسبة كل يوم، 7 أيام متتالية.', 'Finish a scored round every day, 7 days in a row.'],
  'perfect-1': ['إكمال جولة واحدة بنتيجة 1000\u00a0نقطة.', 'Finish one round with 1000 points.'],
  'perfect-10': ['إكمال 10\u00a0جولات، بنتيجة 1000\u00a0نقطة لكل\u00a0جولة.', 'Finish 10 rounds with 1000 points in each.'],
});

function Stat({ icon, value, label, note }) {
  return (
    <div className="lg-stats__item">
      <dt><span className="lg-stats__icon" aria-hidden="true">{icon}</span><span className="lg-stats__label">{label}</span></dt>
      <dd className="lg-stats__value">{value}</dd>
      {note && <dd className="lg-stats__where">{note}</dd>}
    </div>
  );
}

function Badge({ badge, me, earned, featured }) {
  const { t } = useLanguage();
  const done = Math.min(badge.value(me), badge.need);
  return (
    <li className="lg-goal" data-earned={earned} data-featured={featured || undefined}>
      <span className="lg-goal__medal"><BadgeMark badge={badge} earned={earned} /></span>
      <strong className="lg-goal__name">{t(badge.name)}</strong>
      <span className="lg-goal__how">{t(HOW[badge.id])}</span>
      <span className="lg-goal__progress">
        <span className="lg-goal__bar" aria-hidden="true"><i style={{ inlineSize: `${(done / badge.need) * 100}%` }} /></span>
        <span className="lg-goal__count">
          {earned
            ? <span className="lg-goal__state"><ArcadeIcon name="check" size={14} />{t('حصلت عليها', 'Earned')}</span>
            : <span className="lg-goal__state">{t('لم تكتمل بعد', 'Not yet')}</span>}
          <bdi dir="ltr">{done} / {badge.need}</bdi>
        </span>
      </span>
    </li>
  );
}

export default function PlayerStats({ me, open, onClose }) {
  const { t } = useLanguage();
  const closeRef = useRef(null);
  const earned = me ? earnedBadges(me) : [];
  // The last one earned in BADGES' order (streaks, then perfect rounds) stands first, on a line of its own.
  const featured = earned[earned.length - 1];
  const list = featured ? [featured, ...BADGES.filter((badge) => badge !== featured)] : BADGES;
  // Two different counts from the server: the run still going, and the longest one ever, which the day badges follow.
  const longer = Boolean(me) && me.bestStreak > me.streak;
  const bestGame = me?.best && ARCADE_GAMES.find((game) => game.id === me.best.game);
  return (
    <ArcadeDialog open={open} onCancel={onClose} labelledBy={open ? 'lg-stats-title' : undefined} initialFocus={closeRef} className="lg-stats">
      <header className="lg-stats__head">
        {open && (
          <>
            <Mascot glow={false} className="lg-stats__robot" />
            <div className="lg-stats__who">
              <h2 id="lg-stats-title" className="lg-stats__name"><bdi>{me.nickname}</bdi></h2>
              <p className="lg-stats__sub">{t('رحلتك وإنجازاتك', 'Your journey and achievements')}</p>
            </div>
          </>
        )}
        <ArcadeButton ref={closeRef} variant="quiet" icon="close" className="lg-stats__close" label={t('إغلاق', 'Close')} onClick={onClose} />
      </header>
      {open && (
        <>
          <dl className="lg-stats__facts">
            <Stat icon={<Icon name="crown" size={20} />} label={t('أفضل مركز', 'Best place')} value={me.best ? <bdi dir="ltr">#{me.best.place}</bdi> : '—'} note={bestGame && t(bestGame.name)} />
            <Stat icon={<Icon name="calendar" size={20} />} label={t('أيام متتالية حاليًا', 'Days in a row now')} value={<bdi>{me.streak}</bdi>}
              note={longer && <>{t('الأطول', 'Longest')}: <bdi>{me.bestStreak}</bdi></>} />
            <Stat icon={<Stars count={1} max={1} size={20} />} label={t('جولات كاملة', 'Perfect rounds')} value={<bdi>{me.perfectRounds}</bdi>} />
          </dl>
          <section className="lg-stats__goals" aria-labelledby="lg-goals-title">
            <h3 id="lg-goals-title" className="lg-stats__title">
              {t('الشارات', 'Badges')} <span className="lg-stats__total"><bdi dir="ltr">{earned.length} / {BADGES.length}</bdi></span>
            </h3>
            <ul className="lg-goals" data-featured={Boolean(featured)}>
              {list.map((badge) => <Badge key={badge.id} badge={badge} me={me} earned={earned.includes(badge)} featured={badge === featured} />)}
            </ul>
            <p className="lg-stats__note">{t('يوم اللعب هو يوم أنهيت فيه جولة محتسبة واحدة على الأقل.', 'A day counts when you finish at least one scored round.')}
              {longer && ` ${t(`شارات الأيام تُحسب بأطول سلسلة لك (${me.bestStreak})، لا بالسلسلة الحالية (${me.streak}).`, `Day badges go by your longest run (${me.bestStreak}), not the current one (${me.streak}).`)}`}</p>
          </section>
        </>
      )}
    </ArcadeDialog>
  );
}
