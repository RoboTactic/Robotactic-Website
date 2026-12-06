# Dashboard frontend

## Public section visibility

Apply `npm run db:migrate` from `backend` before using the visibility controls (migration 007). Each public content section has a **Hide this section / Show this section** control above its listing; About has the same control above its editor. The dashboard home also groups the available controls, including Timeline for Super Admin.

Hiding a section removes its navigation links, footer links, Home previews and related calls to action. Its direct public page and public API return unavailable; the admin editor and saved records remain accessible so the section can be restored. Server-side permissions match the section editor; About, Team and Timeline are restricted to Super Admin. Visibility is stored in PostgreSQL and applies to Arabic and English together. Public pages refresh it on navigation, focus and every 30 seconds while visible. Initial loading or an unavailable configuration never shows optional sections.

The Super Admin dashboard home also has a **RoboTactic start date and time** control. Saving it updates `site_settings.event_start_at`, which drives the live countdown on the public Home page. The date editor uses local time and sends the matching UTC timestamp; date and time are both required before saving.

Open `/dashboard` after starting the frontend with `npm run dev`. The current dashboard uses the admin API and requires an approved team account. Configure the frontend/backend as described in their existing setup documentation; authentication and database setup remain owned by the event administrator.

Sign-in uses a dropdown of active team account login names and a password. A Super Admin can create and edit accounts under Users and permissions, assign one or more dashboard sections, and disable accounts. Email is optional. The server checks permissions on every request.

### Sponsors & Success Partners page switch

The whole public Sponsors page has its own switch, **عرض الرعاة وشركاء النجاح / Show Sponsors & Success Partners**, shown on the dashboard home (with the other sections) and at the top of the Sponsors manager. It is **off by default** and only a Super Admin can change it (the server refuses every other role). Apply migration `015_sponsors_page_visibility.sql` (`npm run db:migrate` from `backend`) first; until then the page simply stays hidden.

- Off: no Sponsors section on the Home page, `/sponsors` shows the 404 page, and `GET /api/public/sponsors` answers 404. The Sponsors manager and every record stay available in the dashboard.
- On: the Sponsors section appears on the Home page (the page has no top-level menu link) and `/sponsors` opens.
- It is separate from each record's **Published / Draft** state: the switch decides whether the page exists for visitors; Published / Draft decides which records appear on it.

The choice is stored in the database (`public_section_visibility`, key `sponsors`), not in the browser.

## Admin UI fixes

- A compact dashboard header contains the official shared Logo and the language switch. The desktop sidebar starts directly beneath it, without an extra language toolbar row.
- Arabic headings retain the public `--font-arabic` stack. Controls and navigation use its existing IBM Plex Sans Arabic UI fallback for legibility; English uses IBM Plex Sans, including its local regular face. The switch uses the font and direction of its destination language.
- Navigation reuses shared Icon components for sections allowed for the signed-in account. Users and logout icons extend the shared 24px line-icon system. Mobile navigation closes on Escape and returns focus to its trigger.
- Date/time fields use a branded in-page Gregorian calendar, with hour/minute controls, clear/today/done actions, keyboard arrows/Home/End/PageUp/PageDown, Escape dismissal and focus return. Manual entry is validated, including leap dates. The submitted local datetime format is unchanged, preserving existing API conversion. The calendar stays inside the viewport on phones and desktops, so it does not depend on the browser's white native popup.
- File chooser buttons use green surface/border tokens. Competition, workshop, project, and announcement forms accept either an image URL or a JPEG/PNG/WebP upload. A selected file replaces the URL when the form is saved.
- Management lists show one column on phones, two from 700px, and three from 1280px. Details use adjacent overview/detail panels from 1280px, stacked below that. Every previously visible field appears once across the panels; long descriptions and arrays use a full-width row inside their panel so labels stay readable.
- The dashboard home cards display total record counts from the permission-filtered admin statistics API; they show loading and retry states instead of inventing counts when the request fails.

## Workshop speakers

Create or edit a workshop to enter speaker names. Each name has its own visibility checkbox, off by default. Only names explicitly marked public on a published workshop are returned to visitors.

The dashboard keeps its existing session checks and does not add sample credentials. The backend enforces permissions for every admin operation.

The dashboard keeps its own compact header and shares the latest Refined Dark surface tokens with public pages. Public Navbar, Footer and motion updates are preserved.

## Verification

Run `npm run build` from `frontend`. The older `src/data/dashboard.test.js` checks remain available but cover the original preview-data helpers, not the current API integration.

The UI was checked in a real browser across 320, 375, 390 and 1440px and Arabic/English, using intercepted fictional API responses. Checks cover navigation icons, header/sidebar positioning, overflow, keyboard menu dismissal/focus return, language switching without losing new-form values, restricted-role navigation, and the signed-out screen. This is UI verification, not an end-to-end test of the live database, passwords or sessions. No runtime dependency was added.

The compact card/detail layout was additionally checked in 80 displays across 320, 375, 390, 1024 and 1440px, both languages, and competition/workshop/announcement/user listings and details. These checks use long fictional labels, descriptions and URLs and verify column counts, field preservation, and the existing detail/edit links.

Calendar checks cover both languages at these five widths: green panel surfaces, viewport bounds, 44px day targets, valid/invalid leap dates, keyboard date navigation, hour/minute selection, local datetime form payload, language preservation, Escape/focus return and required-field clearing. Computed Arabic font families match the public Navbar and the local English regular face loads successfully.

## About and Team management

Super Admin can edit About content shown on `/about` and the Home page. See [setup and verification](../../../../docs/about-team-management.md).

### Team (`/dashboard/team`)

Super Admin manages the organizing team's departments here; the public `/team` page reads the same data from `GET /api/public/team`. Executive leadership (Director, Co-Directors, General Management) stays fixed in `src/data/team.js`, and so does the Website Committee («لجنة الموقع»): the General Manager above it, its two co-leads (same title, same level) and its three members are defined there (`websiteCommittee`). It is drawn by `components/WebsiteCommittee/WebsiteCommitteeChart.jsx`, on the public Team page as an independent block and in the dialog opened by the footer's «لجنة الموقع» button, so it does not appear in this dashboard.

**Not listed under a department:** because the Website Committee has its own block, the public page leaves out the copy of it stored under the Technical Department, matched by name in `src/data/team.js` (`UNLISTED_COMMITTEES`). That record still appears here and can be edited or deleted; renaming it makes it show under the Technical Department on the public page again. `components/Footer/WebsiteCredits.jsx` and `websiteCredit.js` (the older footer dialog) are unused.

- **Departments:** add, rename, choose an icon, reorder (↑/↓) and delete (deleting removes its leaders, committees and members).
- **Department leaders:** each has a role and a name in Arabic and English. Role presets (القائد، نائب القائد، قائد) or any custom title.
- **Committees:** add, rename, reorder and delete. «أعضاء القسم بلا لجنة» marks a group of department members that is shown but not counted as a committee.
- **Committee members:** the add form stays open for entering several people in a row. A member is either a plain member or highlighted with a role (المشرف، نائب المشرف، القائد، or a custom title). Highlighted rows appear with their role on the public page; keep them at the top with ↑.

Apply `npm run db:migrate` from `backend` first (migration 010 creates the tables and seeds the structure previously kept in `team.js`; it never overwrites existing rows). On a database that uses the restricted `robotactic_app` role, re-apply the reviewed `backend/database/runtimePermissions.sql` so the role gets access to the four new `team_*` tables. Every operation requires Super Admin on the server; names are validated (1–200 characters, roles 1–100) before any query runs.

## Dashboard layout polish

Editors and their headings share a centered 960px maximum width; lists use a centered 1280px maximum. About fields are grouped by purpose, with Arabic/English introductions, body text and values paired on desktop and stacked on phones. Introductions now allow multiple lines. Labels connect to their controls and each text field declares its content language and direction.

All management lists share a framed search toolbar with an icon, placeholder, result count and a clear button that returns focus to the input. Empty sections and unmatched searches have distinct messages. Desktop navigation uses 16px text, a proportionally larger official logo, and a separate account card and full-width logout button; long menus scroll while account actions stay visible.

Polish verification: 270 browser displays across 320, 375, 390, 1024, 1440 and 2048px in Arabic/English with fictional intercepted API data. Checks cover all eight lists, search/clear/empty states, editor field grouping, About save payload, desktop card/detail columns, mobile menu keyboard dismissal and horizontal overflow. Production build passes. These checks do not connect to the shared event database.

## Dashboard data cache

Administrative GET responses now share a memory cache scoped to the verified account, role and section permissions. Fresh results are reused for 60 seconds, concurrent reads share one request, and the cache holds at most 100 entries. Lists, statistics, detail views and lookups display their cached data immediately and revalidate expired data on navigation, window focus, or a visible-page timer. Failed background requests keep the last successful display with an error; unauthorized, forbidden and missing responses remove cached data. Nothing is written to localStorage or sessionStorage.

Editors use one initial snapshot and do not refresh their record while the form is open. Switching language preserves edits. About's Discard edits action explicitly fetches the server copy and resets the form. Successful writes install the server's saved record and invalidate related lists, lookups and statistics; failed writes leave the cache unchanged. Logout, dashboard unmount, account/permission changes and session expiry clear the cache. Responses from superseded sessions or pre-save reads cannot repopulate it. Server authentication and authorization remain enforced on every network operation.

Run `node --test src/services/api/dashboardCache.test.js src/data/dashboard.test.js` from `frontend`. Cache verification covers freshness, forced refresh, request deduplication, failures, account/permission isolation, expiry notifications, write/delete invalidation, related queries, late responses and memory bounds. Browser verification used fictional intercepted API responses at 320, 375, 390 and 1440px in Arabic and English. It checked repeated navigation without additional reads, mobile overflow and keyboard navigation, unsaved forms, failed/successful saves, discard, TTL/focus refresh, outage recovery, record deletion, logout/account-switch races, and 401/403 handling, including a 401 arriving after leaving its view. These checks do not use the shared event database or real sign-in credentials.

## Stars of the Month (نجوم الشهر)

The feature was first named "Members of the Month"; the official name is now **نجوم الشهر / Stars of the Month**. Backend files, routes (`/recognition`, `/api/.../recognition`) and table names keep the neutral word "recognition".

`/dashboard/recognition` (Super Admin only; the server refuses every other role) manages recognition periods: the members of the month in each department and the Department of the Month. Apply migration `016_member_recognition.sql` (`npm run db:migrate` from `backend`) and the reviewed grants in `backend/database/runtimePermissions.sql` first.

- A period covers whole months and has one automatic label. A two-month edition such as October–November is one period, not two. Two periods can never cover the same month.
- Members are chosen from the existing team records (Team manager). Nothing here creates or copies a member. Each department recognizes two members, and the Ambassadors department one (`recognition_department_rules`); a member can be chosen once per period and only in their own department.
- A period is a draft until published. Publishing needs every department complete and one Department of the Month, and it saves a fixed copy of what the public sees, so the archive does not change when the team is edited later. To change a published period, unpublish it first.
- The editor shows the public page as a preview, in Arabic and English, before publishing.
- Public pages: `/recognition` (latest published period and the archive) and `/recognition/<period>` (one archived period). Drafts are never public. The Team and About pages link to the page only while a period is published.

### Preparing the first period from the announcement

`backend/database/recognitionInitialPeriod.js` holds the announced October–November 2026 names. From `backend`:

- `npm run recognition:prepare-initial` only prints how each announced name matches the team records (nothing is written).
- `npm run recognition:prepare-initial -- --apply` creates the **draft** with the names that match exactly one record. A name that only resembles a record (for example an extra middle name) is reported and left empty, to be chosen in the dashboard, unless a person has checked it: record that one name under `confirmed` in the data file (announced name → registered name), or add `--accept-near` to accept every such name.

The script sets the approved Department of the Month for that period (the Technical Department) when its label matches exactly one department. It never creates a member and never publishes: a Super Admin publishes from the dashboard.

The public page shows the Recognition Archive only once a second period has been published; the first period is shown on its own.
