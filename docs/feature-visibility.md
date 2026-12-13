# Game and Hacker Mode visibility (Private Preview)

Visibility controls whether the public website **lists** a game. It never controls **access**.

## Two settings that work together

| Setting | Where | Who |
|---|---|---|
| **Games section** (visible or hidden) | Dashboard home → website section visibility, the "الألعاب" row, next to Competitions, Workshops, Projects, Announcements and About Us (migration 027) | Super Admin |
| **Hidden Protocol section** (visible or hidden) | The same list, the "البروتوكول المخفي" row (migration 028) | Super Admin |
| **Each game's state, and Hacker Mode's** (Public, Private Preview, Hidden) | Dashboard → Game visibility | Super Admin |

How they combine:
- A game is **listed** only while the Games section is visible **and** the game is Public.
- **Hiding the Games section** removes:
  - the Games link in the site navigation;
  - the `/arcade` home page, which shows "not found";
  - every game from the World Map, the leaderboard chooser and the Arcade home text;
  - links back to the Arcade home (breadcrumb, back buttons).
- **What hiding the section keeps:**
  - each game's own state;
  - every game's own pages and **direct URLs**;
  - League rounds, results, leaderboards opened by link, and the Preview notice and `noindex` of each game.
- **Games and Hidden Protocol are independent sections.** Changing one never changes the other.
  - **Games** controls public discovery of the Games section: the Games link, `/arcade` and the game listings.
  - **Hidden Protocol** controls discovery of the footer Easter egg only: the `>_ ???` entry shows while the Hidden
    Protocol section is visible **and** Hacker Mode's own state is Public.
  - Neither changes how Hidden Protocol works once opened. Its trigger, animations, security layers and the
    `#hidden-protocol` and `/hidden-protocol` links are unchanged, so a direct link still opens it.

| Games | Hidden Protocol | Result |
|---|---|---|
| Visible | Visible | Games listed; footer entry shown |
| Visible | Hidden | Games listed; no footer entry |
| Hidden | Visible | No Games link, `/arcade` not found, no game listed; footer entry shown |
| Hidden | Hidden | Neither |

  In every case, direct game URLs, leaderboard links and the League keep working.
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
