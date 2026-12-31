# Frontend documentation

## Stack

Next.js 16 App Router, React 19, Tailwind 4, River Apps UI kit (`vendor/river-apps-ui-kit`, git submodule, built by `npm run kit:build`), MapLibre map via `vendor/river-maps`.

## Routes

| Path | Who | Notes |
| :--- | :--- | :--- |
| `/` → `/home` | everyone | Guest-first home; sign-in sheet when an action needs an account |
| `/queue`, `/queue/new`, `/queue/seats` | owner | Live queue, walk-in, chairs. "Done today" list with a date chip |
| `/sales`, `/sales/detail`, `/sales/barbers`, `/sales/performance`, `/sales/profit` | owner | Collected split Cash / GCash (+ Online / Other when present). Profit report is a Sunday–Saturday grid of each barber’s finished sales; Home links to it. |
| `/history`, `/scan`, `/qr` | owner | Visits list; ticket scan; shop QR |
| `/moments`, `/moments/profile` | owner | Community feed |
| `/companion` | owner | AI companion (flagged) |
| `/settings/**`, `/account` | owner | Profile, services, shops/locations, billing, activity log, map credits |
| `/b/[token]` | barber | Chair link: queue, history, own sales. Opening, offline with nothing saved, "Couldn't open this link", and "This link was replaced or turned off" are separate screens. A saved copy stays the working home, with the offline banner when the phone is offline. Try again / Check again re-request this token only. |
| `/book` | customer | Book / join queue; ticket status |
| `/privacy`, `/terms` | everyone | Legal (noindex while drafts) |

Each route has a `page.tsx` that renders one screen component from `src/features/<area>/` or `src/components/<area>/`.

## Folder rules

- `src/app` — routes only (pages, layouts, `robots.ts`, route handlers; no sitemap while every page is noindex).
- `src/features/<area>/` — screens and hooks per product area, kebab-case files, `index.ts` barrel.
- `src/components/<area>/` — shared UI (shell, auth sheet, transactions sheet, QR, map, legal).
- `src/lib/` — shared pure logic and the client data layer (`cloud.ts`, `session.ts`, `chair-bookings.ts`).
- The client never imports `src/lib/server/*` (`server-only`).

## Data access (FE/BE law)

The browser talks only to `/api/*` with `fetch` (`api()` in `src/lib/cloud.ts` attaches the Firebase ID token). No Firestore or Storage client SDK. See [hybrid-read-model.md](./hybrid-read-model.md). Owner Home paints the last saved sales copy at once, then refreshes the 8-day window. Tapping a main nav link swaps that button’s icon for a spinner until the new path is on screen (or 6 s). After the first client mount, Home, Queue and Manage Shop reuse the saved shop list so a tab switch does not flash the full-screen loader.

## Browser storage

App state lives on the server. The browser keeps three small items, flagged in the compliance report as approved UX exceptions:

| Key | Storage | Why |
| :--- | :--- | :--- |
| `barbers.active-booking:{shopId}` (ticket id) | localStorage | Customer finds their queue ticket again after a refresh, without an account |
| `bp.authRedirect` | sessionStorage | Return path across the Google redirect sign-in, deleted right after |
| `bp.authTest` | localStorage | DEV-only opt-in for Firebase test phone numbers |
| `bp.update.skip` | sessionStorage | Deployed build id the person skipped on the Update Barbers PH page; cleared when the tab session ends |

Firebase Auth's own persistence (IndexedDB) is the SDK default.

## Accessibility and SEO

- Every page has one `<h1>` (visible or `sr-only`) and a `<main>` landmark (`AppShell` from the UI kit for owner pages; own `<main>` on barber, booking, walk-in and legal pages).
- Icon-only buttons carry `aria-label`.
- `robots.ts`: non-prod hosts disallow all crawling; prod allows `/` and disallows `/api/`. Every page is `noindex` today (root layout `robots` metadata), including legal pages while their text is a draft. Making `/privacy` and `/terms` indexable is an open item for when the text is final.

## Style

Use the existing UI kit components (`StatCard`, `RangeChips`, sheets, pills) and tokens (`text-muted`, `bg-grey-*`, `font-extrabold` section labels). New UI in this pass (pay split lines, Done date chip) reuses them; no new visual language.

## Update page

`UpdatePrompt` is mounted once in the root layout. After the first paint it compares the running `NEXT_PUBLIC_BUILD_ID` with `GET /api/version?_v=` (`cache: "no-store"`). Checks run on launch, when the tab is focused or visible, and every 3 minutes, with a 10 second minimum gap. The full-screen page stays hidden when either build id is unknown, the phone is offline, or the request fails. Skip stores the deployed build in `sessionStorage["bp.update.skip"]`. Update posts `SKIP_WAITING` to a waiting service worker, then reloads.
