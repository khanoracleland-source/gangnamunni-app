"use client";

import { useEffect, useState } from "react";
import Icon from "../Icon";
import { Notice } from "../hospitals/parts";
import HospitalCombo from "../payments/HospitalCombo";
import PaymentDrawer from "../payments/PaymentDrawer";
import { Pager } from "../payments/PaymentsTables";
import { InfoIcon, SortTh } from "./parts";
import type { ApiResult, Me } from "@/lib/api";
import { loginUrl } from "@/lib/config";
import { useT } from "@/lib/locale";
import { methodKey } from "@/lib/paymentFees";
import { fetchHeld, monthDayTime, moveAt, visitText, won, type Dir, type HeldItem, type HeldList, type HeldSort } from "@/lib/settlement";

const SORT_OPTIONS: readonly (readonly [HeldSort, Dir])[] = [
  ["treatment_time", "asc"], ["treatment_time", "desc"], ["paid_at", "desc"], ["paid_at", "asc"], ["amount", "desc"], ["amount", "asc"], ["hospital", "asc"], ["hospital", "desc"],
];
const leaveToLogin = () => window.location.assign(loginUrl());

/** A (held): payments that wait for the treatment and the nightly move. Only hospitals that hold money can be picked. */
export default function HeldPanel({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const t = useT();
  const own = me.admin.scope === "own";
  const [hospitalId, setHospitalId] = useState(0);
  const [sort, setSort] = useState<HeldSort>("treatment_time");
  const [dir, setDir] = useState<Dir>("asc");
  const [page, setPage] = useState(1);
  const [tick, setTick] = useState(0);
  const [openId, setOpenId] = useState<number | null>(null);
  const [got, setGot] = useState<{ key: string; res: ApiResult<HeldList> } | null>(null);
  // The hospitals that hold money come with every answer; the last good list keeps the picker steady while a page loads.
  const [hospitals, setHospitals] = useState<{ id: number; name: string }[]>([]);
  const [hospitalsTruncated, setHospitalsTruncated] = useState(false);

  const key = `${hospitalId}|${sort}|${dir}|${page}|${tick}`;
  useEffect(() => {
    const c = new AbortController();
    void fetchHeld({ hospitalId, sort, dir, page }, c.signal).then((res) => {
      if (c.signal.aborted) return;
      if (!res.ok && res.status === 401) { leaveToLogin(); return; }
      setGot({ key, res });
      if (res.ok) {
        setHospitals(res.data.hospitals.map((h) => ({ id: h.hospitalId, name: h.hospitalName })));
        setHospitalsTruncated(res.data.hospitalsTruncated);
        if (res.data.page !== page) setPage(res.data.page);
        // A hospital that no longer holds money cannot stay chosen.
        if (hospitalId !== 0 && !res.data.hospitals.some((h) => h.hospitalId === hospitalId)) setHospitalId(0);
      }
    });
    return () => c.abort();
    // `key` stands for the inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const loading = got?.key !== key;
  const data = got?.res.ok ? got.res.data : null;
  const failed = got?.key === key && !got.res.ok;
  const hospitalName = hospitals[0]?.name ?? "";

  const changeSort = (s: HeldSort) => { setSort(s); setDir(s === "amount" || s === "paid_at" ? "desc" : "asc"); setPage(1); };
  // The head of a column sorts it: a second press flips the direction.
  const headSort = (s: HeldSort) => { if (sort === s) { setDir((d) => (d === "asc" ? "desc" : "asc")); setPage(1); } else changeSort(s); };
  const options = SORT_OPTIONS.filter(([s]) => !(own && s === "hospital"));

  return (
    <section className="st-stack st-held" aria-busy={loading}>
      <div className="st-info" role="note">
        <InfoIcon />
        <div>
          <p><strong>{t("st.info.held.t")}</strong></p>
          <p className="st-info__b">{t("st.info.held.b")}</p>
        </div>
      </div>

      <section className="st-fpanel" aria-label={t("st.held.sort")}>
        {own ? (
          hospitalName ? <p className="bk-chip"><Icon name="hospital" size={14} />{hospitalName}</p> : null
        ) : (
          <div className="st-hosp"><HospitalCombo hospitals={hospitals} value={hospitalId} onChange={(id) => { setHospitalId(id); setPage(1); }} allLabel={t("st.hospital.all")} label={t("st.hospital")} /></div>
        )}
        <label className="field st-w-sort"><span className="field__label">{t("st.held.sort")}</span>
          <select className="sel sel--field" value={`${sort}:${dir}`} onChange={(e) => { const [s, d] = e.target.value.split(":"); setSort(s as HeldSort); setDir(d as Dir); setPage(1); }}>
            {options.map(([s, d]) => <option key={`${s}:${d}`} value={`${s}:${d}`}>{t(`st.so.held.${s}.${d}` as never)}</option>)}
          </select>
        </label>
        {!own ? <p className="st-fpanel__note"><InfoIcon size={14} />{t("st.held.hospitalOnly")}</p> : null}
      </section>
      {hospitalsTruncated ? <Notice tone="info" icon="info">{t("st.held.truncated")}</Notice> : null}

      {failed ? (
        <Notice tone="warn" icon="alert" action={<button type="button" className="btn btn--ghost btn--sm" onClick={() => setTick((n) => n + 1)}>{t("st.err.retry")}</button>}>{t("st.held.err")}</Notice>
      ) : null}

      {data ? (
        <div className={loading ? "bk-busy" : undefined}>
          {data.items.length === 0 ? (
            <div className="bk-none"><Icon name="search" size={28} /><h2>{t("st.held.empty.title")}</h2><p>{t("st.held.empty.body")}</p></div>
          ) : (
            <>
              <div className="st-card pay-tbl-wrap">
                <div className="st-card__h"><h2>{t("st.held.title", { n: won(data.total) })}</h2><span className="st-note">{own ? hospitalName : hospitalId === 0 ? t("st.hospital.all") : (hospitals.find((h) => h.id === hospitalId)?.name ?? "")}</span></div>
                <div className="st-card__scroll">
                  <table className="st-tbl st-tbl--held">
                    <caption className="sr-only">{t("st.held.title", { n: won(data.total) })}</caption>
                    <thead>
                      <tr>
                        <SortTh label={t("st.held.col.time")} active={sort === "treatment_time"} dir={dir} onSort={() => headSort("treatment_time")} />
                        <th scope="col">{t("st.held.col.paidAt")}</th>
                        <th scope="col">{t("pay.col.patient")}</th>
                        {!own ? <SortTh label={t("pay.col.hospital")} active={sort === "hospital"} dir={dir} onSort={() => headSort("hospital")} /> : null}
                        <th scope="col">{t("pay.col.treatment")}</th>
                        <th scope="col">{t("st.held.col.method")}</th>
                        <SortTh label={t("pay.col.amount")} active={sort === "amount"} dir={dir} onSort={() => headSort("amount")} right />
                        <th scope="col">{t("st.held.col.moves")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.items.map((r) => (
                        <tr key={r.id}>
                          <td className="st-nowrap">{visitText(r.visitDate, r.visitTime)}</td>
                          <td className="st-nowrap">{monthDayTime(r.paidAt)}</td>
                          <td><button type="button" className="st-rowbtn" aria-label={`${t("pay.rf.open")} · ${r.patientName || r.id}`} onClick={() => setOpenId(r.id)}>{r.patientName || "—"}</button></td>
                          {!own ? <td>{r.hospitalName}</td> : null}
                          <td>{r.treatmentName || "—"}</td>
                          <td className="st-nowrap">{t(methodKey(r.payMethod as never))}</td>
                          <td className="st-r st-nowrap"><strong>{won(r.amount)}</strong></td>
                          <td className="st-nowrap"><State item={r} /></td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot><tr><td colSpan={own ? 5 : 6}>{t("st.total")}</td><td className="st-r st-nowrap">{won(data.amount)}</td><td /></tr></tfoot>
                  </table>
                </div>
              </div>
              <ul className="pay-cards">
                {data.items.map((r) => (
                  <li key={r.id} className="bk-card">
                    <div className="bk-card__top"><span className="muted pay-nowrap">{visitText(r.visitDate, r.visitTime)}</span><strong>{won(r.amount)}</strong></div>
                    <p className="bk-card__name pay-card__name">{r.patientName || "—"}</p>
                    <dl className="bk-dl">
                      {!own ? <><dt>{t("pay.col.hospital")}</dt><dd>{r.hospitalName}</dd></> : null}
                      <dt>{t("pay.col.treatment")}</dt><dd>{r.treatmentName || "—"}</dd>
                      <dt>{t("st.held.col.paidAt")}</dt><dd>{monthDayTime(r.paidAt)}</dd>
                      <dt>{t("st.held.col.method")}</dt><dd>{t(methodKey(r.payMethod as never))}</dd>
                      <dt>{t("st.held.col.moves")}</dt><dd><State item={r} /></dd>
                    </dl>
                    <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpenId(r.id)}>{t("pay.rf.open")}</button>
                  </li>
                ))}
              </ul>
              <Pager list={data} onPage={setPage} />
            </>
          )}
        </div>
      ) : failed ? null : <p className="muted" role="status">{t("st.loading")}</p>}

      {openId !== null ? <PaymentDrawer key={openId} id={openId} onClose={() => setOpenId(null)} onChanged={() => { setTick((n) => n + 1); onChanged(); }} /> : null}
    </section>
  );
}

/** When the payment moves to B: tonight (treatment done), the treatment day at 23:50, or never (no method, so no fee). */
function State({ item }: { item: HeldItem }) {
  const t = useT();
  if (item.blocked === "no_method") return <span className="muted" title={t("st.held.noMethod.hint")} aria-label={`${t("st.held.state.noMethod")}. ${t("st.held.noMethod.hint")}`}>{t("st.held.state.noMethod")}</span>;
  if (item.completed) return <span>{t("st.held.state.done")}</span>;
  return <span className="muted" title={t("st.held.state.waiting")}>{moveAt(item.visitDate)}</span>;
}
