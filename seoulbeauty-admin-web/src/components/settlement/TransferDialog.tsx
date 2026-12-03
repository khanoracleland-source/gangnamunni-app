"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { Notice } from "../hospitals/parts";
import Modal from "./Modal";
import { todayIso } from "@/lib/bookings";
import { loginUrl } from "@/lib/config";
import { useT } from "@/lib/locale";
import { newRequestId } from "@/lib/payments";
import { recordTransfer, won } from "@/lib/settlement";

const MEMO_MAX = 255;

/** B -> C (super admin): records a transfer that was sent from Inicis. One request id per attempt, renewed only after the server refused it. */
export default function TransferDialog({ hospitalId, hospitalName, due, onClose, onDone }: { hospitalId: number; hospitalName: string; due: number; onClose: () => void; onDone: () => void }) {
  const t = useT();
  const today = todayIso();
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [memo, setMemo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(newRequestId());

  const n = /^\d{1,10}$/.test(amount) ? Number(amount) : 0;
  const valid = n >= 1 && n <= due && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today && memo.length <= MEMO_MAX;

  const run = async () => {
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    const res = await recordTransfer({ hospitalId, amount: n, transferredOn: date, memo: memo.trim(), requestId: requestId.current });
    setBusy(false);
    if (res.ok) {
      toast.success(t("st.tr.done", { amount: won(n) }));
      onDone();
      onClose();
      return;
    }
    if (res.status === 401) { window.location.assign(loginUrl()); return; }
    if (res.status === 422 || res.status === 400) requestId.current = newRequestId();
    if (res.fields.amount === "exceeds_unsettled") setError(t("st.tr.err.exceeds", { due: won(res.unsettled ?? 0) }));
    else if (res.fields.amount) setError(t("st.tr.err.amount"));
    else if (res.fields.transferredOn) setError(t("st.tr.err.date"));
    else if (res.fields.memo) setError(t("st.tr.err.memo"));
    else if (res.error === "busy") setError(t("st.tr.err.busy"));
    else if (res.error === "conflict") setError(t("st.tr.err.conflict"));
    else setError(t("st.tr.err.generic"));
  };

  return (
    <Modal title={t("st.tr.title")} busy={busy} onClose={onClose}>
      <dl className="pay-dr__sum">
        <div><dt>{t("st.tr.hospital")}</dt><dd translate="no">{hospitalName}</dd></div>
        <div className="pay-dr__strong"><dt>{t("st.tr.due")}</dt><dd>{won(due)} {t("st.unit")}</dd></div>
      </dl>
      <form className="st-form" onSubmit={(e) => { e.preventDefault(); void run(); }}>
        <label className="field"><span className="field__label">{t("st.tr.amount")}</span>
          <input className="input" inputMode="numeric" autoComplete="off" value={amount} disabled={busy} data-autofocus="" onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, "").slice(0, 10))} aria-describedby="st-tr-hint" />
        </label>
        <p id="st-tr-hint" className="muted st-form__hint">{t("st.tr.amountHint")} <button type="button" className="btn btn--ghost btn--sm" disabled={busy || due < 1} onClick={() => setAmount(String(due))}>{t("st.tr.full")}</button></p>
        <label className="field"><span className="field__label">{t("st.tr.date")}</span>
          <input className="input" type="date" value={date} max={today} disabled={busy} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="field"><span className="field__label">{t("st.tr.memo")}</span>
          <input className="input" maxLength={MEMO_MAX} value={memo} disabled={busy} onChange={(e) => setMemo(e.target.value)} />
        </label>
        {n > due ? <Notice tone="warn" icon="alert">{t("st.tr.err.exceeds", { due: won(due) })}</Notice> : null}
        {error ? <Notice tone="warn" icon="alert">{error}</Notice> : null}
        <div className="dialog__foot">
          <button type="button" className="btn btn--ghost" disabled={busy} onClick={onClose}>{t("st.tr.cancel")}</button>
          <button type="submit" className="btn btn--primary" disabled={busy || !valid}>{busy ? t("st.tr.working") : t("st.tr.go")}</button>
        </div>
      </form>
    </Modal>
  );
}
