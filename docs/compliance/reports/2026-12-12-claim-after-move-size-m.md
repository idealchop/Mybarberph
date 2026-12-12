# Size M — claim after a barber changes location (2026-12-12)

Change size: **M**. A barber can already move their own link. Claiming that barber's cash failed once the link's location and the visit's location diverged.

| Phase | Status | Why |
| :--- | :--- | :--- |
| 00 Core | PASS | Tenant stays the link's shop. The browser still writes through the API. A visit's location is not taken from the request body on a later save. |
| 01 Plan | PASS | Cash finished before a move stays at that place. Cash finished after the move stays at the new place. Owner and barber totals include both, and a second link that is still at the old place does not also count it. |
| 02 Design | PASS | No new screen. The claim is still per barber and visit location. |
| 03 Build | PASS | A saved visit keeps its location. The link remembers places it left. Claim reads those visits at the place they were worked. |
| 04 Test | PASS | `tests/api/claim-after-location-move.test.ts` covers the failed claim, both locations, and the other link. |
| 05 Release | N/A | Not deployed. |
| 06 Operate | N/A | No new job. The existing activity log still records the move. |
