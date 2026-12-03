"use client";

import { useEffect, useState } from "react";
import Icon from "../Icon";
import { Notice } from "../hospitals/parts";
import HospitalCombo from "../payments/HospitalCombo";
import HistoryDialog from "./HistoryDialog";
import TransferDialog from "./TransferDialog";
import type { ApiResult, Me } from "@/lib/api";
import { loginUrl } from "@/lib/config";
import { useT } from "@/lib/locale";
import { rangeProblem } from "@/lib/payments";
import { fetchPending, won, type Dir, type PendingFilter, type PendingList, type PendingRow, type PendingSort } from "@/lib/settlement";

const SORTS: readonly PendingSort[] = ["unsettled", "name", "last_counted"];
const leaveToLogin = () => window.location.assign(loginUrl());

/** B (pending): what each hospital is still due (net of the fee less what was transferred). The super admin records transfers here. */
export default function PendingPanel({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const t = useT();
  const own = me.admin.scope === "own";
  const isSuper = me.admin.role === "super_admin";
  const [hospitalId, setHospitalId] = useState(0);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [filter, setFilter] = useState<PendingFilter>("balance");
  const [sort, setSort] = useState<PendingSort>("unsettled");
  const [dir, setDir] = useState<Dir>("desc");
  const [tick, setTick] = useState(0);
  const [got, setGot] = useState<{ key: string; res: ApiResult<PendingList> } | null>(null);
  // The hospitals of the whole list (no hospital chosen), so the picker keeps its options while one is chosen.
  const [options, setOptions] = useState<{ id: number; name: string }[]>([]);
  const [transfer, setTransfer] = useState<PendingRow | null>(null);
  const [history, setHistory] = useState<PendingRow | null>(null);

  // Dates count only as a pair and a valid range.
  const hasDates = from !== "" || to !== "";
  const problem = hasDates ? rangeProblem(from, to) : null;
  const range = hasDates && !problem ? { from, to } : { from: "", to: "" };
  const key = `${hospitalId}|${range.from}|${range.to}|${filter}|${sort}|${dir}|${tick}`;

  useEffect(() => {
    if (problem) return;
    const c = new AbortController();
    void fetchPending({ hospitalId, ...range, filter, sort, dir }, c.signal).then((res) => {
      if (c.signal.aborted) return;
      if (!res.ok && res.status === 401) { leaveToLogin(); return; }
      setGot({ key, res });
      if (res.ok && hospitalId === 0) setOptions(res.data.hospitals.map((h) => ({ id: h.hospitalId, name: h.hospitalName })));
    });
    return () => c.abort();
    // `key` stands for the inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, problem]);

  const loading = !problem && got?.key !== key;
  const data = got?.res.ok ? got.res.data : null;
  const failed = !problem && got?.key === key && !got.res.ok;
  const reload = () => { setTick((n) => n + 1); onChanged(); };
  const dirty = hasDates || hospitalId !== 0 || filter !== "balance" || sort !== "unsettled" || dir !== "desc";
  const reset = () => { setFrom(""); setTo(""); setHospitalId(0); setFilter("balance"); setSort("unsettled"); setDir("desc"); };
  const changeSort = (s: PendingSort) => { setSort(s); setDir(s === "name" ? "asc" : "desc"); };
  const totals = data?.totals;
  const cell = (n: number | undefined) => (n === undefined ? "—" : won(n));

  return (
    <section className="pay-list st-pending" aria-busy={loading}>
      <form className="filters bk-filters" role="search" onSubmit={(e) => e.preventDefault()}>
        <label className="field"><span className="field__label">{t("st.pending.from")}</span>
          <input className="input" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="field"><span className="field__label">{t("st.pending.to")}</span>
          <input className="input" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
        </label>
        {!own ? <div className="field field--hosp"><HospitalCombo hospitals={options} value={hospitalId} onChange={setHospitalId} allLabel={t("st.hospital.all")} label={t("st.hospital")} /></div> : null}
        <label className="field"><span className="field__label">{t("st.pending.filter")}</span>
          <select className="sel sel--field" value={filter} onChange={(e) => setFilter(e.target.value as PendingFilter)}>
            <option value="balance">{t("st.pending.filter.balance")}</option>
            <option value="all">{t("st.pending.filter.all")}</option>
          </select>
        </label>
        <label className="field"><span className="field__label">{t("st.held.sort")}</span>
          <select className="sel sel--field" value={sort} onChange={(e) => changeSort(e.target.value as PendingSort)}>
            {SORTS.filter((s) => !(own && s === "name")).map((s) => <option key={s} value={s}>{t(`st.pending.sort.${s}` as never)}</option>)}
          </select>
        </label>
        <button type="button" className="btn btn--ghost bk-filters__reset" onClick={() => setDir((d) => (d === "asc" ? "desc" : "asc"))}>{t(dir === "asc" ? "st.held.dir.asc" : "st.held.dir.desc")}</button>
        <button type="button" className="btn btn--ghost bk-filters__reset" disabled={!dirty} onClick={reset}>{t("st.pending.reset")}</button>
      </form>
      {hasDates ? <p className="muted pay-qnote">{t("st.pending.rangeNote")}</p> : null}
      {problem ? <Notice tone="warn" icon="alert">{t("st.pending.rangeProblem")}</Notice> : null}
      {data?.truncated ? <Notice tone="info" icon="info">{t("st.pending.truncated")}</Notice> : null}

      {failed ? (
        <Notice tone="warn" icon="alert" action={<button type="button" className="btn btn--ghost btn--sm" onClick={() => setTick((n) => n + 1)}>{t("st.err.retry")}</button>}>{t("st.pending.err")}</Notice>
      ) : null}

      {data ? (
        <div className={loading ? "bk-busy" : undefined}>
          <dl className="st-totals">
            <div><dt>{t("st.pending.total.paid")}</dt><dd>{cell(totals?.paid)}</dd></div>
            <div><dt>{t("st.pending.total.fee")}</dt><dd>−{cell(totals?.fee)}</dd></div>
            <div><dt>{t("st.pending.total.net")}</dt><dd>{cell(totals?.net)}</dd></div>
            <div><dt>{t("st.pending.total.transferred")}</dt><dd>−{cell(totals?.transferred)}</dd></div>
            <div className="st-totals__due"><dt>{t("st.pending.total.unsettled")}</dt><dd>{cell(totals?.unsettled)}</dd></div>
          </dl>
          {totals && totals.unconfirmed > 0 ? <p className="muted pay-qnote">{t("st.pending.unconfirmed", { n: won(totals.unconfirmed) })}</p> : null}
          {data.hospitals.length === 0 ? (
            <div className="bk-none"><Icon name="search" size={28} /><h2>{t("st.pending.empty.title")}</h2><p>{t("st.pending.empty.body")}</p></div>
          ) : (
            <>
              <div className="pay-tbl-wrap">
                <table className="tbl pay-tbl pay-tbl--stage">
                  <thead>
                    <tr>
                      {!own ? <th scope="col">{t("st.pending.col.hospital")}</th> : null}
                      <th scope="col" className="pay-r">{t("st.pending.col.paid")}</th>
                      <th scope="col" className="pay-r">{t("st.pending.col.fee")}</th>
                      <th scope="col" className="pay-r">{t("st.pending.col.net")}</th>
                      <th scope="col" className="pay-r">{t("st.pending.col.transferred")}</th>
                      <th scope="col" className="pay-r">{t("st.pending.col.unsettled")}</th>
                      <th scope="col">{t("st.pending.col.status")}</th>
                      <th scope="col">{t("st.pending.col.last")}</th>
                      <th scope="col"><span className="sr-only">{t("pay.rf.col.action")}</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.hospitals.map((h) => (
                      <tr key={h.hospitalId}>
                        {!own ? <td><span className="pay-ell" title={h.hospitalName}>{h.hospitalName}</span></td> : null}
                        <td className="pay-r">{won(h.paid)}</td>
                        <td className="pay-r">−{won(h.fee)}</td>
                        <td className="pay-r">{won(h.net)}</td>
                        <td className="pay-r">−{won(h.transferred)}</td>
                        <td className="pay-r pay-strong">{won(h.unsettled)}</td>
                        <td>{t(`st.pending.status.${h.status}` as never)}</td>
                        <td className="pay-nowrap">{h.lastCountedOn ?? "—"}</td>
                        <td className="st-actions"><Actions h={h} isSuper={isSuper} onTransfer={setTransfer} onHistory={setHistory} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className="pay-cards">
                {data.hospitals.map((h) => (
                  <li key={h.hospitalId} className="bk-card">
                    <div className="bk-card__top"><span>{t(`st.pending.status.${h.status}` as never)}</span><strong>{won(h.unsettled)}</strong></div>
                    {!own ? <p className="bk-card__name pay-card__name">{h.hospitalName}</p> : null}
                    <dl className="bk-dl">
                      <dt>{t("st.pending.col.paid")}</dt><dd className="pay-r">{won(h.paid)}</dd>
                      <dt>{t("st.pending.col.fee")}</dt><dd className="pay-r">−{won(h.fee)}</dd>
                      <dt>{t("st.pending.col.net")}</dt><dd className="pay-r">{won(h.net)}</dd>
                      <dt>{t("st.pending.col.transferred")}</dt><dd className="pay-r">−{won(h.transferred)}</dd>
                      <dt>{t("st.pending.col.last")}</dt><dd>{h.lastCountedOn ?? "—"}</dd>
                    </dl>
                    <div className="st-actions"><Actions h={h} isSuper={isSuper} onTransfer={setTransfer} onHistory={setHistory} /></div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      ) : problem || failed ? null : <p className="muted" role="status">{t("st.loading")}</p>}

      {transfer ? <TransferDialog key={transfer.hospitalId} hospitalId={transfer.hospitalId} hospitalName={transfer.hospitalName} due={Math.max(0, transfer.unsettled)} onClose={() => setTransfer(null)} onDone={reload} /> : null}
      {history ? <HistoryDialog key={history.hospitalId} hospitalId={history.hospitalId} hospitalName={history.hospitalName} canReverse={isSuper} onClose={() => setHistory(null)} onChanged={reload} /> : null}
    </section>
  );
}

function Actions({ h, isSuper, onTransfer, onHistory }: { h: PendingRow; isSuper: boolean; onTransfer: (h: PendingRow) => void; onHistory: (h: PendingRow) => void }) {
  const t = useT();
  return (
    <>
      {isSuper && h.unsettled > 0 ? <button type="button" className="btn btn--primary btn--sm" onClick={() => onTransfer(h)}>{t("st.tr.open")}</button> : null}
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => onHistory(h)}>{t("st.tr.history")}</button>
    </>
  );
}
