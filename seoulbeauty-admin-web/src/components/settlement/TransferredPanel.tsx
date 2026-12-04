"use client";

import { useEffect, useState } from "react";
import Icon from "../Icon";
import { Notice } from "../hospitals/parts";
import HospitalCombo from "../payments/HospitalCombo";
import HistoryDialog from "./HistoryDialog";
import { InfoIcon, QuickRange, SortTh } from "./parts";
import type { ApiResult, Me } from "@/lib/api";
import { loginUrl } from "@/lib/config";
import { useT } from "@/lib/locale";
import { rangeProblem } from "@/lib/payments";
import { fetchTransferred, monthRange, won, type Dir, type TransferredList, type TransferredRow, type TransferredSort } from "@/lib/settlement";

const SORT_OPTIONS: readonly (readonly [TransferredSort, Dir])[] = [
  ["total", "desc"], ["total", "asc"], ["last", "desc"], ["last", "asc"], ["name", "asc"], ["name", "desc"],
];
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
  const [hospitalOptions, setOptions] = useState<{ id: number; name: string }[]>([]);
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
  const headSort = (s: TransferredSort) => { if (sort === s) setDir((d) => (d === "asc" ? "desc" : "asc")); else changeSort(s); };
  const options = SORT_OPTIONS.filter(([s]) => !(own && s === "name"));
  const now = new Date();
  const ranges: [{ from: string; to: string }, { from: string; to: string }] = [monthRange(0, now), monthRange(-1, now)];
  const money = (n: number) => <>{won(n)}<small>{t("st.unit")}</small></>;

  return (
    <section className="st-stack st-transferred" aria-busy={loading}>
      <form className="st-fpanel" role="search" aria-label={t("st.pending.range")} onSubmit={(e) => e.preventDefault()}>
        <div className="st-fpanel__row">
          <QuickRange from={from} to={to} onPick={(r) => { setFrom(r.from); setTo(r.to); }} labels={[t("st.range.this"), t("st.range.last")]} group={t("st.range.group")} ranges={ranges} />
          <label className="field st-w-date"><span className="field__label">{t("st.pending.from")}</span>
            <input className="input" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="field st-w-date"><span className="field__label">{t("st.pending.to")}</span>
            <input className="input" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
          </label>
          {!own ? <div className="st-hosp"><HospitalCombo hospitals={hospitalOptions} value={hospitalId} onChange={setHospitalId} allLabel={t("st.hospital.all")} label={t("st.hospital")} /></div> : null}
        </div>
        <div className="st-fpanel__row">
          <label className="field st-w-sort"><span className="field__label">{t("st.held.sort")}</span>
            <select className="sel sel--field" value={`${sort}:${dir}`} onChange={(e) => { const [x, d] = e.target.value.split(":"); setSort(x as TransferredSort); setDir(d as Dir); }}>
              {options.map(([x, d]) => <option key={`${x}:${d}`} value={`${x}:${d}`}>{t(`st.so.transferred.${x}.${d}` as never)}</option>)}
            </select>
          </label>
          <button type="button" className="btn btn--ghost st-fpanel__end" disabled={!dirty} onClick={reset}>{t("st.pending.reset")}</button>
        </div>
        <p className="st-fpanel__note"><InfoIcon size={14} />{t("st.pending.rangeHint")}</p>
      </form>
      {problem ? <Notice tone="warn" icon="alert">{t("st.pending.rangeProblem")}</Notice> : null}
      {data?.truncated ? <Notice tone="info" icon="info">{t("st.c.truncated")}</Notice> : null}
      {failed ? (
        <Notice tone="warn" icon="alert" action={<button type="button" className="btn btn--ghost btn--sm" onClick={() => setTick((n) => n + 1)}>{t("st.err.retry")}</button>}>{t("st.c.err")}</Notice>
      ) : null}

      {data ? (
        <div className={`st-stack${loading ? " bk-busy" : ""}`}>
          <section aria-label={t("st.stage.transferred")}>
            <dl className="st-eq">
              <div className="st-eq__c st-eq__c--blue"><dt>{data.from && data.to ? t("st.c.totalRange", { from: data.from, to: data.to }) : t("st.c.total")}</dt><dd>{money(data.total)}</dd></div>
              <div className="st-eq__c st-eq__c--line"><dt>{t("st.c.paid")}</dt><dd>{t("st.c.hospitals", { n: won(data.hospitalsCount) })}</dd></div>
              {data.from && data.to ? (
                <div className="st-eq__c st-eq__c--line"><dt>{t("st.c.allTime")}</dt><dd>{money(data.allTime.total)}</dd><span className="st-eq__n">{t("st.c.allTimeNote")}</span></div>
              ) : null}
            </dl>
          </section>
          {data.hospitals.length === 0 ? (
            <div className="bk-none"><Icon name="search" size={28} /><h2>{t("st.c.empty.title")}</h2><p>{t("st.c.empty.body")}</p></div>
          ) : (
            <>
              <div className="st-card pay-tbl-wrap">
                <div className="st-card__h"><h2>{t("st.stage.transferred")}</h2><span className="st-note">{t("st.c.onlyPaid")}</span></div>
                <div className="st-card__scroll">
                  <table className="st-tbl st-tbl--c">
                    <caption className="sr-only">{t("st.stage.transferred")}</caption>
                    <thead>
                      <tr>
                        {!own ? <SortTh label={t("st.c.col.hospital")} active={sort === "name"} dir={dir} onSort={() => headSort("name")} /> : null}
                        <th scope="col" className="st-r">{t("st.c.col.count")}</th>
                        <SortTh label={t("st.c.col.total")} active={sort === "total"} dir={dir} onSort={() => headSort("total")} right />
                        <SortTh label={t("st.c.col.last")} active={sort === "last"} dir={dir} onSort={() => headSort("last")} right />
                        <th scope="col"><span className="sr-only">{t("pay.rf.col.action")}</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.hospitals.map((h) => (
                        <tr key={h.hospitalId}>
                          {!own ? <td><button type="button" className="st-rowbtn" aria-label={`${t("st.c.details")} · ${h.hospitalName}`} onClick={() => setHistory(h)}>{h.hospitalName}</button></td> : null}
                          <td className="st-r st-nowrap">{won(h.transfers)}</td>
                          <td className="st-r st-nowrap"><strong>{won(h.total)}</strong></td>
                          <td className="st-r st-nowrap">{h.lastTransferOn ?? "—"}</td>
                          <td><div className="st-actions"><button type="button" className="btn btn--ghost btn--sm" onClick={() => setHistory(h)}>{t("st.tr.history")}</button></div></td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        {!own ? <td>{t("st.c.footer", { n: won(data.hospitalsCount) })}</td> : null}
                        <td className="st-r st-nowrap">{won(data.hospitals.reduce((n, h) => n + h.transfers, 0))}</td>
                        <td className="st-r st-nowrap">{won(data.total)}</td>
                        <td colSpan={2} />
                      </tr>
                    </tfoot>
                  </table>
                </div>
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
