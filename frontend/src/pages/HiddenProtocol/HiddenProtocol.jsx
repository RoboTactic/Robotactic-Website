import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Logo from '../../components/Logo/Logo';
import { createAudio } from '../../game/hiddenProtocol/audio';
import { MAX_INTEGRITY, STEP, createGame, progressOf, stepGame } from '../../game/hiddenProtocol/engine';
import { LEVELS } from '../../game/hiddenProtocol/levels';
import { completeLevel, emptyProgress, formatSeconds, readProgress, saveProgress } from '../../game/hiddenProtocol/progress';
import { applyEvents, createEffects, createRenderer, updateEffects } from '../../game/hiddenProtocol/render';
import { ENDING, INTRO, SECTORS, WELCOME, createStory, storyStep } from '../../game/hiddenProtocol/story';
import { useLanguage } from '../../services/api/publicContentLanguage';
import GamesSectionControl from './GamesSectionControl';
import './HiddenProtocol.css';

/*
  ROBOTACTIC // HIDDEN PROTOCOL: a hidden platform game inside the site, told as a break-in to a
  system a virus has taken over. All of that is story: text and pictures on this screen only.

  This file is the interface: the terminal screens, the heads-up display, the controls and the loop
  that asks the engine for the next step and the renderer for the next frame. The rules live in
  game/hiddenProtocol/engine.js, the five sectors in levels.js and what the system says in story.js.

  Language: the interface follows the site. In Arabic it is laid out right to left and everything a
  player has to understand is in Arabic; the system's own lines stay in English, as part of the
  look, each with its Arabic meaning beside it. English terms sit in <bdi dir="ltr"> so numbers and
  symbols never flip.

  The game opens over the page the visitor was on (see components/HiddenProtocol). That page stays
  mounted underneath, switched off and out of reach, so leaving the game returns to it as it was.
*/
const TITLE = 'ROBOTACTIC // HIDDEN PROTOCOL';
const INTRO_TEXT = INTRO.map((line) => line.text);
const ENDING_TEXT = ENDING.map((line) => line.text);
// The closing message of the story, in the parts it is drawn with.
const MESSAGE = [{ text: 'تم تحديد موقع جوال الـ ' }, { text: 'Director', latin: true }, { text: ' في ' }, { text: 'قاعة الملك فيصل للمؤتمرات', mark: true }, { text: '.' }];
const MESSAGE_TEXT = MESSAGE.map((part) => part.text).join('');
const CIPHER = { ar: 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي', latin: 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789' };
const STATUS = { boot: 'CONNECTING', menu: 'STANDBY', play: 'ONLINE', paused: 'HELD', complete: 'BREACHED', gameover: 'OFFLINE', ending: 'ROOT' };
const TONE_MARK = { danger: '!', ok: '✓', info: '›' };
const pad = (n) => String(n).padStart(2, '0');
const storage = () => { try { return window.localStorage; } catch { return null; } };
const prefersReducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
// English or numeric text inside an Arabic sentence: kept left to right, whatever surrounds it.
const Ltr = ({ children, className = 'hp-mono' }) => <bdi dir="ltr" lang="en" className={className}>{children}</bdi>;

// Types lines out one after another; with reduced motion they simply appear.
function useTyped(lines, { speed = 26, pause = 420 } = {}) {
  const [state, setState] = useState({ line: 0, chars: 0 });
  const reduced = prefersReducedMotion();
  useEffect(() => {
    if (reduced || state.line >= lines.length) return undefined;
    const full = state.chars >= lines[state.line].length;
    const timer = setTimeout(() => setState(full ? { line: state.line + 1, chars: 0 } : { line: state.line, chars: state.chars + 1 }), full ? pause : speed);
    return () => clearTimeout(timer);
  }, [reduced, state, lines, speed, pause]);
  if (reduced) return { shown: lines, typing: -1, done: true };
  return { shown: lines.map((text, i) => (i < state.line ? text : i === state.line ? text.slice(0, state.chars) : null)), typing: state.line, done: state.line >= lines.length };
}

// A terminal window: the system's lines as they are typed, each with its meaning once it is complete.
function Terminal({ lines, typed, arabic, title }) {
  return (
    <div className="hp-term" dir="ltr" lang="en" aria-hidden="true">
      <p className="hp-term__bar"><i /><i /><i /><span>{title}</span></p>
      {typed.shown.map((text, i) => text !== null && (
        <p key={lines[i].text} className={`hp-line hp-line--${lines[i].tone}`}>
          <span className="hp-line__mark">{TONE_MARK[lines[i].tone]}</span>
          <span>{text}{typed.typing === i && <i className="hp-caret" />}</span>
          {arabic && text.length === lines[i].text.length && <span className="hp-line__ar" lang="ar" dir="rtl">{lines[i].ar}</span>}
        </p>
      ))}
    </div>
  );
}

function Boot({ onDone, arabic, t }) {
  const typed = useTyped(INTRO_TEXT, { speed: 22, pause: 340 });
  const scanned = typed.shown.filter((text, i) => text !== null && text.length === INTRO_TEXT[i].length).length;
  useEffect(() => {
    if (!typed.done) return undefined;
    const timer = setTimeout(onDone, prefersReducedMotion() ? 2600 : 1900);
    return () => clearTimeout(timer);
  }, [typed.done, onDone]);
  return (
    <section className={`hp-panel hp-boot${scanned >= 3 && scanned < 5 ? ' is-alert' : ''}`} aria-label={t('جارٍ الاتصال بـ Hidden Protocol', 'Connecting to Hidden Protocol')}>
      <Terminal lines={INTRO} typed={typed} arabic={arabic} title="remote://unknown-host · session 01" />
      <p className="hp-scan" aria-hidden="true">
        <Ltr>SECURITY LAYERS</Ltr>
        {LEVELS.map((level, i) => <i key={level.id} className={i < scanned ? (scanned >= 5 ? 'is-open' : 'is-found') : ''}>{pad(level.id)}</i>)}
      </p>
      {typed.done && (
        <p className="hp-welcome">
          <Ltr className="hp-mono hp-welcome__text">{WELCOME.text}</Ltr>
          {arabic && <span className="hp-welcome__ar">{WELCOME.ar}</span>}
        </p>
      )}
      <button type="button" className="hp-btn hp-btn--ghost" onClick={onDone}>{t('تخطَّ المقدمة', '[ SKIP ]')}</button>
    </section>
  );
}

// The final message, decrypted in place: every letter starts as cipher text and settles from the first to the last.
function SecretMessage({ audio, onDone, arabic }) {
  const total = MESSAGE_TEXT.length;
  const [state, setState] = useState(() => ({ shown: prefersReducedMotion() ? total : 0, tick: 0 }));
  const complete = state.shown >= total;
  useEffect(() => {
    if (complete) { onDone(); return undefined; }
    const timer = setTimeout(() => {
      if (state.tick % 3 === 0) audio.play('type');
      setState({ shown: state.tick > 8 && state.tick % 2 === 0 ? state.shown + 1 : state.shown, tick: state.tick + 1 });
    }, 45);
    return () => clearTimeout(timer);
  }, [state, complete, audio, onDone]);
  let offset = 0;
  return (
    <div className={`hp-message${complete ? ' is-complete' : ''}`}>
      <p className="hp-message__tag">{arabic ? '[ رسالة مفكوكة التشفير · نص قصصي داخل اللعبة ]' : <Ltr>[ DECRYPTED TRANSMISSION · STORY TEXT ]</Ltr>}</p>
      <p className="hp-message__text" lang="ar" dir="rtl" aria-hidden="true">
        {MESSAGE.map((part) => {
          const start = offset;
          offset += part.text.length;
          const glyphs = part.latin ? CIPHER.latin : CIPHER.ar;
          const text = [...part.text].map((char, i) => (start + i < state.shown || char === ' ' ? char : glyphs[(state.tick * 7 + (start + i) * 13) % glyphs.length])).join('');
          const clear = start + part.text.length <= state.shown;
          if (part.mark) return <mark key={part.text} className={clear ? 'is-clear' : ''}>{text}</mark>;
          if (part.latin) return <bdi key={part.text} lang="en" dir="ltr">{text}</bdi>;
          return <span key={part.text}>{text}</span>;
        })}
      </p>
    </div>
  );
}

function Ending({ audio, onReplay, onExit, arabic, t }) {
  const [stage, setStage] = useState(0); // 0 the system lines, 1 the message, 2 the sign-off
  const typed = useTyped(ENDING_TEXT, { speed: 34, pause: 620 });
  useEffect(() => {
    if (!typed.done) return undefined;
    const timer = setTimeout(() => { setStage(1); audio.play('message'); }, prefersReducedMotion() ? 0 : 800);
    return () => clearTimeout(timer);
  }, [typed.done, audio]);
  const messageDone = useCallback(() => {
    setTimeout(() => { setStage((current) => { if (current < 2) audio.play('complete'); return 2; }); }, prefersReducedMotion() ? 0 : 1300);
  }, [audio]);
  return (
    <section className="hp-ending" aria-labelledby="hp-ending-title">
      <h2 id="hp-ending-title" className="hp-sr">{t('تم فتح النظام بنجاح', 'Root access granted')}</h2>
      <Terminal lines={ENDING} typed={typed} arabic={arabic} title="root@hidden-protocol · final layer" />
      {/* What a screen reader hears: each part once, whole, instead of letter by letter. */}
      <p className="hp-sr" aria-live="polite">{typed.done ? ENDING.map((line) => (arabic ? line.ar : line.text)).join(' ') : ''}</p>
      <p className="hp-sr" aria-live="polite" lang="ar" dir="rtl">{stage >= 1 ? MESSAGE_TEXT : ''}</p>
      {stage >= 1 && <SecretMessage audio={audio} onDone={messageDone} arabic={arabic} />}
      {stage >= 2 && (
        <div className="hp-signoff">
          <p className="hp-signoff__done"><Ltr>MISSION COMPLETE</Ltr></p>
          <p className="hp-signoff__welcome">{arabic ? 'تم فتح النظام بنجاح.' : <Ltr>WELCOME TO ROBOTACTIC.</Ltr>}</p>
          <Logo layout="stacked" markHeight={96} className="hp-signoff__logo" />
          <div className="hp-actions">
            <button type="button" className="hp-btn hp-btn--primary" onClick={onReplay}>{t('العب من جديد', '[ PLAY AGAIN ]')}</button>
            <button type="button" className="hp-btn" onClick={onExit}>{t('العودة إلى الموقع', '[ RETURN TO SITE ]')}</button>
          </div>
        </div>
      )}
    </section>
  );
}

export default function HiddenProtocol({ onExit }) {
  const { language, dir, t } = useLanguage();
  const arabic = language !== 'en';
  const [progress, setProgress] = useState(() => { const store = storage(); return store ? readProgress(store, LEVELS.length) : emptyProgress(); });
  const [screen, setScreen] = useState('boot'); // boot | menu | play | paused | complete | gameover | ending
  const [levelIndex, setLevelIndex] = useState(() => Math.min(LEVELS.length, progress.unlocked) - 1);
  const [run, setRun] = useState(0);
  const [hud, setHud] = useState({ cores: 0, keys: 0, integrity: MAX_INTEGRITY, progress: 0, doors: true, firewallA: true, firewallB: true });
  const [log, setLog] = useState(null); // the system's latest line: { text, ar, tone, id }
  const [result, setResult] = useState(null);
  const [muted, setMuted] = useState(progress.muted);
  const [glitch, setGlitch] = useState(false);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [returnFocus] = useState(() => document.activeElement);
  const shellRef = useRef(null);
  const canvasRef = useRef(null);
  const stageRef = useRef(null);
  const rendererRef = useRef(null);
  const gameRef = useRef(null);
  const storyRef = useRef(createStory());
  const fxRef = useRef(createEffects());
  const inputRef = useRef({ left: false, right: false, jump: false, jumpPressed: false });
  const screenRef = useRef(screen);
  const levelIndexRef = useRef(levelIndex);
  const progressRef = useRef(progress);
  const screenSince = useRef(0);
  const logId = useRef(0);
  screenRef.current = screen;
  levelIndexRef.current = levelIndex;
  progressRef.current = progress;
  const audio = useMemo(() => createAudio(), []);
  const level = LEVELS[levelIndex];
  const sector = SECTORS[level.id];
  const defenses = useMemo(() => ({ lock: level.totals.keys > 0, firewallA: level.grid.some((row) => row.includes('W')), firewallB: level.grid.some((row) => row.includes('w')) }), [level]);
  const playing = screen === 'play' || screen === 'paused' || screen === 'complete' || screen === 'gameover';

  const persist = useCallback((next) => { setProgress(next); const store = storage(); if (store) saveProgress(store, next); }, []);
  const flashGlitch = useCallback(() => { if (prefersReducedMotion()) return; setGlitch(true); setTimeout(() => setGlitch(false), 520); }, []);
  const openMenu = useCallback(() => { setScreen('menu'); setLog(null); }, []);
  const leaveBoot = useCallback(() => { flashGlitch(); setScreen('menu'); }, [flashGlitch]);
  // A level can end while the jump key is still held; its release must not press the button that just took focus.
  useEffect(() => { screenSince.current = performance.now(); }, [screen]);
  const settled = (action) => () => { if (performance.now() - screenSince.current > 450) action(); };

  // While the game is open it owns the window: the site underneath is switched off, and switched back on when the game closes.
  useEffect(() => {
    const site = document.getElementById('root');
    const previousTitle = document.title;
    const previousOverflow = document.body.style.overflow;
    document.title = TITLE;
    document.body.style.overflow = 'hidden';
    document.documentElement.classList.add('hp-active');
    if (site) site.inert = true;
    shellRef.current?.focus({ preventScroll: true });
    return () => {
      document.title = previousTitle;
      document.body.style.overflow = previousOverflow;
      document.documentElement.classList.remove('hp-active');
      if (site) site.inert = false;
      audio.close();
      if (returnFocus?.isConnected) returnFocus.focus?.({ preventScroll: true });
    };
  }, [audio, returnFocus]);
  useEffect(() => { audio.setMuted(muted); }, [audio, muted]);

  // The canvas keeps whole pixels at any window size and pixel density.
  useEffect(() => {
    const renderer = createRenderer(canvasRef.current);
    rendererRef.current = renderer;
    const fit = () => { renderer.resize(); if (gameRef.current) renderer.draw(gameRef.current, LEVELS[levelIndexRef.current], fxRef.current); };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(stageRef.current);
    return () => observer.disconnect();
  }, []);

  const startLevel = useCallback((index) => {
    audio.unlock();
    audio.startAmbient();
    audio.play('transition');
    gameRef.current = createGame(LEVELS[index]);
    storyRef.current = createStory();
    fxRef.current = createEffects();
    inputRef.current = { left: false, right: false, jump: false, jumpPressed: false };
    setHud({ cores: 0, keys: 0, integrity: MAX_INTEGRITY, progress: 0, doors: LEVELS[index].totals.keys === 0, firewallA: true, firewallB: true });
    setLog(null);
    setLevelIndex(index);
    setResult(null);
    setRun((n) => n + 1);
    setScreen('play');
    stageRef.current?.focus({ preventScroll: true }); // so Space jumps instead of pressing the last button again
    flashGlitch();
  }, [audio, flashGlitch]);

  // The loop: fixed steps of game time, one frame drawn per display refresh. It runs only while the game is being played.
  useEffect(() => {
    if (screen !== 'play') return undefined;
    const game = gameRef.current;
    const current = LEVELS[levelIndex];
    const reduced = prefersReducedMotion();
    const dev = import.meta.env.DEV ? window.__hiddenProtocol : null; // tests may drive the input, in development only
    let frame = 0;
    let last = performance.now();
    let pending = 0;
    let shownHud = '';
    const tick = (now) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      pending += dt;
      let said = null;
      while (pending >= STEP && game.state === 'play') {
        const from = game.events.length;
        stepGame(game, current, dev?.driver ? dev.driver(game) : inputRef.current, STEP);
        inputRef.current.jumpPressed = false;
        said = storyStep(storyRef.current, current, game, game.events.slice(from)).at(-1) || said;
        pending -= STEP;
      }
      if (said) { logId.current += 1; setLog({ ...said, id: logId.current }); if (said.tone === 'danger') audio.play('alert'); }
      if (game.events.length) { applyEvents(fxRef.current, game.events, game); game.events.forEach((event) => audio.play(event)); game.events.length = 0; }
      updateEffects(fxRef.current, game, current, dt, reduced);
      rendererRef.current.draw(game, current, fxRef.current);
      const key = `${game.cores}|${game.keys}|${game.integrity}|${game.doorsOpen}|${game.firewallA}|${game.firewallB}|${Math.round(progressOf(game, current) * 40)}`;
      if (key !== shownHud) { shownHud = key; setHud({ cores: game.cores, keys: game.keys, integrity: game.integrity, progress: progressOf(game, current), doors: game.doorsOpen, firewallA: game.firewallA, firewallB: game.firewallB }); }
      if (game.state === 'complete') {
        const finished = { seconds: game.t, hits: game.deaths };
        setResult(finished);
        persist(completeLevel(progressRef.current, current.id, finished, LEVELS.length));
        setScreen(current.id === LEVELS.length ? 'ending' : 'complete');
        return;
      }
      if (game.state === 'gameover') { setScreen('gameover'); return; }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [screen, levelIndex, run, audio, persist]);

  // Keyboard, and a pause whenever the tab is hidden.
  useEffect(() => {
    const keys = { ArrowLeft: 'left', a: 'left', A: 'left', ArrowRight: 'right', d: 'right', D: 'right', ' ': 'jump', ArrowUp: 'jump', w: 'jump', W: 'jump' };
    const onKey = (event) => {
      const down = event.type === 'keydown';
      const action = keys[event.key];
      if (action && screenRef.current === 'play') {
        event.preventDefault();
        if (action === 'jump' && down && !inputRef.current.jump) inputRef.current.jumpPressed = true;
        inputRef.current[action] = down;
        return;
      }
      if (!down || event.repeat) return;
      if ((event.key === 'p' || event.key === 'P' || event.key === 'Escape') && (screenRef.current === 'play' || screenRef.current === 'paused')) { event.preventDefault(); setScreen((s) => (s === 'play' ? 'paused' : 'play')); }
      else if ((event.key === 'r' || event.key === 'R') && ['play', 'paused', 'gameover'].includes(screenRef.current)) startLevel(levelIndexRef.current);
    };
    const onHidden = () => { if (document.hidden && screenRef.current === 'play') setScreen('paused'); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    document.addEventListener('visibilitychange', onHidden);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKey); document.removeEventListener('visibilitychange', onHidden); };
  }, [startLevel]);
  useEffect(() => {
    if (screen !== 'play') Object.assign(inputRef.current, { left: false, right: false, jump: false, jumpPressed: false });
    if (screen === 'gameover' || screen === 'menu') audio.stopAmbient();
  }, [screen, audio]);

  // Development only: lets a test read the game and drive its input. Not part of production builds.
  useEffect(() => {
    if (!import.meta.env.DEV) return undefined;
    window.__hiddenProtocol = { game: () => gameRef.current, level: () => LEVELS[levelIndexRef.current], screen: () => screenRef.current, driver: null };
    return () => { delete window.__hiddenProtocol; };
  }, []);

  const touch = (action) => ({
    onPointerDown: (event) => { event.preventDefault(); event.currentTarget.setPointerCapture?.(event.pointerId); audio.unlock(); if (action === 'jump' && !inputRef.current.jump) inputRef.current.jumpPressed = true; inputRef.current[action] = true; },
    onPointerUp: () => { inputRef.current[action] = false; },
    onPointerCancel: () => { inputRef.current[action] = false; },
    onLostPointerCapture: () => { inputRef.current[action] = false; },
    onContextMenu: (event) => event.preventDefault(),
  });
  const toggleMute = () => { const next = !muted; setMuted(next); persist({ ...progressRef.current, muted: next }); if (!next) { audio.unlock(); audio.play('ui'); } };
  const wipe = () => { if (!confirmWipe) { setConfirmWipe(true); return; } persist({ ...emptyProgress(), muted }); setLevelIndex(0); setConfirmWipe(false); };
  const announcement = {
    boot: t('جارٍ الاتصال بـ Hidden Protocol.', 'Connecting to Hidden Protocol.'),
    complete: t(`تم اختراق القطاع ${level.id}.`, `Sector ${level.id} breached.`),
    gameover: t('انقطع الاتصال.', 'Connection lost.'),
    paused: t('اللعبة متوقفة مؤقتًا.', 'Paused.'),
  }[screen] || (screen === 'play' && log ? (arabic ? log.ar : log.text) : '');
  const chip = (open, openText, shutText) => <span className={`hp-chip__state ${open ? 'is-open' : 'is-shut'}`}>{open ? openText : shutText}</span>;
  const tone = screen === 'play' && log ? log.tone : '';

  return createPortal(
    <div ref={shellRef} className={`hp${glitch ? ' is-glitch' : ''}${level.id >= 3 && playing ? ' is-corrupt' : ''}`} lang={language} dir={dir} data-tone={tone || undefined}
      role="dialog" aria-modal="true" aria-label={t('Hidden Protocol: لعبة منصات سرية من RoboTactic', 'RoboTactic Hidden Protocol, a platform game')} tabIndex={-1}>
      <header className="hp-hud">
        <div className="hp-hud__row">
          <p className="hp-hud__title"><Ltr>{TITLE}</Ltr></p>
          <div className="hp-hud__buttons">
            {(screen === 'play' || screen === 'paused') && <button type="button" className="hp-btn hp-btn--small" onClick={() => setScreen(screen === 'play' ? 'paused' : 'play')} aria-pressed={screen === 'paused'}>{screen === 'paused' ? t('متابعة', 'RESUME') : t('إيقاف', 'PAUSE')}</button>}
            {playing && <button type="button" className="hp-btn hp-btn--small" onClick={() => startLevel(levelIndex)}>{t('إعادة', 'RESTART')}</button>}
            <button type="button" className="hp-btn hp-btn--small" onClick={toggleMute} aria-pressed={muted} aria-label={muted ? t('الصوت مكتوم. شغّل الصوت', 'Sound is off. Turn sound on') : t('الصوت يعمل. اكتم الصوت', 'Sound is on. Mute')}>{muted ? t('الصوت: مكتوم', 'SOUND OFF') : t('الصوت: يعمل', 'SOUND ON')}</button>
            <button type="button" className="hp-btn hp-btn--small" onClick={onExit} aria-label={t('الخروج إلى الموقع', 'Exit to site')}><span>{t('خروج', 'EXIT')}<span className="hp-long">{t(' إلى الموقع', ' TO SITE')}</span></span></button>
          </div>
        </div>
        {playing && (
          <>
            <dl className="hp-hud__stats">
              <div><dt>{t('المشغّل', 'PLAYER')}</dt><dd><Ltr>OPERATOR_01</Ltr></dd></div>
              <div><dt>{arabic ? 'حالة النظام' : <><span className="hp-long">SYSTEM </span>STATUS</>}</dt><dd className={`hp-status hp-status--${screen}`}><i aria-hidden="true" /><Ltr>{STATUS[screen]}</Ltr></dd></div>
              <div className="hp-hud__wide"><dt>{arabic ? 'القطاع الحالي' : <><span className="hp-long">CURRENT </span>SECTOR</>}</dt><dd><Ltr>{pad(level.id)} · {level.name}</Ltr></dd></div>
              <div><dt>{arabic ? 'مستوى الحماية' : <>SECURITY<span className="hp-long"> LEVEL</span></>}</dt><dd><Ltr>{level.security}</Ltr></dd></div>
              <div><dt>{arabic ? 'نوى البيانات' : <><span className="hp-long">DATA </span>CORES</>}</dt><dd><Ltr>{pad(hud.cores)} / {pad(level.totals.cores)}</Ltr></dd></div>
              {level.totals.keys > 0 && <div><dt>{t('المفاتيح', 'KEYS')}</dt><dd><Ltr>{pad(hud.keys)} / {pad(level.totals.keys)}</Ltr></dd></div>}
              <div><dt>{t('السلامة', 'INTEGRITY')}</dt><dd className={`hp-integrity${hud.integrity === 1 ? ' is-critical' : ''}`}><span className="hp-sr">{t(`${hud.integrity} من ${MAX_INTEGRITY}`, `${hud.integrity} of ${MAX_INTEGRITY}`)}</span>{Array.from({ length: MAX_INTEGRITY }, (_, i) => <i key={i} className={i < hud.integrity ? 'is-on' : ''} aria-hidden="true" />)}</dd></div>
              <div className="hp-hud__wide hp-hud__progress"><dt>{t('التقدم', 'PROGRESS')}</dt><dd><span className="hp-bar" role="progressbar" aria-label={t('التقدم في القطاع', 'Sector progress')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(hud.progress * 100)}><i style={{ inlineSize: `${Math.round(hud.progress * 100)}%` }} /></span></dd></div>
            </dl>
            {/* Security indicators: what still stands between the operator and the exit. */}
            <ul className="hp-chips" aria-label={t('مؤشرات الحماية', 'Security indicators')}>
              {defenses.lock && <li className="hp-chip">{t('القفل', 'LOCK')}: {chip(hud.doors, t('مفتوح', 'OPEN'), t('مغلق', 'SEALED'))}</li>}
              {defenses.firewallA && <li className="hp-chip">{t('الجدار الناري', 'FIREWALL')}{defenses.firewallB && <Ltr> A</Ltr>}: {chip(!hud.firewallA, t('سقط', 'DOWN'), t('نشط', 'ACTIVE'))}</li>}
              {defenses.firewallB && <li className="hp-chip">{t('الجدار الناري', 'FIREWALL')}<Ltr> B</Ltr>: {chip(!hud.firewallB, t('سقط', 'DOWN'), t('نشط', 'ACTIVE'))}</li>}
              <li className="hp-chip">{t('المخرج', 'EXIT')}: {chip(hud.cores === level.totals.cores, t('مفتوح', 'OPEN'), t('مقفل', 'LOCKED'))}</li>
            </ul>
            {/* The system's latest line: red when it pushes back, green when a breach works, cyan for data. */}
            <p className={`hp-log hp-log--${log ? log.tone : 'idle'}`} aria-hidden="true">
              <span className="hp-log__mark">{log ? TONE_MARK[log.tone] : '·'}</span>
              <Ltr className="hp-mono hp-log__text" key={log?.id ?? 'idle'}>{log ? log.text : 'MONITORING CONNECTION...'}</Ltr>
              {arabic && <span className="hp-log__ar">{log ? log.ar : 'الاتصال تحت المراقبة…'}</span>}
            </p>
          </>
        )}
      </header>

      <main ref={stageRef} className="hp-stage" tabIndex={-1}>
        <canvas ref={canvasRef} className="hp-canvas" role="img" aria-label={t(`القطاع ${level.id}: ${level.name}`, `Sector ${level.id}: ${level.name}`)} hidden={!playing} />
        {playing && <div className="hp-crt" aria-hidden="true" />}
        {playing && log && <div key={log.id} className={`hp-pulse hp-pulse--${log.tone}`} aria-hidden="true" />}

        {screen === 'boot' && <Boot onDone={leaveBoot} arabic={arabic} t={t} />}

        {screen === 'menu' && (
          <section className="hp-panel hp-menu" aria-labelledby="hp-menu-title">
            <h1 id="hp-menu-title" className="hp-menu__title"><span className="hp-menu__kicker"><Ltr>ROBOTACTIC //</Ltr></span> <Ltr>HIDDEN PROTOCOL</Ltr></h1>
            <p className="hp-menu__lead">{t('اختر المرحلة التي تريد اختراقها.', 'Choose the sector you want to breach.')}</p>
            <ol className="hp-sectors">
              {LEVELS.map((entry, index) => {
                const open = entry.id <= progress.unlocked;
                const best = progress.best[entry.id];
                return (
                  <li key={entry.id}>
                    <button type="button" className={`hp-sector${index === levelIndex ? ' is-selected' : ''}`} disabled={!open} aria-pressed={index === levelIndex} onClick={() => { setLevelIndex(index); audio.unlock(); audio.play('ui'); }}>
                      <Ltr className="hp-mono hp-sector__id">{pad(entry.id)}</Ltr>
                      <Ltr className="hp-mono hp-sector__name">{open ? entry.name : 'ENCRYPTED'}</Ltr>
                      <span className="hp-sector__state">{!open ? t('مقفل', 'LOCKED') : best ? <>{t('تم الاختراق', 'CLEARED')} <Ltr>{formatSeconds(best.seconds)}</Ltr></> : t('مفتوح', 'OPEN')}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
            <div className="hp-help">
              <p className="hp-help__brief"><Ltr>{pad(level.id)} · {level.name}</Ltr> {t(sector.brief)}</p>
              <p>{t(level.hint)}</p>
              <p>{arabic
                ? <>تحرّك باستخدام الأسهم أو <Ltr>A</Ltr> و<Ltr>D</Ltr>. اضغط <Ltr>Space</Ltr> أو السهم الأعلى للقفز. <Ltr>P</Ltr> للإيقاف المؤقت و<Ltr>R</Ltr> لإعادة المرحلة. على الجوال: أزرار اللمس أسفل الشاشة، وأدر الجهاز أفقيًا لشاشة أكبر.</>
                : 'Move with the arrow keys or A and D. Press Space or Up to jump. P pauses and R restarts the sector. On a phone: the touch buttons below the screen; turn it sideways for a bigger view.'}</p>
            </div>
            <div className="hp-actions">
              <button type="button" className="hp-btn hp-btn--primary" onClick={() => startLevel(levelIndex)}>{arabic ? <>ابدأ اختراق القطاع <Ltr>{pad(level.id)}</Ltr></> : `[ BREACH SECTOR ${pad(level.id)} ]`}</button>
              {(progress.unlocked > 1 || progress.finished) && <button type="button" className="hp-btn" onClick={wipe}>{confirmWipe ? t('تأكيد: امسح كل التقدم', '[ CONFIRM: ERASE PROGRESS ]') : t('ابدأ من جديد', '[ START OVER ]')}</button>}
            </div>
            {/* Super Admin only (shown to nobody else): the website's Games section, the Dashboard's own setting. */}
            <GamesSectionControl t={t} />
          </section>
        )}

        {screen === 'paused' && (
          <section className="hp-overlay" aria-labelledby="hp-paused-title">
            <h2 id="hp-paused-title"><Ltr>// CONNECTION HELD</Ltr></h2>
            {arabic && <p>الاتصال معلّق. اللعبة متوقفة مؤقتًا.</p>}
            <div className="hp-actions">
              <button type="button" className="hp-btn hp-btn--primary" onClick={() => setScreen('play')} autoFocus>{t('متابعة', '[ RESUME ]')}</button>
              <button type="button" className="hp-btn" onClick={() => startLevel(levelIndex)}>{t('أعد القطاع', '[ RESTART SECTOR ]')}</button>
              <button type="button" className="hp-btn" onClick={openMenu}>{t('قائمة القطاعات', '[ SECTOR LIST ]')}</button>
            </div>
          </section>
        )}
        {screen === 'gameover' && (
          <section className="hp-overlay hp-overlay--danger" aria-labelledby="hp-over-title">
            <h2 id="hp-over-title"><Ltr>// CONNECTION LOST</Ltr></h2>
            <p>{arabic ? <>انتهت سلامتك وقطع النظام اتصالك في القطاع <Ltr>{pad(level.id)}</Ltr>.</> : `INTEGRITY 00 · SECTOR ${pad(level.id)} REJECTED THE OPERATOR`}</p>
            <div className="hp-actions">
              <button type="button" className="hp-btn hp-btn--primary" onClick={settled(() => startLevel(levelIndex))} autoFocus>{t('أعد المحاولة', '[ RETRY SECTOR ]')}</button>
              <button type="button" className="hp-btn" onClick={settled(openMenu)}>{t('قائمة القطاعات', '[ SECTOR LIST ]')}</button>
            </div>
          </section>
        )}
        {screen === 'complete' && result && (
          <section className="hp-overlay hp-overlay--ok" aria-labelledby="hp-done-title">
            <h2 id="hp-done-title"><Ltr>// SECTOR {pad(level.id)} BREACHED</Ltr></h2>
            <p>{arabic
              ? <>تم اختراق طبقة الحماية. الوقت <Ltr>{formatSeconds(result.seconds)}</Ltr> · الإصابات <Ltr>{pad(result.hits)}</Ltr> · نوى البيانات <Ltr>{pad(level.totals.cores)} / {pad(level.totals.cores)}</Ltr></>
              : `TIME ${formatSeconds(result.seconds)} · HITS ${pad(result.hits)} · DATA CORES ${pad(level.totals.cores)} / ${pad(level.totals.cores)}`}</p>
            <div className="hp-actions">
              <button type="button" className="hp-btn hp-btn--primary" onClick={settled(() => startLevel(levelIndex + 1))} autoFocus>{arabic ? <>القطاع التالي: <Ltr>{LEVELS[levelIndex + 1].name}</Ltr></> : `[ NEXT: ${LEVELS[levelIndex + 1].name} ]`}</button>
              <button type="button" className="hp-btn" onClick={settled(openMenu)}>{t('قائمة القطاعات', '[ SECTOR LIST ]')}</button>
            </div>
          </section>
        )}
        {screen === 'ending' && <Ending audio={audio} arabic={arabic} t={t} onReplay={() => { setLevelIndex(0); openMenu(); }} onExit={onExit} />}
      </main>

      {screen === 'play' && (
        <div className="hp-touch" dir="ltr">
          <div className="hp-touch__move">
            <button type="button" className="hp-pad" aria-label={t('تحرّك يسارًا', 'Move left')} {...touch('left')}>◀</button>
            <button type="button" className="hp-pad" aria-label={t('تحرّك يمينًا', 'Move right')} {...touch('right')}>▶</button>
          </div>
          <button type="button" className="hp-pad hp-pad--jump" aria-label={t('اقفز', 'Jump')} {...touch('jump')}>▲</button>
        </div>
      )}
      <p className="hp-sr" role="status">{announcement}</p>
    </div>,
    document.body,
  );
}
