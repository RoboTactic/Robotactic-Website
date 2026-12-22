# League F-2a: closing and official results — decision register

> **Update, 2026-12-22 (migration 033):** the website's leaderboard is now one board per game by the game total
> (`GET /api/arcade/league/game-board`). The closing copy shows it without gold, silver and bronze (no podium). After
> finalisation the board is the official copy's places 1–3 (the podium; D45 unchanged) with the player's own row, so the
> separate podium section and the level boards are no longer on the page. See
> `docs/league-operations.md` §5.


Owner approval: Layan, 14 December 2026, for local implementation only (no Staging, Production, push or deploy).
This file is the repository's record of the F-2a decisions. It continues the numbering of the planning documents
outside the repository (`robotactic-arcade-plan/DECISION-LOG.md`, last D40; `COMPETITIVE-LEAGUE-DESIGN.md`, last
C89, v1.29). Those two files are **not** changed here; §4 holds the text proposed for them, for review.

## 1. New decisions

| ID | Decision | Relation to approved rules |
| --- | --- | --- |
| **D41** | **C14 is kept and implemented.** A competitive round opened before the end (`ends_at`) may finish during a 5-minute grace period. Its result counts only if it arrives, by the server's clock, before `ends_at + 5 minutes`; at or after that instant it is refused (`after_close`). No round opens at or after `ends_at`. A round's validity is capped at the same instant, so validity and acceptance never disagree. | Implements C13, C14 (§9.2). C14 was approved but not built: rounds ending after `ends_at` were refused. |
| **D42** | **C54 is replaced by C90.** Closing is automatic; official finalisation is manual, by a Super Admin, after review. | Supersedes C54 (v1.19). |
| **D43** | **Two-stage publication.** (1) An automatic, provisional *closing copy* is taken once, at the first publication check at or after `ends_at + 10 minutes` (after the grace period and a drain margin), waiting for any result still being written. It is labelled provisional, shows no winners' podium, and is never changed. (2) An *official final copy* is taken once, when a Super Admin approves it after reviewing the differences from the closing copy; it is recomputed from the current level bests (RD-5, M9, C63), so exclusions and deletions made after closing are reflected. | New; within C13, C14, C32, C63, RD-5. |
| **D44** | **Storage: one copies table, a `kind` column** (`daily`, `closing`, `final`, migration 029). Daily copies keep one per Riyadh date; at most one closing and one final copy exist. Existing copies are not changed. The closing and final copies are permanent: they are never part of any daily-copy deletion (C4, C43). | New. |
| **D45** | **Public content of the official results: each game's podium only** — places 1–3 by game total, ties shared, empty places left empty (C21, C27, C28). Places 4 and below are not published. Each player still sees their own final place and total, privately (C32). Prize marks and pass-ons (C62) belong to F-2b. | Applies §9.4 step 6, RD-2, OD-3. |
| **D46** | **Names in the official results are frozen** at finalisation: the nickname and its hidden state (C38). The only later change is C40: a player's data deletion shows them as «لاعب محذوف» / "Deleted player", with place and points unchanged. | Applies C38, C40. |
| **D47** | **Review target: 72 hours after the closing copy.** An operational target, not a deadline and not automatic. Until finalisation the results stay provisional and say so; the Dashboard shows a reminder from the closing copy on, and `league_final_pending` is logged once a day from 24 hours after it. | Replaces the automatic step of C54 (D42). |
| **D48** | **After finalisation nothing that feeds the results changes:** exclusions are refused (`finalized`) and the official copy is never recomputed. A fraud found later is handled in F-2b by voiding an entitlement (C22), never by recalculation. Finalising again returns the existing record and writes nothing (T-FN04). | Applies §9.5, §9.6, C22. |
| **D49** | **F-2a and F-2b are separate stages.** F-2a creates the official results (this file). F-2b (winners, prize allocation C62/C65, entitlements, claims, notices C18) reads the official copy and runs only after a successful finalisation. | Splits §9.4 step 5's single transaction; F-2b reads the immutable official copy and its checksum. |

## 2. Preserved, superseded and open

| Rule | Status |
| --- | --- |
| C13 exclusive end, C41 end at 00:00 after the final day, C42 end changes only before it passes, C85 dates | Preserved |
| C14 grace of 5 minutes | Preserved, **now implemented** (D41) |
| C26–C28 ranking and ties, C55 eligibility, C75–C77 play time, scoring (league-v1) | Preserved, unchanged; the same ranking functions produce every copy |
| C32, C49 boards during the competition; C63 final standings from all accepted results; RD-5 immutable daily copies | Preserved |
| C38 names, C40 anonymisation, C22 no recalculation, C4/C43 retention | Preserved and applied to the official copy |
| §9.4 step 6, RD-2, OD-3 final podium | Preserved (podium in F-2a; prize marks in F-2b) |
| **C54** automatic finalisation | **Superseded** by C90 (D42) |
| §9.4 step 5 one transaction with the winners | **Amended** by D49 |
| **Open 1:** per-level Top 10 boards after finalisation | §9.4 and the approved decisions do not say. **Not implemented.** After finalisation the level boards keep showing the closing copy, labelled as such, and the official results are the podium. Needs an owner decision. |
| **Open 2:** an admin hiding a frozen name after finalisation (moderation) | Not covered by C38/C40. **Not implemented**; needs its permission and audit rules first. |

## 3. Behaviour by state

| `results` state | When | Public | Admin |
| --- | --- | --- | --- |
| `live` | before the end (or no window) | daily copies, as before | — |
| `closing_pending` | from `ends_at` until the closing copy | the last daily copy, "final-day results are being published" | — |
| `provisional` | after the closing copy | the closing copy, "provisional results, pending verification"; no podium | review panel, preview, finalise |
| `final` | after finalisation | each game's official podium; level boards from the closing copy, labelled; private final standing | the record: who, when, checksum, reconciliation |

## 4. Proposed text for the external planning documents (not applied)

**`COMPETITIVE-LEAGUE-DESIGN.md`, decision table, new row after C89:**

> | C90 | **Automatic closing, manual official finalisation.** At the end of the grace period (C14) plus a 5-minute drain margin, the system takes one provisional closing copy of every board and standing; it is labelled provisional and shows no podium. The official results are taken only when a `super_admin` approves them after reviewing the differences from the closing copy: they are recomputed from the accepted results (C63) in one transaction, with a finalisation record (who, when, input checksum) and its audit rows, and published as each game's podium (§9.4 step 6). Finalising twice returns the first record. Until approval the results stay provisional; the review target is 72 hours after closing. | [APPROVED, v1.30 — owner, 14 December 2026; replaces C54] |

**C54 row:** status becomes `**[SUPERSEDED by C90 in v1.30]**`.

**§9.4:** step 1 "This step and finalisation run automatically" → "Closing runs automatically (C90); finalisation runs when a `super_admin` approves it after review (C90)". Step 5: add "F-2a writes the finalisation record and the official copy; the winner rows of this step are written by F-2b from that copy (D49)."

**Change history:** `| 1.30 | 14 December 2026 | C90 (automatic closing, manual finalisation; replaces C54); C14 implemented; official podium per §9.4 step 6; frozen names (C38); F-2a/F-2b split. No scoring, ranking, tie or eligibility rule changed. |`

**`DECISION-LOG.md`:** rows D41–D49 as in §1.
