"use client";
import { useCallback, useId, useRef, useState } from "react";
import { Input } from "@river-apps/ui";
import { BottomSheet } from "@/components/common/bottom-sheet";
import { Button } from "@/components/common/button";
import { SelectField, Toggle } from "@/components/common/dialog";
import { Camera, Trash2, UserRound } from "lucide-react";
import { fileToDataUrl } from "@/lib/image-data-url";
import { SeatSales } from "./seat-sales";
import { sharePct } from "@/lib/income-split";
import { chairBarberName, setBarberPhoto, setBarberShare, type ShopChair } from "@/lib/shop-chairs";
import { deleteSeat, editSeat, seatName, type OwnerSeat } from "@/lib/owner-seats";

const PRESETS = ["none", "40", "50", "60", "70"];
const shareText = (barber?: ShopChair) => {
  const pct = sharePct(barber);
  return pct == null ? "none" : String(pct);
};

export function EditSeatSheet({ seat, seats, barbers, onClose }: { seat: OwnerSeat; seats: OwnerSeat[]; barbers: ShopChair[]; onClose: () => void }) {
  const formId = useId();
  const initialBarber = barbers.find((b) => b.id === seat.barberId);
  // Sales follow the saved assignment, not an unsaved change in Settings.
  const savedBarber = initialBarber;
  const [name, setName] = useState(() => seatName(seat));
  const [barberId, setBarberId] = useState(() => initialBarber?.id ?? "");
  const [share, setShare] = useState(() => shareText(initialBarber));
  const [active, setActive] = useState<boolean | undefined>(undefined);
  const [notes, setNotes] = useState(() => seat.notes ?? "");
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [tab, setTab] = useState<"settings" | "sales">("settings");
  // undefined = unchanged; "" = remove; otherwise the new compressed photo. Saved on Save, to the selected barber.
  const [photo, setPhoto] = useState<string | undefined>(undefined);
  const [photoBusy, setPhotoBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const barber = barbers.find((b) => b.id === barberId);
  const shownPhoto = photo !== undefined ? photo : barber?.photoUrl ?? "";
  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) { setError("Choose a photo."); return; }
    setPhotoBusy(true);
    try { setPhoto(await fileToDataUrl(file, 480, 0.78)); setError(""); }
    catch { setError("Couldn’t read that photo. Try a smaller image."); }
    finally { setPhotoBusy(false); if (fileRef.current) fileRef.current.value = ""; }
  };
  const movedFrom = seats.find((s) => s.id !== seat.id && barberId && s.barberId === barberId);
  const shownActive = active ?? seat.hasCustomer;
  const close = useCallback(() => onClose(), [onClose]);

  // The commission loaded when the current barber was selected.
  const [changedFrom, setChangedFrom] = useState(() => shareText(initialBarber));

  const save = () => {
    setError("");
    if (barberId && !barber) { setError("This barber is no longer available. Choose another barber."); return; }
    const custom = share === "none" ? null : Number(share);
    if (barber && share !== "none" && (!share.trim() || custom === null || !Number.isInteger(custom) || custom < 0 || custom > 100)) {
      setError("Set the barber’s commission from 0 to 100%, or pick None.");
      return;
    }
    // Only write the barber when the owner changed the commission shown for them.
    try {
      if (barber && share !== changedFrom) {
        const problem = setBarberShare(barber.id, custom);
        if (problem) { setError(problem); return; }
      }
    } catch {
      setError("Couldn’t save the commission. Try again.");
      return;
    }
    try {
      if (barber && photo !== undefined && photo !== (barber.photoUrl ?? "")) {
        const problem = setBarberPhoto(barber.id, photo);
        if (problem) { setError(problem); return; }
      }
    } catch {
      setError("Couldn’t save the photo. Try again.");
      return;
    }
    editSeat(seat.id, { name, barberId, notes, hasCustomer: active });
    onClose();
  };


  return (
    <BottomSheet title="Edit seat" subtitle={seatName(seat)} onClose={close} solid
      footer={tab === "sales" ? <Button fullWidth variant="secondary" onClick={onClose}>Close</Button> : <div className="flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button>
        <Button className="flex-1" data-auth="action" type="submit" form={formId} disabled={photoBusy}>Save</Button>
      </div>}>
      <div role="tablist" aria-label="Seat sheet" className="mb-3 mt-1 grid grid-cols-2 rounded-pill bg-grey-100 p-1">
        {([["settings", "Settings"], ["sales", "Sales"]] as const).map(([k, label]) => (
          <button key={k} type="button" role="tab" id={formId + "-" + k} aria-selected={tab === k} aria-controls={formId + "-" + k + "-panel"} onClick={() => setTab(k)}
            className={"h-9 rounded-pill text-[13.5px] font-bold transition " + (tab === k ? "bg-surface text-ink shadow-card" : "text-muted")}>{label}</button>
        ))}
      </div>
      {tab === "sales" ? (
        <div role="tabpanel" id={formId + "-sales-panel"} aria-labelledby={formId + "-sales"}>
          <SeatSales seat={seat} barber={savedBarber} />
        </div>
      ) : null}
      <form id={formId} hidden={tab !== "settings"} role="tabpanel" aria-labelledby={formId + "-settings"} className="flex flex-col gap-4 pb-2 pt-1" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div className="flex items-center gap-4 rounded-[16px] border border-line px-4 py-3">
          <button type="button" disabled={!barber || photoBusy} onClick={() => fileRef.current?.click()} aria-label={shownPhoto ? "Change barber photo" : "Add barber photo"}
            className="relative size-[64px] flex-none cursor-pointer rounded-full disabled:cursor-not-allowed">
            {shownPhoto ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={shownPhoto} alt="" className="size-full rounded-full object-cover ring-1 ring-inset ring-black/10" />
            ) : (
              <span className="flex size-full items-center justify-center rounded-full bg-gradient-to-b from-[#FAFAF9] to-[#EFEEEB] text-[#787570] ring-1 ring-inset ring-[#E7E5E1]"><UserRound size={30} strokeWidth={1.5} aria-hidden /></span>
            )}
            {barber ? <span className="absolute -bottom-0.5 -right-0.5 inline-flex size-6 items-center justify-center rounded-full bg-ink text-white ring-2 ring-surface"><Camera size={12} strokeWidth={2.2} aria-hidden /></span> : null}
          </button>
          <div className="min-w-0 flex-1">
            <b className="block truncate text-[14.5px]">Barber photo</b>
            <span className="mt-0.5 block text-[12.5px] font-medium text-muted">{!barber ? "Assign a barber to add a photo." : photoBusy ? "Reading photo…" : shownPhoto ? "Shown on this seat’s card." : "Optional. Shown on this seat’s card."}</span>
            {barber ? (
              <div className="mt-1.5 flex gap-3">
                <button type="button" disabled={photoBusy} onClick={() => fileRef.current?.click()} className="cursor-pointer text-[12.5px] font-bold text-ink underline underline-offset-2">{shownPhoto ? "Change photo" : "Upload photo"}</button>
                {shownPhoto ? <button type="button" onClick={() => setPhoto("")} className="cursor-pointer text-[12.5px] font-semibold text-muted underline underline-offset-2">Remove photo</button> : null}
              </div>
            ) : null}
          </div>
          <input ref={fileRef} type="file" accept="image/*" className="sr-only" onChange={(e) => void pickPhoto(e.target.files?.[0])} />
        </div>

        <Input size="md" label="Seat name" value={name} maxLength={40} placeholder={`Seat ${seat.number}`} onChange={(e) => setName(e.target.value)} />

        <div>
          <SelectField label="Barber" value={barberId}
            onChange={(v) => {
              setBarberId(v);
              const next = shareText(barbers.find((b) => b.id === v));
              setShare(next);
              setChangedFrom(next);
              setPhoto(undefined);
              setError("");
            }}
            options={[
              { value: "", label: seat.barberId && !initialBarber && !barberId ? "No barber (previous barber removed)" : "No barber" },
              ...barbers.map((b) => {
                const other = seats.find((s) => s.id !== seat.id && s.barberId === b.id);
                return { value: b.id, label: `${chairBarberName(b)}${b.active === false ? " (off)" : ""}${other ? ` (${seatName(other)})` : ""}` };
              }),
            ]} />
          {movedFrom ? <p className="mt-2 text-[12.5px] font-medium text-muted">Saving moves {barber ? chairBarberName(barber) : "this barber"} here from {seatName(movedFrom)}.</p> : null}
        </div>

        <fieldset disabled={!barber} className="min-w-0">
          <legend className="mb-1 text-[14px] font-bold">Barber commission</legend>
          <p className="mb-3 text-[12.5px] font-medium text-muted">
            {barber ? `${chairBarberName(barber)}’s share of sales. This updates the barber’s income split. Tips always go 100% to the barber.` : "Assign a barber to set their commission."}
          </p>
          <div className={`grid grid-cols-3 gap-2 ${barber ? "" : "opacity-50"}`}>
            {PRESETS.map((v) => (
              <button key={v} type="button" aria-pressed={Boolean(barber) && share === v} onClick={() => setShare(v)}
                className={`h-11 rounded-pill text-[14px] font-bold transition-colors disabled:cursor-not-allowed ${barber && share === v ? "bg-ink text-on-ink" : "bg-grey-100 text-ink"}`}>
                {v === "none" ? "None" : `${v}%`}
              </button>
            ))}
            {(() => {
              const custom = Boolean(barber) && !PRESETS.includes(share);
              return (
                <label className={`flex h-11 items-center justify-center gap-0.5 rounded-pill px-3 text-[14px] font-bold ${custom ? "bg-ink text-on-ink" : "bg-grey-100"}`}>
                  <input aria-label="Custom commission percent" inputMode="numeric" value={custom ? share : ""} placeholder="Custom"
                    onChange={(e) => setShare(e.target.value.replace(/[^\d]/g, "").slice(0, 3) || "none")}
                    style={custom ? { width: `${Math.max(1, share.length) + 0.4}ch` } : undefined}
                    className={`min-w-0 bg-transparent text-center outline-none ${custom ? "" : "w-full placeholder:text-muted"}`} />
                  {custom ? <span aria-hidden>%</span> : null}
                </label>
              );
            })()}
          </div>
          {barber && share !== "none" && Number(share) <= 100 ? (
            <p className="mt-2 text-[12.5px] font-medium text-muted">Barber {Number(share)}% · Shop {100 - Number(share)}%</p>
          ) : null}
        </fieldset>

        <label className="flex flex-col">
          <span className="mb-2 text-[14px] font-bold">Notes <span className="ml-1 font-medium text-muted">(optional)</span></span>
          <textarea value={notes} maxLength={300} rows={2} placeholder="Add a note" onChange={(e) => setNotes(e.target.value)}
            className="w-full resize-none rounded-tile bg-canvas px-4 py-3 text-[14px] font-semibold text-ink outline-none placeholder:font-medium placeholder:text-subtle focus:bg-surface focus:ring-2 focus:ring-ink" />
        </label>

        <div className="flex items-center justify-between gap-3 rounded-[14px] border border-line px-4 py-3">
          <span className="text-[14px] font-bold">Active</span>
          <Toggle checked={shownActive} onChange={(v) => setActive(v)} label="Seat active" />
        </div>

        <div className="border-t border-line pt-4">
          {confirmDelete ? (
            <div className="flex flex-col gap-3">
              <p className="text-[13.5px] font-semibold">Delete {seatName(seat)}? {seat.hasCustomer ? "This seat is active. " : ""}The barber stays in your barber list.</p>
              <div className="flex gap-2">
                <Button type="button" variant="secondary" size="sm" className="flex-1" onClick={() => setConfirmDelete(false)}>Keep seat</Button>
                <Button type="button" variant="danger" size="sm" className="flex-1" onClick={() => { deleteSeat(seat.id); onClose(); }}>Confirm delete</Button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmDelete(true)}
              className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-[14px] text-[14px] font-semibold text-[#D92D20] transition-colors hover:bg-[#FEF3F2]">
              <Trash2 size={16} strokeWidth={1.7} aria-hidden /> Delete seat
            </button>
          )}
        </div>
        {error ? <p role="alert" className="text-[13.5px] font-semibold text-[#D92D20]">{error}</p> : null}
      </form>
    </BottomSheet>
  );
}
