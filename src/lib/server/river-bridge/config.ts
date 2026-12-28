import "server-only";
import type { ActiveSecret } from "./verify";

/**
 * River Bridge ↔ Barbers.ph settings. Stage is BARBERS_ENV plus the matching named database:
 * dev → barbersdb-dev, prod → barbersdb. Anything else fails closed (503 not_configured, no webhooks).
 * The old shared RIVER_MOBILE_API_KEY is never read.
 */
export const DEV_ORIGIN = "https://barbers-ph-dev--mybarberph.asia-southeast1.hosted.app";
export const PROD_ORIGIN = "https://barbers-ph--mybarberph.asia-southeast1.hosted.app";
/** Prod audiences. A token minted for these is never accepted on dev. */
export const PROD_AUDIENCES = [PROD_ORIGIN, "https://barbersph.web.app"] as const;
/**
 * Factor 1 allowlist: River Bridge runtime service account on rivermobile-ph (project number 248617671827).
 * Dev `bridge` and prod `bridgeProd` both run as this default Compute Engine SA unless a custom SA is set.
 */
export const BRIDGE_SERVICE_ACCOUNT = "248617671827-compute@developer.gserviceaccount.com";
/** @deprecated Use BRIDGE_SERVICE_ACCOUNT. Kept so existing tests keep compiling. */
export const BRIDGE_SERVICE_ACCOUNT_DEV = BRIDGE_SERVICE_ACCOUNT;
/** Webhook receivers; also the OIDC audience this app mints for webhooks. */
export const WEBHOOK_URL_DEV = "https://asia-southeast1-rivermobile-ph.cloudfunctions.net/bridge/hooks/barbers";
export const WEBHOOK_URL_PROD = "https://asia-southeast1-rivermobile-ph.cloudfunctions.net/bridgeProd/hooks/barbers";

/** Key ids → env var bound to the Secret Manager secret of the same name. */
export const REQUEST_KEYS_DEV = [
  { keyId: "bridge-to-barbers-dev-v1", env: "RIVER_BRIDGE_REQUEST_SECRET_V1" },
  { keyId: "bridge-to-barbers-dev-v2", env: "RIVER_BRIDGE_REQUEST_SECRET_V2" },
] as const;
export const REQUEST_KEYS_PROD = [
  { keyId: "bridge-to-barbers-prod-v1", env: "RIVER_BRIDGE_REQUEST_SECRET_V1" },
  { keyId: "bridge-to-barbers-prod-v2", env: "RIVER_BRIDGE_REQUEST_SECRET_V2" },
] as const;
export const WEBHOOK_KEYS_DEV = [
  { keyId: "barbers-to-bridge-dev-v1", env: "RIVER_BRIDGE_WEBHOOK_SECRET_V1" },
  { keyId: "barbers-to-bridge-dev-v2", env: "RIVER_BRIDGE_WEBHOOK_SECRET_V2" },
] as const;
export const WEBHOOK_KEYS_PROD = [
  { keyId: "barbers-to-bridge-prod-v1", env: "RIVER_BRIDGE_WEBHOOK_SECRET_V1" },
  { keyId: "barbers-to-bridge-prod-v2", env: "RIVER_BRIDGE_WEBHOOK_SECRET_V2" },
] as const;
/** Dev aliases kept for existing tests. */
export const REQUEST_KEYS = REQUEST_KEYS_DEV;
export const WEBHOOK_KEYS = WEBHOOK_KEYS_DEV;

export const SCOPES = ["shops:read", "orders:read", "orders:write", "checkin:write"] as const;
export type Scope = (typeof SCOPES)[number];
/** Scopes per caller. Only what Barbers.ph implements. */
const GRANTS: Record<string, readonly Scope[]> = { [BRIDGE_SERVICE_ACCOUNT]: SCOPES };
export function scopesFor(caller: string, devKey = false): readonly Scope[] {
  if (devKey) return SCOPES;
  return GRANTS[caller] ?? [];
}

type Env = Record<string, string | undefined>;
const DEV_DB = "barbersdb-dev";
const PROD_DB = "barbersdb";

export type BridgeStage = "dev" | "prod";

/** Matching BARBERS_ENV + database, or null when the pair is missing or mixed. */
export function bridgeStage(env: Env): BridgeStage | null {
  const db = (env.FIRESTORE_DATABASE_ID || env.NEXT_PUBLIC_FIRESTORE_DATABASE_ID || "").trim();
  if (env.BARBERS_ENV === "dev" && db === DEV_DB) return "dev";
  if (env.BARBERS_ENV === "prod" && db === PROD_DB) return "prod";
  return null;
}

const secretsFrom = (env: Env, keys: readonly { keyId: string; env: string }[]): ActiveSecret[] =>
  keys.map((k) => ({ keyId: k.keyId, secret: (env[k.env] || "").trim() })).filter((k) => k.secret.length > 0);

export type PartnerConfig =
  | { ok: true; audience: string; allowedEmails: string[]; secrets: ActiveSecret[]; allowKeyFallback: boolean; devApiKey?: string; requireHttps: boolean }
  | { ok: false; reason: string };

/** Receiver config for Bridge → Barbers requests, or why it is off. */
export function partnerConfig(env: Env = process.env): PartnerConfig {
  const stage = bridgeStage(env);
  if (!stage) return { ok: false, reason: "not_configured_stage" };
  const audience = stage === "prod" ? PROD_ORIGIN : DEV_ORIGIN;
  if (stage === "dev" && (PROD_AUDIENCES as readonly string[]).includes(audience)) return { ok: false, reason: "prod_audience" };
  if (stage === "prod" && audience === DEV_ORIGIN) return { ok: false, reason: "dev_audience" };
  const secrets = secretsFrom(env, stage === "prod" ? REQUEST_KEYS_PROD : REQUEST_KEYS_DEV);
  if (!secrets.length) return { ok: false, reason: "no_request_secrets" };
  // Local/emulator only: a per-app key may replace factor 1 (never HMAC). Never in a production build.
  const devApiKey = (env.RIVER_DEV_API_KEY || "").trim();
  const allowKeyFallback = env.NODE_ENV !== "production" && devApiKey.length >= 16;
  const requireHttps = env.NODE_ENV === "production" || env.RIVER_ALLOW_HTTP !== "1";
  return { ok: true, audience, allowedEmails: [BRIDGE_SERVICE_ACCOUNT], secrets, allowKeyFallback, devApiKey: allowKeyFallback ? devApiKey : undefined, requireHttps };
}

export type WebhookConfig = { ok: true; url: string; audience: string; keyId: string; secret: string } | { ok: false; reason: string };

/** Sender config for Barbers → Bridge status webhooks, or why they are off. */
export function webhookConfig(env: Env = process.env): WebhookConfig {
  const stage = bridgeStage(env);
  if (!stage) return { ok: false, reason: "not_configured_stage" };
  if (env.RIVER_WEBHOOKS_ENABLED !== "1") return { ok: false, reason: "disabled" };
  const secrets = secretsFrom(env, stage === "prod" ? WEBHOOK_KEYS_PROD : WEBHOOK_KEYS_DEV);
  const wanted = (env.RIVER_WEBHOOK_KEY_ID || "").trim();
  const pick = (wanted && secrets.find((s) => s.keyId === wanted)) || secrets[0];
  if (!pick) return { ok: false, reason: "no_webhook_secret" };
  const url = stage === "prod" ? WEBHOOK_URL_PROD : WEBHOOK_URL_DEV;
  return { ok: true, url, audience: url, keyId: pick.keyId, secret: pick.secret };
}
