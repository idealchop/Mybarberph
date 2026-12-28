# Size L — River Bridge 2FA on v1.0.58, with bridgeProd (2026-12-28)

Change size: **L**. Ports `feat/river-bridge-2fa-dev` onto `879cafb2` (v1.0.58) and turns on production Bridge wiring. Touches partner auth, booking status, webhooks, env overlays, and docs.

| Phase | Status | Why |
| :--- | :--- | :--- |
| 00 Core | PASS | Browser still uses Firebase Auth only. Partner mutations stay on `/api`. Tenant for owner routes is unchanged. HMAC secrets stay in Secret Manager, never in git. |
| 01 Plan | PASS | Keep every v1.0.51–v1.0.58 shop fix. Port Bridge OIDC + HMAC. Enable `BARBERS_ENV=prod` against `bridgeProd`. |
| 02 Design | PASS | Stage = matching `BARBERS_ENV` + database. Prod audience is the prod hosted origin. Prod webhook URL is `bridgeProd`. Caller SA is `248617671827-compute@developer.gserviceaccount.com`. `customer-salt-barbers-*` stays on the Bridge. |
| 03 Build | PASS | `src/lib/server/river-bridge/config.ts` selects stage keys, audience, and webhook URL. `apphosting.prod.yaml` binds prod secrets. Webhook HMAC path strips `/bridgeProd`. |
| 04 Test | PASS | Unit tests cover dev and prod audience, key ids, webhook URL, SA allowlist, and OIDC+HMAC. Execution: `npm run typecheck && npm run lint && npm test && npm run build` — 506 tests PASS, build PASS. |
| 05 Release | later | Version `1.0.59`. PR targets `dev`. No deploy and no Secret Manager writes in this change. |
| 06 Operate | later | Before a hosted deploy: copy the four prod secrets into `mybarberph`, grant the App Hosting runtime SA accessor, and optionally enable TTL on `barbersdb`. Kill switch: unset `RIVER_WEBHOOKS_ENABLED` or revert the PR. |
