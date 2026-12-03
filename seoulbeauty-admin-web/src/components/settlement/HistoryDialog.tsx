"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Notice } from "../hospitals/parts";
import Modal from "./Modal";
import type { ApiResult } from "@/lib/api";
import { loginUrl } from "@/lib/config";
import { useT } from "@/lib/locale";
import { newRequestId } from "@/lib/payments";
import { fetchEntries, reverseTransfer, won, type EntryItem, type EntryList } from "@/lib/settlement";

const REASON_MAX = 200;

/** The ledger of one hospital (transfers and reversals, newest first). A super admin may reverse a transfer: nothing is deleted, a reversal row is added. */
export default function HistoryDialog({ hospitalId, hospitalName, canReverse, onClose, onChanged }: { hospitalId: number; hospitalName: string; canReverse: boolean; onClose: () => void; onChanged: () => void }) {
  const t = useT();
  const [page, setPage] = useState(1);
  const [tick, setTick] = useState(0);
  const [rows, setRows] = useState<EntryItem[]>([]);
  const [last, setLast] = useState<{ key: string; res: ApiResult<EntryList> } | null>(null);
  const [target, setTarget] = useState<EntryItem | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef("");

  const key = `${page}|${tick}`;
  const loading = last?.key !== key;
  useEffect(() => {
    const c = new AbortController();
    void fetchEntries({ hospitalId, from: "", to: "", page }, c.signal).then((res) => {
      if (c.signal.aborted) return;
      if (!res.ok && res.status === 401) { window.location.assign(loginUrl()); return; }
      setLast({ key, res });
      if (res.ok) setRows((prev) => (page === 1 ? res.data.items : [...prev, ...res.data.items.filter((i) => !prev.some((p) => p.id === i.id))]));
    });
    return () => c.abort();
    // `key` stands for the page and the reload counter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hospitalId, key]);

  const reload = () => { setRows([]); if (page === 1) setTick((n) => n + 1); else setPage(1); };
  const ask = (e: EntryItem) => { requestId.current = newRequestId(); setReason(""); setError(null); setTarget(e); };

  const run = async () => {
    if (!target || !reason.trim() || busy) return;
    setBusy(true);
    setError(null);
    const res = await reverseTransfer(target.id, reason.trim(), requestId.current);
    setBusy(false);
    if (res.ok) {
      toast.success(t("st.hi.done"));
      setTarget(null);
      reload();
      onChanged();
      return;
    }
    if (res.status === 401) { window.location.assign(loginUrl()); return; }
    if (res.status === 422 || res.status === 400) requestId.current = newRequestId();
    if (res.fields.id === "already_reversed") { setError(t("st.hi.err.already")); reload(); }
    else if (res.fields.id === "not_reversible") setError(t("st.hi.err.notReversible"));
    else if (res.fields.reason) setError(t("st.hi.err.reason"));
    else setError(t("st.hi.err.generic"));
  };

  const failed = last?.key === key && !last.res.ok;
  const hasMore = last?.res.ok ? last.res.data.hasMore : false;

  return (
    <Modal title={`${t("st.hi.title")} · ${hospitalName}`} busy={busy} onClose={onClose}>
      {failed ? <Notice tone="warn" icon="alert" action={<button type="button" className="btn btn--ghost btn--sm" onClick={() => setTick((n) => n + 1)}>{t("st.err.retry")}</button>}>{t("st.hi.err.load")}</Notice> : null}
      {loading && rows.length === 0 ? <p className="muted" role="status">{t("st.loading")}</p> : null}
      {!loading && !failed && rows.length === 0 ? <p className="muted">{t("st.hi.empty")}</p> : null}
      {rows.length > 0 ? (
        <ul className="st-ledger">
          {rows.map((e) => (
            <li key={e.id} className={`st-ledger__row${e.kind === "reversal" ? " st-ledger__row--rev" : ""}`}>
              <div className="st-ledger__top">
                <span className="muted pay-nowrap">{e.transferredOn}</span>
                <span>{t(`st.hi.kind.${e.kind}` as never)}{e.reversed ? ` · ${t("st.hi.reversed")}` : ""}</span>
                <strong className="pay-nowrap">{e.kind === "reversal" ? "−" : ""}{won(e.amount)}</strong>
              </div>
              {e.memo ? <p className="muted st-ledger__memo">{e.memo}</p> : null}
              {e.createdByName ? <p className="muted st-ledger__memo">{t("st.hi.by", { name: e.createdByName })}</p> : null}
              {canReverse && e.reversible ? <button type="button" className="btn btn--ghost btn--sm btn--reject" disabled={busy} onClick={() => ask(e)}>{t("st.hi.reverse")}</button> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {hasMore ? <button type="button" className="btn btn--ghost btn--sm" disabled={loading} onClick={() => setPage((p) => p + 1)}>{t("st.hi.more")}</button> : null}

      {target ? (
        <div className="pay-dr__confirm" role="group" aria-label={t("st.hi.reverse.title")}>
          <h3 className="pay-dr__h">{t("st.hi.reverse.title")}</h3>
          <p>{t("st.hi.reverse.body", { amount: won(target.amount) })}</p>
          <label className="field"><span className="field__label">{t("st.hi.reason")}</span>
            <input className="input" maxLength={REASON_MAX} value={reason} disabled={busy} data-autofocus="" onChange={(e) => setReason(e.target.value)} />
          </label>
          {error ? <Notice tone="warn" icon="alert">{error}</Notice> : null}
          <div className="dialog__foot">
            <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => { setTarget(null); setError(null); }}>{t("st.tr.cancel")}</button>
            <button type="button" className="btn btn--ghost btn--reject" disabled={busy || !reason.trim()} onClick={() => void run()}>{t("st.hi.go")}</button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
