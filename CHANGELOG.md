# Changelog

Built from the git history (newest first). `main` → PROD, `dev` → DEV (same commit, fast-forwarded).

## 2026-12-31 — v1.0.60

A newer deploy now opens a full-screen Update Barbers PH page instead of the small top bar.
- On launch, when the tab is focused or visible, and every 3 minutes (at least 10 seconds apart), the app asks `GET /api/version` with `cache: "no-store"` and a cache-busting query. It compares that build id with the running one. The page stays hidden when either value is unknown, the phone is offline, or the request fails. No Firestore reads.
- The page shows the Barbers.ph mark, the River partner hero (people on the gradient card, without floating icons or the location pill), Skip, and Update. Skip hides that deployed build for the rest of the session. Update asks a waiting service worker to take over, then reloads.
- The page is mounted once at the app root, so owner, barber, kiosk and guest screens all get it, and the first paint is not blocked.
- Service worker (cache `v60`). App version is `1.0.60` (Settings and `/api/version` read it from `package.json`).

## 2026-12-28 — v1.0.59

River Mobile can talk to Barbers.ph through the River Bridge on both DEV and PROD.
- `/api/river/v1` uses Bridge two-factor auth (Google OIDC + HMAC). The shared `RIVER_MOBILE_API_KEY` is retired. New routes: `GET /health`, `POST /orders/{id}/cancel`, `POST /orders/{id}/check-in`, `POST /orders/{id}/payment`.
- DEV keeps the `bridge` webhook URL, the dev hosted audience, and `*-dev-v1/v2` secrets. PROD uses `bridgeProd`, the prod hosted audience, and `*-prod-v1/v2` secrets. Both stages accept the Bridge runtime service account `248617671827-compute@developer.gserviceaccount.com`.
- Status changes on River tickets are signed webhooks. A customer cancel is final. An online River payment shows as Paid online.
- v1.0.51–v1.0.58 shop screens, read-cost savings, saved Home sales, nav spinner and fast page switches stay in place.
- Service worker (cache `v59`). App version is `1.0.59` (Settings and `/api/version` read it from `package.json`).

## 2026-12-25 — v1.0.58

Page switches feel instant, and the tapped nav button shows a spinner while the next screen opens.
- The tapped bottom tab, sidebar item, or Sales pill swaps its icon for a small spinner as soon as it is tapped. The spinner clears when the new page is on screen, or after 6 seconds if the switch never finishes. Tapping the page already open does nothing.
- Saved Next.js page payloads open at once and refresh in the background, the same way saved HTML pages already work. Home, Queue, Moments and Settings are prefetched after the app is idle.
- Home, Queue and Manage Shop no longer flash the full-screen loader on every tab switch. After the first open, the saved shop list is ready on the next screen.
- Moments reuses the last feed for the same shop for 60 seconds. Post, reply, like, delete and hide still reload. This skips up to 60 Firestore reads on a return visit.
- Service worker (cache `v58`). App version is `1.0.58` (Settings and `/api/version` read it from `package.json`).

## 2026-12-20 — v1.0.57

Home shows the last saved sales at once again.
- After v1.0.56, Home waited for the 8-day sales window. A phone that still had the older 2-day copy saw loading placeholders until that read finished.
- Home now paints any saved sales copy immediately, including that 2-day copy, and still refreshes only the 8-day window.
- Service worker (cache `v57`). App version is `1.0.57` (Settings and `/api/version` read it from `package.json`).

## 2026-12-15 — v1.0.56

Fewer Firestore reads on Home, Sales and To claim. The screens still open from the last saved copy.
- Claim, Save and edit of a claimed day use the To claim snapshot plus visits changed since that snapshot. They read every finished visit only when the snapshot is missing or a delete raced it. A claimed-day edit reads the visits listed on that barber's claims.
- Home polls one 8-day sales window and derives today and the week card from it.
- When the queue has changed, a sales refresh reads visits changed since the last read and merges them by id. A visit saved in the same millisecond is not skipped. A deleted visit leaves the saved rows.
- Service worker (cache `v56`). App version is `1.0.56` (Settings and `/api/version` read it from `package.json`).

## 2026-12-13 — v1.0.55

Claiming still works after a barber changes location.
- A finished visit keeps the location where it was worked. A later save does not move that cash onto the barber's new location.
- The link remembers places it has left, so those earnings stay visible and can be claimed there. A second link that is still working at the old place does not also count them.
- Cash finished after the move stays at the new location and is claimed on its own.
- Service worker (cache `v55`). App version is `1.0.55` (Settings and `/api/version` read it from `package.json`).

## 2026-12-06 — v1.0.54

- The running timer stops when it is tapped, so a refresh does not put a finished haircut back in progress.
- To claim drops a deleted visit. History sits on My sales.

## 2026-12-06 — v1.0.53

- A walk-in is paid from the tap, including the first sync while offline. The app no longer offers an unpaid walk-in.
- An open visit starts at 00:00 and keeps that start when the phone or the network is slow.

## 2026-12-06 — v1.0.52

- A barber can move their own link to a location the shop already has. The move is blocked while a haircut is in progress.
- Sales and To claim open from the saved copy on the phone and skip finished days. A deleted sale leaves the claim amount.

## 2026-12-01 — v1.0.51

Speed and Firestore reads for busy shops. No screen changes.
- Home weekly profit card reads the last 8 days (it shows this Mon–Sun) instead of 70, and is computed once for both layouts.
- Sales windows over 10 days no longer retry by themselves after a failure or the 15 s timeout, and the 30 s poll waits 2 minutes after such a failure (each attempt re-read the whole window).
- Queue on a past day reads only that Manila day (`/api/shop/sales-rows?day=YYYY-MM-DD`) instead of every day from it to today.
- Activity log with no filter reads one page of 31 entries instead of 200.
- Saved owner and barber-link snapshots and saved Sales copies keep the queue revision they were read at; a relaunch within 6 h asks "changed since?" (1 read when unchanged) instead of re-reading everything.
- Saved copies move from localStorage (about 5 MB, silently full for busy shops) to IndexedDB, with localStorage as the fallback; older copies are moved across once.
- Service worker (cache `v51`): a saved page opens at once and refreshes in the background, instead of waiting up to 3.5 s on the network.

## 2026-11-10 — v1.0.50

- Install page (Shops PH v2): stays linked from Settings and barber My sales after install. Shows Installed badge + Open app when installed. Rate & send feedback sheet only — no reviews list, average, or count, and the placeholder 4.8 / 1.2k+ rating is gone.

## 2026-11-09 — v1.0.49

- Owner Walk-in shows only Haircut at first. Other services stay behind a centred text toggle (tap to expand or collapse; stays open while an add-on is selected).

## 2026-11-09 — v1.0.48

- Firestore reads: To Claim keeps a snap of unclaimed visits instead of scanning every finished visit every 30 s. Live owner and barber polls skip the booking read when `queueRev` is unchanged, and wait 30 s after a quiet poll. A barber link reads the open queue and today's cuts once the `barberId + completedAt` index is deployed.

## 2026-11-07 — v1.0.47

- Share to barber copies only the barber's link. The app confirms in its own panel. The phone's share sheet is not used. "Link copied" appears only after the clipboard write succeeds. The panel stays opaque so the page does not show through it.

## 2026-11-06 — v1.0.46

- Barber links: opening, offline with nothing saved, a timeout or server error, and a real turn-off are separate screens. Try again and Check again re-request the same link. A saved copy stays the working home. A rejected token is cleared from that phone and cannot see another barber.

## 2026-10-19 — Jimboy's decisions on the open items (DEV)

- Docs: environments (dev branch, DB guard, accepted decisions), auth flow (links never expire, 6-month review, barber scope), API, roles, release runbook
- Barber link: amount locked to the menu price; 'Update information' link (`93df062`; its optional tip was removed again on 2026-10-20)
- Barber My sales: Collected split (Cash / GCash, Online and Other when present) (`d0b8fac`)
- Barber link: server enforces own bookings only; links resolve without expiry (`d1b385d`)
- Barber links: never expire; owner confirms each link every 6 months (nudge only) (`3b5f67a`)
- Firestore: no silent fallback to the PROD database (`b246f79`)

## 2026-10-19 — River AI Rules 1.0.1 compliance pass

- Tests: TC-STATE-HP-02 mutation then paired GET (04-test 'mutation without verified GET') (`6353753`)
- Tests: architecture contract (no client Firestore/Storage SDK, Admin SDK server-only); npm run verify (`fd193f3`)
- Docs: full app doc set per River AI Rules 00-core §2 and 06-operate (`35ffeb6`)
- Adopt River AI Rules 1.0.1: AGENTS.md, Cursor rules, PR template, env.example (`a3e5b41`)
- e2e: TC-BOOK-NEG-03 passes the required ?shop= so it tests the 404, not the 400 (`9390f35`)
- Geocode: cap the in-memory search cache at 500 entries (`98dc715`)
- Companion cron: constant-time secret check (`a992239`)
- Queue: "Done today" shows only today (Manila); date chip for earlier days (`4731e9f`)
- Logo proxy: SSRF guard on redirects, early size reject, fetch timeout (`e35e686`)
- API: error codes on every route, structured audit for community/photos, safe checkout errors (`0a50c19`)
- Sales: Collected split by payment method (Cash / GCash, Other when no method) (`718993d`)
- Tests: Vitest unit + API contract suites, read-only Playwright e2e (`00637b8`)
- A11y: one h1 per screen (Home sr-only title, Companion and Update shop titles as h1) (`c5c45aa`)
- Kebab-case filenames and feature public APIs (river-ai-rules 00-core §4, 02-design/modular-structure) (`7a89571`)
- SEO: robots.txt and legal page descriptions (river-ai-rules 03-build/seo-aeo-geo) (`65eb98b`)
- Polling: skip status/notification polls in hidden tabs (river-ai-rules 03-build/performance) (`19292b3`)
- Security hardening (river-ai-rules 03-build/security, 00-core §1/§8) (`c1e65ab`)
- Lint: zero errors and warnings (river-ai-rules R1) (`b95c5c5`)

## 2026-10-17

- Realistic barber pole/scissors/comb hero image (alpha-faded to blend on black) replaces chair on Home mobile/desktop and barber link cards (`724c1eb`)
- Revert "Home + barber link hero: barber pole & scissors art (from v7 icon) replaces the chair" (`7a80741`)
- Revert "Transparent barber pole + scissors cutout replaces tiled art on home and barber link cards" (`93c8026`)
- Transparent barber pole + scissors cutout replaces tiled art on home and barber link cards (`672ba7f`)
- Home + barber link hero: barber pole & scissors art (from v7 icon) replaces the chair (`fc4b9fa`)
- Favicon: new Barbers.ph icon (favicon.ico 16/32/48, icon.png, apple-icon 180) via Next app conventions (`69a65d8`)

## 2026-10-16

- Home service v1 (River Mobile only): owner settings, River API (list/slots/create/status), Home tag+address in Online, barber Navigate + On the way/Arrived/Done, shop vs home in Performance, docs (`4b6371a`)
- Map credits page; Settings shows a small 'Map credits' link; map uses a tiny info link instead of inline attribution (`4de4c9e`)
- Auth: spinners on sign-in buttons, 'Signing you in…' while finishing Google redirect; no guest/empty flash before owner data; Moments skeleton (`6d84670`)
- Ratings: Performance ratings panel, per-barber rating in rankings, 'No rating yet' in visit details; keep customer rating on concurrent owner writes (`007de8f`)
- Booking page: drop When section; Schedule page (services, barber, date, 30-min slot, pay) creating scheduled online bookings with scheduledAt/barberId (`f0af952`)
- Location switch: never show the previous location's remit/barber-sales figures; skeletons + switcher spinner while refetching (`a44fd7c`)
- Prod: Brevo secret reference; barbersph hosting rewrites to prod Cloud Run service barbers-ph (`950374e`)
- Brevo SMS/email alerts for new online bookings (dev secret); Moments: require sign-in for like/repost/reply (`39baf85`)
- Moments: serve sample post images from /moments-samples (/community/* is redirected to /moments) (`6d41ffa`)
- Moments: client-side Tagalog sample posts when feed is sparse; sample actions are local-only (`57c75f8`)
- Queue: location switcher in Today line, Online button + dedicated online view; Home: inline Sales pill (`06eac4d`)
- Hosting site barbersph rewrites to dev App Hosting Cloud Run service; same-origin auth domain on *.web.app too (`8413e98`)
- Desktop Home header: brand (logo/name/location) left, Sales coin+label right; no greeting, search or avatar (`bba2cef`)
- Sales icon back to gold coin; Home header Sales button gets a tiny 'Sales' label (`529f194`)
- Queue: minimal location switcher top-right (each location + All locations); All locations shows every shop's tickets with location subtext; subtitle '0 waiting' (no 'Barbers free') (`36cd916`)
- Queue: Collection (paid today) replaces Busy barbers; optional mobile/email for owner alerts + barbers; server notifyNewOnlineBooking with pluggable env-configured SMS/email webhook provider (no-op until set) (`d8a9bfc`)
- Desktop Home header: shop logo + name + location switcher, logo in place of generic avatar; Sales icon → 3D chart-increasing (`f9c2e9a`)
- Brand wordmark: solid Barbers.ph (no faded .ph) (`19d4e65`)
- Settings Features card: only Shop QR block (walk-in row removed) (`cd3b983`)
- Manage Shop barber cards: pencil edit top-right, no Share; Locations: 'Share to Barber' label (`08bd6fe`)
- Performance: single filter icon next to calendar opens a sheet (barber/channel/payment/service, Clear/Apply) with active-count badge (`21c7037`)
- Locations list their barbers (Share only); Manage Shop barber cards Share-only; Active switch moves to barber detail with deactivate confirm; inactive barbers' links revoked server-side and hidden from rankings; Locations subtitle (`a1c3363`)
- Leaderboard: name search (all locations), right value follows sort, chips fit; All time range everywhere (server up to 10y, chart buckets); Performance filters (barber/channel/payment/service) + overflow fix, thin hour bars; rich owner barber detail (rank, rating/feedback, cuts/hr, remit, sales over time, scoped dashboard) (`7f12e22`)
- Companion: full-screen chat (no tab bar), composer pinned bottom (safe-area, keyboard-aware), auto-scroll; data fix: branch id-or-name resolution, calendar-aligned windows matching Sales, sales snapshot + menu price fallback in context (`0eac9ba`)
- Perf + loading UX (skeletons on all main screens, shared Button loading/auto-pending, remit cache + field selects, bell count skips remit scan, client SWR cache, hidden-tab polling pause); Complete success toast with View details; barber History cards open order details (barber-scoped) (`a3fdb97`)
- Sales: My Barbers leaderboard page (trophy icon in header): all barbers, medals, sales/cuts/completion/min per cut/cuts per hour, sort chips, location+date filters, 10 per page (`d34614d`)
- Performance: Top barbers/locations right after KPIs, paginated 10 per page (`17e4d24`)
- Sales: 'Barbers' tab renamed Collection; per-barber cards drop mini stats (`09f994e`)
- Services page: services only (no My Barbers); Setup subtext 'Haircut and other services' (`25914fb`)
- Manage Shop barber cards: no QR; avatar+name+status, toggle top-right, Performance + Share to barber buttons; multi-shop on/off as explicit buttons with confirmation sheet (`0d7684f`)
- Activity log + Notifications: server-written audit entries for bookings, cuts, payments, remit, barbers, services, locations, profile, QR scans, feedback, plan; bell with unread badge on Settings; Setup order Services, History, Plan & billing (`f5ac515`)
- Sales Overview: 'My Barbers' ranking of all barbers by sales (medals, location · cuts, incl. zero), unassigned shown as a note (`6499b65`)
- Battery-light live hero (transform/opacity-only layers, paused when hidden, reduced-motion off); barber idle 'Available'; designed 'No one waiting' empty state (`e32b715`)
- Home: no back icon on root header; Sales: drop range/place subtext under title (`23c7d30`)
- Sales: Services tab becomes Performance dashboard (trend KPIs vs last period, sales by hour, weekday×hour heatmap, completion ring, avg service/wait time, channel/payment/repeat mix, service mix, top barbers/locations with medals) (`8ba8969`)
- Sales: Overview = Sales card with cuts + Collected/Uncollected + all-barber Claimed ranking (medals); Sales by hour only on Services, padded to full day so one sale is a thin bar; drop 28d chip; remove Overview barber cards and remit card (`7eae12e`)
- Live hero for in-progress cuts (drifting teal/warm gradient, glow, pulsing live dot, ticking timer; reduced-motion safe); Complete popup Adjust: amount + Paid/Not paid + Cash/GCash, saved on confirm (`00433fe`)
- Barber link: no name editing, no chair wording, My sales page (header icon) with richer performance; real camera QR scanner (BarcodeDetector/jsQR, iOS-safe) on owner Scan and barber link; customer ticket shows scannable QR (`9d158ea`)
- My Barbers cards match location cards: name+status, 'Share to barber' pill, barber-link QR with owner logo, small active switch (`f9f39a0`)
- Manage Shop: My Barbers first, shop details second (`37d7f69`)
- Home bookings to accept full-width; claimed remit stays visible: claim history (date, barber, amount) on Sales and barber page, 'Claimed by owner · date' on History cash visits, only outstanding drops (`57f70ec`)
- Services are shop-wide: remove Haircut/Other services from Manage Shop (section now 'My Barbers'); all locations use the main Services list (client, booking page, server menus ignore per-location overrides) (`be6f60e`)
- Sales overview: Claim on Unclaimed remit (sheet per barber when several), per-barber cards replace per-location, History as full-width secondary button at the bottom (`cccc2a0`)
- QR: always use owner's shop logo for every location (poster, QR page, per-location cards); Sales by hour empty state uses 3D bar chart icon (`425ec30`)

## 2026-10-15

- QR poster: owner's shop logo in QR center (CORS-safe blob load + same-origin logo proxy), subtle shop · location line above headline (`7eb156f`)
- Home: shop logo+name header with location switcher; Customers/Online/To Claim stats; barber wording replaces 'in chair'; designed empty sales chart (`fb8fbf6`)
- Sales: custom date range, barber remit Claim (owner-only, server-recorded), Unclaimed card, stat layout, drop Latest cuts; History: location + date filters (`81d1ac8`)
- Sales: All-locations per-location cards, ranked barbers with location, location/barber detail pages, compact Today|7d|28d chips, service completion/volume/revenue/avg; 28-day sales rows API; My Barbers rename (`33fc273`)
- Barbers model, QR poster, booking contact popup, sales tabs/ranking, map search fallback, profile/hours polish, empty states (`f1a7ff0`)
- PLAN_LIMITS_ENABLED switch (default off): all plan features for every shop during test phase (`a8de060`)
- Chair link: always show Partner walk-ins left / limit message (`318daa7`)
- Map pin: draggable 3D marker + tap-to-move; Queue single Walk-in; Settings drops Shop listing and Multiple shops rows (`8d91706`)
- Queue: compact Walk-in pill beside Today (auth-gated, Partner limit aware) (`757d80a`)
- Walk-ins start unpaid; Confirm payment popup on Complete; Laundry.ph-style order details (`293d7d8`)
- Transactions: paid walk-ins by default, details/edit sheet; remove service duration field (`ff1c890`)
- Multi-location: shared setup with per-location overrides, branch share/QR, Performance (`d18fc38`)
- feat(walk-ins): Partner gets 10 walk-ins a day; Terms/Privacy as footer links (`3219258`)
- feat(companion): one continuous thread per shop, new Companion mark (`b7a36c3`)

## 2026-10-14

- feat(companion): saved conversations, clean Home entry, River smile face, dev-only switch (`0f05c56`)
- feat(companion): AI Companion for shop owners (dev) (`ac76b8d`)
- fix(home): desktop greeting uses the shop name for phone sign-ins, not the number (`7c64812`)
- fix(locations): keep already-saved shops usable when over the plan limit; only block adding more (`152d0c8`)
- feat(plans): River Apps standard pricing — Partner entry tier, Pro ₱499/mo (was ₱950), Lifetime 1–5 ₱10,000 (was ₱18,000), Lifetime 5+ ₱20,000 (was ₱35,000); location limits enforced client and server; legacy plan ids mapped (`3d789cb`)
- fix(locations): publish per-branch menus so branch bookings use that branch's services and prices (`cff75a6`)
- fix(booking,queue): no past time slots (Now + upcoming, Manila time); cash visits say paid at the chair, not GCash; drop duplicate 'Earlier today' list (`a669a2d`)
- fix(brand): River smile in ink colour directly on the page, no black tile (`e132c7e`)
- fix(brand): official River smile mark from riverLogoPaths (white on black tile); favicon and app icons from approved A3 icon; drop unapproved favicon-derived marks (`1491ee3`)
- feat(brand,nav): River icon logo (black tile SVG), River Mobile 3D nav icons with active/inactive states, rename Community to Moments (/community redirects to /moments) (`dca6ffc`)
- feat(brand,legal): use River Mobile's favicon/app icons; vendor Terms of Service and Privacy Policy linked from sign-in sheet and Settings (`d441cfb`)
- feat(brand): River-family Barbers.ph app icon, favicon, apple icon and web manifest (`19b49bc`)
- fix(queue): stop leaked save counter from freezing booking polls; publish default Haircut so new shops accept bookings; accept without chairs set up (`3f1f8ad`)
- feat(auth): Google + phone only sign-in sheet, phone icon, Safari-safe Google redirect fallback, dev test-number mode (`3f43f1c`)
- feat(settings): shop phone/hours, Storage photo uploads, gate saves behind sign-in; real Home day stats (`655573e`)
- fix(map): serve MapLibre worker from public/ for River Maps (`6b49460`)
- chore(firebase): tenancy rules for both databases and shop-photos bucket; map style env (`b600042`)
- feat(api): River Mobile partner API v1 (discovery, bookings, ticket verify) (`d990430`)
- feat(settings): River Maps shop pin (idealchop/river-maps f7989dc) replaces Google Maps (`9926d23`)
- feat: real Firebase Auth and cloud-backed stores; remove sample data and demo screens (`d97b813`)
- feat(server): Firestore data layer and owner/public/billing APIs on Firebase Admin (`260200d`)
- chore: ignore local secrets and scratch output (`e5b90d5`)
- feat: open on Home, guests browse freely, sign-in only on actions (`7c96867`)

## 2026-10-12

- feat: run the shop from Home, Queue, and Community, with a shareable chair link (`b65d65f`)

## 2026-10-04

- docs: README (setup, routes, structure, kit reuse, data layer, tier gating) + screenshots (`5a1c32c`)
- chore: lint clean (next/link, kiosk countdown effect, postcss config) (`47d200e`)
- feat: demo launcher at / with every screen grouped by device and the tier switch (`160b70e`)
- feat(partner): phone app — home, incoming with accept/decline, scan to verify (mock camera), history, shop with upgrade; fix server tier cookie read (`d4b076c`)
- feat(kiosk): POS 2 tablet flow — barber with recommended haircuts, haircut + add-ons, confirm & ticket (optional info, voucher), in chair with confirm-done, payment (cash/online, tips), feedback; EN/Filipino (`be4c7ee`)
- feat(settings): shop profile, River Mobile verification options, queue & kiosk (Paid), plan switch, kiosk pairing, partner app (`e0dcd87`)
- feat: vouchers & referrals (codes, referral program, create voucher) and messages (default + custom SMS templates, variables, preview, log) (`a6a5a5e`)
- feat(barbers): barber cards with photos and recommended haircuts, chairs, services & prices, default haircut catalog (`faa2692`)
- feat(customers): CRM list (personal vs walk-in, types, perks), detail with history/payments/discounts/membership, queue QR (`9bc9651`)
- feat(sales): KPI row with payment mix, filterable/paginated transactions, daily totals, receipt dialog, CSV export (`0f1c030`)
- feat(queue): chairs, live queue with filters, walk-ins, River Mobile scan-verify/accept, waitlist, online schedule (`3169e0c`)
- feat: app shell (kit AppShell/Sidebar/Topbar), demo tier switch + gating, barber art set, dashboard (`b2fe9cf`)
- chore: Next.js 16 + Tailwind 4 scaffold consuming River Apps UI Kit as pinned submodule; typed data layer with mock repository (`3372900`)
- Initial commit (`ad1804a`)
