# RoboTactic Arcade: test record

## Current testing criteria (product owner, 14 December 2026)

These apply from 14 December 2026. The sections below are a dated record and keep the criteria of
their time; where they differ, this section wins.

- **Touch targets:** every button and control at least 44 × 44 CSS px (the project standard in
  `AGENTS.md`), judged by the real tap area: a smaller drawn control counts when its tap area reaches
  44 px (for example Robo Factory's Clear pill on tablets, 30 px drawn, 48 px to tap). Larger
  targets measured in older runs (48 px) are results, not a requirement.
- **Robot size:** no minimum. Robo Factory's robot follows the responsive layout (on a 320 × 568
  phone it is about 31 px, about 37–49 px on other phones, about 68–76 px on a portrait tablet); it
  must stay readable, inside the scene and under its machine.
- **Orientation:** Robo Factory is played in portrait and in landscape, Practice and League alike,
  with no rotate screen; turning the device during a shift or a League round must keep the round's
  state. Robo Pairs and Face Lab keep the rotate screen (D13).
- **Fit:** at 320 × 568, 360 × 740, 375 × 667, 390 × 844, 430 × 932 and 768 × 1024 in portrait the
  whole Robo Factory shift (machines, buttons and coach line) stays on one screen with no sideways
  scrolling, in Arabic and English, with one or two robots on the belt; desktop and landscape keep
  their own layouts.
- **Level names:** players see Trainee, Expert, Professional, Legend, Engineer; the sections below
  name levels by their unchanged ids (`engineer` is shown as Expert, `expert` as Professional,
  `master` as Legend, `legend` as Engineer; see "Level names" in `README.md`).
- **Superseded:** the Phase 5 criteria below (*Robo Factory visual redesign (Phase 5)* and *Phase 5
  review round 2*): a robot of at least 95 px on portrait phones 664 px tall or more (194 px on
  desktops 790 px tall or more, 75–80 px at 568 × 320) and every control at least 48 × 48 px. Phase
  5's screen itself was replaced by Nawaf's design on 3 December 2026 (`games/factory/DESIGN.md`).

Phase 4 (Robo Factory) results are at the end, after Phase 2 and Phase 3.

Results of the Phase 2 run, on 29 Nov 2026, against the `feature/robotactic-arcade` worktree and
its dev server at `http://127.0.0.1:5176`. The browser scripts and their saved output (JSON, logs,
screenshots) are kept outside the repository in `../robotactic-arcade-qa/`, next to this worktree.

## Unit tests (`npm run test:frontend`)

77 of 77 pass: the site's 39 existing tests and 38 Arcade tests.

| File | Covers |
| --- | --- |
| `domain/progress.test.js` | unlocking per game, best stars and bests per level, Phase 1 records still readable, validation of untrusted saved data (types, unknown keys, markup, prototype keys), reset, result summaries |
| `state/arcadeStore.test.js` | first visit, reload persistence, corrupted text, storage that throws on read or write, missing storage, listeners, a second tab |
| `games/pairs/rules.test.js` | deck sizes, seeded and uniform shuffle, preview, match/miss/third-card rules, ignored inputs, win, star targets, and simulated players (fairness of both target sets) |
| `services/services.test.js` | seeded randomness, pausable stopwatch, time format, Arabic and English plurals |
| `dev/devTools.test.js` | the developer tool needs both the dev server and the explicit switch |

Also passing: backend tests 31/31, worker tests 2/2, `npm run typecheck:config`, and `npm run build`
(Cloudflare production build). The Arcade's own download is about 26.5 KB of code and 6.3 KB of styles,
gzipped.

## Robo Pairs, end to end in a real browser: 43 of 43 pass

Script: `robotactic-arcade-qa/scripts/qa-pairs.mjs`. It sends real mouse, keyboard and touch input
through Chrome DevTools. Its "players" learn cards only by turning them, as a person would.

1. Sheet: Engineer and Expert start locked
2. A locked level URL shows how to unlock it, not a game
3. The Trainee preview shows all 12 cards; the footer is hidden during play
4. After 2 s the cards turn over, no faces stay in the page, and the clock waits for the first flip
5. A miss marks both cards (ring + ✕), the mascot thinks, and the miss is announced
6. The missed pair turns back after about 0.9 s and its faces leave the page
7. The clock runs after the first flip
8. Escape pauses: modal dialog, focus on Resume, board blurred, clock stopped, mascot screen off
9. Escape again resumes
10. Trainee won: the results dialog opens with focus on its main action
11. Trainee stars match the targets for the moves played
12. The Trainee result is saved with best moves and time; the Engineer unlock is announced
13. Next level opens Engineer (no preview) as a fresh round
14. Engineer won, with stars that match its targets
15. Expert: 24 cards in 6 columns on desktop
16. Expert won; no Next level after the last level
17. A worse replay keeps the best stars and best moves
18. Play again starts a fresh round (preview, 0 moves)
19. Hub totals follow the saved Robo Pairs stars; the Pairs card no longer says "in development"
20. Back during a round asks before leaving
21. Leaving clears the clock interval and the pending miss and preview timers; the page isn't left inert; the footer comes back
22. Five restarts leave exactly one clock running
23. Browser Back during a round leaves cleanly (no timers, no stuck dialog)
24. Arabic: Tab enters the board once; arrows follow the reading direction; Home and End stay in the row
25. Arabic: a full Trainee round played with the keyboard only
26. English: Tab enters the board once; arrows follow the reading direction; Home and End stay in the row
27. English: a full Trainee round played with the keyboard only
28. Arabic phone 390×844: Expert uses 4 columns, the whole board is on screen, the mascot is below it, all targets are at least 48 px
29. English phone 390×844: the same checks as 28
30. Touch: a tap turns a card
31. Touch: a full Trainee round played by tapping
32. 320×568: no sideways scroll, cards at least 48 px, the mascot never over the board
33. 375×667: the same checks as 32
34. 768×1024: the same checks as 32
35. 1024×768: the same checks as 32
36. 1280×800: the same checks as 32
37. System reduced motion: a card turns with no running animation
38. Hiding the tab pauses an unfinished round
39. Switching language mid-round keeps the round (moves, turned card) and switches to RTL
40. Blocked storage: the round still finishes and the results say it wasn't saved
41. Storage full on save: the results say it wasn't saved
42. Placeholder pages show no developer tool on a normal dev-server visit
43. No runtime errors or React warnings during the whole run

## Other checks

- **Developer tool:**
  - It is absent from the normal dev server.
  - It is present only with `VITE_ARCADE_DEVTOOLS=true`.
  - It is absent from a production build, even with that variable set.
- **Assets:**
  - The mascot master files pass their `CHECKSUMS.txt`.
  - The six layer copies in `assets/mascot/` are byte-identical to the approved set.

## Not covered yet

- Full site navigation with the backend running: the local API wasn't started.
- Real phones (iPhone Safari, Android Chrome) and VoiceOver.
- Firefox and Safari on desktop.

---

# Phase 3: Face Lab (count-only on all three levels)

**Star target change:** Trainee's 3★ target is now 4 checks or fewer (2★ at 5 or fewer, 1★ above
that), approved by the product owner. The unit tests, the browser script's expected stars and the
docs follow it.

Two corrections led to this version:
1. **Notebook hints removed:** the notebook engine and its ✓ / ✗ marks, the "Proven" counter,
   the "finding / ruled out" messages and the tips about what to change.
2. **Trainee made count-only:** its per-part scanner lights were removed from the result, the
   notebook, the screen-reader labels, the intro line, How to play and the level description.

The hidden robot is sealed in a scanner closure that answers only `{ correct }`. Robo Pairs files
weren't changed, and its 43 browser checks were run again: **43 of 43 pass** (folder
`phase-2-rerun/` in the QA folder).

Totals:
- `npm run test:frontend`: 94 of 94.
- Backend tests: 31 of 31. Worker tests: 2 of 2.
- `npm run typecheck:config` and `npm run build` pass.
- The Arcade's own download is about 39.9 KB of code and 8.0 KB of styles (gzipped).
- The production build contains no per-part light code, no notebook or hint code, and no
  developer tool.

## Unit tests (`games/facelab/rules.test.js`, 17)

- **All levels count-only.** The scanner's only answer is `{ correct }`. It is frozen, has one
  method and serialises to `{}`. Game state has no `target`, and changing the caller's object can't
  change the sealed target.
- **Trainee regressions:**
  - **Exhaustive:** every Trainee target paired with every other target, against every robot
    (27 × 26 × 27). Each answer contains only `correct`. Whenever the counts are equal, the answers
    are identical.
  - A played round on every level stores only `{ robot, correct, atMs }` per check, with no
    per-part flags.
  - Two targets that match different parts but the same number give the same answer.
- **Indistinguishable on all levels:**
  - over 1,500 random target pairs with equal counts, the answers are identical;
  - whole rounds against two different targets, where every check scores the same, end in
    identical game state (150 rounds across the three levels).
- **Rules:** the starting robot never matches (3,000 seeds and forced collisions); seeded rounds;
  option choice; checks record only the robot, total and time; repeat checks refused; unlimited
  checks; nothing after the win; star targets (Trainee 4 / 5, Engineer 6 / 9, Expert 8 / 12),
  including the Trainee boundaries: 4 checks earn 3★, 5 earn 2★, 6 earn 1★.
- **Fairness with no hints:**
  - Count-only Trainee: perfect deduction always finishes in 5 checks or fewer and gets 3★
    (4 checks or fewer) in more than 75% of rounds; random guessing gets 3★ less than 25% of the
    time.
  - Full deduction gets 3★ on Engineer and Expert more than 75% of the time.
  - Changing one part at a time mostly gets 2★ or better, and Expert is harder.
  - Random guessing rarely gets 2★.

## Face Lab in a real browser: 45 of 45 pass

Script: `robotactic-arcade-qa/scripts/qa-facelab.mjs`. The player in the script sees only its own
robots and the totals, and always checks a robot that fits every total so far.

New Trainee regressions:
- No per-part lights in the result or the notebook.
- No "lights", "lit" or "off" wording anywhere in the round's HTML.
- The announcement is exactly "Check n: x of 3 correct".
- No option or row is marked right, wrong or ruled out; there is no "Proven" counter; the messages
  name no part or option.
- React state holds no target and no per-part answer, only the player's own robots.

Also checked on Engineer and Expert:
- only the total is shown and announced;
- no marks on options or rows;
- the React state tree holds no target and no robot except the player's own;
- notebook entries contain only neutral facts;
- the scanner is identical for every hidden robot before the win.

Kept from before:
- all levels decoded by deduction, with stars that match the targets;
- saved bests;
- replay never lowers them;
- pause and hidden tab;
- leaving, restarts and browser Back clean up the timers;
- full keyboard-only rounds in Arabic (right-to-left) and English (left-to-right);
- a full round by touch;
- layouts at 320, 375, 390, 768, 1024 and 1280 px with every control at least 48 px;
- reduced motion;
- blocked storage;
- Robo Pairs untouched;
- Robo Factory still a placeholder;
- no runtime errors.

Results: `robotactic-arcade-qa/phase-3/qa-facelab.json` and `qa-facelab.log`, with screenshots.

## Not covered yet

- Real phones and VoiceOver.
- Firefox and Safari on desktop.
- Site navigation with the backend running.

# Phase 4: Robo Factory

Built to the approved concept and the product owner's four answers: a wrong robot is the only
mistake (a wrong part can be swapped at the station), two robots on the belt on Expert only,
Trainee untimed with Next, and Expert at 2.0 → 1.6 s per station. Trainee 2★ = 5 of 6 was approved
by the product owner on 30 November 2026 (see `games/factory/DESIGN.md`).

Robo Pairs and Face Lab weren't changed: all 41 of their files (and the mascot assets) were last
modified at 17:17, before the first Phase 4 file was created (17:34), and their SHA-256 checksums
are identical at the end of Phase 4. Two old browser checks that expected Robo Factory to be a
development placeholder were updated (test scripts only); both suites were run again.

Totals:
- `npm run test:frontend`: 108 of 108 (13 new Robo Factory tests, 1 new progress test).
- Backend tests: 31 of 31. Worker tests: 2 of 2. `npm run typecheck:config` and `npm run build`
  pass.
- The Arcade's own download is now about 56.4 KB of code and 10.8 KB of styles (gzipped), 67.2 KB
  in all (budget 80 KB); most of the growth is the generated factory kit. The production build
  contains no developer tool.
- Robo Factory browser QA: **49 of 49**, run against the production build (`vite preview`).
- Robo Pairs browser QA rerun: **43 of 43**. Face Lab browser QA rerun: **45 of 45**. Both run on
  the dev server, as in Phases 2 and 3: the Face Lab script inspects React state by component
  name, which the production build minifies away.

## Unit tests (`games/factory/rules.test.js`, 13)

- **Levels and timing:** robots per shift (6 / 8 / 10), belt types, tray sizes, wrong-robot
  limits; Engineer 2.2 s per station; Expert speeds up evenly from 2.0 s to 1.6 s and never slows
  down; the slower belt doubles every step; Trainee is untimed.
- **Belt load:** at most one robot on Trainee and Engineer and two on Expert, always two stations
  apart; every robot carries its order from the start, the upcoming orders are known, and no two
  orders in a row are the same.
- **Fitting:** a part fits only on the robot at that station; it can be swapped there and only
  there; a tap with no robot changes nothing but the message; options not on that tray are refused.
- **Shipping and mistakes:** a robot ships at the gate and is checked against its order; a wrong
  or missing part makes it a wrong robot.
- **Scoring:** 100 per right robot; Trainee has no early bonus; an instant fit earns the full 50,
  a late fit none; the streak multiplier starts at the 3rd right robot in a row.
- **Stars:** Trainee 4 / 5 / 6, Engineer 6 / 7 / 8, Expert 7 / 9 / 10 right robots; below the pass
  mark, no star.
- **The shift:** a perfect shift wins with 3★; three wrong robots end Engineer and Expert early;
  Trainee has no limit and fails after the last robot when too few are right.
- **Fairness (simulated players, 600 shifts each):** a fast player gets 3★ on every level more
  than 60% of the time; a regular player passes every level (Expert fails under 25%) and 3★ gets
  rarer level by level; for a slow player the slower belt lowers failures, on Expert from over 95%
  to under 40%; random tapping never passes.

`domain/progress.test.js` gained one test: a record saved before the slower-belt setting existed
keeps every game's progress and gets the setting off.

## Robo Factory in a real browser

Script: `robotactic-arcade-qa/scripts/qa-factory.mjs`, headless Chrome in a throwaway profile (the
in-app browser and its saved progress were never used). The script plays like a person: it reads
the order card, waits a reaction time, then taps (mouse on desktop, touch on phones) the part in
the lit station's tray. Every shift runs in real time.

- **Entry:** the Hub lists Robo Factory as playable, with no development notice; the sheet works
  in Arabic and English on desktop and phone (direction, no sideways scroll, three steps, only
  Trainee open on a fresh visit); a locked level explains how to unlock it.
- **Trainee (Arabic, desktop):** four trays of three parts with one tab stop each, only the lit
  station's tray active, footer hidden, Next shown, no game timer, every control at least 48 px,
  mascot coach and the style-frame label. A tap on a tray with no robot fits nothing and says so.
  A wrong part waits at the station marked "swap it"; swapping fixes it and the belt moves on.
  Keyboard: in Arabic the Left arrow moves forward in a tray and Enter fits. A perfect shift gives
  3★, 6 of 6, 800 points and unlocks Engineer; the saved record keeps Robo Pairs and Face Lab
  progress exactly as seeded.
- **Engineer (Arabic, desktop, real time):** the Start overlay waits; tapping an idle tray neither
  fits nor starts the belt; Start moves focus to the live tray. A perfect shift gives 3★, 8 of 8,
  an early-fit bonus, and unlocks Expert. The belt moved every 2.20 s on average (2.01–2.24 s
  over 31 real steps).
- **Expert (Arabic, desktop, real time):** two robots on the belt two stations apart, two order
  cards, two lit stations; the step time falls from 2.0 s to 1.6 s; a perfect shift gives 3★ and is
  saved; no "Next level" after Expert.
- **Pause and leaving (English):** Escape pauses with focus on Resume, and the belt, its timer
  bar and its timer stop; Resume keeps the time that was left; a hidden tab pauses; Settings from
  the pause dialog keeps the belt stopped, and Slower belt doubles the step time (4.4 s) and is
  saved; New shift starts clean, and four Start / New shift cycles leave no timer behind; Back
  asks first, Keep going resumes, Leave stops the belt and restores the footer; browser Back
  leaves cleanly.
- **Losing and failing:** with the slower belt (4.0 s on Expert), three wrong robots end the shift
  early with 0 stars, the reason and the "slower belt was on" note, and nothing is saved; Try
  again starts fresh. On Trainee, shipping robots with no parts fails the shift (0 of 6, needs
  4) and keeps the earlier best.
- **Phones (touch):** at 375 × 667 the Trainee trays and Next are fully on screen and a full shift
  plays by touch in Arabic; the part buttons never move during a shift; fitting the first part
  starts a timed shift without the Start button; a full Expert shift by touch in English at
  390 × 844 gives 3★ with the trays steady and on screen; at 320, 360 and 768 px there is no
  sideways scroll, every control is at least 48 px and each tray sits under its station.
- **Reduced motion:** robots jump between stations; the time bar is not animated and drops a
  quarter at a time with the belt clock, and stops while paused.
- **Storage and screen readers:** with storage blocked the shift plays to the end and the results
  say it wasn't saved; the live region announces each fit and where each robot is next.
- **Other games:** Robo Pairs and Face Lab still start as approved; no runtime errors or React
  warnings during the whole run.

Two runs were set aside, not counted:
- **Dev server run:** Vite's development client reloaded the page in the middle of an Expert shift
  (a `reload` navigation with no server event). The final run uses the production build, which has
  no such client.
- **Paused machine:** one run was interrupted when the machine paused (one 2.2 s belt step
  measured 23 s). The run above was uninterrupted.

Results: `robotactic-arcade-qa/phase-4/qa-factory.json` and `qa-factory.log`, with screenshots.

## Not covered yet

- Real phones and VoiceOver / TalkBack.
- Firefox and Safari on desktop.
- Site navigation with the backend running.
- On short phones (667 px tall and under), Expert's last tray row sits just below the fold until
  the shift starts (Start shift scrolls the trays into view).

## Focused Trainee review (30 November 2026)

Script: `robotactic-arcade-qa/scripts/qa-factory-trainee.mjs`, headless Chrome in a throwaway
profile on the local dev server (the in-app browser and its saved progress were never used).
Timings are measured inside the page, from the click to the belt's move. Results:
`robotactic-arcade-qa/phase-4/trainee-review/` (log, JSON, screenshots). **25 of 26 checks
passed**; the one failure is a real bug (finding 1 below).

Confirmed:
- Trainee opens ready, with no Start button, and the belt never moves without a tap (3 s check).
- A wrong part waits (no move in 2.5 s) and its card says "different: swap it". Swapping to the
  right part moves the belt 0.93–0.95 s later. Right then wrong within the wait: no move.
  Tapping the right part again restarts the wait from the second tap.
- Next moves the belt at once, with or without a part fitted. Pressed 0.1, 0.85, 0.88 and 0.9 s
  after the right part (before the automatic move), it moved the belt exactly one station.
- Pause during the wait: no move for 2 s while paused; after Resume the full wait runs again.
  New shift from the pause dialog starts clean.
- Stars, in the browser: 6 of 6 gives 3★, 5 of 6 gives 2★, 4 of 6 gives 1★, and 3 of 6 gives no
  star, with the reason and Try again. The saved record keeps the best (2★ stays after a 1★ and a
  failed shift); Robo Pairs and Face Lab progress stays exactly as seeded.
- Arabic: RTL, the belt runs right to left, a perfect shift gives 3★. With the slower belt on,
  Trainee's wait stays 0.9 s and the results show no slower-belt note.
- No runtime errors or React warnings.

Findings (waiting for approval to fix; details in `games/factory/DESIGN.md`, "Review findings"):
1. Next pressed from about 30 ms before the automatic move, or any time after it, moves the belt
   a second station (8 of 12 presses between 0.89 s and 0.98 s after the right part).
2. A tap on an empty tray during the 0.9 s wait cancels the automatic move.
3. Order card after a robot leaves a station: a skipped part shows blank, and a wrong part keeps
   "different: swap it" (which also runs past the card's border at desktop width).
4. On-screen text: "you move the belt" on the Trainee card; the slower belt "on every level".
5. Screen readers don't get Trainee's opening tip until the first tap.

## Review fixes (30 November 2026, Phase 4 ready for final review)

The five findings above were fixed with the product owner's approval (Robo Factory only; see
"Review fixes" in `games/factory/DESIGN.md`). Robo Pairs, Face Lab, the mascot and the Arcade
Hub weren't touched; their 41 files still match their checksums.

Totals, after the last change:
- `npm run test:frontend`: 125 of 125 (17 new: 4 in `rules.test.js`, 13 in `traineeBelt.test.js`).
  With the two move guards disabled on purpose, 6 of the new tests fail.
- `npm test` (backend) 31 of 31, `npm run test:worker` 2 of 2, `npm run typecheck:config` passes,
  `npm run build` passes (Arcade 56.97 + 10.89 KB gzipped).
- Review-fix browser checks (`qa-factory-fixes.mjs`, production build): 31 of 31.
- Robo Factory browser QA rerun (`qa-factory.mjs`, production build): 49 of 49.
- Robo Pairs browser QA rerun: 43 of 43. Face Lab browser QA rerun: 45 of 45.

Unit tests (`traineeBelt.test.js`, Trainee's belt with a fake clock, through the same reducer and
timer code the screen uses):
- Next just before the automatic move: one move, and the timer is cancelled.
- Next right after the automatic move, including from a screen that still showed the old step:
  ignored during the slide; after it, Next moves again.
- Next and a timeout already queued for the same step: one move.
- Seven Next presses within 0.45 s: one move.
- Taps on an empty tray during the wait: the move still comes 0.9 s after the right part.
- A wrong part never moves; swapping to the right part, or tapping it again, starts a fresh wait;
  right then wrong cancels.
- Pause, Settings (also from the pause dialog) and a hidden tab stop the wait; afterwards a fresh
  0.9 s wait runs.
- A whole shift with Next 0.88–1.3 s after each part: 6 of 6 right, exactly 24 moves.
- Leaving stops the timer; only Trainee has an automatic move, and none after the shift.
- `rules.test.js`: the move guards, the pending move, and the order-card states on all three
  levels (now, fitted, wrong: swap it, wrong part, missed, still to come; Expert's second robot).

Browser checks (`robotactic-arcade-qa/scripts/qa-factory-fixes.mjs`, headless Chrome in a
throwaway profile, production build, real time):
- Next pressed 0.1–0.89 s after the right part: one move each time, and no automatic move after.
- Next pressed 0.89–1.21 s after the right part (around and just after the automatic move at
  about 0.91 s): one move each time.
- Next 0.6 s after an automatic move is a new press and moves again; six presses within 0.45 s
  move once.
- Two empty-tray taps during the wait: the move still comes 0.9 s after the right part.
- Wrong part: no move in 2.5 s; swap: 0.9 s; right, wrong, right: a fresh wait.
- Pause: no move while paused, a fresh 0.9 s after Resume. Settings from the pause dialog: no move
  while open or after closing it, a fresh 0.9 s after Resume.
- A whole shift with Next about 1 s after each part: 6 of 6, 3★ (this used to skip stations).
- Order cards, Arabic and English at 1440, 1280, 1024, 390 and 320 px: "wrong: swap it" at the
  station, then "wrong part" and "missed"; the words stay inside each part with the ✕ on their
  line, and neither the card's height nor the trays move during the shift.
- Engineer and Expert in real time: the same states; Expert's second robot has its own card; no
  Next button; Engineer's belt still moves every 2.2 s.
- Wording on the sheet and in Settings, Arabic and English.
- Screen readers: Trainee's opening tip is in the status region and appears exactly once in the
  accessibility tree (the speech bubble stays hidden from it); Engineer's status region stays
  empty before Start, as before.
- Reduced motion (Arabic): Next around the automatic move still moves the belt once.
- No runtime errors or React warnings.

Changes to the older QA scripts (test scripts only): in `qa-factory.mjs`, the Trainee step that
ships six robots with no parts now waits for each robot's slide between Next presses (it pressed
Next every 30 ms, which the fix now ignores).

Before / after screenshots: `robotactic-arcade-qa/phase-4/fixes/compare/` (and the single
captures `before-*.png` / `after-*.png` beside it, made by `capture-factory-fixes.mjs` with the
same steps on the code before and after).

Runs set aside, not counted (logs kept in `phase-4/fixes/first-run/`):
- **Before the last CSS change:** the first round passed (31 / 49 / 43 / 45) before the order-card
  status was set to keep its ✕ on the same line as the words. Everything above was run again
  after that change.
- **Cold dev server:** the first Robo Pairs and Face Lab runs stopped at their first page right
  after the CSS edits, before any game check ran, while Vite was still preparing the changed
  files. Run again on the same server once warm, without changing the scripts, both passed.

Not covered yet: real phones with VoiceOver or TalkBack, Firefox and Safari, and the site with the
backend running.

# Robo Factory visual redesign (Phase 5)

> **Superseded (14 December 2026).** Kept as a record. The robot minimums (95 / 194 / 75–80 px) and
> the 48 × 48 px controls in this section and in *Phase 5 review round 2* are no longer criteria: see
> *Current testing criteria* at the top. This screen was replaced by Nawaf's design on 3 December 2026.

Built from the approved wireframes and the product owner's approvals (lime + emerald, the phone U,
48 px parts, robot previews on phones, the mascot on the gate, fit to height with the header hidden,
and the five small fixes). The mechanics did not change: `rules.js`, `traineeBelt.js`,
`useStepTimer.js`, the art kit and their tests are byte-for-byte the Phase 4 files
(`robotactic-arcade-qa/phase-5-redesign/baseline/`). Robo Pairs, Face Lab, the Hub and the mascot
masters weren't touched: their 41 files still match their checksums, and every Arcade file outside
`games/factory/` is unchanged except the README files.

Totals, on the final build:
- `npm run test:frontend`: 135 of 135 (10 new in `sceneGeometry.test.js`).
- `npm test` 31 of 31, `npm run test:worker` 2 of 2, `npm run typecheck:config` passes, `npm run
  build` passes (Arcade 62.63 + 10.94 KB gzipped; the browser runs below used the same files).
- Redesign checks (`qa-factory-redesign.mjs`, production build): 47 of 47.
- Robo Factory end to end (`qa-factory.mjs`, ported, production build): 49 of 49.
- Review-fix checks (`qa-factory-fixes.mjs`, ported, production build): 31 of 31.
- Robo Pairs 43 of 43 and Face Lab 45 of 45 (dev server).

New unit tests (`sceneGeometry.test.js`): the U on screens under 600 px; the path passes every
station in order from the hatch to the gate (both layouts, both directions); Arabic mirrors every
station; a robot's glide starts and ends exactly at the stations; each robot fits inside its arch
under the sign; order tags clear each other (Expert's two robots), the signs, the next lane and the
edge; upcoming previews clear the first arch; the mascot sits on the gate; Expert colours alternate
lime and emerald (Trainee and Engineer lime); over a whole Expert shift the two robots are always
in different docks with different colours; the mascot's speaking rules.

Redesign checks (`robotactic-arcade-qa/scripts/qa-factory-redesign.mjs`, headless Chrome in a
throwaway profile):
- **Fit on 13 screens** (390 × 844 / 745 / 664, 375 × 667, 360 × 740, 320 × 568, 1440 × 900 / 790,
  1280 × 720, 1024 × 768, 768 × 1024, 844 × 390, 667 × 375), Trainee and Expert: the right layout,
  header and footer hidden, no scrolling either way, the docks on screen, no clipped dock, every
  control at least 48 × 48 px, and the robot at or above the approved minimum (95 px on portrait
  phones 664 px tall or more, 194 px on desktops 790 px tall or more). Sizes in
  `phase-5-redesign/redesign/sizes.json`.
- **Expert identities** (desktop and phone, English and Arabic): each dock's number, station and
  colour match its robot, its tag and its arch; phones label the lanes in order; desktop docks point
  at their arch (within 8 px). Before Start: Start sits in the dock area beside robot 1's parts, the
  belt waits, the opening line shows, and pressing Start moves no part button.
- **Arabic:** right-to-left; the hatch on the right; station 1 to the right of station 2; the gate on
  the left (desktop) or under the hatch side (phones).
- **The mascot:** an opening line that goes at the first tap; after a ship a short line on desktop
  Trainee, none on phones; a face reaction with a hop (no hop with reduced motion); all gone within
  1.7 s. Desktop Expert: no line after a ship, only the reaction.
- **Upcoming orders:** two, with their numbers and pictures (robot previews on phones, picture tags on
  desktop), clear of the first arch at 390, 320 and 1440 px.
- **Pause** shows the best score and the 3-star target; **Results** show the mascot with the heading
  as its line and the 3-star target; leaving brings the site header and footer back.

Changes to the older QA scripts (test scripts only, to follow the new screen): trays became part
docks (found by station), the Start overlay became the Start button in the dock area, the timer bar
became the time ring, the robots' slide became their glide (checked with the animation list), the
belt-timer checks exclude the mascot's one-off speech timers (4.5 s and 1.5 s), the empty-tray tap
check became "only a station with a robot has parts" (the rule itself stays unit-tested), and the
end of a shift has no Next button (the dock area shows "Shift over").

Runs set aside, not counted (logs kept in `phase-5-redesign/first-run`, `second-run`, `third-run`,
`dev-check`): each found something that was then fixed and run again: the HUD wrapping on narrow
phones, a 1 px short robot at 390 × 664, the Start panel clipping, landscape Expert docks, the test
baselines counting the mascot's timers, and "Waiting for the next robot" behind the results.

Not covered yet: real phones with VoiceOver or TalkBack, Firefox and Safari, and the site with the
backend running.

## Phase 5 review round 2: dock timing restored to Phase 4

The part docks briefly ignored taps (the first 0.15 s after a dock switched to a new station). That
guard is removed: a dock follows the game state and accepts a tap at once, as the Phase 4 trays did.
Measured the same way on three builds (`qa-factory-timing.mjs`, taps fired 0 to 300 ms after each
belt move, whole Engineer and Expert shifts; `robotactic-arcade-qa/phase-5-redesign/timing/`):

| | Phase 4 | Phase 5 as reviewed | Phase 5 now |
| --- | --- | --- | --- |
| Taps 0–100 ms after a move | all accepted (36/36) | all refused (0/36) | all accepted (36/36) |
| Taps 140–300 ms after a move | all accepted | all accepted | all accepted |
| Time at a station (Expert) | 2.0 → 1.6 s (+25–40 ms timer overhead) | same | same |
| Robot's slide | Expert 600 → 480 ms, Engineer 600, Trainee 450 | same | same |
| Trainee: Next 0.2 s / 0.6 s after a move | ignored / moves | same | same |

Totals on the fixed build: unit 135/135, backend 31/31, worker 2/2, typecheck and `npm run build`
pass (Arcade 62.58 + 10.94 KB gzipped, the same files the browser runs used); redesign 47/47, timing
4/4 (70 of 70 taps accepted), Robo Factory 49/49, review fixes 31/31 (production build); Robo Pairs
43/43, Face Lab 45/45 (dev server). Results in `phase-5-redesign/round-2/`.

Short screens (320 × 568 and landscape phones) were first compared as layout alternatives in a
separate prototype copy (`phase-5-redesign/alternatives/`); the approved one, Slim bars, is below.

## Phase 5 review round 2: Slim bars on short screens

> **Superseded (14 December 2026).** A record of the Phase 5 screen: its robot minimums and 48 px
> controls are no longer criteria (see *Current testing criteria* at the top).

Screens under 600 px tall use Slim bars (see the game's `DESIGN.md`); a phone held in landscape
always gets the wave path. From 600 px up nothing changed. Written for the Arcade (not copied from
the prototype): `sceneGeometry.js` (`isShortScreen`, `layoutFor` with landscape, the cropped view),
`FactoryScene.jsx` (the view), `FactoryGame.jsx` (`data-short`, compact Expert docks) and a
`factory.css` section that applies only under `.rf[data-short='true']`.

`robotactic-arcade-qa/scripts/qa-factory-short.mjs` (headless Chrome, throwaway profile):
- `before` (run on the code before the change): screenshots of 320 × 568, 568 × 320, 667 × 375 and
  844 × 390, every level, Arabic and English, and the geometry of ten taller screens.
- `after`, 313 checks, production build: 313 of 313. On each of the four screens, every level, both
  languages, before Start and during play: Slim bars on, the right path, the robot at least 95 px
  (568 × 320: at least 75; about 80 approved); every part button and control at least 48 × 48 px
  and on screen; pictures shown; Trainee and Engineer names shown and never split inside a word at
  all four stations; the dock one height at every station (no movement during play); no scrolling,
  clipping or overflow; the top bar in one row; robots, tags, signs, rings, previews, hatch, gate,
  mascot and art label inside the scene; Arabic mirrored (back button, hatch, station order, dock
  badge, part order) and the Expert lane arrows (▲ top, ▼ bottom) on phones. The end of a shift at
  568 × 320 and 320 × 568 ("Shift over", the results window, Pause): inside the screen, buttons at
  least 48 px, a window taller than the screen scrolls inside itself. The ten taller screens (390 ×
  844 / 745 / 664, 375 × 667, 360 × 740, 1440 × 900 / 790, 1280 × 720, 1024 × 768, 768 × 1024), three
  levels each: every measured element at exactly the same place and size as before (30 of 30).

| Screen | Before (approved layout) | After (Slim bars) |
| --- | --- | --- |
| 320 × 568 | Trainee 86, Engineer 86, Expert 64 px | Trainee 100, Engineer 97, Expert 96 px |
| 568 × 320 | 33, 33, 12 px | 80, 80, 80 px |
| 667 × 375 | 76, 76, 83 px | 104, 104, 104 px |
| 844 × 390 | 74, 74, 73 px | 102, 102, 102 px |

Found and fixed on the way: at 320 px Engineer's "Wheels" and Trainee's "Surprised" split inside the
word and "Start shift" overflowed its button (also in the approved layout); the parts now take the
full width with Next / Start shift on its own row, and Engineer's buttons keep room for a two-line
"Hover pad", so the dock never changes height. In landscape the prototype's picture-beside-name
buttons split names at 568 px; the parts show the picture above a one-line name instead.

Totals on the final build: unit 139/139 (4 new in `sceneGeometry.test.js`: landscape path, the
600 px rule, the full view on taller screens, the cropped view holding every scene element),
backend 31/31, worker 2/2, typecheck and `npm run build` pass (Arcade 62.77 + 11.30 KB gzipped, the
same files the browser runs used); short screens 313/313, redesign 47/47, timing at 1440 × 900,
320 × 568 and 568 × 320: 4/4 each (70 of 70 taps accepted from 0 ms each), Robo Factory 49/49,
review fixes 31/31 (production build); Robo Pairs 43/43, Face Lab 45/45 (dev server). Results in
`phase-5-redesign/slim/` and `phase-5-redesign/round-2-slim/`.

Runs set aside (logs in `round-2-slim/first-attempt/`): with the machine's load average near 8, the
two short-screen timing runs lost the page (harness errors) and the Robo Factory run's scripted
player missed a part on Engineer; all passed when run again one at a time. Robo Pairs failed twice
because its "deliberate miss" check flipped two cards that happened to be a pair (the game then
correctly kept the third card face up); the test script wasn't changed, and the next deal passed.

## World Map Hub (2 December 2026)

The Hub's hero and game cards are replaced by the approved World Map (`components/ArcadeWorld/`).
Results are in `robotactic-arcade-qa/world-map-impl/`. Every browser run used a throwaway headless Chrome on the dev server, with sample progress (9 of 27 stars) seeded into that profile only.

**Unit tests:** 149/149, including 10 new in `worldGeometry.test.js`:
- the layout rule;
- tap areas never overlap and keep clear of the mascot;
- buildings, the mascot and signs stay inside the world;
- the short band keeps everything whole;
- the sky crop and size-to-height rules;
- the heading's crop limit;
- the fallback order.

**Backend, worker, build:** backend 31/31, worker 2/2, `typecheck:config` passes and `npm run build` passes. The Arcade chunk is 73.12 KB of JS and 12.43 KB of CSS gzipped (Vite's figures), up from 62.77 and 11.30 KB: +10.4 and +1.1 KB with all the world art.

**Hit areas** (`world-map-impl-qa.mjs`): 576/576 activations (24 runs × 24 points; first reported as 528, a miscount). Each building was tapped or clicked at 5 painted points on its art and 3 points on its sign; each must open exactly its own route with the right pointer type.
- Screens: 1440 × 900, 1280 × 800, 1024 × 768, 768 × 1024, 820 × 1180, 375 × 812, 390 × 844, 320 × 568, 667 × 375, 844 × 390 and 568 × 320.
- Input: mouse on desktop and tablet, touch on tablet and phones. Arabic and English.
- Sky, path, pond, tree, mascot, bubble and heading opened nothing.
- No tap area, sign, mascot, bubble or heading overlaps another; no sideways scrolling.

**Keyboard:** 8/8 runs (1440 × 900, 768 × 1024, 375 × 812 and 667 × 375, both languages). Tab goes Robo Factory → Robo Pairs → Face Lab, each with a 3 px focus ring and its sign on screen, and Enter opens the right route.

**Real navigation:** 12/12. Mouse and touch, both languages: each building opened its existing game page (the right heading), and Back returned to the Hub.

**Text scaling:** 32/32, in Arabic and English:
- page zoom at 125% and 150% on desktop and tablet;
- Chrome's font size (Large, Very large) on desktop, tablet, phones and phones held sideways.

No sign, name, level light, star or lock is clipped; nothing overlaps; nothing runs off screen; each sign's centre still opens its own building. Adjustments the fitting made:
- 1440 × 900 at 150% zoom: the heading moves above the world;
- 320 × 568 at 150% (English): the bubble is left out;
- 568 × 320 at 150%: the tall layout, which scrolls.

**Mascot and bubble** (`world-map-mascot.mjs`): 36/36, on 6 screens × 2 languages × 100 / 125 / 150%.
- The greeting runs on load and stops within 2.6 s.
- Hover (desktop): each building, then three rounds of moving between them, then away. The bubble shows the right text every time and never changes size.
- Keyboard focus, Shift+Tab and blur work the same way.
- The World Map made 0 layout measurements during any of these interactions: fitting settles after load, and hover or focus never re-fits.
- Rotating a phone (375 × 812 → 812 × 375) and changing the text size after load both re-fit correctly.

**Lock icons:** 24/24 (568 × 320, 667 × 375, 320 × 568 and 375 × 812, both languages, 100 / 125 / 150%).
- The lock is 13 / 16.3 / 19.5 px (drawn 7.6 × 9.2 px at 100%), with a line at least 1.3 px.
- It sits on the level lights' centre line within 0.01 px.

**Found and fixed during QA:**
1. Fitting re-measured on every render, so a hover could permanently hide the bubble. It now runs only on load, window or orientation changes, font loading and text-size changes, and the bubble keeps the size of its longest text.
2. On narrow screens the sign was squeezed to its tap area's width, so level lights (4.9 px instead of 14) and locks shrank sideways. Signs now take their natural width.
3. The lock drew too faint at sign size. Its line is now heavier.

**Existing suites against the new Hub:** Robo Pairs 43/43, Face Lab 45/45, Robo Factory 49/49, redesign 47/47, review fixes 31/31, and timing 12/12 (1440 × 900, 320 × 568, 568 × 320; 210 of 210 taps accepted from 0 ms).
- Copies of the pairs, Face Lab, Factory and Phase 1 suites (`*-world.mjs`) read the World Map buildings instead of the old Hub cards. Otherwise they are unchanged.
- Phase 1 Hub suite: 10/11. The failing step opens the developer tool on the Robo Pairs page, using Phase 1 class names. Since Phase 4 the tool lives only on the development placeholder page, so the step cannot pass on any build, with or without this change. Its Hub part passes: the storage notice shows, all three buildings render and there are no errors.
- Short screens: 313/313, including all 30 checks that taller screens match the approved Phase 5 geometry (`phase-5-redesign/slim/tall-geometry-before.json`, SHA-256 `d3605c56…3eda5`, byte-identical to the Phase 6 package's copy).
  - The first run reported 30 "no before" failures because its new output folder had no copy of that baseline. That was a test setup issue.
  - With the baseline copied in, the full suite was run again.


### Visual refinement (2 December 2026)

A focused pass on the approved World Map. The artwork, composition, colours, road, building positions, text sizes, routes, progress and mascot assets are unchanged.
Results and before/after screenshots are in `robotactic-arcade-qa/world-map-impl/refine/`. Measurements come from `world-map-refine.mjs`: 17 screen sizes at 100%, and 10 sizes at 125% and 150% text, in both languages (74 cases).

**Changed:**
1. **Phone signs** (portrait trail, landscape short band, and narrow worlds): a sign was large next to its building, so it covered Robo Factory's belt and the lower part of the Robo Pairs and Face Lab doors. It now hangs from the doorstep line: it still overlaps the building's base and its pointer still reaches into the doorway. Tablets and desktops are unchanged.
   - How far the sign reaches up the building's tap area at 375 × 812: Factory 4.8 → 2.7%, Pairs 3.3 → 1.3%, Face Lab 8.2 → 6.2%.
   - At 667 × 375: 6.4 → 2.7%, 5.5 → 1.3% and 9.8 → 6.2%.
2. **Mascot bubble:** at 568 × 320 with 150% Arabic text, the world uses the tall layout and the bubble became a narrow five-line column that hung past the mascot's dock onto the path. The bubble is now also left out if it would cover a sign, or hang below the mascot's dock. In every other case it shows exactly as before.

**Measured after the change:**
- No sign overlaps another sign, another building's tap area or the mascot.
- No sign runs off screen, and there is no sideways scrolling.
- The bubble never covers a building's painted shape, a sign or a tap area, and stays at least 12 px clear of all of them (320 × 568, Arabic, 150%). It never covers the mascot.
  - On tablets held upright the bubble is 17–21 px from Robo Factory. It reaches only the invisible edge of that drawing's glow box.
- Layout, world size and bubble position are identical to before in all 74 cases, except the one bubble now left out.

**Landscape phones (667 × 375) readability:** unchanged and checked.
- Sizes: names 14 px bold, star counts 12.5 px, level lights 14 × 4 px, locks 13 px (line 1.3 px).
- Contrast on the sign: names 14.4:1, counts and locks 7.8:1, open-level outline 4.8:1.
- At 125% and 150% the text grows to 17.5 and 21 px names.

**Regression after the change:**
- Hit areas 576/576, every empty spot opens nothing, no overlaps; keyboard 8/8; real navigation 12/12; text scaling 32/32.
- Mascot and bubble 36/36, with 0 layout measurements during hover and focus; runtime re-fit 2/2; locks 24/24.
- Phase 1 Hub suite 10/11 (the same stale developer-tool step as above).
- Unit tests 149/149; backend 31/31; worker 2/2; `typecheck:config` passes; `npm run build` passes (Arcade 73.17 KB JS and 12.48 KB CSS gzipped).

# Level names and Robo Factory on phones and tablets (14 December 2026)

Checked against *Current testing criteria* at the top. Local dev server, browser at emulated sizes,
plus Safari on an iPhone 17 Pro simulator (iOS 26.5); no real device yet.

**Level names** (display names only; the ids `trainee`, `engineer`, `expert`, `master`, `legend`
are unchanged): Trainee, Expert, Professional, Legend, Engineer (Arabic متدرّب، خبير، محترف، أسطورة،
مهندس). `data/games.test.js` (4 tests): the names and their order in both languages, the ids, no
duplicate names, and Robo Pairs' Joker still on levels 3 and 5 (ids `expert` and `legend`, now named
Professional and Engineer). Shown in the level lists, League levels, leaderboards and the Dashboard's
League page in Arabic and English at 320 px.

**Robo Factory, portrait phones and tablets** (`games/factory/DESIGN.md`):
- Whole shifts played by pressing the real buttons, two robots on the belt most of the time, one
  wrong part left and one Clear on purpose: the 14-robot level in Arabic and English at 320 × 568,
  375 × 667 and 768 × 1024, Arabic at 360 × 740; earlier passes at 375 × 812, 390 × 844 and the
  12-robot level at 320 × 568. In every frame (about 430 per shift): every machine, every button and
  the coach line on screen, no clipped text, no overlap, no sideways scrolling, every control at
  least 44 px (Clear on tablets: 30 px drawn, 48 px tap area).
- Before the shift starts, the page fits exactly at 375 × 667 (667 px) and 768 × 1024 (1024 px) in
  both languages; 390 × 844 and 430 × 932 fit too.
- Clear empties a wrong part; a wrong robot costs a chance and resets the streak; Pause stops the
  belt and Resume continues; Settings opens and closes; scores, stars, unlocking and saved progress
  after a refresh behave as before.
- Orientation: no rotate screen in Practice or League. A local League round started in portrait,
  turned to landscape and back mid-round kept the same step, score, part marks, robot position and
  round timer, and finished with the server's result (1000 / 1000). The same in Practice at
  320 × 568 ↔ 568 × 320, and in Safari on the simulator.
- Desktop (1280 × 800), landscape (568 × 320, 844 × 390, 1024 × 768): every measured element at the
  same place and size with the new portrait rules switched on and off.

Totals: frontend 394/394, backend 79/79, worker 6/6, League 59/59, database permissions 9/9,
visibility 17/17, Factory + level names + orientation + Robo Pairs 97/97; `typecheck:config`,
`npm run build` and the deploy dry run pass.

Not covered yet: a real iPhone and Android phone (safe areas: `index.html` has no
`viewport-fit=cover`, so the browser keeps the page inside the safe area itself), VoiceOver and
TalkBack, and a League round on a deployed server.
