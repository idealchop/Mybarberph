"use client";
import { useMemo } from "react";
import { cloudSnapshot, cloudStorage, useCloud } from "@/lib/cloud";
import {
  EWALLET_KEY, RIVER_PARTNER_KEY, WALLET_METHODS, availableWallet, parseRiverPartner, parseWallet,
  type WalletMethod, type WalletTransaction,
} from "@/lib/river-partner-model";

export function useRiverPartner() {
  const cloud = useCloud();
  const raw = cloud.values[RIVER_PARTNER_KEY];
  const state = useMemo(() => parseRiverPartner(raw), [raw]);
  return { ...state, enabled: cloud.ready && state.enabled, ready: cloud.ready };
}

export function setRiverPartner(enabled: boolean) {
  const cloud = cloudSnapshot();
  if (!cloud.ready) throw new Error("Your shop is still loading. Try again.");
  if (cloud.mode === "guest") throw new Error("Log in to change River Partner.");
  const prev = parseRiverPartner(cloudStorage.getItem(RIVER_PARTNER_KEY));
  const now = Date.now();
  const acceptedAt = enabled ? now : prev.acceptedAt;
  cloudStorage.setItem(RIVER_PARTNER_KEY, JSON.stringify({ enabled, ...(acceptedAt ? { acceptedAt } : {}), updatedAt: now }));
}

export function useEWallet() {
  const cloud = useCloud();
  const raw = cloud.values[EWALLET_KEY];
  const wallet = useMemo(() => parseWallet(raw), [raw]);
  return { ...wallet, availableCentavos: availableWallet(wallet) };
}

export function addWalletRequest(input: { type: "load" | "withdraw"; amountCentavos: number; method: WalletMethod; account?: string; accountName?: string; bankName?: string }): string {
  const cloud = cloudSnapshot();
  if (!cloud.ready || cloud.mode === "guest") return "Log in to use your E-wallet.";
  if (!parseRiverPartner(cloudStorage.getItem(RIVER_PARTNER_KEY)).enabled) return "Turn on River Partner to use your E-wallet.";
  const { amountCentavos, method, type } = input;
  if (!Number.isSafeInteger(amountCentavos) || amountCentavos <= 0 || amountCentavos > 10_000_000) return "Enter an amount from ₱0.01 to ₱100,000.";
  if (!WALLET_METHODS.includes(method)) return "Choose a payment method.";
  const w = parseWallet(cloudStorage.getItem(EWALLET_KEY));
  const account = (input.account ?? "").replace(/[\s-]/g, "");
  if (type === "withdraw") {
    if (!/^\d{10,20}$/.test(account)) return "Enter a valid GCash, Maya or bank account number.";
    if (!input.accountName?.trim()) return "Enter the account holder’s name.";
    if (method === "Bank transfer" && !input.bankName?.trim()) return "Enter the bank name.";
    if (amountCentavos > availableWallet(w)) return "This amount is more than your available balance.";
  }
  if (w.transactions.length >= 500 && w.transactions.every((t) => t.status === "pending")) return "Cancel a pending request before adding another.";
  const tx: WalletTransaction = {
    id: "wallet-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8),
    type, amountCentavos, method, status: "pending", createdAt: Date.now(),
    ...(type === "withdraw" ? {
      accountLast4: account.slice(-4),
      ...(input.accountName?.trim() ? { accountName: input.accountName.trim().slice(0, 80) } : {}),
      ...(method === "Bank transfer" && input.bankName?.trim() ? { bankName: input.bankName.trim().slice(0, 60) } : {}),
    } : {}),
  };
  let transactions = [tx, ...w.transactions];
  while (transactions.length > 500) {
    let index = -1;
    for (let i = transactions.length - 1; i >= 0; i--) {
      if (transactions[i]?.status !== "pending") { index = i; break; }
    }
    if (index < 0) break;
    transactions = transactions.filter((_, i) => i !== index);
  }
  try {
    cloudStorage.setItem(EWALLET_KEY, JSON.stringify({ ...w, transactions }));
    return "";
  } catch {
    return "Couldn’t save this request. Try again.";
  }
}

export function cancelWalletRequest(id: string): string {
  if (!parseRiverPartner(cloudStorage.getItem(RIVER_PARTNER_KEY)).enabled) return "Turn on River Partner to use your E-wallet.";
  const w = parseWallet(cloudStorage.getItem(EWALLET_KEY));
  if (!w.transactions.some((t) => t.id === id && t.status === "pending")) return "";
  try {
    cloudStorage.setItem(EWALLET_KEY, JSON.stringify({
      ...w,
      transactions: w.transactions.map((t) => t.id === id ? { ...t, status: "cancelled" } : t),
    }));
    return "";
  } catch {
    return "Couldn’t cancel this request. Try again.";
  }
}
