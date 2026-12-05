# Size M — barber sets their own location (2026-12-05)

Change size: **M**. A barber can move their own chair to a location the shop already has. No new collection. Share, Active and the menu stay owner-only.

| Phase | Status | Why |
| :--- | :--- | :--- |
| 00 Core | PASS | Tenant stays the chair-link shop. The browser still writes through the API. Location must be one of the shop's places. |
| 01 Plan | PASS | Barbers who work more than one branch change the place themselves. The owner reads the same chairs document. |
| 02 Design | PASS | Location picker on My profile, same list the owner uses. Locked while a haircut is in progress. |
| 03 Build | PASS | `PATCH /api/barber/:token/profile` accepts `locationId` for this link's chair only. `queueRev` bumps so the owner poll reloads. |
| 04 Test | PASS | `tests/api/barber-self-edit.test.ts` covers the move, a bad location, a move during a cut, and a name clash. |
| 05 Release | N/A | Not deployed in this change. |
| 06 Operate | N/A | No new job or alert. The existing activity log records the move. |
