"use client";
import { CheckCircle2, Star } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useAuthGate } from "@/components/auth/auth-gate-provider";
import { BottomSheet } from "@/components/common/bottom-sheet";
import { Button } from "@/components/common/button";
import { api } from "@/lib/cloud";
import { useSession } from "@/lib/session";

type Mine = { rating: number; comment: string } | null;

/**
 * Settings › Review & Feedback (shown once the app is installed). Saves to the same app rating store as
 * Install › Rate & send feedback (/api/feedback, appFeedback/owner_{uid}); a later review replaces the earlier one.
 */
export function ReviewFeedbackSheet({ onClose }: { onClose: () => void }) {
  const { user } = useSession();
  const { requireAuth } = useAuthGate();
  const close = useCallback(() => onClose(), [onClose]);
  const [mine, setMine] = useState<Mine>(null);
  const [fetched, setFetched] = useState(false);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const uid = user?.uid;
  const loaded = !uid || fetched;

  useEffect(() => {
    if (!uid) return;
    let live = true;
    api("/api/feedback")
      .then((r: { mine: Mine }) => {
        if (!live) return;
        setMine(r.mine);
        if (r.mine) { setStars(r.mine.rating); setComment(r.mine.comment); }
      })
      .catch(() => {})
      .finally(() => { if (live) setFetched(true); });
    return () => { live = false; };
  }, [uid]);

  async function send() {
    if (!stars) { setError("Tap a star to rate."); return; }
    setBusy(true); setError("");
    try {
      await api("/api/feedback", { method: "POST", body: JSON.stringify({ rating: stars, comment: comment.trim() }) });
      setMine({ rating: stars, comment: comment.trim() });
      setDone(true);
    } catch (e) {
      setError((e as Error).message || "Couldn’t send your feedback. Try again.");
    } finally { setBusy(false); }
  }

  const labels = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];

  return (
    <BottomSheet title="Review & Feedback" subtitle="Tell us how Barbers.ph is working for your shop" onClose={close} solid
      footer={done ? <Button fullWidth onClick={close}>Done</Button>
        : !uid && loaded ? <Button fullWidth onClick={() => requireAuth()}>Sign up or log in</Button>
        : <Button fullWidth data-auth="action" onClick={() => void send()} disabled={busy || !loaded}>{busy ? "Sending…" : mine ? "Update review" : "Submit review"}</Button>}>
      {done ? (
        <div className="py-6 text-center" role="status">
          <CheckCircle2 size={44} strokeWidth={1.6} className="mx-auto text-[#059669]" aria-hidden />
          <b className="mt-3 block text-[19px] tracking-[-0.02em]">Thank you!</b>
          <p className="mt-1 text-[14px] font-medium text-muted">Your {stars}-star review was saved. You can update it here any time.</p>
        </div>
      ) : !uid && loaded ? (
        <p className="py-6 text-center text-[14px] font-medium text-muted">Log in so we know which shop the review is from.</p>
      ) : (
        <div className="flex flex-col gap-4 pb-2 pt-2">
          {mine ? <p className="rounded-[14px] bg-grey-100 px-3.5 py-2.5 text-[13px] font-semibold text-muted">You rated {mine.rating} star{mine.rating === 1 ? "" : "s"}. Change it below and update your review.</p> : null}
          <div>
            <div role="radiogroup" aria-label="Rating" className="flex justify-center gap-1.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" role="radio" aria-checked={stars === n} aria-label={n + (n === 1 ? " star" : " stars")} onClick={() => { setStars(n); setError(""); }}
                  className="inline-flex size-12 cursor-pointer items-center justify-center rounded-full transition-transform active:scale-90 focus-visible:outline-2 focus-visible:outline-ink">
                  <Star size={34} strokeWidth={1.6} className={n <= stars ? "fill-ink text-ink" : "text-[#D6D3CD]"} />
                </button>
              ))}
            </div>
            <p className="mt-1 text-center text-[13px] font-semibold text-muted" aria-live="polite">{stars ? labels[stars] : "Tap a star to rate"}</p>
          </div>
          <label className="block">
            <span className="mb-1.5 block text-[14px] font-bold">Your feedback</span>
            <textarea value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} rows={4}
              placeholder="What do you like, or what should we improve?"
              className="w-full resize-none rounded-tile bg-canvas px-4 py-3 text-[15px] font-semibold text-ink outline-none placeholder:font-medium placeholder:text-subtle focus:bg-surface focus:ring-2 focus:ring-ink" />
            <span className="mt-1 block text-right text-[11.5px] font-medium text-subtle tabular-nums">{comment.length}/500</span>
          </label>
          {error ? <p role="alert" className="text-[13.5px] font-semibold text-[#D92D20]">{error}</p> : null}
        </div>
      )}
    </BottomSheet>
  );
}
