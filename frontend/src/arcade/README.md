# RoboTactic Arcade

Three short games inside the public website, in Arabic and English. The Arcade lives entirely in
this folder. It is lazy-loaded at `/arcade/*` (see `ArcadeRoute.jsx`), needs no backend, and keeps
the visitor's progress in their own browser.

## Status

| Game | Status |
| --- | --- |
| Robo Pairs (`robo-pairs`) | **Playable** (Phase 2) |
| Face Lab (`face-lab`) | **Playable** (Phase 3, count-only feedback on all levels; approved) |
| Robo Factory (`robo-factory`) | **Playable** (gameplay approved in Phase 4; approved visual redesign built, waiting for review) |

## Routes

| Path | Screen |
| --- | --- |
| `/arcade` | Hub: mascot, total stars, the three games, settings |
| `/arcade/robo-pairs` | Robo Pairs sheet: how to play, the three levels, stars and bests |
| `/arcade/robo-pairs/trainee` (`engineer`, `expert`) | A round. A locked level explains how to unlock it. |
| `/arcade/face-lab` | Face Lab sheet: how to play, the three levels, stars and bests |
| `/arcade/face-lab/trainee` (`engineer`, `expert`) | A round. A locked level explains how to unlock it. |
| `/arcade/robo-factory` | Robo Factory sheet: how to play, the three levels, stars and best scores |
| `/arcade/robo-factory/trainee` (`engineer`, `expert`) | A shift. A locked level explains how to unlock it. |
| anything else under `/arcade` | The site's 404 page |

## Structure (layers)

```text
data/games.js           catalogue: games, levels, which bests each game keeps
domain/progress.js      progress rules: unlocking, stars, bests, validation (+ tests)
games/pairs/rules.js    Robo Pairs rules: deck, reducer, star targets (+ tests, simulated players)
services/               storage adapter, seeded rng, stopwatch, plurals, Web Audio cues (+ tests)
state/                  the single store (useSyncExternalStore) and its React hooks
hooks/                  game-screen hooks: clock, sound, media queries, settings shell
components/             visual system: buttons, badges, stars, levels, dialog, mascot, cards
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
pages/                  Hub and the development placeholder page (unused since Phase 4: every game is playable)
dev/                    the developer test tool (explicit developer mode only)
```

## Saved progress

One versioned record in `localStorage` (`robotactic-arcade`) holds the settings (sound off by
default, reduced motion, slower belt off by default) and, per game and level, the best stars and
the game's own bests (Robo Pairs: fewest moves and fastest time; Face Lab: fewest checks and
fastest time; Robo Factory: highest score). A record saved before a setting existed gets that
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
  path runs toward the reading end (right to left in Arabic); on portrait phones it folds into two
  lanes (a U).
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
- **Robo Factory:** the approved visual redesign is built and waiting for the product owner's
  review (see "Screen (approved visual redesign)" in `games/factory/DESIGN.md`).
