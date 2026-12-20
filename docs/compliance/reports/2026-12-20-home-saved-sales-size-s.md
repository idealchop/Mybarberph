# Size S — Home shows saved sales at once (2026-12-20)

Change size: **S**. Owner Home loading after v1.0.56. No schema, API, auth, or claim-amount change.

| Phase | Status | Why |
| :--- | :--- | :--- |
| 00 Core | PASS | Same owner token. Browser still reads `/api` only. Tenant unchanged. |
| 01 Plan | PASS | Paint the last saved sales copy on Home, including a saved 2-day window, while the 8-day read finishes. Keep one Home sales poll. |
| 02 Design | N/A | Same Home layout and wording. Loading placeholders only when no saved copy exists. |
| 03 Build | PASS | `useSavedHomeSalesRows` reads saved windows and does not fetch. Home still calls `useSalesRows(8)` once. |
| 04 Test | PASS | `tests/unit/v1057-home-saved-sales.test.ts`. Execution: lint, typecheck, unit tests. |
| 05 Release | later | Version `1.0.57`. Push `main` and `dev`. App Hosting deploy recorded after `/api/version`. |
| 06 Operate | N/A | Hotfix for slow Home open. Rollback is the previous App Hosting rollout. |

## Cause checked

- v1.0.56 switched Home from `useSalesRows(2)` to `useSalesRows(8)`. Saved copies are keyed by day count, so a phone with only `sales:2:0` had nothing to paint and waited on the 8-day read (15 s timeout).
- The sales-rows cursor still shows saved rows first when that 8-day copy exists. A missing cursor reads the window or the 2-day tail; it does not hide a saved copy.
- To claim still paints the saved remit copy first. The claim snapshot changes Claim/Save reads, not the first Home paint. A missing snap can slow the first remit GET when nothing is saved; that path already existed for building the snap.
