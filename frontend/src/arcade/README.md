# RoboTactic Arcade

Three short games inside the public website, in Arabic and English. The Arcade lives entirely in
this folder. It is lazy-loaded at `/arcade/*` (see `ArcadeRoute.jsx`), needs no backend, and keeps
the visitor's progress in their own browser.

## Status

| Game | Status |
| --- | --- |
| Robo Pairs (`robo-pairs`) | **Playable** (Phase 2) |
| Face Lab (`face-lab`) | **Playable** (Phase 3, count-only feedback on all levels; approved) |
| Robo Factory (`robo-factory`) | **Playable** (gameplay approved in Phase 4; Nawaf's screen since 3 December 2026, with portrait phone and tablet layouts since 14 December 2026; played in portrait and landscape, Practice and League, no rotate screen) |
| Circuit Rush (`circuit-rush`) | **Playable** (new, waiting for review) |
| Robo Recall (`robo-recall`) | **Playable** (new, waiting for review) |
| Robo Snake (`robo-snake`) | **Playable** (new, waiting for review; part of the competition) |

## Routes

| Path | Screen |
| --- | --- |
| `/arcade` | Hub: the World Map. One road past the six game buildings. Each building (its picture and its sign) links to that game's sheet. Also shows the total stars, sound and settings. |
| `/arcade/robo-pairs` | Robo Pairs sheet: how to play, the five levels, stars and bests |
| `/arcade/robo-pairs/trainee` (`engineer`, `expert`) | A round. A locked level explains how to unlock it. |
| `/arcade/face-lab` | Face Lab sheet: how to play, the five levels, stars and bests |
| `/arcade/face-lab/trainee` (`engineer`, `expert`) | A round. A locked level explains how to unlock it. |
| `/arcade/robo-factory` | Robo Factory sheet: how to play, the five levels, stars and best scores |
| `/arcade/robo-factory/trainee` (`engineer`, `expert`) | A shift. A locked level explains how to unlock it. |
| `/arcade/circuit-rush` | Circuit Rush sheet: how to play, the five levels, stars and best scores |
| `/arcade/circuit-rush/trainee` (`engineer`, `expert`) | A board. A locked level explains how to unlock it. |
| `/arcade/robo-recall` | Robo Recall sheet: how to play, the five levels, stars and best scores |
| `/arcade/robo-recall/trainee` (`engineer`, `expert`) | A challenge. A locked level explains how to unlock it. |
| `/arcade/robo-snake` | Robo Snake sheet: how to play, the five levels, stars and best scores |
| `/arcade/robo-snake/trainee` (`engineer`, `expert`) | A round. A locked level explains how to unlock it. |
| anything else under `/arcade` | The site's 404 page |

**Levels (13 December 2026).** Every game has five levels: Trainee, Engineer, Expert, Master, Legend (COMPETITIVE-LEAGUE-DESIGN.md
C74, DECISION-LOG D29). Each level has 3 stars, so 15 per game and 90 in all (C84); Master and Legend open with 1 star in the
level before. Master and Legend of the five original games follow Nawaf's designs; Robo Snake's are provisional values,
Pending Human Playtest (C83, D31). Robo Pairs' rank titles count the game's 15 stars: 0–5, 6–10, 11–15 (D10b-1); the Joker is
in Expert and Legend (D8). Face Lab's two new levels need database migration 017 on the server. Known: Robo Factory Legend's
1-star tier cannot be earned (LQ-6, kept until decided).

**Level names (14 December 2026, product owner).** Players now see, easiest first: Trainee, Expert, Professional, Legend,
Engineer (متدرّب، خبير، محترف، أسطورة، مهندس; `data/games.js`, the only source of the names). Only the names changed: the ids
in the code, the saved progress, the League data and the URLs stay `trainee`, `engineer`, `expert`, `master`, `legend`, and
this document and the older notes name a level by its id. So id `engineer` is shown as Expert, `expert` as Professional,
`master` as Legend and `legend` as Engineer. Difficulty, unlocking and the Joker are unchanged: the Joker stays on levels 3
and 5 (ids `expert` and `legend`), now shown as Professional and Engineer.

## Structure (layers)

```text
data/games.js           catalogue: games, levels, which bests each game keeps
domain/progress.js      progress rules: unlocking, stars, bests, validation (+ tests)
games/pairs/rules.js    Robo Pairs rules: deck, reducer, star targets (+ tests, simulated players)
services/               storage adapter, seeded rng, stopwatch, plurals, Web Audio cues and background music (+ tests)
state/                  the single store (useSyncExternalStore) and its React hooks
hooks/                  game-screen hooks: clock, sound, music, media queries, settings shell
components/             visual system: buttons, badges, stars, levels, dialog, mascot, cards
components/ArcadeWorld/ the Hub's World Map: geometry of the three compositions (+ tests), the fitted world, signs
components/ArcadeWorld/WorldArt.jsx  the World Map art: rendered 3D pictures (assets/world3d) of the land, buildings and props, under an SVG sky (see the file header)
games/pairs/*.jsx       Robo Pairs screens (sheet, round, board, card, coach, dialogs)
games/facelab/rules.js  Face Lab rules and the sealed scanner (+ tests: no leaks, indistinguishable answers, simulated players)
games/facelab/*.jsx     Face Lab screens (sheet, round, scanner, part rows, history, coach, dialogs)
games/facelab/robotKit.jsx  generated robot kit (do not edit by hand; see the file header)
games/factory/rules.js  Robo Factory rules: belt steps, orders, fitting, shipping, scoring, stars (+ tests, simulated players)
games/factory/*.jsx     Robo Factory screens (sheet, shift, the scene, part docks, dialogs)
games/factory/sceneGeometry.js  the scene's two layouts (wave and phone U), mirrored for Arabic (+ tests)
games/factory/mascotSpeech.js   when the factory mascot speaks (+ tests)
games/factory/useStepTimer.js  the belt's pausable step clock (one timeout at a time)
games/factory/traineeBelt.js   Trainee's automatic move: when it may run, and its timer (+ tests with a fake clock)
games/factory/factoryKit.jsx   generated factory kit (do not edit by hand; see the file header)
games/factory/DESIGN.md design notes and the product owner's decisions
games/circuit/rules.js  Circuit Rush rules: tile turns, current tracing, path check, solver, fixed boards, scoring (+ tests: every board solved, brute-force par on Trainee)
games/circuit/*.jsx     Circuit Rush screens (sheet, round, board, dialogs)
games/recall/rules.js   Robo Recall rules: seeded sequences, the challenge reducer, score and stars (+ tests)
games/recall/*.jsx      Robo Recall screens (sheet, challenge, arena, dialogs)
games/snake/rules.js    Robo Snake rules: moving, turns, collisions, orbs, quick windows, score and stars (+ tests, a simulated player)
games/snake/*.jsx       Robo Snake screens (sheet, round, arena and direction pad, dialogs)
pages/                  Hub and the development placeholder page (unused since Phase 4: every game is playable)
dev/                    the developer test tool (explicit developer mode only)
```

## World Map (Hub)

The Hub is a small world, approved as a design (revision 2) and QA-checked as a prototype on 2 December 2026.
Since 12 December 2026 its buildings, props and land (hills, road, plaza, pond) are 3D renders of the same approved world (not final: waiting for review); the layouts, tap areas' rules, signs and fitting below are unchanged. Each building has a lit twin that fades in with the player's stars in that game and fully on hover or focus, and choosing a building moves the view into it before its page opens (skipped with reduced motion).
`components/ArcadeWorld/worldGeometry.js` holds the three compositions; the art is never mirrored, while text follows the language.

| Layout | Screens | Size and fit |
| --- | --- | --- |
| **Wide** | Landscape screens | 1440 × 810. Up to 120 units of sky are cropped to fit the height, keeping the heading over the sky clear of the buildings. |
| **Wide, short band** | Landscape screens under 600 px tall | The world keeps the page width and the page scrolls; sound, settings and a copy of the total stars float over the sky. |
| **Tall** | Portrait screens 600 px wide and over | 800 × 880, fitted under the heading, at most 960 px wide. |
| **Trail** | Portrait phones | 390 × 1170, full width. Scrolling walks the path. |

Fitting rules:
- The Hub has no Arcade bar: the world spans the page under the site menu, and sound and settings sit on it (floating over the sky on landscape screens, in the heading above the world on portrait screens). Game pages keep the bar with its breadcrumb.
- `ArcadeWorld.jsx` measures the real page before paint: the world takes the page's width (up to 2560 px) and crops sky, as far as the heading and the controls allow, to fit more of it under the site menu.
- If the heading would reach a building, more sky is shown, or the heading moves above the world.
- If signs would collide (very large text on a small screen), the next layout is used.
- The mascot's bubble only repeats the links' text. It is left out if it would cover a building, a sign or a tap area, or hang below the mascot's dock.

Signs hang under each building's door and overlap its base. On phones (the trail, the short band and narrow worlds) a sign is large next to its building, so it hangs from the doorstep line: doors and Robo Factory's belt stay in view.

Accessibility:
- Each building is one link (its painted shape plus its sign) named with the game, its stars, each level's state and the game's summary.
- The keyboard order follows the path: Robo Factory, Robo Pairs, Face Lab, Circuit Rush, then Robo Recall.
- Text is sized in rem, so it follows the browser's font size; level lights and icons are in em, so they grow with the text.
- The mascot is the approved `Mascot` component, unchanged, resting on the art's dock.

Progress, levels, routes and settings are read exactly as before.

## Saved progress

One versioned record in `localStorage` (`robotactic-arcade`) holds the settings (sound off by
default, background music on whenever sound is on, reduced motion, slower belt off by default) and, per game and level, the best stars and
the game's own bests (Robo Pairs: fewest moves and fastest time; Face Lab: fewest checks and
fastest time; Robo Factory: highest score; Circuit Rush, Robo Recall and Robo Snake: highest score and fastest time). A record saved before a setting existed gets that
setting's default and keeps everything else. On every read the record is rebuilt field by field. Unknown
keys, wrong types and stars on locked levels are dropped. Unreadable data starts fresh once, with a
notice. If storage is blocked or full, the game keeps working for the visit and says that progress
isn't being saved. Saved values are shown as text only, never as HTML.

## Robo Pairs rules

- **Trainee:** 12 cards, with a 2-second preview.
- **Engineer:** 16 cards.
- **Expert:** 24 cards, including look-alike parts.
- A move is one turn of two cards. Finishing always earns 1 star, so every level can be passed.

### Star targets: PROPOSED, pending final confirmation

The build currently uses **calibrated** targets. They are a proposal and are **not approved yet**.
The approved proposal's targets are kept below for comparison, and switching back is a two-number
change to `STAR_TARGET_FACTORS` in `games/pairs/rules.js`.

| Level (pairs) | Approved proposal: 3★ / 2★ | Calibrated, in the build now: 3★ / 2★ |
| --- | --- | --- |
| Trainee (6) | ≤ 8 / ≤ 9 moves | ≤ 9 / ≤ 12 moves |
| Engineer (8) | ≤ 10 / ≤ 12 moves | ≤ 12 / ≤ 16 moves |
| Expert (12) | ≤ 14 / ≤ 19 moves | ≤ 18 / ≤ 24 moves |
| Formula | pairs + 2 / pairs × 1.6 | ⌈1.5 × pairs⌉ / 2 × pairs |

These are the chances of 3 stars for a player with perfect memory, from 20,000 simulated rounds per
level:

| Level | Approved targets | Calibrated targets |
| --- | --- | --- |
| Trainee (no preview help) | 13% | 70% |
| Engineer | 0% | 54% |
| Expert | 0% | 31% |

With either set, random clicking earns 1 star. `rules.test.js` checks both: the calibrated odds,
and that the approved 3-star target stays below 1% on Engineer and Expert. Status: **waiting for
the product owner's decision.**

## Face Lab rules

- The scanner hides a robot. The player sets up their own robot, one option per part, and
  presses Check.
- **On every level the scanner answers only the total**, for example "2 of 3 correct":
  - **Trainee:** 3 parts × 3 options.
  - **Engineer:** 4 × 4 (adds ear lights).
  - **Expert:** 5 × 5 (adds the base), with look-alike options.

  The proposal's per-part lights for Trainee were removed at the product owner's request.
- **The deduction is the player's.** The game never says which part matched, never marks an
  option right or wrong, never rules options out, and never suggests what to change. The mascot
  and the screen reader repeat only the total and how it moved.
- **Lab notebook:** a neutral record of the player's experiments. Each entry has:
  - the experiment number and clock time
  - the exact robot submitted, as a picture and in words
  - the total
  - up, down or the same as the previous experiment
  - which parts the player changed
- **Hidden robot:** it is sealed inside the scanner (`createScanner` in `rules.js`), a closure with
  one method and no data. It is not in game state, React state, the DOM, accessible names, storage
  or logs. Before the win the scanner shows the same generic outline for every target. After the
  win the player's own winning robot, which is the target, is shown.
- Checks are unlimited. Checking a robot that was already checked is refused, which costs nothing
  and reveals nothing. The starting robot never matches. The chest emblem is never a part.
- **Star targets (approved):**

  | Level | 3★ | 2★ | 1★ |
  | --- | --- | --- | --- |
  | Trainee | ≤ 4 checks | ≤ 5 | more than 5 |
  | Engineer | ≤ 6 | ≤ 9 | more than 9 |
  | Expert | ≤ 8 | ≤ 12 | more than 12 |

  Trainee's 3★ target moved from ≤ 3 to ≤ 4 checks, approved by the product owner, when Trainee
  became count-only. Simulated players get only what a person gets (their robots and the totals):
  - **Trainee:** perfect deduction always finishes within 5 checks, and gets 3★ in about 82% of
    rounds (it would be about 43% at ≤ 3).
  - **Engineer and Expert:** full deduction gets 3★ more than 75% of the time, and changing one
    part at a time mostly gets 2★.
  - **Random guessing:** rarely gets 2★ or more.

## Robo Factory rules

Full design notes and decisions: `games/factory/DESIGN.md`.

- Robots ride a belt past four stations: **chassis, shell, antenna, face**, then the gate. Each
  robot carries its order tag from the start; the next two orders wait by the start hatch. The
  path runs toward the reading end (right to left in Arabic). (The phone U of the Phase 5 screen is
  superseded: the current screen has its own layouts for portrait phones, tablets, landscape phones
  and desktops, and is played in either orientation, League rounds included, with no rotate
  screen; see `games/factory/DESIGN.md`.)
- When a robot is under a station arch, the arch lights up and its part dock shows below the scene.
  Tap the part the order asks
  for. A wrong part can be swapped while the robot is still there.
- At the gate the robot ships. A robot with a wrong or missing part is a **wrong robot**.
- Once a robot has left a station, its order tag shows that part as fitted, **wrong part** or
  **missed**.
- **Trainee:** Next moves the belt at once and cancels the 0.9 s wait. A robot moves at most one
  station per move: Next pressed while it is still sliding to its next station is ignored.

| | Trainee | Engineer | Expert |
| --- | --- | --- | --- |
| Robots | 6 | 8 | 10 |
| Belt | untimed: Next, or 0.9 s after the right part (a wrong part waits); one move per station | 2.2 s per station | 2.0 → 1.6 s per station (approved change) |
| On the belt | one robot | one robot | two robots, two stations apart |
| Parts per station | 3 | 4 / 3 / 4 / 3 | 4 |
| Wrong robots allowed | no limit | 3rd ends the shift | 3rd ends the shift |
| 1★ / 2★ / 3★ (right robots) | 4 / 5 / 6 | 6 / 7 / 8 | 7 / 9 / 10 |

- **Score:** 100 per right robot, up to 50 more for fitting parts early (timed levels), ×1.5 from
  the 3rd right robot in a row. The best score per level is saved.
- **Trainee 2★ = 5 of 6** (approved): 85% of 6 rounds up to 6, which is 3★.
- **Slower belt** (Settings): doubles each station's time on Engineer and Expert; the results say
  when it was on. Trainee has no belt clock, so it doesn't change Trainee. With reduced motion, robots jump between stations and the station timer empties in steps.

## Developer mode

The developer test tool records level results without playing, for games that aren't built yet.
Since Phase 4 every game is playable, so no page shows it now; it stays for future games. It
appears only on the local dev server with an explicit switch:

```bash
VITE_ARCADE_DEVTOOLS=true npm run dev
```

A normal `npm run dev` visit never shows it. Production builds remove it entirely, even when the
variable is set.

## Pending integration work (not started)

- **Home page Arcade card** (approved entry point): one card linking to `/arcade`.
- **Footer link** to the Arcade (approved entry point).
- **Browser Back during a round:** today it leaves the round cleanly, but it doesn't ask first.
  Asking first needs a data router (`createBrowserRouter`) or a history guard. Planned for the
  polish phase.
- **Final artwork:** replace the style frames listed in `assets/README.md` (including the Face Lab
  robot kit and its new options, and the Robo Factory kit).
- **Robo Factory:** done (no longer pending): the Phase 5 "approved visual redesign" was replaced
  by Nawaf's screen on 3 December 2026, and its portrait phone and tablet layouts were added on
  14 December 2026 ("Screen: Nawaf's Robo Factory design" in `games/factory/DESIGN.md`; test
  criteria at the top of `TESTING.md`).

## Circuit Rush rules

- The board is a square of circuit tiles (Trainee 3 × 3, Engineer 4 × 4, Expert 5 × 5) with a power source
  and an energy core outside its edges. A tap turns a tile a quarter turn clockwise and counts one move.
- Current passes between neighbouring tiles only where both have an end on the shared side. It is traced
  breadth first from the source (each tile once, so loops end); the round is won when the traced path
  reaches the core and is checked tile by tile.
- Each level has 8 fixed boards built from fixed seeds, so every board is known; the tests solve all 24,
  check none is won before the first tap, and prove the fewest moves (par) on every Trainee board by trying
  every turn of every tile. Restart replays the same board; "New board" draws a different one.
- Difficulty: Trainee uses straights and corners only; Engineer adds T-junctions and crossings that open
  false routes; Expert adds three burnt-out chips and longer, bendier routes (par 3–6, 7–12, 12–20).
- Score out of 1000: 500 for the core, up to 300 for moves (40 off per move beyond par), up to 200 for time
  (full within 30 s / 75 s / 120 s, nothing at three times that). Stars: 3 from 850, 2 from 650, 1 for any
  completed circuit (so a cleared level always opens the next, as in the other games).

## Robo Recall rules

- Four signal panels (green circle, cyan diamond, yellow triangle, pink square; keys 1–4) round the
  robot's hub. The arena is never mirrored. A challenge is a few rounds; every round replays one seeded
  master sequence from its start, one signal longer each time: Trainee 3 → 5 (3 rounds), Engineer 6 → 9
  (4), Expert 10 → 15 (6). Demos get faster (800/400 ms, 560/260 ms, 430/190 ms lit/dark), reply windows
  shorter (10 s, 6 s, 4 s per signal) and lives fewer (3, 2, 2). Trainee also shows the symbols already
  entered and the expected signal after a mistake.
- Panels take presses only during input. A wrong panel or a missed reply window costs a life and the
  same round is shown again; with no lives left the challenge is over and nothing is saved. A pause
  hides the panels and stops every timer; a pause during the demo replays it from its start.
- Restart replays the same seed (the same sequence); "New sequence" draws a new seed. Reloading or
  leaving starts over and saves nothing, as in the other games.
- Score out of 1000: up to 400 for recall (signals repeated in cleared rounds), up to 400 for accuracy
  (130 off per mistake) and up to 200 for reply speed (full at the level's pace: 1.8 s, 1.2 s, 0.9 s per
  signal; nothing at three times that). Stars: 1 for completing the challenge, 2 from 750, 3 from 900.

## Robo Snake rules

- A robotic snake moves one cell per step across a square energy arena (Trainee 13 × 13, Engineer 15 × 15,
  Expert 17 × 17). Arrows or WASD steer; on touch screens a swipe on the arena or the direction pad does.
  The arena is never mirrored. A turn straight back is ignored; two quick presses queue (at most two).
- Collecting an energy orb adds a segment and makes the snake a little faster. Leaving the arena, hitting an
  obstacle or the snake's own body ends the round; a crashed round earns no stars and saves nothing.
- Levels: Trainee **Energy Collection** (10 orbs, no obstacles, 230 → 150 ms per step); Engineer **Obstacle
  Zone** (14 orbs, fixed obstacles, 190 → 120 ms); Expert **Energy Rush** (18 orbs, more obstacles,
  165 → 100 ms, and an orb left too long after its quick window fades and appears elsewhere). The tests check
  every arena is one connected space and that no first press can crash at once.
- Every orb has a quick window (the shortest way to it plus 8 steps, 6 on Expert), drawn as a lime ring round
  the orb that runs down. Orb places come from the round's seed: a restart replays the same orbs.
- Score: 50 per orb, +25 for a quick pickup, +200 for completing the level (Trainee up to 950, Engineer 1250,
  Expert 1550). Stars: 1 for completing the level, 2 from 40 % quick pickups, 3 from 75 %. The best score and
  fastest time per level are saved like the other games'. `scoreRun` in `rules.js` keeps the score apart from
  the round. Robo Snake is part of the competition (the leaderboard prototype in `prototypes/league` lists
  all six games; it joined on 13 December 2026).
- World Map: on the wide map Robo Snake's building stands on the back row between Face Lab and Circuit Rush
  (the road's back stretch is split at its gate); on the tall map and the trail it is the last stop, so
  those two land pictures are one stop longer. Its building and the three land pictures were rendered with
  the same Blender kit, camera and lights as the others (`robotactic-arcade-qa/world-3d`): the building is
  `snake.py`, the six-place land is `ground6.py` with its layouts in `compositions6.json`, `preview6.py`
  composes a quick check of all three layouts, and the rendered pictures are in `final6/`.
