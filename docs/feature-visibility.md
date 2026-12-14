# Game and Hacker Mode visibility (Private Preview)

Visibility controls whether the public website **lists** a game. It never controls **access**.

## Two settings that work together

| Setting | Where | Who |
|---|---|---|
| **Games section = the Arcade map's visibility** (shown or hidden) | Dashboard → Game visibility → "Arcade map on the website"; also the "الألعاب" row of the website section list on the Dashboard home (migration 027; the same setting) | Super Admin |
| **Hidden Protocol section** (visible or hidden) | The same list, the "البروتوكول المخفي" row (migration 028) | Super Admin |
| **Each game's state, and Hacker Mode's** (Public, Private Preview, Hidden) | Dashboard → Game visibility | Super Admin |

How they combine (product owner, 14 December 2026: the map's visibility is separate from whether it runs):
- A game is **listed** inside the Arcade (World Map, leaderboard chooser, Arcade home text) while **its own state**
  is Public. The Games section never changes that.
- **Hiding the Games section** (the Arcade map hidden from the website) removes only its public entry points:
  - the Games link in the site navigation;
  - any site button to `/arcade`;
  - and it marks the `/arcade` map `noindex` for search engines (removed again when it is shown). `noindex` is about
    discovery only; it protects nothing.
- **What hiding the section keeps:**
  - the `/arcade` map itself, complete, by its **direct link** (earlier it showed "not found");
  - the games inside it, by their own state (Private Preview and Hidden games stay unlisted, Public ones listed);
  - the Arcade's own links back to the map (breadcrumb, back buttons);
  - each game's own state, every game's own pages and **direct URLs**;
  - League rounds, results, leaderboards opened by link, players' progress, and the Preview notice and `noindex`
    of each game.
- **Games and Hidden Protocol are independent sections.** Changing one never changes the other.
  - **Games** controls public discovery of the Arcade map: the Games link and buttons to `/arcade`.
  - **Hidden Protocol** controls discovery of the footer Easter egg only: the `>_ ???` entry shows while the Hidden
    Protocol section is visible **and** Hacker Mode's own state is Public.
  - Neither changes how Hidden Protocol works once opened. Its trigger, animations, security layers and the
    `#hidden-protocol` and `/hidden-protocol` links are unchanged, so a direct link still opens it.

| Games | Hidden Protocol | Result |
|---|---|---|
| Visible | Visible | Games link shown; footer entry shown |
| Visible | Hidden | Games link shown; no footer entry |
| Hidden | Visible | No Games link, the map `noindex` (it still opens by `/arcade`); footer entry shown |
| Hidden | Hidden | No Games link, the map `noindex`; no footer entry |

  In every case `/arcade` opens, the Public games are listed inside it, and direct game URLs, leaderboard links and
  the League keep working.
- **Audit:** every section change, Games included, is written to the append-only admin audit log (old value, new
  value, who, when) in the same statement as the change.

### From inside Hidden Protocol (Super Admin only)

A Super Admin signed in to the Dashboard can also hide and show the Games section from the Hidden Protocol sector
menu (the `ADMIN // GAMES SECTION` panel). How it works:
- **Same setting, same rules:** the panel calls the Dashboard's own endpoint
  (`PATCH /api/admin/section-visibility/games`), so the server checks sign-in, Super Admin, the site origin and the
  admin write rate limit. Every change lands in the same append-only audit log.
- **Confirmation:** each change asks for confirmation. Success and errors are shown in Arabic and English.
- **Who sees it:** only a Super Admin.
  - Everyone else sees Hidden Protocol exactly as before: no panel and no Games status. Their session check simply
    answers "not signed in".
  - A panel already on screen whose session has since ended gets "Denied" from the server on its next change.
- **Unchanged:** the footer `>_ ???` entry, `#hidden-protocol` and `/hidden-protocol` follow Hacker Mode's own state
  only, so hiding Games never removes them.

## What each state does

| | Public | Private Preview | Hidden |
|---|---|---|---|
| Listed on the website | Yes | No | No |
| Direct link works for anyone who has it | Yes | Yes | Yes |
| Game, Practice, progress, League rounds, results and leaderboards | Unchanged | Unchanged | Unchanged |
| Search engines asked not to index the game's pages (`noindex`) | No | Yes | Yes |
| Small notice on the game's pages: "Preview — this game is not listed on the public website yet." | — | Yes (never during play) | — |

**Private Preview is not confidential.** It is a way to share an unlisted link, for example with testers. Anyone
who has the link can play.

### Where listing applies

The lists that follow visibility:
- World Map buildings and their links; a game that isn't listed leaves an empty lot;
- the Arcade home's development notice;
- the leaderboard game chooser;
- the footer `>_ ???` entry for Hacker Mode.

What visibility never changes:
- **Links:** routes and direct links are not removed or changed.
- **Game files:** the game itself is never moved or locked.
- **Stars:** the star total "x / 90" is unchanged.
- **Leaderboards by link:** a leaderboard opened by its link (`/arcade/league?game=…`) works for any game, and the
  chooser then shows that game too.

### When the list cannot load

- No game is listed: the World Map shows no buildings and a short notice. It never falls back to all six, and it
  never uses a saved copy.
- Direct links keep working.
- The list reloads automatically on navigation, when the window regains focus, when the tab becomes visible, and
  every 30 s.

## Changing a state (Super Admin only)

1. Open **Dashboard → Game visibility**, choose the state and press **Apply**, then confirm.
2. If a game leaves the public lists while a League competition is open, a second warning asks you to confirm again.
   Nothing in the League changes: rounds, results and leaderboards stay as they are.
3. Use **Copy direct link** to share a game: `/arcade/<game>`, or `/#hidden-protocol` for Hacker Mode.

## Audit log

The same page shows the admin audit log (`admin_audit_log`, migration 024).

| What it records | Detail |
|---|---|
| Visibility changes | Who, the game, from and to, and when |
| Admin account changes | Creation and deletion, role, section permissions, activation, and password resets (only that a reset happened) |

How the log behaves:
- Every row is written in the same transaction as its change.
- The log is append-only: the application can only add rows, and the database refuses any update, delete or
  truncate.
