# Size S — chair timer stops on tap (2026-12-06)

Change size: **S**. Tapping the running timer finishes the haircut on this phone at once. A poll that still has the visit in the chair does not start the timer again while that save is in flight.

| Phase | Status | Why |
| :--- | :--- | :--- |
| 00 Core | PASS | Same booking write. No schema, no new route, no browser Firestore. |
| 01 Plan | N/A | Bugfix on the existing tap-to-complete control. |
| 02 Design | N/A | The card stays the running number. No new screen. |
| 03 Build | PASS | `finishCut` marks the visit done in the tap. `preferInflightRows` keeps that copy until the server answers. |
| 04 Test | PASS | Unit test for the poll merge. Local preview tap stops the sample timer. |
| 05 Release | N/A | Not requested. |
| 06 Operate | N/A | No deploy. |
