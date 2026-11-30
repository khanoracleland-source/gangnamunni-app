"use client";

import { useEffect, useId, useState } from "react";
import { Notice } from "../hospitals/parts";
import { Modal } from "../members/MemberDialogs";
import { PHP_ADMIN_URL } from "@/lib/config";
import { useT } from "@/lib/locale";
import { REASON_MAX, grantErrorKey, grantFormError, grantPoints, memberLabel, normalizeReason, parseAmount, reasonLength, searchPointMembers, type MemberRef } from "@/lib/points";

export type GrantResult = { direction: "add" | "sub"; amount: number; balance: number };

/** Adds points to or takes points from one member. A reason is required; a refusal stays inside the dialog. */
export default function GrantDialog({ onClose, onDone }: { onClose: () => void; onDone: (r: GrantResult) => void }) {
  const t = useT();
  const titleId = useId();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<MemberRef | null>(null);
  const [result, setResult] = useState<{ q: string; items: MemberRef[] } | null>(null);
  const [direction, setDirection] = useState<"add" | "sub">("add");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const member = picked ? String(picked.memberNo) : "";
  const invalid = grantFormError({ member, amount, reason });

  // The search runs a moment after the typing stops; a newer search cancels the older one. The answer belongs to the text it was asked for.
  const text = query.trim();
  const fresh = picked === null && result !== null && result.q === text;
  const hits = fresh ? result.items : null;
  const searching = picked === null && text !== "" && !fresh;
  useEffect(() => {
    if (picked !== null || text === "") return;
    const ctl = new AbortController();
    const timer = window.setTimeout(async () => {
      const res = await searchPointMembers(text, ctl.signal);
      if (!ctl.signal.aborted) setResult({ q: text, items: res.ok ? res.data : [] });
    }, 250);
    return () => { window.clearTimeout(timer); ctl.abort(); };
  }, [text, picked]);
  const count = reasonLength(normalizeReason(reason));

  const save = async () => {
    if (busy || invalid !== null) return;
    const value = parseAmount(amount);
    if (value === null) return;
    setBusy(true);
    setError(null);
    const res = await grantPoints({ member, direction, amount: value, reason: normalizeReason(reason) });
    if (!res.ok && res.status === 401) {
      window.location.assign(PHP_ADMIN_URL);
      return;
    }
    if (res.ok) {
      onDone({ direction, amount: value, balance: res.data.balance });
      return;
    }
    const e = grantErrorKey(res);
    setError(t(e.key, e.params));
    setBusy(false);
  };

  return (
    <Modal title={t("pt.grant.title")} titleId={titleId} busy={busy} onClose={onClose} className="pt-dialog">
      <form onSubmit={(e) => { e.preventDefault(); void save(); }} noValidate autoComplete="off">
        <div className="mb-fld">
          <span className="mb-fld__l" id={`${titleId}-member-l`}>{t("pt.grant.member")}</span>
          {picked ? (
            <div className="pt-pick-chosen">
              <span className="pt-pick-who"><b>{memberLabel(picked)} <span className="muted">#{picked.memberNo}</span></b>{picked.email !== "" && <span className="muted">{picked.email}</span>}</span>
              <button type="button" className="btn btn--ghost" onClick={() => { setPicked(null); setQuery(""); }} disabled={busy}>{t("pt.grant.change")}</button>
            </div>
          ) : (
            <>
              <input className="input" type="text" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} maxLength={64} value={query} onChange={(e) => setQuery(e.target.value)} disabled={busy} aria-labelledby={`${titleId}-member-l`} aria-describedby={`${titleId}-member`} data-autofocus="" />
              <span className="mb-fld__h" id={`${titleId}-member`}>{t("pt.grant.memberHint")}</span>
              {hits !== null && hits.length > 0 ? (
                <ul className="pt-pick-list">
                  {hits.map((h) => (
                    <li key={h.memberNo}>
                      <button type="button" className="pt-pick-item" onClick={() => setPicked(h)}>
                        <b>{memberLabel(h)} <span className="muted">#{h.memberNo}</span></b>
                        {h.email !== "" && <span className="muted">{h.email}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {hits !== null && hits.length === 0 && !searching ? <span className="mb-fld__h" role="status">{t("pt.grant.noHits")}</span> : null}
            </>
          )}
        </div>
        <div className="pt-fld-row">
          <div className="mb-fld">
            <span className="mb-fld__l" id={`${titleId}-type`}>{t("pt.grant.type")}</span>
            <div className="seg pt-seg" role="group" aria-labelledby={`${titleId}-type`}>
              <button type="button" aria-pressed={direction === "add"} onClick={() => setDirection("add")} disabled={busy}>{t("pt.grant.add")}</button>
              <button type="button" aria-pressed={direction === "sub"} onClick={() => setDirection("sub")} disabled={busy}>{t("pt.grant.sub")}</button>
            </div>
          </div>
          <label className="mb-fld">
            <span className="mb-fld__l">{t("pt.grant.amount")}</span>
            <input className="input pt-num" type="text" inputMode="numeric" autoComplete="off" maxLength={11} value={amount} onChange={(e) => setAmount(e.target.value)} disabled={busy} />
          </label>
        </div>
        <label className="mb-fld">
          <span className="mb-fld__l">{t("pt.grant.reason")}</span>
          <textarea className="input textarea pt-reason-in" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} disabled={busy} aria-required="true" aria-describedby={`${titleId}-reason`} />
          <span className="pt-reason-meta" id={`${titleId}-reason`}>
            <span className="mb-fld__h">{t("pt.grant.reasonHint")}</span>
            <span className={count > REASON_MAX ? "pt-count is-over" : "pt-count"}>{t("pt.grant.count", { n: count })}</span>
          </span>
        </label>
        {error ? <div className="dialog__err" role="alert"><Notice tone="warn" icon="alert">{error}</Notice></div> : null}
        <div className="dialog__foot mb-foot pt-foot">
          <button type="button" className="btn btn--ghost" onClick={onClose} disabled={busy}>{t("mb.cancel")}</button>
          <button type="submit" className="btn btn--primary" disabled={busy || invalid !== null} aria-busy={busy}>{busy ? t("cs.a.working") : t(direction === "add" ? "pt.grant.submit.add" : "pt.grant.submit.sub")}</button>
        </div>
      </form>
    </Modal>
  );
}
