# Robo Factory: design (gameplay approved in Phase 4; visual redesign built, waiting for review)

This follows the approved proposal (Gameplay and balancing, and Responsive and accessibility) and
the approved Visual Direction factory concept. The product owner's answers to the open decisions
are listed under Decisions. Simulated players (`rules.test.js`) check the numbers.

## Concept

Robots roll out of a start hatch and travel one continuous path through four station arches to a
shipping gate. Each robot carries its own order tag from the moment it enters, so no order is
ever hidden or late. When a robot stops under an arch, the arch lights up and the parts dock below
the scene shows that station's parts; the player taps the part the order asks for. At the gate the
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
| Wrong robots allowed | No limit; 4 of 6 must be right to pass | 3 (the third ends the shift) | 3 |

## Corrections and mistakes (approved)

- A wrong part can be replaced while the robot is still at that station.
- A robot that leaves a station with a wrong or missing part ships as a **wrong robot**: one
  mistake, and one chance lost on Engineer and Expert.

## Scoring (approved)

- 100 points per correct robot.
- Up to 50 more for fitting its parts early in each station's time (timed levels).
- A streak of 3 or more correct robots multiplies robot points by 1.5.
- The best score per level is saved, next to the stars.

## Stars (approved)

- **1★:** the shift is passed: about two-thirds of the robots are right, and on timed levels
  fewer than 3 wrong robots.
- **2★:** at least 85% right, except Trainee (5 of 6; see Approved adjustment).
- **3★:** every robot right.

| Right robots for | Trainee | Engineer | Expert |
| --- | --- | --- | --- |
| 1★ | 4 of 6 | 6 of 8 | 7 of 10 |
| 2★ | 5 of 6 | 7 of 8 | 9 of 10 |
| 3★ | 6 of 6 | 8 of 8 | 10 of 10 |

A failed shift earns no star and doesn't unlock the next level; Retry is offered.

## Accessibility (approved)

- **Slower belt setting** (in Settings): doubles each station's time on Engineer and Expert and is
  shown on their results. Trainee has no belt clock, so the setting doesn't change it (its 0.9 s
  wait after a right part stays 0.9 s).
- Every part button is at least 48 × 48 px; each part dock is one toolbar (Tab, the arrow keys in the
  reading direction, Enter).
- Every station event is announced ("Robot 3 shipped, correct"). Trainee's opening tip (how the
  belt moves) is announced once the screen has settled. The mascot's speech bubble shows the same
  words and is hidden from screen readers, so nothing is read twice.
- With reduced motion the robots jump between stations instead of sliding, and the station time
  bar (timed levels) drops a quarter at a time.
- Pause at any time, and the game pauses when the tab is hidden.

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
   stations apart, so two part docks can be active at once.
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
   - **A tap on an empty tray** ("No robot at the … station right now.") neither cancels nor
     restarts the wait. (Since the visual redesign only a station with a robot has parts to tap;
     the rule stays in the code and its tests.)
   - **Pause, Settings and a hidden tab** stop the wait; afterwards a fresh 0.9 s wait runs.
   - **The 0.9 s move can't be turned off:** there is no setting for it.

4. **Expert speed:** 2.0 → 1.6 s per station instead of the proposal's 1.6 → 1.2 s. With two
   robots on the belt, the old speed meant two decisions in as little as 1.2 s, and a regular
   player failed every simulated shift.

## Approved adjustment

- **Trainee 2★ = 5 of 6** (approved by the product owner on 30 November 2026): "at least 85%
  right" can't be reached with 6 robots, because 85% of 6 rounds up to 6, which is already 3★.
  Trainee stars are 3★ at 6 of 6, 2★ at 5 of 6 and 1★ at 4 of 6. Engineer keeps 7 of 8 and Expert
  9 of 10 for 2★ (both 85% or more).

## Order tag states (all levels)

Each part on a robot's order tag (in the scene, riding under the robot) shows where the robot is
with it (`rules.js` `partStatus`). The mark and the border say the same thing, so colour is never
the only signal; screen readers get the same states as words from an order list.

| State | When | Shows |
| --- | --- | --- |
| now | the robot is at this station, nothing fitted yet | border in the robot's colour (read: "now") |
| fitted | the right part is fitted (at the station or after it) | white ✓ (read: "fitted") |
| wrong: swap it | a different part is fitted and the robot is still here | dashed red border and ✕ (read: "wrong: swap it") |
| wrong part | the robot left this station with a different part | solid red border and ✕ (read: "wrong part") |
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

Players react after a fixed time and slip now and then; 600 shifts per row.

| Player | Trainee 3★ | Engineer 3★ | Expert 3★ | Expert failed |
| --- | --- | --- | --- | --- |
| Fast (0.45 s, 2% slips) | 91% | 88% | 85% | 0% |
| Regular (0.8 s, 4% slips) | 82% | 77% | 22% | 15% |
| Regular, slower belt | – | – | 71% | 0% |
| Slow (1.3 s), slower belt | – | 68% | 12% | 30% |
| Random taps | – | – | – | always |

## Screen (approved visual redesign)

Built from the approved wireframes (`robotactic-arcade-review/factory-wireframes/`). The mechanics,
scoring, stars and accessibility rules above are unchanged.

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
  who get the same information from the order list, the part docks and the status region.
- **Order tags** ride under each robot: its number, then the four part pictures with their state
  (above). Upcoming orders wait by the hatch: picture tags on desktop, small previews of the
  ordered robot (with its number) on phones.
- **Part docks** below the scene are ordinary buttons (never scaled, at least 48 × 48 px):
  - Trainee and Engineer: one dock for the robot's station; Trainee's Next and Engineer's Start
    sit at its end (Start's place stays empty after the shift starts, so the parts never move).
  - Expert: two docks. The two robots are always two stations apart, so one is always in the first
    half of the path and one in the second; each dock serves one half. Desktop: side by side under
    their halves, each with a pointer and a dotted beam up to its robot's arch. Phones: stacked,
    labelled "Top lane" and "Bottom lane". Both slots always have the same height (a robot's dock,
    the Start panel before the shift, or the wait between robots), so nothing moves.
  - Timing and taps are exactly as in Phase 4: a dock follows the game state, so it shows the new
    station's parts the moment the belt moves (while the robot is still sliding into the arch) and
    accepts a tap at once, as the Phase 4 station trays did. The robot's slide is only a picture;
    no tap is held back or ignored.
- **Expert robot colours:** lime for odd robot numbers, RoboTactic emerald (#16A66A) for even, on
  the robot's arch, path glow, tag and dock. Colour is never the only cue: the number is on the tag
  and the dock, the dock names the station, and the lane label (phones) or the pointer (desktop)
  shows where it belongs. Trainee and Engineer use lime.
- **Before the shift (Engineer, Expert):** robot 1 waits at the first arch with its parts in the
  dock; Start shift sits in the dock area (Engineer: at the end of the dock; Expert: in the second
  dock's place). Fitting the first part also starts the shift.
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
  scene shrinks on short screens; the docks never do.
- **Slim bars (screens under 600 px tall; approved in review round 2):** the same screen with less
  around the scene, so the robots stay readable. From 600 px up the layout above is unchanged.
  - The top bar in one row: the level name, then the counts as pictures (at 320 px wide the level
    name is left to screen readers, to make room for the counts).
  - Each part dock in one row: the robot's number badge beside its parts; on Expert phones an arrow
    under the number shows the lane (▲ top, ▼ bottom). The dock's title ("Robot 1 · Face") and lane
    name stay for screen readers; the lit arch shows the station. Expert's docks are one fixed
    height (62 px), as before.
  - The scene's view leaves out its empty margins (above the signs, below the tags); the style-frame
    label stays in view.
  - Landscape, Trainee and Engineer: 48 px part buttons, the picture above a one-line name.
  - 320 px wide, Trainee and Engineer: the parts take the dock's full width (no name splits inside a
    word) and Next / Start shift sits on its own row below them; Engineer keeps that row empty after
    the start, so the parts never move. The number badge is left out (the robot's tag shows it).
    Engineer's buttons leave room for a two-line name ("Hover pad" at its four-part stations), so
    the dock is one height at every station.

Robot height as measured in the browser (part buttons and every control at least 48 px):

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
