import { useId, useState } from 'react';
import ArcadeButton from '../../../components/ArcadeButton/ArcadeButton';
import ArcadeIcon from '../../../components/ArcadeIcon/ArcadeIcon';
import Badge from '../../../components/Badge/Badge';
import Mascot from '../../../components/Mascot/Mascot';
import { useArcadeTitle } from '../../../hooks/useArcadeTitle';
import { useLanguage } from '../../../../services/api/publicContentLanguage';
import groundWide from '../../../assets/world3d/ground-wide.webp';
import { ARCADE_LEVELS } from '../../../data/games';
import { COMPOSITIONS, mascotBox } from '../../../components/ArcadeWorld/worldGeometry';
import { BOARDS, COMPETITION, FINAL_PRIZES, LEAGUE_GAMES } from '../mockData';
import { placePlayer } from '../localEntry';
import { GAME_ICONS, Glyph, Podium, RankList } from '../LeaguePreview';
import { NICK_MAX, NICK_MIN, checkNick } from './nickname';
import { DEMO_GAME, LAST_ROUND, NEXT_UPDATE, PLAYER_NICK, SAMPLE_RECOVERY_CODE, SCENARIOS, TAKEN_NAMES } from './journeyMock';
import '../league.css';
import '../tournament.css';
import './journey.css';

/*
  PROTOTYPE — the Competitive League player journey (UX design for approval, dev server only).
  Route: /arcade/league-journey (ArcadeApp.jsx, import.meta.env.DEV). Sample data only (journeyMock.js):
  no registration, no identity and no scores are created or stored. Each screen names the approved
  decisions it follows; anything not yet decided is marked as an open decision (OD-n, listed at the end).
  The competition has six games, Robo Snake included (C71), each with its own Top 10 board. No player-facing
  screen mentions prizes (C72); the one-prize-per-player allocation (C62) appears only in the organiser note.
*/

const fmt = (value) => value.toLocaleString('en-US');
const gameById = (id) => LEAGUE_GAMES.find((game) => game.id === id);
const levelById = (id) => ARCADE_LEVELS.find((level) => level.id === id);

/* A labelled rule reference: approved (lime) or open decision (amber). Text, not colour alone. */
function Rule({ id, open = false }) {
  const { t } = useLanguage();
  return <span className="jr-rule" data-open={open || undefined} title={open ? t('قرار مفتوح', 'Open decision') : t('قرار معتمد', 'Approved decision')}>{open ? t(`مفتوح · ${id}`, `Open · ${id}`) : id}</span>;
}

/* One screen of the journey, framed with its step, purpose and the rules it applies. */
function Screen({ id, step, title, purpose, rules = [], open = [], children, className = '' }) {
  const { t } = useLanguage();
  return (
    <section id={id} className={`jr-screen ${className}`.trim()} aria-labelledby={`${id}-title`}>
      <header className="jr-screen__head">
        <span className="jr-screen__step">{t(step)}</span>
        <h3 id={`${id}-title`} className="jr-screen__title">{t(title)}</h3>
        {purpose && <p className="jr-screen__purpose">{t(purpose)}</p>}
        {(rules.length > 0 || open.length > 0) && (
          <p className="jr-screen__rules">{rules.map((rule) => <Rule key={rule} id={rule} />)}{open.map((rule) => <Rule key={rule} id={rule} open />)}</p>
        )}
      </header>
      <div className="jr-screen__body">{children}</div>
    </section>
  );
}

/* The holographic screen, inline (in the product it is the leaderboard dialog over the map). */
function Shell({ children, final = false, compact = false }) {
  const { t } = useLanguage();
  return (
    <div className="arc-league-dialog jr-shell" data-compact={compact || undefined}>
      <div className="holo-screen">
        <span className="holo-screen__frame" aria-hidden="true"><i /><i /><i /><i /></span>
        <header className="holo-screen__head">
          <span className="holo-emblem" aria-hidden="true"><Glyph name="trophy" size={22} /></span>
          <div className="holo-screen__titles">
            <p className="holo-screen__kicker">{t('لوحة الصدارة · أفضل ١٠', 'Leaderboard · Top 10')}</p>
            <p className="holo-screen__title">{t(COMPETITION.name)}</p>
            <p className="holo-screen__meta">
              {final
                ? <span className="holo-live" data-final="true">{t('انتهت البطولة', 'Finished')}</span>
                : <><span className="holo-live"><i aria-hidden="true" />{t('مباشر', 'Live')}</span><span>{t(`باقي ${COMPETITION.daysLeft} أيام`, `${COMPETITION.daysLeft} days left`)}</span><span>{t('التحديث القادم', 'Next update')}: {t(NEXT_UPDATE)}</span></>}
            </p>
          </div>
          <span className="jr-close" aria-hidden="true"><ArcadeIcon name="close" size={18} /></span>
        </header>
        {children}
      </div>
    </div>
  );
}

/* The six game selectors: tabs, one board per game (arrow keys follow the reading direction). */
function GameStrip({ selected, onSelect, idBase }) {
  const { t, dir } = useLanguage();
  const onKey = (event, index) => {
    const step = { ArrowRight: dir === 'rtl' ? -1 : 1, ArrowLeft: dir === 'rtl' ? 1 : -1 }[event.key];
    let next = step ? (index + step + LEAGUE_GAMES.length) % LEAGUE_GAMES.length : null;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = LEAGUE_GAMES.length - 1;
    if (next === null) return;
    event.preventDefault();
    onSelect(LEAGUE_GAMES[next].id);
    document.getElementById(`${idBase}-tab-${LEAGUE_GAMES[next].id}`)?.focus();
  };
  return (
    <div className="holo-games" role="tablist" aria-label={t('لوحات الألعاب الست', 'The six game leaderboards')}>
      {LEAGUE_GAMES.map((game, index) => {
        const on = game.id === selected;
        return (
          <button key={game.id} id={`${idBase}-tab-${game.id}`} type="button" role="tab" aria-selected={on} aria-controls={`${idBase}-panel`}
            tabIndex={on ? 0 : -1} className="holo-game" onClick={() => onSelect(game.id)} onKeyDown={(event) => onKey(event, index)}>
            <span className="holo-game__icon" aria-hidden="true"><img src={GAME_ICONS[game.id]} alt="" width="64" height="51" /></span>
            <span className="holo-game__name">{t(game.name)}</span>
          </button>
        );
      })}
    </div>
  );
}

/* One game's board out of six. The sample player is placed by their sample points in that game (never by
   this device's scores); a game they have no points in shows the board without them. */
function Board({ initial = DEMO_GAME, scores = null, final = false }) {
  const { t } = useLanguage();
  const idBase = `jr-board${useId().replace(/:/g, '')}`;
  const [gameId, setGameId] = useState(initial);
  const points = scores?.[gameId]?.points;
  const { entries } = placePlayer(BOARDS[gameId], points ? { nick: PLAYER_NICK, points } : null, 10);
  return (
    <div className="holo-board" data-compact="true">
      <GameStrip selected={gameId} onSelect={setGameId} idBase={idBase} />
      <div className="holo-stage" id={`${idBase}-panel`} role="tabpanel" aria-labelledby={`${idBase}-tab-${gameId}`}>
        <div className="holo-stage__head">
          <p className="holo-stage__title">{t(gameById(gameId).name)}</p>
          <span className="holo-stage__state" data-final={final || undefined}>
            {final ? <><Glyph name="flag" size={14} />{t('الترتيب النهائي', 'Final standings')}</> : t('الثلاثة الأوائل مؤقتون حتى النهاية', 'Top 3 are provisional until the end')}
          </span>
        </div>
        <div className="holo-stage__body">
          <div className="holo-stage__top"><Podium entries={entries.slice(0, 3)} final={final} /></div>
          <RankList entries={entries.slice(3)} final={final} />
        </div>
      </div>
    </div>
  );
}

/* ── Step 1: discovery on the World Map ─────────────────────────────────── */
function DiscoverMap() {
  const { t } = useLanguage();
  const wide = COMPOSITIONS.wide;
  const at = (x, y, w) => ({ left: `${(x / wide.width) * 100}%`, top: `${(y / wide.height) * 100}%`, ...(w ? { width: `${(w / wide.width) * 100}%` } : {}) });
  const mascot = mascotBox('wide');
  const order = Object.keys(wide.buildings).sort((a, b) => wide.buildings[a].y - wide.buildings[b].y);
  return (
    <div className="jr-map" role="img" aria-label={t('الخريطة: الكأس على البركة وعليه شارة «انضم»، والروبوت يدعو إلى البطولة', 'The map: the trophy on the pond with a “Join” badge, and the mascot inviting players to the competition')}>
      <img className="jr-map__ground" src={groundWide} alt="" />
      {order.map((id) => { const b = wide.buildings[id]; return <img key={id} className="jr-map__bld" src={GAME_ICONS[id]} alt="" style={at(b.x, b.y, b.w)} />; })}
      <div className="jr-map__mascot" style={at(mascot.x, mascot.y, mascot.w)}><Mascot greet={false} label="" /></div>
      <p className="jr-map__bubble" style={at(mascot.x + mascot.w * 0.92, mascot.y - 6)}>{t('البطولة بدأت! المس الكأس لتعرف كيف تنضم.', 'The championship is on! Tap the trophy to see how to join.')}</p>
      <div className="jr-map__beacon" style={at(720, 640)}>
        <span className="arc-league-beacon__core"><Glyph name="trophy" size={22} /></span>
        <span className="jr-map__join">{t('البطولة · انضم', 'Championship · Join')}</span>
      </div>
      <div className="jr-map__banner"><span className="holo-live"><i />{t('مباشر', 'Live')}</span><b>{t(COMPETITION.name)}</b><span>{t(`باقي ${COMPETITION.daysLeft} أيام`, `${COMPETITION.daysLeft} days left`)}</span></div>
    </div>
  );
}

/* ── Steps 2–4: what the competition is, and the invitation ─────────────── */
function Invitation({ onJoin }) {
  const { t } = useLanguage();
  const facts = [
    { icon: 'trophy', text: ['ست ألعاب، ولكل لعبة لوحة خاصة تعرض أفضل ١٠ لاعبين.', 'Six games, each with its own leaderboard of the Top 10 players.'] },
    { icon: 'pulse', text: ['نقاطك في كل لعبة هي مجموع أفضل نتيجة لك في مستوياتها الثلاثة (حتى ١٬٠٠٠ لكل مستوى).', 'Your points in a game are the sum of your best result in its three levels (up to 1,000 each).'] },
    { icon: 'flag', text: ['اللوحات تُحدَّث مرة يوميًا عند منتصف الليل بتوقيت الرياض.', 'Leaderboards update once a day, at midnight Riyadh time.'] },
    { icon: 'one', text: ['جولات البطولة بالوضع الكلاسيكي ودون مساعدات، وخمس جولات يوميًا لكل مستوى.', 'Championship rounds are Classic, with no assists, and five a day per level.'] },
  ];
  return (
    <div className="jr-invite">
      <p className="jr-invite__kicker">{t('مرحبًا بك في البطولة', 'Welcome to the championship')}</p>
      <h4 className="jr-invite__title">{t('العب، تقدّم، واظهر في لوحة الصدارة', 'Play, climb, and get on the leaderboard')}</h4>
      <ul className="jr-invite__facts">
        {facts.map((fact) => <li key={fact.text[1]}><Glyph name={fact.icon} size={18} /><span>{t(fact.text)}</span></li>)}
      </ul>
      <div className="jr-invite__actions">
        <ArcadeButton variant="primary" icon="play" onClick={onJoin}>{t('انضم إلى البطولة', 'Join the competition')}</ArcadeButton>
        <span className="jr-invite__later">{t('أو تصفّح اللوحات أولًا ↓', 'or browse the leaderboards first ↓')}</span>
      </div>
    </div>
  );
}

/* ── Step 5: nickname registration (with live C37 checks and availability) ── */
function JoinForm({ initial = '', onConfirm }) {
  const { t } = useLanguage();
  const [value, setValue] = useState(initial);
  const result = checkNick(value, TAKEN_NAMES);
  const id = `jr-nick-${initial || 'empty'}`;
  const rule = (ok, text) => <li data-ok={ok ? 'true' : value.trim() ? 'false' : undefined}><span aria-hidden="true">{ok ? '✓' : value.trim() ? '✕' : '•'}</span>{t(text)}</li>;
  const message = {
    empty: null,
    invalid: ['هذا الاسم لا يطابق القواعد أعلاه.', 'This name doesn’t follow the rules above.'],
    taken: [`«${result.value}» مستخدم أو محجوز. جرّب اسمًا آخر.`, `“${result.value}” is taken or reserved. Try another name.`],
    available: [`«${result.value}» متاح لك.`, `“${result.value}” is available.`],
  }[result.status];
  return (
    <form className="jr-join" onSubmit={(event) => { event.preventDefault(); if (result.status === 'available') onConfirm?.(result.value); }} noValidate>
      <h4 className="jr-join__title">{t('انضم إلى البطولة', 'Join the Competition')}</h4>
      <p className="jr-join__why">{t('اختر اسمًا مستعارًا يظهر بدل اسمك في لوحات الألعاب الست. اسم واحد لكل لاعب في كل الألعاب، فلا تكتب اسمك الحقيقي.', 'Choose a nickname to show instead of your name on all six leaderboards. One nickname per player, for every game, so don’t use your real name.')}</p>
      <label className="jr-join__label" htmlFor={id}>{t('اسمك المستعار', 'Your nickname')}</label>
      <input id={id} className="jr-join__input" type="text" value={value} onChange={(event) => setValue(event.target.value)} dir="auto"
        autoComplete="off" spellCheck="false" maxLength={NICK_MAX + 8} aria-invalid={result.status === 'invalid' || result.status === 'taken' || undefined}
        aria-describedby={`${id}-rules ${id}-msg`} placeholder={t('مثال: Falcon_7 أو صقر_٧', 'e.g. Falcon_7 or صقر_٧')} />
      <ul id={`${id}-rules`} className="jr-join__rules" aria-label={t('قواعد الاسم', 'Nickname rules')}>
        {rule(result.checks.length, [`من ${NICK_MIN} إلى ${NICK_MAX} حرفًا`, `${NICK_MIN}–${NICK_MAX} characters`])}
        {rule(result.checks.characters, ['حروف عربية أو إنجليزية وأرقام و _ فقط', 'Arabic or English letters, digits and _ only'])}
        {rule(result.checks.oneScript, ['لغة واحدة: لا تمزج العربية والإنجليزية', 'One script: don’t mix Arabic and English'])}
      </ul>
      <p id={`${id}-msg`} className="jr-join__msg" data-status={result.status} role="status">{message ? t(message) : t('سنتحقق من أن الاسم غير مستخدم.', 'We’ll check that nobody else has it.')}</p>
      <ArcadeButton type="submit" variant="primary" icon="check" disabled={result.status !== 'available'} className="jr-join__confirm">{t('تأكيد الاسم والانضمام', 'Confirm nickname and join')}</ArcadeButton>
      <p className="jr-join__note">{t('هذا المتصفح سيحمل هويتك في البطولة. لا حاجة لحساب للبدء.', 'This browser will hold your championship identity. No account is needed to start.')}</p>
    </form>
  );
}

/* ── Step 6: success, with the recovery code shown once (C17) ───────────── */
function Success({ nick = PLAYER_NICK }) {
  const { t } = useLanguage();
  const [saved, setSaved] = useState(false);
  return (
    <div className="jr-success">
      <span className="jr-success__mark" aria-hidden="true"><ArcadeIcon name="check" size={26} /></span>
      <h4 className="jr-success__title">{t(<>أهلًا <bdi dir="auto">{nick}</bdi>! أنت الآن في البطولة</>, <>Welcome, <bdi dir="auto">{nick}</bdi>! You’re in the championship</>)}</h4>
      <div className="jr-code">
        <p className="jr-code__label">{t('رمز الاسترداد · يظهر مرة واحدة فقط', 'Recovery code · shown only once')}</p>
        <p className="jr-code__value" dir="ltr"><bdi>{SAMPLE_RECOVERY_CODE}</bdi></p>
        <p className="jr-code__why">{t('احتفظ به. ستحتاجه مع هذا المتصفح لربط نتائجك بحساب لاحقًا، ولا يمكن عرضه مرة أخرى.', 'Keep it. With this browser, you need it to link your results to an account later; it can’t be shown again.')}</p>
        <div className="jr-code__actions">
          <ArcadeButton variant="secondary" icon="check" onClick={() => {}}>{t('نسخ الرمز', 'Copy code')}</ArcadeButton>
          <label className="jr-code__saved"><input type="checkbox" checked={saved} onChange={(event) => setSaved(event.target.checked)} />{t('حفظت الرمز', 'I’ve saved the code')}</label>
        </div>
      </div>
      <p className="jr-success__next">{t('اختر لعبتك الأولى:', 'Pick your first game:')}</p>
      <div className="jr-pick" aria-label={t('الألعاب', 'Games')}>
        {LEAGUE_GAMES.map((game) => (
          <span key={game.id} className="jr-pick__game" data-disabled={!saved || undefined}>
            <img src={GAME_ICONS[game.id]} alt="" width="56" height="45" /><span>{t(game.name)}</span>
          </span>
        ))}
      </div>
      {!saved && <p className="jr-success__hint">{t('تُفتح الألعاب بعد أن تؤكد حفظ الرمز.', 'Games open once you confirm you saved the code.')}</p>}
    </div>
  );
}

/* ── Step 7: starting a championship round from the game's page ─────────── */
function RoundStart() {
  const { t } = useLanguage();
  return (
    <div className="jr-round">
      <img src={GAME_ICONS[DEMO_GAME]} alt="" width="96" height="77" />
      <div className="jr-round__text">
        <p className="jr-round__kicker">{t('أفعى الروبوت · متدرّب', 'Robo Snake · Trainee')}</p>
        <h4 className="jr-round__title">{t('جولة البطولة', 'Championship round')}</h4>
        <ul className="jr-round__facts">
          <li>{t('الوضع الكلاسيكي، دون مساعدات', 'Classic mode, no assists')}</li>
          <li>{t('جولات اليوم المتبقية لهذا المستوى: ٥ من ٥', 'Rounds left today for this level: 5 of 5')}</li>
          <li>{t('تُحسب أفضل نتيجة لك فقط', 'Only your best result counts')}</li>
        </ul>
      </div>
      <div className="jr-round__actions">
        <ArcadeButton variant="primary" icon="play">{t('ابدأ جولة البطولة', 'Start championship round')}</ArcadeButton>
        <ArcadeButton variant="quiet">{t('تدرّب دون احتساب', 'Practise (not counted)')}</ArcadeButton>
      </div>
    </div>
  );
}

/* ── Step 8: the result of a round, honest about what is and isn't known yet ── */
function RoundResult({ variant = 'newBest' }) {
  const { t } = useLanguage();
  const r = LAST_ROUND;
  const game = gameById(r.gameId); const level = levelById(r.levelId);
  if (variant === 'notJoined') {
    return (
      <div className="jr-result">
        <p className="arc-overline">{t(game.name)} · {t(level.name)}</p>
        <h4 className="jr-result__title">{t('اكتمل المستوى!', 'Level complete!')}</h4>
        <div className="jr-result__panel" data-tone="info">
          <p><strong>{t('هذه الجولة لم تُحتسب في البطولة.', 'This round didn’t count for the championship.')}</strong></p>
          <p>{t('انضم واختر اسمًا مستعارًا لتُحتسب جولاتك القادمة. الجولات السابقة لا تُضاف.', 'Join and choose a nickname so your next rounds count. Earlier rounds are not added.')}</p>
          <ArcadeButton variant="primary" icon="play">{t('انضم إلى البطولة', 'Join the competition')}</ArcadeButton>
        </div>
      </div>
    );
  }
  const better = variant === 'newBest';
  const best = better ? r.points : r.points + 40; // not better: the stored best (910) stays above this round (870)
  const total = better ? r.totalBefore + (r.points - r.previousBest) : r.totalBefore;
  return (
    <div className="jr-result">
      <p className="arc-overline">{t(game.name)} · {t(level.name)} · {t('جولة البطولة', 'Championship round')}</p>
      <h4 className="jr-result__title">{better ? t('أفضل نتيجة جديدة لهذا المستوى!', 'New best for this level!') : t('اكتمل المستوى', 'Level complete')}</h4>
      <p className="jr-result__points"><strong><bdi>{fmt(r.points)}</bdi></strong><span>{t('نقطة بطولة في هذه الجولة (من ١٬٠٠٠)', 'championship points this round (of 1,000)')}</span></p>
      <dl className="jr-result__facts">
        <div><dt>{t('أفضل نتيجة لهذا المستوى', 'Your best for this level')}</dt><dd><bdi>{fmt(best)}</bdi>{better ? <small>{t(`كانت ${fmt(r.previousBest)}`, `was ${fmt(r.previousBest)}`)}</small> : <small>{t('لم تتغيّر: تبقى الأفضل', 'unchanged: your best stays')}</small>}</dd></div>
        <div><dt>{t(`مجموعك في «${game.name[0]}»`, `Your ${game.name[1]} total`)}</dt><dd><bdi>{fmt(total)}</bdi>{better && <small>{t(`+${fmt(r.points - r.previousBest)} بانتظار التحديث`, `+${fmt(r.points - r.previousBest)} waiting for the update`)}</small>}</dd></div>
        <div><dt>{t('ترتيبك المنشور', 'Your published position')}</dt><dd><bdi>{r.publishedRank}</bdi><small>{t('من تحديث أمس', 'from yesterday’s update')}</small></dd></div>
        <div><dt>{t('جولات اليوم المتبقية لهذا المستوى', 'Rounds left today for this level')}</dt><dd><bdi>{r.roundsLeftToday} / {r.roundsPerDay}</bdi></dd></div>
      </dl>
      <div className="jr-result__panel" data-tone="update">
        <p><Glyph name="flag" size={16} /> {t('يتحدّث ترتيبك مع اللوحات الساعة ٠٠:٠٠ بتوقيت الرياض.', 'Your position updates with the leaderboards at 00:00 Riyadh time.')}</p>
        <p>{t(`هل دخلت أفضل ١٠؟ ستعرف بعد التحديث. العاشر الآن لديه ${fmt(r.tenthPoints)} نقطة.`, `Did you reach the Top 10? You’ll know after the update. 10th place has ${fmt(r.tenthPoints)} points now.`)}</p>
      </div>
      <div className="jr-result__actions">
        <ArcadeButton variant="primary" icon="play">{t('العب مرة أخرى', 'Play again')}</ArcadeButton>
        <ArcadeButton variant="secondary" icon="next" iconClassName="arc-flip-rtl">{t(`لوحة «${game.name[0]}»`, `${game.name[1]} leaderboard`)}</ArcadeButton>
        <ArcadeButton variant="quiet" icon="back" iconClassName="arc-flip-rtl">{t('الأركيد', 'Arcade')}</ArcadeButton>
      </div>
    </div>
  );
}

/* ── Step 9: the returning player's own status (C32), above the boards ──── */
function PlayerStatus({ scenario }) {
  const { t } = useLanguage();
  const games = SCENARIOS[scenario];
  const snake = games[DEMO_GAME];
  const tenth = BOARDS[DEMO_GAME][9].points;
  return (
    <div className="jr-me">
      <div className="jr-me__id">
        <span className="holo-avatar holo-avatar--plain jr-me__avatar" aria-hidden="true"><span>F</span></span>
        <div>
          <p className="jr-me__nick"><bdi dir="auto">{PLAYER_NICK}</bdi> <span className="holo-you">{t('أنت', 'You')}</span></p>
          <p className="jr-me__sub">{t('مرحبًا بعودتك. هذا ما تراه أنت فقط.', 'Welcome back. Only you see this.')}</p>
        </div>
        <span className="jr-me__rename" title={t('سياسة تغيير الاسم لم تُحسم بعد', 'The nickname-change policy is not decided yet')}>{t('تغيير الاسم · لم يُحسم', 'Change nickname · not decided')}</span>
      </div>
      {!snake ? (
        <p className="jr-me__line">{t('لا نتيجة مسجّلة لك بعد. أكمل مستوى واحدًا على الأقل في أي لعبة لتظهر في ترتيبها.', 'No result recorded yet. Complete at least one level in any game to get a position there.')}</p>
      ) : (
        <ul className="jr-me__games" aria-label={t('ترتيبك في الألعاب الست', 'Your position in the six games')}>
          {LEAGUE_GAMES.map((game) => {
            const mine = games[game.id];
            const up = mine ? mine.prevRank - mine.rank : 0;
            return (
              <li key={game.id} data-top={(mine && mine.rank <= 10) || undefined} data-none={!mine || undefined}>
                <img src={GAME_ICONS[game.id]} alt="" width="44" height="35" />
                <span className="jr-me__game">{t(game.name)}</span>
                {mine ? (
                  <>
                    <span className="jr-me__rank"><bdi>#{mine.rank}</bdi>{up > 0 && <small className="arc-league-move arc-league-move--up">▲ {up}</small>}</span>
                    <span className="jr-me__pts"><bdi>{fmt(mine.points)}</bdi> {t('نقطة', 'pts')}</span>
                  </>
                ) : <span className="jr-me__none">{t('لم تلعبها بعد', 'Not played yet')}</span>}
              </li>
            );
          })}
        </ul>
      )}
      {snake && (
        <p className="jr-me__line" data-top={snake.rank <= 10 || undefined}>
          {snake.rank <= 10
            ? t(`دخلت أفضل ١٠ في «أفعى الروبوت»! أنت في المركز ${snake.rank}، وصعدت ${snake.prevRank - snake.rank} مراكز منذ أمس.`, `You’re in the Robo Snake Top 10! You’re in place ${snake.rank}, up ${snake.prevRank - snake.rank} since yesterday.`)
            : t(`أنت في المركز ${snake.rank} في «أفعى الروبوت». تحتاج ${fmt(tenth - snake.points + 1)} نقطة إضافية لتتجاوز العاشر.`, `You’re in place ${snake.rank} in Robo Snake. You need ${fmt(tenth - snake.points + 1)} more points to pass 10th place.`)}
        </p>
      )}
      <div className="jr-me__actions">
        <ArcadeButton variant="primary" icon="play">{snake ? t('تابع: أفعى الروبوت', 'Continue: Robo Snake') : t('العب أول جولة', 'Play your first round')}</ArcadeButton>
      </div>
    </div>
  );
}

/* ── Guest identity: another device, and linking to an account (C17, C33, C38, L7) ── */
function Linking() {
  const { t } = useLanguage();
  return (
    <div className="jr-link">
      <div className="jr-link__card">
        <h4>{t('على جهاز آخر', 'On another device')}</h4>
        <p>{t('هويتك كضيف يحملها هذا المتصفح فقط. على جهاز أو متصفح آخر ستظهر كزائر جديد، ولا يمكن استخدام اسمك لأنه محجوز لك.', 'Your guest identity lives in this browser only. On another device or browser you appear as a new visitor, and your nickname can’t be used there because it’s yours.')}</p>
        <p>{t('لتلعب من أكثر من جهاز، اربط نتائجك بحساب من هذا المتصفح.', 'To play from more than one device, link your results to an account from this browser.')}</p>
      </div>
      <div className="jr-link__card">
        <h4>{t('ربط نتائجك بحساب', 'Link your results to an account')}</h4>
        <ol>
          <li><span>{t('سجّل الدخول إلى حسابك.', 'Sign in to your account.')}</span><Rule id="OD-5" open /></li>
          <li><span>{t('من هذا المتصفح، أدخل رمز الاسترداد الذي ظهر لك عند التسجيل.', 'From this browser, enter the recovery code you were shown when you joined.')}</span><Rule id="C17" /></li>
          <li><span>{t('إن كان لحسابك اسم آخر، اختر أيّ الاسمين تبقيه.', 'If your account has another nickname, choose which one to keep.')}</span><Rule id="C38" /></li>
        </ol>
        <p className="jr-link__warn">{t('بدون هذا المتصفح أو بدون الرمز لا يمكن الربط.', 'Without this browser or without the code, linking isn’t possible.')}</p>
      </div>
    </div>
  );
}

/* ── Organiser note: the one-prize-per-player allocation (never shown to players, C72) ── */
const PLACES = [['الأول', '1st'], ['الثاني', '2nd'], ['الثالث', '3rd']];

function OrganiserPrizes() {
  const { t } = useLanguage();
  const winners = Object.values(FINAL_PRIZES).flatMap((game) => game.prizes).filter(Boolean);
  const moves = LEAGUE_GAMES.flatMap((game) => Object.entries(FINAL_PRIZES[game.id].keptElsewhere ?? {}).map(([nick, kept]) => ({ game, nick, kept })));
  return (
    <aside className="jr-org" aria-labelledby="jr-org-title">
      <p className="jr-org__tag"><Glyph name="flag" size={14} />{t('للمنظّمين فقط · لا يظهر في أي شاشة للاعب', 'Organisers only · never shown on a player screen')}</p>
      <h3 id="jr-org-title" className="jr-org__title">{t('جائزة واحدة لكل لاعب في الألعاب الست', 'One prize per player across the six games')} <Rule id="C62" /> <Rule id="C65" /></h3>
      <p className="jr-org__lede">{t(`تُحسب مرة واحدة عند الاعتماد النهائي، من الترتيب النهائي للألعاب الست معًا (القسم 10.6 في وثيقة التصميم). في هذه البيانات التجريبية: ${winners.length} جائزة لـ${new Set(winners).size} لاعبًا مختلفًا.`, `Worked out once at finalisation, from the final standings of all six games together (§10.6). In this sample: ${winners.length} prizes for ${new Set(winners).size} different players.`)}</p>
      <ul className="jr-org__games">
        {LEAGUE_GAMES.map((game) => (
          <li key={game.id}>
            <span className="jr-org__game"><img src={GAME_ICONS[game.id]} alt="" width="40" height="32" />{t(game.name)}</span>
            <ol>
              {FINAL_PRIZES[game.id].prizes.map((nick, index) => {
                const rank = BOARDS[game.id].findIndex((entry) => entry.nick === nick) + 1;
                return (
                  <li key={index}>
                    <span className="jr-org__place">{t(PLACES[index])}</span>
                    {nick ? <bdi dir="auto">{nick}</bdi> : <span>{t('فارغ', 'Empty')}</span>}
                    {nick && rank !== index + 1 && <small>{t(`المركز ${rank}، صعد`, `place ${rank}, moved up`)}</small>}
                  </li>
                );
              })}
            </ol>
          </li>
        ))}
      </ul>
      <ul className="jr-org__moves">
        {moves.map(({ game, nick, kept }) => (
          <li key={`${game.id}-${nick}`}>
            {t(<>«<bdi dir="auto">{nick}</bdi>» في الثلاثة الأوائل في «{game.name[0]}» أيضًا، لكنه يحتفظ بجائزة المركز {PLACES[kept.place - 1][0]} في «{gameById(kept.game).name[0]}»، فيصعد من بعده في «{game.name[0]}».</>,
              <><bdi dir="auto">{nick}</bdi> is also in the {game.name[1]} Top 3 but keeps the {PLACES[kept.place - 1][1]}-place prize in {gameById(kept.game).name[1]}, so the players below move up in {game.name[1]}.</>)}
          </li>
        ))}
      </ul>
    </aside>
  );
}

/* ── The journey diagram ────────────────────────────────────────────────── */
const STEPS = [
  ['jr-1', ['يكتشف البطولة على الخريطة', 'Discovers it on the map']],
  ['jr-2', ['يفتح اللوحة ويفهم البطولة', 'Opens the board, understands it']],
  ['jr-5', ['يختار اسمًا فريدًا', 'Chooses a unique nickname']],
  ['jr-6', ['يؤكد وينضم ويحفظ الرمز', 'Confirms, joins, saves the code']],
  ['jr-7', ['يبدأ جولة بطولة في لعبة', 'Starts a championship round']],
  ['jr-8', ['يرى نتيجته ومتى يتحدّث ترتيبه', 'Sees the result and when the rank updates']],
  ['jr-9', ['يعود ليتابع ترتيبه', 'Returns to follow their position']],
];

function Diagram() {
  const { t } = useLanguage();
  return (
    <figure className="jr-diagram">
      <figcaption className="jr-diagram__title">{t('رحلة اللاعب', 'Player journey')}</figcaption>
      <ol className="jr-diagram__flow">
        {STEPS.map(([anchor, label], index) => (
          <li key={anchor}><a href={`#${anchor}`}><b>{index + 1}</b><span>{t(label)}</span></a></li>
        ))}
      </ol>
      <div className="jr-diagram__branches">
        <a href="#jr-5"><span>{t('الاسم غير صالح أو محجوز', 'Nickname invalid or taken')}</span><i>↺ {t('عُد للخطوة ٣', 'back to step 3')}</i></a>
        <a href="#jr-8"><span>{t('لم ينضم بعد', 'Hasn’t joined yet')}</span><i>→ {t('الجولة لا تُحتسب · دعوة للانضمام', 'round not counted · invitation to join')}</i></a>
        <a href="#jr-9"><span>{t('العائد: بلا نتيجة · خارج أفضل ١٠ · داخلها', 'Returning: no score · outside · inside the Top 10')}</span></a>
        <a href="#jr-final"><span>{t('بعد انتهاء البطولة', 'After the championship ends')}</span><i>→ {t('الترتيب النهائي', 'final standings')}</i></a>
        <a href="#jr-link"><span>{t('جهاز آخر أو ربط بحساب', 'Another device or account linking')}</span></a>
      </div>
    </figure>
  );
}

const OPEN_DECISIONS = [
  ['OD-1', ['«أفعى الروبوت» معتمدة لعبةً سادسة (C71، الوثيقة v1.23). ما زال مفتوحًا: معادلة نقاطها التنافسية ٠–١٬٠٠٠ لكل مستوى ومقاييس كسر التعادل (U13)، والتحقق منها في الخادم وتوقيتها ومنع تكرار محتواها (U57–U59). نقاطها هنا تجريبية.', 'Robo Snake is approved as the sixth game (C71, document v1.23). Still open: its competitive 0–1,000-per-level formula and tie-break metrics (U13), and its server verification, timing and content repetition (U57–U59). Its points here are samples.']],
  ['OD-2', ['سياسة تغيير الاسم بعد التسجيل: غير معتمدة (§11.3 يوصي بتغييرات محدودة ومسجّلة).', 'Nickname changes after joining: not approved (§11.3 recommends rate-limited, audited changes).']],
  ['OD-3', ['قواعد التفرّد والأسماء المحجوزة والفلترة: توصية في §11.3 وليست قرارًا معتمدًا؛ القائمة هنا مثال.', 'Uniqueness normalisation, reserved names and filtering: a §11.3 recommendation, not approved; the list here is an example.']],
  ['OD-4', ['كيف يبدأ اللاعب جولة بطولة مقابل اللعب العادي، وأين يُعرض حد الجولات اليومي (C24، C59 معتمدان، الواجهة لا).', 'How a player starts a championship round versus ordinary play, and where the daily limit shows (C24 and C59 are approved; the interface is not).']],
  ['OD-5', ['نظام الحسابات وتسجيل الدخول للاعبين المسجّلين (L4) وواجهة الربط: القواعد معتمدة (C17، C33، C38، L7)، والتصميم لا.', 'Player accounts and sign-in (L4) and the linking interface: the rules are approved (C17, C33, C38, L7); the design is not.']],
  ['OD-6', ['معادلات النقاط للألعاب الست كلها (U13): لم تُعتمد أي معادلة، والأرقام هنا تجريبية.', 'Points formulas for all six games (U13): none is approved; the numbers here are samples.']],
  ['OD-7', ['نص إشعار الخصوصية عند التسجيل وطلب الحذف (C44، C57): المكان والصياغة لم يُحسما.', 'The privacy notice at registration and the deletion request (C44, C57): placement and wording are not decided.']],
  ['OD-8', ['الجوائز لا تظهر في شاشات اللاعب (C72). مفتوح: كيف يعرف الفائز بجائزته (إشعار C18 ورمز الاستلام C16) وأين تُنشر شروط البطولة الرسمية (U60).', 'Prizes are not shown on player screens (C72). Open: how a winner learns of their prize (the C18 notice and the C16 claim code) and where the official championship terms are published (U60).']],
];

export default function LeagueJourney() {
  const { t } = useLanguage();
  useArcadeTitle(['رحلة لاعب البطولة — نموذج | RoboTactic', 'Championship player journey — prototype | RoboTactic']);
  const [joinedAs, setJoinedAs] = useState(null);
  return (
    <div className="container jr">
      <header className="jr-head">
        <ArcadeButton to="/arcade" variant="quiet" icon="back" iconClassName="arc-flip-rtl" label={t('العودة إلى الألعاب', 'Back to the Arcade')} />
        <div>
          <p className="arc-overline">{t('تصميم تجربة · للموافقة قبل أي تطوير خلفي', 'UX design · for approval before any backend work')}</p>
          <h1 className="jr-head__title">{t('رحلة لاعب البطولة', 'Championship player journey')}</h1>
          <p className="jr-head__lede">{t('من زائر جديد إلى لاعب في البطولة: يكتشفها، ينضم باسم فريد، يلعب، ويرى نتيجته وترتيبه.', 'From new visitor to championship player: discover, join with a unique nickname, play, and see the result and position.')}</p>
        </div>
        <Badge tone="dev" icon="flask">{t('نموذج أولي · كل البيانات تجريبية', 'Prototype · all data is sample data')}</Badge>
      </header>

      <Diagram />

      <Screen id="jr-1" step={['الخطوة ١', 'Step 1']} title={['يكتشف البطولة من عالم الأركيد', 'Discovers the championship in the Arcade world']}
        purpose={['الكأس على البركة يحمل شارة «انضم»، والروبوت يذكر البطولة، وشريط صغير فوق العالم يقول إنها مباشرة.', 'The trophy on the pond carries a “Join” badge, the mascot mentions the championship, and a small strip over the world says it’s live.']}>
        <DiscoverMap />
      </Screen>

      <Screen id="jr-2" step={['الخطوات ٢–٤', 'Steps 2–4']} title={['يفتح اللوحة، يفهم البطولة، ويرى الدعوة', 'Opens the board, understands the championship, sees the invitation']}
        purpose={['أول ما يراه الزائر الجديد: ما البطولة في أربعة أسطر، وزر انضمام واضح فوق اللوحات الست. بدّل بين الألعاب لترى لوحة كل لعبة.', 'What a new visitor sees first: the championship in four lines, and a clear join button above the six boards. Switch games to see each board.']}
        rules={['C71', 'C49', 'C32', 'C63', 'C66', 'C24', 'C59', 'L9']}>
        <Shell><Invitation onJoin={() => document.getElementById('jr-5')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} /><Board initial="robo-factory" /></Shell>
      </Screen>

      <Screen id="jr-5" step={['الخطوة ٥', 'Step 5']} title={['يختار اسمًا مستعارًا فريدًا', 'Chooses a unique nickname']}
        purpose={['خطوة تسجيل مقصودة بدل حقل مخفي: القواعد ظاهرة وتُفحص أثناء الكتابة، والتوفّر يُعرض قبل التأكيد. الحقول قابلة للتجربة.', 'An intentional registration step instead of a hidden field: rules are visible and checked as you type, and availability shows before confirming. The fields are live.']}
        rules={['C37', 'L3', 'C17']} open={['OD-3', 'OD-7']}>
        <div className="jr-grid jr-grid--4">
          <figure className="jr-state"><figcaption>{t('فارغ', 'Empty')}</figcaption><Shell compact><JoinForm initial="" onConfirm={setJoinedAs} /></Shell></figure>
          <figure className="jr-state"><figcaption>{t('خطأ في القواعد', 'Rule error')}</figcaption><Shell compact><JoinForm initial="ليانNawaf" /></Shell></figure>
          <figure className="jr-state"><figcaption>{t('الاسم محجوز', 'Nickname taken')}</figcaption><Shell compact><JoinForm initial="novabyte" /></Shell></figure>
          <figure className="jr-state"><figcaption>{t('متاح', 'Available')}</figcaption><Shell compact><JoinForm initial={PLAYER_NICK} onConfirm={setJoinedAs} /></Shell></figure>
        </div>
      </Screen>

      <Screen id="jr-6" step={['الخطوة ٦', 'Step 6']} title={['يؤكد وينضم', 'Confirms and joins']}
        purpose={['نجاح واضح، ورمز الاسترداد يظهر مرة واحدة كما تنص C17، ثم يختار لعبته الأولى.', 'A clear success, the recovery code shown once as C17 requires, then the first game.']}
        rules={['C17', 'L3']}>
        <Shell compact><Success nick={joinedAs ?? PLAYER_NICK} /></Shell>
      </Screen>

      <Screen id="jr-7" step={['الخطوة ٧', 'Step 7']} title={['يبدأ جولة بطولة', 'Starts a championship round']}
        purpose={['في صفحة اللعبة: جولة البطولة مميزة عن التدريب، مع حد اليوم ووضع اللعب.', 'On the game page: a championship round set apart from practice, with today’s limit and the mode.']}
        rules={['C24', 'C59', 'L10']} open={['OD-4']}>
        <RoundStart />
      </Screen>

      <Screen id="jr-8" step={['الخطوة ٨', 'Step 8']} title={['يرى نتيجته بعد الجولة', 'Sees the result after the round']}
        purpose={['نقاط الجولة وأفضل نتيجة والمجموع، والترتيب المنشور فقط: الترتيب الجديد يظهر بعد تحديث منتصف الليل، فلا يُعرض ترتيب مُخمَّن.', 'The round’s points, the best and the total, and only the published position: the new position comes with the midnight update, so no guessed rank is shown.']}
        rules={['C66', 'C32', 'L9', 'L10', 'C59']} open={['OD-6']}>
        <div className="jr-grid jr-grid--3">
          <figure className="jr-state"><figcaption>{t('أفضل نتيجة جديدة', 'New best')}</figcaption><div className="jr-dialog"><RoundResult variant="newBest" /></div></figure>
          <figure className="jr-state"><figcaption>{t('لم تتجاوز أفضل نتيجة', 'Not above the best')}</figcaption><div className="jr-dialog"><RoundResult variant="same" /></div></figure>
          <figure className="jr-state"><figcaption>{t('لم ينضم بعد', 'Not joined yet')}</figcaption><div className="jr-dialog"><RoundResult variant="notJoined" /></div></figure>
        </div>
      </Screen>

      <Screen id="jr-9" step={['الخطوة ٩', 'Step 9']} title={['يعود ليتابع تقدّمه', 'Returns to follow their progress']}
        purpose={['يُعرَف اللاعب من هويته كضيف في هذا المتصفح (ليس من التخزين المحلي): اسمه، ترتيبه الخاص في كل لعبة، نقاطه، وطريق واضح للعب.', 'The player is recognised by their guest identity in this browser (not local storage): nickname, private position per game, points, and a clear way to play on.']}
        rules={['C32', 'C55', 'C63', 'C66', 'L5']} open={['OD-2']}>
        <div className="jr-grid jr-grid--3">
          <figure className="jr-state"><figcaption>{t('بلا نتيجة مسجّلة', 'No recorded score')}</figcaption><Shell compact><PlayerStatus scenario="noScore" /></Shell></figure>
          <figure className="jr-state"><figcaption>{t('خارج أفضل ١٠', 'Outside the Top 10')}</figcaption><Shell compact><PlayerStatus scenario="outside" /></Shell></figure>
          <figure className="jr-state"><figcaption>{t('داخل أفضل ١٠ (بعد التحديث)', 'Inside the Top 10 (after the update)')}</figcaption><Shell compact><PlayerStatus scenario="inside" /></Shell></figure>
        </div>
        <figure className="jr-state jr-state--wide"><figcaption>{t('اللوحة بعد التحديث: اللاعب في المركز السادس', 'The board after the update: the player in 6th place')}</figcaption>
          <Shell><Board scores={SCENARIOS.inside} /></Shell>
        </figure>
      </Screen>

      <Screen id="jr-final" step={['بعد النهاية', 'After the end']} title={['الترتيب النهائي', 'Final standings']}
        purpose={['البطولة انتهت: الثلاثة الأوائل في كل لعبة من الست نهائيون، ولا أسهم تغيّر. لا ذكر للجوائز في شاشة اللاعب؛ توزيعها يظهر للمنظّمين فقط تحتها.', 'The championship is over: the Top 3 in each of the six games are final, with no movement arrows. The player screen never mentions prizes; their allocation shows below, for organisers only.']}
        rules={['C49', 'C51', 'C28', 'C72', 'C62']} open={['OD-8']}>
        <Shell final><Board final scores={SCENARIOS.inside} /></Shell>
        <OrganiserPrizes />
      </Screen>

      <Screen id="jr-link" step={['الهوية', 'Identity']} title={['جهاز آخر، وربط النتائج بحساب', 'Another device, and linking results to an account']}
        purpose={['ضمن القواعد المعتمدة فقط: هوية الضيف في المتصفح، والربط يحتاج هذا المتصفح ورمز الاسترداد. تصميم الحسابات نفسها مفتوح.', 'Within the approved rules only: the guest identity is in the browser, and linking needs this browser and the recovery code. The account design itself is open.']}
        rules={['C17', 'C33', 'C38', 'L7', 'C57']} open={['OD-5']}>
        <Linking />
      </Screen>

      <section className="jr-open" aria-labelledby="jr-open-title">
        <h2 id="jr-open-title" className="jr-open__title">{t('قرارات مفتوحة وتعارضات', 'Open decisions and conflicts')}</h2>
        <ul>{OPEN_DECISIONS.map(([id, text]) => <li key={id}><Rule id={id} open /><span>{t(text)}</span></li>)}</ul>
      </section>
    </div>
  );
}
