# Size M — faster page switches and a tapped-nav spinner (2026-12-25)

Change size: **M**. Owner screens, the service worker, and the Moments in-memory cache. No schema, API, auth, or claim-amount change. v1.0.56/v1.0.57 Firestore read-cost savings stay in place.

| Phase | Status | Why |
| :--- | :--- | :--- |
| 00 Core | PASS | Same owner token. Browser still reads `/api` only. No extra Firestore reads. Tenant unchanged. |
| 01 Plan | PASS | Instant spinner on the tapped nav button. Saved RSC payloads open at once. Shop list ready on remount. Moments reuses a 60 s feed. |
| 02 Design | PASS | Option A: swap the tapped icon for a small ink/grey spinner. Bottom tabs also take the active `bg-grey-100` fill. No all-caps labels. |
| 03 Build | PASS | Shared pending state in `src/lib/nav-pending.ts`. RSC stale-while-revalidate in `public/sw.js`. `useShopLocations` hydrates after the first client mount. Moments cache keyed by shop and time. |
| 04 Test | PASS | `tests/unit/v1058-nav-speed.test.ts`. Execution: lint, typecheck, unit tests, build. |
| 05 Release | later | Version `1.0.58`. PR targets `dev`. No deploy in this change. |
| 06 Operate | N/A | No new job. A stuck spinner clears after 6 s. Rollback is the previous App Hosting rollout. |

## Read cost

- Home, Queue, Sales and To claim keep the v1.0.56/v1.0.57 saved-copy and cursor reads.
- Moments skips `GET /api/community` (up to 60 post reads) when the same shop opened the feed less than 60 seconds ago. Post, reply, like, repost and delete still reload.
- Prefetch and the service worker cache page shells only. `/api` stays uncached.
