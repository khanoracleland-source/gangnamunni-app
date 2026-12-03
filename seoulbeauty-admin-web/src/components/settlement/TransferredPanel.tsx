"use client";

import { useEffect, useState } from "react";
import Icon from "../Icon";
import { Notice } from "../hospitals/parts";
import HospitalCombo from "../payments/HospitalCombo";
import HistoryDialog from "./HistoryDialog";
import type { ApiResult, Me } from "@/lib/api";
import { loginUrl } from "@/lib/config";
import { useT } from "@/lib/locale";
import { rangeProblem } from "@/lib/payments";
import { fetchTransferred, won, type Dir, type TransferredList, type TransferredRow, type TransferredSort } from "@/lib/settlement";

const SORTS: readonly TransferredSort[] = ["last", "total", "name"];
const leaveToLogin = () => window.location.assign(loginUrl());

/** C (transferred): what was paid to each hospital, with date range and sorting. Hospitals that were never paid are not listed. */
export default function TransferredPanel({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const t = useT();
  const own = me.admin.scope === "own";
  const [hospitalId, setHospitalId] = useState(0);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState<TransferredSort>("last");
  const [dir, setDir] = useState<Dir>("desc");
  const [tick, setTick] = useState(0);
  const [got, setGot] = useState<{ key: string; res: ApiResult<TransferredList> } | null>(null);
  const [options, setOptions] = useState<{ id: number; name: string }[]>([]);
  const [history, setHistory] = useState<TransferredRow | null>(null);

  const hasDates = from !== "" || to !== "";
  const problem = hasDates ? rangeProblem(from, to) : null;
  const range = hasDates && !problem ? { from, to } : { from: "", to: "" };
  const key = `${hospitalId}|${range.from}|${range.to}|${sort}|${dir}|${tick}`;

  useEffect(() => {
    if (problem) return;
    const c = new AbortController();
    void fetchTransferred({ hospitalId, ...range, sort, dir }, c.signal).then((res) => {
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
  const dirty = hasDates || hospitalId !== 0 || sort !== "last" || dir !== "desc";
  const reset = () => { setFrom(""); setTo(""); setHospitalId(0); setSort("last"); setDir("desc"); };
  const changeSort = (s: TransferredSort) => { setSort(s); setDir(s === "name" ? "asc" : "desc"); };

  return (
    <section className="pay-list st-transferred" aria-busy={loading}>
      <form className="filters bk-filters" role="search" onSubmit={(e) => e.preventDefault()}>
        <label className="field"><span className="field__label">{t("st.pending.from")}</span>
          <input className="input" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="field"><span className="field__label">{t("st.pending.to")}</span>
          <input className="input" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
        </label>
        {!own ? <div className="field field--hosp"><HospitalCombo hospitals={options} value={hospitalId} onChange={setHospitalId} allLabel={t("st.hospital.all")} label={t("st.hospital")} /></div> : null}
        <label className="field"><span className="field__label">{t("st.held.sort")}</span>
          <select className="sel sel--field" value={sort} onChange={(e) => changeSort(e.target.value as TransferredSort)}>
            {SORTS.filter((s) => !(own && s === "name")).map((s) => <option key={s} value={s}>{t(`st.c.sort.${s}` as never)}</option>)}
          </select>
        </label>
        <button type="button" className="btn btn--ghost bk-filters__reset" onClick={() => setDir((d) => (d === "asc" ? "desc" : "asc"))}>{t(dir === "asc" ? "st.held.dir.asc" : "st.held.dir.desc")}</button>
        <button type="button" className="btn btn--ghost bk-filters__reset" disabled={!dirty} onClick={reset}>{t("st.pending.reset")}</button>
      </form>
      {problem ? <Notice tone="warn" icon="alert">{t("st.pending.rangeProblem")}</Notice> : null}
      {data?.truncated ? <Notice tone="info" icon="info">{t("st.c.truncated")}</Notice> : null}
      {failed ? (
        <Notice tone="warn" icon="alert" action={<button type="button" className="btn btn--ghost btn--sm" onClick={() => setTick((n) => n + 1)}>{t("st.err.retry")}</button>}>{t("st.c.err")}</Notice>
      ) : null}

      {data ? (
        <div className={loading ? "bk-busy" : undefined}>
          <dl className="st-totals st-totals--c">
            <div className="st-totals__due">
              <dt>{data.from && data.to ? t("st.c.totalRange", { from: data.from, to: data.to }) : t("st.c.total")}</dt>
              <dd>{won(data.total)} {t("st.unit")}</dd>
              <dd className="muted st-totals__sub">{t("st.c.hospitals", { n: won(data.hospitalsCount) })}</dd>
            </div>
            {data.from && data.to ? (
              <div><dt>{t("st.c.allTime")}</dt><dd>{won(data.allTime.total)} {t("st.unit")}</dd><dd className="muted st-totals__sub">{t("st.c.hospitals", { n: won(data.allTime.hospitalsCount) })}</dd></div>
            ) : null}
          </dl>
          {data.hospitals.length === 0 ? (
            <div className="bk-none"><Icon name="search" size={28} /><h2>{t("st.c.empty.title")}</h2><p>{t("st.c.empty.body")}</p></div>
          ) : (
            <>
              <div className="pay-tbl-wrap">
                <table className="tbl pay-tbl pay-tbl--stage">
                  <thead>
                    <tr>
                      {!own ? <th scope="col">{t("st.c.col.hospital")}</th> : null}
                      <th scope="col" className="pay-r">{t("st.c.col.total")}</th>
                      <th scope="col" className="pay-r">{t("st.c.col.count")}</th>
                      <th scope="col">{t("st.c.col.last")}</th>
                      <th scope="col"><span className="sr-only">{t("pay.rf.col.action")}</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.hospitals.map((h) => (
                      <tr key={h.hospitalId}>
                        {!own ? <td><span className="pay-ell" title={h.hospitalName}>{h.hospitalName}</span></td> : null}
                        <td className="pay-r pay-strong">{won(h.total)}</td>
                        <td className="pay-r">{won(h.transfers)}</td>
                        <td className="pay-nowrap">{h.lastTransferOn ?? "—"}</td>
                        <td className="st-actions"><button type="button" className="btn btn--ghost btn--sm" onClick={() => setHistory(h)}>{t("st.tr.history")}</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className="pay-cards">
                {data.hospitals.map((h) => (
                  <li key={h.hospitalId} className="bk-card">
                    <div className="bk-card__top"><span className="muted">{h.lastTransferOn ?? "—"}</span><strong>{won(h.total)}</strong></div>
                    {!own ? <p className="bk-card__name pay-card__name">{h.hospitalName}</p> : null}
                    <dl className="bk-dl"><dt>{t("st.c.col.count")}</dt><dd>{t("st.c.count", { n: won(h.transfers) })}</dd></dl>
                    <div className="st-actions"><button type="button" className="btn btn--ghost btn--sm" onClick={() => setHistory(h)}>{t("st.tr.history")}</button></div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      ) : problem || failed ? null : <p className="muted" role="status">{t("st.loading")}</p>}

      {history ? <HistoryDialog key={history.hospitalId} hospitalId={history.hospitalId} hospitalName={history.hospitalName} canReverse={me.admin.role === "super_admin"} onClose={() => setHistory(null)} onChanged={() => { setTick((n) => n + 1); onChanged(); }} /> : null}
    </section>
  );
}
