"use client";
import { useId, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Check, Landmark, ReceiptText, Smartphone } from "lucide-react";
import { Input } from "@river-apps/ui";
import { BottomSheet } from "@/components/common/bottom-sheet";
import { Button } from "@/components/common/button";
import { RiverIcon } from "@/components/common/river-icon";
import { peso } from "@/lib/format";
import { addWalletRequest, cancelWalletRequest, useEWallet, useRiverPartner } from "@/lib/river-partner";
import { WALLET_METHODS, amountToCentavos, type WalletMethod, type WalletTransaction } from "@/lib/river-partner-model";

type Sheet = "withdraw" | "load" | "history";

const when = (ms: number) => new Date(ms).toLocaleString("en-US", { timeZone: "Asia/Manila", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
const MAX_REQUEST = 10_000_000;

export function EWalletCard() {
  const partner = useRiverPartner();
  const wallet = useEWallet();
  const [sheet, setSheet] = useState<Sheet | null>(null);
  if (!partner.enabled) return null;
  const close = () => setSheet(null);
  const pending = wallet.transactions.filter((t) => t.status === "pending").length;
  return (
    <section aria-label="E-wallet" className="flex h-full min-w-0 flex-col rounded-card bg-surface px-4 py-4 text-ink shadow-card ring-1 ring-inset ring-[#ECEBE8]">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <RiverIcon name="payments" size={30} />
          <p className="text-[15px] font-bold tracking-[-0.01em] text-ink">E-wallet</p>
        </div>
        <button type="button" aria-haspopup="dialog" onClick={() => setSheet("history")}
          className="cursor-pointer border-0 bg-transparent p-1 text-[13px] font-semibold text-[#57534E] underline-offset-4 transition-colors hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">
          History
        </button>
      </div>

      <div className="mt-3 flex flex-1 flex-col justify-center rounded-[16px] bg-[#FAFAF9] px-4 py-4 ring-1 ring-inset ring-[#F0EFEC]">
        <b className="block break-words text-[36px] font-bold leading-none tracking-[-0.04em] text-ink tabular-nums">{peso(wallet.availableCentavos)}</b>
        <p className="mt-1.5 text-[12.5px] font-medium text-muted">Available balance</p>
        <div className="mt-3.5 border-t border-[#ECEBE8] pt-3 text-[12px] font-medium text-muted">
          {wallet.availableCentavos !== wallet.balanceCentavos
            ? peso(wallet.balanceCentavos - wallet.availableCentavos) + " reserved for pending withdrawals"
            : pending > 0 ? pending + (pending === 1 ? " pending request" : " pending requests") : "No pending requests"}
        </div>
      </div>

      <div className="mt-auto grid grid-cols-2 gap-2.5 pt-4">
        <button type="button" aria-haspopup="dialog" onClick={() => setSheet("withdraw")}
          className="flex h-11 min-w-0 cursor-pointer items-center justify-center gap-2 rounded-[12px] border border-[#E7E5E1] bg-white px-3 text-[14px] font-semibold text-ink shadow-[0_1px_2px_rgba(28,25,23,0.04)] transition-[background-color,transform] hover:bg-[#FAFAF9] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">
          <ArrowUpRight size={16} strokeWidth={1.9} aria-hidden />Withdraw
        </button>
        <button type="button" aria-haspopup="dialog" onClick={() => setSheet("load")}
          className="flex h-11 min-w-0 cursor-pointer items-center justify-center gap-2 rounded-[12px] border border-ink bg-ink px-3 text-[14px] font-semibold text-on-ink shadow-[0_1px_2px_rgba(16,16,24,0.12)] transition-[background-color,transform] hover:bg-[#333333] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">
          <ArrowDownLeft size={16} strokeWidth={1.9} aria-hidden />Load
        </button>
      </div>
      {sheet === "history" ? <WalletHistory onClose={close} />
        : sheet === "withdraw" ? <WithdrawSheet onClose={close} onHistory={() => setSheet("history")} />
        : sheet === "load" ? <LoadSheet onClose={close} onHistory={() => setSheet("history")} /> : null}
    </section>
  );
}

function SavedRequest({ type, amount, method, onClose, onHistory }: { type: "load" | "withdraw"; amount: number; method: WalletMethod; onClose: () => void; onHistory: () => void }) {
  return (
    <BottomSheet title={type === "withdraw" ? "Withdrawal requested" : "Load requested"} onClose={onClose} solid footer={<Button fullWidth onClick={onClose}>Done</Button>}>
      <div className="py-6 text-center" role="status">
        <span className={"mx-auto inline-flex size-14 items-center justify-center rounded-full " + (type === "load" ? "bg-[#F0FBF5] text-[#047857]" : "bg-[#F4F4F2] text-ink")}>
          {type === "withdraw" ? <ArrowUpRight size={26} aria-hidden /> : <ArrowDownLeft size={26} aria-hidden />}
        </span>
        <b className="mt-3 block text-[28px] tracking-[-0.03em] tabular-nums">{peso(amount)}</b>
        <StatusBadge status="pending" />
        <p className="mx-auto mt-3 max-w-[320px] text-[14px] font-medium leading-5 text-muted">Your {type === "withdraw" ? "withdrawal" : "load"} request via {method} was saved. No money has been transferred.</p>
        <button type="button" onClick={onHistory} className="mt-4 cursor-pointer border-0 bg-transparent p-1 text-[13px] font-semibold text-ink underline underline-offset-4">View history</button>
      </div>
    </BottomSheet>
  );
}

function WithdrawSheet({ onClose, onHistory }: { onClose: () => void; onHistory: () => void }) {
  const wallet = useEWallet();
  const formId = useId();
  const amountId = useId();
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<WalletMethod>("GCash");
  const [accountName, setAccountName] = useState("");
  const [account, setAccount] = useState("");
  const [bankName, setBankName] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<number | null>(null);
  const available = wallet.availableCentavos;
  const cents = amountToCentavos(amount);
  const max = Math.min(available, MAX_REQUEST);

  const choose = (n: number) => { setAmount(String(n / 100)); setError(""); };
  const submit = () => {
    setError("");
    if (cents == null) { setError("Enter an amount from ₱0.01 to ₱100,000, with up to 2 decimal places."); return; }
    const problem = addWalletRequest({ type: "withdraw", amountCentavos: cents, method, account, accountName, bankName });
    if (problem) { setError(problem); return; }
    setSaved(cents);
  };
  if (saved != null) return <SavedRequest type="withdraw" amount={saved} method={method} onClose={onClose} onHistory={onHistory} />;

  return (
    <BottomSheet title="Withdraw" subtitle="Send funds from your shop’s E-wallet" onClose={onClose} solid
      footer={<Button fullWidth data-auth="action" type="submit" form={formId} disabled={available <= 0}>{cents != null ? "Withdraw " + peso(cents) : "Request withdrawal"}</Button>}>
      <form id={formId} className="flex flex-col gap-5 pb-2 pt-1" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div className="flex items-center justify-between gap-3 rounded-[16px] border border-[#E7E5E1] bg-white px-4 py-3.5">
          <span className="flex min-w-0 items-center gap-3">
            <span className="inline-flex size-10 flex-none items-center justify-center rounded-full bg-[#F4F4F2] text-ink" aria-hidden><ArrowUpRight size={19} strokeWidth={1.8} /></span>
            <span><span className="block text-[12px] font-medium text-muted">Available to withdraw</span><b className="block text-[20px] leading-tight tracking-[-0.025em] tabular-nums">{peso(available)}</b></span>
          </span>
          <button type="button" disabled={max <= 0} onClick={() => choose(max)} className="cursor-pointer border-0 bg-transparent p-1 text-[12.5px] font-semibold text-ink underline underline-offset-4 disabled:cursor-not-allowed disabled:text-[#A8A29E] disabled:no-underline">{available > MAX_REQUEST ? "Use maximum" : "Use all"}</button>
        </div>

        {available <= 0 ? <p className="-mt-2 text-[12.5px] font-medium text-muted">You don’t have any available balance to withdraw yet.</p> : null}

        <div>
          <label htmlFor={amountId} className="mb-2 block text-[13.5px] font-bold">Withdrawal amount</label>
          <AmountField id={amountId} value={amount} onChange={(v) => { setAmount(v); setError(""); }} />
          <div className="mt-2 grid grid-cols-3 gap-2" aria-label="Withdrawal amount presets">
            {[10000, 50000, 100000].map((n) => (
              <button key={n} type="button" disabled={n > available} aria-pressed={cents === n} onClick={() => choose(n)}
                className={"h-10 cursor-pointer rounded-full border text-[13px] font-semibold tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-40 " + (cents === n ? "border-ink bg-ink text-on-ink" : "border-[#E7E5E1] bg-white text-ink hover:bg-[#FAFAF9]")}>{peso(n)}</button>
            ))}
          </div>
          {cents != null ? <p className={"mt-2 text-[12px] font-medium " + (cents > available ? "text-[#D92D20]" : "text-muted")}>{cents > available ? "This amount is more than your available balance." : "Available after this request: " + peso(available - cents)}</p> : null}
        </div>

        <fieldset className="min-w-0 border-t border-[#F0EFEC] pt-4">
          <legend className="sr-only">Payout destination</legend>
          <p className="mb-2 text-[13.5px] font-bold" aria-hidden>Send to</p>
          <div className="grid grid-cols-3 gap-1 rounded-[14px] bg-[#F4F4F2] p-1" role="radiogroup" aria-label="Payout destination">
            {WALLET_METHODS.map((m) => (
              <button key={m} type="button" role="radio" aria-checked={method === m} onClick={() => { setMethod(m); setError(""); }}
                className={"min-h-10 cursor-pointer rounded-[10px] px-1 text-[12.5px] font-semibold transition " + (method === m ? "bg-white text-ink shadow-[0_1px_3px_rgba(28,25,23,0.12)]" : "text-[#787570] hover:text-ink")}>{m === "Bank transfer" ? "Bank" : m}</button>
            ))}
          </div>
          <div className="mt-3 flex flex-col gap-3">
            {method === "Bank transfer" ? <Input size="md" label="Bank name" placeholder="e.g. BDO, BPI, UnionBank" autoComplete="off" maxLength={60} value={bankName} onChange={(e) => { setBankName(e.target.value); setError(""); }} /> : null}
            <Input size="md" label="Account name" placeholder="Name of the account holder" autoComplete="name" maxLength={80} value={accountName} onChange={(e) => { setAccountName(e.target.value); setError(""); }} />
            <Input size="md" label={method === "Bank transfer" ? "Bank account number" : method + " mobile number"} inputMode="numeric" autoComplete="off" placeholder={method === "Bank transfer" ? "Account number" : "09XX XXX XXXX"} value={account} maxLength={24} onChange={(e) => { setAccount(e.target.value); setError(""); }} />
          </div>
        </fieldset>

        <p className="rounded-[12px] bg-[#FAFAF9] px-3.5 py-3 text-[12px] font-medium leading-[18px] text-muted">This saves a withdrawal request. Online payouts aren’t connected yet, so no money is sent from this screen. Only the last four digits of your account number are saved.</p>
        {error ? <p role="alert" className="-mt-2 text-[13px] font-semibold text-[#D92D20]">{error}</p> : null}
      </form>
    </BottomSheet>
  );
}

function LoadSheet({ onClose, onHistory }: { onClose: () => void; onHistory: () => void }) {
  const wallet = useEWallet();
  const formId = useId();
  const amountId = useId();
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<WalletMethod>("GCash");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<number | null>(null);
  const cents = amountToCentavos(amount);

  const submit = () => {
    setError("");
    if (cents == null) { setError("Enter an amount from ₱0.01 to ₱100,000, with up to 2 decimal places."); return; }
    const problem = addWalletRequest({ type: "load", amountCentavos: cents, method });
    if (problem) { setError(problem); return; }
    setSaved(cents);
  };
  if (saved != null) return <SavedRequest type="load" amount={saved} method={method} onClose={onClose} onHistory={onHistory} />;

  return (
    <BottomSheet title="Load E-wallet" subtitle="Add funds to your shop’s E-wallet" onClose={onClose} solid
      footer={<Button fullWidth data-auth="action" type="submit" form={formId}>{cents != null ? "Load " + peso(cents) + " with " + method : "Request load"}</Button>}>
      <form id={formId} className="flex flex-col gap-5 pb-2 pt-1" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div className="rounded-[18px] bg-[#F0FBF5] px-4 pb-4 pt-5 ring-1 ring-inset ring-[#D7F0E2]">
          <div className="mb-3 flex items-center justify-center">
            <span className="inline-flex size-9 items-center justify-center rounded-full bg-white text-[#047857] shadow-[0_1px_2px_rgba(6,78,59,0.08)]" aria-hidden><ArrowDownLeft size={18} strokeWidth={1.9} /></span>
          </div>
          <label htmlFor={amountId} className="mb-2 block text-center text-[13px] font-semibold text-[#047857]">How much would you like to add?</label>
          <div className="flex items-center justify-center gap-1 rounded-[14px] focus-within:bg-white/60">
            <span className="text-[28px] font-semibold text-[#57534E]" aria-hidden>₱</span>
            <input id={amountId} inputMode="decimal" autoComplete="off" placeholder="0" value={amount} maxLength={10} onChange={(e) => { setAmount(e.target.value); setError(""); }}
              className="h-14 w-[190px] min-w-0 bg-transparent text-center text-[40px] font-bold tracking-[-0.04em] text-ink tabular-nums outline-none placeholder:text-[#A8A29E]" />
          </div>
          <div className="mt-3 grid grid-cols-4 gap-2" aria-label="Load amount presets">
            {[500, 1000, 2000, 5000].map((n) => (
              <button key={n} type="button" aria-pressed={cents === n * 100} onClick={() => { setAmount(String(n)); setError(""); }}
                className={"h-10 min-w-0 cursor-pointer rounded-[11px] border px-1 text-[12.5px] font-semibold tabular-nums transition-colors " + (cents === n * 100 ? "border-[#059669] bg-[#059669] text-white" : "border-[#D7E8DE] bg-white text-ink hover:border-[#059669]")}>{peso(n * 100)}</button>
            ))}
          </div>
        </div>

        <fieldset className="min-w-0">
          <legend className="mb-2 text-[13.5px] font-bold">Payment method</legend>
          <div className="flex flex-col gap-2" role="radiogroup" aria-label="Payment method">
            {WALLET_METHODS.map((m) => (
              <button key={m} type="button" role="radio" aria-checked={method === m} onClick={() => { setMethod(m); setError(""); }}
                className={"flex min-h-[54px] w-full cursor-pointer items-center gap-3 rounded-[14px] border px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink " + (method === m ? "border-ink bg-[#FAFAF9]" : "border-[#E7E5E1] bg-white hover:bg-[#FAFAF9]")}>
                <span className="inline-flex size-9 flex-none items-center justify-center rounded-[10px] bg-[#F4F4F2] text-ink" aria-hidden>{m === "Bank transfer" ? <Landmark size={17} strokeWidth={1.8} /> : <Smartphone size={17} strokeWidth={1.8} />}</span>
                <span className="min-w-0 flex-1"><b className="block text-[14px]">{m}</b><small className="block text-[11.5px] font-medium text-muted">{m === "Bank transfer" ? "From your bank account" : "From your " + m + " mobile wallet"}</small></span>
                <span className={"inline-flex size-5 flex-none items-center justify-center rounded-full border " + (method === m ? "border-ink bg-ink text-white" : "border-[#D6D3CD] bg-white")} aria-hidden>{method === m ? <Check size={12} strokeWidth={2.6} /> : null}</span>
              </button>
            ))}
          </div>
        </fieldset>

        <div className="rounded-[12px] border border-[#F0EFEC] px-3.5 py-3">
          <div className="flex items-center justify-between gap-3 text-[12.5px] font-medium"><span className="text-muted">Current available balance</span><b className="tabular-nums">{peso(wallet.availableCentavos)}</b></div>
          <p className="mt-2 text-[12px] font-medium leading-[18px] text-muted">This saves a load request. Online top-ups aren’t connected yet, and your balance changes only after a load is completed.</p>
        </div>
        {error ? <p role="alert" className="-mt-2 text-[13px] font-semibold text-[#D92D20]">{error}</p> : null}
      </form>
    </BottomSheet>
  );
}

function AmountField({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex h-[54px] items-center gap-2 rounded-[14px] border border-[#E7E5E1] bg-white px-4 focus-within:border-ink focus-within:ring-1 focus-within:ring-ink">
      <span className="text-[22px] font-semibold text-[#787570]" aria-hidden>₱</span>
      <input id={id} inputMode="decimal" autoComplete="off" placeholder="0.00" value={value} maxLength={10} onChange={(e) => onChange(e.target.value)}
        className="h-full min-w-0 flex-1 bg-transparent text-[24px] font-bold tracking-[-0.025em] text-ink tabular-nums outline-none placeholder:font-medium placeholder:text-[#C4C0BA]" />
    </div>
  );
}

function StatusBadge({ status }: { status: WalletTransaction["status"] }) {
  const style = status === "completed" ? "bg-[#F0FBF5] text-[#047857] ring-[#CDEBD9]"
    : status === "pending" ? "bg-[#FFF8E8] text-[#9A6700] ring-[#F3E4BC]"
    : "bg-[#F4F4F2] text-[#787570] ring-[#E7E5E1]";
  return <span className={"inline-flex h-[21px] items-center rounded-full px-2 text-[11px] font-semibold capitalize ring-1 ring-inset " + style}>{status}</span>;
}

function WalletHistory({ onClose }: { onClose: () => void }) {
  const wallet = useEWallet();
  const [filter, setFilter] = useState<"all" | "load" | "withdraw">("all");
  const [status, setStatus] = useState<"all" | WalletTransaction["status"]>("all");
  const [error, setError] = useState("");
  const rows = wallet.transactions
    .filter((t) => (filter === "all" || t.type === filter) && (status === "all" || t.status === status))
    .slice().sort((a, b) => b.createdAt - a.createdAt);
  const pending = wallet.transactions.filter((t) => t.status === "pending").length;

  return (
    <BottomSheet title="E-wallet history" subtitle="Loads and withdrawals for your shop" onClose={onClose} solid tall>
      <div className="pb-2 pt-1">
        <div className="flex items-center justify-between gap-3 rounded-[16px] bg-[#FAFAF9] px-4 py-3.5 ring-1 ring-inset ring-[#F0EFEC]">
          <div><p className="text-[11.5px] font-medium text-muted">Available balance</p><b className="block text-[22px] leading-tight tracking-[-0.03em] tabular-nums">{peso(wallet.availableCentavos)}</b></div>
          <div className="text-right"><p className="text-[11.5px] font-medium text-muted">Pending requests</p><b className="block text-[22px] leading-tight tracking-[-0.03em] tabular-nums">{pending}</b></div>
        </div>

        <div className="mt-4 flex items-center justify-between gap-2">
          <div className="flex min-w-0 gap-1.5" role="group" aria-label="Transaction type">
            {([["all", "All"], ["load", "Load"], ["withdraw", "Withdraw"]] as const).map(([k, label]) => (
              <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}
                className={"h-8 cursor-pointer rounded-full px-3 text-[12.5px] font-semibold transition-colors " + (filter === k ? "bg-ink text-on-ink" : "bg-[#F4F4F2] text-[#57534E] hover:bg-[#ECEBE8]")}>{label}</button>
            ))}
          </div>
          <select aria-label="Transaction status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}
            className="h-8 flex-none cursor-pointer rounded-[10px] border border-[#E7E5E1] bg-white px-2 text-[12px] font-semibold text-ink outline-none focus-visible:ring-2 focus-visible:ring-ink">
            <option value="all">All statuses</option>
            <option value="pending">Pending</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>

        <div className="mb-2 mt-4 flex items-center justify-between px-0.5">
          <p className="text-[12px] font-semibold text-muted">Transactions</p>
          <p className="text-[12px] font-medium text-muted tabular-nums" aria-live="polite">{rows.length}</p>
        </div>
        {error ? <p role="alert" className="mb-2 text-[13px] font-semibold text-[#D92D20]">{error}</p> : null}
        {rows.length === 0 ? (
          <div className="rounded-[18px] border border-dashed border-[#E7E5E1] px-5 py-10 text-center">
            <span className="mx-auto inline-flex size-12 items-center justify-center rounded-full bg-[#F7F7F5] text-[#787570]"><ReceiptText size={22} strokeWidth={1.6} aria-hidden /></span>
            <b className="mt-3 block text-[15px]">{wallet.transactions.length === 0 ? "No transactions yet" : "No matching transactions"}</b>
            <p className="mx-auto mt-1 max-w-[270px] text-[13px] font-medium leading-5 text-muted">{wallet.transactions.length === 0 ? "Your loads and withdrawals will appear here." : "Try another transaction type or status."}</p>
            {wallet.transactions.length > 0 ? <button type="button" onClick={() => { setFilter("all"); setStatus("all"); }} className="mt-3 cursor-pointer border-0 bg-transparent p-1 text-[13px] font-semibold text-ink underline underline-offset-4">Clear filters</button> : null}
          </div>
        ) : (
          <ul className="overflow-hidden rounded-[16px] border border-[#ECEBE8] bg-white" aria-label="E-wallet transactions">
            {rows.map((t) => (
              <li key={t.id} className="border-b border-[#F0EFEC] px-3.5 py-3.5 last:border-b-0">
                <div className="flex items-start gap-3">
                  <span className={"mt-0.5 inline-flex size-9 flex-none items-center justify-center rounded-full " + (t.type === "load" ? "bg-[#F0FBF5] text-[#047857]" : "bg-[#F4F4F2] text-ink")} aria-hidden>
                    {t.type === "load" ? <ArrowDownLeft size={17} /> : <ArrowUpRight size={17} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <b className="text-[14px]">{t.type === "load" ? "Load" : "Withdraw"}</b>
                      <b className={"whitespace-nowrap text-[14.5px] tabular-nums " + (t.status === "cancelled" ? "text-muted line-through" : t.type === "load" ? "text-[#047857]" : "text-ink")}>{t.type === "load" ? "+" : "−"}{peso(t.amountCentavos)}</b>
                    </div>
                    <p className="mt-0.5 break-words text-[12px] font-medium leading-[18px] text-[#57534E]">
                      {[t.method === "Bank transfer" && t.bankName ? t.bankName : t.method, t.accountLast4 ? "•••• " + t.accountLast4 : "", t.accountName || ""].filter(Boolean).join(" · ")}
                    </p>
                    <time className="mt-0.5 block text-[11.5px] font-medium text-muted" dateTime={new Date(t.createdAt).toISOString()}>{when(t.createdAt)}</time>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <StatusBadge status={t.status} />
                      {t.status === "pending" ? <button type="button" onClick={() => setError(cancelWalletRequest(t.id))} className="cursor-pointer border-0 bg-transparent p-0 text-[11.5px] font-semibold text-[#787570] underline-offset-2 hover:text-ink hover:underline">Cancel request</button> : null}
                    </div>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </BottomSheet>
  );
}
