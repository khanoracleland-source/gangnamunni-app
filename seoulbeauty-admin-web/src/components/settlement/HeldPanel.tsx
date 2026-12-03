"use client";

import { useEffect, useState } from "react";
import Icon from "../Icon";
import { Notice } from "../hospitals/parts";
import HospitalCombo from "../payments/HospitalCombo";
import PaymentDrawer from "../payments/PaymentDrawer";
import { Pager } from "../payments/PaymentsTables";
import type { ApiResult, Me } from "@/lib/api";
import { loginUrl } from "@/lib/config";
import { useT } from "@/lib/locale";
import { methodKey } from "@/lib/paymentFees";
import { fetchHeld, monthDayTime, visitText, won, type Dir, type HeldItem, type HeldList, type HeldSort } from "@/lib/settlement";

const SORTS: readonly HeldSort[] = ["treatment_time", "paid_at", "amount", "hospital"];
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

  return (
    <section className="pay-list st-held" aria-busy={loading}>
      <div className="pay-simple__top">
        {own ? (
          hospitalName ? <p className="bk-chip"><Icon name="hospital" size={14} />{hospitalName}</p> : <span />
        ) : (
          <div className="pay-simple__hosp"><HospitalCombo hospitals={hospitals} value={hospitalId} onChange={(id) => { setHospitalId(id); setPage(1); }} allLabel={t("st.hospital.all")} label={t("st.hospital")} /></div>
        )}
        <div className="st-sort">
          <label className="field"><span className="field__label">{t("st.held.sort")}</span>
            <select className="sel sel--field" value={sort} onChange={(e) => changeSort(e.target.value as HeldSort)}>
              {SORTS.filter((s) => !(own && s === "hospital")).map((s) => <option key={s} value={s}>{t(`st.held.sort.${s}` as never)}</option>)}
            </select>
          </label>
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => { setDir((d) => (d === "asc" ? "desc" : "asc")); setPage(1); }}>{t(dir === "asc" ? "st.held.dir.asc" : "st.held.dir.desc")}</button>
        </div>
      </div>
      {!own ? <p className="muted pay-qnote">{t("st.held.hospitalOnly")}</p> : null}
      {hospitalsTruncated ? <Notice tone="info" icon="info">{t("st.held.truncated")}</Notice> : null}

      {failed ? (
        <Notice tone="warn" icon="alert" action={<button type="button" className="btn btn--ghost btn--sm" onClick={() => setTick((n) => n + 1)}>{t("st.err.retry")}</button>}>{t("st.held.err")}</Notice>
      ) : null}

      {data ? (
        <div className={loading ? "bk-busy" : undefined}>
          <p className="pay-totals">{t("st.held.total", { n: won(data.total), amount: won(data.amount) })}</p>
          {data.items.length === 0 ? (
            <div className="bk-none"><Icon name="search" size={28} /><h2>{t("st.held.empty.title")}</h2><p>{t("st.held.empty.body")}</p></div>
          ) : (
            <>
              <div className="pay-tbl-wrap">
                <table className="tbl pay-tbl pay-tbl--stage">
                  <thead>
                    <tr>
                      <th scope="col">{t("pay.col.patient")}</th>
                      {!own ? <th scope="col">{t("pay.col.hospital")}</th> : null}
                      <th scope="col">{t("pay.col.treatment")}</th>
                      <th scope="col">{t("pay.col.visitAt")}</th>
                      <th scope="col">{t("st.held.col.paidAt")}</th>
                      <th scope="col">{t("st.held.col.method")}</th>
                      <th scope="col" className="pay-r">{t("pay.col.amount")}</th>
                      <th scope="col">{t("st.held.col.state")}</th>
                      <th scope="col"><span className="sr-only">{t("pay.rf.col.action")}</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((r) => (
                      <tr key={r.id}>
                        <td><span className="pay-ell" title={r.patientName}>{r.patientName || "—"}</span></td>
                        {!own ? <td><span className="pay-ell" title={r.hospitalName}>{r.hospitalName}</span></td> : null}
                        <td><span className="pay-ell" title={r.treatmentName}>{r.treatmentName || "—"}</span></td>
                        <td className="pay-nowrap">{visitText(r.visitDate, r.visitTime)}</td>
                        <td className="pay-nowrap">{monthDayTime(r.paidAt)}</td>
                        <td className="pay-nowrap">{t(methodKey(r.payMethod as never))}</td>
                        <td className="pay-r pay-strong">{won(r.amount)}</td>
                        <td><State item={r} /></td>
                        <td><button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpenId(r.id)}>{t("pay.rf.open")}</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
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
                      <dt>{t("st.held.col.state")}</dt><dd><State item={r} /></dd>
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

function State({ item }: { item: HeldItem }) {
  const t = useT();
  if (item.blocked === "no_method") return <span className="muted" title={t("st.held.noMethod.hint")} aria-label={`${t("st.held.state.noMethod")}. ${t("st.held.noMethod.hint")}`}>{t("st.held.state.noMethod")}</span>;
  return <span className={item.completed ? undefined : "muted"}>{t(item.completed ? "st.held.state.done" : "st.held.state.waiting")}</span>;
}
