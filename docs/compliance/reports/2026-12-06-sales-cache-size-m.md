# Size M — sales and claim amounts from the phone (2026-12-06)

Change size: **M**. Saved Sales and To claim stay on the device. A later open does not re-read finished days.

| Phase | Status | Why |
| :--- | :--- | :--- |
| 00 Core | PASS | Same owner token. No new collection. Amounts stay centavos. |
| 01 Plan | PASS | Show the saved figures first. Refresh only today and anything still open. Shimmer when nothing is saved yet. |
| 02 Design | N/A | Same screens. A shimmer stands in for an amount that has no saved copy. |
| 03 Build | PASS | `sales-rows?tail=1` re-reads two Manila days and the phone keeps the older days. `remit-claims?stamp=` skips the read when the snap has not moved. |
| 04 Test | PASS | `tests/unit/v1051-perf-quick-wins.test.ts` covers the saved revision and the day merge. |
| 05 Release | N/A | Not deployed in this change. |
| 06 Operate | N/A | No new job. A failed refresh leaves the saved amounts on screen. |
