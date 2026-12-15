# Size M — fewer reads for claims and sales (2026-12-15)

Change size: **M**. Money totals and which visits are claimed stay the same. Home, Sales and To claim still show the last saved copy first.

| Phase | Status | Why |
| :--- | :--- | :--- |
| 00 Core | PASS | Same owner token. No new collection. Amounts stay centavos. Tenant stays the verified uid. |
| 01 Plan | PASS | Stop the three money actions from scanning every finished visit when a snapshot is already there. Home polls one sales window. A sales refresh reads visits changed since the last read. |
| 02 Design | N/A | No screen or wording change. |
| 03 Build | PASS | `claimRemit`, `saveClaimAdjust` and the claimed-day edit use the remit snapshot plus changes, and fall back to the full read when that snapshot is missing or a delete raced it. Home derives today and the week card from `useSalesRows(8)`. `sales-rows?since=` merges by id. |
| 04 Test | PASS | `tests/api/remit-money-snap.test.ts` compares the snap path with a full-history result (edits, deletes, day claims, a barber who changed location). `tests/unit/sales-cursor.test.ts` covers the cursor, a same-millisecond visit and a delete. |
| 05 Release | PASS | Version `1.0.56`. This change is on `dev` for the dev app. Not on `main`. No rules, index or billing deploy. |
| 06 Operate | N/A | No new job. A failed refresh leaves the saved rows on screen. |

## Index

No new composite index. The sales refresh filters `updatedAt` on one field. Firestore keeps that single-field index automatically. `salesGone` is a field on the shop document, not a new query. `firestore.indexes.json` is unchanged and was not deployed.

## What can change a claim amount or hide a deleted sale

- A visit written with an `updatedAt` older than the snapshot cursor, and missing from the snapshot pool, is not seen until the next full read. Saves stamp `updatedAt` at the current time, and the next read includes the same millisecond again.
- Claim and Save re-read the open visits they are about to use, so a deleted visit is not included in that amount even when the snapshot still lists it.
- The To claim poll still drops a deleted visit when the delete itself updates the snapshot, and on the pool check (about every 6 hours) when that update did not land.
- A sales delete is kept on the shop document (last 80). The phone removes that row. If more than 80 deletes happen before a phone polls, that phone reads its window once so a dropped id cannot stay on screen.
