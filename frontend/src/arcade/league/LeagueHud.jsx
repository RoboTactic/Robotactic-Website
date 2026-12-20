import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import ArcadeButton from '../components/ArcadeButton/ArcadeButton';
import ArcadeDialog from '../components/ArcadeDialog/ArcadeDialog';
import ArcadeIcon from '../components/ArcadeIcon/ArcadeIcon';
import { ARCADE_GAMES, ARCADE_LEVELS } from '../data/games';
import { useLanguage } from '../../services/api/publicContentLanguage';
import { useFeatureVisibility } from '../../services/api/FeatureVisibility';
import { leagueMe } from './leagueApi';
import { BADGES, CHALLENGE_GOAL, challengeDone, challengeGame, earnedBadges, roundsLeft } from './playerCard';
import { PRIZES } from './prizes';
import { useLeague } from './useLeagueAvailable';

/*
  The player's plate on the World Map (owner request of 2026-12-20): who plays here (nickname, best place, rounds left
  today), today's challenge, and how scoring works. On the wide map it lies on the grass under the road; on portrait
  screens it sits between the heading and the map. Only listed games count for the challenge and the rounds left.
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

function Panel({ open, onClose, title, children }) {
  const { t } = useLanguage();
  const closeRef = useRef(null);
  return (
    <ArcadeDialog open={open} onCancel={onClose} labelledBy={open ? 'lg-panel-title' : undefined} initialFocus={closeRef} className="lg-panel">
      {open && <header className="arc-dialog__head"><h2 id="lg-panel-title" className="arc-dialog__title">{title}</h2></header>}
      {open && children}
      <div className="arc-dialog__actions"><ArcadeButton ref={closeRef} variant="secondary" onClick={onClose}>{t('إغلاق', 'Close')}</ArcadeButton></div>
    </ArcadeDialog>
  );
}

function PlayerPanel({ me }) {
  const { t } = useLanguage();
  const earned = earnedBadges(me);
  const nameOf = (list, id) => t(list.find((item) => item.id === id).name);
  return (
    <>
      <dl className="lg-result__figures">
        <div><dt>{t('أفضل مركز', 'Best place')}</dt><dd>{me.best ? <bdi dir="ltr">#{me.best.place}</bdi> : '—'}</dd></div>
        <div><dt>{t('أيام متتالية', 'Days in a row')}</dt><dd><bdi>{me.streak}</bdi></dd></div>
        <div><dt>{t('جولات كاملة', 'Perfect rounds')}</dt><dd><bdi>{me.perfectRounds}</bdi></dd></div>
      </dl>
      {me.best && <p className="arc-dialog__text">{t('أفضل مركز في', 'Best place at')}: {nameOf(ARCADE_GAMES, me.best.game)} · {nameOf(ARCADE_LEVELS, me.best.level)}</p>}
      <h3 className="arc-dialog__subtitle">{t('الشارات', 'Badges')}</h3>
      <ul className="lg-badges">
        {BADGES.map((badge) => {
          const has = earned.includes(badge);
          return (
            <li key={badge.id} className="lg-badge">
              <BadgeMark badge={badge} earned={has} />
              <span><strong>{t(badge.name)}</strong><span className="lg-badge__state">{has ? t('حصلت عليها', 'Earned') : <bdi dir="ltr">{badge.value(me)} / {badge.need}</bdi>}</span></span>
            </li>
          );
        })}
      </ul>
      <p className="arc-dialog__text">{t('يوم اللعب هو يوم أنهيت فيه جولة محتسبة واحدة على الأقل.', 'A day counts when you finish at least one scored round.')}</p>
    </>
  );
}

// The facts of protocol/leagueScoring.js, in players' words.
const SCORING = Object.freeze({
  'robo-factory': ['الروبوتات الصحيحة والسلسلة المتواصلة، والتسليم المبكر.', 'Robots built right, streaks and early delivery.'],
  'robo-pairs': ['حركات أقل (حتى 700) وزمن أقصر (حتى 300).', 'Fewer turns (up to 700) and less time (up to 300).'],
  'face-lab': ['محاولات فحص أقل (حتى 700) وزمن أقصر (حتى 300).', 'Fewer checks (up to 700) and less time (up to 300).'],
  'circuit-rush': ['إكمال الدائرة (500) وحركات أقل (حتى 300) وزمن أقصر (حتى 200).', 'Finishing the circuit (500), fewer moves (up to 300), less time (up to 200).'],
  'robo-recall': ['الإشارات الصحيحة (حتى 400) ودون أخطاء (حتى 400) والسرعة (حتى 200).', 'Signals recalled (up to 400), no mistakes (up to 400), speed (up to 200).'],
  'robo-snake': ['الطاقة التي تجمعها، وجمعها بسرعة، وإكمال الجولة.', 'Energy collected, collecting it quickly, and finishing the run.'],
});

function ScoringPanel({ games }) {
  const { t } = useLanguage();
  return (
    <div className="lg-how">
      <ul>
        <li>{t('كل جولة تمنحك حتى 1000 نقطة، وتُحتسب أفضل جولة لك في كل مستوى.', 'A round gives up to 1000 points. Your best round at each level counts.')}</li>
        <li>{t('لديك 5 جولات لكل مستوى في اليوم. كل جولة تبدأها تُحسب منها.', 'You have 5 rounds per level each day. Every round you start is one of them.')}</li>
        <li>{t('مجموع اللعبة هو مجموع أفضل نتائجك في مستوياتها الخمسة، حتى 5000 نقطة.', 'A game’s total adds your best result at its five levels, up to 5000 points.')}</li>
        <li>{t('عند تساوي النقاط يتقدّم الأقل زمن لعب.', 'On equal points, less play time comes first.')}</li>
      </ul>
      <h3 className="arc-dialog__subtitle">{t('ما الذي يرفع نقاطك؟', 'What earns points?')}</h3>
      <dl>{games.map((game) => <div key={game.id}><dt>{t(game.name)}</dt><dd>{t(SCORING[game.id])}</dd></div>)}</dl>
      <h3 className="arc-dialog__subtitle">{t('الفائزون والجوائز', 'Winners and prizes')}</h3>
      <p>{t('يُحدَّد الفائزون في كل لعبة بمجموع اللعبة، بعد نهاية المسابقة والتحقق من النتائج.', 'Winners in each game are decided by the game total, after the competition ends and the results are verified.')}</p>
      {PRIZES.length
        ? <ul>{PRIZES.map((prize) => <li key={prize[1]}>{t(prize)}</li>)}</ul>
        : <p>{t('تفاصيل الجوائز لم تُعلن بعد.', 'Prize details have not been announced yet.')}</p>}
    </div>
  );
}

export default function LeagueHud({ placement }) {
  const { t } = useLanguage();
  const { open: running } = useLeague();
  const { isListed } = useFeatureVisibility();
  const [me, setMe] = useState(undefined); // undefined: not known (yet), null: no player on this device
  const [panel, setPanel] = useState(null); // 'player' | 'scoring'
  useEffect(() => {
    let active = true;
    // A card that cannot load is simply not shown: the map and the challenge stay usable.
    leagueMe().then((player) => { if (active) setMe(player); }, () => {});
    return () => { active = false; };
  }, []);
  const games = ARCADE_GAMES.filter((game) => isListed(game.id));
  const ids = games.map((game) => game.id);
  const today = games.find((game) => game.id === challengeGame(ids, Date.now()));
  const done = today && challengeDone(me, today.id);
  if (!today) return null; // the games are not listed (yet)
  const close = () => setPanel(null);
  return (
    <div className="lg-hud" data-placement={placement} role="group" aria-label={t('بطاقة اللاعب وتحدي اليوم', 'Player card and today’s challenge')}>
      {me && (
        <button type="button" className="lg-hud__part" aria-haspopup="dialog" onClick={() => setPanel('player')}>
          <span className="lg-hud__name"><bdi>{me.nickname}</bdi>{earnedBadges(me).length > 0 && <span className="lg-hud__badges"><span aria-hidden="true">★</span> <bdi>{earnedBadges(me).length}</bdi><span className="sr-only"> {t('شارات', 'badges')}</span></span>}</span>
          <span className="lg-hud__line">
            {me.best && <span>{t('أفضل مركز', 'Best place')} <bdi dir="ltr">#{me.best.place}</bdi></span>}
            {running && <span>{t('الجولات المتبقية اليوم', 'Rounds left today')} <bdi>{roundsLeft(me, ids)}</bdi></span>}
            {!running && !me.best && <span>{t('بطاقتك', 'Your card')}</span>}
          </span>
        </button>
      )}
      {me === null && running && (
        <Link className="lg-hud__part" to={`/arcade/${today.id}?mode=league`}>
          <span className="lg-hud__name">{t('اختر اسمك', 'Choose a nickname')}</span><span className="lg-hud__line">{t('لتُحتسب نتائجك', 'so your scores count')}</span>
        </Link>
      )}
      {running && (
        <Link className="lg-hud__part lg-hud__part--today" data-done={done || undefined} to={`/arcade/${today.id}?mode=league`}>
          <span className="lg-hud__name">{t('تحدي اليوم', 'Today’s challenge')}: {t(today.name)}</span>
          <span className="lg-hud__line">{done
            ? <><ArcadeIcon name="check" size={16} /> {t('أنجزته اليوم!', 'Done for today!')}</>
            : t(`اجمع ${CHALLENGE_GOAL} نقطة في جولة واحدة`, `Score ${CHALLENGE_GOAL} points in one round`)}</span>
        </Link>
      )}
      <button type="button" className="lg-hud__part lg-hud__part--how" aria-haspopup="dialog" onClick={() => setPanel('scoring')}>
        <ArcadeIcon name="info" size={20} /><span>{t('النقاط والجوائز', 'Scoring and prizes')}</span>
      </button>
      <Panel open={panel !== null} onClose={close} title={panel === 'player' ? me?.nickname : t('النقاط والجوائز', 'Scoring and prizes')}>
        {panel === 'player' && me ? <PlayerPanel me={me} /> : <ScoringPanel games={games} />}
      </Panel>
    </div>
  );
}
