"use client";

import Link from "next/link";
import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import AdminShell from "../AdminShell";
import Icon from "../Icon";
import { Notice } from "../hospitals/parts";
import { ArrowRight, InfoIcon } from "../settlement/parts";
import { ErrorScreen, ForbiddenScreen, LoadingScreen, RedirectingScreen, type ErrorKind } from "../StateScreens";
import { createFeeRate, deleteFeeRate, fetchFeeRates, fetchMe, type ApiResult, type FeeRates, type Me } from "@/lib/api";
import { loginUrl } from "@/lib/config";
import { useT } from "@/lib/locale";
import { addDays, bpToPercent, daysBetween, feePeriods, methodKey, percentToBp, type FeePeriod } from "@/lib/paymentFees";
import { fetchOverview, STAGES, won, type Overview, type Stage } from "@/lib/settlement";

type Phase = "loading" | "ready" | "forbidden" | "redirecting" | "error";
type Method = (typeof METHODS)[number];
const METHODS = ["card", "bank_transfer"] as const;
const MAX_DAYS_AHEAD = 90;
const leaveToLogin = () => window.location.assign(loginUrl());

const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const AlertIcon = () => <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" {...stroke}><path d="M10 3.2l7.3 12.8H2.7z" /><path d="M10 8.5v3.5M10 14.3v.2" /></svg>;
const CalendarIcon = () => <svg width="12" height="12" viewBox="0 0 20 20" aria-hidden="true" {...stroke}><rect x="3" y="4" width="14" height="13" rx="2" /><path d="M3 8h14M7 2v4M13 2v4" /></svg>;
const LockIcon = () => <svg width="14" height="14" viewBox="0 0 20 20" aria-hidden="true" {...stroke}><rect x="4" y="9" width="12" height="8" rx="2" /><path d="M7 9V6a3 3 0 016 0v3" /></svg>;
const RingIcon = () => <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="4.2" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>;

/** Fee management (super admin only): the rate periods of each payment method and a new period. The expiry warning starts a fixed number of days before the terms end. */
export default function FeeRatesPage() {
  const t = useT();
  const [phase, setPhase] = useState<Phase>("loading");
  const [errorKind, setErrorKind] = useState<ErrorKind>("load");
  const [me, setMe] = useState<Me | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const res = await fetchMe(controller.signal);
      if (controller.signal.aborted) return;
      if (res.ok) {
        setMe(res.data);
        if (res.data.admin.role !== "super_admin") setPhase("forbidden");
        else if (!res.data.features.payments) { setErrorKind("paymentsOff"); setPhase("error"); }
        else setPhase("ready");
        return;
      }
      if (res.status === 401) { setPhase("redirecting"); leaveToLogin(); }
      else if (res.status === 403) setPhase("forbidden");
      else { setErrorKind(res.status === 404 ? "disabled" : res.status === 503 ? "session" : "load"); setPhase("error"); }
    })();
    return () => controller.abort();
  }, [attempt]);

  let screen: ReactNode = null;
  if (phase === "loading") screen = <LoadingScreen text={t("pay.loading")} />;
  else if (phase === "redirecting") screen = <RedirectingScreen />;
  else if (phase === "forbidden") screen = <ForbiddenScreen variant="hospitals" />;
  else if (phase === "error") screen = <ErrorScreen kind={errorKind} onRetry={() => { setPhase("loading"); setAttempt((n) => n + 1); }} retrying={false} />;

  return (
    <AdminShell admin={me?.admin ?? null} features={me?.features ?? null} title={t("st.title")} description={t("st.subtitle")} screen={screen}>
      {phase === "ready" && me ? <Rates me={me} /> : null}
    </AdminShell>
  );
}

function Rates({ me }: { me: Me }) {
  const t = useT();
  const [tick, setTick] = useState(0);
  const [got, setGot] = useState<ApiResult<FeeRates> | null>(null);
  useEffect(() => {
    const c = new AbortController();
    void fetchFeeRates(c.signal).then((res) => {
      if (c.signal.aborted) return;
      if (!res.ok && res.status === 401) { leaveToLogin(); return; }
      setGot(res);
    });
    return () => c.abort();
  }, [tick]);

  if (got === null) return <p className="muted" role="status">{t("pay.loading")}</p>;
  if (!got.ok) {
    const off = got.status === 404;
    return <Notice tone="warn" icon="alert" action={off ? undefined : <button type="button" className="btn btn--ghost btn--sm" onClick={() => { setGot(null); setTick((n) => n + 1); }}>{t("pay.err.retry")}</button>}>{t(off ? "pay.rates.off" : "pay.err.list")}</Notice>;
  }
  return <RatesBody me={me} data={got.data} onChanged={() => setTick((n) => n + 1)} />;
}

/** The three settlement boxes as links back to their lists (shown while settlement is on). */
function StageLinks() {
  const t = useT();
  const [overview, setOverview] = useState<Overview | null>(null);
  useEffect(() => {
    const c = new AbortController();
    void fetchOverview(c.signal).then((res) => { if (!c.signal.aborted && res.ok) setOverview(res.data); });
    return () => c.abort();
  }, []);
  const value: Record<Stage, string> = {
    held: overview ? won(overview.held.amount) : "—",
    pending: overview ? won(overview.pending.unsettled) : "—",
    transferred: overview ? won(overview.transferred.total) : "—",
  };
  const sub: Record<Stage, string> = {
    held: overview ? t("st.card.held", { payments: won(overview.held.payments), hospitals: won(overview.held.hospitals) }) : " ",
    pending: overview ? t("st.card.pending", { hospitals: won(overview.pending.hospitals) }) : " ",
    transferred: overview ? t("st.card.transferred", { hospitals: won(overview.transferred.hospitals) }) : " ",
  };
  const letters: Record<Stage, string> = { held: "A", pending: "B", transferred: "C" };
  return (
    <nav className="st-flow" aria-label={t("st.tabs")}>
      {STAGES.map((s, i) => (
        <Fragment key={s}>
          {i > 0 ? <div className="st-hop" aria-hidden="true"><ArrowRight />{s === "transferred" ? <span>{t("st.flow.hop")}</span> : null}</div> : null}
          <Link href={`/payments?stage=${s}`} className="st-stage">
            <span className="st-stage__k"><b>{letters[s]}</b>{t(`st.flow.${s}` as never)}</span>
            <span className="st-stage__s">{t(`st.flow.${s}.sub` as never)}</span>
            <strong className="st-stage__v">{value[s]}<small>{t("st.unit")}</small></strong>
            <span className="st-stage__n">{sub[s]}</span>
          </Link>
        </Fragment>
      ))}
    </nav>
  );
}

function RatesBody({ me, data, onChanged }: { me: Me; data: FeeRates; onChanged: () => void }) {
  const t = useT();
  const today = data.today;
  const tomorrow = addDays(today, 1);
  const withEnd = data.endDates;

  // The server takes a start date up to this many days ahead.
  const maxDate = addDays(today, MAX_DAYS_AHEAD);
  /** Where the next period of a method starts: the day after its confirmed end date, never before tomorrow. Too far ahead for the server: tomorrow. */
  const nextStart = (m: Method): string => {
    const latest = data.items.filter((r) => r.payMethod === m).sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : -1))[0];
    const after = latest?.validUntil ? addDays(latest.validUntil, 1) : tomorrow;
    return after > tomorrow && after <= maxDate ? after : tomorrow;
  };
  /** The first day on which a period starting on `start` can be entered. */
  const openFrom = (start: string): string => addDays(start, -MAX_DAYS_AHEAD);

  const [method, setMethod] = useState<Method>("card");
  const [percent, setPercent] = useState("");
  const [from, setFrom] = useState(() => nextStart("card"));
  const [until, setUntil] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const rateRef = useRef<HTMLInputElement>(null);

  const hasRate = data.items.some((r) => r.payMethod === method);
  const bp = percentToBp(percent);
  const minDate = hasRate ? tomorrow : "2020-01-01";

  const fail = (status: number, error: string, fields: Record<string, string>) => {
    setFieldErr(fields);
    setProblem(status === 401 || status === 403 ? "pay.rates.err.session" : status === 409 ? "pay.rates.err.conflict" : status === 503 ? "pay.rates.err.unavailable" : Object.keys(fields).length ? "pay.rates.err.fields" : error === "not_found" ? "pay.rates.err.notFound" : "pay.rates.err.generic");
  };

  const pickMethod = (m: Method) => { setMethod(m); setFrom(nextStart(m)); setUntil(""); setFieldErr({}); };
  /** "Enter rate" of a period with no rate yet: the form is set to that method and start date, and the rate box takes the focus. */
  const startEntry = (m: Method) => {
    pickMethod(m);
    setDone(null);
    setProblem(null);
    rateRef.current?.focus();
    rateRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setDone(null);
    setProblem(null);
    setFieldErr({});
    if (bp === null) { setFieldErr({ rateBp: "bad_value" }); setProblem("pay.rates.err.fields"); return; }
    setBusy(true);
    const res = await createFeeRate({ payMethod: method, rateBp: bp, effectiveFrom: from, ...(withEnd && until ? { validUntil: until } : {}) });
    setBusy(false);
    if (res.ok) {
      setDone(t("pay.rates.added", { method: t(methodKey(method)), rate: bpToPercent(bp), from }));
      // The next entry of this method has to start later than the one just saved.
      const after = withEnd && until ? addDays(until, 1) : addDays(from, 1);
      setFrom(after > tomorrow ? after : tomorrow);
      setPercent("");
      setUntil("");
      onChanged();
      return;
    }
    fail(res.status, res.error, res.fields);
  };

  const remove = async (id: number) => {
    setBusy(true);
    setProblem(null);
    setDone(null);
    const res = await deleteFeeRate(id);
    setBusy(false);
    setConfirmId(null);
    if (res.ok) { setDone(t("pay.rates.removed")); onChanged(); return; }
    fail(res.status, res.error, res.fields);
  };

  // The terms that end first: among the alerts when there are any, otherwise among the confirmed end dates still ahead with no later rate entered.
  const firstAlert = data.alerts.length ? data.alerts.reduce((a, b) => (a.validUntil <= b.validUntil ? a : b)) : null;
  const ahead = withEnd && !firstAlert
    ? METHODS.map((m) => feePeriods(data.items, m, today, true)[0]).filter((p): p is FeePeriod => !!p && p.rateBp === null && p.from > today).map((p) => addDays(p.from, -1)).sort()[0] ?? null
    : null;
  const widest = data.alertDays.length ? Math.max(...data.alertDays) : 0;

  return (
    <div className="st-page">
      <div className="st-head">
        <span className="st-note st-head__l">{t("st.fee.asOf", { date: today })}</span>
        <div className="st-head__r">
          <span className="st-role" role="status"><span className="sr-only">{t("st.role.as")}</span>{t(`role.${me.admin.role}` as never)}</span>
          {firstAlert ? (
            <span className="st-expire" role="status"><AlertIcon />{firstAlert.daysLeft < 0 ? t("st.fee.expired", { date: firstAlert.validUntil }) : t("st.fee.expire", { date: firstAlert.validUntil, days: String(firstAlert.daysLeft) })}</span>
          ) : null}
          <Link href="/payments/fee-rates" aria-current="page" className="btn btn--primary btn--sm">{t("st.fee.link")}</Link>
        </div>
      </div>

      {withEnd ? <StageLinks /> : null}

      {firstAlert ? (
        <section className="st-banner" role="alert">
          <span className="st-banner__i"><AlertIcon /></span>
          <div className="st-banner__t">
            <strong>{t(firstAlert.daysLeft < 0 ? "st.fee.banner.expired" : "st.fee.banner.soon", { date: firstAlert.validUntil, next: addDays(firstAlert.validUntil, 1) })}</strong>
            <ul>
              {data.alerts.map((a) => <li key={a.payMethod}>{t("st.fee.banner.item", { method: t(methodKey(a.payMethod)), rate: bpToPercent(a.rateBp), next: addDays(a.validUntil, 1) })}</li>)}
            </ul>
          </div>
          {firstAlert.payMethod !== "card" && firstAlert.payMethod !== "bank_transfer" ? null : addDays(firstAlert.validUntil, 1) > maxDate ? (
            <span className="st-note">{t("st.fee.enterFrom", { date: openFrom(addDays(firstAlert.validUntil, 1)) })}</span>
          ) : <button type="button" className="btn btn--primary" onClick={() => startEntry(firstAlert.payMethod as Method)}>{t("st.fee.banner.go")}</button>}
        </section>
      ) : ahead && widest > 0 ? (
        <section className="st-info" role="note"><InfoIcon /><p>{t("st.fee.info", { date: ahead, days: String(daysBetween(today, ahead)), window: String(widest) })}</p></section>
      ) : null}

      <p className="st-note">{t(withEnd ? "st.fee.note" : "pay.rates.rule")}</p>
      {done ? <Notice tone="ok" icon="check">{done}</Notice> : null}
      {problem ? <Notice tone="warn" icon="alert">{t(problem as never)}</Notice> : null}

      {METHODS.map((m) => {
        const rows = feePeriods(data.items, m, today, withEnd);
        const name = t(methodKey(m));
        return (
          <section key={m} className="st-card" aria-labelledby={`fee-h-${m}`}>
            <div className="st-card__h"><h2 id={`fee-h-${m}`}>{name}</h2></div>
            <div className="st-card__scroll">
              <table className="st-tbl st-tbl--fee">
                <caption className="sr-only">{t("st.fee.tbl.caption", { method: name })}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t("st.fee.col.period")}</th>
                    <th scope="col" className="st-r">{t("pay.rates.rate")}</th>
                    <th scope="col">{t("pay.col.status")}</th>
                    {withEnd ? <th scope="col">{t("st.fee.col.confirm")}</th> : null}
                    <th scope="col" className="st-r"><span className="sr-only">{t("st.fee.col.actions")}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => {
                    const strong = p.status !== "ended";
                    const period = `${p.from} ~ ${p.until ?? t("st.fee.period.open")}`;
                    const rate = p.rateBp === null ? "—" : `${bpToPercent(p.rateBp)}%`;
                    return (
                      <tr key={p.key}>
                        <td>{strong ? <strong>{period}</strong> : period}</td>
                        <td className="st-r">{strong ? <strong>{rate}</strong> : rate}</td>
                        <td>
                          <span className={`st-pill ${p.status === "active" ? "st-pill--part" : "st-pill--neutral"}`}>{p.status === "scheduled" ? <CalendarIcon /> : null}{t(`pay.rates.st.${p.status}` as never)}</span>
                        </td>
                        {withEnd ? (
                          <td>{p.confirmed ? <span className="st-pill st-pill--done">{t("st.fee.confirmed")}</span> : <span className="st-pill st-pill--none"><RingIcon />{t("st.fee.unconfirmed")}</span>}</td>
                        ) : null}
                        <td className="st-r">
                          {p.rateBp === null ? (p.from > maxDate ? (
                            <span className="st-lock">{t("st.fee.enterFrom", { date: openFrom(p.from) })}</span>
                          ) : <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => startEntry(m)}>{t("st.fee.enterRate")}</button>
                          ) : p.tailId !== null ? (confirmId === p.tailId ? (
                            <span className="st-rowacts">
                              <button type="button" className="btn btn--ghost btn--sm pay-danger" disabled={busy} onClick={() => void remove(p.tailId as number)}>{t("pay.rates.removeYes")}</button>
                              <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => setConfirmId(null)}>{t("pay.rates.cancel")}</button>
                            </span>
                          ) : <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => setConfirmId(p.tailId)}><Icon name="trash" size={14} />{t(p.extended ? "st.fee.undoExtend" : "pay.rates.remove")}</button>
                          ) : <span className="st-lock"><LockIcon />{t("st.fee.locked")}</span>}
                        </td>
                      </tr>
                    );
                  })}
                  {rows.length === 0 ? <tr><td colSpan={withEnd ? 5 : 4} className="muted">{t("pay.rates.empty")}</td></tr> : null}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}

      <section className="st-card" aria-labelledby="fee-h-add">
        <div className="st-card__h"><h2 id="fee-h-add">{t("st.fee.add.title")}</h2></div>
        <div className="st-card__b">
          <form className={`st-feeform${withEnd ? "" : " st-feeform--3"}`} onSubmit={(e) => void submit(e)} noValidate>
            <label className="field"><span className="field__label">{t("pay.col.method")}</span>
              <select className="sel sel--field" value={method} disabled={busy} onChange={(e) => pickMethod(e.target.value as Method)}>
                {METHODS.map((m) => <option key={m} value={m}>{t(methodKey(m))}</option>)}
              </select>
            </label>
            <label className="field"><span className="field__label">{t("st.fee.add.start")}</span>
              <input className="input" type="date" min={minDate} max={maxDate} value={from} disabled={busy} aria-invalid={fieldErr.effectiveFrom ? true : undefined} onChange={(e) => setFrom(e.target.value)} />
              {fieldErr.effectiveFrom ? <span className="field__error">{t(fieldErr.effectiveFrom === "out_of_range" ? "st.fee.err.range" : (`pay.rates.err.${fieldErr.effectiveFrom === "not_after_latest" ? "notAfter" : fieldErr.effectiveFrom === "must_be_future" ? "mustFuture" : "date"}` as never))}</span> : <span className="st-note">{t(withEnd ? "st.fee.add.startHint" : hasRate ? "pay.rates.fromHintNext" : "pay.rates.fromHintFirst")}</span>}
            </label>
            {withEnd ? (
              <label className="field"><span className="field__label">{t("st.fee.add.end")}</span>
                <input className="input" type="date" min={from || undefined} value={until} disabled={busy} aria-invalid={fieldErr.validUntil ? true : undefined} onChange={(e) => setUntil(e.target.value)} />
                {fieldErr.validUntil ? <span className="field__error">{t("st.fee.err.validUntil")}</span> : <span className="st-note">{t("st.fee.add.endHint")}</span>}
              </label>
            ) : null}
            <label className="field"><span className="field__label">{t("st.fee.add.rate")}</span>
              <input ref={rateRef} className="input st-r" inputMode="decimal" autoComplete="off" placeholder="0.0" value={percent} disabled={busy} aria-invalid={fieldErr.rateBp ? true : undefined} onChange={(e) => setPercent(e.target.value)} />
              {fieldErr.rateBp ? <span className="field__error">{t("pay.rates.err.rate")}</span> : null}
            </label>
            <button type="submit" className="btn btn--primary st-feeform__go" disabled={busy || bp === null || !from}>{t("st.fee.add.go")}</button>
          </form>
        </div>
      </section>

      {withEnd && data.alertDays.length ? (
        <section className="st-card" aria-labelledby="fee-h-exp">
          <div className="st-card__h"><h2 id="fee-h-exp">{t("st.fee.exp.title")}</h2><p className="st-card__sub">{t("st.fee.exp.sub")}</p></div>
          <div className="st-card__b">
            <ul className="st-chips">
              {data.alertDays.map((n) => <li key={n} className="st-chip">{t("st.fee.exp.chip", { n: String(n) })}</li>)}
            </ul>
          </div>
        </section>
      ) : null}
    </div>
  );
}
