# Robo Factory: design (gameplay approved in Phase 4; Nawaf's Robo Factory screen; Classic rules A1, D2, D3, D4, D26 built for the playtest)

This follows the approved proposal (Gameplay and balancing, and Responsive and accessibility),
the approved Visual Direction factory concept and the approved adoption of the Robo Factory rules
(A1, D2, D3, D4, D26; Classic / Orders only, see "Classic rules (A1, D2, D3, D4, D26)" below). The
product owner's answers to the open decisions are listed under Decisions. Simulated players
(`rules.test.js`) check the numbers.

## Concept

Robots roll out of a start hatch and travel one continuous path through four station arches (the
machines) to a shipping gate. Each robot carries its own order tag from the moment it enters, so no
order is ever hidden or late. Nawaf's parts dock under the factory has the four machines' parts:
a part button fits that machine's part on the robot under it right now (A1 rules). At the gate the
robot ships and is checked against its order.

The belt flows toward the reading end: right to left in Arabic, left to right in English. Robots
and the emblem are never mirrored; only the direction of the line is.

The genre is conveyor-belt timing and assembly. The mechanics are inspired by that genre; no names,
characters, art, levels or sounds from any existing game are used.

## Stations (all levels)

| Order | Station | Parts to choose from (Expert) |
| --- | --- | --- |
| 1 | Chassis (الهيكل) | wheels, tracks, legs, hover pad |
| 2 | Shell (الطلاء) | green, lime, navy, silver |
| 3 | Antenna (الهوائي) | ball, dish, twin, spring |
| 4 | Face (الوجه) | four LED faces from the robot family's dot grid |

The robot is built visibly: chassis, then the painted shell, then the antenna, then the face
lighting up.

## Levels (approved starting values)

| | Trainee | Engineer | Expert |
| --- | --- | --- | --- |
| Robots per shift | 6 | 8 | 10 |
| Belt | Untimed: Next moves it, or it moves by itself 0.9 s after the right part is fitted; one move per station (see decision 3) | Moves by itself, about 2.2 s per station | 2.0 s per station, speeding up to 1.6 s (approved change from 1.6 → 1.2 s) |
| Parts per station | 3 | 3–4 | 4 |
| Two-press parts per shift (A1) | 1 two-colour shell + 1 pair of different eyes | 2 + 2 | none (see Classic rules) |
| Belt controls (D3) | Next and Back | none while the belt moves (Start shift first) | none while the belt moves (Start shift first) |
| Wrong robots allowed | No limit; 4 of 6 must be right to pass | 3 (the third ends the shift) | 3 |

## Corrections and mistakes (approved)

- A wrong part can be replaced while the robot is still at that station (a two-press part: Clear,
  then both presses again).
- A robot that leaves a station with a wrong, half-fitted or missing part ships as a **wrong
  robot**: one mistake, and one chance lost on Engineer and Expert. On Trainee, Back brings the
  robot back under the previous machine first, so the part can still be changed.

## Scoring (approved)

- 100 points per correct robot.
- Up to 50 more for fitting its parts early in each station's time (timed levels).
- A streak of 3 or more correct robots multiplies robot points by 1.5.
- The best score per level is saved, next to the stars.

## Stars (approved)

- **1★:** the shift is passed: about two-thirds of the robots are right (Expert: 8 of 10, D2), and
  on timed levels fewer than 3 wrong robots.
- **2★:** at least 85% right, except Trainee (5 of 6; see Approved adjustment).
- **3★:** every robot right.

| Right robots for | Trainee | Engineer | Expert |
| --- | --- | --- | --- |
| 1★ | 4 of 6 | 6 of 8 | 8 of 10 (D2; was 7, which a finished Expert shift could never score, since the third wrong robot ends it) |
| 2★ | 5 of 6 | 7 of 8 | 9 of 10 |
| 3★ | 6 of 6 | 8 of 8 | 10 of 10 |

A failed shift earns no star and doesn't unlock the next level; Retry is offered.

## Accessibility (approved)

- **Slower belt setting** (in Settings): doubles each station's time on Engineer and Expert and is
  shown on their results. Trainee has no belt clock, so the setting doesn't change it (its 0.9 s
  wait after a right part stays 0.9 s).
- **One robot at a time** (in Settings, A1): the belt carries a single robot on every level (it
  changes Expert, which otherwise carries two). It is read when a shift starts, so a change applies
  from the next shift (the pause window says so); it never changes stars, score or the personal
  best, and Classic results note it whenever it was on for the shift (D4).
- Every control is at least 44 × 44 px (part buttons 56–58 px tall on tablets and desktops); each
  machine tray is one toolbar (Tab, the arrow keys in the reading direction, Home, End, Enter or
  Space), with Clear as its last button on the shell and face machines.
- Every station event is announced ("Robot 3 shipped, correct"). Trainee's opening tip (how the
  belt moves) is announced once the screen has settled. The mascot's speech bubble shows the same
  words and is hidden from screen readers, so nothing is read twice.
- With reduced motion the robots jump between stations instead of sliding, and the station time
  bar (timed levels) drops a quarter at a time.
- Pause at any time (the Pause button or Escape), and the game pauses when the tab is hidden. The
  moving belt stays stopped while Pause, the leave question or Settings is open, and starts again
  only when the player chooses Resume (or Keep going), never by itself when the tab is visible
  again (D26; `shiftClock.js`).
- Sound stays off unless the player turns it on; no score hooks or global `window` APIs.

## Reuse

- **Arcade parts:** the shell (routes, layout, settings, saving, stopwatch, sound, dialogs,
  mascot, stars, buttons, plurals, seeded randomness).
- **Pattern:** the same level-route and results pattern as Robo Pairs and Face Lab, written as new
  Factory files. Robo Pairs and Face Lab files aren't edited.
- **Art:** the Visual Direction art library (`art.js`: station, belt, gate, partial robots, robot
  kit), generated into a Factory-only kit. It stays marked as style frames, labelled "not final"
  on the sheet and the game screen, as confirmed by the product owner on 30 November 2026.

## Decisions (answered by the product owner)

1. **Mistakes:** a wrong robot only. A wrong part can be replaced while the robot is still at that
   station; a robot that leaves with a wrong or missing part ships wrong (one mistake, one chance).
2. **Robots on the belt:** one at a time on Trainee and Engineer; two on Expert, always two
   stations apart, so two machines can have a robot at once. With One robot at a time (A1) Expert
   carries one too (its shift is longer: 40 steps instead of 22, the same 2.0 → 1.6 s per station).
3. **Trainee belt:** untimed with Next. The approved option said the belt moves on "when you fit
   the part or tap Next". With the review fixes approved on 30 November 2026, it works like this
   (`rules.js`, `traineeBelt.js`; tests in `traineeBelt.test.js`):
   - There is no clock. With no tap the belt never moves, and there is no Start button.
   - **The right part** starts a 0.9 s wait, then the belt moves one station by itself (about
     0.93–0.95 s measured in the browser, including drawing the screen).
   - **Next** moves the belt one station at once, whatever is fitted, and cancels a pending
     automatic move. A robot that moves on with a missing or wrong part ships as a wrong robot.
   - **One move per station:** each move names the station step it is for, so Next and the
     automatic move can never both move the robot. Next pressed while the robot is still sliding
     to its new station (0.45 s, the slide's length; the same with reduced motion) is ignored. After
     the slide, Next is a new press and moves the belt again.
   - **A wrong part** never moves the belt: it waits so it can be swapped. Swapping to the right
     part starts a fresh 0.9 s wait; tapping the right part again restarts the wait.
   - **A tap on an empty tray** ("No robot under the … machine right now: nothing fitted.")
     neither cancels nor restarts the wait. (With the A1 live machines every tray can be tapped
     again, so this rule is in use; the same goes for Clear on an empty machine.)
   - **Pause, Settings and a hidden tab** stop the wait; afterwards a fresh 0.9 s wait runs.
   - **The 0.9 s move can't be turned off:** there is no setting for it.
   - **Back (D3)** moves the belt back one station, so the robot is under the previous machine
     again and its part there can be changed. It names its step like Next, is ignored during the
     slide (and so is Next after it), cancels a pending automatic move, and is refused ("Can't go
     back") while a robot is under the first machine; a robot that has shipped never comes back.
   - **A two-press part** moves the belt only once both presses are right; the first press, a third
     press and a tap on an empty machine leave the wait as it is, and Clear stops it.

4. **Expert speed:** 2.0 → 1.6 s per station instead of the proposal's 1.6 → 1.2 s. With two
   robots on the belt, the old speed meant two decisions in as little as 1.2 s, and a regular
   player failed every simulated shift.

## Approved adjustment

- **Trainee 2★ = 5 of 6** (approved by the product owner on 30 November 2026): "at least 85%
  right" can't be reached with 6 robots, because 85% of 6 rounds up to 6, which is already 3★.
  Trainee stars are 3★ at 6 of 6, 2★ at 5 of 6 and 1★ at 4 of 6. Engineer keeps 7 of 8 and Expert
  9 of 10 for 2★ (both 85% or more).

## Classic rules (A1, D2, D3, D4, D26; built for the local playtest)

Approved in the adoption plan (Robo Factory, sections 1, 5.1 and 7); Classic / Orders only. Time
Attack, the tutorials and the rotate screen are not part of this build (the rotate screen came
later with D13 and was removed from Robo Factory on 14 December 2026; see the current screen
section). Rules in `rules.js`, tests
in `rules.test.js`, `traineeBelt.test.js` and `shiftClock.test.js`.

1. **Four live machines (A1).** All four trays and their buttons are always on screen and live. A
   button fits that machine's part on whichever robot is under that machine right now; with no
   robot under it nothing is fitted, the screen says so, and nothing else happens (no mistake, and
   Trainee's pending automatic move goes on). A part can be changed while the robot is under that
   machine; once it moves on, the part is final (on Trainee, Back can bring it back).
2. **Two-press parts with Clear (A1).** An order may ask for a two-colour shell or two different
   eyes, in press order: the first press sets the first value (the right half, or the right eye,
   as seen), the second press the second, while the robot is under the machine. A third press
   changes nothing and says to use Clear; Clear (shell and face machines) takes the part off the
   robot under the machine. Single-value orders work as before (a press swaps the part). The part
   is right only with both values in order; leaving with one is a wrong part.
   - Which levels: Trainee 1 + 1 of 6 robots (learnt without a clock, with Next and Back),
     Engineer 2 + 2 of 8 (the same against the clock), Expert none (see Balance). Never on the
     first two robots of a shift, never two on one robot, the same number in every shift.
   - Scoring is unchanged (a two-press part earns no extra points; its early bonus counts from the
     second press).
3. **One robot at a time (A1, Settings).** One robot on the belt on every level (Expert's spacing
   becomes one on the belt); read when the shift starts, so a change applies from the next shift.
   Stars and score rules never change.
4. **Fixes (A1).** The order strip shows each order in words (readable on phones); every control is
   at least 44 px; sound stays off by default; Escape opens Pause during play (and Settings, opened
   from Pause, returns to it); no score hooks or global `window` APIs.
5. **Expert stars (D2):** 1★ at 8, 2★ at 9, 3★ at 10 right robots; the third wrong robot still
   ends the shift; Trainee and Engineer targets unchanged.
6. **Belt controls (D3):** Trainee keeps Next and gains Back; Engineer and Expert have no Move Now
   and no Back (the reducer ignores both on timed belts); the automatic belt is unchanged.
7. **Results note (D4):** Classic results say "One robot at a time was on for this shift" whenever
   it was on for the shift (on any level, as Settings promises; on Trainee and Engineer it changes
   nothing), and never when it was off. Stars, score and the personal best are the same either way.
8. **Timers (D26):** the moving belt stops while Pause, the leave question or Settings is open and
   while the tab is hidden; a hidden tab opens Pause, and the belt starts again only when the
   player chooses Resume, never by itself (`shiftClock.js`). Escape in the Pause window still
   means Resume, as in every Arcade game (the shared dialog's rule).

## Order tag states (all levels)

Each part on a robot's order tag (in the scene, riding under the robot) shows where the robot is
with it (`rules.js` `partStatus`). The mark and the border say the same thing, so colour is never
the only signal; screen readers get the same states as words from an order list.

| State | When | Shows |
| --- | --- | --- |
| now | the robot is at this station, nothing fitted yet | border in the robot's colour (read: "now") |
| half | a two-press part: the first press is fitted and right, the second is still to press | dashed border in the robot's colour, half-filled mark (read: "first press right, one more to go") |
| fitted | the right part is fitted (at the station or after it) | white ✓ (read: "fitted") |
| wrong: swap it | a different part is fitted and the robot is still here | dashed red border and ✕ (read: "wrong: swap it", or "wrong: Clear it and start again" for a two-press part) |
| wrong part | the robot left this station with a different or half-fitted part | solid red border and ✕ (read: "wrong part") |
| missed | the robot left this station with nothing fitted | solid red border, dimmed picture and ✕ (read: "missed") |
| still to come | the robot hasn't reached this station | dimmed picture |

## Review fixes (approved and made on 30 November 2026)

Found in the focused Trainee review (`robotactic-arcade-qa/phase-4/trainee-review/`), fixed with
the product owner's approval; results in `TESTING.md`.

1. **Double move:** Next pressed from about 30 ms before the automatic move, or any time after
   it, moved the robot a second station (8 of 12 presses between 0.89 s and 0.98 s). Now one move
   per station (decision 3).
2. **Empty-tray tap:** it used to cancel the automatic move; now it leaves the wait running.
3. **Order card after a station:** a skipped part looked like a part still to come, and a wrong
   part kept "different: swap it", which also ran past the card's border on desktop. Now "missed"
   and "wrong part", with the words kept inside the part (see Order tag states).
4. **Wording:** the Trainee level card said "you move the belt"; the sheet and Settings said the
   slower belt works "on every level". Both now say what happens.
5. **Screen readers:** Trainee's opening tip was only in the speech bubble, which screen readers
   skip. It is now announced once through the status region.

## Balance (simulated players, `rules.test.js`)

Players react after a fixed time (the second press of a two-press part takes half that) and slip
now and then; 600 shifts per row. Updated for the Classic rules (two-press parts, Expert 1★ at 8).

| Player | Trainee 3★ | Engineer 3★ | Expert 3★ | Expert failed |
| --- | --- | --- | --- | --- |
| Fast (0.45 s, 2% slips) | 90% | 86% | 84% | 0% |
| Regular (0.8 s, 4% slips) | 82% | 55% (fails 1%) | 22% | 15% |
| Regular, slower belt | – | 73% | 71% | 0% |
| Regular, One robot at a time | – | 55% (no change) | 71% | 0% |
| Slow (1.3 s), slower belt | – | 43% (fails 2%) | 12% | 28% |
| Slow, slower belt and One robot at a time | – | – | 62% | 1% |
| Random taps | – | – | – | always |

Engineer's 3★ share drops from 77% to 55% with its four two-press parts; it stays passable (1%
fails). Expert has no two-press parts: with them a regular player fails far more often (1 + 1:
63% of shifts; 2 + 2: 98%), because a second press takes time from the other robot's decision
at 1.6–2.0 s per station; that is the outcome decision 4 already ruled out. One line in
`FACTORY_LEVELS` (expert.mixed) turns them on if the product owner wants them on Expert anyway.

## Screen: Nawaf's Robo Factory design (current, 3 December 2026)

At the product owner's request the shift screen is Nawaf's own Robo Factory screen, ported from his
original game (robotactic-arcade-v2/robo-factory: index.html, js/robo-factory.js render() and
machineSVG, css/robo-factory.css v3/v3.1, js/art.js). The gameplay is unchanged: rules.js and its
tests decide every fit, Clear, move, ship, score and star; the screen only draws the state.

- **Header bar**: back, the RoboTactic mark and the game's name, the level chip ("Trainee · Orders"),
  then language, sound and Settings. **Stat pills**: Score, Shipped, Chances (hearts), Streak; Pause.
- **Floor**: the order ticket and the factory side by side (Arabic: ticket on the right, factory on
  the left). The factory (FactoryScene.jsx): back wall with lamps and duct, the Lift, the four
  numbered machines in a row (FactoryMachine.jsx, Nawaf's machineSVG), the Quality check gate, the
  Shipping dock and the conveyor along the bottom. Robots stand on the belt at their station with
  Nawaf's 2 × 2 order tag above them; a fitted part drops from its machine; a shipped robot passes the
  gate (green flash) or is stamped ✕ and dropped (red flash). Engineer and Expert show the
  stop-and-go timer bar along the top.
- **Order ticket** (right): a card per robot on the belt, front-most first: the robot as ordered,
  its number, "Two presses" when needed, the four parts numbered with picture or paint chips and name
  ("mix Navy + Lime", "right Smiling · left Surprised"), marked green (fitted), red (wrong) or blue
  (first press right), and the two-press steps; then "Coming next" as small robots.
- **Parts dock** (below): the belt controls (Trainee: Next and Back; Engineer and Expert: Start
  shift, then "Belt running", D3), then the four machine groups in a row, each lit while a robot is
  under it, with Clear on the shell and face groups and press numbers on a two-press part.
- **Coach line** (Nawaf's coach()) and the **last message** under the dock.
- The robot and part art is our generated kit, which is built from the same art library as Nawaf's
  art.js (same gradients, coordinates and icon frames), so nothing is redrawn.
- Verified at 1280 × 800 in Arabic and English (fits without scrolling) and through full shifts on
  all three levels. Phones in landscape have their own short-landscape layout (factory-nawaf.css).
- **Both orientations, Practice and League** (product owner, 14 December 2026): Robo Factory is
  played in portrait and in landscape, and it shows no rotate screen, League rounds included (they use
  this same screen, `FactoryGame.jsx`). A phone in portrait opens the shift or the round directly;
  turning the device mid-shift or mid-round only changes the layout: the belt is not paused for it
  and the round's state, timing and score are unchanged (the League's rules, scoring and round state
  were not changed). Robo Pairs and Face Lab keep the rotate screen (D13) unchanged.
- **Design criteria** (product owner, 14 December 2026): the current responsive design is the
  standard. Buttons and controls at least 44 × 44 px, judged by their real tap area (Clear on
  tablets is drawn 30 px tall with a 48 px tap area); no minimum robot size: the robot follows the
  layout and must stay readable, inside the scene and under its machine. The Phase 5 criteria (a
  95 px robot on portrait phones, 194 px on desktops, 48 × 48 px controls) are superseded; they
  remain below and in `../../TESTING.md` as a record.
- **Level names in this document** are the levels' ids, which did not change: since 14 December
  2026 players see Trainee, Expert (id `engineer`), Professional (`expert`), Legend (`master`) and
  Engineer (`legend`); see "Level names" in `../../README.md`.
- **Phones in portrait** (14 December 2026): a layout of its own, CSS only, for portrait screens under
  600 px wide. One top
  row; the counts and Pause; the scene (first, sized to what is left, robots following its width);
  the current order as one compact card (number and four parts with picture and name; the robot as
  ordered is the one on the belt); Next and Back or Start shift; the four machines one per row, with
  Clear at the end of the shell and face rows; the coach line. Up to 760 px tall the rows are tighter
  and the two-press steps box gives way, as in short landscape; from 860 px tall the orders coming
  next return. Same elements, state and handlers; every button at least 44 × 44 px. Verified with full
  shifts (Trainee at 375 × 812 Arabic, the timed level at 375 × 667 English with Pause and Settings,
  the two-robot level at 390 × 844 Arabic with a wrong part, Clear and a lost chance) and measured at
  320 × 568, 360 × 740 and 430 × 932. Second pass (same day): up to 620 px tall a shorter scene and
  order card, the last message line and the static "Belt running" line kept for screen readers only;
  under 360 px wide a narrower machine column so part names keep one line; slightly larger part names
  from 360 px wide. Final check (same day, full shifts at 320 × 568 in Arabic and English): up to
  620 px tall a two-press part's long name is kept for screen readers only (both colours or eyes, the
  "Two presses" badge and the coach line say the same), the badge sits on the card's top edge, and in
  English under 360 px the part names are 10 px with -0.2 px letter spacing ("Surprised" fits); every
  machine and button then stayed on screen in every frame, with no clipped text or overlap. The coach
  line at 320 × 568 with two robots (product owner, 14 Dec 2026): moving Pause to the top bar frees no
  height and shrinking the scene enough would leave a 17–19 px robot, so instead the two first-press
  coach lines were shortened to one line ("Robot n: two colours — press X first.", "Robot n: right
  eye first — press X.", Arabic likewise) and, under 360 px wide, the order card's spacing was trimmed
  by a few pixels so "وسادة هوائية" keeps one line. Full shifts at 320 × 568 in Arabic and English:
  the coach line, every machine and every button stayed on screen in every frame. The whole shift
  fits one screen at 360 × 740, 375 × 667, 390 × 844 and 430 × 932.
- **Spacing pass** (same day; full shifts in Arabic and English, two robots most of the time): the
  long English instruction before the shift scrolled 375 × 667 and the tablet by about 5 px; the
  bottom padding was reduced (the safe area still applies) and, on tablets, the last message keeps its
  15 px text with ordinary line spacing. The same test found two robots on the belt pushing the coach
  line off screen at 375 × 667 (by up to 48 px) and the machines off a 768 × 1024 tablet (by up to
  121 px). The 320 × 568 measures (two-press names for screen readers only, the "Two presses" badge
  on the card's edge, "Belt running" for screen readers only) now apply up to 760 px tall; on tablets
  the two cards stack, each in one row (number, four parts, the two-press steps beside them, the
  robots as ordered shown on the belt above), and the scene is 36 px shorter while two robots are on
  the belt (robots about 68 px instead of 76). Result: the coach line, every machine and every button
  stayed on screen in every frame at 320 × 568, 360 × 740, 375 × 667 and 768 × 1024.
- **Tablets in portrait** (600–900 px wide): the scene first, the current order card beside the orders
  coming next, Next and Back, then the machines two by two; at 768 × 1024 the shift fits one screen
  (it was 1,476 px tall). Desktop, landscape (568 × 320, 844 × 390, 1024 × 768) and 1280 × 800 were
  measured unchanged with the new rules switched on and off.

The two sections below ("Screen (approved visual redesign)" and "Machine trays and order strip")
describe earlier versions and are kept for the record.

## Screen (approved visual redesign)

Built from the approved wireframes (`robotactic-arcade-review/factory-wireframes/`), with the A1
machine trays and order strip replacing the part docks (see "Machine trays and order strip"; the
rest is unchanged).

- **One continuous path** from the start hatch, through four station arches, to the shipping gate.
  Chevrons along it point the way; behind each robot the path glows in that robot's colour, so its
  progress is visible. Robots glide along the curve between stations (with reduced motion they
  jump).
  - Desktop, tablets and landscape phones: one winding path (`sceneGeometry.js`, layout `wave`). A
    phone held in landscape always gets it, however narrow (a small phone on its side is 568 px wide).
  - Portrait phones (under 600 px wide): the same path folded into two lanes, a U (layout `u`):
    stations 1–2 on the top lane, 3–4 on the bottom lane, so each station is about twice as wide.
  - Arabic mirrors the scene (the hatch on the right, the path running right to left; on phones the
    U turns on the left). Robots, the mascot and the text are never mirrored.
- **The scene is one picture that scales** to the screen (SVG). It is hidden from screen readers,
  who get the same information from the order strip, the machine trays and the status region.
  Two-press parts are the kit's own drawings clipped in half (`FactoryArt.jsx`): the first value
  on the right half (or right eye) as seen, the second on the left; no art was added.
- **Order tags** ride under each robot: its number, then the four part pictures with their state
  (above). Upcoming orders wait by the hatch: picture tags on desktop, small previews of the
  ordered robot (with its number) on phones.
- **Part docks (Phase 5) are replaced** by the four machine trays and the order strip below.
- **Expert robot colours:** lime for odd robot numbers, RoboTactic emerald (#16A66A) for even, on
  the robot's arch, path glow, tag, order card and the tray it is under. Colour is never the only
  cue: the number is on the tag, the order card and the tray. Trainee and Engineer use lime.
- **Before the shift (Engineer, Expert):** robot 1 waits under the first machine; Start shift sits
  with the belt controls. Fitting the first part also starts the shift.
- **HUD:** back, the level, score and shipped count (phones: small pictures with screen-reader
  names), chances on timed levels, sound (desktop) and pause. On the narrowest phones the counts move to
  a second row (under 370 px wide; on short screens Slim bars keep one row, below). Best score and the 3-star target are in the pause window and the results.
- **The mascot** sits on the shipping gate (`mascotSpeech.js`): a short opening line at the start;
  after a robot ships, a brief line only on desktop Trainee and Engineer (gone at the next action or
  after 1.5 s), otherwise a face reaction and a small hop (no hop with reduced motion); at the end it
  appears in the results window, with the heading as its line. Its bubble is hidden from screen
  readers, which hear the same news in the status region.
- **Fit to the screen:** while a shift screen is open the site header is hidden, and the screen
  fills the visible height (it follows the browser's toolbars), so nothing scrolls during play. The
  scene shrinks on short screens; the trays never do, and they stay at the bottom of the screen
  (or beside the scene), so they never move when Start shift goes away or a robot arrives.
- **Slim bars (screens under 600 px tall; approved in review round 2):** the same screen with less
  around the scene, so the robots stay readable. From 600 px up the layout above is unchanged.
  - The top bar in one row: the level name, then the counts as pictures (at 320 px wide the level
    name is left to screen readers, to make room for the counts).
  - The scene's view leaves out its empty margins (above the signs, below the tags); the style-frame
    label stays in view.
  - Landscape: the trays sit beside the scene (below).

> **Superseded (14 December 2026).** The "approved minimum" robot heights (95 px, 194 px) and the
> 48 px controls below belong to this earlier screen and are no longer criteria; see "Design
> criteria" in the current screen section above.

Robot height as measured in the browser before the A1 trays (part buttons and every control at
least 48 px). The A1 layout changes these, most on landscape and small portrait phones; they need
measuring again in the browser:

| Screen | Trainee | Engineer | Expert |
| --- | --- | --- | --- |
| 390 × 844 phone | 139 px | | 139 px |
| 390 × 745 (Safari, toolbar hidden) | 139 px | | 119 px |
| 390 × 664 (Safari, toolbar shown) | 120 px | | 98 px (approved minimum 95) |
| 375 × 667 | 121 px | | 99 px |
| 360 × 740 | 128 px | | 107 px |
| 1440 × 900 and 1440 × 790 desktop | 225 px | | 225 px (approved minimum 194) |
| 1024 × 768 | 185 px | | 185 px |
| 768 × 1024 tablet | 136 px | | 136 px |
| 320 × 568 (Slim bars) | 100 px | 97 px | 96 px |
| 844 × 390 landscape (Slim bars) | 102 px | 102 px | 102 px |
| 667 × 375 landscape (Slim bars) | 104 px | 104 px | 104 px |
| 568 × 320 smallest phone, landscape (Slim bars) | 80 px | 80 px | 80 px (about 80 accepted) |

Measured sizes: `robotactic-arcade-qa/phase-5-redesign/redesign/sizes.json` (taller screens) and
`phase-5-redesign/slim/after-sizes.json` (short screens).

## Machine trays and order strip (A1; superseded on 3 December 2026 by the Nawaf factory layout above)

- **Four machine trays**, always on screen and always live, in belt order (mirrored in Arabic): the
  machine's number and name, the number of the robot under it (in its colour; a dash when empty,
  with a dashed border), and its buttons. The shell and face machines end with **Clear**. A pressed
  part shows as pressed; on a two-press part a small 1 or 2 says which press it was. Every button
  is at least 44 × 44 px.
- **The order strip**: one card per robot on the belt, in belt order: its number, then each part's
  picture and name in words ("Green, then Navy" for a two-press part) with its state as a mark and a
  border (the same states as the tag). Under it, a line says what the last press or move did ("No
  robot under the Shell machine right now: nothing fitted.", "Robot 3 · right eye: Smiling. Now
  press Hearts for the left eye."); screen readers hear the same words from the status region.
- **Belt controls** next to the orders: Trainee Back and Next; Engineer and Expert Start shift, and
  nothing once the belt moves (D3).
- **Layouts** (`data-trays` on the shift screen):
  - `row`, tablets and desktops (600 px tall and up): the trays in a row under the scene, each
    under its arch (the dotted beams from the robots point into them).
  - `side`, landscape phones from 568 × 320 and other screens under 600 px tall: the scene, the
    order strip and the belt controls on one side, the trays in a 2 × 2 grid on the other (Arabic
    mirrors it). Buttons are 56 × 44 px with the picture above a short name; trays with five buttons
    (Expert's shell and face) take three columns.
  - `stack`, portrait phones: the trays stacked, one row each (number, robot and name, then the
    buttons). At 320 px wide Expert's five buttons are 44 px wide and show pictures only, as its
    compact docks did (names stay for screen readers; Clear keeps its word).
- **No page scrolling:** the screen keeps fitting the visible height; the scene is what shrinks.
