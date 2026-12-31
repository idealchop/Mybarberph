# Size M — Update Barbers PH page (2026-12-31)

Change size: **M**. New full-screen update overlay and deploy detection. No schema, API mutation, auth, or Firestore change.

| Phase | Status | Why |
| :--- | :--- | :--- |
| 00 Core | PASS | Browser still reads `/api` only. Version check is `GET /api/version`. No Firestore. Tenant unchanged. |
| 01 Plan | PASS | Show a full-screen page when the deployed build id differs from the running one. Skip for the session. Update reloads after skipWaiting. |
| 02 Design | PASS | White overlay, Barbers.ph mark, partner hero without icons or location pill, Skip + Update. 16 px minimum on the page copy. |
| 03 Build | PASS | `src/lib/app-update.ts`, `src/components/pwa/update-prompt.tsx`, root layout mount. Replaces the small PWA update bar. |
| 04 Test | PASS | `tests/unit/v1060-update-page.test.ts`. Local headless check of current vs simulated newer build. Screenshots in `docs/screenshots/update-page/`. |
| 05 Release | later | Version `1.0.60`. Push `main` and fast-forward `dev`. No deploy in this change. |
| 06 Operate | N/A | No new job. Rollback is the previous App Hosting rollout. |

## Detection

- Running id: `NEXT_PUBLIC_BUILD_ID`. Deployed id: `GET /api/version` (`cache: "no-store"`, query `_v`).
- `/api/version` is cheaper than fetching `/` HTML, is already the app's build source, and the service worker never caches `/api`.
- Hidden when either id is unknown, offline, or the fetch fails.
