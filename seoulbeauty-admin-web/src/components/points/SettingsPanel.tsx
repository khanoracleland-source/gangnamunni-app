"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { Notice } from "../hospitals/parts";
import { showUnitToast } from "../treatment-units/UnitToast";
import { BASIC_SWITCHES, V2_SWITCHES, fetchPointsSettings, percentValid, savePointsSettings, settingsErrorKey, wholeValid, type PointSettings } from "@/lib/points";
import { PHP_ADMIN_URL } from "@/lib/config";
import type { MessageKey } from "@/lib/i18n";
import { useT } from "@/lib/locale";

type Form = { sw: Record<string, boolean>; num: Record<string, string> };
const NUM_BASIC = ["signup_point", "review_default_point", "booking_percent", "expire_days"] as const;
const NUM_V2 = ["v2_point_use_min_pay", "v2_hold_ttl_minutes"] as const;
const SW_V2 = ["v2_expire_job_enabled", "v2_point_use_enabled"] as const;

function formOf(s: PointSettings): Form {
  const sw: Record<string, boolean> = {};
  const num: Record<string, string> = {};
  for (const k of BASIC_SWITCHES) sw[k] = s.basic[k] === true;
  for (const k of SW_V2) sw[k] = s.v2[k] === true;
  for (const k of NUM_BASIC) num[k] = String(s.basic[k] ?? "");
  for (const k of NUM_V2) num[k] = String(s.v2[k] ?? "");
  return { sw, num };
}

/** The settings as a few plain rules: when a member gets points, when they run out, and paying with them. */
export default function SettingsPanel({ canWrite }: { canWrite: boolean }) {
  const t = useT();
  const [data, setData] = useState<PointSettings | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const c = new AbortController();
    void fetchPointsSettings(c.signal).then((res) => {
      if (c.signal.aborted) return;
      if (res.ok) { setData(res.data); setFailed(false); }
      else if (res.status === 401) window.location.assign(PHP_ADMIN_URL);
      else setFailed(true);
    });
    return () => c.abort();
  }, [retry]);

  if (!data) {
    return failed ? (
      <Notice tone="warn" icon="alert" action={<button type="button" className="btn btn--ghost btn--sm" onClick={() => setRetry((n) => n + 1)}>{t("state.retry")}</button>}>{t("pt.set.err.load")}</Notice>
    ) : (
      <div className="pt-skel" role="status" aria-busy="true" aria-label={t("pt.loading")}><span className="pt-skel__row" aria-hidden="true" /><span className="pt-skel__row" aria-hidden="true" /><span className="pt-skel__row" aria-hidden="true" /></div>
    );
  }
  return (
    <div className="pt-settings">
      {canWrite ? null : <Notice>{t("pt.set.readonly")}</Notice>}
      <SettingsForm data={data} canWrite={canWrite} onSaved={setData} />
    </div>
  );
}

function Switch({ labelledBy, on, locked, disabled, onChange }: { labelledBy: string; on: boolean; locked?: boolean; disabled: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" className="switch" aria-labelledby={labelledBy} aria-checked={on} aria-disabled={disabled || locked || undefined} onClick={() => { if (!disabled && !locked) onChange(!on); }}>
      <span className="switch__thumb" aria-hidden="true" />
    </button>
  );
}

function SettingsForm({ data, canWrite, onSaved }: { data: PointSettings; canWrite: boolean; onSaved: (s: PointSettings) => void }) {
  const t = useT();
  const uid = useId();
  const [form, setForm] = useState<Form>(() => formOf(data));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bad, setBad] = useState<string[]>([]);
  const v2Open = canWrite && data.v2Schema;
  const lockReason = !data.v2Schema ? t("pt.set.lock.schema") : !data.lotsReady ? t("pt.set.v2.lotsLocked") : "";
  const lots = data.v2Schema && data.lotsReady;
  const disabled = busy || !canWrite;
  const wrong = new Set(bad);

  const setSw = (k: string, v: boolean) => setForm((f) => ({ ...f, sw: { ...f.sw, [k]: v } }));
  const setNum = (k: string, v: string) => { setForm((f) => ({ ...f, num: { ...f.num, [k]: v } })); if (bad.length) setBad((b) => b.filter((x) => x !== k)); };

  const save = async () => {
    if (busy || !canWrite) return;
    const list: string[] = NUM_BASIC.filter((k) => !(k === "booking_percent" ? percentValid : wholeValid)(form.num[k] ?? ""));
    if (v2Open) list.push(...NUM_V2.filter((k) => !wholeValid(form.num[k] ?? "")));
    if (list.length) { setBad(list); setError(t("pt.set.err.invalid")); return; }
    setBusy(true);
    setError(null);
    setBad([]);
    const basic: Record<string, unknown> = {};
    for (const k of BASIC_SWITCHES) basic[k] = form.sw[k] === true;
    for (const k of NUM_BASIC) basic[k] = Number(form.num[k].trim());
    const first = await savePointsSettings("basic", basic);
    if (!first.ok && first.status === 401) { window.location.assign(PHP_ADMIN_URL); return; }
    if (!first.ok) { setBusy(false); setBad(Object.keys(first.fields)); setError(t(settingsErrorKey(first))); return; }
    let latest = first.data;
    if (v2Open) {
      // The v2 rules this screen does not show keep the value they have now.
      const v2: Record<string, unknown> = {};
      for (const k of V2_SWITCHES) v2[k] = (SW_V2 as readonly string[]).includes(k) ? lots && form.sw[k] === true : data.v2[k] === true;
      for (const k of NUM_V2) v2[k] = Number(form.num[k].trim());
      v2.v2_holidays = typeof data.v2.v2_holidays === "string" ? data.v2.v2_holidays : "";
      const second = await savePointsSettings("v2", v2);
      if (!second.ok && second.status === 401) { window.location.assign(PHP_ADMIN_URL); return; }
      if (!second.ok) {
        // The first part is already stored.
        setBusy(false);
        setBad(Object.keys(second.fields));
        setError(t(settingsErrorKey(second)));
        return;
      }
      latest = second.data;
    }
    setBusy(false);
    onSaved(latest);
    setForm(formOf(latest));
    showUnitToast({ tone: "ok", message: t("pt.set.saved"), closeLabel: t("mb.d.close") });
  };

  const input = (k: string, unit: MessageKey, off: boolean) => (
    <span className="pt-rule__val">
      <input
        className="input pt-num"
        type="text"
        inputMode={k === "booking_percent" ? "decimal" : "numeric"}
        autoComplete="off"
        maxLength={k === "booking_percent" ? 5 : 9}
        value={form.num[k] ?? ""}
        onChange={(e) => setNum(k, e.target.value)}
        disabled={disabled || off}
        aria-invalid={wrong.has(k) || undefined}
        aria-labelledby={`${uid}-${k}`}
      />
      <span className="pt-unit" aria-hidden="true">{t(unit)}</span>
    </span>
  );

  /** One rule: a title and a sentence on the left, the on/off switch and the number on the right. */
  const rule = (o: { key: string; title: MessageKey; desc: MessageKey; sw?: string; num?: { k: string; unit: MessageKey }; locked?: boolean; note?: string }) => {
    return (
      <div className="pt-rule" key={o.key}>
        <div className="pt-rule__text">
          <span className="pt-rule__t" id={`${uid}-${o.num?.k ?? o.sw ?? o.key}`}>{t(o.title)}</span>
          <span className="pt-rule__d">{t(o.desc)}</span>
          {o.locked && o.note ? <span className="pt-rule__lock">{o.note}</span> : null}
        </div>
        <div className="pt-rule__ctl">
          {o.num ? input(o.num.k, o.num.unit, o.locked === true || (o.sw !== undefined && !form.sw[o.sw])) : null}
          {o.sw ? <Switch labelledBy={`${uid}-${o.num?.k ?? o.sw}`} on={o.locked ? false : form.sw[o.sw] === true} locked={o.locked} disabled={disabled} onChange={(v) => setSw(o.sw as string, v)} /> : null}
        </div>
      </div>
    );
  };

  return (
    <section className="card pt-set" aria-label={t("pt.tab.settings")}>
      <div className="pt-rule pt-rule--master">
        <div className="pt-rule__text">
          <span className="pt-rule__t" id={`${uid}-enabled`}>{t("pt.set.master.title")}</span>
          <span className="pt-rule__d">{t("pt.set.master.desc")}</span>
        </div>
        <div className="pt-rule__ctl"><Switch labelledBy={`${uid}-enabled`} on={form.sw.enabled === true} disabled={disabled} onChange={(v) => setSw("enabled", v)} /></div>
      </div>
      {form.sw.enabled === true ? null : <Notice tone="warn" icon="alert">{t("pt.set.master.off")}</Notice>}

      <Group title={t("pt.set.sec.earn")}>
        {rule({ key: "signup", title: "pt.set.r.signup", desc: "pt.set.r.signup.d", sw: "signup_enabled", num: { k: "signup_point", unit: "pt.set.u.p" } })}
        {rule({ key: "review", title: "pt.set.r.review", desc: "pt.set.r.review.d", sw: "review_enabled", num: { k: "review_default_point", unit: "pt.set.u.p" } })}
        {rule({ key: "booking", title: "pt.set.r.booking", desc: "pt.set.r.booking.d", sw: "booking_enabled", num: { k: "booking_percent", unit: "pt.set.u.pct" } })}
      </Group>

      <Group title={t("pt.set.sec.expire")}>
        {rule({ key: "days", title: "pt.set.r.days", desc: "pt.set.r.days.d", num: { k: "expire_days", unit: "pt.set.u.day" } })}
        {rule({ key: "job", title: "pt.set.r.job", desc: "pt.set.r.job.d", sw: "v2_expire_job_enabled", locked: !lots, note: lockReason })}
      </Group>

      <Group title={t("pt.set.sec.use")}>
        {rule({ key: "use", title: "pt.set.r.use", desc: "pt.set.r.use.d", sw: "v2_point_use_enabled", locked: !lots, note: lockReason })}
        {rule({ key: "min", title: "pt.set.r.min", desc: "pt.set.r.min.d", num: { k: "v2_point_use_min_pay", unit: "pt.set.u.won" }, locked: !v2Open })}
        {rule({ key: "ttl", title: "pt.set.r.ttl", desc: "pt.set.r.ttl.d", num: { k: "v2_hold_ttl_minutes", unit: "pt.set.u.min" }, locked: !v2Open })}
      </Group>

      {error ? <div className="dialog__err" role="alert"><Notice tone="warn" icon="alert">{error}</Notice></div> : null}
      {canWrite ? (
        <div className="pt-set__foot">
          <button type="button" className="btn btn--primary" onClick={() => void save()} disabled={busy} aria-busy={busy}>{busy ? t("cs.a.working") : t("pt.set.save")}</button>
        </div>
      ) : null}
    </section>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="pt-grp pt-grp--rules">
      <legend>{title}</legend>
      {children}
    </fieldset>
  );
}
