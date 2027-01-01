/** River Partner opt-in and shop E-wallet records, saved in the shop's private state. */
export const RIVER_PARTNER_KEY = "barbers.river-partner";
export const EWALLET_KEY = "barbers.e-wallet";

export interface RiverPartnerState {
  enabled: boolean;
  acceptedAt?: number;
  updatedAt?: number;
}

export const WALLET_METHODS = ["GCash", "Maya", "Bank transfer"] as const;
export type WalletMethod = typeof WALLET_METHODS[number];

export interface WalletTransaction {
  id: string;
  type: "load" | "withdraw";
  amountCentavos: number;
  method: WalletMethod;
  /** Last four digits only. */
  accountLast4?: string;
  accountName?: string;
  bankName?: string;
  status: "pending" | "completed" | "cancelled";
  createdAt: number;
}

export interface WalletState {
  balanceCentavos: number;
  transactions: WalletTransaction[];
}

function parse(raw: string | null | undefined): Record<string, unknown> {
  try {
    const v: unknown = raw ? JSON.parse(raw) : null;
    return v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

/**
 * River Partner is ON by default: a shop that never saved the setting (no record, or no boolean
 * enabled) reads as ON. Only an explicit enabled: false turns it off.
 */
export function parseRiverPartner(raw: string | null | undefined): RiverPartnerState {
  const v = parse(raw);
  return {
    enabled: v.enabled !== false,
    ...(typeof v.acceptedAt === "number" ? { acceptedAt: v.acceptedAt } : {}),
    ...(typeof v.updatedAt === "number" ? { updatedAt: v.updatedAt } : {}),
  };
}

export function parseWallet(raw: string | null | undefined): WalletState {
  const v = parse(raw);
  const balanceCentavos = typeof v.balanceCentavos === "number" && Number.isSafeInteger(v.balanceCentavos) && v.balanceCentavos >= 0 ? v.balanceCentavos : 0;
  const transactions = Array.isArray(v.transactions) ? v.transactions.filter((t): t is WalletTransaction => {
    if (!t || typeof t !== "object") return false;
    const x = t as Partial<WalletTransaction>;
    return typeof x.id === "string" && (x.type === "load" || x.type === "withdraw")
      && typeof x.amountCentavos === "number" && Number.isSafeInteger(x.amountCentavos) && x.amountCentavos > 0
      && WALLET_METHODS.includes(x.method as WalletMethod)
      && (x.status === "pending" || x.status === "completed" || x.status === "cancelled")
      && typeof x.createdAt === "number";
  }) : [];
  return { balanceCentavos, transactions };
}

/** Pending withdrawals reserve part of the balance so the same money can't be requested twice. */
export function availableWallet(w: WalletState): number {
  const reserved = w.transactions.filter((t) => t.type === "withdraw" && t.status === "pending").reduce((s, t) => s + t.amountCentavos, 0);
  return Math.max(0, w.balanceCentavos - reserved);
}

export function amountToCentavos(text: string): number | null {
  const s = text.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const cents = Math.round(Number(s) * 100);
  return Number.isSafeInteger(cents) && cents > 0 && cents <= 10_000_000 ? cents : null;
}
