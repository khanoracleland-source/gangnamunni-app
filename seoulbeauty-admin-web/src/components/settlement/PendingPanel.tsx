"use client";

import { useEffect, useState } from "react";
import Icon from "../Icon";
import { Notice } from "../hospitals/parts";
import HospitalCombo from "../payments/HospitalCombo";
import HistoryDialog from "./HistoryDialog";
import { InfoIcon, QuickRange, SortTh, StatusPill } from "./parts";
import TransferDialog from "./TransferDialog";
import type { ApiResult, Me } from "@/lib/api";
import { loginUrl } from "@/lib/config";
import { useT } from "@/lib/locale";
import { rangeProblem } from "@/lib/payments";
import { fetchPending, monthRange, won, type Dir, type PendingFilter, type PendingList, type PendingRow, type PendingSort } from "@/lib/settlement";

const SORT_OPTIONS: readonly (readonly [PendingSort, Dir])[] = [
  ["unsettled", "desc"], ["unsettled", "asc"], ["last_counted", "desc"], ["last_counted", "asc"], ["name", "asc"], ["name", "desc"],
];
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
  const [hospitalOptions, setOptions] = useState<{ id: number; name: string }[]>([]);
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
  const headSort = (s: PendingSort) => { if (sort === s) setDir((d) => (d === "asc" ? "desc" : "asc")); else changeSort(s); };
  const options = SORT_OPTIONS.filter(([s]) => !(own && s === "name"));
  const totals = data?.totals;
  const cell = (n: number | undefined) => (n === undefined ? "—" : won(n));
  const sum = (pick: (h: PendingRow) => number) => (data ? data.hospitals.reduce((n, h) => n + pick(h), 0) : 0);
  const now = new Date();
  const ranges: [{ from: string; to: string }, { from: string; to: string }] = [monthRange(0, now), monthRange(-1, now)];
  const money = (n: number | undefined) => <>{cell(n)}<small>{t("st.unit")}</small></>;

  return (
    <section className="st-stack st-pending" aria-busy={loading}>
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
          <label className="field"><span className="field__label">{t("st.pending.filter")}</span>
            <select className="sel sel--field" value={filter} onChange={(e) => setFilter(e.target.value as PendingFilter)}>
              <option value="balance">{t("st.pending.filter.balance")}</option>
              <option value="all">{t("st.pending.filter.all")}</option>
            </select>
          </label>
          <label className="field st-w-sort"><span className="field__label">{t("st.held.sort")}</span>
            <select className="sel sel--field" value={`${sort}:${dir}`} onChange={(e) => { const [x, d] = e.target.value.split(":"); setSort(x as PendingSort); setDir(d as Dir); }}>
              {options.map(([x, d]) => <option key={`${x}:${d}`} value={`${x}:${d}`}>{t(`st.so.pending.${x}.${d}` as never)}</option>)}
            </select>
          </label>
          <button type="button" className="btn btn--ghost st-fpanel__end" disabled={!dirty} onClick={reset}>{t("st.pending.reset")}</button>
        </div>
        <p className="st-fpanel__note"><InfoIcon size={14} />{t("st.pending.rangeHint")}</p>
      </form>
      {problem ? <Notice tone="warn" icon="alert">{t("st.pending.rangeProblem")}</Notice> : null}
      {data?.truncated ? <Notice tone="info" icon="info">{t("st.pending.truncated")}</Notice> : null}

      {failed ? (
        <Notice tone="warn" icon="alert" action={<button type="button" className="btn btn--ghost btn--sm" onClick={() => setTick((n) => n + 1)}>{t("st.err.retry")}</button>}>{t("st.pending.err")}</Notice>
      ) : null}

      {data ? (
        <div className={`st-stack${loading ? " bk-busy" : ""}`}>
          <section aria-labelledby="st-eq-h">
            <h2 id="st-eq-h" className="sr-only">{t("st.pending.total.unsettled")}</h2>
            <dl className="st-eq">
              <div className="st-eq__c"><dt>{t("st.pending.total.paid")}</dt><dd>{money(totals?.paid)}</dd></div>
              <span className="st-eq__op" aria-hidden="true">−</span>
              <div className="st-eq__c"><dt>{t("st.pending.total.fee")}</dt><dd>{money(totals?.fee)}</dd></div>
              <span className="st-eq__op" aria-hidden="true">=</span>
              <div className="st-eq__c"><dt>{t("st.pending.total.net")}</dt><dd>{money(totals?.net)}</dd></div>
              <span className="st-eq__op" aria-hidden="true">−</span>
              <div className="st-eq__c"><dt>{t("st.pending.total.transferred")}</dt><dd>{money(totals?.transferred)}</dd></div>
              <span className="st-eq__op" aria-hidden="true">=</span>
              <div className="st-eq__c st-eq__c--key"><dt>{t("st.pending.total.unsettled")}</dt><dd>{money(totals?.unsettled)}</dd></div>
            </dl>
            <p className="st-note" style={{ marginTop: 8 }}>{t("st.pending.eqNote")}</p>
            {hasDates ? <p className="st-note" style={{ marginTop: 4 }}>{t("st.pending.rangeNote")}</p> : null}
            {totals && totals.unconfirmed > 0 ? <p className="st-note" style={{ marginTop: 4 }}>{t("st.pending.unconfirmed", { n: won(totals.unconfirmed) })}</p> : null}
          </section>
          {data.hospitals.length === 0 ? (
            <div className="bk-none"><Icon name="search" size={28} /><h2>{t("st.pending.empty.title")}</h2><p>{t("st.pending.empty.body")}</p></div>
          ) : (
            <>
              <div className="st-card pay-tbl-wrap">
                <div className="st-card__h"><h2>{t("st.stage.pending")}</h2><span className="st-note">{filter === "balance" ? t("st.pending.listNote") : t("st.pending.filter.all")}</span></div>
                <div className="st-card__scroll">
                  <table className="st-tbl st-tbl--pending">
                    <caption className="sr-only">{t("st.stage.pending")}</caption>
                    <thead>
                      <tr>
                        {!own ? <SortTh label={t("st.pending.col.hospital")} active={sort === "name"} dir={dir} onSort={() => headSort("name")} /> : null}
                        <th scope="col" className="st-r">{t("st.pending.col.paid")}</th>
                        <th scope="col" className="st-r">{t("st.pending.col.fee")}</th>
                        <th scope="col" className="st-r">{t("st.pending.col.net")}</th>
                        <th scope="col" className="st-r">{t("st.pending.col.transferred")}</th>
                        <SortTh label={t("st.pending.col.unsettled")} active={sort === "unsettled"} dir={dir} onSort={() => headSort("unsettled")} right />
                        <SortTh label={t("st.pending.col.last")} active={sort === "last_counted"} dir={dir} onSort={() => headSort("last_counted")} right />
                        <th scope="col">{t("st.pending.col.status")}</th>
                        <th scope="col"><span className="sr-only">{t("pay.rf.col.action")}</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.hospitals.map((h) => (
                        <tr key={h.hospitalId}>
                          {!own ? <td><button type="button" className="st-rowbtn" aria-label={`${t("st.tr.history")} · ${h.hospitalName}`} onClick={() => setHistory(h)}>{h.hospitalName}</button></td> : null}
                          <td className="st-r st-nowrap">{won(h.paid)}</td>
                          <td className="st-r st-nowrap">{won(h.fee)}</td>
                          <td className="st-r st-nowrap">{won(h.net)}</td>
                          <td className="st-r st-nowrap">{h.transferred === 0 ? <span className="st-zero">0</span> : won(h.transferred)}</td>
                          <td className="st-r st-nowrap"><strong>{won(h.unsettled)}</strong></td>
                          <td className="st-r st-nowrap">{h.lastCountedOn ?? "—"}</td>
                          <td><StatusPill status={h.status}>{t(`st.pending.status.${h.status}` as never)}</StatusPill></td>
                          <td><div className="st-actions"><Actions h={h} isSuper={isSuper} onTransfer={setTransfer} onHistory={setHistory} /></div></td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        {!own ? <td>{t("st.pending.shown", { n: won(data.hospitals.length) })}</td> : null}
                        <td className="st-r st-nowrap">{won(sum((h) => h.paid))}</td>
                        <td className="st-r st-nowrap">{won(sum((h) => h.fee))}</td>
                        <td className="st-r st-nowrap">{won(sum((h) => h.net))}</td>
                        <td className="st-r st-nowrap">{won(sum((h) => h.transferred))}</td>
                        <td className="st-r st-nowrap">{won(sum((h) => h.unsettled))}</td>
                        <td colSpan={3} />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
              <ul className="pay-cards">
                {data.hospitals.map((h) => (
                  <li key={h.hospitalId} className="bk-card">
                    <div className="bk-card__top"><StatusPill status={h.status}>{t(`st.pending.status.${h.status}` as never)}</StatusPill><strong>{won(h.unsettled)}</strong></div>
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
